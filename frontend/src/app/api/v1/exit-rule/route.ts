// zzz1334 — GET /api/v1/exit-rule?market=IN|US&tickers=A,B → the owner's EMA exit rule per ticker (lib/exit-rule).
// Daily bars from the chart data cache (same source as /api/v1/ma-streak). Today's unfinished session is dropped:
// the rule counts COMPLETED daily closes only. ≤ 100 tickers a call.
import { NextRequest, NextResponse } from 'next/server';
import { cleanTicker, validTicker, type Market } from '@/lib/chart-math';
import { getDailySeries } from '@/lib/chart-data';
import { exitRule, adjustIndiaGaps, type ExitRead } from '@/lib/exit-rule';
import { marketDate, sessionCloseUtc } from '@/lib/exchange-calendar';
import { fillIndiaFromBhav } from '@/lib/india-bhav-fill';
import { yieldToServer } from '@/lib/screener/yield';
import { deadMoney, type DeadMoneyRead } from '@/lib/dead-money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

export async function GET(req: NextRequest) {
  const u = new URL(req.url);
  const m = String(u.searchParams.get('market') || '').toUpperCase();
  if (m !== 'IN' && m !== 'US') return NextResponse.json({ ok: false, error: 'market IN or US' }, { status: 400 });
  const market = m as Market;
  const tickers = Array.from(new Set(String(u.searchParams.get('tickers') || '').split(',').map(cleanTicker).filter((t) => t && validTicker(market, t)))).slice(0, 100);
  const now = new Date();
  const today = marketDate(market, now);
  const closeAt = sessionCloseUtc(market, today);
  const unfinished = closeAt != null && now.getTime() < closeAt + 20 * 60_000;
  const results: Record<string, ExitRead & { live: number | null; liveAt: string | null; src: string | null; adjusted: string[]; dead: DeadMoneyRead }> = {};
  const failed: string[] = [];
  const deadline = Date.now() + 50_000;
  let i = 0;
  const worker = async () => {
    while (i < tickers.length && Date.now() < deadline) {
      const t = tickers[i++];
      // zzz1397 — 5 years: the dead-money check needs 3 years + the 40-week average; the exit rule still reads only the last 2 years
      let s = await getDailySeries(market, t, '5y').catch(() => null);
      // zzz1334b — a company that moved from BSE to NSE has a short NSE history (FREDUN: 75 vs 494 BSE sessions): take the longer one
      if (market === 'IN' && (!s || s.bars.length < 210)) {
        const bse = await getDailySeries(market, t, '5y', 'BSE').catch(() => null);
        if (bse && bse.bars.length > (s?.bars.length ?? 0)) s = bse;
      }
      if (!s || s.bars.length < 2) { failed.push(t); continue; }
      let bars = s.bars;
      if (market === 'IN') bars = (await fillIndiaFromBhav(bars, t)).bars;   // zzz1336 — a session Yahoo left out (NELCAST 7 Dec)
      let live: number | null = null, liveAt: string | null = null;
      const last = bars[bars.length - 1];
      if (unfinished && day(last.t) === today) { live = last.c; liveAt = today; bars = bars.slice(0, -1); }
      let adjusted: string[] = [];
      if (market === 'IN') { const a = adjustIndiaGaps(bars); bars = a.bars; adjusted = a.adjusted; }
      const twoYearsAgo = Date.now() - 2 * 365.25 * 86_400_000;
      const read = exitRule(bars.filter((b) => b.t >= twoYearsAgo));
      const dead = deadMoney(bars);
      if (adjusted.length) read.note = `${read.note} (Old prices adjusted for a corporate action on ${adjusted.join(', ')}.)`;
      results[t] = { ...read, live, liveAt, src: s.symbol || null, adjusted, dead };
      await yieldToServer();   // zzz1373 — let other requests run between companies
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return NextResponse.json({ ok: true, market, unfinished, results, failed }, { headers: { 'Cache-Control': 'private, max-age=300' } });
}

// zzz1334 — GET /api/v1/exit-rule?market=IN|US&tickers=A,B → the owner's EMA exit rule per ticker (lib/exit-rule).
// Daily bars from the chart data cache (same source as /api/v1/ma-streak). Today's unfinished session is dropped:
// the rule counts COMPLETED daily closes only. ≤ 100 tickers a call.
import { NextRequest, NextResponse } from 'next/server';
import { cleanTicker, validTicker, type Market } from '@/lib/chart-math';
import { getDailySeries } from '@/lib/chart-data';
import { exitRule, type ExitRead } from '@/lib/exit-rule';
import { marketDate, sessionCloseUtc } from '@/lib/exchange-calendar';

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
  const results: Record<string, ExitRead & { live: number | null; liveAt: string | null }> = {};
  const failed: string[] = [];
  const deadline = Date.now() + 50_000;
  let i = 0;
  const worker = async () => {
    while (i < tickers.length && Date.now() < deadline) {
      const t = tickers[i++];
      const s = await getDailySeries(market, t, '2y').catch(() => null);
      if (!s || s.bars.length < 60) { failed.push(t); continue; }
      let bars = s.bars;
      let live: number | null = null, liveAt: string | null = null;
      const last = bars[bars.length - 1];
      if (unfinished && day(last.t) === today) { live = last.c; liveAt = today; bars = bars.slice(0, -1); }
      results[t] = { ...exitRule(bars), live, liveAt };
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return NextResponse.json({ ok: true, market, unfinished, results, failed }, { headers: { 'Cache-Control': 'private, max-age=300' } });
}

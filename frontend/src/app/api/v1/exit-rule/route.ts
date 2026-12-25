// zzz1334 — GET /api/v1/exit-rule?market=IN|US&tickers=A,B → the owner's EMA exit rule per ticker (lib/exit-rule).
// Daily bars from the chart data cache (same source as /api/v1/ma-streak). Today's unfinished session is dropped:
// the rule counts COMPLETED daily closes only. ≤ 100 tickers a call.
import { NextRequest, NextResponse } from 'next/server';
import { cleanTicker, validTicker, type Market } from '@/lib/chart-math';
import { exitReadOf, sessionState, type ExitFull } from '@/lib/exit-rule-server';
import { yieldToServer } from '@/lib/screener/yield';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const u = new URL(req.url);
  const m = String(u.searchParams.get('market') || '').toUpperCase();
  if (m !== 'IN' && m !== 'US') return NextResponse.json({ ok: false, error: 'market IN or US' }, { status: 400 });
  const market = m as Market;
  const tickers = Array.from(new Set(String(u.searchParams.get('tickers') || '').split(',').map(cleanTicker).filter((t) => t && validTicker(market, t)))).slice(0, 100);
  const session = sessionState(market), { unfinished } = session;
  const results: Record<string, ExitFull> = {};
  const failed: string[] = [];
  const deadline = Date.now() + 50_000;
  let i = 0;
  const worker = async () => {
    while (i < tickers.length && Date.now() < deadline) {
      const t = tickers[i++];
      const read = await exitReadOf(market, t, session);
      if (!read) { failed.push(t); continue; }
      results[t] = read;
      await yieldToServer();   // zzz1373 — let other requests run between companies
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return NextResponse.json({ ok: true, market, unfinished, results, failed }, { headers: { 'Cache-Control': 'private, max-age=300' } });
}

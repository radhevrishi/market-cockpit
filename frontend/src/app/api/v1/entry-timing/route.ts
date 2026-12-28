// zzz1472 — GET /api/v1/entry-timing?market=IN|US&tickers=A,B (at most 40): entry prices after the newest result or raised guidance,
// where the price stands against them, and what the test says (lib/entry-timing). `open: true` = still a question today. Read-only.
import { NextResponse } from 'next/server';
import { entryPlans } from '@/lib/entry-timing-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const kept = new Map<string, { at: number; body: Awaited<ReturnType<typeof entryPlans>> }>();
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, m = q.get('market') === 'US' ? 'US' as const : 'IN' as const;
  const list = String(q.get('tickers') || '').toUpperCase().split(',').map((t) => t.trim().replace(/^(NSE|BSE|US|IN|NASDAQ|NYSE):/, '')).filter((t) => /^[A-Z0-9][A-Z0-9&.\-_]{0,24}$/.test(t)).slice(0, 40);
  if (!list.length) return NextResponse.json({ ok: false, error: 'tickers missing' }, { status: 400 });
  const key = `${m}|${[...list].sort().join(',')}`, h = kept.get(key);
  if (h && Date.now() - h.at < 5 * 60_000) return NextResponse.json({ ok: true, market: m, rows: h.body }, { headers: { 'Cache-Control': 'private, no-cache' } });
  try {
    const body = await entryPlans(m, list);
    if (kept.size > 200) kept.clear();
    kept.set(key, { at: Date.now(), body });
    return NextResponse.json({ ok: true, market: m, rows: body }, { headers: { 'Cache-Control': 'private, no-cache' } });
  } catch (e: any) { return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 160) }, { status: 502 }); }
}

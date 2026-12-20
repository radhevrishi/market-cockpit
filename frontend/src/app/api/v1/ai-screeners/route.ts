// zzz1396 — /api/v1/ai-screeners?market=IN|US : the seven AI screens (lib/ai-screeners), worked out from the stock-screener
// snapshot + the Intelligence evidence, kept 30 minutes in memory. POST { market, tickers } = the Hold / Sell check on holdings.
import { NextResponse } from 'next/server';
import { getAiScreeners, bookCheck } from '@/lib/ai-screeners/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const m = sp.get('market') === 'US' ? 'US' : 'IN';
  try {
    const d = await getAiScreeners(m, sp.get('force') === '1');
    if (!d.universe) return NextResponse.json({ ok: false, error: 'the stock-screener snapshot is not built yet' }, { status: 503 });
    const { commandCenter, ...screens } = d;
    const payload = sp.get('view') === 'command-center' ? { market: m, hits: commandCenter } : screens;
    return NextResponse.json({ ok: true, ...payload }, { headers: { 'cache-control': 'private, max-age=60' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const m = b?.market === 'US' ? 'US' : 'IN';
    const tickers: string[] = Array.isArray(b?.tickers) ? b.tickers.map(String).filter(Boolean) : [];
    if (!tickers.length) return NextResponse.json({ ok: true, market: m, rows: [] });
    return NextResponse.json({ ok: true, market: m, rows: await bookCheck(m, tickers) });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 });
  }
}

// zzz1407 — POST /api/v1/portfolio/home-risk { holdings: [{ market, ticker, valueLocal }] } → the book's risk in EUR (lib/home-risk)
// plus the latest graded result of each US holding (Home counted India results only). Free daily prices, no AI. Owner only
// (the /api/v1/portfolio prefix is protected). Also: { add }, { resize }, { check: ["IN:TICKER"], amount } — see below. Kept 30 minutes per set of holdings + rounded weights.
import { NextRequest, NextResponse } from 'next/server';
import { cleanTicker, validTicker } from '@/lib/chart-math';
import { addRisk, pairsOf, resizeCurve, type AddRead, type Mk } from '@/lib/home-risk';
import { bookReadOf, buyChecks, historyOf, type BookLine, type Read } from '@/lib/home-risk-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const body: any = await req.json().catch(() => null);
  const hs = (Array.isArray(body?.holdings) ? body.holdings : []).slice(0, 200)
    .map((h: any) => ({ market: (h?.market === 'US' ? 'US' : 'IN') as Mk, ticker: cleanTicker(String(h?.ticker || '')), v: Number(h?.valueLocal) }))
    .filter((h: any) => h.ticker && validTicker(h.market, h.ticker) && h.v > 0) as BookLine[];
  if (!hs.length) return NextResponse.json({ ok: false, error: 'no priced holdings' }, { status: 400 });
  const adds = [...new Set((Array.isArray(body?.add) ? body.add : []).slice(0, 20).map((x: any) => String(x).toUpperCase()))] as string[];
  const amount = Math.min(100_000, Math.max(100, Number(body?.amount) || 1000));
  let read: Read, at: number;
  try { ({ read, at } = await bookReadOf(hs)); } catch (e: any) { return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 160) }, { status: 503 }); }
  const { basis, ...value } = read;
  const add: AddRead[] = basis ? (await Promise.all(adds.map(async (k) => {
    const m: Mk = k.startsWith('US:') ? 'US' : 'IN', t = cleanTicker(k.replace(/^(IN|US):/, ''));
    return t && validTicker(m, t) ? addRisk(basis, { key: t, market: m, hist: await historyOf(m, t) }, amount) : null;
  }))).filter((x): x is AddRead => !!x) : [];
  const rz = String(body?.resize || '').toUpperCase(), rm: Mk = rz.startsWith('US:') ? 'US' : 'IN';   // zzz1428 — "IN:TICKER"
  const resize = rz && basis ? resizeCurve(basis, cleanTicker(rz.replace(/^(IN|US):/, '')), rm) : null;
  const checks = [...new Set((Array.isArray(body?.check) ? body.check : []).slice(0, 20).map((x: any) => String(x).toUpperCase()))] as string[];
  const check = checks.length ? await buyChecks(checks, hs, read, amount) : [];
  return NextResponse.json({ ok: true, ...value, ...(checks.length ? { buy: check, amount } : {}), ...(body?.pairs === true && basis ? { together: pairsOf(basis) } : {}), ...(rz ? { resize } : {}), ...(adds.length ? { add, amount } : {}), builtAt: new Date(at).toISOString() }, { headers: { 'Cache-Control': 'private, no-store' } });
}

/** GET ?usResults=A,B — latest graded result per US ticker (Earnings Opportunities / bench), for the Home results card. */
export async function GET(req: NextRequest) {
  const want = new Set(String(req.nextUrl.searchParams.get('usResults') || '').toUpperCase().split(',').map((x) => x.trim()).filter(Boolean).slice(0, 100));
  if (!want.size) return NextResponse.json({ ok: false, error: 'usResults needed' }, { status: 400 });
  try {
    const { getResultPayload } = await import('@/lib/screener/latest-result-server');
    const p: any = await getResultPayload('US', async () => null);
    const src: Record<string, any> = p?.results || {};
    const results: Record<string, any> = {};
    for (const t of want) { const x = src[t]; if (x?.d) results[t] = { d: x.d, q: x.q ?? null, g: x.g ?? null, s: x.s ?? null, p: x.p ?? null, sc: x.sc ?? null }; }
    return NextResponse.json({ ok: true, results }, { headers: { 'Cache-Control': 'private, max-age=600' } });
  } catch (e: any) { return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 160) }, { status: 503 }); }
}

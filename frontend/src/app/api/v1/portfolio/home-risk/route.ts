// zzz1407 — POST /api/v1/portfolio/home-risk { holdings: [{ market, ticker, valueLocal }] } → the book's risk in EUR (lib/home-risk)
// plus the latest graded result of each US holding (Home counted India results only). Free daily prices, no AI. Owner only
// (the /api/v1/portfolio prefix is protected). Kept 30 minutes per set of holdings + rounded weights.
import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { cleanTicker, validTicker } from '@/lib/chart-math';
import { getDailySeries } from '@/lib/chart-data';
import { dailyHistory } from '@/lib/theme-cycle/server';
import { addRisk, bookRisk, fxDates, lastSessions, pairsOf, resizeCurve, riskBasis, varCheck, RISK_WINDOW, VAR_TEST_DAYS, type AddRead, type Mk, type RiskBasis, type RiskPos, type RiskRead, type Series, type VarCheck } from '@/lib/home-risk';
import { MemoLru } from '@/lib/server-memo';
import { yieldToServer } from '@/lib/screener/yield';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface Read { risk: RiskRead; check: VarCheck | null; fx: { eurUsd: number; eurInr: number; at: string }; basis: RiskBasis | null }
const memo = new MemoLru<Read>({ maxEntries: 6 });
const running = new Map<string, Promise<Read>>();   // zzz1416 — the book and the ideas ask at the same moment: one read
const TTL_MS = 30 * 60_000;
let ref: { at: number; v: Record<'NIFTY' | 'SPX' | 'EURUSD' | 'EURINR', Series | null> } | null = null;

async function references() {
  if (ref && Date.now() - ref.at < 3 * 3_600_000 && Object.values(ref.v).every(Boolean)) return ref.v;
  const from = Math.floor(Date.now() / 1000) - 800 * 86_400;   // zzz1416: 250 sessions tested, each on the 250 before it
  const [n, s, u, i] = await Promise.all(['^NSEI', '^GSPC', 'EURUSD=X', 'EURINR=X'].map((x) => dailyHistory(x, from).catch(() => null)));
  const v = { NIFTY: n ?? ref?.v.NIFTY ?? null, SPX: s ?? ref?.v.SPX ?? null, EURUSD: u ?? ref?.v.EURUSD ?? null, EURINR: i ?? ref?.v.EURINR ?? null };
  ref = { at: Date.now(), v };
  return v;
}
/** Completed days only: today's bar is still moving. */
const done = (s: Series | null): Series | null => { if (!s) return null; const t = new Date().toISOString().slice(0, 10); let n = s.d.length; while (n > 0 && s.d[n - 1] >= t) n--; return { d: s.d.slice(0, n), c: s.c.slice(0, n) }; };
const invert = (s: Series | null): Series | null => (s ? { d: s.d, c: s.c.map((x) => 1 / x) } : null);
const last = (s: Series | null) => (s && s.c.length ? s.c[s.c.length - 1] : null);

export async function POST(req: NextRequest) {
  const body: any = await req.json().catch(() => null);
  const hs = (Array.isArray(body?.holdings) ? body.holdings : []).slice(0, 200)
    .map((h: any) => ({ market: (h?.market === 'US' ? 'US' : 'IN') as Mk, ticker: cleanTicker(String(h?.ticker || '')), v: Number(h?.valueLocal) }))
    .filter((h: any) => h.ticker && validTicker(h.market, h.ticker) && h.v > 0) as Array<{ market: Mk; ticker: string; v: number }>;
  if (!hs.length) return NextResponse.json({ ok: false, error: 'no priced holdings' }, { status: 400 });
  const total: Record<Mk, number> = { IN: 0, US: 0 }; for (const h of hs) total[h.market as Mk] += h.v;
  const key = createHash('sha1').update(hs.map((h: any) => `${h.market}:${h.ticker}:${Math.round((h.v / total[h.market as Mk]) * 200)}`).sort().join('|') + `|${Math.round(Math.log(total.IN || 1) * 20)}|${Math.round(Math.log(total.US || 1) * 20)}`).digest('hex');
  const adds = [...new Set((Array.isArray(body?.add) ? body.add : []).slice(0, 20).map((x: any) => String(x).toUpperCase()))] as string[];
  const amount = Math.min(100_000, Math.max(100, Number(body?.amount) || 1000));
  const hit = memo.get(key);
  let read: Read, at = Date.now();
  if (hit && Date.now() - hit.at < TTL_MS) { read = hit.value; at = hit.at; }
  else {
    const p = running.get(key) ?? readBook(hs, key).finally(() => running.delete(key));
    running.set(key, p);
    try { read = await p; } catch (e: any) { return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 160) }, { status: 503 }); }
  }
  const { basis, ...value } = read;
  const add: AddRead[] = basis ? (await Promise.all(adds.map(async (k) => {
    const m: Mk = k.startsWith('US:') ? 'US' : 'IN', t = cleanTicker(k.replace(/^(IN|US):/, ''));
    return t && validTicker(m, t) ? addRisk(basis, { key: t, market: m, hist: await historyOf(m, t) }, amount) : null;
  }))).filter((x): x is AddRead => !!x) : [];
  const rz = String(body?.resize || '').toUpperCase(), rm: Mk = rz.startsWith('US:') ? 'US' : 'IN';   // zzz1428 — "IN:TICKER"
  const resize = rz && basis ? resizeCurve(basis, cleanTicker(rz.replace(/^(IN|US):/, '')), rm) : null;
  return NextResponse.json({ ok: true, ...value, ...(body?.pairs === true && basis ? { together: pairsOf(basis) } : {}), ...(rz ? { resize } : {}), ...(adds.length ? { add, amount } : {}), builtAt: new Date(at).toISOString() }, { headers: { 'Cache-Control': 'private, no-store' } });
}

async function historyOf(m: Mk, t: string): Promise<Series | null> {
  // zzz1416 — five years: the same stored series the sell rule reads (was a second download of two years)
  let s = await getDailySeries(m, t, '5y').catch(() => null);
  if (m === 'IN' && (!s || s.bars.length < 60)) { const b = await getDailySeries('IN', t, '5y', 'BSE').catch(() => null); if (b && b.bars.length > (s?.bars.length ?? 0)) s = b; }
  return s?.bars.length ? done({ d: s.bars.map((b) => new Date(b.t).toISOString().slice(0, 10)), c: s.bars.map((b) => b.c) }) : null;
}
async function readBook(hs: Array<{ market: Mk; ticker: string; v: number }>, key: string): Promise<Read> {
  const r = await references();
  const eurUsd = last(r.EURUSD), eurInr = last(r.EURINR);
  if (!eurUsd || !eurInr) throw new Error('euro exchange rates could not be read');
  const pos: RiskPos[] = []; let i = 0; const deadline = Date.now() + 45_000;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < hs.length) {
      const h = hs[i++];
      pos.push({ key: h.ticker, market: h.market, valueEur: h.v / (h.market === 'US' ? eurUsd : eurInr), hist: Date.now() < deadline ? await historyOf(h.market, h.ticker) : null });
      await yieldToServer();
    }
  }));
  const input = { positions: pos, index: { IN: done(r.NIFTY), US: done(r.SPX) }, fx: { IN: invert(fxDates(r.EURINR)), US: invert(fxDates(r.EURUSD)) } };
  const risk = bookRisk(input);
  await yieldToServer();
  const long = risk.ok ? riskBasis(input, RISK_WINDOW + VAR_TEST_DAYS) : null;
  const value: Read = { risk, check: long ? varCheck(long.R, long.cal) : null, basis: long ? lastSessions(long, RISK_WINDOW) : null, fx: { eurUsd, eurInr, at: r.EURUSD!.d[r.EURUSD!.d.length - 1] } };
  if (risk.ok) memo.set(key, value);
  return value;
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

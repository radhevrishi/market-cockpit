// zzz1474 — the book's risk and the check before a buy, moved out of POST /api/v1/portfolio/home-risk unchanged: the route and the daily
// action list read the same calculation and share one memory. Free daily prices, no AI. Kept 30 minutes per set of holdings + rounded weights.
import { createHash } from 'node:crypto';
import { cleanTicker, validTicker } from '@/lib/chart-math';
import { getDailySeries } from '@/lib/chart-data';
import { dailyHistory } from '@/lib/theme-cycle/server';
import { bookRisk, fxDates, lastSessions, riskBasis, varCheck, RISK_WINDOW, VAR_TEST_DAYS, type Mk, type RiskBasis, type RiskPos, type RiskRead, type Series, type VarCheck } from '@/lib/home-risk';
import { checkBuy, type BuyCheck } from '@/lib/buy-check';
import { exitReadOf } from '@/lib/exit-rule-server';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { MemoLru } from '@/lib/server-memo';
import { yieldToServer } from '@/lib/screener/yield';


export interface BookLine { market: Mk; ticker: string; v: number }
export interface Read { risk: RiskRead; check: VarCheck | null; fx: { eurUsd: number; eurInr: number; at: string }; basis: RiskBasis | null }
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

/** One read per set of holdings; throws when prices or exchange rates cannot be read. */
export async function bookReadOf(hs: BookLine[]): Promise<{ read: Read; at: number }> {
  const total: Record<Mk, number> = { IN: 0, US: 0 }; for (const h of hs) total[h.market as Mk] += h.v;
  const key = createHash('sha1').update(hs.map((h: any) => `${h.market}:${h.ticker}:${Math.round((h.v / total[h.market as Mk]) * 200)}`).sort().join('|') + `|${Math.round(Math.log(total.IN || 1) * 20)}|${Math.round(Math.log(total.US || 1) * 20)}`).digest('hex');
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return { read: hit.value, at: hit.at };
  const at = Date.now(), p = running.get(key) ?? readBook(hs, key).finally(() => running.delete(key));
  running.set(key, p);
  return { read: await p, at };
}

/** zzz1463 — body.check = ["IN:TICKER", …]: the check before a buy (lib/buy-check) of `amount` euros for each. Sector and trading from the
 *  stock list, the sell line from the owner's exit rule. A ticker that is not a listed name we know is left out. */
export async function buyChecks(keys: string[], hs: BookLine[], read: Read, amount: number): Promise<BuyCheck[]> {
  const want = keys.map((k) => ({ m: (k.startsWith('US:') ? 'US' : 'IN') as Mk, t: cleanTicker(k.replace(/^(IN|US):/, '')) })).filter((x) => x.t && validTicker(x.m, x.t));
  const need = new Set([...hs.map((h) => `${h.market}:${h.ticker}`), ...want.map((x) => `${x.m}:${x.t}`)]), rows = new Map<string, any>();
  await Promise.all((['IN', 'US'] as Mk[]).filter((m) => [...need].some((k) => k.startsWith(m))).map(async (m) => { for (const r of (await getSnapshot(m).catch(() => null))?.rows || []) { const k = `${m}:${String(r.t).toUpperCase()}`; if (need.has(k)) rows.set(k, r); } }));
  const sector = (m: Mk, t: string): string | null => { const r = rows.get(`${m}:${t}`); return r ? String(r.sec || r.ind || '') || null : null; };   // the same group as Command Center
  const perEur = (m: Mk) => (m === 'US' ? read.fx.eurUsd : read.fx.eurInr), book = hs.map((h) => ({ key: h.ticker, market: h.market, valueEur: h.v / perEur(h.market), sector: sector(h.market, h.ticker) }));
  const out: Array<BuyCheck | null> = want.map(() => null); let i = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < want.length) {
      const at = i++, { m, t } = want[at], [hist, exit] = await Promise.all([historyOf(m, t), exitReadOf(m, t).catch(() => null)]), row = rows.get(`${m}:${t}`), adv = Number(row?.adv$);
      if (!hist && !row) continue;
      out[at] = checkBuy({ key: t, market: m, amount, book, basis: read.basis, hist, sector: sector(m, t), dayEur: adv > 0 ? (adv * (m === 'IN' ? 1e7 : 1e6)) / perEur(m) : null,
        stop: exit && exit.refPct != null && exit.ref ? { pct: exit.refPct, line: exit.ref === 'EMA50' ? '50-day' : '200-day', exit: exit.status === 'EXIT' } : null });
      await yieldToServer();
    }
  }));
  return out.filter((x): x is BuyCheck => !!x);
}
export async function historyOf(m: Mk, t: string): Promise<Series | null> {
  // zzz1416 — five years: the same stored series the sell rule reads (was a second download of two years)
  let s = await getDailySeries(m, t, '5y').catch(() => null);
  if (m === 'IN' && (!s || s.bars.length < 60)) { const b = await getDailySeries('IN', t, '5y', 'BSE').catch(() => null); if (b && b.bars.length > (s?.bars.length ?? 0)) s = b; }
  return s?.bars.length ? done({ d: s.bars.map((b) => new Date(b.t).toISOString().slice(0, 10)), c: s.bars.map((b) => b.c) }) : null;
}
async function readBook(hs: BookLine[], key: string): Promise<Read> {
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


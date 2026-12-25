// zzz1407 — HOME RISK (pure): one risk read of the whole book (India + USA) in EUR, for the owner's base currency.
//
// Method (each number is reproducible from the inputs):
//   • Weights      w_i = value_i(EUR) ÷ Σ value(EUR). Cash is left out (it has no price risk); shown apart by the caller.
//   • Returns      r_i,t(EUR) = (1 + r_i,t local) × (1 + r_fx,t) − 1 on a shared calendar of weekdays (a closed market = 0 local).
//   • Book return  R_t = Σ w_i · r_i,t with TODAY'S weights (historical simulation — "today's shares held through the past year",
//                  NOT what the account really earned).
//   • VaR95 1-day  = −(5th percentile of R); CVaR95 = −mean of the days at or beyond it (≥ 60 sessions needed).
//   • Volatility   = stdev(R) × √252.
//   • Risk share   RC_i = w_i · cov(r_i, R) ÷ var(R); Σ RC_i = 100%.
//   • Beta         cov(sleeve, index) ÷ var(index), local currency, per market, on 2-session sums (thin names trade late).
//   • Independent bets = (Σ w_i σ_i ÷ σ_book)² — the diversification ratio squared (Choueifaty 2008).
// A name with less history than the window has its missing days filled with its own market's index move (said in `proxied`).
// A name with no usable history is left out and NAMED; under 80% of the value covered, nothing is shown (`ok: false`).
// Limits, stated on the card: one year of history, normal weeks dominate, India and New York close at different hours (same-day
// correlation between them is understated), no liquidity cost.

export type Mk = 'IN' | 'US';
export interface Series { d: string[]; c: number[] }
export interface RiskPos { key: string; market: Mk; valueEur: number; hist: Series | null }
export interface RiskInput { positions: RiskPos[]; index: Record<Mk, Series | null>; /** price of one local unit in EUR, by day */ fx: Record<Mk, Series | null> }

export interface RiskRead {
  ok: boolean; reason?: string; sessions: number; from: string | null; to: string | null;
  coveragePct: number; missing: string[]; proxied: string[];
  valueEur: number; volPct: number | null; var95Pct: number | null; cvar95Pct: number | null;
  worstDay: { d: string; pct: number } | null; worstWeek: { d: string; pct: number } | null;
  maxDrawdownPct: number | null; bets: number | null;
  beta: Record<Mk, number | null>;
  contrib: Array<{ key: string; market: Mk; weightPct: number; riskPct: number; volPct: number }>;
}

export const RISK_WINDOW = 250;
export const RISK_MIN_SESSIONS = 60;
export const RISK_MIN_COVERAGE = 80;

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
export function cov(a: number[], b: number[]): number {
  const ma = mean(a), mb = mean(b); let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (a.length - 1);
}
/** Linear-interpolated percentile (p in 0–1) of an unsorted list. */
export function percentile(a: number[], p: number): number {
  const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
const isWeekday = (d: string) => { const k = new Date(`${d}T00:00:00Z`).getUTCDay(); return k !== 0 && k !== 6; };

/** Daily returns by date; a jump over 60% in a day is a data break (unadjusted action), not a return → treated as missing. */
export function returnsOf(s: Series | null): Map<string, number> {
  const m = new Map<string, number>(); if (!s) return m;
  for (let i = 1; i < s.c.length; i++) { const a = s.c[i - 1], b = s.c[i]; if (!(a > 0) || !(b > 0)) continue; const r = b / a - 1; if (Math.abs(r) > 0.6) continue; m.set(s.d[i], r); }
  return m;
}

/** Returns between consecutive days of the shared calendar, from the last close on or before each day — a move on a day the calendar
 *  misses (a special session) lands on the next one instead of being lost. No entry before the first bar or over a data break. */
export function alignedReturns(s: Series | null, cal: readonly string[]): Map<string, number> {
  const m = new Map<string, number>(); if (!s) return m;
  let j = -1; let prev: number | null = null;
  cal.forEach((d, k) => {
    while (j + 1 < s.d.length && s.d[j + 1] <= d) j++;
    const v = j >= 0 && s.c[j] > 0 ? s.c[j] : null;
    if (k > 0 && prev != null && v != null) { const r = v / prev - 1; if (Math.abs(r) <= 0.6) m.set(d, r); }
    prev = v;
  });
  return m;
}
export function bookRisk(input: RiskInput, window = RISK_WINDOW): RiskRead {
  const pos = input.positions.filter((p) => p.valueEur > 0);
  const total = pos.reduce((a, p) => a + p.valueEur, 0);
  const none = (reason: string, x: Partial<RiskRead> = {}): RiskRead => ({ ok: false, reason, sessions: 0, from: null, to: null, coveragePct: 0, missing: [], proxied: [], valueEur: total,
    volPct: null, var95Pct: null, cvar95Pct: null, worstDay: null, worstWeek: null, maxDrawdownPct: null, bets: null, beta: { IN: null, US: null }, contrib: [], ...x });
  if (!pos.length || !(total > 0)) return none('No priced holdings.');
  const markets = [...new Set(pos.map((p) => p.market))];
  for (const m of markets) { if (!input.index[m]) return none(`No ${m === 'IN' ? 'Nifty' : 'S&P 500'} history right now.`); if (!input.fx[m]) return none(`No ${m === 'IN' ? 'rupee' : 'dollar'} / euro history right now.`); }
  const idx = Object.fromEntries(markets.map((m) => [m, returnsOf(input.index[m])])) as Record<Mk, Map<string, number>>;
  // shared calendar: weekdays on which at least one of the held markets traded, up to the last day EVERY held market has closed
  const lastCommon = markets.map((m) => { const d = input.index[m]!.d; return d[d.length - 1]; }).sort()[0];
  const cal0 = [...new Set(markets.flatMap((m) => [...idx[m].keys()]))].filter((d) => isWeekday(d) && d <= lastCommon).sort().slice(-(window + 1));
  const cal = cal0.slice(1);   // the first day is only the base of the first return
  const ixA = Object.fromEntries(markets.map((m) => [m, alignedReturns(input.index[m], cal0)])) as Record<Mk, Map<string, number>>;
  const fxA = Object.fromEntries(markets.map((m) => [m, alignedReturns(input.fx[m], cal0)])) as Record<Mk, Map<string, number>>;
  if (cal.length < RISK_MIN_SESSIONS) return none(`Only ${cal.length} shared sessions — ${RISK_MIN_SESSIONS} needed.`);
  const missing: string[] = [], proxied: string[] = [];
  const rows: Array<{ p: RiskPos; r: number[] }> = [];
  for (const p of pos) {
    const own = alignedReturns(p.hist, cal0);
    const have = own.size, lastBar = p.hist?.d[p.hist.d.length - 1] ?? '';
    if (have < RISK_MIN_SESSIONS / 2 || lastBar < cal[Math.max(0, cal.length - 10)]) { missing.push(p.key); continue; }   // too new, or prices stopped
    if (have < cal.length * 0.9) proxied.push(p.key);
    rows.push({ p, r: cal.map((d) => { const f = fxA[p.market].get(d) ?? 0; const l = own.get(d) ?? ixA[p.market].get(d) ?? 0; return (1 + l) * (1 + f) - 1; }) });
  }
  const covered = rows.reduce((a, x) => a + x.p.valueEur, 0);
  const coveragePct = (covered / total) * 100;
  if (coveragePct < RISK_MIN_COVERAGE) return none(`Price history covers only ${coveragePct.toFixed(0)}% of the book (${RISK_MIN_COVERAGE}% needed).`, { coveragePct, missing });
  const w = rows.map((x) => x.p.valueEur / covered);
  const R = cal.map((_, t) => rows.reduce((a, x, i) => a + w[i] * x.r[t], 0));
  const vR = cov(R, R), sd = Math.sqrt(vR);
  const q = percentile(R, 0.05), tail = R.filter((x) => x <= q);
  let peak = 1, eq = 1, dd = 0; for (const r of R) { eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1); }
  let wd = 0; R.forEach((r, i) => { if (r < R[wd]) wd = i; });
  let ww: { d: string; pct: number } | null = null;
  for (let i = 4; i < R.length; i++) { const x = R.slice(i - 4, i + 1).reduce((a, r) => a * (1 + r), 1) - 1; if (!ww || x < ww.pct) ww = { d: cal[i], pct: x }; }
  const sds = rows.map((x) => Math.sqrt(cov(x.r, x.r)));
  const contrib = rows.map((x, i) => ({ key: x.p.key, market: x.p.market, weightPct: w[i] * 100, riskPct: vR > 0 ? (w[i] * cov(x.r, R) / vR) * 100 : 0, volPct: sds[i] * Math.sqrt(252) * 100 })).sort((a, b) => b.riskPct - a.riskPct);
  const two = (a: number[]) => { const o: number[] = []; for (let i = 1; i < a.length; i += 2) o.push(a[i] + a[i - 1]); return o; };
  const beta: Record<Mk, number | null> = { IN: null, US: null };
  for (const m of markets) {
    const days = cal; const rs = rows.filter((x) => x.p.market === m); const sum = rs.reduce((a, x) => a + x.p.valueEur, 0);
    if (days.length < RISK_MIN_SESSIONS || !(sum > 0)) continue;
    const maps = rs.map((x) => alignedReturns(x.p.hist, cal0));
    const sl = two(days.map((d) => rs.reduce((a, x, i) => a + (x.p.valueEur / sum) * (maps[i].get(d) ?? ixA[m].get(d) ?? 0), 0))), ix = two(days.map((d) => ixA[m].get(d) ?? 0));
    const vi = cov(ix, ix); if (vi > 0) beta[m] = cov(sl, ix) / vi;
  }
  const weighted = w.reduce((a, x, i) => a + x * sds[i], 0);
  return { ok: true, sessions: cal.length, from: cal[0], to: cal[cal.length - 1], coveragePct, missing, proxied, valueEur: total,
    volPct: sd * Math.sqrt(252) * 100, var95Pct: Math.max(0, -q * 100), cvar95Pct: Math.max(0, -mean(tail) * 100),
    worstDay: { d: cal[wd], pct: R[wd] * 100 }, worstWeek: ww ? { d: ww.d, pct: ww.pct * 100 } : null, maxDrawdownPct: dd * 100,
    bets: sd > 0 ? (weighted / sd) ** 2 : null, beta, contrib };
}

export interface Stress { id: string; label: string; eur: number; how: string }
/** What-if losses in EUR. Market shocks go through each sleeve's beta; currency shocks are a plain translation of the value. */
export function stressBook(x: { inEur: number; usEur: number; usCashEur: number; beta: Record<Mk, number | null> }): Stress[] {
  const out: Stress[] = [];
  if (x.inEur > 0 && x.beta.IN != null) out.push({ id: 'in10', label: 'Nifty −10%', eur: -0.10 * x.beta.IN * x.inEur, how: `India holdings × beta ${x.beta.IN.toFixed(2)} × −10%` });
  if (x.usEur > 0 && x.beta.US != null) out.push({ id: 'us10', label: 'S&P 500 −10%', eur: -0.10 * x.beta.US * x.usEur, how: `US holdings × beta ${x.beta.US.toFixed(2)} × −10%` });
  const usd = x.usEur + x.usCashEur;
  if (usd > 0) out.push({ id: 'usd8', label: 'Dollar −8% vs euro', eur: -0.08 * usd, how: 'dollar holdings + dollar cash × −8% (share prices unchanged)' });
  if (x.inEur > 0) out.push({ id: 'inr8', label: 'Rupee −8% vs euro', eur: -0.08 * x.inEur, how: 'India holdings × −8% (share prices unchanged)' });
  return out;
}

// ── zzz1416: the basis of the read (kept on the server for the two questions below) ──
export interface RiskBasis { cal: string[]; R: number[]; rows: Array<{ key: string; market: Mk; valueEur: number; r: number[] }>; covered: number; fx: Record<Mk, Map<string, number>> }
/** The same shared-calendar euro returns bookRisk uses, over `window` sessions. Null when the book cannot be read. */
export function riskBasis(input: RiskInput, window = RISK_WINDOW): RiskBasis | null {
  const pos = input.positions.filter((p) => p.valueEur > 0), markets = [...new Set(pos.map((p) => p.market))];
  if (!pos.length || markets.some((m) => !input.index[m] || !input.fx[m])) return null;
  const lastCommon = markets.map((m) => { const d = input.index[m]!.d; return d[d.length - 1]; }).sort()[0];
  const cal0 = [...new Set(markets.flatMap((m) => [...returnsOf(input.index[m]).keys()]))].filter((d) => isWeekday(d) && d <= lastCommon).sort().slice(-(window + 1)), cal = cal0.slice(1);
  if (cal.length < RISK_MIN_SESSIONS) return null;
  // both currencies, also one the book does not hold yet: a candidate may be the first name in that market
  const fx = Object.fromEntries((['IN', 'US'] as Mk[]).map((m) => [m, alignedReturns(input.fx[m], cal0)])) as Record<Mk, Map<string, number>>;
  const ix = Object.fromEntries(markets.map((m) => [m, alignedReturns(input.index[m], cal0)])) as Record<Mk, Map<string, number>>;
  const recent = cal[Math.max(0, cal.length - 10)], rows: RiskBasis['rows'] = [];
  for (const p of pos) {
    const own = alignedReturns(p.hist, cal0), lastBar = p.hist?.d[p.hist.d.length - 1] ?? '';
    if (own.size < RISK_MIN_SESSIONS / 2 || lastBar < recent) continue;
    rows.push({ key: p.key, market: p.market, valueEur: p.valueEur, r: cal.map((d) => (1 + (own.get(d) ?? ix[p.market].get(d) ?? 0)) * (1 + (fx[p.market].get(d) ?? 0)) - 1) });
  }
  const covered = rows.reduce((a, x) => a + x.valueEur, 0);
  if (covered < pos.reduce((a, p) => a + p.valueEur, 0) * (RISK_MIN_COVERAGE / 100)) return null;
  return { cal, rows, covered, fx, R: cal.map((_, t) => rows.reduce((a, x) => a + (x.valueEur / covered) * x.r[t], 0)) };
}
const cvarOf = (R: number[]) => { const q = percentile(R, 0.05), t = R.filter((x) => x <= q); return -mean(t); };
/** zzz1463 — sums of two sessions: India and New York close at different hours. */
export const twoDay = (r: readonly number[]) => { const o: number[] = []; for (let i = 1; i < r.length; i += 2) o.push(r[i] + r[i - 1]); return o; };
export const corrOf = (a: number[], b: number[]) => corr(a, b);
const corr = (a: number[], b: number[]) => { const x = cov(a, a), y = cov(b, b); return x > 0 && y > 0 ? cov(a, b) / Math.sqrt(x * y) : 0; };

export interface AddRead {
  key: string; market: Mk; ok: boolean; reason?: string; sessions: number;
  /** euros more (+) or less (−) lost on an average bad day (worst 5%) after buying `amount` with new money */
  addEur: number | null;
  /** the same for `amount` spread over today's holdings: the yardstick */
  bookEur: number | null;
  corrBook: number | null;
  like: { key: string; corr: number } | null;
}
/** What does buying `amount` euros of a name add to a bad day? ΔCVaR = (V + a)·CVaR(blend) − V·CVaR(book), over the days the name traded. */
export function addRisk(b: RiskBasis, cand: { key: string; market: Mk; hist: Series | null }, amount = 1000): AddRead {
  const out = (reason: string, sessions = 0): AddRead => ({ key: cand.key, market: cand.market, ok: false, reason, sessions, addEur: null, bookEur: null, corrBook: null, like: null });
  if (!cand.hist?.c.length) return out('no price history');
  if (cand.hist.d[cand.hist.d.length - 1] < b.cal[Math.max(0, b.cal.length - 10)]) return out('its prices stopped');
  if (!b.fx[cand.market].size) return out('no exchange-rate history');
  const own = alignedReturns(cand.hist, b.cal), at = b.cal.map((d, i) => (own.has(d) ? i : -1)).filter((i) => i >= 0);
  if (at.length < RISK_MIN_SESSIONS) return out(`only ${at.length} sessions of prices, ${RISK_MIN_SESSIONS} needed`, at.length);
  const X = at.map((i) => (1 + own.get(b.cal[i])!) * (1 + (b.fx[cand.market].get(b.cal[i]) ?? 0)) - 1), B = at.map((i) => b.R[i]), V = b.covered, w = amount / (V + amount);
  const base = cvarOf(B), mix = cvarOf(B.map((x, i) => (1 - w) * x + w * X[i]));
  let like: AddRead['like'] = null;
  for (const h of b.rows) { if (h.key === cand.key && h.market === cand.market) continue; const c = corr(X, at.map((i) => h.r[i])); if (!like || c > like.corr) like = { key: h.key, corr: c }; }
  return { key: cand.key, market: cand.market, ok: true, sessions: at.length, addEur: (V + amount) * mix - V * base, bookEur: amount * base, corrBook: corr(X, B), like: like && like.corr >= 0.5 ? like : null };
}

export interface ResizeRead { key: string; market: Mk; valueEur: number; baseEur: number; /** size in % of today → average loss on the worst 1 day in 20, euros */ curve: Array<{ pct: number; eur: number }> }
/** zzz1428 — what if a holding were smaller or bigger? Replays the same days with that holding at 0–200% of today's size; the money goes
 *  to or comes from cash (which has no price risk). Positive = euros lost. */
export function resizeCurve(b: RiskBasis, key: string, market: Mk, step = 5): ResizeRead | null {
  const h = b.rows.find((x) => x.key === key && x.market === market); if (!h) return null;
  const at = (f: number) => cvarOf(b.R.map((r, t) => b.covered * r + (f - 1) * h.valueEur * h.r[t]));
  const curve: ResizeRead['curve'] = []; for (let p = 0; p <= 200; p += step) curve.push({ pct: p, eur: at(p / 100) });
  return { key, market, valueEur: h.valueEur, baseEur: at(1), curve };
}

export interface VarCheck { days: number; worse: number; expected: number; pValue: number; ok: boolean; from: string; to: string; scaled: { worse: number; pValue: number; varPct: number } | null }
const chi1 = (lr: number) => { const z = Math.sqrt(Math.max(0, lr)); const t = 1 / (1 + 0.3275911 * (z / Math.SQRT2)); return Math.min(1, ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2)); };
/** Kupiec's test: chance of a miss count this far from the expected share when the number is right. */
export function kupiec(n: number, x: number, p = 0.05): number {
  const l = (q: number) => (n - x) * (q < 1 ? Math.log(1 - q) : 0) + (x ? x * Math.log(q) : 0);
  return chi1(-2 * (l(p) - l(x / n)));
}
export const VAR_TEST_DAYS = 250, VAR_MAX_WORSE = 20;
/** Was the bad-day number right? For each of the last 250 sessions the number is worked out from the sessions BEFORE it (as Home would
 *  have shown it for today's holdings), then compared with what that day brought. 12–13 worse days are expected; over 20 = too low.
 *  `scaled` = the same number with each past day resized to today's volatility (used instead when the plain one fails). */
export function varCheck(R: number[], cal: readonly string[], window = RISK_WINDOW): VarCheck | null {
  const n = R.length - window; if (n < 100) return null;
  const s: number[] = []; let v = cov(R.slice(0, 60), R.slice(0, 60));
  for (const x of R) { s.push(Math.sqrt(v)); v = 0.94 * v + 0.06 * x * x; }   // s[t] uses the days before t only
  const now = Math.sqrt(v), scaledAt = (t: number, sd: number) => percentile(R.slice(t - window, t).map((x, i) => (x / s[t - window + i]) * sd), 0.05);
  const from = Math.max(window, R.length - VAR_TEST_DAYS); let worse = 0, sw = 0;
  for (let t = from; t < R.length; t++) { if (R[t] < percentile(R.slice(t - window, t), 0.05)) worse++; if (R[t] < scaledAt(t, s[t])) sw++; }
  const days = R.length - from;
  return { days, worse, expected: days * 0.05, pValue: kupiec(days, worse), ok: worse <= (VAR_MAX_WORSE * days) / VAR_TEST_DAYS, from: cal[from], to: cal[cal.length - 1], scaled: { worse: sw, pValue: kupiec(days, sw), varPct: Math.max(0, -scaledAt(R.length, now) * 100) } };
}
/** Names that move together after the market's own move is taken out (correlation of what the book's average does not explain). */
export function twins(b: RiskBasis, min = 0.35): Array<{ a: string; b: string; corr: number }> {
  const res = b.rows.map((x) => { const V = cov(b.R, b.R), be = V > 0 ? cov(x.r, b.R) / V : 0; return x.r.map((v, i) => v - be * b.R[i]); });
  const out: Array<{ a: string; b: string; corr: number }> = [];
  for (let i = 0; i < res.length; i++) for (let j = i + 1; j < res.length; j++) { if (b.rows[i].market !== b.rows[j].market) continue; const c = corr(res[i], res[j]); if (c >= min) out.push({ a: b.rows[i].key, b: b.rows[j].key, corr: Math.round(c * 100) / 100 }); }
  return out.sort((x, y) => y.corr - x.corr);
}
/** zzz1431 — how alike the holdings move: the value-weighted average correlation and the closest pairs, on 2-session sums (India and New York
 *  close at different hours, so single days understate the link between them). */
export function pairsOf(b: RiskBasis, top = 6): { avg: number | null; pairs: Array<{ a: string; am: Mk; b: string; bm: Mk; corr: number; weightPct: number }> } {
  const two = b.rows.map((x) => twoDay(x.r)), all: Array<{ a: string; am: Mk; b: string; bm: Mk; corr: number; weightPct: number }> = []; let s = 0, w = 0;
  for (let i = 0; i < two.length; i++) for (let j = i + 1; j < two.length; j++) {
    const c = corr(two[i], two[j]), k = b.rows[i].valueEur * b.rows[j].valueEur; s += c * k; w += k;
    all.push({ a: b.rows[i].key, am: b.rows[i].market, b: b.rows[j].key, bm: b.rows[j].market, corr: Math.round(c * 100) / 100, weightPct: ((b.rows[i].valueEur + b.rows[j].valueEur) / b.covered) * 100 });
  }
  return { avg: w > 0 ? s / w : null, pairs: all.sort((x, y) => y.corr - x.corr).slice(0, top) };
}
/** The last `n` sessions of a longer basis. */
export const lastSessions = (b: RiskBasis, n: number): RiskBasis => ({ ...b, cal: b.cal.slice(-n), R: b.R.slice(-n), rows: b.rows.map((x) => ({ ...x, r: x.r.slice(-n) })) });
// Yahoo stamps a currency day at midnight LONDON: 23:00 UTC of the day before in summer. Put it back on its own date.
const londonDay = (d: string) => { const h = Number(new Date(`${d}T12:00:00Z`).toLocaleString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hour12: false })); return h === 13 ? new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : d; };
export const fxDates = (s: Series | null): Series | null => (s ? { d: s.d.map(londonDay), c: s.c } : null);

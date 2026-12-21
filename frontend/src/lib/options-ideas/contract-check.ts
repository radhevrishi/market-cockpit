// zzz1402 — Option contract checker (the owner's four options PDFs as rules). Pure: chain + spot + chart facts in, ranked contracts out.
// Each contract is checked against the 10-point list; "meets all" = no FAIL. Probability = chance the stock finishes past break-even at
// expiry under the option's own implied volatility (what the market prices in) — it is NOT a forecast of our setup's edge.
import { bs, ncdf, type Chain, type ChainQuote, type Mkt } from './options';

export type CheckState = 'pass' | 'warn' | 'fail' | 'unknown';
export interface Check { id: string; label: string; state: CheckState; value: string; rule: string }
export interface ContractRow {
  expiry: string; dte: number; strike: number; side: 'call' | 'put';
  bid: number | null; ask: number | null; mid: number; last: number | null;
  spreadPct: number | null; iv: number | null; ivSource: 'quote' | 'implied' | null; delta: number | null;
  oi: number | null; volume: number | null; bidSize: number | null;
  otmPct: number; breakEven: number; movePct: number; expectedMovePct: number | null;
  probability: number | null; costPerContract: number; multiplier: number; exitLoss: number | null;
  checks: Check[]; passes: number; warns: number; fails: number; meetsAll: boolean; score: number;
}
export interface ChartFacts {
  close: number; ema9: number | null; ema21: number | null; ema9Rising: boolean | null; ema21Rising: boolean | null; sma50: number | null;
  index?: { name: string; close: number; ema9: number | null; ema21: number | null } | null;
  hv20?: number | null;
}
export interface CheckInput {
  chain: Chain; spot: number; market: Mkt; side: 'call' | 'put'; now: Date;
  multiplier: number; catalystDate?: string | null; budget?: number | null; contracts?: number; chart?: ChartFacts | null;
}
export interface CheckResult { side: 'call' | 'put'; spot: number; rows: ContractRow[]; chartChecks: Check[]; scanned: number; note: string | null }

const R: Record<Mkt, number> = { US: 0.04, IN: 0.065 };
const fmt = (x: number, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('en-US', { maximumFractionDigits: d });
const ok = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x);

/** Implied volatility from a price by bisection (0.01 … 5.0). null when the price is outside what any volatility gives. */
export function impliedVol(price: number, S: number, K: number, T: number, r: number, call: boolean): number | null {
  if (!(price > 0) || !(T > 0)) return null;
  const intr = call ? Math.max(0, S - K * Math.exp(-r * T)) : Math.max(0, K * Math.exp(-r * T) - S);
  if (price <= intr + 1e-9) return null;
  let lo = 0.01, hi = 5;
  if (bs(S, K, T, r, hi, call).price < price) return null;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (bs(S, K, T, r, mid, call).price > price) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

/** Chance the stock finishes beyond break-even at expiry (lognormal, the option's IV). */
export function probBeyond(S: number, be: number, T: number, r: number, iv: number, call: boolean): number {
  const d2 = (Math.log(S / be) + (r - iv * iv / 2) * T) / (iv * Math.sqrt(T));
  return call ? ncdf(d2) : ncdf(-d2);
}

export function spreadTier(p: number | null, bid: number | null): { state: CheckState; word: string } {
  if (!ok(bid) || bid <= 0) return { state: 'fail', word: 'no bid — you may not be able to sell' };
  if (p == null) return { state: 'unknown', word: 'not known' };
  if (p < 3) return { state: 'pass', word: 'excellent' };
  if (p < 5) return { state: 'pass', word: 'good' };
  if (p < 10) return { state: 'warn', word: 'caution' };
  if (p < 15) return { state: 'fail', word: 'expensive' };
  return { state: 'fail', word: 'avoid' };
}

function contractChecks(c: Omit<ContractRow, 'checks' | 'passes' | 'warns' | 'fails' | 'meetsAll' | 'score'>, inp: CheckInput): Check[] {
  const out: Check[] = [];
  const cat = inp.catalystDate && /^\d{4}-\d{2}-\d{2}/.test(inp.catalystDate) ? inp.catalystDate.slice(0, 10) : null;
  const today = inp.now.toISOString().slice(0, 10);
  out.push({ id: 'catalyst', label: 'Catalyst before expiry', rule: 'An expected catalyst (results, event) falls before expiry',
    state: !cat || cat < today ? 'unknown' : cat <= c.expiry ? 'pass' : 'fail',
    value: !cat || cat < today ? 'no dated catalyst known' : cat <= c.expiry ? `results ${cat} — before expiry` : `results ${cat} — after expiry` });
  out.push({ id: 'dte', label: 'Days to expiry', rule: 'About 90 days (60–120 fine)', value: `${c.dte} days`,
    state: c.dte >= 60 && c.dte <= 120 ? 'pass' : (c.dte >= 40 && c.dte < 60) || (c.dte > 120 && c.dte <= 200) ? 'warn' : 'fail' });
  out.push({ id: 'strike', label: 'Strike distance', rule: 'Less than 10% out of the money', value: c.otmPct <= 0 ? `${fmt(-c.otmPct)}% in the money` : `${fmt(c.otmPct)}% out of the money`,
    state: c.otmPct < -10 ? 'warn' : c.otmPct < 10 ? 'pass' : c.otmPct < 15 ? 'warn' : 'fail' });
  out.push({ id: 'iv', label: 'Implied volatility', rule: 'Relatively low — under 50%, 50–60% caution',
    value: c.iv == null ? 'not known' : `${fmt(c.iv * 100, 0)}%${c.ivSource === 'implied' ? ' (worked out from the price)' : ''}${inp.chart?.hv20 ? ` · stock moved ${fmt(inp.chart.hv20 * 100, 0)}% (20-day)` : ''}`,
    state: c.iv == null ? 'unknown' : c.iv < 0.5 ? 'pass' : c.iv <= 0.6 ? 'warn' : 'fail' });
  const t = spreadTier(c.spreadPct, c.bid);
  out.push({ id: 'spread', label: 'Bid-ask spread', rule: '(ask − bid) ÷ mid: under 3 excellent, 3–5 good, 5–10 caution, 10–15 expensive, over 15 avoid',
    value: c.spreadPct == null ? t.word : `${fmt(c.spreadPct)}% · ${t.word}`, state: t.state });
  out.push({ id: 'oi', label: 'Open interest', rule: '1,000+ preferred, under 100 is a warning', value: c.oi == null ? 'not known' : fmt(c.oi, 0),
    state: c.oi == null ? 'unknown' : c.oi >= 1000 ? 'pass' : c.oi >= 100 ? 'warn' : 'fail' });
  out.push({ id: 'volume', label: 'Volume today', rule: '100+ preferred, under 10 is a warning', value: c.volume == null ? 'not known' : fmt(c.volume, 0),
    state: c.volume == null ? 'unknown' : c.volume >= 100 ? 'pass' : c.volume >= 10 ? 'warn' : 'fail' });
  const need = (inp.contracts ?? 1) * c.multiplier;
  out.push({ id: 'bidsize', label: 'Bid size', rule: 'Enough buyers at the bid for your exit', value: c.bidSize == null ? 'not given by this data source' : `${fmt(c.bidSize, 0)} (you need ${fmt(need, 0)})`,
    state: c.bidSize == null ? 'unknown' : c.bidSize >= need ? 'pass' : c.bidSize > 0 ? 'warn' : 'fail' });
  const ratio = c.expectedMovePct ? Math.abs(c.movePct) / c.expectedMovePct : null;
  out.push({ id: 'breakeven', label: 'Break-even reachable', rule: 'Move needed to break-even within the move the option market expects by expiry',
    value: `${fmt(c.breakEven, 2)} · needs ${c.movePct >= 0 ? '+' : ''}${fmt(c.movePct)}%${c.expectedMovePct ? ` vs expected ±${fmt(c.expectedMovePct)}%` : ''}`,
    state: (inp.side === 'call' ? c.movePct <= 0 : c.movePct >= 0) ? 'pass' : ratio == null ? 'unknown' : ratio <= 0.75 ? 'pass' : ratio <= 1.25 ? 'warn' : 'fail' });
  const cost = c.costPerContract * (inp.contracts ?? 1);
  out.push({ id: 'size', label: 'Position size', rule: 'You can afford to lose the whole premium', value: inp.budget ? `cost ${fmt(cost, 0)} of ${fmt(inp.budget, 0)} you set` : `cost ${fmt(cost, 0)} per ${inp.contracts && inp.contracts > 1 ? inp.contracts + ' contracts' : 'contract'} — set a budget to check`,
    state: !inp.budget ? 'unknown' : cost <= inp.budget ? 'pass' : 'fail' });
  return out;
}

export function chartChecks(ch: ChartFacts | null | undefined, side: 'call' | 'put'): Check[] {
  if (!ch) return [];
  const up = side === 'call';
  const above = (a: number, b: number | null) => b == null ? null : up ? a > b : a < b;
  const st = (x: boolean | null): CheckState => x == null ? 'unknown' : x ? 'pass' : 'fail';
  const out: Check[] = [];
  const e9 = above(ch.close, ch.ema9), e21 = above(ch.close, ch.ema21);
  const rising = up ? ch.ema9Rising && ch.ema21Rising : ch.ema9Rising === false && ch.ema21Rising === false;
  out.push({ id: 'ema', label: up ? 'Stock above rising 9 / 21 EMA' : 'Stock below falling 9 / 21 EMA', rule: up ? 'Close above the 9- and 21-day EMA, both rising' : 'Close below the 9- and 21-day EMA, both falling',
    value: `close ${fmt(ch.close, 2)} · EMA9 ${ch.ema9 == null ? '—' : fmt(ch.ema9, 2)} · EMA21 ${ch.ema21 == null ? '—' : fmt(ch.ema21, 2)}${ch.ema9Rising == null ? '' : up ? (rising ? ' · rising' : ' · not both rising') : (rising ? ' · falling' : ' · not both falling')}`,
    state: e9 == null || e21 == null ? 'unknown' : e9 && e21 && rising ? 'pass' : e9 || e21 ? 'warn' : 'fail' });
  out.push({ id: 'sma50', label: 'Versus the 50-day', rule: 'Note where the 50-day line is', value: ch.sma50 == null ? 'not known' : `${fmt((ch.close / ch.sma50 - 1) * 100)}% ${ch.close >= ch.sma50 ? 'above' : 'below'} the 50-day`,
    state: st(above(ch.close, ch.sma50)) === 'fail' ? 'warn' : st(above(ch.close, ch.sma50)) });
  if (ch.index) {
    const i9 = above(ch.index.close, ch.index.ema9), i21 = above(ch.index.close, ch.index.ema21);
    out.push({ id: 'index', label: `Index (${ch.index.name}) ${up ? 'above' : 'below'} its 9 / 21 EMA`, rule: 'The market is going your way',
      value: `${ch.index.name} ${fmt(ch.index.close, 2)} · EMA9 ${ch.index.ema9 == null ? '—' : fmt(ch.index.ema9, 2)} · EMA21 ${ch.index.ema21 == null ? '—' : fmt(ch.index.ema21, 2)}`,
      state: i9 == null || i21 == null ? 'unknown' : i9 && i21 ? 'pass' : i9 || i21 ? 'warn' : 'fail' });
  }
  return out;
}

const WEIGHT: Record<CheckState, number> = { pass: 2, warn: 1, fail: 0, unknown: 1 };

export function checkContracts(inp: CheckInput): CheckResult {
  const { chain, spot, side, now, market } = inp;
  const call = side === 'call', r = R[market];
  const rows: ContractRow[] = [];
  let scanned = 0;
  for (const expiry of chain.expiries) {
    const dte = Math.round((Date.parse(expiry + 'T21:00:00Z') - now.getTime()) / 86_400_000);
    if (dte < 20 || dte > 220) continue;
    const T = dte / 365;
    const book = chain.byExpiry[expiry];
    if (!book) continue;
    for (const q of (call ? book.calls : book.puts) as ChainQuote[]) {
      const otmPct = (call ? q.strike / spot - 1 : 1 - q.strike / spot) * 100;
      if (otmPct < -15 || otmPct > 20) continue;
      scanned++;
      const bid = ok(q.bid) && q.bid > 0 ? q.bid : null, ask = ok(q.ask) && q.ask > 0 ? q.ask : null;
      const mid = bid != null && ask != null ? (bid + ask) / 2 : ask ?? (ok(q.last) && q.last > 0 ? q.last : null);
      if (mid == null) continue;
      const pay = ask ?? mid;
      const spreadPct = bid != null && ask != null ? (ask - bid) / mid * 100 : null;
      let iv: number | null = ok(q.iv) && q.iv > 0.01 && q.iv < 5 ? q.iv : null; let ivSource: ContractRow['ivSource'] = iv ? 'quote' : null;
      if (iv == null) { iv = impliedVol(mid, spot, q.strike, T, r, call); ivSource = iv ? 'implied' : null; }
      const breakEven = call ? q.strike + pay : q.strike - pay;
      const movePct = (breakEven / spot - 1) * 100;
      const expectedMovePct = iv ? iv * Math.sqrt(T) * 100 : null;
      const probability = iv && breakEven > 0 ? probBeyond(spot, breakEven, T, r, iv, call) : null;
      const delta = iv ? bs(spot, q.strike, T, r, iv, call).delta : null;
      const base = { expiry, dte, strike: q.strike, side, bid, ask, mid, last: ok(q.last) ? q.last : null, spreadPct, iv, ivSource, delta,
        oi: ok(q.oi) ? q.oi : null, volume: ok(q.volume) ? q.volume : null, bidSize: ok(q.bidSize) ? q.bidSize : null,
        otmPct, breakEven, movePct, expectedMovePct, probability, costPerContract: pay * inp.multiplier, multiplier: inp.multiplier,
        exitLoss: bid != null && ask != null ? (ask - bid) * inp.multiplier * (inp.contracts ?? 1) : null };
      const checks = contractChecks(base, inp);
      const passes = checks.filter(c => c.state === 'pass').length, warns = checks.filter(c => c.state === 'warn').length, fails = checks.filter(c => c.state === 'fail').length;
      const score = Math.round(checks.reduce((a, c) => a + WEIGHT[c.state], 0) / (checks.length * 2) * 100);
      rows.push({ ...base, checks, passes, warns, fails, meetsAll: fails === 0, score });
    }
  }
  // zzz1404 — fewer failed rules first (a contract with no bid used to top the list on score alone)
  rows.sort((a, b) => Number(b.meetsAll) - Number(a.meetsAll) || a.fails - b.fails || Number(b.bid != null) - Number(a.bid != null) || b.score - a.score || (b.probability ?? 0) - (a.probability ?? 0) || (a.spreadPct ?? 99) - (b.spreadPct ?? 99));
  const noBid = rows.filter((r) => r.bid == null).length;
  const note = !rows.length ? (scanned ? 'Contracts were found but none had a usable price.' : 'No contracts 20–220 days out within −15% … +20% of the price.')
    : noBid > rows.length / 2 ? `${noBid} of ${rows.length} contracts show no live bid — the market is probably closed. Spread, bid and probability checks are reliable only during trading hours.` : null;
  return { side, spot, rows, chartChecks: chartChecks(inp.chart, side), scanned, note };
}

/** EMA series' last value and whether it rose over the last `look` sessions. */
export function emaFacts(closes: number[], n: number, look = 5): { v: number | null; rising: boolean | null } {
  if (closes.length < n + look) return { v: null, rising: null };
  const k = 2 / (n + 1);
  let e = closes.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const series: number[] = [];
  for (let i = n; i < closes.length; i++) { e = closes[i] * k + e * (1 - k); series.push(e); }
  const v = series[series.length - 1], prev = series[series.length - 1 - look];
  return { v, rising: prev == null ? null : v > prev };
}

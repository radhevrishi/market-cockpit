// ═══════════════════════════════════════════════════════════════════════════
// EARNINGS GRADES — TRACK RECORD (India).                           (zzz1364)
//
// Did a BLOCKBUSTER / STRONG grade beat the market afterwards, and by how much more than MIXED and AVOID?
// Entry = the close of the first session AFTER the filing date (the grade is known by then; the first-day jump is
// reported separately as the reaction). Returns are chained from NSE's own daily close ÷ previous close, which NSE
// adjusts on ex-dates, so splits and bonuses do not show as crashes. Benchmark over the same
// sessions = Nifty Smallcap 250 ETF for companies under ₹30,000 Cr, Nifty 50 ETF above (zzz1410; was the Nifty 50 for all). Pure: the server passes the grades and the per-session ratios.
// The old "BLOCKBUSTER backtest" route read graded:v8 keys that nothing has written since v9 — it is replaced by this.
// ═══════════════════════════════════════════════════════════════════════════

import { ROUND_TRIP_COST } from './screener/strong-history';

export const TR_HORIZONS = [5, 20, 60] as const;
export type TrTier = 'BLOCKBUSTER' | 'STRONG' | 'MIXED' | 'AVOID';
export const TR_TIERS: readonly TrTier[] = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'];
export const TR_BENCH = 'NIFTYBEES';
/** zzz1410 — small and mid caps are judged against the Nifty Smallcap 250 ETF (large caps against the Nifty 50 ETF). */
export const TR_BENCH_SMALL = 'HDFCSML250';
export const TR_LARGE_CR = 30_000;
/** zzz1414c — `cost` = assumed cost of buying and selling once, in % (same figure as the Home strong-close test). */
export interface TrRules { small: string; big: string; large: number; investable: number; cost: number }
export const TR_RULES: Record<'IN' | 'US', TrRules> = {
  IN: { small: TR_BENCH_SMALL, big: TR_BENCH, large: TR_LARGE_CR, investable: 500, cost: ROUND_TRIP_COST.IN },
  US: { small: 'IWM', big: 'SPY', large: 10_000, investable: 300, cost: ROUND_TRIP_COST.US },   // market value in $ million
};
/** Daily bars of one company → close ÷ previous close per date (Yahoo closes are split-adjusted). Pure. */
export function ratiosFromBars(bars: ReadonlyArray<{ t: number; c: number }>, from: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  const iso = (t: number) => new Date(t < 1e11 ? t * 1000 : t).toISOString().slice(0, 10);
  for (let i = 1; i < bars.length; i++) { const d = iso(bars[i].t); if (d >= from && bars[i].c > 0 && bars[i - 1].c > 0) out.push([d, bars[i].c / bars[i - 1].c]); }
  return out;
}
/** A result is only measured when the first stored session is this close to the filing day (calendar days). */
export const TR_MAX_WAIT_DAYS = 7;

export interface TrEvent { t: string; c?: string; tier: TrTier; fd: string; mc: number | null; q: string | null }
/** One session: its date and close ÷ previous close per symbol. */
export interface TrSession { d: string; r: Record<string, number> }

export interface TrCall { t: string; c?: string; tier: TrTier; fd: string; q: string | null; mc: number | null; react: number | null; ex: Record<number, number | null> }
export interface TrCell { n: number; avgEx: number | null; medEx: number | null; hit: number | null; avgRet: number | null }
export interface TrSummary {
  sessions: number; from: string | null; to: string | null;
  events: number; priced: number; noPrice: number; beforeData?: number;
  byTier: Record<TrTier, Record<number, TrCell> & { react: TrCell }>;
  investable: Record<TrTier, Record<number, TrCell>>;
  best: TrCall[]; worst: TrCall[];
  recent: TrCall[];
  /** round-trip cost already taken off every 5 / 20 / 60-session figure (absent on results stored before zzz1414) */
  costPct?: number;
}

const pct = (x: number) => Math.round(x * 1000) / 10;

function cumulative(sessions: TrSession[], sym: string, from: number, to: number): number | null {
  if (from > to || to >= sessions.length) return null;
  let p = 1, missing = 0;
  for (let s = from; s <= to; s++) {
    const v = sessions[s].r[sym];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) p *= v; else missing++;
  }
  // an illiquid name can skip a session (no trade = no move); too many gaps = not measurable
  if (missing > Math.max(1, Math.floor((to - from + 1) * 0.2))) return null;
  return p - 1;
}

function cell(xs: Array<{ ex: number; ret: number }>): TrCell {
  if (!xs.length) return { n: 0, avgEx: null, medEx: null, hit: null, avgRet: null };
  const ex = xs.map((x) => x.ex).sort((a, b) => a - b);
  const mid = ex.length >> 1;
  const med = ex.length % 2 ? ex[mid] : (ex[mid - 1] + ex[mid]) / 2;
  return {
    n: xs.length,
    avgEx: pct(ex.reduce((a, b) => a + b, 0) / ex.length),
    medEx: pct(med),
    hit: Math.round((ex.filter((x) => x > 0).length / ex.length) * 100),
    avgRet: pct(xs.reduce((a, b) => a + b.ret, 0) / xs.length),
  };
}

/** zzz1410 — one entry per company and quarter: the first filing day (a result shown again on a later day is the same result). */
export function firstPerQuarter(events: TrEvent[]): TrEvent[] {
  const m = new Map<string, TrEvent>();
  for (const e of events) { const k = `${e.t.toUpperCase()}|${e.q ?? e.fd}`; const h = m.get(k); if (!h || e.fd < h.fd) m.set(k, e); }
  return [...m.values()];
}

/** Pure. `sessions` must be in date order and hold only days the exchange traded. */
export function trackRecord(events: TrEvent[], sessions: TrSession[], rules: TrRules = TR_RULES.IN): TrSummary {
  const dates = sessions.map((s) => s.d);
  const firstAfter = (fd: string): number => { let lo = 0, hi = dates.length; while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] <= fd) lo = m + 1; else hi = m; } return lo; };
  const calls: TrCall[] = [];
  const buckets = new Map<string, Array<{ ex: number; ret: number }>>();
  const push = (k: string, v: { ex: number; ret: number }) => { const a = buckets.get(k); if (a) a.push(v); else buckets.set(k, [v]); };
  let noPrice = 0, beforeData = 0;
  const benchRet = (mc: number | null, from: number, to: number) =>
    (mc != null && mc >= rules.large ? null : cumulative(sessions, rules.small, from, to)) ?? cumulative(sessions, rules.big, from, to);
  for (const e of events) {
    const s0 = firstAfter(e.fd);
    if (s0 >= dates.length) continue;               // filed after the last stored session
    if (Date.parse(dates[s0]) - Date.parse(e.fd) > TR_MAX_WAIT_DAYS * 86_400_000) { beforeData++; continue; }   // no price file near the filing day
    const sym = e.t.toUpperCase();
    if (typeof sessions[s0].r[sym] !== 'number') { noPrice++; continue; }   // not on NSE's file (BSE-only) or not traded
    const react = cumulative(sessions, sym, s0, s0);
    const c: TrCall = { t: sym, c: e.c, tier: e.tier, fd: e.fd, q: e.q, mc: e.mc, react: react == null ? null : pct(react), ex: {} };
    if (react != null) {
      const b = benchRet(e.mc, s0, s0);
      if (b != null) push(`${e.tier}|react`, { ex: react - b, ret: react });
    }
    for (const h of TR_HORIZONS) {
      const gross = cumulative(sessions, sym, s0 + 1, s0 + h); const r = gross == null ? null : gross - rules.cost / 100;
      const b = benchRet(e.mc, s0 + 1, s0 + h);
      if (r == null || b == null) { c.ex[h] = null; continue; }
      c.ex[h] = pct(r - b);
      push(`${e.tier}|${h}`, { ex: r - b, ret: r });
      if (e.mc != null && e.mc >= rules.investable) push(`inv|${e.tier}|${h}`, { ex: r - b, ret: r });
    }
    calls.push(c);
  }
  const byTier = {} as TrSummary['byTier'];
  const investable = {} as TrSummary['investable'];
  for (const t of TR_TIERS) {
    const row: any = { react: cell(buckets.get(`${t}|react`) || []) };
    const inv: any = {};
    for (const h of TR_HORIZONS) { row[h] = cell(buckets.get(`${t}|${h}`) || []); inv[h] = cell(buckets.get(`inv|${t}|${h}`) || []); }
    byTier[t] = row; investable[t] = inv;
  }
  const top = calls.filter((c) => (c.tier === 'BLOCKBUSTER' || c.tier === 'STRONG') && c.ex[20] != null);
  top.sort((a, b) => (b.ex[20] as number) - (a.ex[20] as number));
  const recent = calls.filter((c) => c.tier === 'BLOCKBUSTER' || c.tier === 'STRONG').sort((a, b) => (a.fd < b.fd ? 1 : -1)).slice(0, 40);
  return {
    sessions: dates.length, from: dates[0] || null, to: dates[dates.length - 1] || null,
    events: events.length, priced: calls.length, noPrice, beforeData,
    byTier, investable,
    best: top.slice(0, 10), worst: top.slice(-10).reverse(),
    recent, costPct: rules.cost,
  };
}

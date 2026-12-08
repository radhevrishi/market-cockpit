// ═══════════════════════════════════════════════════════════════════════════
// EARNINGS GRADES — TRACK RECORD (India).                           (zzz1364)
//
// Did a BLOCKBUSTER / STRONG grade beat the market afterwards, and by how much more than MIXED and AVOID?
// Entry = the close of the first session AFTER the filing date (the grade is known by then; the first-day jump is
// reported separately as the reaction). Returns are chained from NSE's own daily close ÷ previous close, which NSE
// adjusts on ex-dates, so splits and bonuses do not show as crashes. Benchmark = NIFTYBEES (Nifty 50 ETF) over the
// same sessions. Pure: the server passes the grades and the per-session ratios.
// The old "BLOCKBUSTER backtest" route read graded:v8 keys that nothing has written since v9 — it is replaced by this.
// ═══════════════════════════════════════════════════════════════════════════

export const TR_HORIZONS = [5, 20, 60] as const;
export type TrTier = 'BLOCKBUSTER' | 'STRONG' | 'MIXED' | 'AVOID';
export const TR_TIERS: readonly TrTier[] = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'];
export const TR_BENCH = 'NIFTYBEES';
/** Market cap at or above which a company counts as investable (the owner's small-cap floor). */
export const TR_INVESTABLE_CR = 500;

export interface TrEvent { t: string; c?: string; tier: TrTier; fd: string; mc: number | null; q: string | null }
/** One session: its date and close ÷ previous close per symbol. */
export interface TrSession { d: string; r: Record<string, number> }

export interface TrCall { t: string; c?: string; tier: TrTier; fd: string; q: string | null; mc: number | null; react: number | null; ex: Record<number, number | null> }
export interface TrCell { n: number; avgEx: number | null; medEx: number | null; hit: number | null; avgRet: number | null }
export interface TrSummary {
  sessions: number; from: string | null; to: string | null;
  events: number; priced: number; noPrice: number;
  byTier: Record<TrTier, Record<number, TrCell> & { react: TrCell }>;
  investable: Record<TrTier, Record<number, TrCell>>;
  best: TrCall[]; worst: TrCall[];
  recent: TrCall[];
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

/** Pure. `sessions` must be in date order and hold only days the exchange traded. */
export function trackRecord(events: TrEvent[], sessions: TrSession[]): TrSummary {
  const dates = sessions.map((s) => s.d);
  const firstAfter = (fd: string): number => { let lo = 0, hi = dates.length; while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] <= fd) lo = m + 1; else hi = m; } return lo; };
  const calls: TrCall[] = [];
  const buckets = new Map<string, Array<{ ex: number; ret: number }>>();
  const push = (k: string, v: { ex: number; ret: number }) => { const a = buckets.get(k); if (a) a.push(v); else buckets.set(k, [v]); };
  let noPrice = 0;
  for (const e of events) {
    const s0 = firstAfter(e.fd);
    if (s0 >= dates.length) continue;               // filed after the last stored session
    const sym = e.t.toUpperCase();
    if (typeof sessions[s0].r[sym] !== 'number') { noPrice++; continue; }   // not on NSE's file (BSE-only) or not traded
    const react = cumulative(sessions, sym, s0, s0);
    const c: TrCall = { t: sym, c: e.c, tier: e.tier, fd: e.fd, q: e.q, mc: e.mc, react: react == null ? null : pct(react), ex: {} };
    if (react != null) {
      const b = cumulative(sessions, TR_BENCH, s0, s0);
      if (b != null) push(`${e.tier}|react`, { ex: react - b, ret: react });
    }
    for (const h of TR_HORIZONS) {
      const r = cumulative(sessions, sym, s0 + 1, s0 + h);
      const b = cumulative(sessions, TR_BENCH, s0 + 1, s0 + h);
      if (r == null || b == null) { c.ex[h] = null; continue; }
      c.ex[h] = pct(r - b);
      push(`${e.tier}|${h}`, { ex: r - b, ret: r });
      if (e.mc != null && e.mc >= TR_INVESTABLE_CR) push(`inv|${e.tier}|${h}`, { ex: r - b, ret: r });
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
    events: events.length, priced: calls.length, noPrice,
    byTier, investable,
    best: top.slice(0, 10), worst: top.slice(-10).reverse(),
    recent,
  };
}

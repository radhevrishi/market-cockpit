// zzz1398 — "Flat holdings" read (pure). Replaces the zzz1397 "dead money — sell" rule after the owner pointed out that a
// stock flat for years and then breaking out to a multi-year high is often the best setup there is.
//
// Study redone 16 Dec 2026 (weekly closes; 1,700 Indian stocks since 1996, 1,434 US; each check compared with the TYPICAL
// (median) stock on the same date — zzz1397 used the average, which a few huge winners pull up, and overstated the gap):
//   India, 3 years sideways (±20%, high ÷ low ≤ 2.2):
//     all sideways              −0.4 / −0.9 / −3.1 pts after 1 / 2 / 3 years   → flat alone is NOT a sell
//     within 10% of 3-yr high   +1.2 / +2.3 / +0.5, only 8.9% fell 30%+ (all stocks 17.9%)   → a base: hold, watch
//     broke above the 3-yr high +2.7 / +3.3 / +5.8, 53.6% beat the typical stock, 18.3% touched 3×   → the multi-year breakout
//     bottom third of the range under a falling 40-week average  −4.2 / −5.6 / −7.6, 13.9% touched 3× (all 20.6%) → review
//   USA: every sideways group lagged a little (−2 / −3 / −5); breakouts were about level (−1.1 / −2.2 / −1.9).
// Nothing here is a sell. The weak group is a prompt to re-check why you own it.

export interface DmBar { t: number; c: number }
export type DmTier = 'BREAKOUT' | 'BASE' | 'SINKING';
export interface DeadMoneyRead {
  tier: DmTier | null;
  /** 3-year sideways (any part of the range). */
  flat: boolean;
  checked: boolean;
  why: string;
  price: number | null;
  ma40: number | null;
  ma40ChangePct: number | null;   // 40-week average now vs 10 weeks ago
  falling: boolean;
  /** 3-year span read */
  pastPrice: number | null;
  changePct: number | null;
  rangeX: number | null;
  high3: number | null;           // highest weekly close of the 3 years (before a breakout: the old high broken)
  low3: number | null;
  posPct: number | null;          // where the price sits in the 3-year range, 0 = low, 100 = high
  fromHighPct: number | null;     // % under the 3-year high
  breakoutWeeksAgo: number | null;
  weeks: number;
}

export const DM_RULE = { band: 0.20, maxRange: 2.2, maWeeks: 40, slopeWeeks: 10, nearHigh: 0.90, bottomPos: 1 / 3, breakoutWeeks: 8 } as const;
// vs the typical stock on the same date (points), share that beat it over 3 years, share that touched 3× within 3 years
export const DM_HISTORY = {
  BREAKOUT: { in: { y1: 2.7, y3: 5.8, beat: 53.6, x3: 18.3 }, us: { y1: -1.1, y3: -1.9, beat: 47.4, x3: 3.2 } },
  BASE: { in: { y1: 1.2, y3: 0.5, beat: 50.3, x3: 15.2 }, us: { y1: -2.0, y3: -5.7, beat: 42.5, x3: 1.8 } },
  SINKING: { in: { y1: -4.2, y3: -7.6, beat: 45.3, x3: 13.9 }, us: { y1: -2.1, y3: -5.3, beat: 44.1, x3: 3.1 } },
  ALL_X3: { in: 20.6, us: 7.7 },
} as const;

const WEEK = 7 * 86_400_000;
const weekOf = (t: number) => Math.floor((t - Date.UTC(1990, 0, 1)) / WEEK);

/** Last close of each week, oldest first. */
export function weeklyCloses(bars: ReadonlyArray<DmBar>): Array<{ w: number; c: number }> {
  const out: Array<{ w: number; c: number }> = [];
  for (const b of bars) {
    if (!(b && b.c > 0 && Number.isFinite(b.t))) continue;
    const w = weekOf(b.t);
    const last = out[out.length - 1];
    if (last && last.w === w) last.c = b.c; else if (!last || w > last.w) out.push({ w, c: b.c });
  }
  return out;
}

const Y3 = 156;

export function deadMoney(bars: ReadonlyArray<DmBar>): DeadMoneyRead {
  const wk = weeklyCloses(bars);
  const n = wk.length;
  const base: DeadMoneyRead = { tier: null, flat: false, checked: false, why: '', price: n ? wk[n - 1].c : null, ma40: null, ma40ChangePct: null, falling: false,
    pastPrice: null, changePct: null, rangeX: null, high3: null, low3: null, posPct: null, fromHighPct: null, breakoutWeeksAgo: null, weeks: n };
  if (n < Y3 + 2) return { ...base, why: `only ${n} weeks of prices — needs 3 years` };
  const i = n - 1;
  for (let k = n - Y3 - DM_RULE.breakoutWeeks - 2; k <= i; k++) {
    if (k > 0) { const r = wk[k].c / wk[k - 1].c; if (r > 2.5 || r < 0.4) return { ...base, why: 'a price jump of 2.5× or more in one week (likely an unadjusted split) — not judged' }; }
  }
  const avg = (from: number, to: number) => { let s = 0; for (let k = from; k <= to; k++) s += wk[k].c; return s / (to - from + 1); };
  const maNow = avg(i - DM_RULE.maWeeks + 1, i);
  const maThen = avg(i - DM_RULE.slopeWeeks - DM_RULE.maWeeks + 1, i - DM_RULE.slopeWeeks);
  const falling = maNow < maThen;
  const price = wk[i].c;

  // A multi-year breakout in the last 8 weeks: a weekly close above the highest close of the 3 years before it, after those
  // 3 years were a base (within ±25% start to end, high ÷ low ≤ 2.2) — and the price still holds near the old high.
  let breakoutWeeksAgo: number | null = null, oldHigh: number | null = null;
  for (let e = i - DM_RULE.breakoutWeeks + 1; e <= i; e++) {
    const j = e - Y3; if (j < 1) continue;
    let hi = -Infinity, lo = Infinity; for (let k = j; k < e; k++) { hi = Math.max(hi, wk[k].c); lo = Math.min(lo, wk[k].c); }
    const baseOk = Math.abs(wk[e - 1].c / wk[j - 1].c - 1) <= 0.25 && hi / lo <= DM_RULE.maxRange;
    if (baseOk && wk[e].c > hi && price >= hi * 0.97) { breakoutWeeksAgo = i - e; oldHigh = hi; break; }
  }

  const j = i - Y3;
  let hi = -Infinity, lo = Infinity; for (let k = j; k <= i; k++) { hi = Math.max(hi, wk[k].c); lo = Math.min(lo, wk[k].c); }
  const change = price / wk[j].c - 1;
  const rangeX = hi / lo;
  const pos = (price - lo) / Math.max(hi - lo, 1e-9);
  const flat = Math.abs(change) <= DM_RULE.band && rangeX <= DM_RULE.maxRange;
  const read: DeadMoneyRead = { ...base, checked: true, flat, ma40: maNow, ma40ChangePct: (maNow / maThen - 1) * 100, falling, pastPrice: wk[j].c,
    changePct: change * 100, rangeX, high3: oldHigh ?? hi, low3: lo, posPct: pos * 100, fromHighPct: (1 - price / hi) * 100, breakoutWeeksAgo };

  if (breakoutWeeksAgo != null) return { ...read, tier: 'BREAKOUT', why: 'broke above its 3-year high after a 3-year base' };
  if (!flat) return { ...read, why: 'not sideways for 3 years' };
  if (price >= hi * DM_RULE.nearHigh) return { ...read, tier: 'BASE', why: '3-year base, price within 10% of the top' };
  if (pos < DM_RULE.bottomPos && falling && price < maNow) return { ...read, tier: 'SINKING', why: '3 years sideways, in the bottom third of the range, under a falling 40-week average' };
  return { ...read, why: '3 years sideways, middle of the range — no signal either way' };
}

/** One short line for Home. */
export function deadMoneyLine(r: DeadMoneyRead, money: (v: number | null | undefined) => string, market: 'IN' | 'US'): { head: string; sub: string; hist: string } | null {
  if (!r.tier) return null;
  const m = market === 'US' ? 'us' : 'in';
  const h = DM_HISTORY[r.tier][m];
  const allX3 = DM_HISTORY.ALL_X3[m];
  const pts = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} pts`;
  const pct = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);
  const span = `${money(r.pastPrice)} 3 years ago → ${money(r.price)} now (${pct(r.changePct)})`;
  const vs = `vs the typical stock ${pts(h.y1)} after 1 year, ${pts(h.y3)} after 3; ${h.beat}% beat it; ${h.x3}% touched 3× within 3 years (all stocks ${allX3}%)`;
  if (r.tier === 'BREAKOUT') return {
    head: 'multi-year breakout — hold, this is the move a base waits for',
    sub: `Closed above its 3-year high of ${money(r.high3)} ${r.breakoutWeeksAgo === 0 ? 'this week' : `${r.breakoutWeeksAgo} week${r.breakoutWeeksAgo === 1 ? '' : 's'} ago`} · now ${money(r.price)} · a weekly close back under ${money(r.high3)} would mean the breakout failed`,
    hist: `Past breakouts like this: ${vs}.`,
  };
  if (r.tier === 'BASE') return {
    head: 'flat but near the top of its base — breakout watch',
    sub: `${span} · ${r.fromHighPct!.toFixed(0)}% under the 3-year high of ${money(r.high3)} · a weekly close above it = multi-year breakout`,
    hist: `Past bases near the top: ${vs}; fewer big falls than average.`,
  };
  return {
    head: 'flat and sinking in its range — re-check why you own it',
    sub: `${span} · in the bottom ${Math.max(1, Math.round(r.posPct!))}% of the 3-year range (${money(r.low3)}–${money(r.high3)}) · 40-week average falling (${pct(r.ma40ChangePct)} in 10 weeks)`,
    hist: `Past cases: ${vs}. Not a sell — keep it if you can name what changes in the next two quarters.`,
  };
}

// zzz1397 — "Dead money" check for a holding (pure). Owner: "it makes no sense to hold stocks flat for years".
//
// Study (16 Dec 2026, weekly closes; 1,700 Indian stocks since 1996 + 1,434 US stocks; each check compared with the average
// stock on the same date over the next 1 / 2 / 3 years; survivorship bias would make these groups look BETTER than reality):
//   • Flat for ONE year (even under a falling trend line) is NOT a sell signal. India: lagged a little for a year, then caught
//     up, with MORE 3-baggers than average (long-term losers rebound). US: did better than average.
//   • SIDEWAYS FOR YEARS is: price within ±20% of where it was, the whole span inside a high ÷ low range of 2.2×, and the
//     40-week (≈ 200-day) average falling.
//       3 years — India: −7 / −12 / −18 points behind the average stock after 1 / 2 / 3 years, 11% became 3× in 3 years
//                 (all stocks 14%); US: −7 / −10 / −13, 1.6% became 3× (all 4.2%). Negative before AND after 2012.
//       2 years — India −6 / −9 / −13, US −5 / −8 / −10 (same direction, smaller).
//   • Last year's sales / profit growth did NOT separate the good from the bad inside these groups (India 2015+).
// So: 3 years sideways = "dead money — sell candidate", 2 years = "slow money — review". Never automatic.

export interface DmBar { t: number; c: number }
export type DmTier = 'DEAD' | 'SLOW';
export interface DmSpan { years: 2 | 3; pastPrice: number; changePct: number; rangeX: number; pass: boolean }
export interface DeadMoneyRead {
  tier: DmTier | null;
  /** Only when the stock has enough clean history. */
  checked: boolean;
  why: string;
  price: number | null;
  ma40: number | null;
  ma40ChangePct: number | null;   // 40-week average now vs 10 weeks ago
  falling: boolean;
  spans: DmSpan[];
  weeks: number;
}

export const DM_RULE = { band: 0.20, maxRange: 2.2, maWeeks: 40, slopeWeeks: 10 } as const;
export const DM_HISTORY = {
  DEAD: { years: 3, in: { y1: -7, y2: -12, y3: -18, x3: 11 }, us: { y1: -7, y2: -10, y3: -13, x3: 1.6 }, allX3: { in: 14, us: 4.2 } },
  SLOW: { years: 2, in: { y1: -6, y2: -9, y3: -13, x3: 11 }, us: { y1: -5, y2: -8, y3: -10, x3: 2.2 }, allX3: { in: 14, us: 4.2 } },
} as const;

const WEEK = 7 * 86_400_000;
// Monday-based week number (same grouping as the study)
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

export function deadMoney(bars: ReadonlyArray<DmBar>): DeadMoneyRead {
  const wk = weeklyCloses(bars);
  const n = wk.length;
  const base: DeadMoneyRead = { tier: null, checked: false, why: '', price: n ? wk[n - 1].c : null, ma40: null, ma40ChangePct: null, falling: false, spans: [], weeks: n };
  if (n < 2 * 52 + 2) return { ...base, why: `only ${n} weeks of prices — needs 2 years` };
  const i = n - 1;
  const at = (w: number) => {
    for (const k of [0, 1, -1, 2, -2]) { const j = wk.findIndex((x) => x.w === w + k); if (j >= 0) return j; }
    return -1;
  };
  const avg = (from: number, to: number) => { let s = 0; for (let k = from; k <= to; k++) s += wk[k].c; return s / (to - from + 1); };
  if (i - DM_RULE.maWeeks - DM_RULE.slopeWeeks + 1 < 0) return { ...base, why: 'not enough weeks for the 40-week average' };
  const maNow = avg(i - DM_RULE.maWeeks + 1, i);
  const maThen = avg(i - DM_RULE.slopeWeeks - DM_RULE.maWeeks + 1, i - DM_RULE.slopeWeeks);
  const ma40ChangePct = (maNow / maThen - 1) * 100;
  const falling = maNow < maThen;
  const spans: DmSpan[] = [];
  let glitch = false;
  for (const years of [2, 3] as const) {
    const j = at(wk[i].w - years * 52);
    if (j < 0) continue;
    let hi = -Infinity, lo = Infinity;
    for (let k = j; k <= i; k++) {
      hi = Math.max(hi, wk[k].c); lo = Math.min(lo, wk[k].c);
      if (k > j) { const r = wk[k].c / wk[k - 1].c; if (r > 2.5 || r < 0.4) glitch = true; }
    }
    const change = wk[i].c / wk[j].c - 1;
    const rangeX = hi / lo;
    spans.push({ years, pastPrice: wk[j].c, changePct: change * 100, rangeX, pass: Math.abs(change) <= DM_RULE.band && rangeX <= DM_RULE.maxRange && falling });
  }
  const read: DeadMoneyRead = { ...base, checked: true, ma40: maNow, ma40ChangePct, falling, spans };
  if (glitch) return { ...read, checked: false, why: 'a price jump of 2.5× or more in one week (likely an unadjusted split) — not judged' };
  const s3 = spans.find((s) => s.years === 3), s2 = spans.find((s) => s.years === 2);
  if (s3?.pass) return { ...read, tier: 'DEAD', why: 'sideways for 3 years and the 40-week average is falling' };
  if (s2?.pass) return { ...read, tier: 'SLOW', why: 'sideways for 2 years and the 40-week average is falling' };
  return { ...read, why: !falling ? '40-week average is rising' : 'price has moved out of the sideways band' };
}

/** One short line for Home. */
export function deadMoneyLine(r: DeadMoneyRead, money: (v: number | null | undefined) => string, market: 'IN' | 'US'): { head: string; sub: string; hist: string } | null {
  if (!r.tier) return null;
  const sp = r.spans.find((s) => s.years === (r.tier === 'DEAD' ? 3 : 2))!;
  const h = DM_HISTORY[r.tier][market === 'US' ? 'us' : 'in'];
  const all = DM_HISTORY[r.tier].allX3[market === 'US' ? 'us' : 'in'];
  const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(0)}%`;
  return {
    head: r.tier === 'DEAD' ? 'dead money — sell candidate' : 'slow money — review',
    sub: `${money(sp.pastPrice)} ${sp.years} years ago → ${money(r.price)} now (${pct(sp.changePct)}) · never moved more than ${sp.rangeX.toFixed(1)}× high ÷ low · 40-week average falling (${pct(r.ma40ChangePct ?? 0)} in 10 weeks)`,
    hist: `In the past such stocks trailed the average stock by ${-h.y1} points the next year and ${-h.y3} over 3 years; ${h.x3}% became 3× in 3 years (all stocks ${all}%).`,
  };
}

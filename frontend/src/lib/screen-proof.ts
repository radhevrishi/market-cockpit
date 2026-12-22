// zzz1432 — did a screen help? One rule for every list that is built from prices only (RS Scanner, Chart Patterns). Pure.
// Test: every 20 sessions the live code made its list as it stood that evening. Bought at the next open, held 20 / 60 sessions.
// Result of a list on a date = average move of its names minus the average move of ALL small and mid caps tested on that date.
// The dates do not overlap for 20 sessions, so each date is one independent case; the range comes from resampling whole dates.
export interface Basket { d: string; n: number; x: number; over: number }
export type ProofState = 'HELPED' | 'HURT' | 'NONE' | 'EARLY';
export interface Proof {
  /** names, dates with at least one name */
  n: number; days: number;
  /** points against the average company after 20 sessions, mean over the dates, with the 98% range */
  x20: number | null; lo: number | null; hi: number | null;
  /** % of names that beat the middle company of the same day */
  over: number | null;
  /** first and second half of the dates */
  h1: number | null; h2: number | null;
  x60: number | null; s: ProofState;
}
export const MIN_DAYS = 15, MIN_NAMES = 60;
const r1 = (v: number) => Math.round(v * 10) / 10;
/** A date with one or two names says little: its weight grows with the names up to ten. */
const weight = (b: Basket) => Math.min(10, b.n);
export function weighted(bs: readonly Basket[]): number | null { let w = 0, s = 0; for (const b of bs) { w += weight(b); s += weight(b) * b.x; } return w ? s / w : null; }
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** 98% range, not 90%: about 50 lists are tested in each market, so a loose range would call several of them good by luck. */
export function rangeOf(bs: readonly Basket[], reps = 2000): [number, number] | null {
  if (bs.length < 5) return null;
  const rnd = rng(1432), out: number[] = [];
  for (let k = 0; k < reps; k++) { const v = weighted(bs.map(() => bs[Math.floor(rnd() * bs.length)])); if (v != null) out.push(v); }
  out.sort((a, b) => a - b); return [out[Math.floor(out.length * 0.01)], out[Math.ceil(out.length * 0.99) - 1]];
}
export function judge(b20: readonly Basket[], b60: readonly Basket[]): Proof {
  const s = [...b20].sort((a, b) => a.d.localeCompare(b.d)), n = s.reduce((a, b) => a + b.n, 0), x = weighted(s), iv = rangeOf(s), mid = s.length >> 1, h1 = weighted(s.slice(0, mid)), h2 = weighted(s.slice(mid)), z = weighted(b60);
  const enough = s.length >= MIN_DAYS && n >= MIN_NAMES, same = h1 != null && h2 != null && Math.sign(h1) === Math.sign(h2);
  return { n, days: s.length, x20: x == null ? null : r1(x), lo: iv ? r1(iv[0]) : null, hi: iv ? r1(iv[1]) : null, over: n ? Math.round((100 * s.reduce((a, b) => a + b.over, 0)) / n) : null,
    h1: h1 == null ? null : r1(h1), h2: h2 == null ? null : r1(h2), x60: z == null ? null : r1(z), s: !enough || !iv ? 'EARLY' : iv[0] > 0 && same ? 'HELPED' : iv[1] < 0 && same ? 'HURT' : 'NONE' };
}

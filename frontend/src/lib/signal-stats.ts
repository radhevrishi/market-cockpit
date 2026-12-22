// zzz1416 — one set of rules to judge every Home signal by its own past. Pure.
// Cases overlap (a 20-session result shares days with its neighbours) and many companies fire on the same day, so 5,000 cases are
// not 5,000 independent tests. The interval therefore resamples whole 4-week blocks, not single cases.
export type Case = readonly [day: number, value: number];   // day = days since 1970, value = points against the index
export const BLOCK_DAYS = 28;
export const MIN_CASES = 30;
/** Under this many separate 4-week blocks there is one market phase, not a record. */
export const MIN_BLOCKS = 12;

const r1 = (v: number) => Math.round(v * 10) / 10;
export function medianOf(a: readonly number[]): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function quantile(a: readonly number[], p: number): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
/** Fixed pseudo-random sequence: the same data always gives the same interval. */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export interface Interval { lo: number; hi: number; blocks: number }
/** Median of each group in one resample = one walk along the sorted values with the blocks' draw counts as weights. */
function sorter(cs: readonly Case[], blockAt: Map<number, number>) {
  const s = [...cs].sort((x, y) => x[1] - y[1]);
  const v = Float64Array.from(s, (c) => c[1]), b = Int32Array.from(s, (c) => blockAt.get(Math.floor(c[0] / BLOCK_DAYS))!);
  return (w: Int32Array): number | null => {
    let tot = 0; for (let i = 0; i < b.length; i++) tot += w[b[i]];
    if (!tot) return null;
    let run = 0; for (let i = 0; i < b.length; i++) { run += w[b[i]]; if (run * 2 >= tot) return v[i]; }
    return null;
  };
}
/** 90% interval of (median of `a` − median of `b`); without `b`, of the median of `a`. Null under 2 blocks. */
export function gapInterval(a: readonly Case[], b: readonly Case[] | null, reps = 400): Interval | null {
  const blocks = [...new Set([...a, ...(b ?? [])].map((c) => Math.floor(c[0] / BLOCK_DAYS)))].sort((x, y) => x - y);
  const own = new Set(a.map((c) => Math.floor(c[0] / BLOCK_DAYS))).size;
  if (!a.length || blocks.length < 2 || (b && !b.length)) return null;
  const at = new Map(blocks.map((x, i) => [x, i]));
  const ma = sorter(a, at), mb = b ? sorter(b, at) : null, rnd = rng(1416), out: number[] = [];
  for (let k = 0; k < reps; k++) {
    const w = new Int32Array(blocks.length);
    for (let i = 0; i < blocks.length; i++) w[Math.floor(rnd() * blocks.length)]++;
    const x = ma(w), y = mb ? mb(w) : 0;
    if (x != null && y != null) out.push(x - y);
  }
  return out.length < reps / 2 ? null : { lo: r1(quantile(out, 0.05)!), hi: r1(quantile(out, 0.95)!), blocks: own };
}

/** Did the share of past successes predict later ones? p = hit rate of the first half, scored on the second half: mean (p − outcome)².
 *  0.25 = a coin; lower is better. The two halves are split by date, with a gap so that no result spans both. */
export function walkBrier(cs: readonly Case[], hit: (v: number) => boolean, gapDays = 30): { p: number; brier: number; n: number } | null {
  if (cs.length < 2 * MIN_CASES) return null;
  const ds = cs.map((c) => c[0]); let lo = Infinity, hi = -Infinity; for (const d of ds) { lo = Math.min(lo, d); hi = Math.max(hi, d); }
  const mid = (lo + hi) / 2;
  const a = cs.filter((c) => c[0] <= mid - gapDays), b = cs.filter((c) => c[0] > mid);
  if (a.length < MIN_CASES || b.length < MIN_CASES) return null;
  const p = a.filter((c) => hit(c[1])).length / a.length;
  return { p: Math.round(p * 1000) / 1000, brier: Math.round((b.reduce((s, c) => s + (p - (hit(c[1]) ? 1 : 0)) ** 2, 0) / b.length) * 1000) / 1000, n: b.length };
}

export type SignalStatus = 'WORKS' | 'NO_EDGE' | 'RETIRED' | 'EARLY';
/** `edge` is written so that positive = the signal helped. */
export function statusOf(n: number, iv: Interval | null): SignalStatus {
  if (n < MIN_CASES || !iv || iv.blocks < MIN_BLOCKS) return 'EARLY';
  return iv.lo > 0 ? 'WORKS' : iv.hi < 0 ? 'RETIRED' : 'NO_EDGE';
}
export const STATUS_WORD: Record<SignalStatus, string> = { WORKS: 'Helped so far', NO_EDGE: 'No proven edge', RETIRED: 'Retired: did harm', EARLY: 'Too early to judge' };

/** Sessions until half of the 60-session effect has happened, from the effect after 5, 20 and 60 sessions: G × (1 − 0.5^(h/H)).
 *  Only for a signal with a proven effect that builds in one direction; otherwise null: a fading time of nothing means nothing. */
export function halfLife(gap: { 5: number | null; 20: number | null; 60: number | null }, proven: boolean): number | null {
  const pts = ([5, 20, 60] as const).map((h) => [h, gap[h]] as const);
  if (!proven || pts.some(([, g]) => g == null)) return null;
  const s = Math.sign(gap[20]!);
  if (!s || pts.some(([, g]) => Math.sign(g!) !== s)) return null;
  let best: { H: number; e: number } | null = null;
  for (let H = 2; H <= 120; H++) {
    let xy = 0, xx = 0; for (const [h, g] of pts) { const x = 1 - 0.5 ** (h / H); xy += x * g!; xx += x * x; }
    const G = xy / xx; let e = 0; for (const [h, g] of pts) e += (g! - G * (1 - 0.5 ** (h / H))) ** 2;
    if (!best || e < best.e) best = { H, e };
  }
  const size = pts.reduce((a, [, g]) => a + g! ** 2, 0);
  // no plateau inside the 60 sessions measured, or a poor fit = not known
  return !best || best.H >= 60 || best.e > 0.15 * size ? null : best.H;
}

// zzz1424 — composite leadership score, 0–100. Pure: one screener row + the market's ranks in, points with their reasons out.
// Missing figures never count as zero and never pass silently: their points are taken out of the total and `cov` says how many
// of the 100 points could be judged. Under MIN_COVERAGE there is no score at all.
import type { ScreenRow } from '../screener/types';
import { CAPS, LAGGED_INDEX_SHARE, MIN_COVERAGE, RS_MIX, WEIGHTS, type Mkt, type PartKey } from './config';

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** 0 at `lo`, 1 at `hi`, straight line between (works for falling scales too: lo > hi). */
export function ramp(v: number, lo: number, hi: number): number {
  if (lo === hi) return v >= hi ? 1 : 0;
  return Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
}
export function median(a: readonly number[]): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type Horizon = keyof typeof RS_MIX;
export const PERF_FIELD: Record<Horizon, 'perf1M' | 'perf3M' | 'perf6M' | 'perf1Y'> = { m1: 'perf1M', m3: 'perf3M', m6: 'perf6M', y1: 'perf1Y' };
export type BenchRet = Partial<Record<Horizon, number | null>>;

/** Percentile (0–100) of every value among the known ones; equal values share the middle position. */
export function percentiles(values: ReadonlyArray<number | null | undefined>): Array<number | null> {
  const known: Array<[number, number]> = [];
  values.forEach((v, i) => { if (isNum(v)) known.push([v, i]); });
  known.sort((a, b) => a[0] - b[0]);
  const out: Array<number | null> = values.map(() => null);
  const n = known.length;
  if (n < 2) return out;
  for (let i = 0; i < n;) {
    let j = i; while (j + 1 < n && known[j + 1][0] === known[i][0]) j++;
    const pct = ((i + j) / 2 / (n - 1)) * 100;
    for (let k = i; k <= j; k++) out[known[k][1]] = pct;
    i = j + 1;
  }
  return out;
}

export interface Part { pts: number; max: number }
export interface ScoreRead {
  /** 0–100, null when fewer than MIN_COVERAGE of the points could be judged */
  score: number | null;
  /** how many of the 100 points could be judged */
  cov: number;
  parts: Record<PartKey, Part>;
  /** the limit that held the score down, when one did */
  cap: { max: number; why: string } | null;
}

/** Adds up sub-points; an unknown sub-point lowers `max`, not `pts`. */
class Sum {
  pts = 0; max = 0;
  add(share: number | null, weight: number) { if (share == null) return; this.pts += share * weight; this.max += weight; }
  get part(): Part { return { pts: Math.round(this.pts * 10) / 10, max: Math.round(this.max * 10) / 10 }; }
}

export function rsPart(r: ScreenRow, pct: Partial<Record<Horizon, number | null>>, bench: BenchRet): Part {
  const s = new Sum();
  for (const h of Object.keys(RS_MIX) as Horizon[]) {
    const p = pct[h], perf = r[PERF_FIELD[h]], b = bench[h];
    if (!isNum(p)) { s.add(null, 0); continue; }
    const beat = isNum(perf) && isNum(b) ? perf > b : true;
    s.add((p / 100) * (beat ? 1 : LAGGED_INDEX_SHARE), WEIGHTS.rs * RS_MIX[h]);
  }
  return s.part;
}

export function stagePart(r: ScreenRow): Part {
  const s = new Sum();
  const st = r.twSt;
  if (!isNum(st) || st < 1 || st > 4) return s.part;
  const above200 = isNum(r.px) && isNum(r.sma200) && r.sma200 > 0 ? r.px > r.sma200 : null;
  const share = st === 2 ? (r.twH === 0 ? 0.35 : r.twH === 1 ? 0.65 : 1) : st === 1 ? (above200 ? 0.4 : 0.2) : st === 3 ? 0.25 : 0;
  s.add(share, WEIGHTS.stage);
  return s.part;
}

export function instPart(r: ScreenRow, m: Mkt): Part {
  const s = new Sum();
  s.add(isNum(r.accS) ? ramp(r.accS, 30, 75) : null, 8);
  s.add(isNum(r.udv) ? ramp(r.udv, 0.8, 2) : null, 4);
  // A recent breakout on volume, or a pullback on light volume, is what accumulation looks like; a pullback on heavy volume is the opposite.
  const vol = isNum(r.vboD) && r.vboD <= 10 ? 1 : r.vdu === 1 ? 0.75 : r.vdu === 0 ? 0 : 0.4;
  s.add(isNum(r.accS) ? vol : null, 4);
  if (m === 'IN') {
    const lvl = isNum(r.dlv10) ? ramp(r.dlv10, 35, 65) : null, chg = isNum(r.dlvChg) ? ramp(r.dlvChg, -6, 10) : null;
    s.add(lvl == null && chg == null ? null : lvl == null ? chg : chg == null ? lvl : (lvl + chg) / 2, 4);
  }
  // The USA publishes no delivery figure: its 4 points go to the other three checks, so both markets are judged out of 20.
  if (m === 'US' && s.max > 0) { const k = WEIGHTS.inst / 16; s.pts *= k; s.max *= k; }
  return s.part;
}

export const offHigh = (r: Pick<ScreenRow, 'px' | 'hi52'>): number | null => (isNum(r.px) && isNum(r.hi52) && r.hi52 > 0 ? Math.max(0, (1 - r.px / r.hi52) * 100) : null);

export function basePart(r: ScreenRow): Part {
  const s = new Sum();
  const dd = offHigh(r);
  s.add(dd == null ? null : ramp(dd, 30, 5), 7);
  s.add(isNum(r.ctrS) ? ramp(r.ctrS, 30, 75) : null, 8);
  return s.part;
}

export function growthPart(r: ScreenRow): Part {
  const s = new Sum();
  s.add(isNum(r.revQYoY) ? ramp(r.revQYoY, 0, 30) : null, 4);
  s.add(isNum(r.epsQYoY) ? ramp(r.epsQYoY, 0, 40) : null, 4);
  s.add(isNum(r.revQYoY) && isNum(r.revTTMYoY) ? (r.revQYoY - r.revTTMYoY >= 3 ? 1 : 0) : null, 1);
  s.add(isNum(r.epsQYoY) && isNum(r.epsTTMYoY) ? (r.epsQYoY - r.epsTTMYoY >= 3 ? 1 : 0) : null, 1);
  return s.part;
}

export function capOf(r: ScreenRow): { max: number; why: string } | null {
  if (r.twSt === 4) return { max: CAPS.stage4, why: 'Stage 4 (falling)' };
  if (isNum(r.px) && isNum(r.sma200) && r.sma200 > 0 && r.px < r.sma200) return { max: CAPS.below200, why: 'below its 200-day line' };
  if (r.twSt === 3) return { max: CAPS.stage3, why: 'Stage 3 (topping)' };
  if (r.twSt === 2 && r.twH === 0) return { max: CAPS.weakening, why: 'Stage 2 but weakening' };
  return null;
}

export function scoreRow(r: ScreenRow, m: Mkt, pct: Partial<Record<Horizon, number | null>>, bench: BenchRet): ScoreRead {
  const parts: Record<PartKey, Part> = { rs: rsPart(r, pct, bench), stage: stagePart(r), inst: instPart(r, m), base: basePart(r), growth: growthPart(r) };
  let pts = 0, max = 0;
  for (const p of Object.values(parts)) { pts += p.pts; max += p.max; }
  const cov = Math.round(max);
  // Without relative strength or a stage there is no leadership to speak of, however complete the rest is.
  if (cov < MIN_COVERAGE || parts.rs.max < WEIGHTS.rs * 0.5 || !parts.stage.max) return { score: null, cov, parts, cap: null };
  const raw = (pts / max) * 100, cap = capOf(r);
  const held = !!cap && raw > cap.max;
  return { score: Math.round(held ? cap!.max : raw), cov, parts, cap: held ? cap : null };
}

// zzz1429 — Guidance board: what happened after raises, cuts and repeats, and which parts of the score told the difference. Pure.
// Results after the two reaction days, against the size-matched index, after a round trip of costs. Only facts known on the day are tested.
import { gapInterval, MIN_CASES, statusOf, medianOf, type Case, type Interval } from '../signal-stats';
import { EVENT_PARTS, HORIZONS, PART_NAME } from './config';
import type { GbCell, GbPartTest, GbRow, GbStudyRow } from './types';

const DAY = 86_400_000, r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;
const dayNo = (d: string) => Math.floor(Date.parse(d) / DAY);
export function cell(cs: Case[]): GbCell {
  const v = cs.map((c) => c[1]), med = medianOf(v), iv0 = cs.length >= 8 ? gapInterval(cs, null) : null, iv = iv0 && iv0.blocks >= 6 ? iv0 : null;   // under 6 separate months a range means nothing
  let halves: GbCell['halves'] = null;
  if (cs.length >= 2 * MIN_CASES && med) {   // walk-forward in its simplest form: does the later half agree with the earlier one?
    const s = [...cs].sort((a, b) => a[0] - b[0]), m = s.length >> 1, a = medianOf(s.slice(0, m).map((c) => c[1]))!, b = medianOf(s.slice(m).map((c) => c[1]))!;
    halves = Math.sign(a) === Math.sign(b) ? 'both' : 'no';
  }
  return { n: cs.length, med: med == null ? null : r1(med), hit: cs.length ? Math.round((v.filter((x) => x > 0).length / v.length) * 100) : null, iv, st: statusOf(cs.length, iv), halves };
}
type Row = Pick<GbRow, 'k' | 'd' | 'px' | 'sc' | 'bc' | 'tide' | 'gap'>;
export function studyRows(rows: readonly Row[], cost: number): GbStudyRow[] {
  const done = rows.filter((r) => r.px && r.px.react != null), up = done.filter((r) => r.k === 'RAISE' && r.sc);
  const ev = up.map((r) => r.sc!.ev).sort((a, b) => a - b), hi = ev[Math.floor(ev.length * (2 / 3))] ?? 101, lo = ev[Math.floor(ev.length / 3)] ?? -1;
  const G: Array<[string, string, string, Row[]]> = [
    ['raise', 'All raises', 'Every raise with an old and a new figure.', up],
    ['top', 'Raises: top third by score', 'Score from facts known on the day only.', ev.length >= 9 ? up.filter((r) => r.sc!.ev >= hi) : []],
    ['low', 'Raises: bottom third by score', 'Score from facts known on the day only.', ev.length >= 9 ? up.filter((r) => r.sc!.ev < lo) : []],
    ['more', 'Raised by more than the beat', 'The year’s guide rose more than the quarter’s beat, or without a beat.', up.filter((r) => r.bc && (r.bc.v === 'MORE' || r.bc.v === 'NO_BEAT'))],
    ['less', 'Raised by the beat or less', 'The good quarter was passed on, or less than that.', up.filter((r) => r.bc && (r.bc.v === 'SAME' || r.bc.v === 'LESS'))],
    ['liked', 'Raise and the share rose 3%+', 'Two-day move without the index.', up.filter((r) => (r.px!.reactA ?? 0) >= 3)],
    ['sold', 'Raise but the share fell 3%+', 'Two-day move without the index.', up.filter((r) => (r.px!.reactA ?? 0) <= -3)],
    ['mixed', 'Mixed (one up, one down)', '', done.filter((r) => r.k === 'MIXED')],
    ['same', 'Repeated or only narrowed', 'The middle moved by less than 0.5%.', done.filter((r) => r.k === 'REAFFIRM')],
    ['cut', 'All cuts', '', done.filter((r) => r.k === 'CUT')],
  ];
  return G.filter(([, , , g]) => g.length).map(([id, name, help, g]) => ({ id, name, help,
    react: cell(g.filter((r) => r.px!.reactA != null).map((r) => [dayNo(r.d), r.px!.reactA!] as const)),
    f: HORIZONS.map((_, k) => cell(g.filter((r) => r.px!.f[k] != null).map((r) => [dayNo(r.d), r.px!.f[k]! - cost] as const))) }));
}
const ranks = (a: readonly number[]) => { const o = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]), r = new Array<number>(a.length); for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2; i = j + 1; } return r; };
export function rankCorr(x: readonly number[], y: readonly number[]): number | null {
  if (x.length < 10) return null;
  const a = ranks(x), b = ranks(y), m = (a.length - 1) / 2; let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - m) * (b[i] - m); aa += (a[i] - m) ** 2; bb += (b[i] - m) ** 2; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : null;
}
/** Rank correlation of each part with the result after 20 sessions (raises only). The 90% interval counts only
 *  one case in three as independent, because results of the same weeks overlap (a rule of thumb, on the careful side). */
export function partTests(rows: readonly Row[]): GbPartTest[] {
  const up = rows.filter((r) => r.k === 'RAISE' && r.sc && r.px?.f[2] != null), blocks = new Set(up.map((r) => Math.floor(dayNo(r.d) / 28))).size;
  const one = (k: string, name: string, get: (r: Row) => number | null): GbPartTest => {
    const g = up.map((r) => [get(r), r.px!.f[2]!] as const).filter((x): x is readonly [number, number] => x[0] != null), ic = rankCorr(g.map((x) => x[0]), g.map((x) => x[1]));
    if (ic == null) return { k, name, n: g.length, ic: null, lo: null, hi: null, st: 'EARLY' };
    const se = 1.645 / Math.sqrt(Math.max(4, g.length / 3) - 1), iv: Interval = { lo: r2(Math.max(-1, ic - se)), hi: r2(Math.min(1, ic + se)), blocks };
    return { k, name, n: g.length, ic: r2(ic), lo: iv.lo, hi: iv.hi, st: statusOf(g.length, iv) };
  };
  return [one('all', 'All parts known on the day', (r) => r.sc!.ev), ...EVENT_PARTS.map((k) => one(k, PART_NAME[k], (r) => r.sc!.parts.find((p) => p.k === k)?.pts ?? null))];
}
/** The usual two-day answer to a raise: median of raises with a similar size (small / middle / large); 8 cases at least. */
export function expectedMove(rows: ReadonlyArray<{ size: number | null; react: number | null }>): (size: number | null) => number | null {
  const g = rows.filter((r): r is { size: number; react: number } => r.size != null && r.react != null), all = medianOf(g.map((r) => r.react));
  const s = g.map((r) => r.size).sort((a, b) => a - b), a = s[Math.floor(s.length / 3)], b = s[Math.floor((2 * s.length) / 3)];
  return (size) => {
    if (g.length < 8 || all == null) return null;
    if (size == null || g.length < 24) return r1(all);
    return r1(medianOf(g.filter((r) => (size < a ? r.size < a : size < b ? r.size >= a && r.size < b : r.size >= b)).map((r) => r.react)) ?? all);
  };
}

// zzz1424 — does a higher score do better afterwards? Each stored session is judged once, about a month later: the return since then
// of every company that had a score, against the middle company of the same day. Windows overlap, so the days are not independent.
import type { ScreenRow } from '../screener/types';
import { isNum, median } from './score';
import type { DayState } from './signals';
import type { Track } from './types';

/** band → [companies, sum of excess points, how many beat the middle company] */
export type TrackStore = Record<string, Record<string, [number, number, number]>>;
export const BANDS: Array<[string, number, number]> = [['75+', 75, 101], ['65–74', 65, 75], ['50–64', 50, 65], ['under 50', 0, 50]];
const DAY = 86_400_000;
/** The screener's one-month return looks back 30 calendar days: only a state of that age can be judged with it. */
export const TRACK_WINDOW = (d: string, session: string): boolean => { const n = Math.round((Date.parse(session) - Date.parse(d)) / DAY); return n >= 29 && n <= 32; };

export function addTrack(store: TrackStore, old: DayState, rows: readonly ScreenRow[]): TrackStore {
  const ret = new Map(rows.filter((r) => isNum(r.perf1M)).map((r) => [r.t, r.perf1M as number]));
  const seen = Object.entries(old.s).filter(([t, [s]]) => s != null && ret.has(t)).map(([t, [s]]) => ({ s: s as number, r: ret.get(t)! }));
  const mid = median(seen.map((x) => x.r));
  if (mid == null || seen.length < 100) return store;
  const day: TrackStore[string] = {};
  for (const [name, lo, hi] of BANDS) {
    const b = seen.filter((x) => x.s >= lo && x.s < hi);
    // one 300% month must not carry a band: excess is limited to ±50 points a company
    day[name] = [b.length, b.reduce((a, x) => a + Math.max(-50, Math.min(50, x.r - mid)), 0), b.filter((x) => x.r > mid).length];
  }
  return { ...store, [old.d]: day };
}
export function trackOf(store: TrackStore): Track {
  const days = Object.keys(store).sort();
  return {
    days: days.length, from: days[0] ?? null, to: days[days.length - 1] ?? null,
    bands: BANDS.map(([band]) => {
      let n = 0, sum = 0, beat = 0;
      for (const d of days) { const b = store[d][band]; if (b) { n += b[0]; sum += b[1]; beat += b[2]; } }
      return { band, n, excess: n ? Math.round((sum / n) * 100) / 100 : null, beat: n ? Math.round((beat / n) * 100) : null };
    }),
  };
}

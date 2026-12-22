// zzz1443 — the part of the list record the page needs: types and wording. No server import here (this file goes to the browser).
import { MIN_BLOCKS, MIN_CASES, type Interval, type SignalStatus } from './signal-stats';

export type LrMarket = 'IN' | 'US';
export const LR_HORIZONS = [5, 20, 60] as const;
export interface LrStat { n: number; median: number | null; ahead: number | null; range: Interval | null; status: SignalStatus }
export interface LrListStat { id: string; name: string; warn: boolean; names: number; from: string | null; h: [LrStat, LrStat, LrStat] }
export interface LrView { market: LrMarket; at: string | null; index: string; costPct: number; lists: LrListStat[] }

/** One plain sentence for a list. Nothing is claimed before enough cases from enough separate four-week periods. */
export function sentenceOf(l: LrListStat, index: string): string {
  const k = l.h[1].n >= MIN_CASES ? 1 : 0, s = l.h[k], days = LR_HORIZONS[k];
  if (!s.n || s.median == null) return `Record started ${l.from}: ${l.names} names stored, no result yet.`;
  const fact = `${s.n} names, ${days} sessions later: the middle one was ${Math.abs(s.median)} points ${s.median >= 0 ? 'ahead of' : 'behind'} the ${index}.`;
  if (s.status === 'EARLY') return `${fact} Too early to judge: at least ${MIN_CASES} names from ${MIN_BLOCKS} separate four-week periods are needed.`;
  if (s.status === 'WORKS') return `${fact} ${l.warn ? 'The warning was right so far.' : 'This list helped so far.'}`;
  if (s.status === 'RETIRED') return `${fact} ${l.warn ? 'The warning was wrong so far.' : 'This list did harm so far.'}`;
  return `${fact} No proven edge.`;
}

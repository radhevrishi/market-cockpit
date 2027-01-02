// zzz1429 — Guidance board: every weight and limit in one place. The weights are a judgement, not a tested optimum; the page tests them.
import type { GbMarket, GbPartKey } from './types';
export const GB_VERSION = 12;
export const WEIGHT: Record<GbPartKey, number> = { size: 25, breadth: 5, beat: 15, street: 15, record: 10, revisions: 15, answer: 10, room: 5 };
export const PART_NAME: Record<GbPartKey, string> = { size: 'Size of the raise', breadth: 'How many measures', beat: 'More than the beat', street: 'Against analysts', record: 'Track record', revisions: 'Analysts follow', answer: 'Market’s answer', room: 'Not stretched' };
/** parts known on the day of the announcement: only these may be tested against later prices */
export const EVENT_PARTS: GbPartKey[] = ['size', 'breadth', 'beat', 'street', 'record'];
/** a change this large (in %) earns 63% of the size points; sales move less than profit */
export const SIZE_TAU = { sales: 3, profit: 8 } as const;
/** credit for a part nobody can know yet: a little under the middle; the band runs from LOW to HIGH */
export const UNKNOWN = { mid: 0.4, low: 0.1, high: 0.8 } as const;
/** a raise says less with time: half the weight after this many days (assumed: half a quarter; no proven value yet) */
export const HALF_LIFE_DAYS = 45;
export const HORIZONS = [1, 5, 20, 60] as const;
export const BENCH: Record<GbMarket, { small: string; big: string; line: number; name: string; cost: number }> = {
  US: { small: 'IWM', big: 'SPY', line: 10_000, name: 'Russell 2000 (S&P 500 from $10B)', cost: 0.2 },
  IN: { small: 'HDFCSML250', big: 'NIFTYBEES', line: 30_000, name: 'Nifty Smallcap 250 (Nifty 50 from ₹30,000 Cr)', cost: 0.4 },
};
export const PRIOR_STRENGTH = 4;
export const REPEAT_DAYS = 60, KEEP_DAYS = 800, SHOW_DAYS = 120;

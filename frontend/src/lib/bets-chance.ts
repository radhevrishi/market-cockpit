// zzz1492 — "How likely is an entry signal soon?" Measured, not modelled: past days in the same state (uptrend, distance to the pivot) and how
// often a confirmed entry inside a full uptrend followed. Data: scripts/bets-proof/chance.ts + chance-judge.ts → data/bets-chance.json.
// It is a chance of a SIGNAL. What happened after signals is reported apart (AFTER), because it is a different question.
import data from '../data/bets-chance.json';
import type { BetMarket, ChartRead } from './bets-chart';

export interface Chance { /** % within 20 and 60 sessions */ p20: number; p60: number | null; n: number; co: number; state: string }
const TREND: Record<string, string> = { yes: 'full uptrend', part: 'uptrend not complete', no: 'no uptrend', '?': 'uptrend not known' };
const PLACE: Record<string, string> = { at: 'base within 1% of the pivot', near: 'base 1 to 3% under the pivot', mid: 'base 3 to 5% under the pivot', far: 'base 5 to 7% under the pivot', low: 'base 7 to 10% under the pivot', deep: 'base more than 10% under the pivot', out: 'breakout or retest not confirmed yet', heavy: 'base broken on heavy volume', late: '3 to 7% over the pivot, too late to buy', over: 'more than 7% over the pivot, too late to buy', back: 'broke out, now back within 3% under the pivot', fell: 'broke out, now more than 3% under the pivot again', gone: 'breakout missed or rejected', none: 'no base' };
/** one key per state; the study and the page use this same function */
export function chanceKey(trend: string, setup: string, toPivot: number | null, heavy: boolean): string {
  const s = heavy ? 'heavy' : setup === 'FORMING' || setup === 'NEAR' ? (toPivot == null ? 'deep' : Math.abs(toPivot) <= 1 ? 'at' : Math.abs(toPivot) <= 3 ? 'near' : Math.abs(toPivot) <= 5 ? 'mid' : Math.abs(toPivot) <= 7 ? 'far' : Math.abs(toPivot) <= 10 ? 'low' : 'deep')
    : setup === 'BREAKOUT' || setup === 'RETEST' || setup === 'EMA50' ? 'out' : setup === 'LATE' ? ((toPivot ?? 0) > 7 ? 'over' : 'late') : setup === 'FAILED' ? ((toPivot ?? -9) >= -3 ? 'back' : 'fell') : setup === 'REJECTED' || setup === 'MISSED' ? 'gone' : 'none';
  return `${trend}|${s}`;
}
export const CHANCE_MIN = 30;
const D = data as any;
/** null = fewer than 30 past cases, or the signal is already there */
export function chanceOf(m: BetMarket, c: ChartRead | null): Chance | null {
  if (!c || (c.buy === 'yes' && c.trend === 'yes')) return null;
  const k = chanceKey(c.trend, c.setup, c.toPivot, !!c.heavyBreak), s = D[m]?.states?.[k]; if (!s || s.n < CHANCE_MIN) return null;
  const [t, p] = k.split('|'); return { p20: s.p20, p60: s.p60, n: s.n, co: s.co, state: `${TREND[t] ?? t}, ${PLACE[p]}` };
}
export interface After { n: number; up: number; upAll: number; beat: number; mid: number; midAll: number }
export const chanceStudy = (m: BetMarket): { shares: number; from: string; to: string; all20: number; signals: number; after: Record<'60' | '120' | '250', After>; doubled: { n: number; p: number; all: number } } | null => D[m] ?? null;

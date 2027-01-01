// zzz1430 — the company scores on the Raise board: which one orders the table, the lowest value to show, and their CSV columns. Pure.
import { DECISION_META } from '../gu-decision';
import { priceVsPeers } from '../gu-peer-value';
import type { ScoreBundle } from '../gu-score-bundle';
import { keyOf } from './view';
import type { GbRow } from './types';

export type ScoreKey = 'overall' | 'sky' | 'mb' | 'opp' | 'peer' | 'raise' | 'new';
export type ScoreMap = ReadonlyMap<string, ScoreBundle>;
export const SCORE_SORTS: ReadonlyArray<[ScoreKey, string]> = [['overall', 'Overall'], ['sky', 'Next Sky Gold'], ['mb', 'Multibagger'], ['opp', 'Opportunity'], ['peer', 'Cheapest against peers'], ['raise', 'Raise score'], ['new', 'Newest']];
export function scoreValue(r: GbRow, m: ScoreMap, k: ScoreKey): number | null {
  const b = m.get(keyOf(r));
  switch (k) {
    case 'overall': return b?.overall?.score ?? null;
    case 'sky': return b?.sky.score ?? null;
    case 'mb': return b?.mb.score ?? null;
    case 'opp': return b?.opp.score ?? null;
    case 'peer': return b?.facts?.peer?.gapPct ?? null;
    case 'raise': return r.research?r.research.score:r.sc?.now??null;
    default: return null;
  }
}
/** Highest first, unknown last; equal values keep the incoming order. A lowest value never hides rows when the order has no 0–100 scale. */
export function orderByScore(rows: readonly GbRow[], m: ScoreMap, k: ScoreKey, min = 0): GbRow[] {
  if (k === 'new') return [...rows].sort((a, b) => b.d.localeCompare(a.d));
  const v = rows.map((r, i) => ({ r, i, v: scoreValue(r, m, k) }));
  return v.filter((x) => k === 'peer' || !min || (x.v != null && x.v >= min)).sort((a, b) => (b.v ?? -1e9) - (a.v ?? -1e9) || a.i - b.i).map((x) => x.r);
}
export const SCORE_CSV = ['Overall', 'Next Sky Gold', 'Multibagger', 'Opportunity', 'Price against peers %', 'Comparable value against price %', 'Same, low end %', 'Same, high end %', 'Decision', 'Conviction', 'Delivery'];
export function scoreCells(r: GbRow, m: ScoreMap): unknown[] {
  const b = m.get(keyOf(r)), p = b?.facts?.peer; if (!b) return SCORE_CSV.map(() => null);
  return [b.overall?.score, b.sky.score, b.mb.score, b.opp.score, p ? priceVsPeers(p) : null, p?.gapPct, p?.lowPct, p?.highPct, DECISION_META[b.dec.decision].label, b.dec.conviction, b.dec.deliveryText];
}

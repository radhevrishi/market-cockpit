import { normalizeDecisionSymbol } from '../decisions';
import { addDays, marketDate } from '../exchange-calendar';
import type { ScreenMarket, ScreenRow } from '../screener/types';
import { buyScore } from './buy-score';
import { rsRanks } from '../screener/rs-rank';
import type { SetupEntry } from './new-setups';

export const SHORTLISTS = [
  { id: 'conviction-beats', name: 'Conviction Beats', num: '12', href: '/watchlists?tab=conviction' },
  { id: 'technicals-best', name: 'Technicals', num: '13', href: '/multibagger?tab=technicals-ind' },
  { id: 'special-situations', name: 'Special Situations', num: '14', href: '/special-situations' },
  { id: 'transformation-radar', name: 'Transformation Radar', num: '15', href: '/concall-intel?tab=radar' },
  { id: 'transformational-gainers', name: 'Transformational Gainers', num: '16', href: '/transformational-gainers' },
] as const;
export type ShortlistId = (typeof SHORTLISTS)[number]['id'];
export const SHORTLIST_LIMIT = 40;

export interface ShortlistHit {
  ticker: string;
  name?: string | null;
  date?: string | null;
  detail?: string;
}

export function evidenceDate(market: ScreenMarket, timestamp?: string | null): string | null {
  if (!timestamp) return null;
  const local = /^(\d{4}-\d{2}-\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/.exec(timestamp);
  if (local) {
    const day = new Date(local[1] + 'T00:00:00Z');
    return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === local[1] ? local[1] : null;
  }
  const time = new Date(timestamp);
  return Number.isFinite(time.getTime()) ? marketDate(market, time) : null;
}

export function uniqueShortlist(hits: readonly ShortlistHit[]) {
  const byTicker = new Map<string, ShortlistHit>();
  for (const hit of hits) {
    const ticker = normalizeDecisionSymbol(hit.ticker);
    if (!ticker) continue;
    const first = byTicker.get(ticker);
    if (!first) byTicker.set(ticker, { ...hit, ticker });
    else if (hit.date && (!first.date || hit.date > first.date)) byTicker.set(ticker, { ...first, date: hit.date });
  }
  return [...byTicker.values()];
}

export function datedShortlistEntries(source: string, hits: readonly ShortlistHit[], today: string): SetupEntry[] {
  const oldest = addDays(today, -6);
  const eligible = hits.filter(hit => hit.date && hit.date >= oldest && hit.date <= today);
  return uniqueShortlist(eligible).map(hit => ({ source, ticker: hit.ticker, date: hit.date!, basis: 'evidence' }));
}

export function rankTechnicalShortlist(rows: readonly ScreenRow[], symbols: ReadonlySet<string>, now: Date): ShortlistHit[] {
  const ranks = rsRanks(rows);
  return rows.flatMap(row => {
    if (!symbols.has(normalizeDecisionSymbol(row.t))) return [];
    const read = buyScore(row, row.rsR ?? ranks.get(row.t.toUpperCase()) ?? null, now);
    return read.score >= 60 && ['PIVOT_ZONE', 'WAIT_PIVOT'].includes(read.entryCheck.status)
      ? [{ ticker: row.t, name: row.n, score: read.score, detail: read.entryCheck.reason }] : [];
  }).sort((a, b) => b.score - a.score || a.ticker.localeCompare(b.ticker));
}

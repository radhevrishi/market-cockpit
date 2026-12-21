import type { IbdWeekly } from './ibd-leaders';
import { addDays } from '../exchange-calendar';

export const NEW_SETUPS_ID = 'new-setups';
export const NEW_SETUPS_KIND = 'cc-new-setups-v1';
export const TRACKED_BUILT_INS = [
  'in-zachs', 'in-future-nvda-2', 'us-future-nvda-india2', 'us-future-nvda',
  'in-minervini', 'us-minervini', 'in-breakout', 'us-breakout', 'in-growth-stocks',
] as const;

export interface SetupSource { id: string; name: string; tickers: string[] }
export interface SetupEntry { ticker: string; source: string; date: string; basis?: 'evidence' }
export interface SetupHistory {
  baseline: string;
  checkedAt: string;
  hash: string;
  sources: SetupSource[];
  entries: SetupEntry[];
  ibdWeekly?: IbdWeekly;
}

export function setupsInWindow(entries: readonly SetupEntry[], today: string): SetupEntry[] {
  const oldest = addDays(today, -6);
  return entries.filter(e => e.date >= oldest && e.date <= today);
}

/** Record an entry when a ticker first joins a source or re-enters after leaving it.
 * The initial snapshot establishes membership without marking the existing list as new. */
export function observeSetups(previous: SetupHistory | null, sources: SetupSource[], date: string, checkedAt: string, hash: string): SetupHistory {
  if (previous && checkedAt <= previous.checkedAt) return previous;
  const previousMembers = new Map(previous?.sources.map(s => [s.id, new Set(s.tickers)]) ?? []);
  const entries = new Map<string, SetupEntry>();
  for (const e of setupsInWindow(previous?.entries ?? [], date)) entries.set(`${e.source}:${e.ticker}`, e);
  for (const source of sources) {
    const baseline = previousMembers.get(source.id);
    if (!baseline) continue;
    for (const ticker of source.tickers) {
      if (!baseline.has(ticker)) entries.set(`${source.id}:${ticker}`, { ticker, source: source.id, date });
    }
  }
  return { baseline: previous?.baseline ?? date, checkedAt, hash, sources, entries: [...entries.values()] };
}

'use client';

import { useEffect, useState } from 'react';
import { fetchBenchShared } from '@/lib/bench-client';
import { getBenchSince, getConvictionList } from '@/lib/conviction-beats';
import { getUsConvictionList, passesUsConvictionFilter, readUsConvictionBin, usPresetFilters, type UsConvictionEntry } from '@/lib/conviction-beats-us';
import { FILTER_DEFAULT, indiaPresetFilters, mergeCbEntries, passesConvictionFilter, serverBenchToCbEntries } from '@/lib/conviction-filter-india';
import { pollWhenVisible } from '@/lib/client-fetch';
import { normalizeDecisionSymbol } from '@/lib/decisions';
import { evidenceDate, uniqueShortlist, type ShortlistHit, type ShortlistId } from '@/lib/command-center/research-shortlists';
import type { ScreenMarket } from '@/lib/screener/types';
import type { TgBestRow } from '@/lib/transformational/board-filters';

type RemoteId = Exclude<ShortlistId, 'technicals-best'>;
type Result = { hits: ShortlistHit[]; error?: boolean };
const sourceIds: RemoteId[] = ['conviction-beats', 'special-situations', 'transformation-radar', 'transformational-gainers'];

async function json(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('Source unavailable');
  const data = await response.json();
  if (data.error || data.ok === false || data.building) throw Error('Source unavailable');
  return data;
}

async function conviction(market: ScreenMarket, signal: AbortSignal): Promise<Result> {
  const scoreRank = (a: { composite_score: number; filing_date: string }, b: typeof a) =>
    (b.composite_score || 0) - (a.composite_score || 0) || b.filing_date.localeCompare(a.filing_date);
  if (market === 'IN') {
    const remote = await fetchBenchShared();
    const since = getBenchSince();
    const preset = { ...FILTER_DEFAULT, ...indiaPresetFilters() };
    const merged = mergeCbEntries(getConvictionList(), serverBenchToCbEntries(remote?.entries));
    const hits = merged.filter(e => (!since || e.filing_date >= since) && passesConvictionFilter(e, preset)).sort(scoreRank);
    return { hits: uniqueShortlist(hits.map(e => ({ ticker: e.ticker, name: e.company, detail: e.tier, date: evidenceDate(market, e.filing_date) }))), error: !remote };
  }
  const remote = await json('/api/v1/bench-us', signal).catch(() => null);
  const versionsMatch = !remote?.engine_version || remote.engine_version === remote.current_engine_version;
  const removed = new Set(readUsConvictionBin().map(e => normalizeDecisionSymbol(e.ticker)));
  const by = new Map<string, UsConvictionEntry>();
  for (const e of [...getUsConvictionList(), ...(versionsMatch ? remote?.entries ?? [] : [])]) {
    const key = normalizeDecisionSymbol(e.ticker);
    if (!key || removed.has(key)) continue;
    const existing = by.get(key);
    if (!existing || e.filing_date >= existing.filing_date) by.set(key, e);
  }
  const preset = usPresetFilters();
  const hits = [...by.values()].filter(e => passesUsConvictionFilter(e, preset)).sort(scoreRank);
  return { hits: uniqueShortlist(hits.map(e => ({ ticker: e.ticker, name: e.company, detail: e.tier, date: evidenceDate(market, e.filing_date) }))), error: !remote || !versionsMatch };
}

async function load(id: RemoteId, market: ScreenMarket, signal: AbortSignal): Promise<Result> {
  if (id === 'conviction-beats') return conviction(market, signal);
  if (id === 'transformation-radar' && market !== 'IN') return { hits: [] };
  const path = id === 'special-situations' ? '/api/v1/special-situations/feed?view=command-center&market=' + market
    : id === 'transformation-radar' ? '/api/v1/concall-intel/transformation-screener?view=command-center&days=90'
    : '/api/v1/home/tg-best?market=' + market;
  const { rows } = await json(path, signal);
  if (!Array.isArray(rows)) throw Error('Shortlist temporarily unavailable');
  if (id !== 'transformational-gainers') return { hits: rows };
  return { hits: (rows as TgBestRow[]).map(e => ({
    ticker: e.ticker, name: e.company, date: evidenceDate(market, e.latestSession), detail: e.theme,
  })) };
}

export function useResearchShortlists(market: ScreenMarket, active: string, recent: boolean) {
  const [results, setResults] = useState<Partial<Record<ScreenMarket, Partial<Record<RemoteId, Result>>>>>({});
  useEffect(() => {
    const sources = sourceIds.filter(id => (recent || id === active) && (market === 'IN' || id !== 'transformation-radar'));
    if (!sources.length) return;
    const stop = new AbortController();
    const refresh = () => {
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(90_000)]);
      for (const source of sources) void load(source, market, signal).then(result => {
        if (!stop.signal.aborted) setResults(old => ({ ...old, [market]: { ...old[market], [source]: result } }));
      }).catch(() => {
        if (!stop.signal.aborted) setResults(old => ({ ...old, [market]: { ...old[market], [source]: { hits: old[market]?.[source]?.hits ?? [], error: true } } }));
      });
    };
    const off = pollWhenVisible(refresh, 180_000, { runImmediately: true });
    const onBench = () => { if (sources.includes('conviction-beats')) refresh(); };
    window.addEventListener('conviction-beats:updated', onBench);
    window.addEventListener('conviction-beats-us:updated', onBench);
    return () => { stop.abort(); off(); window.removeEventListener('conviction-beats:updated', onBench); window.removeEventListener('conviction-beats-us:updated', onBench); };
  }, [market, active, recent]);
  return results[market];
}

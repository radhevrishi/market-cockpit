'use client';

import { useEffect, useState } from 'react';
import { getConvictionList } from '@/lib/conviction-beats';
import { getUsConvictionList, passesUsConvictionFilter, usPresetFilters } from '@/lib/conviction-beats-us';
import { FILTER_DEFAULT, indiaPresetFilters, passesConvictionFilter } from '@/lib/conviction-filter-india';
import { pollWhenVisible } from '@/lib/client-fetch';
import { PHASE } from '@/lib/results-book';
import { fetchPicks, isLate } from '@/lib/results-picks';
import { evidenceDate, uniqueShortlist, type ShortlistHit, type ShortlistId } from '@/lib/command-center/research-shortlists';
import type { ScreenMarket } from '@/lib/screener/types';
import type { TgBestRow } from '@/lib/transformational/board-filters';

type RemoteId = Exclude<ShortlistId, 'technicals-best'>;
type Result = { hits: ShortlistHit[]; error?: boolean; at?: string; /** why it is empty */ why?: string };
export const researchSourceIds: RemoteId[] = ['conviction-beats', 'special-situations', 'transformation-radar', 'transformational-gainers'];

async function json(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('Source unavailable');
  const data = await response.json();
  if (data.error || data.ok === false || data.building) throw Error('Source unavailable');
  return data;
}

/** zzz1456 — the server's own Conviction Beats list. Only when it cannot answer: this browser's copy, completed with debt, float and trend first. */
async function conviction(market: ScreenMarket): Promise<Result> {
  const list = await fetchPicks(market);
  if (list) return { at: list.at, hits: uniqueShortlist(list.rows.map(p => ({ ticker: p.t, name: p.c, date: evidenceDate(market, p.d), late: isLate(p),
    detail: `${PHASE[p.ph].label} · ${p.tier === 'BLOCKBUSTER' ? 'Blockbuster' : 'Strong'} · ${Math.round(p.pts)} points${p.ok ? ' · not all figures known' : ''}` }))) };
  const byScore = (a: { composite_score: number; filing_date: string }, b: typeof a) =>
    (b.composite_score || 0) - (a.composite_score || 0) || b.filing_date.localeCompare(a.filing_date);
  const { withCbFigures } = await import('@/lib/use-debt-equity');
  const kept = market === 'IN'
    ? (await withCbFigures(getConvictionList(), 'IN')).filter(e => passesConvictionFilter(e, { ...FILTER_DEFAULT, ...indiaPresetFilters() }))
    : (await withCbFigures(getUsConvictionList(), 'US')).filter(e => passesUsConvictionFilter(e, usPresetFilters()));
  return { hits: uniqueShortlist([...kept].sort(byScore).map(e => ({ ticker: e.ticker, name: e.company, detail: e.tier, date: evidenceDate(market, e.filing_date) }))), error: true };
}

export async function loadShortlist(id: RemoteId, market: ScreenMarket, signal: AbortSignal): Promise<Result> {
  if (id === 'conviction-beats') return conviction(market);
  if (id === 'transformation-radar' && market !== 'IN') return { hits: [] };
  const path = id === 'special-situations' ? '/api/v1/special-situations/feed?view=command-center&market=' + market
    : id === 'transformation-radar' ? '/api/v1/concall-intel/transformation-screener?view=command-center&days=90'
    : '/api/v1/home/tg-best?market=' + market;
  const { rows, checked, at, why } = await json(path, signal);
  if (!Array.isArray(rows)) throw Error('Shortlist temporarily unavailable');
  // zzz1500 — an empty special-situations list says whether nothing qualifies or the check could not run
  if (id === 'special-situations') {
    if (checked === false && !rows.length) throw Error('Shortlist temporarily unavailable');
    return { hits: rows, at, why: `No event qualifies now: ${why?.events ?? 0} events read, ${why?.waiting ?? 0} not confirmed yet, ${why?.noTicker ?? 0} without a listed company.` };
  }
  if (id !== 'transformational-gainers') return { hits: rows };
  return { hits: (rows as TgBestRow[]).map(e => ({
    ticker: e.ticker, name: e.company, date: evidenceDate(market, e.latestSession), detail: e.theme,
  })) };
}

export function useResearchShortlists(market: ScreenMarket, active: string, recent: boolean) {
  const [results, setResults] = useState<Partial<Record<ScreenMarket, Partial<Record<RemoteId, Result>>>>>({});
  useEffect(() => {
    const sources = researchSourceIds.filter(id => (recent || id === active) && (market === 'IN' || id !== 'transformation-radar'));
    if (!sources.length) return;
    const stop = new AbortController();
    const refresh = () => {
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(90_000)]);
      for (const source of sources) void loadShortlist(source, market, signal).then(result => {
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

'use client';

import { useEffect, useState } from 'react';
import { chartApiUrl, chartFetch, sharedChartCache } from '../chart-load-cache';
import { freshChart } from '../chart-refresh';
import { isTradingDay, type Market } from '../exchange-calendar';
import { archiveTicker } from '../research-archive';
import { completedVolumeBars, volumeQualityWithFreshness } from './volume-quality';

const MAX_REQUESTS = 80;
const CONCURRENCY = 3;
type Read = ReturnType<typeof volumeQualityWithFreshness> & { venue?: 'BSE' };
type VolumeReads = Record<string, Read | null>;
const EMPTY: VolumeReads = {};

export function tableVolumeFromChart(raw: any, market: Market, ticker: string, cut: string, venue?: 'BSE'): Read | null {
  const key = archiveTicker(ticker);
  if (!key || !raw?.ok || raw.market !== market || archiveTicker(raw.ticker) !== key
    || raw.interval !== '1d' || raw.basis !== 'price' || (raw.requestedExchange ?? null) !== (venue ?? null) || (venue && (market !== 'IN' || raw.symbol !== ticker + '.BO'))) return null;
  const bars = completedVolumeBars(raw, cut).filter(bar => isTradingDay(market, bar.date));
  return { ...volumeQualityWithFreshness(bars, market, cut), ...(venue ? { venue } : {}) };
}

/** Fill the holes in a shortlist using the shared daily chart cache and the same technical score as the build. */
export function useTableVolume(tickers: readonly {ticker: string; bse: boolean}[], market: Market, cut: string): VolumeReads {
  const requested = JSON.stringify(tickers.slice(0, MAX_REQUESTS));
  const batch = market + ':' + cut + ':' + requested;
  const [results, setResults] = useState<{ batch: string; scores: VolumeReads } | null>(null);
  useEffect(() => {
    if (requested === '[]') return;
    const controller = new AbortController();
    const { signal } = controller;
    const queue: { ticker: string; bse: boolean }[] = JSON.parse(requested);
    const read = async (ticker: string, venue?: 'BSE') => {
      const url = chartApiUrl(ticker, market, venue, 'D', '2y', 'price');
      try {
        let raw = freshChart(sharedChartCache(), url, 5 * 60_000);
        if (!raw) {
          const response = await chartFetch(url, { signal });
          if (response.ok) raw = await response.json();
        }
        return tableVolumeFromChart(raw, market, ticker, cut, venue);
      } catch { return null; }
    };
    const worker = async () => {
      while (queue.length && !signal.aborted) {
        const { ticker, bse } = queue.shift()!;
        let score = await read(ticker);
        // Keep listing volume separate. BSE history can score a dual-listed company with a newer NSE listing.
        if (score?.score == null && market === 'IN' && bse && !signal.aborted) {
          const other = await read(ticker, 'BSE');
          if (other?.score != null) score = other;
        }
        if (!signal.aborted) setResults(old => ({
          batch, scores: { ...(old?.batch === batch ? old.scores : {}), [ticker]: score },
        }));
      }
    };
    void Promise.all(Array.from({ length: CONCURRENCY }, worker));
    return () => controller.abort();
  }, [batch, requested, market, cut]);
  return results?.batch === batch ? results.scores : EMPTY;
}

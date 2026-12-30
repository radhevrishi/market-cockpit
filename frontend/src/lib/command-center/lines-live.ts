'use client';
// zzz1507 — the 50 and 200-day EMA of companies the screener data does not hold (special situations, small BSE names), read from their
// own daily chart (the chart page's request, so its cache is shared). Without this such a name could sit below its 200-day line unseen.
import { useEffect, useState } from 'react';
import { chartApiUrl, chartFetch, sharedChartCache } from '../chart-load-cache';
import { freshChart } from '../chart-refresh';
import { emaOf } from '../screener/tech';
import type { ScreenRow } from '../screener/types';
import { barsForContraction, type VcpMarket } from './vcp-live';

export interface Lines { px: number; ema50: number | null; ema200: number | null }
export function linesOf(closes: readonly number[]): Lines | null {
  const n = closes.length;
  return n ? { px: closes[n - 1], ema50: n >= 50 ? emaOf(closes, 50) : null, ema200: n >= 200 ? emaOf(closes, 200) : null } : null;
}
/** lays the chart's lines under a row that has none; a price already on the row (a live quote) wins */
export function withLines(r: ScreenRow, x: Lines | null | undefined): ScreenRow {
  if (!x) return r;
  const a = r as any;
  return { ...r, px: a.px ?? x.px, ema50: a.ema50 ?? x.ema50, ema200: a.ema200 ?? x.ema200 } as ScreenRow;
}

const memo = new Map<string, { at: number; x: Lines | null }>();
const KEEP = 30 * 60_000;
async function read(t: string, m: VcpMarket, signal: AbortSignal): Promise<Lines | null> {
  const url = chartApiUrl(t, m, undefined, 'D', '2y', 'price');
  let raw: any = freshChart(sharedChartCache(), url, 10 * 60_000);
  if (!raw) { const r = await chartFetch(url, { signal }); if (!r.ok) return null; raw = await r.json(); }
  return linesOf(barsForContraction(raw, m).map((b) => b.close));
}

/** ticker → lines; null = no chart (kept, marked); a ticker missing from the map is still being read */
export function useLines(tickers: readonly string[], m: VcpMarket): Map<string, Lines | null> {
  const [done, setDone] = useState<Map<string, Lines | null>>(new Map());
  const key = `${m}|${tickers.join(',')}`;
  useEffect(() => {
    const ctl = new AbortController();
    const list = [...new Set(tickers)];
    const have = () => new Map(list.filter((t) => memo.has(`${m}:${t}`)).map((t) => [t, memo.get(`${m}:${t}`)!.x] as const));
    const todo = list.filter((t) => { const e = memo.get(`${m}:${t}`); return !e || Date.now() - e.at > KEEP; });
    setDone(have());
    if (!todo.length) return;
    let i = 0, n = 0;
    const worker = async () => {
      while (i < todo.length && !ctl.signal.aborted) {
        const t = todo[i++];
        let x: Lines | null = null;
        try { x = await read(t, m, ctl.signal); } catch { /* no chart: the row stays, marked */ }
        if (ctl.signal.aborted) return;
        memo.set(`${m}:${t}`, { at: Date.now(), x });
        if (++n % 8 === 0) setDone(have());
      }
    };
    void Promise.all(Array.from({ length: 6 }, worker)).then(() => { if (!ctl.signal.aborted) setDone(have()); });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return done;
}

'use client';
// zzz1337b — Command Center fills the Contraction (VCP) Score straight away for the rows on screen that the screener build has
// not scored yet (the build adds the score company by company over its runs). Same engine and bar preparation as the
// screener (completed sessions; India corporate-action jumps adjusted). Up to 200 rows, 6 charts at a time; chart reads are
// shared with the chart cache, so a stock already opened costs nothing.
import { useEffect, useState } from 'react';
import { lastCompletedSession, isTradingDay } from '../exchange-calendar';
import { chartFetch, sharedChartCache, chartApiUrl } from '../chart-load-cache';
import { freshChart } from '../chart-refresh';
import { contractionScore, type CBar, type ContractionRead } from '../contraction-score';
import { adjustIndiaGaps } from '../exit-rule';

export type VcpMarket = 'US' | 'IN';
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** chart API JSON → completed daily bars for the contraction engine */
export function barsForContraction(raw: any, m: VcpMarket, now = new Date()): CBar[] {
  const B = raw?.bars;
  if (!B?.t) return [];
  const cut = lastCompletedSession(m, now);
  let list = B.t.map((t: number, i: number) => ({ t, o: B.o[i], h: B.h[i], l: B.l[i], c: B.c[i], v: B.v?.[i] ?? 0 }))
    .filter((x: any) => [x.o, x.h, x.l, x.c].every((v: unknown) => fin(v) && (v as number) > 0));
  if (m === 'IN') list = adjustIndiaGaps(list).bars;
  return list.map((x: any) => ({ date: new Date(x.t).toISOString().slice(0, 10), open: x.o, high: x.h, low: x.l, close: x.c, volume: fin(x.v) ? x.v : 0 }))
    .filter((x: CBar) => x.date <= cut && isTradingDay(m, x.date));
}

export async function readContraction(t: string, m: VcpMarket, signal?: AbortSignal): Promise<ContractionRead | null> {
  const url = chartApiUrl(t, m, undefined, 'D', '2y', 'price');   // zzz1359 — the chart page's exact URL (shares its cache)
  let raw: any = freshChart(sharedChartCache(), url, 10 * 60_000);
  if (!raw) { const r = await chartFetch(url, { signal }); if (!r.ok) return null; raw = await r.json(); }
  const bars = barsForContraction(raw, m);
  return bars.length ? contractionScore(bars) : null;
}

const memo = new Map<string, ContractionRead | null>();   // per page session

/** Scores for the given tickers that have none from the build. Returns a map ticker → read (null = no base / no data). */
export function useVcpLive(tickers: readonly string[], m: VcpMarket, limit = 80): Map<string, ContractionRead | null> {
  const [, bump] = useState(0);
  const key = tickers.slice(0, limit).join(',');
  useEffect(() => {
    const ctl = new AbortController();
    const todo = tickers.slice(0, limit).filter((t) => !memo.has(`${m}:${t}`));
    if (!todo.length) return;
    let i = 0, done = 0;
    const worker = async () => {
      while (i < todo.length && !ctl.signal.aborted) {
        const t = todo[i++];
        try { memo.set(`${m}:${t}`, await readContraction(t, m, ctl.signal)); } catch { if (!ctl.signal.aborted) memo.set(`${m}:${t}`, null); }
        if (++done % 8 === 0 && !ctl.signal.aborted) bump((x) => x + 1);
      }
    };
    void Promise.all(Array.from({ length: 6 }, worker)).then(() => { if (!ctl.signal.aborted) bump((x) => x + 1); });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, m]);
  const out = new Map<string, ContractionRead | null>();
  for (const t of tickers.slice(0, limit)) if (memo.has(`${m}:${t}`)) out.set(t, memo.get(`${m}:${t}`) ?? null);
  return out;
}

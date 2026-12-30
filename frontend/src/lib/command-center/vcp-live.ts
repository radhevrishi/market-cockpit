'use client';
// zzz1337b — Command Center fills the Contraction (VCP) Score straight away for the rows on screen that the screener build has
// not scored yet (the build adds the score company by company over its runs). Same engine and bar preparation as the
// screener (completed sessions; India corporate-action jumps adjusted). Up to 200 rows, 6 charts at a time; chart reads are
// shared with the chart cache, so a stock already opened costs nothing.
import { useEffect, useMemo, useState } from 'react';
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
  if (![B?.t,B?.o,B?.h,B?.l,B?.c].every(Array.isArray)) return [];
  const cut = lastCompletedSession(m, now);
  let list = B.t.map((t: number, i: number) => ({ t, o: B.o[i], h: B.h[i], l: B.l[i], c: B.c[i], v: B.v?.[i] ?? 0 }))
    .filter((x: any) => fin(x.t) && x.t>0 && x.t<=8640000000000000 && x.h>=x.l && [x.o, x.h, x.l, x.c].every((v: unknown) => fin(v) && (v as number) > 0));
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
  const [revision, bump] = useState(0);
  const key = tickers.slice(0, limit).join(',');
  const selected=useMemo(()=>key?key.split(','):[],[key]);
  const session=lastCompletedSession(m,new Date());
  const prefix=m+':'+session+':';
  useEffect(() => {
    for(const k of memo.keys())if(k.startsWith(m+':')&&!k.startsWith(prefix))memo.delete(k);
    const ctl = new AbortController();
    const todo = selected.filter(t=>!memo.get(prefix+t));
    if (!todo.length) return;
    let i = 0, done = 0;
    const worker = async () => {
      while (i < todo.length && !ctl.signal.aborted) {
        const t = todo[i++];
        let read: ContractionRead | null = null;
        try { read=await readContraction(t,m,ctl.signal); } catch { /* retry on next selection */ }
        if(ctl.signal.aborted)return;
        memo.set(prefix+t,read);
        if (++done % 8 === 0 && !ctl.signal.aborted) bump((x) => x + 1);
      }
    };
    void Promise.all(Array.from({ length: 6 }, worker)).then(() => { if (!ctl.signal.aborted) bump((x) => x + 1); });
    return () => ctl.abort();
  }, [selected,m,prefix]);
  return useMemo(()=>{
    void revision;
    const out=new Map<string,ContractionRead|null>();
    for(const t of selected)if(memo.has(prefix+t))out.set(t,memo.get(prefix+t)??null);
    return out;
  },[selected,prefix,revision]);
}

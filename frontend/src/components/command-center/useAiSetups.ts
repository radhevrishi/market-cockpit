'use client';

import { useEffect, useState } from 'react';
import { pollWhenVisible } from '@/lib/client-fetch';
import { bookAiSetupHits, putAiSetupHits, researchAiSetupHits, type AiSetupHit } from '@/lib/command-center/ai-setups';
import type { CcMarket } from '@/lib/command-center/screens';

type Readout = { market: CcMarket; recent: boolean; hits: AiSetupHit[]; history?:AiSetupHit[]; unavailable: string[] };

async function json(url: string, signal: AbortSignal, body?: unknown) {
  const r = await fetch(url, { signal, ...(body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {}) });
  if (!r.ok) throw Error(`Screener HTTP ${r.status}`);
  return r.json();
}

export async function loadAiSetups(market:CcMarket,heldSymbols:string,recent:boolean,signal:AbortSignal,includeHistory=false):Promise<Readout> {
  let history:AiSetupHit[]|undefined;
  const sources: Array<[string, Promise<AiSetupHit[]>]> = recent ? [] : [
    ['AI presets', json(`/api/v1/ai-screeners?market=${market}&view=command-center`, signal).then(d => d.hits)],
    ['Cash-backed Acceleration', json(`/api/v1/ai-screeners/research?market=${market}&view=CASH`, signal).then(researchAiSetupHits)],
  ];
  sources.push(['Long puts', json(`/api/v1/options-ideas?market=${market}&guide=puts`, signal).then(data => {
    const current=putAiSetupHits(data,recent);
    // New Stocks includes dated setups even after they leave AI Screeners.
    if(!recent&&includeHistory)history=putAiSetupHits(data,true).slice(current.length);
    return current;
  })]);
  if (market === 'IN') sources.push(['Execution Proof', json('/api/v1/ai-screeners/research?market=IN&view=PROOF', signal).then(researchAiSetupHits)]);
  if (heldSymbols && !recent) sources.push(['Hold / Sell', json('/api/v1/ai-screeners', signal, { market, tickers: heldSymbols.split(',') }).then(d => bookAiSetupHits(d.rows))]);
  const results = await Promise.allSettled(sources.map(([, request]) => request));
  return {
    market, recent, history, hits: results.flatMap(r => r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []),
    unavailable: sources.filter((_, i) => results[i].status === 'rejected').map(([label]) => label),
  };
}

export function useAiSetups(market: CcMarket, active: boolean, heldSymbols: string, recent = false) {
  const [readout, setReadout] = useState<Readout | null>(null);
  useEffect(() => {
    if (!active) return;
    const stopRequest = new AbortController();
    let fetching = false;
    const load = async () => {
      if (fetching) return;
      fetching = true;
      const signal = AbortSignal.any([stopRequest.signal, AbortSignal.timeout(115_000)]);
      const next=await loadAiSetups(market,heldSymbols,recent,signal);
      if (!stopRequest.signal.aborted) setReadout(next);
      fetching = false;
    };
    const stopPoll = pollWhenVisible(() => { void load(); }, 120_000, { runImmediately: true });
    return () => { stopRequest.abort(); stopPoll(); };
  }, [active, market, heldSymbols, recent]);
  return readout?.market === market && readout.recent === recent ? readout : null;
}

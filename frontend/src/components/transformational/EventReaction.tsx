'use client';
import { useState } from 'react';
import { sharedFetchJson } from '@/lib/tab-shared-fetch';
import { matchPublication, readMove, sessionWindows } from '@/lib/transformational/reaction';
import type { TgItem } from '@/lib/transformational/core';
import type { FeedEvent } from '@/lib/command-center/event-feed';

interface Feed {ok:boolean; market:string; ticker:string; events:FeedEvent[]}
interface Daily {ok:boolean; market:string; ticker:string; symbol:string; exchange:string; interval:string; basis:string;
  bars:Parameters<typeof readMove>[2]; provenance:{lastBarFromQuote:boolean;priceBasis:string;source:string}}

export function EventReaction({item}:{item:TgItem}) {
  const {eventDate,market,ticker,sourceUrl}=item;
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<{at:string|null;chart:Daily}|null>(null);
  const [error,setError]=useState(false);
  if (!eventDate || !sessionWindows(market,eventDate,null).length) return <div>Cannot align a session without a dated report.</div>;
  const t=encodeURIComponent(ticker);
  const load=async()=>{
    setBusy(true);setError(false);
    try {
      const stop=AbortSignal.timeout(35000);
      const [chart,feed]=await Promise.all([
        sharedFetchJson<Daily>(`/api/v1/chart/${t}?market=${market}&interval=1d&range=2y&basis=price`,300000,stop),
        item.evidence==='official' && sourceUrl ? sharedFetchJson<Feed>(`/api/v1/command-center/events?feed=1&market=${market}&ticker=${t}&days=730`,600000,stop) : null,
      ]);
      if (!chart?.ok || chart.market!==market || chart.ticker!==ticker || chart.interval!=='1d' || chart.basis!=='price' ||
          !chart.provenance || ![chart.bars?.t,chart.bars?.c,chart.bars?.v].every(Array.isArray)) throw Error();
      const events=feed?.ok && feed.market===market && feed.ticker===ticker && Array.isArray(feed.events) ? feed.events : [];
      setResult({chart,at:matchPublication(market,eventDate,sourceUrl,events)});
    } catch {setError(true);}
    finally {setBusy(false);}
  };
  const dates=sessionWindows(market,eventDate,result?.at ?? null);
  return <div style={{margin:'8px 0',fontSize:12,lineHeight:1.55}}>
    {!result && <button type="button" disabled={busy} onClick={load} style={{padding:6,color:'inherit',background:'var(--mc-bg-1)',border:'1px solid var(--mc-border-2)',borderRadius:5,cursor:'pointer'}}>
      {busy?'Checking trading sessions…':error?'Retry price history':'Check first tradable session'}
    </button>}
    {error && <span role="alert"> Daily closes unavailable. Return unknown.</span>}
    {result && <div role="status">
      <b>{dates.length>1?'Two possible sessions · publication time unavailable':'First scheduled session'}</b>
      {' · '}{result.at ? 'filed '+result.at : 'report dated '+eventDate}
      {dates.map(d=>{
        const move=readMove(market,d,result.chart.bars,result.chart.provenance.lastBarFromQuote,new Date());
        return <div key={d}>{d} · {move ? `${move.pct>0?'+':''}${move.pct}% · ${move.previous} close ${move.base} → ${move.last}`:'completed consecutive closes unavailable'}</div>;
      })}
      <div>{result.chart.symbol} · {result.chart.exchange} · {result.chart.provenance.source} · {result.chart.provenance.priceBasis}</div>
      Daily moves include trading before intraday disclosures. Timing alone cannot establish cause.
    </div>}
  </div>;
}

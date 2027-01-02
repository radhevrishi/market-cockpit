'use client';
import {useEffect,useState} from 'react';
import {reviewGet} from '@/lib/review-fetch';
import {EARLY_URL} from '@/lib/command-center/early-view';
import type {FilingHistory} from '@/lib/screener/early-links';
import css from './EarlyChange.module.css';

export function EarlyHistory({ticker}:{ticker:string}){
  const [query,change]=useState(ticker);
  const [request,open]=useState<{t:string}|null>(null);
  const [data,set]=useState<FilingHistory>();
  const [error,fail]=useState(false);
  const [year,filter]=useState('');
  const [limit,more]=useState(12);
  const t=query.trim().toUpperCase();
  useEffect(()=>{
    if(!request)return;
    const ctrl=new AbortController();
    reviewGet(EARLY_URL+'&history='+encodeURIComponent(request.t),ctrl.signal,'no-store')
      .then(async r=>{
        if(!r.ok)throw Error();
        const value=await r.json();
        if(value?.t!==request.t||!Array.isArray(value.items))throw Error();
        if(!ctrl.signal.aborted)set(value);
      }).catch(()=>{if(!ctrl.signal.aborted)fail(true);});
    return ()=>ctrl.abort();
  },[request]);
  const lookup=(symbol:string)=>{
    set(undefined);filter('');more(12);fail(false);open({t:symbol});
  };
  const shown=data?.items.filter(x=>x.date.startsWith(year))??[];
  return <details data-early-history="" onToggle={e=>{
    if(e.currentTarget.open)change(ticker);
    else{open(null);set(undefined);fail(false);}
  }}>
    <summary>Filing history · Search any India ticker, even without a signal</summary>
    <div className={css.meta}>Available exchange documents and issuer copies. Links alone add no points.</div>
    <form className={css.line} onSubmit={e=>{
      e.preventDefault();
      if(!/^[A-Z0-9.&_-]{1,24}$/.test(t))return;
      lookup(t);
    }}>
      <input aria-label="Filing history ticker" value={query} placeholder="NSE ticker" maxLength={24} onChange={e=>change(e.target.value)}/>
      <button type="submit" disabled={!/^[A-Z0-9.&_-]{1,24}$/.test(t)}>Find filings</button>
      {['MARSONS','BAFNAPH'].map(symbol=><button type="button" key={symbol} onClick={()=>{
        change(symbol);lookup(symbol);
      }}>{symbol}</button>)}
    </form>
    {error?<p role="alert">Could not load filings. Try again.</p>:request&&!data?<p role="status">Checking {request.t}…</p>:null}
    {data&&<>
      <div className={css.line}><b>{data.t} · {data.items.length} links{data.code&&' · BSE '+data.code}</b>
        {!!data.items.length&&<select aria-label="Filing year" value={year} onChange={e=>{filter(e.target.value);more(12);}}>
          <option value="">All years</option>
          {[...new Set(data.items.map(x=>x.date.slice(0,4)))].map(y=><option key={y}>{y}</option>)}
        </select>}
      </div>
      {data.partial&&<p className={css.warning}>The archive returned partial coverage.</p>}
      {!data.items.length?<p>No linked records available. Check the exact NSE ticker.</p>:
        <div className={css.meta}>Same news can appear on both exchanges. Mirror and signed copy dates may differ from publication times. Coverage is partial.</div>}
      {shown.slice(0,limit).map(r=><div key={r.url} className={css.detail}>
        <small>{r.date} · {r.venue}</small><br/>
        <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title} ↗</a>
      </div>)}
      {shown.length>limit&&<button type="button" onClick={()=>more(limit+12)}>More filings · {shown.length-limit} left</button>}
    </>}
  </details>;
}

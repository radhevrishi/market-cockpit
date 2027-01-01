'use client';
import { useEffect, useState } from 'react';
import { currentIndiaBook } from '@/lib/current-india-book';
import { isCashFund } from '@/lib/tradebook/core';
import { type AlertEvent, type PriceAlert, toMid } from '@/lib/alerts/types';
import { chartHrefFor, isTestEvent } from '@/lib/alerts/client';
import { keyForBook, protection, triage } from '@/lib/decision-risk';
import s from './panel.module.css';
export default function AlertReview({alerts,events,create,showLog}:{alerts:PriceAlert[];events:AlertEvent[]|null;
  create:(mid:string)=>void;showLog:(e:AlertEvent)=>void}){
  const [held,setHeld]=useState<string[]|null>();
  const [filter,pick]=useState('all');
  const [bad,invalid]=useState(0);
  useEffect(()=>{
    let active=true;
    function refresh(){
      void currentIndiaBook().then(rows=>{
        if(!active)return;
        if(!rows){setHeld(null);return}
        const positions=rows.filter(r=>Number(r.quantity)>0&&!isCashFund(r.symbol)&&!('market' in r&&r.market==='US'));
        const mids=positions.map(r=>toMid('IN',keyForBook(r.symbol))).filter(m=>m!=null);
        invalid(positions.length-mids.length);
        setHeld(mids);
      });
    }
    refresh();
    window.addEventListener('focus',refresh);
    return ()=>{active=false;window.removeEventListener('focus',refresh)};
  },[]);
  const now=Date.now();
  const grouped=triage(events?.filter(e=>!isTestEvent(e))??[],held??[],now);
  const shown=grouped.filter(r=>filter==='all'||(filter==='held'?r.held:filter==='unread'?r.unread:r.rules>1));
  const audit=protection(alerts,held??[],now);
  const holes=audit.coverage.filter(c=>!c.direct);
  return <details className={s.panel} data-risk="alerts">
    <summary><strong>Alert review</strong>{events?grouped.length+' names in the last 7 days':'History unavailable'} · {held?holes.length+' of '+audit.coverage.length+' India holdings without a standalone downside rule':held===null?'India holdings unavailable':'Reading holdings…'}</summary>
    <p>Loaded log only, including its filters. Test events excluded. India holdings first, then unread names, distinct rules, largest absolute reported change and recency. Signals from different rules can overlap.</p>
    {events&&<>
      <div className={s.row}>{[['all','All'],['held','Held in India'],['unread','Unread'],['cluster','Multiple rules']].map(([key,label])=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>pick(key)}>{label}</button>)}</div>
      {!shown.length&&<p>No matching recent events in the loaded log.</p>}
      {shown.map(r=><details key={r.mid}>
        <summary>{r.mid} {r.held?'· Held ':''}· {r.rules} rules · {r.group.length} fires · {r.unread} unread · {new Date(r.latest.firedAt).toLocaleString()}</summary>
        <p>{r.latest.condition} · Largest absolute reported move {r.magnitude==null?'unavailable':r.magnitude.toFixed(2)+'%'}. {r.held?'Review the thesis and position risk before adding.':r.rules>1?'Check whether these rules use independent evidence.':'Verify the move against the chart and latest filing.'}</p>
        {[...new Map(r.group.map(e=>[e.alertId,e.alertName])).values()].map((name,i)=><div key={i}>{name}</div>)}
        <div className={s.row}><a href={chartHrefFor(r.latest)}>Open chart</a><button type="button" onClick={()=>showLog(r.latest)}>Inspect log</button></div>
      </details>)}
    </>}
    <details>
      <summary>India downside coverage · {held?holes.length+' gaps':'unknown'}</summary>
      <p>Counts active, unexpired ticker and India book rules, including automatic rules. Standalone means a single downside price, trend, momentum or distribution condition. Combined conditions may miss a decline. Indirect watchlists excluded. A configured rule does not guarantee delivery.</p>
      {bad>0&&<p>{bad} unrecognized symbols omitted.</p>}
      {holes.map(r=><div key={r.mid} className={s.item}><span>{r.mid} · {r.compound?r.compound+' combined only':'no direct rule'}</span><button type="button" onClick={()=>create(r.mid)}>Draft 50 EMA alert</button></div>)}
      <a href="/portfolio?tab=analytics">Stress the India book</a>
    </details>
    <details><summary>Rule hygiene · {audit.duplicates.length} overlaps · {audit.expiring.length} expiring within 7 days</summary>
      <p>Matching targets, conditions, interval, trigger and trading session across active rules. Delivery choices and expiry can differ. Nothing is changed.</p>
      {audit.duplicates.map(group=><p key={group[0].id}><b>Same trigger</b> · {group.map(a=>a.name).join(' / ')}</p>)}
      {audit.expiring.map(a=><p key={a.id}>{a.name} · expires {new Date(a.expiresAt!).toLocaleString()}</p>)}
    </details>
  </details>;
}

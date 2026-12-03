'use client';
import {useEffect,useState} from 'react';
import type {snapshotBreadth} from '@/lib/command-center/market-context';
type Breadth = ReturnType<typeof snapshotBreadth>;
type Risk = {market:'IN'|'US';label:string;distribution:number|null;ageMin:number|null};
export default function MarketContext({market,breadth,builtAt}:{market:'IN'|'US';breadth:Breadth;builtAt:string|null}) {
 const [risk,setRisk]=useState<Risk|null>(null);
 useEffect(()=>{
  const ctl=new AbortController();
  fetch('/api/market/leadership-risk?market='+ (market==='IN'?'india':'us'),{signal:ctl.signal})
   .then(r=>r.ok?r.json():null).then(j=>{
    if(ctl.signal.aborted||!j?.ok)return;
    const regime=j.regime;
    const label=typeof regime==='string'?regime:typeof regime?.label==='string'?regime.label:'Unknown';
    const d=j.bench?.dist;
    setRisk({market,label,distribution:d?.volumeOk&&Number.isFinite(d.count)?d.count:null,ageMin:Number.isFinite(j.ageMin)?j.ageMin:null});
   }).catch(()=>{});
  return ()=>ctl.abort();
 },[market]);
 const r=risk?.market===market?risk:null;
 const display=(v:number|null)=>v===null?'—':v.toFixed(0)+'%';
 return <span className="dim" style={{fontSize:12,whiteSpace:'normal'}} title={`Screener snapshot: ${builtAt??'unknown date'}; coverage 50-day ${breadth.sma50.known}/${breadth.universe}, 200-day ${breadth.sma200.known}/${breadth.universe}. Risk cache age: ${r?.ageMin??'unknown'} min.`}>
  Regime: <b>{r?.label??'Unknown'}</b> · &gt;50DMA <b>{display(breadth.sma50.pct)}</b> · &gt;200DMA <b>{display(breadth.sma200.pct)}</b> · Distribution <b>{r?.distribution??'—'}</b>
 </span>;
}

'use client';
import {useEffect,useState} from 'react';
import {sharedFetchJson} from '@/lib/tab-shared-fetch';
import {pollWhenVisible} from '@/lib/client-fetch';
import type {snapshotBreadth} from '@/lib/command-center/market-context';
type Breadth = ReturnType<typeof snapshotBreadth>;
type Risk = {market:'IN'|'US';label:string;distribution:number|null;ageMin:number|null;snapshotAt:string|null;above50:number|null;above200:number|null;universe:number|null};
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
export default function MarketContext({market,breadth,builtAt}:{market:'IN'|'US';breadth:Breadth;builtAt:string|null}) {
 const [risk,setRisk]=useState<Risk|null>(null);
 useEffect(()=>{
  const ctl=new AbortController();
  const load=()=>void sharedFetchJson<any>('/api/market/leadership-risk?market='+ (market==='IN'?'india':'us'),60000,ctl.signal).then(j=>{
    if(ctl.signal.aborted||!j?.ok)return;
    const regime=j.regime;
    const label=typeof regime==='string'?regime:typeof regime?.label==='string'?regime.label:'Unknown';
    const d=j.bench?.dist;
    setRisk({market,label,distribution:d?.volumeOk?num(d.count):null,ageMin:num(j.ageMin),snapshotAt:typeof j.snapshotAt==='string'?j.snapshotAt:null,above50:num(j.breadth?.a50),above200:num(j.breadth?.a200),universe:num(j.breadth?.n)});
   }).catch(()=>{});
  const off=pollWhenVisible(load,()=>600000,{runImmediately:true});
  return ()=>{ctl.abort();off()};
 },[market]);
 const r=risk?.market===market?risk:null;
 const display=(v:number|null)=>v===null?'—':v.toFixed(1)+'%';
 return <span className="dim" style={{fontSize:12,whiteSpace:'normal'}} title={r? `Market Leadership liquid universe: ${r.universe??'unknown'} stocks; snapshot ${r.snapshotAt??'unknown date'}; cache age at read ${r.ageMin??'unknown'} min. All-screener breadth for comparison: 50DMA ${display(breadth.sma50.pct)}; 200DMA ${display(breadth.sma200.pct)}.`:`All-screener snapshot ${builtAt??'unknown date'}; 50DMA coverage ${breadth.sma50.known}/${breadth.universe}; 200DMA coverage ${breadth.sma200.known}/${breadth.universe}.`}>
  Regime: <b>{r?.label??'Unknown'}</b> · {r?'Liquid market breadth':'All-screener breadth (fallback)'} · &gt;50DMA <b>{display(r?r.above50:breadth.sma50.pct)}</b> · &gt;200DMA <b>{display(r?r.above200:breadth.sma200.pct)}</b> · Distribution <b>{r?.distribution??'—'}</b>{r?.snapshotAt?' · '+r.snapshotAt.slice(0,10):''}
 </span>;
}

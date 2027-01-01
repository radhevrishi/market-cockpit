'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {matchLevel,type LevelRow} from '@/lib/screener/match-level';

import {lastCompletedSession} from '@/lib/exchange-calendar';

type Market='IN'|'US';
type Batch={market:Market;at:string;session:string;levels:LevelRow[]};
const id=(market:Market,t:string)=>market+':'+t.toUpperCase();
export const levelLabel='Above 200 EMA or IPO VWAP';

// A failed poll is not a change of market. Preserve that market's latest
// completed close, but never let yesterday's prices qualify after a new close.
export function settleLevels(markets:Market[],responses:PromiseSettledResult<Batch>[],cache:Map<Market,Batch>,now:Date){
  const failed:Market[]=[],saved:Market[]=[],sets:Batch[]=[];
  markets.forEach((m,i)=>{
    const result=responses[i],prior=cache.get(m),session=lastCompletedSession(m,now);
    if(result?.status==='fulfilled'&&result.value.market===m&&result.value.session===session&&
      !(prior?.session===session&&Date.parse(result.value.at)<Date.parse(prior.at))){
      cache.set(m,result.value);
      sets.push(result.value);
    }else if(prior?.session===session){
      saved.push(m);sets.push(prior);
    }else{
      cache.delete(m);failed.push(m);
    }
  });
  return {sets,failed,saved};
}
export function usePriceLevels(active:boolean,market:Market|'ALL'){
  const [attempt,retry]=useState(0);
  const [data,setData]=useState<{key:string;sets:Batch[];failed:string[];saved:string[]}>();
  const batches=useRef(new Map<Market,Batch>());
  const key=market;
  if(!active&&data)setData(undefined);
  useEffect(()=>{
    if(!active){batches.current.clear();return;}
    const ctrl=new AbortController();
    const markets:Market[]=market==='ALL'?['IN','US']:[market];
    const cache=batches.current;
    let running=false;
    const read=async()=>{
      if(running||ctrl.signal.aborted||document.visibilityState==='hidden')return;
      running=true;
      const settled=await Promise.allSettled(markets.map(async m=>{
        const prior=cache.get(m);
        const since=prior?.at?'&since='+encodeURIComponent(prior.at)+'&session='+prior.session:'';
        const res=await fetch('/api/v1/results-trend?market='+m+'&levels=1'+since,{signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(20000)]),cache:attempt?'reload':'default'});
        if(res.status===204&&prior)return prior;
        if(!res.ok)throw Error();
        const body:Batch=await res.json();
        if(body.market!==m||!/^\d{4}-\d\d-\d\d$/.test(body.session)||!Array.isArray(body.levels)||!body.levels.length||
          body.levels.some(row=>!Array.isArray(row)||row.length!==5||typeof row[0]!=='string')||
          new Set(body.levels.map(row=>id(m,row[0]))).size!==body.levels.length)throw Error();
        return body;
      }));
      running=false;
      if(!ctrl.signal.aborted)setData({key,...settleLevels(markets,settled,cache,new Date())});
    };
    void read();
    const interval=setInterval(read,300000);
    document.addEventListener('visibilitychange',read);
    return ()=>{ctrl.abort();clearInterval(interval);document.removeEventListener('visibilitychange',read)};
  },[active,market,key,attempt]);
  return useMemo(()=>{
    const current=active&&data?.key===key?data:null;
    const map=new Map<string,{label:string;detail:string}>();
    const explain=(m:Market,t:string)=>{
      const batch=current?.sets.find(s=>s.market===m);
      if(!batch)return current?'Price snapshot unavailable':'Checking closing prices…';
      const row=batch.levels.find(x=>id(m,x[0])===id(m,t));
      const known=map.get(id(m,t));
      if(known)return known.detail;
      if(!row||!row[1])return batch.session+' · Completed close unavailable';
      const [,close,long,short,vwap]=row;
      const fmt=(n:number)=>n.toLocaleString(m==='IN'?'en-IN':'en-US',{maximumFractionDigits:4});
      return [batch.session,'Close '+fmt(close),long?'200 EMA '+fmt(long):short?'50 EMA '+fmt(short):'EMA unavailable',
        vwap?'IPO VWAP '+fmt(vwap):'IPO VWAP unavailable'].join(' · ');
    };
    let unknown=0;
    for(const s of current?.sets??[])for(const row of s.levels){
      const [t,close,long,short,vwap]=row;
      const flags=matchLevel(row);
      if(!flags.pass){
        if(!close||!(long||short||vwap))unknown++;
        continue;
      }
      const label=[flags.ema200?'200 EMA':flags.ema50?'50 EMA':'',flags.ipo?'IPO VWAP':''].filter(Boolean).join(' + ');
      const fmt=(n:number|null)=>n?.toLocaleString(s.market==='IN'?'en-IN':'en-US',{maximumFractionDigits:4});
      const detail=[s.session,'Close '+fmt(close),long?'200 EMA '+fmt(long):short?'50 EMA '+fmt(short):'',vwap?'IPO VWAP '+fmt(vwap):''].filter(Boolean).join(' · ');
      map.set(id(s.market,t),{label,detail});
    }
    return {active,explain,loading:active&&!current,failed:current?.failed??[],saved:current?.saved??[],unknown,
      sessions:current?.sets.map(s=>s.market+' '+s.session).join(' · '),retry:()=>retry(n=>n+1),
      pass:(m:Market,t:string)=>!active||map.has(id(m,t)),read:(m:Market,t:string)=>map.get(id(m,t))};
  },[active,data,key]);
}
type Levels=ReturnType<typeof usePriceLevels>;
export function LevelControl({levels,toggle}:{levels:Levels;toggle:()=>void}){
  return <div style={{display:'flex',alignItems:'center',gap:'4px 10px',flexWrap:'wrap',fontSize:12,padding:'4px 0'}}>
    <label style={{cursor:'pointer',fontWeight:700}}><input type="checkbox" checked={levels.active} onChange={toggle}/> {levelLabel}</label>
    {levels.active&&<>
      <span>Last close above either line. For listings with 50–199 sessions, the 50 EMA replaces the 200 EMA.</span>
      <span role="status">{levels.loading?'Checking closing prices…':levels.sessions}{!!levels.unknown&&' · '+levels.unknown+' market listings without usable levels'}</span>
      {!!levels.saved?.length&&<span role="alert">{levels.saved.join(', ')} refresh failed. Showing the saved close for the same session. <button type="button" onClick={levels.retry}>Retry</button></span>}
      {!!levels.failed.length&&<span role="alert">{levels.failed.join(', ')} levels unavailable. <button type="button" onClick={levels.retry}>Retry</button></span>}
    </>}
  </div>;
}
export function LevelMatch({levels,m,t}:{levels:Levels;m:Market;t:string}){
  const item=levels.read(m,t);
  return item?<small style={{display:'block',fontWeight:650,color:'var(--mc-cyan)'}} title={item.detail}>{item.label}</small>:null;
}

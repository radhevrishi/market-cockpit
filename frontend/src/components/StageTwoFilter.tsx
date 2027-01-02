'use client';
import {useCallback,useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {parseStageBatch,stageSymbol,stageWeek,type StageMarket,type StageState} from '../lib/screener/stage-two';

type Market=StageMarket;
type Batch=NonNullable<ReturnType<typeof parseStageBatch>>;
export interface StageGate {
  enabled:boolean; toggle:()=>void; loading:boolean; failed:boolean; retry:()=>void;
  pass:(ticker:string,market?:Market,exchange?:string)=>boolean;
  state:(ticker:string,market?:Market,exchange?:string)=>StageState;
  unknown:number; sessions:string; unavailable:string;
}

const pref=(scope:string)=>'mc:stage-two:v1:'+scope;
const listeners=new Set<()=>void>();
const fallback=new Map<string,boolean>();
function enabledFor(scope:string) {
  if(!scope||typeof window==='undefined')return false;
  if(fallback.has(scope))return !!fallback.get(scope);
  try{return localStorage.getItem(pref(scope))==='1';}catch{return false;}
}
function subscribe(fn:()=>void) {
  listeners.add(fn);
  window.addEventListener('storage',fn);
  return ()=>{listeners.delete(fn);window.removeEventListener('storage',fn);};
}
function none(){return false;}
export function setStageTwo(scope:string,value:boolean) {
  if(!scope||typeof window==='undefined')return;
  try{localStorage.setItem(pref(scope),value?'1':'0');fallback.delete(scope);}catch{fallback.set(scope,value);}
  listeners.forEach(fn=>fn());
}

const TTL=300_000;
const ready=new Map<Market,{until:number;data:Batch}>();
const pending=new Map<Market,{week:string;task:Promise<Batch>}>();
async function load(m:Market,retry:boolean) {
  const now=Date.now(),{week,next}=stageWeek(m,now);
  const running=pending.get(m);
  if(running?.week===week)return running.task;
  const entry=ready.get(m),prior=entry?.data.week===week?entry.data:undefined;
  if(!retry&&entry&&entry.until>now&&prior)return prior;
  const read=async()=>{
    const suffix=prior?'&since='+encodeURIComponent(prior.at)+'&week='+week:'';
    const res=await fetch('/api/v1/results-trend?market='+m+'&stage=2'+suffix,
      {cache:'no-store',signal:AbortSignal.timeout(20000)});
    const result=res.status===204?prior:res.ok?parseStageBatch(await res.json(),m):null;
    if(!result||result.week!==stageWeek(m,Date.now()).week||prior&&Date.parse(result.at)<Date.parse(prior.at))throw Error('Missing weekly stage');
    ready.set(m,{until:Math.min(Date.now()+TTL,next),data:result});
    return result;
  };
  const task=read();
  pending.set(m,{week,task});
  try{return await task;}finally{if(pending.get(m)?.task===task)pending.delete(m);}
}

export function useStageTwo(m:Market|'ALL',scope:string):StageGate {
  const enabled=useSyncExternalStore(subscribe,()=>enabledFor(scope),none);
  const toggle=useCallback(()=>setStageTwo(scope,!enabledFor(scope)),[scope]);
  const [attempt,setAttempt]=useState(0);
  const retry=useCallback(()=>window.dispatchEvent(new CustomEvent('mc:stage-two-retry',{detail:scope})),[scope]);
  useEffect(()=>{
    if(!enabled)return;
    const repeat=(e:Event)=>{if((e as CustomEvent).detail===scope)setAttempt(n=>n+1);};
    window.addEventListener('mc:stage-two-retry',repeat);
    return ()=>window.removeEventListener('mc:stage-two-retry',repeat);
  },[enabled,scope]);
  const [data,setData]=useState<{key:string;sets:Batch[];failed:string[]}>();
  const key=JSON.stringify([m,scope,attempt]);
  useEffect(()=>{
    if(!enabled){setData(undefined);return;}
    const markets:Market[]=m==='ALL'?['IN','US']:[m];
    let running=false,dead=false,force=attempt>0,timer:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      if(dead||running||document.visibilityState==='hidden')return;
      clearTimeout(timer);
      running=true;
      const now=Date.now();
      const weeks=markets.map(x=>stageWeek(x,now));
      setData(prev=>prev?.sets.some(x=>x.week!==weeks[markets.indexOf(x.market)]?.week)?undefined:prev);
      const results=await Promise.allSettled(markets.map(x=>load(x,force)));
      running=false;force=false;
      if(dead)return;
      const sets:Batch[]=[],failed:string[]=[];
      results.forEach((v,i)=>{if(v.status==='fulfilled')sets.push(v.value);else failed.push(markets[i]);});
      setData({key,sets,failed});
      timer=setTimeout(refresh,Math.max(100,Math.min(failed.length?60_000:TTL,...weeks.map(x=>x.next-Date.now()+20))));
    };
    void refresh();
    document.addEventListener('visibilitychange',refresh);
    return ()=>{dead=true;clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);};
  },[enabled,m,key,attempt]);
  return useMemo(()=>{
    const current=enabled&&data?.key===key?data:null;
    const sets=current?.sets??[];
    const state=(ticker:string,market?:Market,exchange?:string):StageState=>{
      const which=market??m;
      if(which==='ALL')return 'unknown';
      return sets.find(x=>x.market===which)?.map.get(stageSymbol(ticker,which,exchange))??'unknown';
    };
    return {enabled,toggle,loading:enabled&&!current,failed:!!current?.failed.length,retry,state,
      pass:(ticker:string,market?:Market,exchange?:string)=>!enabled||state(ticker,market,exchange)==='pass',
      unknown:sets.reduce((n,x)=>n+x.unknown,0),sessions:sets.map(x=>x.market+' '+x.week).join(' · '),
      unavailable:current?.failed.join(', ')??''};
  },[enabled,toggle,data,key,retry,m]);
}

export function StageTwoControl({gate}:{gate:StageGate}){
  return <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'4px 10px',fontSize:12,padding:'4px 0'}}>
    <label style={{cursor:'pointer',fontWeight:700}} title="Stage Analysis after the last completed trading week. Includes newly confirmed Stage 2. Excludes provisional 2A and unknown stages.">
      <input type="checkbox" checked={gate.enabled} onChange={gate.toggle}/> Stage 2 only
    </label>
    {gate.enabled&&<>
      <span role="status">{gate.loading?'Checking weekly stages…':gate.sessions&&'Week ending '+gate.sessions}
        {!gate.loading&&' · Missing stages excluded'}{gate.unknown>0&&' · '+gate.unknown+' unavailable in snapshot'}</span>
      {gate.failed&&<span role="alert">{gate.unavailable} weekly stage unavailable. Matches excluded. <button type="button" onClick={gate.retry}>Retry</button></span>}
    </>}
  </div>;
}

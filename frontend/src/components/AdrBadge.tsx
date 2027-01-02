'use client';
import {useSyncExternalStore} from 'react';
import {adrBand,adrTitle,validAdr,type AdrStatus} from '../lib/adr';
import {adrSession,readAdrBatch} from '../lib/screener/adr-snapshot';
import {stageSymbol} from '../lib/screener/stage-two';
import type {ScreenMarket} from '../lib/screener/types';
export {adrTitle};
export {adrReading} from '../lib/screener/adr-snapshot';

type AdrProps={value:number|null|undefined;date?:string|null;status?:AdrStatus;label?:boolean};
export function AdrValue({value,date,status,label}:AdrProps){
  const known=status!=='stale'&&status!=='unknown'&&validAdr(value);
  const band=known?adrBand(value):'';
  return <span title={adrTitle(value,date,status)} style={{display:"inline",whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums',
    color:band==='Elevated'?'var(--red,#c2463b)':band?'var(--green,#138261)':undefined,fontWeight:band?650:undefined}}>
    {label?'ADR ':''}{known?value.toFixed(2)+'%':'—'}
  </span>;
}

// One subscription source per market, independent of symbol count. It sleeps
// while hidden or unmounted. A remount reuses the last five minutes of data.
type Batch=NonNullable<ReturnType<typeof readAdrBatch>>;
function store(m:ScreenMarket){
  const listeners=new Set<()=>void>();
  let snapshot:Batch|null|undefined,running=false,until=0,timer:ReturnType<typeof setInterval>;
  const publish=(batch:Batch|null|undefined)=>{
    if(batch===snapshot)return;
    snapshot=batch;
    listeners.forEach(fn=>fn());
  };
  async function check(){
    if(running||!listeners.size||document.visibilityState==='hidden')return;
    const session=adrSession(m);
    if(snapshot&&snapshot.session!==session){until=0;publish(undefined);}
    if(Date.now()<until)return;
    running=true;
    try{
      const opt=snapshot?'&since='+encodeURIComponent(snapshot.at)+'&session='+session:'';
      const response=await fetch('/api/v1/results-trend?market='+m+'&adr=1'+opt,
        {cache:'no-store',signal:AbortSignal.timeout(20000)});
      const next=response.status===204?snapshot:response.ok?readAdrBatch(await response.json(),m,session):null;
      if(!next||next.session!==adrSession(m)||snapshot&&Date.parse(next.at)<Date.parse(snapshot.at))throw Error('Missing range');
      until=Date.now()+300000;
      publish(next);
    }catch{until=Date.now()+60000;publish(null);}
    finally{running=false;}
  }
  return {get:()=>snapshot,subscribe(fn:()=>void){
    listeners.add(fn);
    if(listeners.size===1){
      document.addEventListener('visibilitychange',check);
      timer=setInterval(check,60000);
      void check();
    }
    return ()=>{
      listeners.delete(fn);
      if(!listeners.size){clearInterval(timer);document.removeEventListener('visibilitychange',check);}
    };
  }};
}
const stores={IN:store('IN'),US:store('US')};
const initial=()=>undefined;
const inactive={subscribe:()=>()=>{},get:initial};
export function AdrBadge({ticker,market,exchange,label=true}:{ticker:string;market:ScreenMarket;exchange?:string|null;label?:boolean}){
  const t=stageSymbol(ticker,market,exchange??undefined);
  const source=t?stores[market]:inactive;
  const batch=useSyncExternalStore(source.subscribe,source.get,initial);
  const reading=batch?.values.get(t);
  return <AdrValue value={reading?.value} date={reading?.date??batch?.session} status={reading?.status??'unknown'} label={label}/>;
}

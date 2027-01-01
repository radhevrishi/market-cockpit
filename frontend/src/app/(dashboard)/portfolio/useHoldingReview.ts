'use client';
import {pollWhenVisible} from '@/lib/client-fetch';
import {useEffect,useMemo,useRef,useState} from 'react';
import {BOOK_HANDOFF,BOOK_PREFIX,bookDay,holdingQueue,libraryPath,passHolding,readHoldingReview,resolvePassage,reviewState,saveHoldingReview,type HoldingIssue} from '@/lib/holding-review';
import type {DriverRow,HoldingRead} from '@/lib/portfolio-health';
import type {LibEntry,LibMarket} from '@/lib/company-library';

interface Snapshot {market:LibMarket; entries:Map<string,LibEntry>; at:string; partial:boolean}
function read(key:string){try{return readHoldingReview(localStorage,key)}catch{return null}}

export function useHoldingReview(market:LibMarket,rows:readonly DriverRow[],reads:ReadonlyMap<string,HoldingRead>,healthReady:boolean) {
 const [data,setData]=useState<Snapshot>();
 const [attempt,retry]=useState(0);
 const [revision,refresh]=useState(0);
 const [message,setMessage]=useState('');
 const [opening,setOpening]=useState('');
 const request=useRef(0);
 const enabled=rows.length>0;
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  const update=()=>refresh(n=>n+1);
  const onStorage=(e:StorageEvent)=>{if(!e.key||e.key.startsWith(BOOK_PREFIX))update()};
  const onBack=(event:PageTransitionEvent)=>{update();if(event.persisted)retry(n=>n+1)};
  const onLeave=()=>{request.current++};
  window.addEventListener('storage',onStorage);
  window.addEventListener('pageshow',onBack);
  window.addEventListener('pagehide',onLeave);
  const timer=setInterval(update,60000);
  setOpening('');setMessage('');
  const readEvidence=async()=>{
   try{
    const response=await fetch('/api/v1/company-library?market='+market,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});
    if(!response.ok)throw Error();
    const d=await response.json();
    if(!d?.ok||d.market!==market||!Array.isArray(d.rows)||!Array.isArray(d.missing)||!Number.isFinite(Date.parse(d.builtAt)))throw Error();
    const entries=new Map<string,LibEntry>();
    for(const entry of d.rows) if(typeof entry?.t==='string')entries.set(entry.t,entry);
    if(!controller.signal.aborted)setData({market,entries,at:d.builtAt,partial:d.missing.length>0});
   }catch{if(!controller.signal.aborted)setData({market,entries:new Map(),at:'',partial:true})}
  };
  void readEvidence();
  const stop=pollWhenVisible(()=>void readEvidence(),15*60_000);
  return ()=>{
   stop(); controller.abort();onLeave();clearInterval(timer);
   window.removeEventListener('storage',onStorage);
   window.removeEventListener('pageshow',onBack);
   window.removeEventListener('pagehide',onLeave);
  };
 },[market,enabled,attempt]);

 const snapshot=data?.market===market?data:undefined;
 const today=bookDay(market);
 const items=useMemo(()=>holdingQueue(market,rows,reads,snapshot?.entries??new Map(),today).map(issue=>{
  const prior=read(issue.key);
  return {...issue,prior,state:reviewState(issue,prior,today)};
 }),[market,rows,reads,snapshot,today,revision]);
 const ready=!!snapshot&&!snapshot.partial&&healthReady;
 function save(x:typeof items[number],next:string|null) {
  try{
   if(saveHoldingReview(localStorage,x,x.prior,next)){
    setMessage(next?x.symbol+' reviewed in this browser · next check '+next:x.symbol+' reopened');
    refresh(n=>n+1);return;
   }
  }catch{/* Blocked storage must never suppress an item. */}
  setMessage('Review was not saved. Reload to check for another edit or blocked browser storage.');
 }
 function remember(x:HoldingIssue,from:string) {
  request.current++;setOpening('');
  try{
   const item=items.find(v=>v.key===x.key);
   if(item&&ready)passHolding(sessionStorage,x,item.prior,from);
   else sessionStorage.removeItem(BOOK_HANDOFF);
  }catch{/* Ordinary chart and Library links still work. */}
 }
 async function library(x:HoldingIssue){
  const token=++request.current;
  let path=libraryPath(market,x.ticker);
  const line=x.signals[0]?.line;
  if(line){
   setOpening(x.key);
   try{
    const r=await fetch('/api/v1/company-library?'+new URLSearchParams({market,ticker:x.ticker}),{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(r.ok)path=resolvePassage(path,line,await r.json());
   }catch{/* Show the issuer instead of guessing at a passage. */}
  }
  if(request.current!==token)return;
  remember(x,path);
  location.assign(path);
 }
 return {items,ready,snapshot,repeat:()=>retry(n=>n+1),message,opening,library,remember,save,today};
}

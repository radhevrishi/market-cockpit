'use client';
import {useEffect,useState} from 'react';
import {CC_REVIEW_KEY,cleanReviews,patchReview,reviewId,type Review,type ReviewMap} from '@/lib/command-center/review';
import {readDecisions,subscribeDecisions,setDecision,decisionLookup,type DecisionStatus} from '@/lib/decisions';
import {chartRecord,chartDecisionInput} from '@/lib/command-center/decision-record';
import {readBook} from '@/components/charts/useBookWatchlistSync';
import {readConvictionBeats} from '@/lib/conviction-beats';
import {readUsConviction} from '@/lib/conviction-beats-us';
function readReviews():ReviewMap {
 try{return cleanReviews(JSON.parse(localStorage.getItem(CC_REVIEW_KEY)||'{}'));}catch{return {};}
}
const REFRESH_KEYS=new Set(['mc_portfolio_holdings','mc:conviction-beats:v1','mc:conviction-beats-us:v1']);
const norm=(m:'IN'|'US',t:string)=>reviewId(m,m==='US'?t.replace(/-/g,'.'):t);
function benchKeys(m:'IN'|'US'):Set<string>{
 const data=m==='IN'?readConvictionBeats():readUsConviction();
 return new Set(Object.values(data).map(e=>norm(m,e.ticker)));
}
export function useReview(m:'IN'|'US'){
 const [reviews,setReviews]=useState(readReviews);
 const [decisions,setDecisions]=useState(readDecisions);
 useEffect(()=>{const refresh=()=>setDecisions(readDecisions());refresh();const off=subscribeDecisions(refresh);window.addEventListener('mc:vault:restored',refresh);return()=>{off();window.removeEventListener('mc:vault:restored',refresh)}},[]);
 const [error,setError]=useState<string|null>(null);
 const [held,setHeld]=useState<{at:string;error?:string;market:'IN'|'US';keys:Set<string>}|null>(null);
 const [bench,setBench]=useState(()=>({market:m,keys:benchKeys(m)}));
 useEffect(()=>{
  let stopped=false,revision=0;
  const refresh=()=>{
   const request=++revision;
   const accept=(keys:string[],error?:string)=>{
    if(!stopped && request===revision)setHeld({market:m,keys:new Set(keys),error,at:new Date().toISOString()});
   };
   void readBook(m).then(r=>r.ok?accept(r.items.map(x=>norm(m,x.t))):accept([],r.reason||'Book unavailable'))
    .catch(()=>accept([],'Book unavailable'));
   setBench({market:m,keys:benchKeys(m)});
  };
  // zzz1399 — only keys this hook reads. It used to re-read the book from the server on EVERY storage event (another tab's
  // look-up cache wrote ~22×/s → ~2,000 US-book calls a minute → the site's request limit refused other pages).
  const onStorage=(e:StorageEvent)=>{
   if(e.key===CC_REVIEW_KEY||e.key===null)setReviews(readReviews());
   if(e.key===null||REFRESH_KEYS.has(e.key))refresh();
  };
  const timer=setTimeout(refresh,0);
  window.addEventListener('storage',onStorage);
  window.addEventListener('mc:vault:restored',refresh);
  window.addEventListener('mc:portfolio:updated',refresh);
  window.addEventListener('conviction-beats:updated',refresh);
  window.addEventListener('conviction-beats-us:updated',refresh);
  return ()=>{stopped=true;clearTimeout(timer);window.removeEventListener('storage',onStorage);window.removeEventListener('mc:vault:restored',refresh);window.removeEventListener('mc:portfolio:updated',refresh);window.removeEventListener('conviction-beats:updated',refresh);window.removeEventListener('conviction-beats-us:updated',refresh);};
 },[m]);
 const save=(key:string,patch:Partial<Review>)=>{
  try{
   const next=patchReview(cleanReviews(JSON.parse(localStorage.getItem(CC_REVIEW_KEY)||'{}')),key,patch);
   localStorage.setItem(CC_REVIEW_KEY,JSON.stringify(next));setReviews(next);setError(null);
  }catch{
   setReviews(old=>patchReview(old,key,patch));setError('Review changes could not be saved to this browser.');
  }
 };
 const record=(t:string,x?:string)=>chartRecord(decisions,m,t,reviews[reviewId(m,t,x)]);
 const saveRecord=(t:string,x:string|undefined,patch:{status?:DecisionStatus;note?:string})=>{
  const input=chartDecisionInput(readDecisions(),m,t,patch,readReviews()[reviewId(m,t,x)]);
  const written=setDecision(input),current=decisionLookup(readDecisions(),t,m);
  if(!current||current.status!==written.status||current.chartNote!==written.chartNote||current.date!==written.date){setError('Journal change could not be saved. Existing local note has been preserved.');return false;}
  setDecisions(readDecisions());setError(null);return true;
 };
 const heldSymbols = held?.market === m ? [...held.keys].map(t=>t.slice(m.length+1)).sort().join(',') : '';
 return {reviews,decisions,record,saveRecord,save,error,heldSymbols,bookError:held?.market===m?held.error:undefined,bookAt:held?.market===m?held.at:undefined,isHeld:(t:string)=>held?.market===m&&held.keys.has(norm(m,t)),isBench:(t:string)=>bench.market===m&&bench.keys.has(norm(m,t))};
}

'use client';
import {useEffect,useState} from 'react';
import {CC_REVIEW_KEY,cleanReviews,patchReview,reviewId,type Review,type ReviewMap} from '@/lib/command-center/review';
import {readBook} from '@/components/charts/useBookWatchlistSync';
import {readConvictionBeats} from '@/lib/conviction-beats';
import {readUsConviction} from '@/lib/conviction-beats-us';
function readReviews():ReviewMap {
 try{return cleanReviews(JSON.parse(localStorage.getItem(CC_REVIEW_KEY)||'{}'));}catch{return {};}
}
const norm=(m:'IN'|'US',t:string)=>reviewId(m,m==='US'?t.replace(/-/g,'.'):t);
function benchKeys(m:'IN'|'US'):Set<string>{
 const data=m==='IN'?readConvictionBeats():readUsConviction();
 return new Set(Object.values(data).map(e=>norm(m,e.ticker)));
}
export function useReview(m:'IN'|'US'){
 const [reviews,setReviews]=useState(readReviews);
 const [error,setError]=useState<string|null>(null);
 const [held,setHeld]=useState<{market:'IN'|'US';keys:Set<string>}|null>(null);
 const [bench,setBench]=useState(()=>({market:m,keys:benchKeys(m)}));
 useEffect(()=>{
  let stopped=false;
  const refresh=()=>{
   void readBook(m).then(r=>{if(!stopped)setHeld({market:m,keys:new Set(r.ok?r.items.map(x=>norm(m,x.t)):[])});});
   setBench({market:m,keys:benchKeys(m)});
  };
  const onStorage=(e:StorageEvent)=>{if(e.key===CC_REVIEW_KEY||e.key===null)setReviews(readReviews());refresh();};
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
 return {reviews,save,error,isHeld:(t:string)=>held?.market===m&&held.keys.has(norm(m,t)),isBench:(t:string)=>bench.market===m&&bench.keys.has(norm(m,t))};
}

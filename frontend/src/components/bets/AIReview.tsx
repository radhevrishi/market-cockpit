'use client';
import {useRef,useState,useEffect} from 'react';
import type {verifyReview} from '@/lib/bet-review';
export default function AIReview({ticker,market,at}:{ticker:string;market:string;at:string}){
 const busy=useRef<AbortController|null>(null);
 const [msg,setMsg]=useState(''),[pending,setPending]=useState(false);
 const [rows,setRows]=useState<ReturnType<typeof verifyReview>>([]);
 useEffect(()=>()=>busy.current?.abort(),[]);
 async function review(){
   if(busy.current)return;
   const ctrl=new AbortController();busy.current=ctrl;setPending(true);setMsg('');
   try{
     const r=await fetch('/api/v1/bets/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticker,market,at,action:'review'}),signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(75000)])});
     const j=await r.json();
     if(!r.ok||!Array.isArray(j.rows))throw Error(j.error||'Review unavailable');
     if(!ctrl.signal.aborted){setRows(j.rows);setMsg((j.cached?'Cached':'Reviewed')+' · '+j.count+' excerpts · '+new Date(j.at).toLocaleString())}
   }catch(e){if(!ctrl.signal.aborted)setMsg(e instanceof Error?e.message:'Review interrupted')}
   finally{busy.current=null;if(!ctrl.signal.aborted)setPending(false)}
 }
 return <section style={{background:'#f1f6fc',borderRadius:10,padding:14,marginBlock:12,overflowWrap:'anywhere'}}>
   {!rows.length&&<button className="rb-b" disabled={pending} onClick={review}>{pending?'Checking excerpts…':msg?'Retry AI review':'AI review · '+ticker}</button>}
   <small> Uses your AI budget on click. Stored company excerpts only. Scores stay unchanged.</small>
   <div role="status">{msg}</div>
   {rows.map(x=><div key={x.topic} style={{paddingBlock:8,borderTop:'1px solid #d6e0ed'}}><b>{x.topic}</b><div>{x.analysis}</div>
   {x.citation&&<small>“{x.citation.quote}” · {x.citation.date||'Undated'} · {x.citation.url?<a href={x.citation.url} target="_blank" rel="noopener noreferrer">{x.citation.src} ↗</a>:x.citation.src}</small>}</div>)}
 </section>
}

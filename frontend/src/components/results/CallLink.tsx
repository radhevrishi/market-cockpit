'use client';
import {useEffect,useState} from 'react';
import {reviewGet} from '@/lib/review-fetch';
import type {CallRow} from '@/lib/call-review';
export default function CallLink({market,ticker}:{market:'IN'|'US';ticker:string}){
 const [active,toggle]=useState(false),[row,set]=useState<CallRow|null>(),[failed,fail]=useState(false),[attempt,retry]=useState(0);
 const query='market='+market+'&ticker='+encodeURIComponent(ticker);
 useEffect(()=>{
  if(!active)return;
  const ctrl=new AbortController();
  fail(false);set(undefined);
  void reviewGet('/api/v1/results-calls?'+query,ctrl.signal).then(async res=>{
   const x=await res.json();
   if(!res.ok||x.market!==market||!Array.isArray(x.rows))throw Error();
   if(!ctrl.signal.aborted)set(x.rows[0]??null);
  }).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
  return ()=>ctrl.abort();
 },[query,market,active,attempt]);
 return <div style={{fontSize:12,margin:'6px 0',display:'flex',flexWrap:'wrap',alignItems:'center',gap:8}}>
  <button type="button" className="mc-cc-btn" aria-expanded={active} onClick={()=>{set(undefined);fail(false);toggle(v=>!v)}}>{active?'Hide call review':'Call review'}</button>
   <a aria-label={ticker+' full call evidence'} style={{display:'inline-block',whiteSpace:'nowrap',textDecoration:'underline'}} href={(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=calls&ticker='+encodeURIComponent(ticker)}>Full evidence ↗</a>
  {active&&<>{failed?<button type="button" onClick={()=>retry(i=>i+1)}>Retry call data</button>:row===undefined?'Checking…':!row?'No matching result this season.':<span>{row.fd} · {row.coverage?row.earned+' / '+row.coverage+' available':'No scored inputs'} · {row.call?'Transcript '+row.call:'No matched transcript'} {row.risks.join(' · ')}</span>}
  </>}
 </div>
}

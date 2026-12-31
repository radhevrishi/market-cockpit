'use client';
import {useEffect,useState} from 'react';
import {reviewGet} from '@/lib/review-fetch';
import {evidenceLabel,type CallRow} from '@/lib/call-review';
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
 return <div style={{fontSize:12,margin:'4px 0'}}>
  <button type="button" className="mc-cc-btn" aria-expanded={active} onClick={()=>{set(undefined);fail(false);toggle(v=>!v)}}>{active?'▾ Hide call review':'▸ Call review'}</button>
  {active&&<div style={{padding:8,lineHeight:1.55}}>
   <a style={{textDecoration:'underline'}} href={(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=calls&ticker='+encodeURIComponent(ticker)}>Full evidence ↗</a>
   {failed?<button type="button" onClick={()=>retry(i=>i+1)}>Retry call data</button>:row===undefined?' Checking…':!row?' No matched result this season.':<>
    <div><b>{ticker} · {evidenceLabel(row)}</b> · filed {row.fd}</div>
    {row.parts.flatMap(p=>p.notes).slice(0,3).map((text,i)=><div key={i}>{text}</div>)}
    {row.call&&!row.hasVoice&&<div>Transcript filed {row.call}. No attributable speaker score.</div>}
    {row.excerpts.length>0&&<div>{row.excerpts[0]}</div>}
    {row.risks.length>0&&<b>{row.risks.join(' · ')}</b>}
   </>}
  </div>}
 </div>
}

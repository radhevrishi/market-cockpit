'use client';
import {useEffect,useState} from 'react';
import {readReceipt,receipt,receiptId,reviewChanges,type Receipt} from '@/lib/result-receipt';
import type {BookMarket,ListItem} from '@/lib/results-book';

export default function ResultCheckpoint({market,row,asOf,stale}:{market:BookMarket;row:ListItem;asOf:string;stale:boolean}){
  const key=receiptId(market,row.t);
  const [previous,set]=useState<Receipt>();
  const [error,warn]=useState(false);
  useEffect(()=>{
    function refresh(){
      try{set(readReceipt(localStorage.getItem(key)));warn(false)}catch{warn(true)}
    }
    refresh();
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[key]);
  const changes=previous?reviewChanges(previous,row):[];
  const older=stale||!Number.isFinite(Date.parse(asOf))||!!previous&&Date.parse(previous.asOf)>Date.parse(asOf);
  function acknowledge(){
    try{
      const latest=readReceipt(localStorage.getItem(key));
      if(latest?.at!==previous?.at){set(latest);return}
      const next=receipt(row,asOf,new Date().toISOString());
      localStorage.setItem(key,JSON.stringify(next));set(next);
      window.dispatchEvent(new Event('mc:result-reviewed'));
    }catch{warn(true)}
  }
  return <section style={{padding:10,background:'var(--mc-bg-1)'}}>
    <b>{row.t} · {previous?'Since review on '+new Date(previous.at).toLocaleDateString():'No result review on this device'}</b>
    {older?<p>Refresh the complete snapshot before reviewing.</p>:previous&&
      <p>{changes.join(' · ')||'No change to the reviewed result or setup.'}</p>}
    <div>{row.fin?'Lender · cash conversion not applicable':'Cash / profit '+(row.cash==null?'unavailable':row.cash+'×')} · Relative to index since reaction {previous?.relative!=null?previous.relative+'% → ':''}{row.sx==null?'unavailable':row.sx+'%'}</div>
    {row.gd==='lowered'&&<strong>Guidance cut · check the outlook before relying on this grade.</strong>}
    <div><button type="button" className="rb-b" disabled={older||error||!!previous&&!changes.length} onClick={acknowledge}>Mark result reviewed</button>
    {error&&<span role="alert"> Review storage unavailable. Existing records were left in place.</span>}</div>
  </section>;
}

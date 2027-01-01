'use client';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import ActionList, {type ActionListRead} from '@/components/action-list/ActionList';

type Props={
  scope:'IN'|'US'|'BOTH';
  read:ActionListRead;
  items:readonly {sym:string;kind:string}[];
  older:number;
  ready:boolean;
  incomplete:boolean;
  request:number;
  children?:ReactNode;
};

// One disclosure controls the actual rows, even for a list of five or fewer.
// Closing or changing scope clears local row filters. Decisions live upstream.
export default function TodayActions({scope, read, items, older, ready, incomplete, request, children}:Props){
  const [open,setOpen]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!request)return;
    setOpen(true);
    const frame=requestAnimationFrame(()=>{
      toggle.current?.focus({preventScroll:true});
      toggle.current?.scrollIntoView({block:'start'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[request]);
  const n=items.length;
  const title=!ready?'Checking today’s actions…':n?n+(n===1?' action today':' actions today'):
    incomplete?'Action check incomplete':'No new actions today';
  const warning=read.state==='failed'?(read.list?'Refresh failed · last list':'List unavailable'):
    read.list?.stale?'Updating · last list':incomplete?'Partial coverage':null;
  const counts=new Map<string,number>();
  for(const item of items)counts.set(item.kind,(counts.get(item.kind)??0)+1);
  const summary=ready&&n?[...counts].map(([label,count])=>label+' '+count).join(' · '):'';
  return (
    <div style={{minWidth:0}}>
      <button id="home-actions" type="button" ref={toggle} data-testid="home-actions-toggle"
        aria-expanded={open} aria-controls="home-actions-panel" onClick={()=>setOpen(v=>!v)}
        style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'4px 14px',textAlign:'left',width:'100%',
          boxSizing:'border-box',borderRadius:10,padding:'10px 12px',minHeight:46,scrollMarginTop:120,
          color:'var(--mc-text-1)',background:'var(--mc-bg-2)',border:'1px solid var(--mc-border-2)',cursor:'pointer',fontSize:14}}>
        <strong aria-live="polite" style={{fontSize:16}}>{title}</strong>
        {summary&&<span style={{color:'var(--mc-text-2)',fontWeight:650}}>{summary}</span>}
        {ready&&older>0&&<span style={{color:'var(--mc-text-3)'}}>{older} older sell {older===1?'signal':'signals'}</span>}
        {warning&&<span style={{color:'var(--mc-warn)'}}>{warning}</span>}
        <span style={{marginLeft:'auto',fontWeight:750,color:'var(--mc-cyan)'}}>
          {open?'Hide list':'Review list'} <span aria-hidden="true">{open?'▴':'▾'}</span>
        </span>
      </button>
      <div hidden={!open} id="home-actions-panel" aria-labelledby="home-actions" role="region" style={{marginTop:6,overflowWrap:'anywhere'}}>
        {open&&<ActionList key={scope+request} read={read} scope={scope} open />}
        {open&&children}
      </div>
    </div>
  );
}

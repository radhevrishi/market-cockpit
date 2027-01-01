'use client';
import React from 'react';
import {R} from './gu-tokens';
import type {ScoreBundle} from '@/lib/gu-score-bundle';
import type {FocusRow} from '@/lib/gu-focus';
import type {ForensicOf} from './GuForensic';
import {MIN_MUST_KNOWN} from '@/lib/gu-skygold-score';
import {MIN_COVERAGE} from '@/lib/gu-opportunity';

export function FocusCoverage({rows,bundles,forensic,inspect}:{
  rows:FocusRow[];bundles:Map<string,ScoreBundle|null>;forensic:ForensicOf;inspect:(ticker:string)=>void;
}){
  if(!rows.length)return null;
  let sky=0,opp=0,mb=0,fr=0,waiting=0;
  const gaps:React.ReactNode[]=[];
  for(const r of rows){
    const t=r.ticker||r.company, b=bundles.get(r.key), f=forensic(r.market,r.ticker);
    const notes:string[]=[];
    if(f?.score!=null)fr++;
    else if(f)notes.push('Forensic · '+f.why);
    if(!b)waiting++;
    else {
      if(b.sky.score!=null)sky++;
      else notes.push('Sky Gold · '+b.sky.mustKnown+' of '+MIN_MUST_KNOWN+' required checks available. Missing '+b.sky.checks.filter(c=>c.kind==='must'&&c.status==='unknown').slice(0,2).map(c=>c.label).join(', '));
      if(b.opp.score!=null)opp++;
      else notes.push('Opportunity · '+Math.floor(b.opp.coverage*100)+'% covered, '+MIN_COVERAGE*100+'% required. '+(b.opp.implied.reason||b.opp.parts.find(p=>p.status==='unknown')?.detail||''));
      if(b.mb.score!=null)mb++;
      else notes.push('Multibagger · '+Math.floor(100*b.mb.coverage)+'% covered, 50% required.');
      if(b.facts?.stalePeriod)notes.push('Newer results available. Older table excluded.');
    }
    if(notes.length)gaps.push(<div key={r.key} style={{paddingBlock:5,borderTop:'1px solid '+R.border}}>
      <button type="button" onClick={()=>inspect(t)} style={{color:R.cyan,cursor:'pointer',fontWeight:700}}>{r.market} · {t}</button>
      {notes.map(n=><div key={n}>{n}</div>)}
    </div>);
  }
  return <details data-focus-coverage data-waiting={waiting} style={{fontSize:12.5,color:R.dim,overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer',color:R.text}}>Score coverage · {rows.length} {rows.length===1?'company':'companies'} · Opportunity {opp} · Sky Gold {sky} · Multibagger {mb} · Forensic {fr}{waiting?' · Reading '+waiting:''}</summary>
    <p>All matching rows count, including additional pages. Each score uses different evidence. A missing score never counts as zero. Select a symbol to inspect it.</p>
    {gaps}
  </details>;
}

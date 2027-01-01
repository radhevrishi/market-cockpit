import React from 'react';
import { R } from './gu-tokens';
import type { GbRow } from '@/lib/guidance-board/types';
import { sourceLink } from '@/lib/guidance-board/view';

const money=(n:number)=>'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2})+' Cr';
const signed=(n:number,u='%')=>(n>0?'+':'')+Number(n.toFixed(2))+u;
const fine={fontSize:12,color:R.dim};
const link={color:R.cyan,textDecoration:'underline'};
function Result({r}:{r:GbRow}){
  const q=r.reportedResult;
  if(!q)return null;
  const figures=[
    {label:q.financial?'Income':'Sales',v:q.salesCr==null?null:money(q.salesCr),change:q.sales},
    {label:'PAT',v:q.patCr==null?null:money(q.patCr)+(q.priorPatCr!=null&&q.priorPatCr<0&&q.patCr>0?' vs '+money(q.priorPatCr)+' last year':''),change:q.pat},
    {label:'Basic EPS',v:q.epsRs==null?null:'₹'+q.epsRs.toFixed(2),change:q.eps},
    {label:'Operating margin',v:q.margin==null?null:q.margin+'%',change:q.marginPp,unit:' pp'},
  ].filter(x=>x.v!=null||x.change!=null);
  return <section aria-label="Reported operating results">
    <strong style={{fontSize:15}}>{q.period} results · {q.basis}</strong>
    <div style={fine}>Filed {q.filed} · <a style={link} href={q.source} target="_blank" rel="noreferrer">{q.sourceKind} ↗</a>{q.marginSource&&<> · <a style={link} href={q.marginSource} target="_blank" rel="noreferrer">Operating margin ↗</a></>}</div>
    {!!figures.length&&<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(126px,100%),1fr))',gap:8,marginTop:8}}>
      {figures.map(x=><div key={x.label} style={{padding:'5px 0',borderTop:'1px solid '+R.border}}>
        <div style={fine}>{x.label}</div>
        {x.v&&<b style={{display:'block',fontVariantNumeric:'tabular-nums'}}>{x.v}</b>}
        {x.change!=null&&<span>{signed(x.change,x.unit)} YoY</span>}
      </div>)}
    </div>}
    {q.note&&<div style={{...fine,marginTop:4}}>{q.note}</div>}
    {q.previousSalesYoy!=null&&q.sales!=null&&<div style={fine}>Previous quarter · {q.financial?'income':'sales'} {signed(q.previousSalesYoy)} YoY{q.previousSource&&<> · <a style={link} href={q.previousSource} target="_blank" rel="noreferrer">Source ↗</a></>}</div>}
  </section>;
}
export function GbOperatingContext({r}:{r:GbRow}){
  const href=sourceLink(r),notes=href?r.context:undefined;
  if(!notes?.length&&!r.reportedResult)return null;
  return <div style={{display:'grid',gap:14}}>
    <Result r={r}/>
    {notes&&!!notes.length&&href&&<section aria-label="Company commentary">
      <strong style={{fontSize:15}}>What management said</strong>
      {notes.map((n,i)=><div key={i} style={{marginTop:8,paddingLeft:11,borderLeft:'2px solid '+R.border}}>
        <b>{n.kind}</b>{n.speaker&&<span style={fine}> · {n.speaker}</span>} · “{n.body.split(/((?:₹|INR|\$)?\s*\d[\d,.]*(?:[-–]\d+(?:\.\d+)?)?%?)/g).map((w,j)=>j%2?<strong key={j}>{w}</strong>:w)}”{' '}
        <a style={{...link,whiteSpace:'nowrap'}} href={href.split('#')[0]+'#page='+n.page} target="_blank" rel="noreferrer">p. {n.page} ↗</a>
      </div>)}
    </section>}
  </div>;
}

'use client';

import React from 'react';
import { R, tint } from './gu-tokens';
import type { DeliveryLine, GbDelivery, GrowthHurdle, RevenueScenario } from '@/lib/guidance-board/delivery';

const num=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:4});
function display(v:number,unit:string){
  return unit==='₹ Cr'?'₹'+num(v)+' Cr':unit==='$M'?'$'+num(v)+'M':unit==='$/share'?'$'+num(v)+'/share':num(v)+(unit==='%'?'':' ')+unit;
}
const range=(low:number,high:number,unit:string)=>display(low,unit)+(high!==low?' – '+display(high,unit):'');
const tone=(x:DeliveryLine)=>x.verdict==='Missed'?R.red:x.verdict==='Beat'?R.green:R.cyan;
const signed=(n:number,unit:string)=>(n>0?'+':'')+n.toLocaleString('en-IN',{maximumFractionDigits:2})+unit;
function delta(x:DeliveryLine){
  const mid=(x.low+x.high)/2;
  if(x.unit==='milestone'||(!mid&&x.unit!=='%'))return null;
  if(x.unit==='%')return {v:x.actual-mid,u:' pp'};
  return mid>0?{v:100*(x.actual/mid-1),u:'%'}:null;
}
function MetricRate({label,rows}:{label:string;rows:DeliveryLine[]}){
  if(!rows.length)return <span style={{color:R.dim}}>{label} · No matched outcome</span>;
  const n=rows.length,met=rows.filter(x=>x.verdict!=='Missed').length;
  return <span>{label} · <strong>{Math.round(met*100/n)}%</strong> met or beat ({met}/{n})</span>;
}
function ratio(x:DeliveryLine){
  if(x.unit==='milestone'||x.low<=0||x.actual<0)return null;
  const r=x.actual/((x.low+x.high)/2);
  return Number.isFinite(r)?r:null;
}
function Evidence({x,scale}:{x:DeliveryLine;scale:number}){
  const progress=ratio(x);
  const diff=delta(x),color=tone(x);
  const target=x.goal||range(x.low,x.high,x.unit),reported=x.reported||display(x.actual,x.unit);
  const linkStyle={color:R.cyan,textDecoration:'underline'};
  const mid=(x.high+x.low)/2;
  return <details style={{borderTop:'1px solid '+R.border,padding:'7px 0'}}>
    <summary style={{cursor:'pointer',lineHeight:1.75}}>
      <b>{x.period}</b> · {x.operational&&'Operational · '}{x.metric} <span style={{background:tint(color),color,borderRadius:4,padding:'2px 6px',fontWeight:650}}>{x.verdict}</span>
      <span style={{display:'block',marginLeft:16,color:R.dim}}>{target} → <b style={{color:R.text}}>{reported}</b>{diff&&' · '+signed(diff.v,diff.u)+' vs '+(x.low===x.high?'target':'midpoint')}</span>
      {progress != null&&<span aria-hidden="true" style={{display:'block',position:'relative',width:'min(85%,340px)',margin:'5px 16px',height:6,background:R.border,borderRadius:3}}>
        <span style={{display:'block',width:100*progress/scale+'%',height:'100%',background:color,borderRadius:3}}/>
        <span style={{position:'absolute',top:-3,height:12,left:100/scale+'%',borderLeft:'2px solid '+R.text}}/>
      </span>}
    </summary>
    <div style={{margin:'6px 0 4px 16px',overflowWrap:'anywhere',lineHeight:1.55}}>
      {x.original&&x.originalUrl&&<div><a style={linkStyle} href={x.originalUrl} target="_blank" rel="noopener noreferrer">First seen · {x.originalDay} ↗</a> · {range(...x.original,x.unit)} · {x.actual<x.original[0]?'Below':x.actual>x.original[1]?'Above':'In line with'} first target</div>}
      {x.revisions?.slice(1,-1).map(v=><div key={v.day}><a style={linkStyle} href={v.url} target="_blank" rel="noopener noreferrer">Revised · {v.day} ↗</a> · {range(v.low,v.high,x.unit)}</div>)}
      <div><a style={linkStyle} href={x.guideUrl} target="_blank" rel="noopener noreferrer">Guide · {x.day} ↗</a> · {target} · {x.basis}</div>
      {x.quote&&<div style={{color:R.dim}}>“{x.quote}”</div>}
      <div style={{marginTop:5}}>{x.resultUrl?<a style={linkStyle} href={x.resultUrl} target="_blank" rel="noopener noreferrer">{x.source} ↗</a>:x.source} · {x.dated==='filed'?'Filed':'Checked'} {x.resultDay} · <b>{reported}</b></div>
      {x.outcome&&<div style={{color:R.dim}}>“{x.outcome}”</div>}
      {x.low!==x.high&&<div style={{color:R.dim}}>Range midpoint {display(mid,x.unit)}</div>}
    </div>
  </details>;
}
function Hurdle({h}:{h:GrowthHurdle}){
  const money=(v:number)=>display(Number(v.toFixed(2)),h.unit);
  const left=4-h.quarters;
  const label=h.quarters===2?'H2':left===1?'Q4':'Q2–Q4';
  return <section style={{padding:'12px 0',borderTop:'1px solid '+R.border,fontSize:13,lineHeight:1.55}}>
    <strong style={{fontSize:15}}>{h.period} revenue hurdle · {h.rating??'Limited history'}</strong>
    <div>{h.scope} · {range(h.low,h.high,h.unit)} {h.low!==h.high&&'· midpoint '+money(h.target)}</div>
    <div>Through {h.through} · <b>{money(h.ytd)}</b> earned · {num(Math.round(10*h.achieved)/10)}% of target · {signed(h.currentGrowth,'%')} YoY</div>
    <div>{label} needs <b>{money(h.remaining)}</b> vs {money(h.previous)} last year · <b>{h.remaining>0?signed(h.requiredGrowth,'%')+' YoY':'Target already reached'}</b></div>
    <div>Required per quarter · {money(h.runRate)} · prior peak {money(h.peak)}</div>
    <div style={{color:R.dim}}>{h.historicalShare!=null?'Typical share earned by this point · '+h.historicalShare.toFixed(1)+'% across '+h.seasons+' prior years':'Rating needs two complete prior fiscal years.'}</div>
    <details style={{color:R.dim}}>
      <summary style={{cursor:'pointer',color:R.cyan}}>How demanding is this pace?</summary>
      <div>The remaining target uses the midpoint less reported revenue, floored at zero. Growth compares the same remaining quarters last year. The seasonal average uses complete prior years.</div>
      <p>Highly demanding means acceleration over 20 percentage points from the year-to-date pace or a run rate more than 25% above the historical peak. Demanding means acceleration over 5 points or a new peak. Comfortably achievable requires at least 10 points of headroom and delivery at or above the seasonal share. Other cases are achievable. This arithmetic cannot confirm order conversion or available capacity.</p>
      {h.url?<a href={h.url} target="_blank" rel="noopener noreferrer" style={{color:R.cyan}}>{h.source} ↗</a>:h.source} · Checked {h.asOf}
    </details>
  </section>;
}
function Scenario({s}:{s:RevenueScenario}){
  const money=(n:number)=>display(Number(n.toFixed(2)),s.unit);
  const mid=s.remaining>0?signed(s.requiredGrowth,'%')+' YoY':'Midpoint reached';
  const label=s.quarters===2?'H2':s.quarters===3?'Q4':'Q2–Q4';
  const lo=Math.max(0,s.low-s.ytd),hi=Math.max(0,s.high-s.ytd);
  const rates=s.implied.map(x=>signed(x,'%'));
  return <section style={{padding:'12px 0',borderTop:'1px solid '+R.border,fontSize:13,lineHeight:1.55}}>
    <strong style={{fontSize:15}}>{s.period} revenue scenario · Unscored</strong>
    <div>{s.assumption}</div>
    <div style={{margin:'8px 0'}}><strong>{label} needs {money(s.remaining)} · {mid}</strong> to reach the midpoint, versus {money(s.previous)} in the same period last year.</div>
    <div>{s.priorYear} {s.scope} sales {money(s.priorSales)} → {s.period} scenario {money(s.low)}{s.high!==s.low&&' – '+money(s.high)}</div>
    <div>Implied full-year growth · {rates[0]}{rates[1]!==rates[0]&&' to '+rates[1]}</div>
    <div>Through {s.through} · {money(s.ytd)} reported · {signed(s.currentGrowth,'%')} YoY</div>
    <div>Remaining sales for the lower and upper targets · {money(lo)} – {money(hi)}</div>
    <div style={{color:R.dim,marginTop:5}}>
      {s.url?<a href={s.url} target="_blank" rel="noopener noreferrer" style={{color:R.cyan}}>{s.source} ↗</a>:s.source}
      {' · '}Checked {s.asOf}. The calculation does not establish delivery or affect rankings.
    </div>
  </section>;
}

export function GbDeliveryPanel({delivery:d,recordId,part}:{delivery?:GbDelivery;recordId?:string;part?:'execution'|'history'}){
  if(part==='history')return <Credibility delivery={d}/>;
  const hurdle=recordId&&d?.hurdles?.[recordId];
  const scenario=recordId&&d?.scenarios?.[recordId];
  const calls=recordId?d?.priorCalls?.[recordId]:undefined;
  return <>{hurdle?<Hurdle h={hurdle}/>:scenario?<Scenario s={scenario}/>:null}
    {!!calls?.length&&<section style={{padding:'12px 0',borderTop:'1px solid '+R.border,fontSize:13,lineHeight:1.55}}>
      <strong>Earlier commitments discussed in this call · Unscored</strong>
      {calls.map(x=><div key={x.prior+x.text} style={{paddingTop:7}}>
        <div><a href={x.prior} target="_blank" rel="noopener noreferrer" style={{color:R.cyan}}>Original · {x.day} ↗</a> {x.text}</div>
        <div><a href={x.update} target="_blank" rel="noopener noreferrer" style={{color:R.cyan}}>Update · {x.filed} ↗</a> {x.progress}</div>
      </div>)}
      <small style={{color:R.dim}}>Check the full {calls[0].period} disclosures before judging delivery.</small>
    </section>}
    {part!=='execution'&&<Credibility delivery={d}/>}</>;
}
function Credibility({delivery:d}:{delivery?:GbDelivery}){
  if(!d?.timeline.length)return <div style={{color:R.dim,lineHeight:1.5}}><strong>Management credibility · Unscored</strong><br/>No verified target and result for the same period and measure. A guidance revision alone earns no delivery credit.</div>;
  const rows=d.timeline,op=d.operational;
  const financial=rows.filter(x=>!x.operational);
  const ratios=rows.map(ratio).filter((x):x is number=>x!=null);
  const scale=Math.max(1.15,...ratios);
  const changes=financial.flatMap(x=>(x.revisions??[]).slice(1).map((v,i)=>{
    const prior=x.revisions![i];
    return v.low+v.high-prior.low-prior.high;
  }));
  const metAfterCut=financial.filter(x=>x.original&&x.actual<x.original[0]&&x.verdict!=='Missed');
  const errors=new Map<string,number[]>();
  const averages=new Map<string,number[]>();
  for(const x of financial){
    const diff=delta(x);
    if(!diff)continue;
    const series=errors.get(diff.u)??[];
    series.push(Math.abs(diff.v));
    errors.set(diff.u,series);
    if(x.verdict==='Met')continue;
    const k=x.verdict+' · '+diff.u;
    const values=averages.get(k)??[];
    values.push(diff.v);
    averages.set(k,values);
  }
  return <section aria-label="Management credibility" style={{fontSize:13,lineHeight:1.5,color:R.text,fontVariantNumeric:'tabular-nums'}}>
    <div style={{fontSize:15}}><strong>Financial credibility · {d.n?d.score+' points':'Unscored'}</strong>{d.n>0&&' · '+d.confidence+' confidence'}</div>
    {d.n>0&&<div>{d.beat} beat · {d.met-d.beat} met · {d.miss} missed · {d.n} checks across {d.periods} {d.periods===1?'period':'periods'}</div>}
    {op&&op.n>0&&<div style={{marginTop:4}}>Operational delivery · <b>{op.score} points</b> · {op.met}/{op.n} met or beat · {op.confidence} confidence. Excluded from financial credibility.</div>}
    <div style={{display:'flex',flexWrap:'wrap',gap:'2px 20px',margin:'6px 0'}}>
      <MetricRate label="Revenue" rows={financial.filter(x=>/\brevenue\b/i.test(x.metric))}/>
      <MetricRate label="Margins" rows={financial.filter(x=>/\bmargin\b/i.test(x.metric))}/>
    </div>
    {changes.length>0&&<div>Settled financial targets · {changes.filter(x=>x>0).length} increases · {changes.filter(x=>x<0).length} cuts · {changes.filter(x=>x===0).length} unchanged midpoints</div>}
    {metAfterCut.length>0&&<div style={{color:R.amber}}>Reached a revised target but fell short of the first observed target · {metAfterCut.map(x=>x.period+' '+x.metric).join(', ')}</div>}
    {[...averages].map(([key,values])=>{
      const [v,u]=key.split(' · ');
      return <div key={key} style={{color:R.dim}}>Average {v==='Beat'?'beat':'miss'} vs target or midpoint · {signed(values.reduce((a,b)=>a+b,0)/values.length,u)} ({values.length} {u==='%'?'amount':'rate'} {values.length===1?'check':'checks'})</div>;
    })}
    <details style={{color:R.dim,margin:'4px 0 12px'}}>
      <summary style={{color:R.cyan,cursor:'pointer'}}>How the score works</summary>
      {[...errors].map(([u,values])=><div key={u}>Mean absolute financial error vs target or midpoint · {(values.reduce((a,b)=>a+b,0)/values.length).toFixed(2)}{u} · n={values.length}</div>)}
      <div>One check per period, metric and basis, using the last comparable guide before results. Each group is scored separately when evidence exists. Multiply (met or beat + 1) by 100 and divide by (checks + 2), then round. This pulls small samples toward 50. Confidence is low below four periods, moderate from four and high from eight. US point targets allow 0.5% for rounding. Missing evidence is excluded.</div>
      <div>Differences use percentage points for rates and relative change for positive amount targets. Beat and miss averages exclude operational and in-range results. Absolute errors include in-range results. Checked dates indicate when data was observed.</div>
    </details>
    <b>What management said vs what it delivered</b>
    <div style={{color:R.dim,marginBottom:6}}>Up to 12 quarters and yearly checks from the last three years. Expand a row for sources.</div>
    {ratios.length>0&&<div style={{color:R.dim,marginBottom:6}}>Bars show actuals relative to target. The vertical mark is the target or range midpoint.</div>}
    {rows.map(x=><Evidence scale={scale} key={[x.period,x.metric,x.basis,x.unit].join('|')} x={x}/>)}
  </section>;
}

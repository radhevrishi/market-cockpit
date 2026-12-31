import type {ListItem,BookMarket} from '@/lib/results-book';
import type {CallRow} from '@/lib/call-review';

const link=(src:string,page:number,title:string)=><a href={src+'#page='+page} target="_blank" rel="noopener noreferrer">{title} p. {page} ↗</a>;
const cr=(lakhs:number)=>'₹'+(lakhs/100).toFixed(2)+' Cr';

export function FilingContext({r}:{r:ListItem}){
 const e=r.salesEvidence;
 if(!e)return null;
 const {annual,cash,margin,previous,guidance:g}=e;
 return <section className="cr-context" aria-label="Filing and cash conversion">
  <strong>Profit is growing. How much turned into cash?</strong>
  <div>H1 FY27 operating cash flow was <b>{cr(cash.ocf)}</b> on <b>{cr(cash.pat)}</b> profit, a ratio of <b>{(cash.ocf/cash.pat).toFixed(2)}×</b>. {link(e.source,cash.page,'Cash flow')}</div>
  {r.cash!=null&&<div>FY26 cash flow was <b>{cr(annual.ocf)}</b> on {cr(annual.pat)} profit. The grade uses this annual ratio of <b>{r.cash}×</b>. {link(annual.source,annual.page,'Annual report')}</div>}
  <details><summary>Reconcile Q1, Q2 and the grade</summary>
   <p>Q1 revenue grew from {cr(previous.sales.prior)} to {cr(previous.sales.current)} ({previous.sales.yoy}% YoY). {link(previous.source,previous.page,'Q1')}</p>
   <p>Q2 revenue grew from {cr(e.sales.prior)} to {cr(e.sales.current)} ({e.sales.yoy}% YoY). Profit rose from {cr(e.pat.prior)} to {cr(e.pat.current)} ({e.pat.yoy}% YoY). {link(e.source,e.page,'Q2')}</p>
   <p>The grade feed used {e.graded.sg}% sales growth and {e.graded.pg}% profit growth. Call Review calculates growth from the filing in lakhs before rounding.</p>
   <p>EBITDA margin rose only {margin.change} percentage points. The result feed rounds operating margins to whole percentages. {link(margin.source,margin.page,'Presentation')}</p>
  </details>
  <div style={{marginTop:6}}><b>Check the forecast</b> · {g.text.replace(/^Guidance conflicting · /,'')} {link(margin.source,g.deckPage,'Presentation')} · {link(g.source,g.page,'Call')} · {link(g.source,g.secondPage,'Q&A')}</div>
 </section>;
}

export default function CallScoreBasis({a,r,market}:{a:CallRow;r:ListItem;market:BookMarket}){
 const m=r.opmChange??(r.om!=null&&r.omp!=null?r.om-r.omp:null);
 const mixed=market==='IN'&&r.tier==='MIXED'&&r.fc!=null&&r.fc<68;
 const components=['Acceleration','Beat & guide','Analysts','Management','Delivery'];
 return <section aria-label="Score breakdown" style={{marginBlock:10}}>
  <div className="cv-evidence">
   <section><small>{r.q?.startsWith('H')?'Half-year fundamentals':'Quarterly fundamentals'}</small><strong>{r.tier}{r.fc!=null?' · '+r.fc+'/100':''}</strong>
    {mixed&&<div>The standard STRONG threshold is 68 with other checks.{!r.fin&&m!=null&&m<.5&&r.fc!=null&&r.fc>=60?' The alternative growth test needs at least 0.5 pp of margin expansion.':''}</div>}
    {r.why&&<div>{r.why}</div>}
    {!!r.tags?.length&&<small>Grade flags · {r.tags.map(t=>t==='ocf divergence'?'cash flow trails profit':t.replace(/_/g,' ')).join(' · ')}</small>}
   </section>
   <section><small>Conviction</small><strong>{r.pts} / 100</strong>
    <div>Result 25% · follow-through 35% · trend 20% · safety 20%</div>
   </section>
   <section><small>Call evidence</small><strong>{a.coverage?a.earned+' / '+a.coverage+' assessed':'Unscored'}</strong>
    <div>{a.coverage-a.earned} points missed · {100-a.coverage} unassessed</div>
   </section>
  </div>
  <div className="cv-line">{a.parts.map((p,i)=><span key={i} style={{padding:'2px 6px',borderLeft:'2px solid var(--mc-border-2)'}}>{components[i]} <b>{p.available?p.points+'/'+p.available:'—'}</b></span>)}</div>
  {a.delta!=null&&<div><b>Sales growth {a.delta===0?'was unchanged':(a.delta>0?'accelerated':'slowed')+' by '+Math.abs(a.delta)+' pp'}.</b> Acceleration starts at 10 of 20 and moves one point per percentage point of change, capped at 0 and 20. {a.prevSalesSource&&<a href={a.prevSalesSource} target="_blank" rel="noopener noreferrer">Prior quarter ↗</a>}</div>}
  <FilingContext r={r}/>
 </section>;
}

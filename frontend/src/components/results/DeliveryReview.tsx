import type {Ledger,PendingTarget} from '@/lib/delivery-checks';
import {guidanceText} from '@/lib/promise-review';
import type {CallRow} from '@/lib/call-review';
import {highlight,pageUrl} from './CallHighlights';

function source(doc:Pick<PendingTarget,'day'|'url'|'page'>,label:string,metric:string){
 if(!doc.page)return <a href={doc.url} target="_blank" rel="noopener noreferrer">{label} · {doc.day} ↗</a>;
 return <a style={{display:'inline-block',paddingBlock:4}} aria-label={label+' for '+metric+' · '+doc.day+' · page '+doc.page} href={pageUrl(doc.url,doc.page)} target="_blank" rel="noopener noreferrer">{label} · {doc.day} · p. {doc.page} ↗</a>;
}

export function deliveryContext(a:CallRow){
 const compared=(a.checks?.length??0)+(a.comparisons?.length??0);
 const waiting=a.pending?.length??0;
 const guidance=guidanceText(a);
 const prior=a.targetsOnFile.filter(x=>x.day<a.fd).length;
 const current=a.targetsOnFile.length-prior;
 const annual=a.comparisons?.some(t=>!/^Q/.test(t.period));
 const summary=[
  compared?compared+(annual?' matched comparison':' matched quarterly comparison')+(compared===1?'':'s'):a.parts[4].available?'Graded guidance comparison':'No matched quarterly comparison',
  waiting?waiting+' awaiting verification':'',
  prior?prior+' earlier statement'+(prior===1?'':'s'):'',
  current?current+' current statement'+(current===1?'':'s'):guidance?'Outlook on file':''
 ].filter(Boolean).join(' · ');
 return {compared,waiting,guidance,summary};
}

export function DeliveryReview({checks=[],pending=[],comparisons=[]}:Partial<Ledger>){
 const matched=[...checks,...comparisons];
 if(!matched.length&&!pending.length)return null;
 return <section aria-label="Commitments and outcomes" style={{marginBlock:12,overflowWrap:'anywhere'}}>
  <h3 style={{fontSize:16,marginBlock:4}}>What management promised</h3>
  {!!matched.length&&<div><b>Verified comparisons · {matched.filter(c=>c.met).length} of {matched.length} met</b></div>}
  {checks.map(c=><div key={c.metric+c.period+c.before.url} style={{padding:'9px 12px',marginBlock:8,borderLeft:'3px solid '+(c.met?'#23998a':'#d28a3a'),background:'var(--mc-bg-1)'}}>
   <div><strong>{c.metric}</strong> · {c.period}</div>
   <div style={{fontSize:16,marginBlock:4}}>Target <b>{c.goal}</b> → Reported <b>{c.reported}</b> · <strong>{c.verdict}</strong></div>
   <div>{highlight(c.note)}</div>
   <div style={{display:'flex',flexWrap:'wrap',gap:'3px 14px',fontSize:12}}>{source(c.before,'Earlier call',c.metric)}{source(c.after,'Outcome',c.metric)}</div>
   <details><summary style={{cursor:'pointer',paddingBlock:5}}>Check the wording · {c.metric}</summary><div><b>Target</b> · {highlight(c.before.anchor)}</div><div><b>Outcome</b> · {highlight(c.after.anchor)}</div></details>
  </div>)}
  {comparisons.map(c=><div key={c.metric+c.period} style={{padding:'9px 12px',marginBlock:8,borderLeft:'3px solid '+(c.met?'#23998a':'#d28a3a'),background:'var(--mc-bg-1)'}}>
   <strong>{c.metric} · {c.period}</strong> · Automatic comparison
   <div style={{fontSize:16,marginBlock:4}}>Target <b>{c.goal}</b> → Reported <b>{c.reported}</b> · <strong>{c.met?'Met':'Missed'}</strong></div>
   <div><a href={c.url} target="_blank" rel="noopener noreferrer">Earlier target · {c.day} ↗</a> · {highlight(c.quote)}</div>
   <div>{c.actualUrl?<a href={c.actualUrl} target="_blank" rel="noopener noreferrer">Outcome · {c.actualDay} ↗</a>:'Result · '+c.actualDay} · {highlight(c.outcome)}</div>
  </div>)}
  {matched.length>0&&<small>Delivery points reflect the share of matched targets met, with a maximum of 10. Operating measures are distinct from sales guidance.</small>}
  {!!pending.length&&<div style={{marginTop:10}}><b>Awaiting verification · {pending.length} unscored</b><div>These targets need a comparable outcome for the same period, business and units. An update alone does not establish delivery.</div></div>}
  {pending.map((d,i)=>{
   const annual=/^(FY|CY)\s*(?:20)?\d{2}$/i.test(d.period);
   const quarterly=/^Q[1-4]\b/i.test(d.period);
   return <div key={d.url+d.page+d.text} style={{padding:'9px 12px',marginBlock:8,borderLeft:'3px solid #5387dc',background:'var(--mc-bg-1)'}}>
    <b>{d.period} · {annual?'Annual outlook':quarterly?'Quarterly target':'Milestone'} · {d.status==='future'?'Not due':'Needs confirmation'} · Unscored</b>
    <div>{highlight(d.text)}</div>
    {d.progress&&<div><b>Update</b> · {highlight(d.progress)}</div>}
    <div>{d.reason?highlight(d.reason):annual?'Check the full year against the original scope and units.':quarterly?'Find the reported figure for this quarter alone.':'Check the dated completion notice against the original deadline.'}</div>
    <div style={{display:'flex',flexWrap:'wrap',gap:'3px 14px',fontSize:12}}>{source(d,'Earlier call',d.text)}{d.update&&source(d.update,'Update',d.text)}</div>
    <details><summary style={{cursor:'pointer',paddingBlock:5}}>Check the wording · {d.period} target {i+1}</summary><div><b>Target</b> · {highlight(d.anchor)}</div>{d.update&&<div><b>Update</b> · {highlight(d.update.anchor)}</div>}</details>
   </div>;
  })}
 </section>;
}

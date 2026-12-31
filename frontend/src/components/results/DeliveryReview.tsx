import type {Ledger,PendingTarget} from '@/lib/delivery-checks';
import {highlight,pageUrl} from './CallHighlights';

function source(doc:Pick<PendingTarget,'day'|'url'|'page'>,label:string){
 return <a style={{display:'inline-block'}} href={pageUrl(doc.url,doc.page)} target="_blank" rel="noopener noreferrer">{label} · {doc.day} · p. {doc.page} ↗</a>;
}
export function DeliveryReview({checks=[],pending=[]}:Partial<Ledger>){
 if(!checks.length&&!pending.length)return null;
 return <section aria-label="Commitments and outcomes" style={{marginBlock:12,overflowWrap:'anywhere'}}>
  <b style={{fontSize:16}}>What management promised</b>
  {checks.map(c=><div key={c.metric} style={{padding:'9px 12px',marginBlock:8,borderLeft:'3px solid '+(c.met?'#23998a':'#d28a3a'),background:'var(--mc-bg-1)'}}>
   <div><strong>{c.metric}</strong> · {c.period}</div>
   <div style={{fontSize:16,marginBlock:4}}>Target <b>{c.goal}</b> → Reported <b>{c.reported}</b> · <strong>{c.verdict}</strong></div>
   <div>{highlight(c.note)}</div>
   <div style={{display:'flex',flexWrap:'wrap',gap:'3px 14px',fontSize:12}}>{source(c.before,'Earlier call')}{source(c.after,'Outcome')}</div>
   <details><summary>Check the wording</summary><div>{highlight(c.before.anchor)}</div><div>{highlight(c.after.anchor)}</div></details>
  </div>)}
  {checks.length>0&&<small>Delivery points reflect the share of matched targets met, with a maximum of 10. Operating measures are distinct from sales guidance.</small>}
  {pending.map((d,i)=><div key={i} style={{padding:'9px 12px',marginBlock:8,borderLeft:'3px solid #5387dc',background:'var(--mc-bg-1)'}}>
   <b>{d.period} · {d.period==='FY27'?'Annual outlook':'Milestone'} · Unscored</b>
   <div>{highlight(d.text)}</div>
   {d.progress?<div><b>Update</b> · {highlight(d.progress)}</div>:d.period==='FY27'&&<div>Check the full year against the original scope and units.</div>}
   <div style={{display:'flex',flexWrap:'wrap',gap:'3px 14px',fontSize:12}}>{source(d,'Earlier call')}{d.update&&source(d.update,'Update')}</div>
  </div>)}
 </section>;
}

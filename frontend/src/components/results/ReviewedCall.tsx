import {presentation} from '@/lib/results-filing-precision';
import type {BriefSource} from '@/lib/call-brief';

// Reviewed cross-document notes. The source must be the exact filing selected.
// These do not modify the automated pattern scan or count as delivered targets.
const transcript='https://nsearchives.nseindia.in/corporate/MENONBE_03112026153958_TRANCESCRIPT.pdf';
const previous='https://nsearchives.nseindia.in/corporate/MENONBE_22072026164701_Filing_Transcript_signed.pdf';
const page=(url:string,n:number,label:string)=><a href={url+'#page='+n} target="_blank" rel="noopener noreferrer">{label} p. {n} ↗</a>;
const deck=(n:number)=>page(presentation,n,'Deck');
const call=(n:number)=>page(transcript,n,'Call');

export function ReviewedCall({source}:{source:BriefSource}){
 if(source.url!==transcript||source.day!=='2026-11-03'||source.kind!=='TRANSCRIPT'||source.periodMismatch)return null;
 return <section aria-label="Reviewed operating milestones" style={{marginBlock:12,padding:12,border:'1px solid var(--mc-border-2)',borderRadius:8}}>
  <strong style={{fontSize:15}}>What would confirm the change?</strong>
  <div>30 Oct call · filed 3 Nov · PDF page links · no additional points</div>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',gap:12,marginBlock:10}}>
   <div><b>Margins improved YoY, eased QoQ</b>
    <div>EBITDA ₹22.20 Cr · +103.8% YoY. Margin 22.00% vs 17.12% a year ago and 23.80% last quarter. Watch whether sales growth lifts margin back toward management’s ~23% target for next year.</div>
    {deck(12)} · {call(16)}</div>
   <div><b>Exports grew faster than their share</b>
    <div>Management cited export growth above 75% YoY, but a 34–35% sales mix. Reaching the deck’s 37% FY27 goal needs another 2–3 pp. Track the full-year mix and US exposure.</div>
    {call(12)} · {call(9)} · {deck(18)}</div>
   <div><b>Product mix and customer orders</b>
    <div>Alkop developed and tested 38 parts for one customer. The ₹50–60 Cr annual potential within two years depends on orders. Check purchase orders, shipments and EV share against the 8–10% FY27 Alkop target.</div>
    {deck(13)} · {deck(18)}</div>
   <div><b>Automation and approvals</b>
    <div>Check the November robotic cell installation and January–April rollout against output and costs. The brakes dynamometer was being installed. Verify railway approvals before counting orders.</div>
    {deck(14)} · {deck(13)}</div>
  </div>
  <details>
   <summary style={{cursor:'pointer',paddingBlock:5}}><b>Promises to revisit</b> · ₹360 Cr FY27 benchmark · ₹500 Cr ambition</summary>
   <p>July management called ₹360 Cr conservative. The October call discussed growth above 30% and ₹500 Cr next year or the year after. Verify the revenue definition and year before judging either. {page(previous,23,'July')} · {call(3)} · {call(14)}</p>
   <p><b>Potential additional business</b> · ~₹30 Cr FY27, ₹131 Cr FY28 and ₹157 Cr for 2029. These estimates include commercial discussions and requests for quotes. Do not add them together or treat them as firm orders. {call(4)}</p>
   <p><b>Check the half-year basis</b> · Net sales are ₹189.26 Cr in the filed six-month column and ₹190.12 Cr in the presentation. The deck’s ₹194.93 Cr is revenue from operations. Confirm the basis before calculating progress against the annual goal. {deck(12)}</p>
  </details>
 </section>;
}

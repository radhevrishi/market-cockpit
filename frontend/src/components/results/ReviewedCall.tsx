import {highlight} from './CallHighlights';
import {presentation} from '@/lib/results-filing-precision';
import type {BriefSource} from '@/lib/call-brief';

// Reviewed cross-document notes. The source must be the exact filing selected.
// These do not modify the automated pattern scan or count as delivered targets.
const transcript='https://nsearchives.nseindia.in/corporate/MENONBE_03112026153958_TRANCESCRIPT.pdf';
const previous='https://nsearchives.nseindia.in/corporate/MENONBE_22072026164701_Filing_Transcript_signed.pdf';
const page=(url:string,n:number,label:string)=><a href={url+'#page='+n} target="_blank" rel="noopener noreferrer">{label} p. {n} ↗</a>;
const deck=(n:number)=>page(presentation,n,'Deck');
const call=(n:number)=>page(transcript,n,'Call');

export const hasReview=(source:BriefSource)=>source.url===transcript&&source.day==='2026-11-03'&&source.kind==='TRANSCRIPT'&&!source.periodMismatch;
export function ReviewedCall({source,filing}:{source:BriefSource;filing:import('@/lib/results-filing-precision').FilingPrecision}){
 if(!hasReview(source))return null;
 return <section aria-label="Reviewed operating milestones">
  <div className="cr-heading"><strong>Key takeaways</strong><span className="cr-caption">30 Oct call · filed 3 Nov · call and presentation · no additional points</span></div>
  <div className="cr-grid">
   <div><b>Earnings outpaced sales, but margin eased from Q1</b>
    <div>{highlight('EBITDA ₹22.20 Cr · +103.8% YoY. Margin 22.00% vs 17.12% a year ago and 23.80% last quarter. Management is aiming for about 23% next year.')}</div>
    <footer>{deck(12)} · {call(16)}</footer></div>
   <div><b>Domestic growth kept export share below plan</b>
    <div>{highlight('Management cited export growth above 75% YoY. Exports were 34–35% of sales against an earlier 38–40% expectation. The deck’s FY27 goal of 37% still needs a 2–3 pp increase.')}</div>
    <footer>{call(12)} · {call(9)} · {deck(18)}</footer></div>
   <div><b>38 parts tested, orders still to confirm</b>
    <div>{highlight('Alkop developed and tested 38 parts for one customer. The ₹50–60 Cr annual potential within two years depends on orders. Track shipments and the 8–10% FY27 EV share target for Alkop.')}</div>
    <footer>{deck(13)} · {deck(18)}</footer></div>
   <div><b>Automation and railway approvals are separate milestones</b>
    <div>The company planned a robotic cell in November and a wider rollout from January to April. The brakes dynamometer was being installed. Railway orders still depend on approvals.</div>
    <footer>{deck(14)} · {deck(13)}</footer></div>
  </div>
  <div className="cr-watch"><b>What would confirm the change?</b> Check whether higher output lifts margins and operating cash flow. Track export share alongside domestic sales and look for signed Alkop orders.</div>
  <details>
   <summary style={{cursor:'pointer',paddingBlock:5}}><b>Promises to revisit</b> · ₹360 Cr FY27 benchmark · ₹500 Cr ambition</summary>
   <p>July management called ₹360 Cr conservative. The October call discussed growth above 30% and ₹500 Cr next year or the year after. Verify the revenue definition and year before judging either. {page(previous,23,'July')} · {call(3)} · {call(14)}</p>
   <p><b>Potential additional business</b> · ~₹30 Cr FY27, ₹131 Cr FY28 and ₹157 Cr for 2029. These estimates include commercial discussions and requests for quotes. Do not add them together or treat them as firm orders. {call(4)}</p>
   <p><b>Check the half-year basis</b> · Net sales are ₹189.26 Cr in the filed six-month column and ₹190.12 Cr in the presentation. The deck’s ₹194.93 Cr is revenue from operations. Confirm the basis before calculating progress against the annual goal. {page(filing.source,filing.page,'Filing')} · {deck(12)}</p>
  </details>
 </section>;
}

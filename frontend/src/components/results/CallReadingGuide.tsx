import type {BriefSource} from '@/lib/call-brief';
import {pageUrl} from './CallHighlights';

export function ReadingGuide({voices}:{voices:boolean}){
 const jumps=[['overview','Overview'],...(voices?[['voices','Risks & outlook']]:[]),['patterns','Transformations'],['sources','Sources']];
 return <nav className="cr-jump" aria-label="Read this disclosure">
  {jumps.map(([id,text])=><button type="button" key={id} onClick={e=>{
   const panel=e.currentTarget.closest('.call-read');
   const target=panel?.querySelector<HTMLElement>('[data-reading="'+id+'"]');
   if(!target)return;
   target.focus({preventScroll:true});
   target.scrollIntoView({block:'start'});
  }}>{text}</button>)}
 </nav>;
}

export function isEquipmentReview(source:BriefSource){
 return source.kind==='TRANSCRIPT'&&source.day==='2026-11-17'&&!!source.notes&&
  source.url==='https://nsearchives.nseindia.in/corporate/ACE_17112026145618_TRANSCRIPTQ2FY2027.pdf';
}

const ref=(source:BriefSource,page:number)=><a href={pageUrl(source.url,page)} target="_blank" rel="noopener noreferrer">Call p. {page} ↗</a>;

export function EquipmentContext({source}:{source:BriefSource}){
 return <section className="cr-context" aria-label="ACE reporting basis">
  <strong>Q2 FY27 · Read profit growth with care</strong>
  <div>The sale to ACE KATO lifted PAT. Before the exceptional gain and tax, profit grew <b>35%</b>. {ref(source,4)}</div>
  <div className="cr-caption">The call uses total revenue and normalized EBITDA. The grade tracks sales and operating margin. {ref(source,3)}</div>
 </section>;
}
export function EquipmentOutlook({source}:{source:BriefSource}){
 return <div className="cr-pair">
  <div className="cr-voice" data-type="Risk">
   <header><strong>Risk · Tower cranes</strong><span>Sorab Agarwal</span></header>
   The land is in place, but the investment decision slipped. Spending could start in <b>Q4 FY27</b> or move into <b>Q1 FY28</b>. Check for an approved start date. {ref(source,14)}
  </div>
  <div className="cr-voice" data-type="Outlook">
   <header><strong>Outlook · Larger cranes</strong><span>Sorab Agarwal</span></header>
   Management targets at least <b>₹150 crore in FY28</b> for larger cranes, up from roughly <b>₹50–60 crore</b>. Watch for initial deliveries of upgraded ACE KATO machines. {ref(source,12)}
  </div>
  <div className="cr-voice" data-type="Risk">
   <header><strong>Risk · Steel costs</strong><span>Sorab Agarwal</span></header>
   Steel prices reached multi-year highs in October. Track whether price increases protect margins in <b>Q3</b>. {ref(source,5)}
  </div>
  <div className="cr-voice" data-type="What changed">
   <header><strong>What changed · Pricing</strong><span>Sorab Agarwal</span></header>
   Equipment price realizations rose about <b>7–8%</b> by late September. Deliveries at those prices started only in September. {ref(source,6)}
  </div>
 </div>;
}

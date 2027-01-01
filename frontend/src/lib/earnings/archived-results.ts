import tables from './archived-tables.json';
import type {BookRow} from '../results-book';
import {retainedFigures} from '../results-book-history';
import {quarterGrowth} from '../results-filing-precision';

// Reviewed legacy cards only. Tables captured 1 Jan 2027 from the linked
// Screener company pages. Live imports carry their own dated columns.
const norm=(s:string)=>s.toLowerCase().replace(/\blimited\b/g,'ltd').replace(/[^a-z0-9]/g,'');
// Issuer statements, page 4, three-month columns 1 and 3. Source units
// are retained. The linked standalone tables identify the prior-year cell
// even when interim quarters are absent from the legacy snapshot.
const statements=[
  {ticker:'ENRIN',issuer:'Siemens Energy India Ltd',filed:'2026-11-25',quarter:'Q4 FY26',
    source:'https://www.siemens-energy-india.com/pdf/SEIL-Q4-FY-2026-Financial-Results-and-Audit-report.pdf#page=4',
    unitsPerCr:10,unit:'INR million',priorOffset:5,sales:[34526,26457],pat:[6525,3596],old:[null,null]},
  {ticker:'HDFIRE',issuer:'HD Fire Protect Ltd',filed:'2026-11-12',quarter:'Q2 FY27',
    source:'https://www.hdfire.com/wp-content/uploads/2026/11/Q2-2026.pdf#page=4',
    unitsPerCr:100,unit:'INR lakh',priorOffset:3,sales:[12733.61,9887.19],pat:[2888.78,2048.15],old:[28.3,45]},
] as const;
export function archivedResult(r:BookRow):Partial<BookRow>|undefined{
  if(r.precisionExcluded||r.filingPrecision||r.salesEvidence||r.growthEvidence||r.turn)return;
  const entry=tables.find(x=>x.ticker===r.t&&x.filed===r.fd&&x.season===r.q&&norm(r.c)===norm(x.issuer));
  if(entry&&(entry.cadence==='quarterly'||entry.cadence==='half-yearly')){
    const patch=retainedFigures(r,{...entry,cadence:entry.cadence});
    if(patch?.cadence==='half-yearly')patch.issuerQuarter=entry.season.replace(/^Q2\b/,'H1').replace(/^Q4\b/,'H2');
    return patch;
  }
  const record=statements.find(x=>r.t===x.ticker&&norm(r.c)===norm(x.issuer)&&r.fd===x.filed);
  if(!record||r.q!=='Q2 FY27'||r.cadence==='half-yearly'||r.salesBasis==='consolidated'||
    r.reportedEnd&&r.reportedEnd!=='2026-09-30'||r.sg!==record.old[0]||r.pg!==record.old[1])return;
  const {source,unitsPerCr,priorOffset}=record;
  const sales=quarterGrowth(record.sales[0],record.sales[1])!,pat=quarterGrowth(record.pat[0],record.pat[1])!;
  // Only accept the card with the original rounded crore amounts. A later
  // restatement, changed basis or different filing must receive a new review.
  const match=(n:number|null|undefined,m:number)=>n!=null&&
    (n===m/unitsPerCr||Number.isInteger(n)&&Math.abs(n-m/unitsPerCr)<=0.5);
  for(const [history,now,prior,v] of [[r.sq,r.reportedSales,r.priorSales,sales],[r.pq,r.reportedPat,r.priorPat,pat]] as const){
    if(!match(history.at(-1),v.current)||!match(history.at(-priorOffset),v.prior)||
      now!=null&&!match(now,v.current)||prior!=null&&!match(prior,v.prior))return;
  }
  return {sg:sales.yoy,pg:pat.yoy,issuerQuarter:record.quarter,cadence:'quarterly',url:source,
    salesBasis:'standalone',reportedSales:sales.current/unitsPerCr,reportedPat:pat.current/unitsPerCr,
    priorSales:sales.prior/unitsPerCr,priorPat:pat.prior/unitsPerCr,
    growthEvidence:{basis:'standalone',period:'Sep 2026',prior:'Sep 2025',source,sg:sales.yoy,pg:pat.yoy}};
}

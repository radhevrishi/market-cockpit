import tables from './archived-tables.json';
import type {BookRow} from '../results-book';
import {retainedFigures} from '../results-book-history';
import {quarterGrowth} from '../results-filing-precision';

// Reviewed legacy cards only. Tables captured 1 Jan 2027 from the linked
// Screener company pages. Live imports carry their own dated columns.
const norm=(s:string)=>s.toLowerCase().replace(/\blimited\b/g,'ltd').replace(/[^a-z0-9]/g,'');
const statement='https://www.siemens-energy-india.com/pdf/SEIL-Q4-FY-2026-Financial-Results-and-Audit-report.pdf#page=4';
export function archivedResult(r:BookRow):Partial<BookRow>|undefined{
  if(r.precisionExcluded||r.filingPrecision||r.salesEvidence||r.growthEvidence||r.turn)return;
  const entry=tables.find(x=>x.ticker===r.t&&x.filed===r.fd&&x.season===r.q&&norm(r.c)===norm(x.issuer));
  if(entry&&(entry.cadence==='quarterly'||entry.cadence==='half-yearly')){
    const patch=retainedFigures(r,{...entry,cadence:entry.cadence});
    if(patch?.cadence==='half-yearly')patch.issuerQuarter=entry.season.replace(/^Q2\b/,'H1').replace(/^Q4\b/,'H2');
    return patch;
  }
  // Official results p4, three-month columns 1 and 3, INR million. The
  // legacy provider rounded crore values (including half-to-even).
  if(r.t!=='ENRIN'||norm(r.c)!=='siemensenergyindialtd'||r.fd!=='2026-11-25'||r.q!=='Q2 FY27'||
    r.cadence==='half-yearly'||r.salesBasis==='consolidated'||r.reportedEnd&&r.reportedEnd!=='2026-09-30'||
    r.sg!=null||r.pg!=null)return;
  const sales=quarterGrowth(34526,26457)!,pat=quarterGrowth(6525,3596)!;
  const match=(n:number|null|undefined,m:number)=>n!=null&&Math.abs(n-m/10)<=0.5;
  for(const [history,now,prior,v] of [[r.sq,r.reportedSales,r.priorSales,sales],[r.pq,r.reportedPat,r.priorPat,pat]] as const){
    if(!match(history.at(-1),v.current)||!match(history.at(-5),v.prior)||
      now!=null&&!match(now,v.current)||prior!=null&&!match(prior,v.prior))return;
  }
  return {sg:sales.yoy,pg:pat.yoy,issuerQuarter:'Q4 FY26',cadence:'quarterly',url:statement,
    reportedSales:sales.current/10,reportedPat:pat.current/10,
    growthEvidence:{basis:'standalone',period:'Sep 2026',prior:'Sep 2025',source:statement,sg:sales.yoy,pg:pat.yoy}};
}

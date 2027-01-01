import test from 'node:test';
import assert from 'node:assert/strict';
import {archivedResult} from '../earnings/archived-results';
import {isResultsSearch} from '../result-display';
import {rowFromIndia} from '../results-book';
import archive from '../earnings/archived-tables.json';

function row(ticker:string,company:string,sales:number[],pat:number[]){
  const day='2026-11-25';
  return rowFromIndia({ticker,quarter:'Q2 FY27',company,filing_date:day,grade_input:{quarters_sales:sales,quarters_pat:pat}},'MIXED',day)!;
}
test('statement in millions supersedes the rounded estimate, preserving the original season and grade',()=>{
  const r=row('ENRIN','Siemens Energy India Ltd',[2646,1911,2394,2486,3453],[360,313,375,441,652]);
  const p=archivedResult(r)!;
  assert.equal(p.sg,30.5);assert.equal(p.pg,81.5);
  assert.equal(p.issuerQuarter,'Q4 FY26');assert.equal(p.tier,undefined);assert.equal(r.q,'Q2 FY27');
  assert.match(p.growthEvidence!.source,/\.pdf#page=4$/);
  for(const other of [{fd:'2026-11-26'},{c:'Other'},{salesBasis:'consolidated' as const},{pg:0},{priorPat:200},{pq:[500,313,375,441,652]}])
    assert.equal(archivedResult({...r,...other}),undefined);
});
test('historical BSE cards must match the dated figures and issuer, half-year amounts never become quarterly rates',()=>{
  for(const a of archive){
    const r=row(a.ticker,a.issuer,a.sales,a.pat);
    const p=archivedResult(r)!;
    assert.ok(p.growthEvidence?.source.includes('/'+a.slug+'/'));
    if(a.ticker==='PULSRIN'){assert.equal(p.sg,125.7);assert.equal(p.pg,-33.3);}
    else {assert.equal(p.issuerQuarter,'H1 FY27');assert.equal(p.sg,undefined);assert.equal(p.pg,undefined);assert.ok(p.reportedPat);}
    assert.equal(archivedResult({...r,c:'Unrelated Ltd'}),undefined);
    assert.equal(archivedResult({...r,reportedSales:300}),undefined);
  }
  assert.ok(isResultsSearch('https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=SBLI'));
  assert.ok(!isResultsSearch('https://nsearchives.nseindia.com/test.pdf'));
});

test('short quarterly history uses standalone issuer precision only for the matching legacy amounts and date',()=>{
  const r={...row('HDFIRE','HD Fire Protect Limited',[99,109,127],[20,24,29]),fd:'2026-11-12',
    reportedSales:127,reportedPat:29,priorSales:99,priorPat:20,sg:28.3,pg:45,reportedEnd:'2026-09-30'};
  const patch=archivedResult(r)!;
  assert.equal(patch.sg,28.8);
  assert.equal(patch.pg,41);
  assert.equal(patch.cadence,'quarterly');
  assert.equal(patch.priorPat,20.4815);
  assert.match(patch.url!,/hdfire\.com.*pdf#page=4/);
  for(const change of [{reportedEnd:'2026-06-30'},{priorPat:20.3},{pg:44},{salesBasis:'consolidated' as const},{cadence:'half-yearly' as const}])
    assert.equal(archivedResult({...r,...change}),undefined);
});

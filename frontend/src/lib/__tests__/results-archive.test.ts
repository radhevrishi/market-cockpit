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

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewedRevisions} from '../reviewed-revisions';
import type { BookAnswer } from '../results-book';

test('HEGAM revision keeps the original grade only for the corresponding issuer, date and quarter',()=>{
 const original={t:'HEGAM',fd:'2026-11-03',q:'Q2 FY27',tier:'MIXED',sg:144.3,pg:58.5};
 const get=(patch: object={},market='IN')=>reviewedRevisions({market,rows:[{...original,...patch}]} as BookAnswer).find(x=>x.ticker==='HEGAM')!;
 const correction=get();
 assert.equal(correction.filing_date,'2027-01-01');
 assert.equal(correction.grade_date,'2026-11-03');
 assert.equal(correction.tier,'MIXED');
 assert.equal(correction.revised,true);
 assert.match(correction.reason!,/EPS unchanged/);
 assert.equal(correction.net_profit_yoy_pct,58.5);
 assert.equal(correction.composite_score,null);
 for(const other of [get({t:'HEG'}),get({t:'HEGRAPHITE'}),get({fd:'2026-11-04'}),get({q:'Q3 FY27'}),get({},'US'),reviewedRevisions(null)[0]]){
   assert.equal(other.tier,null);
   assert.equal(other.sales_yoy_pct,null);
 }
});

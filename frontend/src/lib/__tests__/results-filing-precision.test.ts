import test from 'node:test';
import assert from 'node:assert/strict';
import {rowFromIndia,rowFromUs,listItem,convictionParts,followThrough,type BookAnswer,type BookItem} from '../results-book';
import {quarterGrowth,withBookPrecision} from '../results-filing-precision';

const entry={ticker:'MENONBE',company:'Menon Bearings',quarter:'Q2 FY27',filing_date:'2026-10-29',sales_yoy_pct:55.6,net_profit_yoy_pct:114.3,
 sales_curr_cr:98,sales_prev_cr:63,pat_curr_cr:15,pat_prev_cr:7,fund_composite:94};
const india=(patch={})=>rowFromIndia({...entry,...patch},'BLOCKBUSTER','2026-10-29')!;

test('quarter figures match the unaudited consolidated statement, not its half-year columns',()=>{
 const row=india(),f=row.filingPrecision!;
 assert.deepEqual(f.sales,{current:9833.06,prior:6251.36,yoy:57.3});
 assert.deepEqual(f.pat,{current:1474.12,prior:678.94,yoy:117.1});
 assert.deepEqual(f.pbt,{current:1925.27,prior:864.43,yoy:122.7});
 assert.deepEqual(f.totalIncome,{current:10202.87,prior:6489.58,yoy:57.2});
 assert.deepEqual([row.sg,row.pg],[57.3,117.1]);
 assert.equal(f.page,7);
 assert.match(f.source,/^https:\/\/nsearchives\.nseindia\.in\/corporate\/MENONBE_29102026124653_Filing_outcome_signed\.pdf$/);
 assert.equal(quarterGrowth(120,0),null);
 assert.equal(quarterGrowth(120,-35),null);
 assert.equal(quarterGrowth(NaN,100),null);
});
test('wrong period, ticker, basis, date and market stay on the original feed',()=>{
 for(const patch of [{ticker:'MENON'},{quarter:'H1 FY27'},{quarter:'Q1 FY27'},{quarter:'Q2 FY26'},{quarter:''},{filing_date:'2026-10-30'},{filing_date:null},{basis:'standalone'},{market:'US'}]){
  const r=india(patch);
  assert.deepEqual([r.sg,r.pg,r.filingPrecision],[55.6,114.3,undefined]);
 }
 const us=rowFromUs(entry,'STRONG','2026-10-29')!;
 assert.deepEqual([us.sg,us.pg,us.filingPrecision],[55.6,114.3,undefined]);
});
test('original grade snapshot and conviction score inputs stay unchanged',()=>{
 const r=india(),baseline=india({quarter:'Q1 FY27'});
 assert.deepEqual(r.filingPrecision?.graded,{sg:55.6,pg:114.3});
 assert.equal(quarterGrowth(98,63)?.yoy,55.6);
 assert.equal(quarterGrowth(15,7)?.yoy,114.3);
 assert.deepEqual(convictionParts(r,null,'IN'),convictionParts(baseline,null,'IN'));
 assert.deepEqual(followThrough(r,'IN'),followThrough(baseline,'IN'));
 assert.equal(r.tier,'BLOCKBUSTER');
 const item=listItem({...r,miss:[],pts:74,ph:'READY'} as unknown as BookItem);
 assert.deepEqual(item.filingPrecision,r.filingPrecision);
 assert.equal(item.pts,74);
});
test('cached books refresh their version once, without mutating graded records',()=>{
 const stale={...india({quarter:'Q1 FY27'}),q:'Q2 FY27',pts:74};
 const book={market:'IN',v:'prior',rows:[stale]} as unknown as BookAnswer;
 const next=withBookPrecision(book);
 assert.notEqual(next.v,book.v);
 assert.equal(next.rows[0].pg,117.1);assert.equal(next.rows[0].pts,74);
 assert.equal(stale.pg,114.3);
 assert.equal(withBookPrecision(next),next);
 for(const other of [india({basis:'standalone'}),india({filing_date:null}),{...stale,sg:61.2}]){
  const skip={...book,rows:[other]} as BookAnswer;
  assert.equal(withBookPrecision(skip),skip);
 }
 assert.equal(withBookPrecision({...book,market:'US'}).v,book.v);
 assert.equal(withBookPrecision({...book,rows:[]}).v,book.v);
});

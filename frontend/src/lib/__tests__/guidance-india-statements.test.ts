import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchIndiaResults,resolveIndiaStatements } from '../guidance-board/india-results';
import type { GbRecord } from '../guidance-board/types';
import type { BookRow } from '../results-book';
import { RP_CHECK_VERSION,RP_RESULT_KEY,type RpRecord } from '../india-results-pdf';

const filed='2026-11-05',end='2026-09-30',today='2027-01-01';
const poly={t:'POLYMED',id:'poly',m:'IN',d:filed,k:'RAISE',
  ch:[{m:'OP_MARGIN',per:'FY27',scope:'standalone',a:[26,27.5],b:[25,27]}]} as GbRecord;
const group={
  t:'POLYMED',q:'Q2 FY27',d:filed,fd:filed,reportedEnd:end,salesBasis:'consolidated',
  sg:30.9,pg:3.3,eg:3.6,om:24,opmChange:-2.2,reportedSales:581,priorSales:444,
  reportedPat:95,priorPat:92,reportedEps:9.39,
  url:'https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=POLYMED',
} as BookRow;

test('the verified standalone quarter replaces the entire incompatible group table, including Q1 and margin sources',async()=>{
  const results=matchIndiaResults([poly],[group],today);
  let queries=0;
  await resolveIndiaStatements([poly],results,async()=>{queries++;return [];});
  assert.equal(queries,0);
  const x=results.get(poly.id)!;
  assert.equal(x.basis,'standalone');
  assert.deepEqual([x.salesCr,x.patCr,x.priorPatCr,x.epsRs],[488.2762,92.025,89.0505,9.08]);
  assert.deepEqual([x.sales,x.pat,x.eps,x.margin,x.marginPp,x.previousSalesYoy],[17.2,3.3,3.3,27.4,0.69,12.3]);
  assert.match(x.source,/POLYMED_05112026140848_FINAL_OUTCOME_SIGNED.pdf#page=2$/);
  assert.match(x.marginSource!,/POLYMED_05112026145136_INVESTOR_PRESENTATION_SIGNED.pdf#page=26$/);
  assert.match(x.previousSource!,/POLYMED_07082026145559_OUTCOME.pdf#page=3$/);
  assert.match(x.note!,/69 bps/);
  const consolidated={...poly,ch:[{...poly.ch[0],scope:'consolidated' as const}]};
  const y=matchIndiaResults([consolidated],[group],today).get(poly.id)!;
  assert.deepEqual([y.salesCr,y.marginPp,y.epsRs,y.priorPatCr],[581,-2.2,9.39,92]);
});

test('no manual fallback across filing dates, future events, periods, conflicting records or issuers',()=>{
  const get=(r=poly,b=group)=>matchIndiaResults([r],[b],today).get(poly.id);
  assert.equal(get(poly,{...group,fd:'2026-11-04'})?.salesCr,null);
  assert.equal(get({...poly,d:'2026-11-04'}),undefined);
  assert.equal(get(poly,{...group,q:'H1 FY27'})?.salesCr,null);
  assert.equal(get(poly,{...group,reportedEnd:'2026-06-30'}),undefined);
  assert.equal(get(poly,{...group,precisionExcluded:true}),undefined);
  assert.equal(get({...poly,t:'OTHER'},{...group,t:'OTHER',url:group.url!.replace('POLYMED','OTHER')})?.salesCr,null);
  assert.equal(matchIndiaResults([poly],[group,{...group,q:'H1 FY27'}],today).size,0);
});

const url='https://nsearchives.nseindia.in/corporate/EXAMPLE_05112026140848_results.pdf';
const record={...poly,t:'EXAMPLE'};
const book={...group,t:'EXAMPLE',url:url+'#page=8'};
const pdf:RpRecord={
  v:1,ck:RP_CHECK_VERSION,ticker:'EXAMPLE',filed,latest_quarter_end_iso:end,basis:'standalone',unit:'lakh',
  sales_curr_cr:20,sales_prev_cr:10,sales_yoy_pct:null,pat_curr_cr:2,pat_prev_cr:-1,pat_yoy_pct:null,
  eps_curr:2,eps_prev:1,eps_yoy_pct:null,source_url:url,extracted_at:today,model:'fixture',
  quotes:{revenue_line:'Revenue 2000 1000',net_profit_line:'Profit 200 (100)',eps_line:'Basic EPS 2 1',
    printed:{revenue_current:2000,revenue_year_ago:1000,net_profit_current:200,net_profit_year_ago:-100,eps_current:2,eps_year_ago:1}},
};
test('one lookup per issuer and period, no inherited group amounts or page, no growth from a prior loss',async()=>{
  const records=[record,{...record,id:'another'}];
  const found=matchIndiaResults(records,[book],today);
  let keys:string[]=[];
  await resolveIndiaStatements(records,found,async k=>{keys.push(...k);return [pdf];});
  assert.deepEqual(keys,[RP_RESULT_KEY(record.t,end)]);
  for(const x of found.values()){
    assert.equal(x.basis,'standalone');
    assert.equal(x.source,url);
    assert.deepEqual([x.salesCr,x.sales,x.patCr,x.priorPatCr,x.pat,x.epsRs,x.eps,x.margin,x.marginPp],[20,100,2,-1,null,2,100,null,null]);
  }
});
test('exact source, currency scale, checked version, quarter, basis and quoted figures required for every cached match',async()=>{
  for(const patch of [{ticker:'OTHER'},{source_url:url+'x'},{filed:'2026-11-04'},{latest_quarter_end_iso:'2026-06-30'},
    {ck:1},{basis:'consolidated'},{unit:'crore'},{sales_curr_cr:2},{quotes:undefined},{quotes:{...pdf.quotes,revenue_line:'Revenue 30 100'}}] as Partial<RpRecord>[]){
    const found=matchIndiaResults([record],[book],today);
    await resolveIndiaStatements([record],found,async()=>[{...pdf,...patch}]);
    assert.match(found.get(record.id)!.note!,/Figures withheld/);
  }
  const found=matchIndiaResults([record],[book],today);
  await resolveIndiaStatements([record],found,async()=>{throw new Error('offline');});
  assert.equal(found.get(record.id)?.salesCr,null);
  await resolveIndiaStatements([record],found,async()=>[{...pdf,eps_curr:10,pat_curr_cr:30}]);
  assert.equal(found.get(record.id)?.salesCr,20);
  assert.equal(found.get(record.id)?.patCr,null);
  assert.equal(found.get(record.id)?.epsRs,null);
});

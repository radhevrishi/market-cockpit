import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchIndiaResults, readIndiaResults } from '../guidance-board/india-results';
import type { GbChange,GbRecord } from '../guidance-board/types';
import type { GbDelivery } from '../guidance-board/delivery';
import type { BookRow } from '../results-book';

const today='2027-01-01';
const record=(p:Partial<GbChange>={}):GbRecord=>({
  id:'in',m:'IN',t:'CPPLUS',d:'2026-11-06',k:'RAISE',
  ch:[{m:'REVENUE',name:'Sales',per:'FY27',scope:'unspecified',a:[6500,6800],b:[6000,6500],
    cur:'₹',u:'Cr',pct:false,d:6.4,e:6.4,...p}],
} as GbRecord);
const lookup=(t:string)=>'https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol='+encodeURIComponent(t);
const row=(p:Partial<BookRow>={}):BookRow=>({
  t:'CPPLUS',fd:'2026-11-05',d:'2026-11-05',salesBasis:'consolidated',reportedEnd:'2026-09-30',
  q:'Q2 FY27',url:lookup('CPPLUS'),sg:89.8,pg:165.7,eg:153.4,om:17,omp:12,opmChange:5.6,
  reportedSales:1746,priorSales:920,reportedPat:186,priorPat:70,fin:false,...p,
} as BookRow);
const read=(r=record(),items=[row()])=>matchIndiaResults([r],items,today).get(r.id);

test('CPPLUS Q2 operating facts accompany FY27 guidance without changing the prior target or score',()=>{
  const r=record(),before=JSON.stringify(r),a=read(r);
  assert.equal(a?.period,'Q2 FY27');
  assert.equal(a?.filed,'2026-11-05');
  assert.equal(a?.sourceKind,'NSE lookup');
  assert.equal(a?.basis,'consolidated');
  assert.equal(a?.sales,89.8);
  assert.equal(a?.salesCr,1746);
  assert.equal(a?.pat,165.7);
  assert.equal(a?.eps,153.4);
  assert.equal(a?.marginPp,5.6);
  assert.equal(JSON.stringify(r),before);
  assert.ok(!('score' in a!));
});

test('reject other issuers, mismatched source tickers or markets and malformed links',async()=>{
  for(const p of [{t:'OTHER'},{t:'CPPLUS.BO'},{url:lookup('OTHER')},
    {url:lookup('CPPLUS')+'&symbol=OTHER'},{url:'https://www.nseindia.com.evil.example/d.pdf'},
    {url:'javascript:alert(1)'},{precisionExcluded:true}] as Partial<BookRow>[])assert.equal(read(record(),[row(p)]),undefined);
  assert.equal(read({...record(),m:'US'}),undefined);
  assert.equal((await readIndiaResults([{...record(),m:'US'}],today)).size,0);
});

test('announcement cutoff and exact March fiscal years prevent look-ahead and wrong-period joins',()=>{
  assert.equal(read({...record(),d:'2026-11-04'}),undefined);
  assert.equal(read({...record(),d:'2027-01-02'}),undefined);
  for(const per of ['FY26','FY28','CY26','Q1 FY27','H1 FY27','UNSTATED'])assert.equal(read(record({per})),undefined);
  assert.equal(read(record({per:'Q2 FY2027'}))?.end,'2026-09-30');
  for(const p of [{reportedEnd:'2026-06-30'},{fd:'2026-09-10'},{fd:'2026-10-32'},
    {issuerQuarter:'Q4 FY26'},{cadence:'half-yearly'}] as Partial<BookRow>[])assert.equal(read(record(),[row(p)]),undefined);
  const x=read(record(),[row(),row({fd:'2026-12-01',salesBasis:'standalone'})]);
  assert.equal(x?.filed,'2026-11-05');
  assert.equal(read(record(),[row({q:'H1 FY27',cadence:'half-yearly'})])?.period,'H1 FY27');
});

test('do not blend standalone and consolidated disclosures or silently select a conflicting duplicate',()=>{
  const mismatch=read(record({scope:'standalone'}));
  assert.equal(mismatch?.patCr,null);
  assert.match(mismatch?.note??'',/Figures withheld/);
  assert.equal(read(record({scope:'segment'})),undefined);
  const copies=[row(),row({salesBasis:'standalone'})];
  assert.equal(read(record(),copies),undefined);
  assert.equal(read(record({scope:'standalone'}),copies)?.basis,'standalone');
  assert.equal(read(record(),[row(),row()])?.salesCr,1746);
  assert.equal(read(record(),[row(),row({reportedSales:2000})]),undefined);
  const unknown=read(record(),[row({salesBasis:undefined})]);
  assert.equal(unknown?.basis,'unverified');
  assert.match(unknown?.note??'',/unverified/);
  assert.match(read(record({basis:'CONSTANT_CURRENCY'}))?.note??'',/constant currency/);
});

test('SMARTWORKS quarterly data requires both comparative amounts and five consecutive dated quarters',()=>{
  const t='SMARTWORKS';
  const r={...record(),t,d:'2026-10-30'};
  const x=row({t,fd:r.d,d:r.d,url:lookup(t),reportedSales:591,priorSales:425,reportedPat:26,priorPat:-3,
    sg:39.1,pg:null,eg:null,cadence:'unverified',om:64,omp:64,opmChange:0.4});
  const rows=[425,472,520,546,591].map((rev,i)=>({end:Date.UTC(2025,9+i*3,0),rev}));
  const h={scope:'consolidated',url:'https://www.screener.in/company/SMARTWORKS/consolidated/',asOf:today,rows};
  const get=(patch:object)=>matchIndiaResults([r],[x],today,new Map([[t,{history:{...h,...patch}} as GbDelivery]])).get(r.id);
  assert.equal(read(r,[x])?.sales,null);
  assert.equal(get({})?.sales,39.1);
  assert.equal(get({})?.pat,null);
  assert.equal(get({})?.patCr,26);
  assert.match(get({})?.note??'',/turned positive/);
  for(const patch of [{rows:rows.slice(1)},{rows:rows.concat(rows[1])},{scope:'standalone'},{asOf:'2027-01-02'},
    {url:'https://www.screener.in/company/OTHER/'},{rows:rows.map((x,i)=>i===0?{...x,rev:400}:x)}]){
    assert.equal(get(patch)?.salesCr,null);
  }
});

test('keep zeroes and negative actuals, exclude lender operating margins and unsupported cash evidence',()=>{
  const x=read(record(),[row({fin:true,om:-4,opmChange:9,eg:0,sg:null,reportedPat:-5,pg:null,cash:0.2})]);
  assert.equal(x?.financial,true);
  assert.equal(x?.margin,null);
  assert.equal(x?.marginPp,null);
  assert.equal(x?.eps,0);
  assert.equal(x?.sales,null);
  assert.equal(x?.patCr,-5);
  assert.ok(!('cash' in x!));
  const bad=read(record(),[row({pg:120,prevSalesYoy:77})]);
  assert.equal(bad?.pat,null);
  assert.match(bad?.note??'',/conflicts/);
  assert.equal(bad?.previousSalesYoy,null);
});

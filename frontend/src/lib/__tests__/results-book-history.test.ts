import test from 'node:test';
import assert from 'node:assert/strict';
import {rowFromIndia,listItem,type BookAnswer,type BookItem,type BookRow} from '../results-book';
import {withBookPrecision} from '../results-filing-precision';
import {gradeIndiaRowExplained} from '../india-grade';
import {datedPreviousGrowth,needsSalesHistory,type StoredSales} from '../results-book-history';
import {reviewCall} from '../call-review';
import {reviewedLedger,reviewedNotes,reviewedSignals,verifiedEvidence} from '../verified-call-sources';

const input={ticker:'MACPOWER',company:'Macpower CNC Machines',quarter:'Q2 FY27',filing_date:'2026-10-26',
  sector:'Industrial Manufacturing',market_cap_cr:2433,sales_curr_cr:120,sales_prev_cr:86,pat_curr_cr:13,pat_prev_cr:9,
  opm_pct:17,opm_prev_pct:17,opm_exp_pp:0,sales_yoy_pct:39.5,net_profit_yoy_pct:44.4,eps_yoy_pct:43.5,cfo_to_pat_ratio:.41,
  quarters_sales:[86,100,95,120],fund_composite:67,caveat_tags:['ocf divergence'],guide_line:'No forward guidance in this quarter'};
const mac=(patch={})=>rowFromIndia({...input,...patch},'MIXED','2026-10-26')!;
const book=(...rows:BookRow[])=>({market:'IN',rows,v:'stale'}) as BookAnswer;

test('MACPOWER sales, PAT and cash reconcile to the correct filing columns and preserve the original grade',()=>{
  const row=mac(),f=row.salesEvidence!;
  assert.deepEqual(f.sales,{current:12032.58,prior:8571.37,yoy:40.4});
  assert.deepEqual(f.previous.sales,{current:9523.71,prior:6102.65,yoy:56.1});
  assert.deepEqual(f.pat,{current:1347.40,prior:937.61,yoy:43.7});
  assert.deepEqual(f.graded,{sg:39.5,pg:44.4});
  assert.equal((f.cash.ocf/f.cash.pat).toFixed(2),'1.30');
  assert.equal(Number((f.annual.ocf/f.annual.pat).toFixed(2)),row.cash);
  assert.deepEqual([row.sg,row.pg,row.prevSalesYoy],[40.4,43.7,56.1]);
  assert.equal(row.npm,mac({ticker:'OTHER'}).npm);
  assert.deepEqual(row.sq,input.quarters_sales);
  assert.equal(row.filingPrecision,undefined);
  const item=listItem({...row,pts:82,miss:[],ph:'READY'} as unknown as BookItem);
  assert.deepEqual([item.tier,item.pts,item.fc,item.tags,item.opmChange],['MIXED',82,67,['ocf divergence'],0]);
  assert.equal(item.salesEvidence,f);
  assert.ok(item.guidanceSource?.endsWith('#page=5'));

  // Exercise the real rubric on both the rounded data and precise values.
  const baseline={...input,symbol:row.t,_regrade:true,pat_yoy_pct:44.4,cash_fy:'FY26',ocf_annual_cr:14,
    pat_annual_cr:34,ocf_to_pat_ratio:.41,quarters_pat:[10,10,10,13]};
  const exact={sales_curr_cr:f.sales.current/100,sales_prev_cr:f.sales.prior/100,
    pat_curr_cr:f.pat.current/100,pat_prev_cr:f.pat.prior/100,sales_yoy_pct:f.sales.yoy,pat_yoy_pct:f.pat.yoy,
    ocf_annual_cr:f.annual.ocf/100,pat_annual_cr:f.annual.pat/100,eps_yoy_pct:43.8,opm_pct:16.57,opm_prev_pct:16.52};
  for(const patch of [{},exact,{...exact,guidance_raised:true}]){
    const {card}=gradeIndiaRowExplained({...baseline,...patch});
    assert.deepEqual([card?.tier,card?.fund_composite,card?.caveat_tags],['MIXED',67,['ocf divergence']]);
  }
});

test('same-day lookalikes, different periods, bases, missing source dates and restatements never inherit the correction',()=>{
  for(const patch of [{quarter:'Q1 FY27'},{quarter:'H1 FY27'},{ticker:'MACPOWER2'},{filing_date:null},
    {filing_date:'2026-10-27'},{market:'US'},{basis:'consolidated'},{sales_curr_cr:121},{sales_yoy_pct:43}]){
    const r=mac(patch);
    assert.equal(r.salesEvidence,undefined);
    assert.equal(withBookPrecision(book(r)).rows[0].salesEvidence,undefined);
  }
  assert.ok(mac({basis:'standalone'}).salesEvidence);
  const stale={...mac({ticker:'OTHER'}),t:input.ticker};
  const corrected=withBookPrecision(book(stale));
  assert.equal(stale.sg,39.5);
  assert.equal(corrected.rows[0].sg,40.4);
  assert.equal(withBookPrecision(corrected),corrected);
});

test('MACPOWER annual guidance conflicts and analyst estimates earn no credit, deceleration is assessed',()=>{
  const row=mac(),{day,source}=row.salesEvidence!.guidance;
  const ledger=reviewedLedger(row.t,row.fd,row.q);
  assert.deepEqual(ledger.pending.map(x=>[x.page,x.period]),[[11,'FY27'],[4,'FY27']]);
  const call=reviewCall(row,'IN',[{kind:'TRANSCRIPT',day,url:source,rows:[],voice:verifiedEvidence(row.t,day,source)?.voice}],[],[],ledger);
  assert.deepEqual([call.prev,call.now,call.delta],[56.1,40.4,-15.7]);
  assert.deepEqual([call.parts[0].points,call.parts[0].available],[0,20]);
  assert.equal(call.parts[1].available,0);
  assert.equal(call.parts[4].available,0);
  assert.deepEqual([call.earned,call.coverage],[17,41]);
  assert.match(call.guide??'',/conflicting.*35%.*30%/);
  const notes=reviewedNotes(row.t,day,source)!;
  assert.ok(notes.points.some(p=>/analyst/.test(p.body)&&p.page===6));
  const signals=reviewedSignals(row.t,day,source)!;
  for(const id of [0,4,10,11])assert.equal(signals.find(x=>x.id===id)?.state,'plan');
  assert.equal(signals.some(x=>x.why.includes('95%')),false);
});

const table:StoredSales={ticker:'OTHER',basis:'standalone',headers:['Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],
  sales:[61,86,86,100,95,120]};
const other=mac({ticker:'OTHER',basis:'standalone'});
test('sparse graded series recovers the previous quarter from month labels, including year boundaries',()=>{
  const result=datedPreviousGrowth(other,table);
  assert.equal(result?.prevSalesYoy,55.7);
  assert.equal(result?.prevSalesSource,'https://www.screener.in/company/OTHER/#quarters');
  assert.equal(reviewCall({...other,...result},'IN',[]).delta,-16.2);
  assert.deepEqual(other.sq,input.quarters_sales);
  assert.equal(needsSalesHistory({...other,...result}),false);
  assert.equal(needsSalesHistory({...other,sq:table.sales!}),false);
  const q1={...other,q:'Q1 FY27',fd:'2026-07-26'};
  const h=['Mar 2025','Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'];
  assert.equal(datedPreviousGrowth(q1,{...table,headers:h,sales:[...table.sales!,123]})?.prevSalesYoy,55.7);
});
test('date gaps, invalid units, half-year tables and mismatched reporting bases cannot invent growth',()=>{
  for(const patch of [{ticker:'OTHER2'},{basis:'consolidated'},{basis:null},{headers:['Jun 2025','Sep 2026']},
    {headers:['Mar 2025',...table.headers!.slice(1)]},{headers:['Jun 2025','Sep 2025','Jun 2025',...table.headers!.slice(3)]},
    {sales:[0,86,86,100,95,120]},{sales:[61,89,86,100,95,120]},{sales:[61,86,86,100,98,120]},{sales:[61,86,86,100,95,12000]}]){
    assert.equal(datedPreviousGrowth(other,{...table,...patch}),undefined);
  }
  for(const patch of [{fd:'2026-09-10'},{fd:'2027-03-01'},{q:'H1 FY27'},{q:null},{reportedSales:119},{salesEvidence:mac().salesEvidence,prevSalesYoy:56.1}]){
    assert.equal(datedPreviousGrowth({...other,...patch},table),undefined);
  }
});

test('operating guidance from the same filing survives old snapshots without displacing a cut or awarding delivery',()=>{
  for(const [ticker,date,direction] of [['STLTECH','2026-10-23','raised'],['SATIN','2026-10-28',null]] as const){
    const row=mac({ticker,filing_date:date});
    const old={...other,t:ticker,fd:date};
    const updated=withBookPrecision(book(old));
    assert.deepEqual(updated.rows[0].guidanceSource,row.guidanceSource);
    assert.ok(row.guidanceSource?.startsWith('https://'));
    assert.equal(row.gd,direction);
    assert.equal(withBookPrecision(updated),updated);
    const call=reviewCall(row,'IN',[]);
    assert.equal(call.parts[1].available,0);
    assert.equal(call.parts[4].available,0);
    for(const patch of [{quarter:'Q3 FY27'},{filing_date:'2027-01-17'},{market:'US'},{guidance_status:'cut'}]){
      assert.equal(mac({ticker,filing_date:date,...patch}).guidanceSource,undefined);
    }
  }
});

test('BAHETI disclosed six months. Keep the FY28 outlook separate from quarterly acceleration and delivery',()=>{
 const row=rowFromIndia({ticker:'BAHETI',quarter:'Q2 FY27',filing_date:'2026-11-02',sales_yoy_pct:67.6,net_profit_yoy_pct:111.1},'STRONG','2026-11-02')!;
 assert.deepEqual([row.q,row.sg,row.pg],['H1 FY27',67.7,105.8]);
 const url=row.guidanceSource!.split('#')[0],day='2026-11-07';
 const source=verifiedEvidence(row.t,day,url)!;
 assert.equal(reviewedNotes(row.t,day,url)?.points.length,6);
 assert.ok(source.scan.entries.length>0);
 const a=reviewCall({...row,sq:[1,2,3,4,5,6]},'IN',[{url,day,kind:'TRANSCRIPT',rows:[],voice:source.voice}]);
 assert.deepEqual([a.call,a.prev,a.delta,a.parts[0].available,a.parts[4].available],[day,null,null,0,0]);
 assert.equal(a.parts[1].points,9);
 assert.match(a.guide!,/FY28/);
});

test('exchange suffixes use the exact company page and still require an agreeing filing and basis',()=>{
 for(const t of ['OTHER-BE','OTHER-SM','OTHER.NS','OTHER.BO']){
  const r={...other,t};
  assert.equal(datedPreviousGrowth(r,table)?.prevSalesYoy,55.7);
  assert.equal(datedPreviousGrowth(r,table)?.prevSalesSource,'https://www.screener.in/company/OTHER/#quarters');
  assert.equal(datedPreviousGrowth({...r,reportedSales:99},table),undefined);
  assert.equal(datedPreviousGrowth(r,{...table,basis:'consolidated'}),undefined);
 }
 for(const t of ['OTHER2-BE','OTHER-ABC','OTHER.NY','COMPANY']){
  assert.equal(datedPreviousGrowth({...other,t},table),undefined);
 }
});

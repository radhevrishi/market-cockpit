import {test} from 'node:test';
import assert from 'node:assert/strict';
import {annualRecords} from '../guidance-board/annual';
import {operatingHistory,summarizeDelivery} from '../guidance-board/delivery';
import {datedSeries} from '../guidance-board/delivery-server';
import {matchIndiaResults} from '../guidance-board/india-results';
import {researchFor} from '../guidance-board/research';
import type {GbRow} from '../guidance-board/types';
import type {ScreenRow} from '../screener/types';
import type {BookRow} from '../results-book';

const today='2027-01-02',t='SMARTWORKS';
const table=()=>({headers:['Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],rows:{
  Sales:[379,425,472,520,546,591],'Operating Profit':[241,270,306,338,346,378],
  'Net Profit':[-4,-3,1,17,13,26],'EPS in Rs':[-0.41,-0.27,0.11,1.45,1.15,2.24]}});
const stock={t,q:'Sep 2026',epsQYoY:null,revQYoY:39.1} as ScreenRow;
function example(raw=table()){
  const source=annualRecords([],today,'').find(r=>r.t===t)!;
  const delivery=summarizeDelivery([],today);
  delivery.history=operatingHistory({ticker:t,market:'IN',scope:'consolidated',fyEndMonth:3,years:null,asOf:'2026-12-30',
    source:'Screener.in',url:'https://www.screener.in/company/SMARTWORKS/consolidated/',quarters:datedSeries(raw)},today);
  const book={t,c:'Smartworks Coworking Spaces Ltd',d:source.d,fd:source.d,q:'Q2 FY27',
    url:'https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=SMARTWORKS',salesBasis:'consolidated',
    cadence:'unverified',reportedEnd:'2026-09-30',sg:39.1,pg:null,eg:null,om:64,omp:64,opmChange:0.4,fin:false,
    reportedSales:591,reportedPat:26,reportedEps:2.24,priorSales:425,priorPat:-3} as BookRow;
  const reportedResult=matchIndiaResults([source],[book],today,new Map([[t,delivery]])).get(source.id);
  // Controlled earlier-history and price inputs isolate the 50-point evidence threshold.
  return {...source,head:0,delivery,reportedResult,cred:{raised:1,cut:0,repeated:0},
    px:{pre:100,last:104,lastD:today,react:2}} as GbRow;
}
const assess=(r:GbRow,s=stock)=>researchFor(r,s,today,null);
const earnings=(r:GbRow,s=stock)=>assess(r,s).parts.find(x=>x.name==='Earnings')!;
test('SMARTWORKS two successive loss-to-profit quarters support a single partial Earnings factor, never a YoY rate',()=>{
  const r=example(),a=assess(r),e=earnings(r);
  assert.equal(e.points,5);assert.equal(e.max,10);
  assert.match(e.why,/Sep 2025 → Sep 2026/);assert.match(e.why,/−₹0.27 → ₹2.24/);assert.match(e.why,/−₹3 Cr → ₹26 Cr/);
  assert.doesNotMatch(e.why,/%/);assert.equal(a.eps,null);assert.equal(a.momentum,false);
  assert.equal(a.known,55);assert.equal(a.confidence,'Low');assert.equal(a.score,46);
  for(const name of ['Delivery','Visibility','Margin'])assert.equal(a.parts.find(x=>x.name===name)?.points,null);
  assert.equal(assess({...r,px:null,cred:{...r.cred,raised:0}}).score,null);
  const missing=assess({...r,reportedResult:undefined});assert.equal(missing.known,45);assert.equal(missing.score,null);
  const old=assess({...r,reportedResult:{...r.reportedResult!,retained:true}});
  assert.equal(old.known,45);assert.equal(old.score,null);
  assert.equal(old.parts.find(p=>p.name==='Earnings')?.points,null);
});
test('Turnaround needs aligned dates, reported figures, scope, consistent listing and period',()=>{
  const changes:Array<(r:GbRow)=>void>=[
    r=>r.m='US',r=>r.fl=['one-off'],r=>r.fl=['deal'],r=>r.ch[0].scope='standalone',r=>r.ch[0].scope='segment',
    r=>r.delivery!.history!.asOf='2027-01-03',r=>r.delivery!.history!.asOf='2026-10-29',
    r=>r.delivery!.history!.url='https://www.screener.in/company/OTHER/consolidated/',
    r=>r.reportedResult!.period='H1 FY27',r=>r.reportedResult!.basis='standalone',r=>r.reportedResult!.filed='2026-11-02',
    r=>r.reportedResult!.patCr=43,r=>r.reportedResult!.priorPatCr=-4,r=>r.reportedResult!.epsRs=null,
    r=>r.reportedResult!.salesCr=593,r=>r.reportedResult!.eps=20,r=>r.reportedResult!.pat=136,
    r=>r.delivery!.history!.rows.splice(2,1),r=>r.delivery!.history!.rows[1].end--,
    r=>r.delivery!.history!.rows[4].eps=0,r=>r.delivery!.history!.rows[4].pat=-1,
    r=>r.delivery!.history!.rows[1].eps=0,r=>r.delivery!.history!.rows[0].pat=1,
    r=>r.delivery!.history!.rows[0].eps=NaN,
  ];
  for(const change of changes){const r=example();change(r);assert.equal(earnings(r).points,null,String(change));}
  assert.equal(earnings(example(),{...stock,t:'OTHER'}).points,null);
  assert.equal(earnings(example(),{...stock,q:'Dec 2026'}).points,null);
});
test('Malformed or duplicate table columns cannot earn credit. Existing growth keeps its original factor',()=>{
  const short=table();short.rows['EPS in Rs'].pop();
  const dup=table();Object.assign(dup.rows,{'EPS IN RS':dup.rows['EPS in Rs']});
  const typo=table();typo.headers[1]='Jun 2025';
  for(const raw of [short,dup,typo])assert.equal(earnings(example(raw)).points,null);
  for(const [epsQYoY,expected] of [[30,10],[10,4],[0,0],[-5,0]]){
    const a=assess(example(),{...stock,epsQYoY});
    assert.equal(a.parts.filter(p=>p.name==='Earnings').length,1);assert.equal(a.parts.find(p=>p.name==='Earnings')?.points,expected);
    assert.equal(a.known,55);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {observe,indiaComparisons} from '../india-call-consensus';
import {rotateIssuers} from '../india-call-snapshots';
import {gaps,rubric} from '../call-coverage';
import {reviewCall,weights,revision} from '../call-review';
import type {BookRow} from '../results-book';

const row={t:'TEST',fd:'2026-11-02',q:'Q2 FY27',reportedEps:3,reportedSales:110,salesBasis:'consolidated',sg:15,prevSalesYoy:10} as BookRow;
const value=(raw:number)=>({avg:{raw},numberOfAnalysts:{raw:3}});
const source={price:{symbol:'TEST.NS',exchange:'NSI',currency:'INR'},financialData:{financialCurrency:'INR'},
 earningsTrend:{trend:[
 {period:'0q',endDate:'2026-09-30',revenueEstimate:value(1e9)},
 {period:'+1y',endDate:'2028-03-31',revenueEstimate:value(9e9),earningsEstimate:value(12)}]},
 earningsHistory:{history:[{quarter:{fmt:'2026-09-30'},epsEstimate:{raw:2.5},epsActual:{raw:3}}]}};
const pre=observe('TEST','2026-10-27',{...source,earningsHistory:null})!;
const after=observe('TEST','2026-11-04',source,pre)!;
const today='2026-11-05';
test('the 41-point case explains exactly 59 omitted points, never counting missing as a miss',()=>{
 const call=reviewCall(row,'IN',[{kind:'TRANSCRIPT',url:'https://example.org/call.pdf',day:row.fd,rows:[],voice:{
   analysts:{praise:0,concern:0,quote:'what changed?'},
   management:{quote:'We sold 200 units',facts:1,confidence:1,risks:0}}}]);
 assert.equal(call.coverage,41);
 assert.deepEqual(call.parts.flatMap(gaps).map(x=>x.points),[10,5,7,13,7,7,10]);
 assert.deepEqual(weights.map((_,i)=>Object.values(rubric).reduce((n,[j,x])=>n+(j===i?x:0),0)),weights);
 assert.match(gaps({available:13,assessed:['questions','salesRevision']},2)[0].label,/EPS/);
});
test('NSE crore conversion, EPS reconciliation and fiscal revision match exactly one period',()=>{
 const m=indiaComparisons(row,after,today)!;
 assert.equal(Math.round(m.print.sales!),10);
 assert.equal(Math.round(m.print.eps!),20);
 assert.equal(revision(m.annual,row.fd)?.end,'2028-03-31');
 const r=reviewCall({...row,callPrint:m.print},'IN',[],m.annual);
 assert.equal(r.coverage,46);
 assert.equal(r.parts[1].available,12);
 assert.equal(r.parts[2].available,14);
});
test('wrong listing, currency, dates, period, accounting basis and post-print-only series cannot fill gaps',()=>{
 for(const patch of [{symbol:'OTHER.NS'},{exchange:'BSE'},{currency:'USD'}])
  assert.equal(observe('TEST',today,{...source,price:{...source.price,...patch}}),undefined);
 assert.equal(observe('TEST',today,{...source,financialData:null}),undefined);
 assert.equal(indiaComparisons({...row,t:'DIFFERENT'},after,today),undefined);
 assert.equal(indiaComparisons({...row,q:'H1 FY27'},after,today),undefined);
 for(const patch of [{salesBasis:'standalone' as const},{fin:true},{q:'Q1 FY27'}])
  assert.deepEqual(indiaComparisons({...row,...patch},after,today)?.print??{},{});
 assert.equal(indiaComparisons({...row,reportedEps:3.01},after,today)?.print.eps,undefined);
 for(const date of [row.fd,'2026-11-04','2026-09-01']){
  const hit=indiaComparisons(row,observe('TEST',date,source)!,today)!;
  assert.equal(hit.print.sales,undefined);
  assert.equal(revision(hit.annual,row.fd),undefined);
 }
});
test('bounded rotation resumes after delisting, deduplicates and wraps',()=>{
 const names=['Z','A','TEST.NS','A','00000','A&B'];
 assert.deepEqual(rotateIssuers(names,'B',2),['Z','A']);
 assert.deepEqual(rotateIssuers(names,'Z',10),['A','A&B','Z']);
});
test('conflicting duplicate fiscal estimates are rejected and a valid later horizon is retained',()=>{
 const mixed={...source,earningsTrend:{trend:[...source.earningsTrend.trend,
  {...source.earningsTrend.trend[1],period:'0y',earningsEstimate:value(8)}]}};
 assert.equal(observe('TEST',today,mixed)?.observations.length,1);
 const trail=after.observations.filter(x=>x.end==='2028-03-31');
 const m=revision([{...trail[0],end:'2027-03-31'},...trail],row.fd);
 assert.equal(m?.end,'2028-03-31');
 assert.equal(revision([...trail,{...trail[1],eps:22}],row.fd),undefined);
});

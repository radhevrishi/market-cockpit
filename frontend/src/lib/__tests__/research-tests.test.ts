import test from 'node:test';
import assert from 'node:assert/strict';
import {eventTiming,operatingBridge,profitRun,reverseCase,initialModel} from '../research-tests';
import type {ListItem} from '../results-book';
import type {Bet} from '../bets';
const r:ListItem={t:'TEST',c:'Test',ph:'HOLD',tier:'STRONG',pts:75,q:'Q2 FY27',fd:'2026-10-19',sg:20,pg:15,om:11,omp:10};
function approx(value:number,expected:number){assert.ok(Math.abs(value-expected)<1e-8)}
test('normalize prior sales to 100 and isolate growth due to reported margin expansion',()=>{
 const x=operatingBridge(r,3)!;
 // 10 on sales of 100 to 13.2 on 120. Stressed 8% margin produces 9.6.
 approx(x.growth,32);approx(x.mix,12);approx(x.stressed,-4);approx(x.limit,100/12);
 assert.ok(x.fragile);
 assert.ok(operatingBridge({...r,sg:-20})?.divergence);
 for(const invalid of [{sg:NaN},{fin:true},{omp:0},{opmChange:4},{om:undefined},{sg:-100}]){
  assert.equal(operatingBridge({...r,...invalid}),null);
 }
});
test('profit run counts only actual and contiguous comparable quarter pairs',()=>{
 const pq=[5,4,3,2,6,5,4,3];
 assert.equal(profitRun({...r,pq}),4);
 assert.equal(profitRun({...r,pq:[5,null,3,2,6,5,4,3]}),2);
 assert.equal(profitRun({...r,pq,turn:'profit'}),null);
 assert.equal(profitRun({...r,pq,q:'H1 FY27'}),null);
 assert.equal(profitRun({...r,pq,pg:-10}),null);
});
test('flat years and issuance apply across the correct intervals without double counting',()=>{
 const b={fig:{pe:40,g5:25},quality:{roe:20}} as Bet;
 const model={...initialModel,target:2,years:3,delay:1,ceiling:20,dilution:10};
 const v=reverseCase(b,model)!;
 approx(v.scenario!,1.5625*0.5/1.331);approx(v.floor,.5/1.331);
 approx(v.required,(Math.sqrt(4*1.331)-1)*100);approx(v.retention!,v.required*5);
 approx(v.maxEntryPE!,20*1.5625/1.331/2);
 assert.equal(v.meets,false);
 assert.equal(reverseCase(b,{...model,delay:3}),null);
 assert.equal(reverseCase(b,{...model,ceiling:80})?.exit,40);
 assert.equal(reverseCase({...b,fig:{...b.fig,g5:null}},model)?.meets,null);
 assert.equal(reverseCase({...b,fig:{...b.fig,pe:-2}},model),null);
});
test('event timing requires a complete post-event quarter, not simply a later filing',()=>{
 assert.equal(eventTiming('IN','2026-06-30',r),'Full quarter after');
 assert.equal(eventTiming('IN','2026-07-01',r),'Same quarter');
 assert.equal(eventTiming('IN','2026-10-01',r),'Before event');
 assert.equal(eventTiming('IN','2026-02-29',r),'Check dates');
 assert.equal(eventTiming('IN','2026-07-31',{...r,q:'H1 FY27'}),'Check period');
 assert.equal(eventTiming('US','2026-07-31',r),'Check fiscal year');
 assert.equal(eventTiming('IN','2026-12-31',{...r,q:'Q4 FY2027',fd:'2027-05-01'}),'Full quarter after');
});

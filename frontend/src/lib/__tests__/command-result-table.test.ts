import {test} from 'node:test';
import assert from 'node:assert/strict';
import {change,tablePrice,pattern,compareValues,volumeDate,validView,quoteState,hiddenSort} from '../command-center/result-table';

test('quotes and returns protect precision and never invent a zero',()=>{
 for(const bad of [NaN,Infinity,null,undefined,'0']){
  assert.equal(tablePrice(bad,'IN'),'—');
  assert.equal(change(bad),'—');
 }
 assert.equal(tablePrice(23390,'IN'),'₹23,390.00');
 assert.equal(tablePrice(652.4,'IN'),'₹652.40');
 assert.equal(tablePrice(0,'US'),'—');
 assert.equal(tablePrice(1234.5,'US'),'$1,234.50');
 assert.equal(change(-0),'0.0%');
 assert.equal(change(-0.02),'−0.02%');
 assert.equal(change(-0.002),'−0.002%');
 assert.equal(change(5.23),'+5.2%');
});
test('breakouts and pattern quality are independent',()=>{
 assert.deepEqual(pattern(34,null,1),{base:'No VCP',breakout:'Breakout 1 session ago'});
 assert.deepEqual(pattern(83,3,null),{base:'3 pulls',breakout:''});
 assert.equal(volumeDate('2026-12-29'),'29 Dec');
 assert.equal(quoteState(true,true,false),'Closed');
 assert.equal(quoteState(true,false,true),'Delayed');
 assert.equal(quoteState(false,true,true),'Snapshot');
 assert.equal(quoteState(true,true,true),'Recent');
});
test('missing scores last both ways and saved column visibility',()=>{
 for(const d of [1,-1]){
  const a=[null,NaN,0,-1,Infinity,12].sort((a,b)=>compareValues(a,b,d));
  assert.deepEqual(a.slice(0,3),d===1?[-1,0,12]:[12,0,-1]);
 }
 assert.equal(validView('Other'),false);
 assert.equal(hiddenSort('Quality','ctrS'),true);
 assert.equal(hiddenSort('Momentum','group'),false);
 assert.equal(hiddenSort('All','cp3'),false);
});

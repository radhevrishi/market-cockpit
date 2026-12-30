import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aboveBothEMA,quarterlySales,salesPass} from '../command-center/sales-growth';
test('sales gate uses strict percentage points, excluding invalid and missing inputs',()=>{
 for(const v of [20,19.999,0.21,-300,null,undefined,NaN,Infinity,-Infinity,'24',true])assert.equal(salesPass(v),false);
 assert.equal(salesPass(20.001),true);
});
test('quarterly YoY preserves screen order and stage counts and ignores annual growth',()=>{
 const rows=[{q:20,annual:90,stage:3},{q:25,annual:0,stage:1},{q:null,annual:100,stage:2},{q:41,annual:4,stage:3}];
 const {matches,missing}=quarterlySales(rows,x=>x.q);
 assert.equal(missing,1);
 assert.deepEqual(matches,[rows[1],rows[3]]);
 assert.deepEqual([3,2,1].map(s=>matches.filter(x=>x.stage===s).length),[1,0,1]);
 assert.equal(rows.length,4);
 assert.equal(quarterlySales([],()=>null).matches.length,0);
});
test('both daily EMAs must be present and strictly below price in either order',()=>{
 const row={px:100,ema50:95,ema200:90,sma200:88,sma50:87};
 assert.ok(aboveBothEMA(row));
 assert.ok(aboveBothEMA({...row,ema200:99}));
 for(const key of ['px','ema50','ema200']){
  for(const v of [0,null,undefined,NaN,Infinity,-5,'98'])assert.equal(aboveBothEMA({...row,[key]:v}),false);
 }
 for(const v of [100,102]){
  assert.equal(aboveBothEMA({...row,ema50:v}),false);
  assert.equal(aboveBothEMA({...row,ema200:v}),false);
 }
 const rows=[{...row,q:20},{...row,q:21},{...row,q:45,ema50:105}];
 assert.deepEqual(quarterlySales(rows,r=>r.q).matches.filter(aboveBothEMA),[rows[1]]);
});

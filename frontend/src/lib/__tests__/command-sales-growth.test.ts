import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quarterlySales,salesPass} from '../command-center/sales-growth';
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

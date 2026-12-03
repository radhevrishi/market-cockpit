import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stockReview,filterStockReview} from '../market-leadership/stock-review';
import type {Leader,Emerging} from '../market-leadership/core';
const l=(t:string,state:Leader['state'],rs:number|null):Leader=>({t,n:t,ind:'Tech',runUp:80,dd:20,vs50:-2,vs200:null,sma50Rising:null,newHigh:false,newLow:null,rs,relM1:4,state,why:'observed'});
const e=(t:string):Emerging=>({t,n:t,ind:'Tech',rs:90,dd:5,relM1:8,vs50:2,stage:2,why:'emerging'});
test('unified table deduplicates lists, keeps held names without fabricating data',()=>{
 const rows=stockReview([l('ABC','BROKEN',60),l('XYZ','HEALTHY',90)],[e('abc'),e('NEW')],new Set(['abc','OLD']),new Map([['OLD',['Power']]]));
 assert.equal(rows.length,4);assert.equal(rows.find(r=>r.t==='ABC')?.state,'BROKEN');
 const old=rows.find(r=>r.t==='OLD')!;assert.equal(old.state,'UNASSESSED');assert.equal(old.rs,null);assert.equal(old.vs200,null);
 assert.deepEqual(filterStockReview(rows,'held','','priority').map(r=>r.t),['ABC','OLD']);
 assert.deepEqual(filterStockReview(rows,'all','power','priority').map(r=>r.t),['OLD']);
 assert.deepEqual(filterStockReview(rows,'emerging','','priority').map(r=>r.t),['NEW']);
 assert.deepEqual(filterStockReview(rows,'risk','','priority').map(r=>r.t),['ABC']);
 assert.equal(filterStockReview(rows,'all','','rs').at(-1)?.t,'OLD');
});

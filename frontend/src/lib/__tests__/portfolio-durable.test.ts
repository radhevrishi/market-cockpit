import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePortfolioState,requirePortfolioRevision,PortfolioConflict,savePortfolioState} from '../portfolio-durable';
test('legacy holdings remain visible and version starts at zero',()=>{
 const x=decodePortfolioState(['SYNTH']);
 assert.equal(x.exists,true);assert.equal(x.version,0);assert.equal(x.holdings[0].symbol,'SYNTH');
 assert.equal(decodePortfolioState(null).exists,false);
 assert.equal(decodePortfolioState({holdings:[],updatedAt:'2026-12-04'}).exists,true);
 assert.throws(()=>decodePortfolioState({holdings:null}),/Invalid/);
});
test('full replacement requires exact revision; stale or missing revisions fail closed',()=>{
 for(const expected of [undefined,null,0,3,'4',NaN])assert.throws(()=>requirePortfolioRevision(4,expected,true),PortfolioConflict);
 assert.doesNotThrow(()=>requirePortfolioRevision(4,4,true));
 assert.doesNotThrow(()=>requirePortfolioRevision(4,undefined,false));
 assert.throws(()=>requirePortfolioRevision(4,3,false),PortfolioConflict);
});

import {previewBrokerSnapshot,confirmBrokerSnapshot} from '../broker-snapshot';
import type {kvSetVersioned} from '../kv';
test('broker confirmation persists holdings and cursor together; stale revision cannot overwrite a concurrent edit',async()=>{
 const now=Date.parse('2026-12-04T10:00:00Z');
 const at='2026-12-04T10:00:00Z';
 const csv='symbol,exchange,quantity,average_price,as_of\nSYNTH,NSE,12,100,'+at;
 const original={symbol:'SYNTH',entryPrice:90,quantity:8,weight:25,addedAt:at,notes:'keep'};
 const base=decodePortfolioState({holdings:[original],updatedAt:at});
 let current:any=null;
 let writes=0;
 const write=(async(_key:string,row:any,version:number)=>{
   if(current&&current.hash===row.hash)return {ok:true,unchanged:true,row:structuredClone(current)};
   if(version!==(current?.version??0))return {ok:false,unchanged:false,row:structuredClone(current)};
   current=structuredClone(row);writes++;return {ok:true,unchanged:false,row:structuredClone(current)};
 }) as typeof kvSetVersioned;
 const preview=previewBrokerSnapshot(base.holdings,csv,'test-account',base.version,null,now);
 assert.equal(writes,0);
 const next=confirmBrokerSnapshot(base.holdings,csv,'test-account',base.version,null,preview,now);
 assert.equal(next.apply,true);
 const applied=await savePortfolioState('synthetic-only',base,next.holdings,at,next.cursor,write);
 assert.equal(applied.version,1);assert.equal(applied.holdings[0].quantity,12);assert.equal(applied.holdings[0].notes,'keep');
 assert.deepEqual(applied.snapshotCursor,next.cursor);assert.equal(writes,1);
 await assert.rejects(()=>savePortfolioState('synthetic-only',base,[original],at,undefined,write),PortfolioConflict);
 const edited=await savePortfolioState('synthetic-only',applied,[{...applied.holdings[0],quantity:15}],at,applied.snapshotCursor,write);
 const replay=previewBrokerSnapshot(edited.holdings,csv,'test-account',edited.version,edited.snapshotCursor!,now);
 const result=confirmBrokerSnapshot(edited.holdings,csv,'test-account',edited.version,edited.snapshotCursor!,replay,now);
 assert.equal(result.apply,false);assert.equal(result.holdings[0].quantity,15);assert.equal(writes,2);
});

import {normalizePortfolioReplacement,InvalidPortfolioReplacement} from '../portfolio-durable';
test('valid full replacements retain canonical tickers, exact quantities, notes and zero-valued legacy positions',()=>{
 const at='2026-12-04T10:00:00Z';
 const rows=[{symbol:' synth&co ',entryPrice:'125.25',quantity:12,weight:'5',addedAt:at,notes:'keep'},{symbol:'LEGACY',quantity:0,entryPrice:0}];
 assert.deepEqual(normalizePortfolioReplacement(rows,at),[{symbol:'SYNTH&CO',entryPrice:125.25,quantity:12,weight:5,addedAt:at,notes:'keep'},{symbol:'LEGACY',entryPrice:0,quantity:0,weight:0,addedAt:at,notes:''}]);
 assert.deepEqual(normalizePortfolioReplacement([],at),[]);
 assert.equal(rows[0].symbol,' synth&co ');
});
test('malformed full replacements reject the whole request instead of silently dropping a row',()=>{
 const valid={symbol:'SYNTH',entryPrice:10,quantity:12,weight:5};
 for(const bad of [null,{}, {symbol:'INVALID.X'},{symbol:' synth '},{symbol:123},{symbol:'OTHER',quantity:-1},{symbol:'OTHER',entryPrice:'garbage'},{symbol:'OTHER',weight:Infinity},{symbol:'OTHER',quantity:false}]){
  assert.throws(()=>normalizePortfolioReplacement([valid,bad]),InvalidPortfolioReplacement);
 }
 assert.throws(()=>normalizePortfolioReplacement(null),InvalidPortfolioReplacement);
});

import {finalizePortfolioMutation} from '../portfolio-durable';
test('manual mutation finalization rejects invalid values and overflow without mutating input',()=>{
 const at='2026-12-04T10:00:00Z';
 const a={symbol:'SYNTH',entryPrice:10,quantity:2,weight:0,addedAt:at};
 const b={symbol:'OTHER',entryPrice:30,quantity:2,weight:0,addedAt:at};
 assert.deepEqual(finalizePortfolioMutation([a,b],at).map(h=>h.weight),[25,75]);
 assert.equal(a.weight,0);
 for(const bad of [{...a,quantity:-1},{...a,entryPrice:'bad'},{...a,entryPrice:Number.MAX_VALUE,quantity:2},{...a,weight:NaN}]){
  assert.throws(()=>finalizePortfolioMutation([bad],at),InvalidPortfolioReplacement);
 }
 assert.throws(()=>finalizePortfolioMutation([{...a,entryPrice:Number.MAX_VALUE,quantity:1},{...b,entryPrice:Number.MAX_VALUE,quantity:1}],at),InvalidPortfolioReplacement);
 assert.equal(finalizePortfolioMutation([{...a,weight:15},b],at)[0].weight,15);
});

test('shared persistence rejects invalid holdings before any write and refuses inconsistent acknowledgements',async()=>{
 const at='2026-12-04T10:00:00Z';
 const base=decodePortfolioState(null);
 const good={symbol:'SYNTH',entryPrice:10,quantity:2,weight:0,addedAt:at};
 let writes=0;
 const write=(async(_key:string,row:any)=>{writes++;return {ok:true,unchanged:false,row:structuredClone(row)}}) as typeof kvSetVersioned;
 await assert.rejects(()=>savePortfolioState('synthetic-only',base,[{...good,quantity:-1}],at,undefined,write),InvalidPortfolioReplacement);
 await assert.rejects(()=>savePortfolioState('synthetic-only',base,[{...good,entryPrice:Number.MAX_VALUE}],at,undefined,write),InvalidPortfolioReplacement);
 assert.equal(writes,0);
 const saved=await savePortfolioState('synthetic-only',base,[good],at,undefined,write);
 assert.equal(saved.version,1);assert.deepEqual(saved.holdings,[good]);
 for(const alter of [(r:any)=>({...r,hash:'wrong'}),(r:any)=>({...r,version:2}),(r:any)=>({...r,holdings:[{...good,quantity:99}]})]){
  const inconsistent=(async(_key:string,row:any)=>({ok:true,unchanged:false,row:alter(row)})) as typeof kvSetVersioned;
  await assert.rejects(()=>savePortfolioState('synthetic-only',base,[good],at,undefined,inconsistent),/acknowledgement/);
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {openLedgerCache,type LedgerProjection} from '../call-ledger-cache';
import {manifestCall} from '../call-discovery';

const day='2026-10-12',ticker='ABC',url='https://nsearchives.nseindia.in/corporate/DOC.pdf';
const projection={calls:[manifestCall({ticker,day,url},day)!],items:[{day,url,text:'Volume growth of 10%'}]};
const empty={calls:[],items:[]};
function fixture(){
 const cache=new Map<string,string>(),reads:number[]=[],writes:number[]=[];
 const source=new Map(['ABC','XYZ'].map(t=>['evidence:ledger:v1:'+t,'version-'+t]));
 const query=async (sql:string,params:unknown[])=>{
  if(sql.startsWith('SELECT')){
   const keys=params[0] as string[];
   reads.push(keys.length);
   return [...keys].reverse().flatMap(k=>source.has(k)?[{k,stamp:source.get(k)!,value:cache.get(k)??null}]:[]);
  }
  const [,keys,versions,bodies]=params as [string,string[],string[],string[]];
  writes.push(keys.length);
  keys.forEach((k,i)=>{if(source.get(k)===versions[i])cache.set(k,bodies[i])});
  return [];
 };
 const open=(today=day)=>openLedgerCache(['ABC','XYZ','ABC','NONE'],'IN',today,query);
 return {cache,source,open,query,reads,writes};
}
test('derived evidence stays in requested order; empty results are reusable, expired or changed sources and new dates are not',async()=>{
 const {cache,source,open}=fixture();
 const a=(await open())!;
 assert.deepEqual(a.ids,['ABC','XYZ']);
 a.remember('ABC',projection);a.remember('XYZ',empty);await a.flush();
 const b=(await open())!;
 assert.deepEqual(JSON.parse(JSON.stringify(b.hits.get('ABC'))),projection);
 assert.deepEqual(b.hits.get('XYZ'),empty);
 assert.equal((await open('2026-10-13'))!.hits.size,0);
 source.set('evidence:ledger:v1:ABC','changed');
 source.delete('evidence:ledger:v1:XYZ');
 const c=(await open())!;
 assert.deepEqual(c.ids,['ABC']);assert.equal(c.hits.size,0);
 c.remember('ABC',empty);source.set('evidence:ledger:v1:ABC','changed-again');await c.flush();
 assert.equal((await open())!.hits.size,0);
 cache.set('evidence:ledger:v1:ABC','bad-json');
 assert.equal((await open())!.hits.size,0);
});
test('cache never stores unrelated fields, private links, unsupported dates, wrong companies or oversized records',async()=>{
 const {cache,open}=fixture();
 const a=(await open())!;
 for(const bad of [
  {calls:[{...projection.calls[0],ticker:'XYZ'}],items:[]},
  {calls:[{...projection.calls[0],docId:'archive:ABC:wrong'}],items:[]},
  ...[url+'?token=private','https://mine.example/file.pdf','https://me:password@nsearchives.nseindia.in/private.pdf'].map(link=>({calls:[],items:[{url:link,text:'private',day}]})),
  {calls:[],items:[{url,text:'a'.repeat(50000),day}]},
  {calls:[],items:[{url,text:'wrong day',day:'2027-01-02'}]}
 ])a.remember('ABC',bad);
 await a.flush();
 assert.equal(cache.size,0);
 const extra={...projection,owner:'private',calls:[{...projection.calls[0],userNote:'private'}],items:[{...projection.items[0],raw:'private'}]};
 a.remember('ABC',extra);await a.flush();
 assert.equal(cache.size,1);assert.ok(![...cache.values()][0].includes('private'));
});
test('reads and writes remain bounded, and failures fall back to the original path',async()=>{
 const {query,reads,writes,source}=fixture();
 const ids=Array.from({length:610},(_,i)=>'COMPANY'+i);
 for(const id of ids)source.set('evidence:ledger:v1:'+id,'stamp');
 assert.equal(await openLedgerCache(['ABC'],'IN',day,query),null);
 assert.equal(await openLedgerCache(ids,'IN',day,async()=>{throw Error('offline')}),null);
 const a=(await openLedgerCache(ids,'IN',day,query))!;
 for(const id of ids)a.remember(id,empty as LedgerProjection);
 await a.flush();
 assert.deepEqual(reads,[256,256,98]);
 assert.equal(writes.length,10);
 assert.ok(writes.every(n=>n<=64));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {ledgers} from '../call-ledger-reader';
import type {CompanyLedger} from '../thesis/evidence-ledger';
import type {Commitment} from '../call-review';
import type {LedgerProjection} from '../call-ledger-cache';

const today='2026-12-31';
const url=(id:string)=>'https://nsearchives.nseindia.in/corporate/'+id+'.pdf';
const ledger=(ticker:string)=>({ticker,market:'IN',periods:{q:{documents:[{id:'a',kind:'TRANSCRIPT',label:'Earnings call transcript',date_iso:'2026-11-12',url:url(ticker)}],facts:[]}}} as unknown as CompanyLedger);
const book={market:'IN' as const,rows:Array.from({length:80},(_,i)=>({t:'CB'+i}))};
function fixture(){
 const cache=new Map<string,LedgerProjection>(),reads:string[][]=[];
 const open=async(ids:string[])=>({ids,hits:cache,remember:(id:string,data:LedgerProjection)=>{cache.set(id,data)},flush:async()=>{}});
 const read=async(keys:string[])=>{
  const batch=keys.map(k=>k.split(':').pop()!);
  reads.push(batch);
  return batch.map(ledger);
 };
 return {cache,reads,open,read};
}
test('interleaved cached and fresh company ledgers preserve order, evidence and batching',async()=>{
 const {cache,reads,open,read}=fixture();
 const warning=new Set<string>(),records=new Map<string,Commitment[]>();
 const cold=await ledgers(book,today,warning,records,{open,read});
 assert.equal(warning.size,0);
 assert.equal(cold.length,80);
 assert.deepEqual(reads.map(b=>b.length),[32,32,16]);
 assert.equal(cache.size,80);
 reads.length=0;
 const reused=await ledgers(book,today,warning,records,{open,read});
 assert.deepEqual(reused,cold);assert.equal(reads.length,0);
 const old={day:'2026-08-03',url:url('CB2'),text:'FY27 target'};
 cache.get('CB2')!.items=[old];
 for(let i=1;i<80;i+=2)cache.delete('CB'+i);
 const mixed=await ledgers(book,today,warning,records,{open,read});
 assert.deepEqual(reads.map(b=>b.length),[32,8]);
 assert.deepEqual(mixed,cold);
 assert.deepEqual([...records],[['CB2',[old]]]);
 assert.equal(warning.size,0);
});
test('failed cache metadata skips background work, single-company reads still go to source',async()=>{
 const {reads,read}=fixture(),open=async()=>null;
 assert.deepEqual(await ledgers(book,today,new Set(),undefined,{open,read,background:true}),[]);
 assert.equal(reads.length,0);
 const single=await ledgers({...book,rows:[{t:'TEST'}]},today,new Set(),undefined,{open,read});
 assert.equal(single[0]?.ticker,'TEST');
 assert.equal(reads.length,1);
});

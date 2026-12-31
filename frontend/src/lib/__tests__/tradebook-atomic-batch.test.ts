import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {withTradebookTransaction, lostCoverage, tradebookSignature} from '../tradebook/server';
import type { Trade } from '../tradebook/core';
function fixture(failAt?:string){
 const calls:string[]=[];
 const client={query:async(sql:string)=>{calls.push(sql);if(sql===failAt)throw Error('synthetic failure');return {rows:[]}},release:()=>{calls.push('release')}} as unknown as Pick<PoolClient,'query'|'release'>;
 return {client,calls};
}
const lock='SELECT pg_advisory_xact_lock(1231, 1)';
test('tradebook batch writes and metadata commit on one locked transaction',async()=>{
 const {client,calls}=fixture();
 const result=await withTradebookTransaction(client,async c=>{await c.query('synthetic trade insert');await c.query('synthetic metadata insert');return 3});
 assert.equal(result,3);
 assert.deepEqual(calls,['BEGIN',lock,'synthetic trade insert','synthetic metadata insert','COMMIT','release']);
});
test('failed tradebook metadata write rolls back and releases client',async()=>{
 const {client,calls}=fixture('synthetic metadata insert');
 await assert.rejects(()=>withTradebookTransaction(client,async c=>{await c.query('synthetic trade insert');await c.query('synthetic metadata insert')}),/synthetic failure/);
 assert.deepEqual(calls,['BEGIN',lock,'synthetic trade insert','synthetic metadata insert','ROLLBACK','release']);
});
test('failed commit is not reported as success',async()=>{
 const {client,calls}=fixture('COMMIT');
 await assert.rejects(()=>withTradebookTransaction(client,async()=>42),/synthetic failure/);
 assert.deepEqual(calls,['BEGIN',lock,'COMMIT','ROLLBACK','release']);
});


test('same-day refresh cannot replace a complete valuation with missing historical prices',()=>{
 const full={priceDate:'2025-03-31',priceCoverage:{incompleteSymbols:[],missingIndexDates:0}};
 const missing={...full,priceCoverage:{incompleteSymbols:['A'],missingIndexDates:0}};
 assert.equal(lostCoverage(full,missing),true);
 assert.equal(lostCoverage(full,{...full,priceCoverage:{incompleteSymbols:[],missingIndexDates:1}}),true);
 assert.equal(lostCoverage(missing,full),false);
 assert.equal(lostCoverage(full,full),false);
 assert.equal(lostCoverage(full,{...missing,priceDate:'2025-04-01'}),false);
});

test('same count and last day cannot hide changed executions or a newly eligible trade date',()=>{
 const first:Trade={key:'1',date:'2025-03-28',isin:'A',symbol:'A',exchange:'BSE',segment:'EQ',time:null,side:'buy',qty:1,price:200,orderId:'1',tradeId:'1'};
 const second={...first,key:'2',date:'2025-04-01'};
 const hash=tradebookSignature([first,second],'2025-03-31');
 assert.equal(hash,tradebookSignature([second,first],'2025-03-31'));
 assert.notEqual(hash,tradebookSignature([{...first,price:220},second],'2025-03-31'));
 assert.notEqual(hash,tradebookSignature([first,second],'2025-04-01'));
});

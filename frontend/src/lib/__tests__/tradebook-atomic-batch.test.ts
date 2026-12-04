import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {withTradebookTransaction} from '../tradebook/server';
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonDays, compareDays, selectResults } from '../result-season';
import type { ListItem } from '../results-book';
function sample(fd:string,total:number,top:number){
 return Array.from({length:total},(_,i)=>({fd,t:fd+i,c:'Sample',tier:i<Math.min(3,top)?'BLOCKBUSTER':i<top?'STRONG':'MIXED',ok:i===2?'fail':'pass',ph:'READY'} as ListItem))
}
test('volume and rate, no invented zero, one-day and weekend reports',()=>{
 const rows=sample('2026-11-09',30,12).concat(sample('2026-11-11',60,18));
 const days=seasonDays(rows);
 assert.equal(days.length,2);
 assert.equal(days[0].rate,40);
 assert.equal(days[1].rate,30);
 assert.match(compareDays(...[days[0],days[1]] as const),/6 more.*30.*60.*40%.*30%.*10 pp/);
 assert.equal(seasonDays(sample('2026-11-14',1,0))[0].rate,0);
 assert.equal(seasonDays(sample('2026-11-14',100,3).map((r,i)=>({...r,fd:new Date(Date.UTC(2026,1,i+1)).toISOString().slice(0,10)}))).length,100)
});
test('15 qualify, 12 visible with disjoint reasons, inspect preserves rejected rows',()=>{
 const rows=sample('2026-11-11',60,15);
 const opts={top:true,crit:true,rejected:(t:string)=>[rows[0].t,rows[1].t].includes(t),fresh:()=>true};
 const result=selectResults(rows,opts);
 assert.deepEqual(result.reasons,{'Other grade':45,Rejected:2,Criteria:1});
 assert.deepEqual(result.out,rows.slice(3,15));
 assert.equal(selectResults(rows,{...opts,inspect:true,top:false}).out.length,60);
 assert.equal(selectResults(rows,{...opts,query:rows[0].t}).out.length,1);
 assert.equal(selectResults(rows,{...opts,near:true,fresh:()=>false}).out.length,0);
});

import {readReceipt,receipt,receiptId,reviewChanges} from '../result-receipt';
test('explicit review is stable on replay but reopens for setup, guidance and same-quarter restatements',()=>{
 const row=sample('2026-11-09',1,1)[0];
 const saved=readReceipt(JSON.stringify(receipt({...row,sg:12},'2026-11-10','2026-11-11')))!;
 assert.notEqual(receiptId('IN',row.t),receiptId('US',row.t));
 assert.deepEqual(reviewChanges(saved,{...row,sg:12,px:99,sx:4}),[]);
 assert.deepEqual(reviewChanges(saved,{...row,sg:0,gd:'lowered',ph:'FADE'}),['Sales growth % 12 → 0','Guidance unavailable → lowered','Setup READY → FADE']);
 assert.deepEqual(reviewChanges(saved,{...row,sg:12,cash:0}),['Cash / profit × unavailable → 0']);
 assert.throws(()=>readReceipt('{"at":false}'));
});

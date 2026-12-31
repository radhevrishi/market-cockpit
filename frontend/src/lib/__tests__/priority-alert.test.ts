import test from 'node:test';
import assert from 'node:assert/strict';
import { deliverOnce, type DeliveryDeps } from '../alerts/delivery';
import type { AlertEvent,PriceAlert } from '../alerts/types';
import type { OutboxUpdate } from '../alerts/store';

test('retry respects current channels, pause and deletion without losing a fired one-shot',async()=>{
  let sends=0,updates:OutboxUpdate[]=[],attempts=1;
  let rules=['A','B','C','D'].map(id=>({id,status:'triggered',notify:{email:true}} as PriceAlert));
  const deps:DeliveryDeps={
    claim:async()=>['A','B','C','D'].map((_,id)=>({id,eventId:id,channel:'email',attempts})),
    events:async()=>['A','B','C','D'].map((alertId,id)=>({id,alertId,ticker:alertId,message:'Check '+alertId} as AlertEvent)),
    currentRules:async()=>rules,
    giveUpLost:async()=>0,nextDue:async()=>null,finish:async changes=>{updates=changes},
    adapters:{telegram:async()=>{throw Error('wrong channel')},push:async()=>{throw Error('wrong channel')},
      email:async m=>{sends++; if(attempts===1)return {state:'error'}; assert.match(m.text,/Check A/);assert.doesNotMatch(m.text,/Check [BCD]/);return {state:'sent'}}}
  };
  assert.equal((await deliverOnce(deps)).failed,4);
  attempts++;
  rules=rules.slice(0,3);
  rules[1].notify.email=false;
  rules[2].status='paused';
  const report=await deliverOnce(deps);
  assert.equal(report.skippedRows,3);
  assert.equal(report.sent,1);
  assert.equal(sends,2);
  assert.deepEqual(updates.find(x=>x.status==='skipped')?.ids,[1,2,3]);
  rules=[];
  assert.equal((await deliverOnce(deps)).skippedRows,4);
  assert.equal(sends,2);
});

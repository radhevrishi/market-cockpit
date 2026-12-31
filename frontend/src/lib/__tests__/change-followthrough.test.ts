import test from 'node:test';
import assert from 'node:assert/strict';
import { businessSupport, developments, facilityRead, orderRead } from '../transformational/investigation';
import { proofProgress } from '../ai-screeners/proof-progress';
import type { TgItem } from '../transformational/core';
import type { TgVerify } from '../transformational/verify';
import type { AsRow } from '../ai-screeners/core';

const order = {
  market:'IN',ticker:'ALPHA',id:'1',kind:'ORDERS',eventDate:'2026-04-04',sessionDate:'2026-04-05',
  headline:'Utility order',quote:'We won order no. A123 worth ₹5000 lakh for three years.',
  evidence:'official',sourceUrl:'https://example.test/a',orderToRevenuePct:38,
} as TgItem;
const partial = {...order,id:'2',eventDate:'2026-06-02',sessionDate:'2026-06-03',
  quote:'Order no. A123 partially cancelled. The revised amount is ₹38 crore.'};
test('explicit order numbers identify a later contradiction and retain all three sources',()=>{
  const repeats=[1,2,3].map(i=>({...order,id:String(i),sourceUrl:order.sourceUrl!+i}));
  const updates=developments([partial,...repeats]);
  assert.equal(updates.length,2);
  assert.equal(updates[0].items.length,3);
  assert.match(updates[0].review!,/Partial cancellation mentioned 2026-06-02/);
  assert.equal(updates[1].previous,order.eventDate);
  assert.equal(orderRead(partial).ratio,null);
  assert.equal(orderRead(partial).amount,null);
});
test('press, undated statements, other markets and distinct order numbers cannot supersede a filing',()=>{
  for (const fields of [{market:'US'},{evidence:'press'},{eventDate:null},{ticker:'BETA'},
    {quote:'Order no. A124 cancelled.'},{quote:'Order cancelled.'},{quote:'Order no. A123 and order no. A124 cancelled.'}]) {
    assert.ok(developments([order,{...partial,...fields} as TgItem]).every(e=>!e.review && !e.previous));
  }
  assert.equal(developments([{...order,quote:'Order no. A123 executed without delays.'}])[0].issue,null);
});
test('materiality requires explicit units and excludes ambiguous amounts',()=>{
  assert.deepEqual(orderRead(order),{amount:'₹50 Cr',ratio:38,duration:'for three years'});
  for(const quote of ['Order for ₹50','Order worth ₹50 Cr and ₹90 Cr','Bid for order worth ₹50 crore','Order book ₹500 crore']){
    assert.equal(orderRead({...order,quote}).ratio,null);
  }
  assert.equal(orderRead({...order,market:'US',quote:'Order of $1.2 billion'}).amount,'$1200M');
});
test('a proposed plant or pilot must not establish commissioning or utilisation',()=>{
  const planned=facilityRead('We plan to build 10 MW. The pilot commissioned 1 MW. Utilisation expected at 90%.');
  assert.equal(planned.commissioned,undefined);
  assert.equal(planned.utilisation,undefined);
  const known=facilityRead('Proposed 500 MW. Commissioned 200 MW. Utilisation 45%.');
  assert.equal(known.proposed,'Proposed 500 MW');
  assert.equal(known.commissioned,'Commissioned 200 MW');
  assert.equal(known.utilisation,'Utilisation 45%.');
});
test('demand story shared by three suppliers counts only the filing that was verified',()=>{
  const verified={...order,verify:{verdict:'ACCEPTED',quote:order.quote} as TgVerify};
  const items=[verified,verified,{...order,ticker:'BETA',quote:'Prototype in pilot'},{...verified,market:'US' as const,ticker:'GAMMA'}];
  assert.deepEqual(businessSupport(items,'IN',['GAMMA','BETA','ALPHA']),{seen:2,checked:['ALPHA'],flagged:[]});
});
test('current figures and undated repeats cannot advance a historic order or hide a later challenge',()=>{
  const e=(date:string|null,line:string)=>({date,line,family:'EVENT',tool:'Concall / presentation'});
  const row={m:'IN',t:'ALPHA',n:'Alpha',res:{TI:{stage:7,checks:[{id:'v-cash',state:'na',why:'unknown'}]}},
    evidence:[e('2026-04-23','Order partially cancelled.'),e(null,'We started deliveries.'),
      e('2026-04-01','We won a pilot order.'),e('2026-04-04','We secured an order.'),
      e('2026-04-05','We secured an order.'),e('2026-04-27','New facility delayed.')]} as AsRow;
  const read=proofProgress(row);
  assert.deepEqual(read.history.map(r=>r.day),['2026-04-04','2026-04-23','2026-04-27']);
  assert.equal(read.history[0].stage,5);
  assert.equal(read.first?.day,'2026-04-23');
  assert.equal(read.undated,1);
  assert.ok(read.financial.every(f=>!f.observed));
  assert.match(read.milestone,/updated filing/);
});

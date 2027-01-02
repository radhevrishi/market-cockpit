import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scanEarly,type ArchivedChange} from '../screener/early-change-server';
import {recoveredNotices} from '../screener/early-history';
import type {SnapshotData} from '../screener/snapshot-cache';

const day='2027-01-02';
const index={day,isins:{MUKKA:'INE0CG401037'},codes:{}};
const snapshot:SnapshotData={market:'IN',builtAt:day,meta:{},rows:[
  {t:'MUKKA',n:'Mukka Proteins Limited',mc:721.1,pxAt:day,'adv$':0.37},
] as SnapshotData['rows']};
const records=recoveredNotices(['MUKKA'],'2026-10-05',day,index).items;
const plant=records.find(r=>r.day?.startsWith('2026-10-09'))!;
const update=(text:string):ArchivedChange=>({...plant,day:'2026-12-28',url:'https://nsearchives.nseindia.in/corporate/MUKKA_update.pdf',text});
const replay=async(items:ArchivedChange[])=>{
  const result=await scanEarly(snapshot,new Date(day+'T11:00:00Z'),{archive:async()=>({items})});
  return result.rows[0];
};

test('unrelated notices leave both the subsidiary start and the warrant payment visible',async()=>{
  for(const s of [
    'Clarification on credit facility',
    'Amendment to bank loan facility',
    'Cancellation of credit facility',
    'Closure of the trading window for factory staff',
    'Trading window closure for plant personnel',
    'Cancellation of a customer order for a manufacturing unit in Vietnam',
  ]){
    const row=await replay([update(s),...records]);
    assert.deepEqual(row.evidence.map(e=>e.kind),['capacity','capital'],s);
    assert.equal(row.evidence[0].review?.subsidiary,true);
    assert.equal(row.research?.priority,false);
  }
});

test('an adverse operating notice still retires the capacity claim, including mixed disclosures',async()=>{
  for(const s of [
    'Closure of the Oman manufacturing facility',
    'Cancellation of commercial production at the new plant',
    'Plant operations suspended following a regulatory notice',
    'Clarification regarding commissioning of the Oman facility',
    'Trading window closure and shutdown of the plant',
    'Credit facility amended. Manufacturing facility closed and production halted.',
    'The manufacturing unit expansion was cancelled after the customer order was withdrawn.',
  ]){
    const row=await replay([...records,update(s)]);
    assert.deepEqual(row.evidence.map(e=>e.kind),['capital'],s);
  }
});

test('the verified exchange date wins over a misdated copy regardless of feed order',async()=>{
  const mirror={...plant,day:'2026-10-08',text:'Press release'};
  for(const items of [[mirror,...records],[...records,mirror]]){
    const row=await replay(items);
    assert.deepEqual(row.evidence.map(e=>e.kind),['capacity','capital']);
    assert.equal(row.evidence[0].date,'2026-10-09');
    assert.equal(row.evidence[0].review?.subsidiary,true);
  }
  assert.equal(await replay([mirror]),undefined);
  assert.deepEqual((await replay([mirror,...records,update('Plant shut down')])).evidence.map(e=>e.kind),['capital']);
});

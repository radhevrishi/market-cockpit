import test from 'node:test';
import assert from 'node:assert/strict';
import type {BookAnswer} from '../results-book';
import {restoreSeason,type BookSlot} from '../results-book-restore';

const saved={market:'IN',v:'prior',rows:[{t:'TEST',q:'Q2 FY27'}]} as BookAnswer;
test('simultaneous early requests restore one saved season and keep newer background work',async()=>{
 const slot:BookSlot={answer:null};
 let reads=0;
 const newer={...saved,v:'live'};
 const read=async()=>{reads++;await Promise.resolve();slot.answer=newer;return saved};
 const both=await Promise.all([restoreSeason(slot,'IN',read),restoreSeason(slot,'IN',read)]);
 assert.deepEqual(both,[newer,newer]);
 assert.equal(await restoreSeason(slot,'IN',read),newer);
 assert.equal(reads,1);
 assert.equal(slot.restoring,undefined);
});
test('failed reads can retry and wrong-market data never populates a slot',async()=>{
 const slot:BookSlot={answer:null};
 assert.equal(await restoreSeason(slot,'IN',async()=>{throw Error('offline')}),null);
 assert.equal(await restoreSeason(slot,'IN',async()=>({...saved,market:'US'})),null);
 assert.equal(await restoreSeason(slot,'IN',async()=>({...saved,rows:[]})),null);
 assert.equal(await restoreSeason(slot,'IN',async()=>saved),saved);
 assert.equal(slot.restoring,undefined);
});

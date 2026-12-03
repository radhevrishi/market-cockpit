import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chartRecord,chartDecisionInput} from '../command-center/decision-record';
import type {Decision} from '../decisions';
const us:Decision={symbol:'ABC',market:'US',status:'WATCH',reason:'Thesis',date:'2026-10-01T10:00:00Z',priceAtDecision:100,bullCase:'growth'};
const ind:Decision={...us,market:'IN',status:'REJECTED',reason:'India only'};
const map={'US:ABC':us,ABC:ind},now='2026-12-03T19:00:00Z';
test('chart note save preserves investment thesis, status and original decision date',()=>{
 const input=chartDecisionInput(map,'US','ABC',{note:'entry setup'},undefined,now);
 assert.equal(input.status,'WATCH');assert.equal(input.reason,'Thesis');assert.equal(input.bullCase,'growth');assert.equal(input.date,us.date);assert.equal(input.priceAtDecision,100);assert.equal(input.chartNote,'entry setup');assert.equal(input.chartNoteAt,now);
 assert.equal(chartRecord(map,'IN','ABC').status,'REJECTED');
});
test('explicit status changes retain notes and thesis but do not reuse an old trade price',()=>{
 const input=chartDecisionInput({'US:ABC':{...us,chartNote:'prior note'}},'US','ABC',{status:'REJECTED'},undefined,now);
 assert.equal(input.status,'REJECTED');assert.equal(input.reason,'Thesis');assert.equal(input.chartNote,'prior note');assert.equal(input.priceAtDecision,undefined);assert.equal(input.date,now);
});
test('legacy notes are preserved and imported only on explicit save',()=>{
 const legacy={note:'old note',rejected:true};
 assert.equal(chartRecord({},'IN','ABC',legacy).legacyOnly,true);
 assert.equal(chartRecord(map,'US','ABC',legacy).status,'WATCH');
 assert.equal(chartRecord(map,'US','ABC',legacy).needsImport,true);
 const input=chartDecisionInput({},'IN','ABC',{note:'old note'},legacy,now);
 assert.equal(input.status,'REJECTED');assert.equal(input.chartNote,'old note');
 assert.equal(chartRecord({'US:ABC':{...us,chartNote:'new'}},'US','ABC',legacy).legacyNote,'old note');
});

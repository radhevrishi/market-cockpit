import test from 'node:test';
import assert from 'node:assert/strict';
import {annualObservation,followUpEnd,readAnnualTrail} from '../us-annual-trail';
import {reviewCall} from '../call-review';
import type {BookRow} from '../results-book';

const end='2028-12-31',filed='2027-01-15',day='2027-01-18';
const fwd={period:'+1y',end_date:end,eps:2,revenue:200};
const before={day:'2027-01-11',end,eps:2,revenue:200};
const after={day,end,eps:2.1,revenue:203};
const row={t:'TEST',q:'Q4 CY26',fd:filed} as BookRow;
test('older snapshots without a release-day estimate remain usable across index rollover',()=>{
 const trail=readAnnualTrail({
  a:{ticker:'TEST',annualTrail:[before]},
  b:{ticker:'TEST',annualTrail:[before,after]},
  c:{ticker:'TEST'},
  d:{ticker:'OTHER',annualTrail:[{...after,eps:10}]},
 },'TEST');
 assert.deepEqual(trail,[before,after]);
 const part=reviewCall(row,'US',[],trail).parts[2];
 assert.equal(part.available,14);
 assert.match(part.notes.join(' '),/2027-01-11 → 2027-01-18/);
});
test('unverified or conflicting same-day observations are excluded',()=>{
 const trail=readAnnualTrail({a:{ticker:'TEST',annualTrail:[before,{...after,day:'2027-02-31'},after,{...after,eps:3}] }},'TEST');
 assert.deepEqual(trail,[before]);
 assert.equal(reviewCall(row,'US',[],trail).parts[2].available,0);
});
test('forward year matches precisely across a label rollover and refuses ambiguous end dates',()=>{
 const current={...fwd,period:'0y',eps:2.1,revenue:203};
 const next={...fwd,end_date:'2029-12-31'};
 assert.deepEqual(annualObservation([current,next],day,end),after);
 assert.equal(annualObservation([current,fwd],day,end),undefined);
 assert.equal(annualObservation([current,fwd],day),undefined);
 assert.equal(annualObservation([{...fwd,period:'+1q'}],day,end),undefined);
 assert.equal(annualObservation([next],day,end),undefined);
 assert.equal(annualObservation([fwd],end),undefined);
});
test('bounded follow-up requires a prior observation and an open post-print window',()=>{
 assert.equal(followUpEnd([before],filed,day),end);
 assert.equal(followUpEnd([before,{...after,day:filed,end:'2029-12-31'}],filed,day),end);
 assert.equal(followUpEnd([before,after],filed,day),undefined);
 assert.equal(followUpEnd([{...before,day:filed}],filed,day),undefined);
 assert.equal(followUpEnd([{...before,day:'2026-12-14'}],filed,day),undefined);
 for(const d of [filed,'2027-01-16','2027-02-06'])assert.equal(followUpEnd([before],filed,d),undefined);
 assert.equal(followUpEnd([before],filed,'2027-02-05'),end);
});

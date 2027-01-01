import test from 'node:test';
import assert from 'node:assert/strict';
import {revisionVsPriorOf,compareVersions, type GuVersionIn} from '../guidance-universe-integrity';
test('do not compare amounts with stated rates, same-day claims or directionally mixed ranges',()=>{
  const prior:GuVersionIn={date:'2026-09-21',source:'Filing',display:'₹200 Cr',low:30,high:40,absLow:200,absHigh:200,unit:'Cr'};
  const now={...prior,date:'2026-11-16',display:'80%',low:80,high:80,absLow:null,absHigh:null,unit:null};
  assert.equal(compareVersions(prior,now),null);
  assert.equal(compareVersions(now,{...now,low:85,high:85}),null);
  assert.equal(compareVersions({...prior,absLow:100,absHigh:120},{...prior,date:now.date,absLow:95,absHigh:135}),null);
  assert.equal(compareVersions({...now,date:prior.date,display:'+60%+'},now),null);
  const old={...now,date:prior.date,low:79.75,high:79.75,display:'79.75%'};
  assert.match(revisionVsPriorOf(old,now)!.display,/raised \+0\.25 pp/);
  assert.equal(compareVersions({...now,date:prior.date,low:60,high:60},now)?.changePp,20);
});

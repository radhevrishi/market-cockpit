import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {APP_JOBS, dueSlot, lastJobSlot, lockTtlSec, slotWindowMs} from '../app-scheduler';
import {externalIndiaBuildDue,indiaBuildSlot,nextRebuild,SCREENER_REBUILD_CRONS} from '../screener/rebuild-schedule';

const job=APP_JOBS.find(j=>j.name==='build-screener-in')!;
const at=(s:string)=>new Date('2027-01-'+s.replace(' ','T')+':00Z');
const next=(s:string)=>nextRebuild('IN',at(s))?.toISOString().slice(8,16).replace('T',' ');
test('one daily coverage pass, regular-session cadence, settlement retries and no overnight loops',()=>{
  assert.equal(next('04 01:59'),'04 02:05');
  assert.equal(next('04 02:05'),'04 03:45');
  assert.equal(next('04 03:45'),'04 04:15');
  assert.equal(next('04 09:45'),'04 10:05');
  assert.equal(next('04 10:05'),'04 10:25');
  assert.equal(next('04 13:45'),'04 15:05');
  assert.equal(next('04 15:05'),'04 16:45');
  assert.equal(next('04 16:45'),'05 02:05');
  assert.equal(next('08 16:45'),'09 02:05');
  assert.equal(next('09 02:05'),'10 02:05');
  assert.equal(next('26 02:05'),'27 02:05'); // Republic Day
  assert.equal(lastJobSlot(job,at('26 10:25'))?.toISOString(),at('26 02:05').toISOString());
  assert.equal(dueSlot(job,at('26 10:25'),null),null);
  assert.equal(dueSlot(job,at('04 17:30'),null),null);
  assert.equal(dueSlot(job,at('04 17:29'),null)?.slot.toISOString(),at('04 16:45').toISOString());
  assert.equal(dueSlot(job,at('04 17:29'),at('04 17:21').toISOString()),null);
});
test('all 142 builds per standard week fit the existing lease and agree with the scheduler',()=>{
  let t=at('04 00:00'),n=0;
  while((t=nextRebuild('IN',t)!)<at('11 00:00')){
    assert.ok(indiaBuildSlot(t));
    assert.equal(dueSlot(job,t,null)?.slot.toISOString(),t.toISOString());
    assert.ok(slotWindowMs(job,t)>lockTtlSec(job)*1000);
    n++;
  }
  assert.equal(n,142);
});
test('the optional runner mirrors both markets and refuses stale or closed-day slots',()=>{
  const text=readFileSync(join(__dirname,'../../../../.github/workflows/build-stock-screeners.yml'),'utf8');
  assert.deepEqual([...text.matchAll(/- cron: '([^']+)'/g)].map(x=>x[1]),[...SCREENER_REBUILD_CRONS.IN,...SCREENER_REBUILD_CRONS.US]);
  assert.ok(externalIndiaBuildDue('5 2 * * *',at('09 02:16')));
  assert.ok(externalIndiaBuildDue('5,25,45 10-13 * * 1-5',at('04 11:15')));
  assert.ok(!externalIndiaBuildDue('5,25,45 10-13 * * 1-5',at('26 11:15')));
  assert.ok(!externalIndiaBuildDue('45 16 * * 1-5',at('04 18:20')));
  assert.ok(!externalIndiaBuildDue('45 3 * * 1-5',at('04 04:15')));
});

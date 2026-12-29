import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_JOBS, LIGHT_JOBS } from '../app-scheduler';
import { JOB_WORDS, orderJobs, plainError, type JobRow } from '../job-words';
import { digestDue, digestJob } from '../daily-digest';
import { notifyOwner } from '../owner-notify';
import { readQueue, removeQueued, queueMessage } from '../message-queue';
import { saveAutoSettings } from '../autopilot-server';
import { DEFAULTS, JOB_TOPIC } from '../autopilot';
import { pauseJob, stoppedJobs } from '../job-control';

test('every job has a plain description, and no description is left over', () => {
  const names = [...APP_JOBS, ...LIGHT_JOBS].map((j) => j.name);
  assert.deepEqual(names.filter((n) => !JOB_WORDS[n]), []);
  assert.deepEqual(Object.keys(JOB_WORDS).filter((n) => !names.includes(n)), []);
  for (const n of Object.keys(JOB_TOPIC)) assert.ok(names.includes(n), n);
});
test('the digest runs at the Berlin hour in winter and in summer', () => {
  assert.equal(digestDue(new Date('2026-12-30T06:30:00Z')), 'morning');
  assert.equal(digestDue(new Date('2026-12-30T05:30:00Z')), null);
  assert.equal(digestDue(new Date('2026-07-01T05:30:00Z')), 'morning');
  assert.equal(digestDue(new Date('2026-07-01T06:30:00Z')), null);
  assert.equal(digestDue(new Date('2026-12-30T21:15:00Z')), 'evening');
  assert.equal(digestDue(new Date('2026-07-01T20:15:00Z')), 'evening');
});
test('failed jobs first, paused next, then the groups', () => {
  const r = (name: string, o: Partial<JobRow>): JobRow => ({ name, does: '', group: 'Results', ai: false, fixed: false, last: null, ok: true, error: null, next: null, paused: false, off: false, running: false, light: false, ...o });
  assert.deepEqual(orderJobs([r('a', {}), r('b', { paused: true, ok: false }), r('c', { ok: false }), r('d', { group: 'Messages to you' })]).map((x) => x.name), ['c', 'b', 'd', 'a']);
  assert.match(plainError('job time budget used'), /too long/);
  assert.match(plainError(null), /next run/);
});
test('a message set to the daily message waits, "never" is dropped, a stored one is removed only after sending', async () => {
  await saveAutoSettings({ ...DEFAULTS });
  await notifyOwner({ subject: 'Brief', text: 'body', kind: 'thesis' });
  let q = await readQueue();
  assert.equal(q.filter((x) => x.topic === 'thesis').length, 1);
  await notifyOwner({ subject: 'Brief', text: 'body', kind: 'thesis' });
  assert.equal((await readQueue()).filter((x) => x.topic === 'thesis').length, 1, 'the same text is stored once');
  await saveAutoSettings({ ...DEFAULTS, topics: { thesis: 'never' } });
  const r = await notifyOwner({ subject: 'Brief 2', text: 'body', kind: 'thesis' });
  assert.equal(r.email, 'sent');
  q = await readQueue(); assert.equal(q.length, 1);
  await queueMessage({ at: '2026-12-30T01:00:00Z', topic: 'cupid', subject: 'late', text: 'x' });
  await removeQueued(q);
  assert.deepEqual((await readQueue()).map((x) => x.subject), ['late']);
  await saveAutoSettings({ ...DEFAULTS });
});
test('pause, and "never" for an old Telegram message stops its job; fixed jobs stay on', async () => {
  assert.equal(await pauseJob('macro-warm', true), true);
  assert.equal(await pauseJob('price-alerts', true), false);
  assert.equal(await pauseJob('nothing', true), false);
  await saveAutoSettings({ ...DEFAULTS, topics: { 'bot-day': 'never' } });
  const s = await stoppedJobs(true);
  assert.deepEqual(s.paused, ['macro-warm']); assert.deepEqual(s.off, ['daily-summary']);
  assert.equal(await pauseJob('macro-warm', false), true);
  await saveAutoSettings({ ...DEFAULTS });
});
test('outside its hours the digest job does nothing', async () => {
  assert.equal((await digestJob({ log: () => {} }, new Date('2026-12-30T12:00:00Z'))).ok, true);
});

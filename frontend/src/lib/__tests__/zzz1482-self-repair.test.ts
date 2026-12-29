import test from 'node:test';
import assert from 'node:assert/strict';
import { secondTry, worthAnotherTry } from '../job-second-try';
import { lastingFaults, plainFaults, refusedBySource, type WatchCheck } from '../data-watch';
import { modelIsGone, routineFallback } from '../anthropic-meter';

const d = (s: string) => new Date(`2026-12-29T${s}:00Z`);
const base = { name: 'refresh-earnings-calendar', slot: d('01:00'), next: new Date('2026-12-30T01:00:00Z'), windowMs: 45 * 60_000, tries: 0 };
test('a failed daily job runs again after 10 minutes, then after 40, then stops', () => {
  const row = { last_ok: false, last_ok_at: '2026-12-28T01:02:00Z', exit_code: 504, updated_at: '2026-12-29T01:05:00Z' };
  assert.deepEqual(secondTry({ ...base, row, now: d('01:10') }), { go: false });
  assert.deepEqual(secondTry({ ...base, row, now: d('01:16') }), { go: true, why: 'failed', n: 1 });
  assert.deepEqual(secondTry({ ...base, row, tries: 1, now: d('01:16') }), { go: false });
  assert.equal(secondTry({ ...base, row, tries: 1, now: d('01:46') }).go, true);
  assert.equal(secondTry({ ...base, row, tries: 2, now: d('05:00') }).go, false);
});
test('a missed job is caught up, an old message is not sent late, a refusal is not repeated', () => {
  const row = { last_ok: true, last_ok_at: '2026-12-28T01:02:00Z', exit_code: 200, updated_at: '2026-12-28T01:02:00Z' };
  assert.deepEqual(secondTry({ ...base, row, now: d('02:00') }), { go: true, why: 'missed', n: 1 });
  assert.equal(secondTry({ ...base, row, now: d('01:20') }).go, false);
  assert.equal(secondTry({ ...base, name: 'movers-alert', row, now: d('04:00') }).go, false);
  assert.equal(secondTry({ ...base, row: { last_ok: false, exit_code: 401, updated_at: '2026-12-29T01:05:00Z' }, now: d('02:00') }).go, false);
  assert.equal(secondTry({ ...base, row: { ...row, last_ok_at: '2026-12-29T01:03:00Z' }, now: d('02:00') }).go, false);
  assert.equal(secondTry({ ...base, next: d('03:00'), row, now: d('02:00') }).go, false);
  assert.equal(secondTry({ ...base, row: null, now: d('02:00') }).go, false);
  assert.ok(worthAnotherTry(null)); assert.ok(!worthAnotherTry(403));
});
const c = (id: string, level: 'ok' | 'fail'): WatchCheck => ({ id, name: `Check ${id}`, level, detail: 'x' } as WatchCheck);
test('only a fault seen twice is told, a refusing source is not a fault', () => {
  assert.deepEqual(lastingFaults([c('kv', 'fail')], [c('kv', 'ok')]), []);
  assert.equal(lastingFaults([c('kv', 'fail')], [c('kv', 'fail')]).length, 1);
  assert.equal(lastingFaults([c('anthropic', 'fail')], null).length, 1);
  assert.ok(refusedBySource({ error: 'deferred: partial or unavailable source' } as never));
  assert.ok(!refusedBySource({ error: 'HTTP 500' } as never));
  const p = plainFaults([c('kv', 'fail'), c('zz', 'fail')]); assert.match(p.subject, /2 things/); assert.match(p.text, /What to do:/);
});
test('a retired AI model is replaced by a cheap one only when it is really gone', () => {
  assert.ok(modelIsGone(404, 'The model `gpt-5-mini` does not exist')); assert.ok(!modelIsGone(400, 'reasoning_effort does not support minimal')); assert.ok(!modelIsGone(429, 'model overloaded'));
  assert.equal(routineFallback(new Set()), 'gpt-5-mini'); assert.notEqual(routineFallback(new Set(['gpt-5-mini'])), 'gpt-5-mini');
});

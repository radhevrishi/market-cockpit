import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionJobs } from '../decision-jobs';
test('last success never hides a failed, paused or unknown job', () => {
  const last = '2026-12-30T00:00:00Z';
  const base = {
    name: 'refresh-bench',
    last,
    next: last,
    ok: true,
    off: false,
    paused: false,
    running: false,
  };
  const rows = decisionJobs('IN', [
    { ...base, ok: false },
    { ...base, name: 'bets-in', paused: true },
    { ...base, name: 'intelligence', running: true },
    { ...base, name: 'build-screener-in', last: null },
  ]);
  const find = (k: string) => rows.find((r) => r.id === k);
  assert.equal(find('refresh-bench')?.state, 'Last run failed');
  assert.equal(find('refresh-bench')?.last, last);
  assert.equal(find('bets-in')?.next, null);
  assert.equal(find('intelligence')?.state, 'Running');
  assert.equal(find('build-screener-in')?.state, 'No confirmation');
  assert.equal(find('bets-us'), undefined);
  assert.equal(find('rotation-engine-in')?.state, 'Unavailable');
});

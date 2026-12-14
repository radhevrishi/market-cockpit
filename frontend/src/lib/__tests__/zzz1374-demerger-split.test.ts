import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropDemergerSplits, dayMs } from '../tradebook/core';
test('Tata Motors demerger is not a split (TMPV ×1.5 read from adjusted closes)', () => {
  const s = [{ t: dayMs('2025-10-27'), ratio: 1.5 }, { t: dayMs('2019-01-10'), ratio: 2 }];
  const r = dropDemergerSplits(['TATAMOTORS', 'TMPV'], s as any);
  assert.equal(r.dropped.length, 1); assert.deepEqual(r.splits!.map((x) => x.ratio), [2]);
  assert.equal(dropDemergerSplits(['TMPV'], s as any).dropped.length, 1);
});
test('other companies untouched', () => {
  const s = [{ t: dayMs('2025-10-27'), ratio: 1.5 }];
  assert.equal(dropDemergerSplits(['KMEW'], s as any).splits!.length, 1);
});

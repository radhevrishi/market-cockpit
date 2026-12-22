// zzz1423 — an empty forensic score says why, and a snapshot written by older code is rebuilt without waiting for its next slot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readForensic, forensicTip } from '../forensic-risk';
import { rowsOutdated, SCREENER_ROWS_V } from '../screener/rows-version';
import { APP_JOBS } from '../app-scheduler';
const src = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');

test('every empty score has its own reason, and none of them counts as danger', () => {
  const reads = [readForensic(null, 'US'), readForensic({ t: 'X' }, 'US'), readForensic({ fscN: 'lender' }, 'IN'), readForensic({ fscN: 'thin' }, 'IN')];
  assert.deepEqual(reads.map((r) => r.why), ['not in our list', 'next data update', 'bank / lender', 'too few figures']);
  for (const r of reads) { assert.equal(r.score, null); assert.equal(r.band, null); assert.match(r.note, /^Not scored/); assert.equal(forensicTip(r), r.note); }
  assert.equal(readForensic({ fsc: 0 }, 'US').why, undefined);   // 0 is a real score
});

test('a snapshot from older code is outdated; the current one and a missing one are not', () => {
  assert.equal(rowsOutdated({}), true);
  assert.equal(rowsOutdated({ rowsV: SCREENER_ROWS_V - 1 }), true);
  assert.equal(rowsOutdated({ rowsV: SCREENER_ROWS_V }), false);
  assert.equal(rowsOutdated(null), false);
  assert.match(src('lib/screener/snapshot-publish.ts'), /rowsV: SCREENER_ROWS_V/);
  assert.ok(APP_JOBS.some((j) => j.name === 'screener-fill-us'));
});

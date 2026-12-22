import test from 'node:test';
import assert from 'node:assert/strict';
import { addSession, groupOf, moveAfter, recordOf, verdictOfRecord, type GaRow } from '../gainers-after';

const day = (i: number) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
const bars = (c: number[]) => c.map((x, i) => ({ t: Date.parse(day(i)) / 1000, o: x, h: x, l: x, c: x, v: 1 })) as any;

test('a company is counted once in 28 days and its first label stays', () => {
  let r = addSession([], [{ ticker: 'abc', eventClass: 'NO_CATALYST' }, { ticker: 'NEWIPO', eventClass: 'LISTING' }, { ticker: 'X', eventClass: 'DATA_UNAVAILABLE' }], '2026-10-01');
  assert.deepEqual(r.map((x) => [x.t, x.g]), [['ABC', 'NONE']]);
  r = addSession(r, [{ ticker: 'ABC', eventClass: 'CONFIRMED_MATERIAL' }], '2026-10-10');
  assert.equal(r.length, 1); assert.equal(r[0].g, 'NONE');
  r = addSession(r, [{ ticker: 'ABC', eventClass: 'CONFIRMED_MATERIAL' }], '2026-10-29');
  assert.equal(r.length, 2);
});
test('an older session stored later does not remove newer rows', () => {
  const r = addSession([{ t: 'A', d: '2026-12-20', g: 'NEWS', r: [null, null] }], [{ ticker: 'B', eventClass: 'NEGATIVE' }], '2026-05-01');
  assert.deepEqual(r.map((x) => x.t), ['B', 'A']);
});
test('moves count sessions, wait until finished, and need the exact day', () => {
  const b = bars([100, 102, 104, 106, 108, 110, 120]);
  assert.equal(moveAfter(b, day(0), 5, day(6)), 10);
  assert.equal(moveAfter(b, day(0), 5, day(4)), null, 'the fifth session has not closed');
  assert.equal(moveAfter(b, day(3), 5, day(6)), null);
  assert.equal(moveAfter(b, '2026-09-30', 5, day(6)), null);
});
test('the verdict claims nothing from few cases and compares news with no news', () => {
  const mk = (n: number, g: GaRow['g'], x: number): GaRow[] => Array.from({ length: n }, (_, i) => ({ t: `${g}${i}`, d: day(i % 20), g, r: [x, null] }));
  assert.match(verdictOfRecord(recordOf('IN', mk(10, 'NEWS', 5), '')), /Too early/);
  assert.match(verdictOfRecord(recordOf('IN', [...mk(20, 'NEWS', -1), ...mk(20, 'NONE', -5)], '')), /lagged.*verified news did better/);
  assert.equal(groupOf({}), null);
});

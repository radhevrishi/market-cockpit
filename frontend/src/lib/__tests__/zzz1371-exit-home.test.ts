import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exitHomeLine } from '../exit-home';
const money = (v: number | null | undefined) => (v == null ? '—' : `₹${Math.round(v)}`);
// SCHAEFFLER, 14 Dec 2026: last close 11 Dec 3675 (under both lines), today 3780 (above 50-day, under 200-day)
const r: any = { status: 'TOUCHED', ref: 'EMA200', refValue: 3865.67, refPct: -4.93, level: 3622.5, count: 3, exit: null, touchedAt: '2026-12-07',
  ema50: 3702.03, ema200: 3865.67, close: 3675.1, at: '2026-12-11', extThresholdPct: 20, extended: false, young: false, live: 3779.8, liveAt: '2026-12-14' };
test('touched = warning, never a sell; says the 200-day line is the one in force and why', () => {
  const x = exitHomeLine(r, money);
  assert.equal(x.head, 'warning — not a sell'); assert.equal(x.severity, 'warn');
  assert.match(x.why, /less than 20% above it, so the 50-day rule does not apply/); assert.doesNotMatch(x.sub + x.why, /Watches the not/);
  assert.match(x.why, /above the 50-day \(₹3702\) does not count for this stock/);
  assert.match(x.sub, /now \+4\.3% above it/);
  assert.match(x.right, /−?-2\.2% vs 200-day \(today\)/);
});
test('today back above the line: counts only on a close', () => {
  const x = exitHomeLine({ ...r, live: 3900 }, money);
  assert.match(x.sub, /back above — counts only on a close/);
});
test('no live price newer than the last close: uses the close', () => {
  const x = exitHomeLine({ ...r, live: null, liveAt: null }, money);
  assert.match(x.right, /-4\.9% vs 200-day$/); assert.doesNotMatch(x.sub, /today/);
});
test('extended stock watches the 50-day; EXIT is the only sell', () => {
  const x = exitHomeLine({ ...r, status: 'EXIT', ref: 'EMA50', refValue: 3702, exit: { date: '2026-12-10', level: 3622.5, price: 3600, ref: 'EMA50' } }, money);
  assert.equal(x.severity, 'sell'); assert.match(x.why, /ran 20%\+ above its 200-day/);
});

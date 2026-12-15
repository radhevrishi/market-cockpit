import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickMeasure } from '../chart-feel';
test('quick measure up', () => {
  const m = quickMeasure(100, 125, 10, 30, 0, 20 * 86_400_000);
  assert.equal(m.up, true); assert.equal(m.bars, 20); assert.equal(m.days, 20);
  assert.equal(m.text, '+25.00 (+25.00%) · 20 bars, 20d');
});
test('quick measure down, backwards drag', () => {
  const m = quickMeasure(14.89, 6.85, 40, 10, undefined, undefined, 2);
  assert.equal(m.up, false); assert.equal(m.text.startsWith('−8.04 (−54.00%) · 30 bars'), true);
});
test('zero base has no percent', () => { assert.equal(quickMeasure(0, 5, 0, 1).pct, null); });

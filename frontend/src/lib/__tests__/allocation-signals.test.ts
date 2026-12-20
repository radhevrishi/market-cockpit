import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAllocationReading, type AllocationIndicator, type AllocationState, type AllocationTransition } from '../allocation-signals';
import { tradingViewBreadthBars } from '../allocation-breadth-feed';

function replay(indicator: AllocationIndicator, readings: number[]) {
  let state: AllocationState | null = null;
  const changes: AllocationTransition[] = [];
  const equity = readings.map((value, i) => {
    const result = applyAllocationReading(indicator, state, { value, at: i + 1 }, readings.length)!;
    state = result.state;
    if (result.transition) changes.push(result.transition);
    return state.equity;
  });
  return { equity, changes };
}

test('NDFI stays in its current allocation between threshold touches', () => {
  const run = replay('NDFI', [10, 20, 79.9, 80, 84, 55, 20.1, 20, 35, 20, 10.1, 10, 25, 80]);
  assert.deepEqual(run.equity, [100, 100, 100, 0, 0, 0, 0, 75, 75, 75, 75, 100, 100, 0]);
  assert.deepEqual(run.changes.map(x => [x.threshold, x.equity]), [[80, 0], [20, 75], [10, 100], [80, 0]]);
});

test('ESTH waits in cash after 75, restores 60% at 40 and 100% at 25', () => {
  const run = replay('ESTH', [25, 39, 74.9, 75, 40.1, 40, 35, 55, 25.1, 25, 75, 20]);
  assert.deepEqual(run.equity, [100, 100, 100, 0, 0, 60, 60, 60, 60, 100, 0, 100]);
  assert.deepEqual(run.changes.map(x => [x.threshold, x.equity]), [[75, 0], [40, 60], [25, 100], [75, 0], [25, 100]]);
});

test('an ambiguous first reading does not choose an allocation or generate an alert', () => {
  const run = replay('NDFI', [45, 19, 25, 80, 25, 20]);
  assert.deepEqual(run.equity, [null, null, null, 0, 0, 75]);
  assert.deepEqual(run.changes.map(x => x.equity), [75]);
});

test('duplicate, older, future, and missing readings leave the prior allocation intact', () => {
  const asked = { equity: 0 as const, changedAt: 2, at: 4, value: 35, high: 35, low: 35, bothTouched: false };
  for (const reading of [{ at: 4, value: 10 }, { at: 3, value: 10 }, { at: 6, value: 10 }, { at: 5, value: NaN }]) {
    assert.equal(applyAllocationReading('NDFI', asked, reading, 5), null);
  }
  const same = applyAllocationReading('NDFI', asked, { at: 5, value: 26 }, 5);
  assert.equal(same?.state.changedAt, 2);
  assert.equal(same?.transition, null);
});

test('completed-session extremes trigger touches with cash priority for unordered double crossings', () => {
  const full = applyAllocationReading('ESTH', null, { at: 1, value: 25 }, 8)!.state;
  const exit = applyAllocationReading('ESTH', full, { at: 2, value: 50, high: 75, low: 40 }, 8)!;
  assert.equal(exit.state.equity, 0);
  assert.equal(exit.transition?.reading, 75);
  assert.equal(exit.transition?.bothTouched, true);
  const partial = applyAllocationReading('ESTH', exit.state, { at: 3, value: 43, high: 55, low: 40 }, 8)!;
  assert.equal(partial.state.equity, 60);
  assert.equal(partial.transition?.reading, 40);
  assert.equal(applyAllocationReading('ESTH', partial.state, { at: 4, value: 31, high: 40, low: 25 }, 8)?.state.equity, 100);
});

test('daily feed rows preserve the exchange timestamp and OHLC extremes', () => {
  const at = Date.parse('2026-12-18T14:30:00Z');
  assert.deepEqual(tradingViewBreadthBars([
    { v: [at / 1000, 40, 75, 35, 44, 0] },
    { v: [at / 1000, 40, 20, 35, 44, 0] },
    { v: [at / 1000, 40, 150, 35, 44, 0] },
    { v: [at / 1000, 40, 60, 35, null, 0] },
  ]), [{ at, value: 44, high: 75, low: 35 }]);
});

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

test('NDFI starts fully invested, exits at 95 and restores paper equity at 75 and 10', () => {
  let state: AllocationState | null = null;
  const changes: AllocationTransition[] = [];
  const levels = [85, 94.9, 95, 97, 75.1, 75, 50, 10.1, 10, 95, 10];
  const targets = levels.map((value, i) => {
    const next = applyAllocationReading('NDFI', state, { value, at: i + 1 }, levels.length)!;
    state = next.state;
    if (next.transition) changes.push(next.transition);
    return [state.equity, state.risk];
  });
  assert.deepEqual(targets, [[100, false], [100, false], [0, true], [0, true], [0, true],
    [75, false], [75, false], [75, false], [100, false], [0, true], [100, false]]);
  assert.deepEqual(changes.map(x => x.indicator === 'NDFI' && [x.threshold, x.equity, x.risk]),
    [[95, 0, true], [75, 75, false], [10, 100, false], [95, 0, true], [10, 100, false]]);
});

test('NDFI cash priority uses session extremes rather than the closing print', () => {
  const full = applyAllocationReading('NDFI', null, { at: 1, value: 80 }, 4)!.state;
  const exit = applyAllocationReading('NDFI', full, { at: 2, value: 80, high: 95, low: 10 }, 4)!;
  assert.equal(exit.state.equity, 0);
  assert.equal(exit.state.bothTouched, true);
  assert.equal(exit.transition?.reading, 95);
  const partial = applyAllocationReading('NDFI', exit.state, { at: 3, value: 85, high: 90, low: 75 }, 4)!;
  assert.equal(partial.state.equity, 75);
  assert.equal(partial.transition?.reading, 75);
});

test('ESTH waits in cash after 80, restores 60% at 65 and 100% at 30', () => {
  const run = replay('ESTH', [30, 65, 79.9, 80, 65.1, 65, 70, 30.1, 30, 80, 25]);
  assert.deepEqual(run.equity, [100, 100, 100, 0, 0, 60, 60, 60, 100, 0, 100]);
  assert.deepEqual(run.changes.map(x => x.indicator === 'ESTH' && [x.threshold, x.equity]), [[80, 0], [65, 60], [30, 100], [80, 0], [30, 100]]);
});

test('an ambiguous first reading does not choose an allocation or generate an alert', () => {
  const run = replay('ESTH', [75, 64, 71, 80, 71, 65]);
  assert.deepEqual(run.equity, [null, null, null, 0, 0, 60]);
  assert.deepEqual(run.changes.map(x => x.indicator === 'ESTH' && x.equity), [60]);
});

test('duplicate, older, future, and missing readings leave the prior allocation intact', () => {
  const asked = { equity: 0 as const, changedAt: 2, at: 4, value: 35, high: 35, low: 35, bothTouched: false };
  for (const reading of [{ at: 4, value: 10 }, { at: 3, value: 10 }, { at: 6, value: 10 }, { at: 5, value: NaN }]) {
    assert.equal(applyAllocationReading('ESTH', asked, reading, 5), null);
  }
  const same = applyAllocationReading('ESTH', asked, { at: 5, value: 70 }, 5);
  assert.equal(same?.state.changedAt, 2);
  assert.equal(same?.transition, null);
});

test('completed-session extremes trigger touches with cash priority for unordered double crossings', () => {
  const full = applyAllocationReading('ESTH', null, { at: 1, value: 30 }, 8)!.state;
  const exit = applyAllocationReading('ESTH', full, { at: 2, value: 70, high: 80, low: 50 }, 8)!;
  assert.equal(exit.state.equity, 0);
  assert.equal(exit.transition?.reading, 80);
  assert.equal(exit.transition?.bothTouched, true);
  const partial = applyAllocationReading('ESTH', exit.state, { at: 3, value: 70, high: 77, low: 65 }, 8)!;
  assert.equal(partial.state.equity, 60);
  assert.equal(partial.transition?.reading, 65);
  assert.equal(applyAllocationReading('ESTH', partial.state, { at: 4, value: 36, high: 45, low: 30 }, 8)?.state.equity, 100);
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

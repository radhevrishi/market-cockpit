import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observeSetups, setupsInWindow, type SetupSource } from '../command-center/new-setups';
import { reviewMatches } from '../command-center/review';
import { chartFundamentals } from '../command-center/chart-fundamentals';
import type { LabCard } from '../company-lab/server';
import type { ScreenRow } from '../screener/types';

const source = (id: string, ...tickers: string[]): SetupSource => ({ id, name: id, tickers });
test('New Stocks distinguishes a baseline, a new screen entry and an unchanged membership', () => {
  const baseline = observeSetups(null, [source('ipo', 'A'), source('prime', 'B')], '2026-12-14', '2026-12-14T20:00:00Z', 'a');
  assert.deepEqual(baseline.entries, []);
  const next = observeSetups(baseline, [source('ipo', 'A', 'B'), source('prime', 'B')], '2026-12-15', '2026-12-15T20:00:00Z', 'b');
  assert.deepEqual(next.entries, [{ ticker: 'B', source: 'ipo', date: '2026-12-15' }]);
  assert.equal(observeSetups(next, [], '2026-12-14', '2026-12-14T22:00:00Z', 'c'), next);
  assert.deepEqual(setupsInWindow(next.entries, '2026-12-21'), next.entries);
  assert.deepEqual(setupsInWindow(next.entries, '2026-12-22'), []);
});

test('same-day events are unique by ticker and source; reentries restart the window', () => {
  let records = observeSetups(null, [source('breakout')], '2026-12-16', '1', 'a');
  records = observeSetups(records, [source('breakout', 'A', 'A')], '2026-12-16', '2', 'b');
  records = observeSetups(records, [source('breakout')], '2026-12-16', '3', 'c');
  records = observeSetups(records, [source('breakout', 'A')], '2026-12-17', '4', 'b');
  assert.deepEqual(records.entries, [{ ticker: 'A', source: 'breakout', date: '2026-12-17' }]);
});

test('screen review filters distinguish colors and rejected names', () => {
  assert.equal(reviewMatches('active', 'REJECTED', 3), false);
  assert.equal(reviewMatches('3', 'REJECTED', 3), false);
  assert.equal(reviewMatches('rejected', 'REJECTED', 3), true);
  assert.equal(reviewMatches('all', 'REJECTED', 3), true);
  assert.equal(reviewMatches('4', 'WATCH', 4), true);
  assert.equal(reviewMatches('4', 'WATCH', 1), false);
  assert.equal(reviewMatches('unflagged', 'NEUTRAL'), true);
});

test('chart fundamentals label comparable periods, operating margin points and same-year cash conversion', () => {
  const row = { revQYoY: 23, epsQYoY: 15, gpQYoY: -9 } as ScreenRow;
  const lab = { rows: [{ end: '2026-03-31', label: 'Mar 2026', cfo: 200, netIncome: 100 }],
    quarter: { basis: 'quarterly', om: { now: 14.5, yearAgo: 16, label: 'Sep 2026' }, points: [] } } as unknown as LabCard;
  assert.deepEqual(chartFundamentals(row, lab).map(s => s.v), ['+23.0%', '+15.0%', '-9.0%', '2.00×', '14.5% · ↓ 1.5 pp YoY']);
  assert.equal(chartFundamentals(null)[3].v, '—');
  assert.equal(chartFundamentals(row, { ...lab, rows: [{ ...lab.rows[0], netIncome: -10 }] })[3].v, '—');
});

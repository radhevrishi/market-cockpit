import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchMoves, barDecision } from '../investor-glance';
import {
  gradeTickers,
  gradeKey,
  validGradeCache,
  provisionalGrade,
  quarterOrder,
  recentFiling,
  quarterFromPeriod,
} from '../portfolio-grade-read';
import { lineExposure } from '../portfolio-priorities';
import { type HoldingRead, bookDrivers } from '../portfolio-health';
import { valuationDue } from '../tradebook/session-refresh';

test('chart range excludes the newest bar and measures in the selected timeframe', () => {
  const bars = Array.from({ length: 200 }, (_, i) => ({ t: i, h: 110, l: 90, o: 100, c: 100, v: 1 }));
  const last = { ...bars[199], h: 128, c: 121 };
  bars[199] = last;
  const r = barDecision(bars)!;
  assert.equal(r.high, 110);
  assert.equal(r.low, 90);
  assert.equal(r.position, 'Above');
  assert.ok(Math.abs(r.gap - 10) < 1e-8);
  assert.ok(r.vs200! > 20);
  assert.equal(barDecision(bars.slice(-199))!.vs200, null);
  assert.equal(barDecision(bars.slice(0, 20)), null);
  assert.equal(barDecision([...bars, last]), null);
  bars[199] = { ...last, c: 110 };
  assert.equal(barDecision(bars)?.position, 'Inside');
  bars[199] = { ...last, c: 85, l: 80 };
  assert.equal(barDecision(bars)?.position, 'Below');
  bars[190] = { ...last, t: 190, h: 90 };
  assert.equal(barDecision(bars), null);
});

test('visible daily leaders exclude stale, ambiguous, missing and unqualified prices, including zero moves', () => {
  const row = { ticker: 'A', changePercent: 1, price: 50, market: 'IN', pct200: 1 };
  const inputs = [
    row,
    { ...row, ticker: 'B', changePercent: -2, pct200: -1, reviewPct: -8 },
    { ...row, ticker: 'C', changePercent: 20, marketAmbiguous: true },
    { ...row, ticker: 'D', changePercent: -5, price: null },
    { ...row, ticker: 'E', changePercent: 30, staleEOD: true },
    { ...row, ticker: 'F', market: undefined, changePercent: 55 },
  ];
  const r = watchMoves(inputs);
  assert.equal(r.measured, 2);
  assert.equal(r.above, 1);
  assert.equal(r.leader?.ticker, 'A');
  assert.equal(r.drag?.ticker, 'B');
  assert.equal(r.changed?.ticker, 'B');
  assert.equal(watchMoves([{ ...row, changePercent: 0 }]).leader, undefined);
  assert.equal(watchMoves([{ ...row, changePercent: null }]).movers, 0);
});

test('exit groups are disjoint, skip cash, retain unpriced exits and use largest exposures first', () => {
  const read = (pct: number | null, status = 'HOLD'): HoldingRead => ({
    stage: 2,
    weeks: 2,
    rs: null,
    mc: null,
    health: null,
    exit: { status, vsLinePct: pct, line: 70, ref: 'EMA50', count: 1, at: null, exitDate: null },
  });
  const rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'LIQUIDCASE'].map((symbol, i) => ({
    symbol,
    currentValue: i * 100,
    cmp: i,
    weight: 0,
  }));
  const x = lineExposure(
    rows,
    new Map([
      ['A', read(-30, 'EXIT')],
      ['B', read(-3)],
      ['C', read(3)],
      ['D', read(4)],
      ['E', read(2, 'EXIT')],
      ['F', read(null)],
      ['G', read(0)],
    ]),
  );
  assert.deepEqual(x.signals, { amount: 400, priced: 1, symbols: ['E', 'A'] });
  assert.deepEqual(x.near.symbols, ['G', 'C']);
  assert.deepEqual(x.under.symbols, ['B']);
  assert.deepEqual(x.unknown.symbols, ['F']);
  assert.equal(x.clear.amount, 300);
});

test('day P&L refuses mixed quote dates', () => {
  const row = {
    symbol: 'A',
    cmp: 1,
    currentValue: 10,
    weight: 25,
    dayPnl: 10,
    quoteTime: '2026-06-11T08:00:00Z',
  };
  assert.equal(bookDrivers([row, { ...row, symbol: 'B', quoteTime: '2026-06-12T08:00:00Z' }]).net, null);
});
test('earnings membership and cache must agree even after an equal-length replacement', () => {
  assert.deepEqual(gradeTickers(['US:HAL', 'BSE:HAL', 'NSE:HAL', 'AAA.NS', '500000', 'AAA', 'M&M', 'A-BE']), [
    'A-BE',
    'AAA',
    'HAL',
    'M&M',
  ]);
  assert.equal(gradeKey('A-BE'), 'A');
  const cache = { ts: 123456, tickers: ['A'], grades: { A: { tier: 'MIXED' } } };
  assert.equal(validGradeCache(cache, ['A'], 123457), true);
  assert.equal(validGradeCache(cache, ['B'], 123457), false);
  assert.equal(validGradeCache(cache, ['A'], 123456 + 15 * 60_000), false);
  assert.equal(validGradeCache(cache, ['A'], 123455), false);
});

test('scan-only growth estimates never create filing dates, scores or unsupported AVOID grades', () => {
  const now = Date.parse('2026-10-12'),
    card = { period: 'Sep 2026', revenueYoY: 30, patYoY: 41 };
  const est = provisionalGrade(card, now)!;
  assert.equal(est.tier, 'BLOCKBUSTER');
  assert.equal(est.quarter, 'Q2 FY27');
  assert.equal(est.filing_date, '');
  assert.equal(est.composite_score, null);
  for (const patch of [
    { period: 'Dec 2026' },
    { period: 'Sep 2025' },
    { patYoY: null },
    { revenueYoY: Infinity },
    { dataAge: 'missing' },
  ]) {
    assert.equal(provisionalGrade({ ...card, ...patch }, now), null);
  }
  assert.equal(quarterFromPeriod('Mar 2026'), 'Q4 FY26');
  assert.ok(quarterOrder('Q2 FY27') > quarterOrder('Q4 FY2026'));
});
test('Elite uses dated inclusive rolling windows, no future or period-only dates', () => {
  const asOf = '2026-12-31';
  assert.ok(recentFiling('2026-12-25', '7d', asOf));
  assert.ok(!recentFiling('2026-12-24', '7d', asOf));
  assert.ok(!recentFiling('2027-01-01', '3m', asOf));
  assert.ok(!recentFiling('Sep 2026', '3m', asOf));
  assert.ok(recentFiling(undefined, 'all', asOf));
});
test('a trade on the current session does not block the automatically due closing read', () => {
  const d = { tradeCount: 5, priceDate: '2026-06-12', builtAt: '2026-06-12T06:00:00Z' };
  assert.equal(valuationDue(d, new Date('2026-06-12T10:15:00Z')), false);
  assert.equal(valuationDue(d, new Date('2026-06-12T11:00:00Z')), true);
  assert.equal(
    valuationDue({ ...d, builtAt: '2026-06-12T10:50:00Z' }, new Date('2026-06-13T10:15:00Z')),
    false,
  );
  assert.equal(
    valuationDue(
      { ...d, builtAt: '2026-06-12T10:50:00Z', priceDate: '2026-06-11' },
      new Date('2026-06-12T11:00:00Z'),
    ),
    false,
  );
  assert.equal(
    valuationDue({ ...d, builtAt: '2026-06-12T10:50:00Z', priceDate: null }, new Date('2026-06-12T11:00:00Z')),
    false,
  );
  assert.equal(
    valuationDue({ ...d, builtAt: '2026-06-12T10:50:00Z', priceDate: null }, new Date('2026-06-12T15:00:00Z')),
    true,
  );
  assert.equal(valuationDue({ ...d, tradeCount: 0 }, new Date('2026-06-12T11:00:00Z')), false);
});

import { dueEliteFilings } from '../portfolio-grade-read';
test('Elite queue advances past missing scans, rechecks new reports, respects hidden names', () => {
  const filings = new Map<string, { date: string }>(Array.from({ length: 20 }, (_, i) => ['T' + i, { date: '2026-11-12' }] as const));
  const hidden = new Set(['T1']);
  const now = Date.now();
  const first = dueEliteFilings(filings, hidden, {}, now);
  assert.equal(first.length, 15);
  assert.ok(!first.includes('T1'));
  const attempted = Object.fromEntries(first.map((s) => [s + ':2026-11-12', now]));
  assert.equal(dueEliteFilings(filings, hidden, attempted, now + 1000).length, 4);
  filings.set(first[0], { date: '2026-11-14' });
  assert.equal(dueEliteFilings(filings, hidden, attempted, now + 1000)[0], first[0]);
  assert.equal(dueEliteFilings(filings, hidden, attempted, now + 5 * 3600_000).length, 15);
});

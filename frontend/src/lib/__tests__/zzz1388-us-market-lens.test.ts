import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lensRows, lensSummary, trendOf } from '../us-book/market-lens';

const row = (t: string, mv: number, extra: any = {}) => ({ key: t, ticker: t, name: t, listing: 'US', price: 100, mvUsd: mv, weightPct: null, dayChangePct: 1, pnlPct: 10, ...extra }) as any;

test('trend reading', () => {
  assert.equal(trendOf(2, 5, 20), 'strong');
  assert.equal(trendOf(4, 5, 20), 'broken');
  assert.equal(trendOf(null, null, -15), 'broken');
  assert.equal(trendOf(1, -2, -3), 'weak');
  assert.equal(trendOf(null, null, null), 'unknown');
});

test('value-weighted summary, missing figures never count as 0', () => {
  const rows = lensRows([row('AAA', 300, { dayChangePct: 2 }), row('BBB', 100, { dayChangePct: -2 }), row('CCC', 100, { listing: 'NON_US' })], {
    AAA: { sma50: 90, sma200: 80, hi52: 105, perf3M: 20, rs: 90, twSt: 2 },
    BBB: { sma50: 120, sma200: 150, hi52: 200, perf3M: -10, rs: 10, twSt: 4 },
  });
  const s = lensSummary(rows, 0.5);
  assert.equal(rows[0].trend, 'strong');
  assert.equal(rows[1].trend, 'broken');
  assert.equal(rows[2].inData, false);
  assert.equal(s.w3M, 12.5);                 // (20×300 − 10×100) / 400
  assert.equal(s.above200Pct, 75);           // CCC has no 200-day → left out
  assert.equal(s.stage4Pct, 25);
  assert.ok(s.notes.some((n) => n.includes('BBB')));
  assert.ok(s.notes.some((n) => n.includes('CCC')));
});

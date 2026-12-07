// zzz1335 — Command Center results table maths (lib/command-center/results-table).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildResults, growth, type PeriodIn } from '../command-center/results-table';

const Q = (end: string, sales: number, ebitda: number, pat: number, eps: number): PeriodIn => ({ end, label: end, sales, ebitda, pat, eps });
const qs = [
  Q('2025-06-30', 59.8, 16.5, 15, 0.11), Q('2025-09-30', 84.4, 28.4, 24.1, 0.18), Q('2025-12-31', 93.5, 34.3, 32.8, 0.24),
  Q('2026-03-31', 120, 37.5, 36.3, 0.27), Q('2026-06-30', 154.7, 60.1, 44.1, 0.33), Q('2026-09-30', 187.9, 54.8, 56.2, 0.42),
];

describe('zzz1335 results table', () => {
  test('growth: none from a zero or negative base', () => {
    assert.equal(growth(10, 0), null); assert.equal(growth(10, -5), null); assert.equal(growth(122.6, 100), 22.6);
  });
  test('YoY, QoQ, margin; newest first', () => {
    const rows = buildResults(qs, 'Q', [], () => null, null, null);
    assert.equal(rows[0].label, '2026-09-30');
    assert.equal(rows[0].salesYoY, 122.6);          // 187.9 vs 84.4 (screenshot: +122%)
    assert.equal(rows[0].salesQoQ, 21.5);           // vs 154.7 (+21%)
    assert.equal(rows[0].ebitdaQoQ, -8.8);          // 54.8 vs 60.1 (−9%)
    assert.equal(rows[0].ebitdaM, 29.2);
    assert.equal(rows[0].patYoY, 133.2);            // (+133%)
  });
  test('valuation: market value scaled by price, over the last 4 quarters', () => {
    const rows = buildResults(qs, 'Q', [{ end: '2026-03-31', equity: 500, debt: 50, cash: 20 }], (e) => (e === '2026-09-30' ? 100 : null), 100, 61014);
    const ttmPat = 56.2 + 44.1 + 36.3 + 32.8;
    assert.equal(rows[0].pe, Math.round((61014 / ttmPat) * 10) / 10);
    assert.equal(rows[0].pb, Math.round((61014 / 500) * 10) / 10);
    assert.equal(rows[1].pe, null);                 // no price at that date
  });
});

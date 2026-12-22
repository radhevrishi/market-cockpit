import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreUSARow, type USARow } from '../multibagger-usa-scoring';

const base: USARow = {
  symbol: 'AAA', company: 'A', sector: 'Electronic technology', exchange: 'NASDAQ', marketCapUsd: 3e9, marketCapB: 3,
  revenueGrowthQtr: 45, revenueGrowthAnn: 35, grossMarginAnn: 62, fcfMarginAnn: 22, opmTtm: 25, evRevenue: 6, ps: 6, pe: 28,
  roe: 24, roce: 26, de: 0.1, netDebtUsd: -1e8, epsGrowth: 60, epsGrowthQtr: 70, ruleOf40: 67, revenueAccel: 10, accelSignal: 'ACCELERATING',
};

test('columns our own data never has are not held against a company', () => {
  const r = scoreUSARow({ ...base });
  assert.equal(r.coverage, 100);
  assert.ok(!r.risks.some((x) => /Low data coverage/.test(x)));
});

test('a company with few known figures is still capped', () => {
  const r = scoreUSARow({ ...base, fcfMarginAnn: undefined, opmTtm: undefined, roe: undefined, roce: undefined, evRevenue: undefined, pe: undefined, epsGrowth: undefined, epsGrowthQtr: undefined });
  assert.ok(r.coverage < 60, String(r.coverage));
  assert.ok(r.score <= 76, String(r.score));
});

test('losing money on capital in the last full year never gets an A', () => {
  const r = scoreUSARow({ ...base, roce: -20 });
  assert.ok(r.score <= 75, String(r.score));
  assert.ok(!['A+', 'A'].includes(r.grade), r.grade);
});

test('zzz1442 — the India file carries the columns the India scorer reads', async () => {
  const { fileCsv, tvFileOf } = await import('../screener/tv-replacement');
  const { screenerInColumns } = await import('../screener/screenerin-columns');
  const { buildColMap } = await import('../../app/(dashboard)/multibagger/column-map');
  const row = { t: 'JAMX', n: 'Jam Example Ltd', mc: 6_000, px: 100, revQYoY: 21, revAYoY: 12, pe: 24, prom: 49, roceFY: 28, sma50: 95, sma200: 90 } as any;
  const lines = fileCsv(tvFileOf('india-multibagger-tv-1.csv')!, [{ row, market: 'IN' }], (r) => screenerInColumns(null, r)).trim().split('\n');
  const split = (l: string) => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, ''));
  const head = split(lines[0]), cells = split(lines[1]);
  assert.equal(new Set(head).size, head.length, 'no column twice');
  const rec: Record<string, unknown> = {}; head.forEach((h, i) => { rec[h] = cells[i]; });
  const m = buildColMap(rec);
  const val = (k: string) => rec[m[k]];
  assert.equal(val('symbol'), 'JAMX'); assert.equal(val('company'), 'Jam Example Ltd');
  assert.equal(val('yoySalesGrowth'), '21'); assert.equal(val('revCagr'), '12'); assert.equal(val('pe'), '24');
  assert.equal(val('promoter'), '49'); assert.equal(val('marketCapCr'), '6000'); assert.equal(val('dma200'), '90'); assert.equal(val('price'), '100');
  assert.equal(val('profitCagr'), '', 'no stored page = left empty, not guessed');
});

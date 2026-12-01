// zzz1313 — Capex Tracker rows built from our stored screener.in pages (no upload).
import test from 'node:test';
import assert from 'node:assert/strict';
import { autoRowFromRaw, capexWorthy, periodDate } from '../capex/auto-rows';

const H = ['Mar 2021', 'Mar 2022', 'Mar 2023', 'Mar 2024', 'Mar 2025', 'Mar 2026'];
const raw = {
  name: 'Test Plant Ltd', sector: 'Industrials', industry: 'Castings', mcapCr: 2400, price: 300,
  T: {
    a: { headers: [...H, 'TTM'], rows: { 'Sales': [400, 450, 520, 600, 700, 900, 950], 'Other Income': [5, 5, 6, 6, 7, 8, 8], 'Depreciation': [20, 22, 25, 28, 35, 50, 52], 'Interest': [10, 10, 12, 14, 20, 30, 31], 'Profit before tax': [40, 50, 60, 70, 80, 120, 130], 'Tax %': [25, 25, 25, 25, 25, 25, 25], 'Net Profit': [30, 37, 45, 52, 60, 90, 97], 'EPS in Rs': [3, 3.7, 4.5, 5.2, 6, 9, 9.7] } },
    bs: { headers: H, rows: { 'Equity Capital': [10, 10, 10, 10, 10, 10], 'Reserves': [200, 235, 280, 330, 390, 480], 'Borrowings': [100, 110, 150, 250, 380, 420], 'Other Liabilities': [80, 90, 100, 120, 140, 170], 'Fixed Assets': [200, 210, 230, 260, 420, 600], 'CWIP': [5, 10, 40, 120, 150, 60], 'Investments': [10, 10, 10, 10, 10, 10], 'Other Assets': [175, 225, 260, 330, 350, 420] } },
    cf: { headers: H, rows: { 'Cash from Operating Activity': [40, 50, 55, 70, 80, 110], 'Cash from Investing Activity': [-20, -35, -75, -150, -220, -170] } },
    r: { headers: H, rows: { 'Debtor Days': [60, 60, 62, 64, 66, 70], 'Inventory Days': [80, 80, 82, 84, 86, 90] } },
  },
  cogsA: { 'Mar 2026': 60 }, cash: { 'Mar 2026': 45 }, shp: { prom: 62 },
};

test('periodDate', () => { assert.equal(periodDate('Mar 2026'), '2026-03-31'); assert.equal(periodDate('TTM'), null); });

test('a stored page becomes a capex row without an upload', () => {
  const r = autoRowFromRaw(raw, 'TESTPL');
  assert.ok(r);
  assert.equal(r!['Ticker'], 'TESTPL');
  assert.equal(r!['Source'], 'auto');
  assert.equal(r!['Market Cap Cr'], '2400');
  assert.ok(Number(r!['Capex/Sales %']) > 4, `capex/sales ${r!['Capex/Sales %']}`);
  assert.ok(Number(r!['NB Growth %']) > 0);
  assert.equal(capexWorthy(r!, false), true);
});

test('large caps and companies not building are left out', () => {
  const r = autoRowFromRaw({ ...raw, mcapCr: 50_000 }, 'BIG')!;
  assert.equal(capexWorthy(r, true), false);
  const flat = JSON.parse(JSON.stringify(raw));
  flat.T.bs.rows['Fixed Assets'] = [200, 200, 200, 200, 200, 200]; flat.T.bs.rows['CWIP'] = [0, 0, 0, 0, 0, 0];
  flat.T.cf.rows['Cash from Investing Activity'] = [-5, -5, -5, -5, -5, -5];
  const f = autoRowFromRaw(flat, 'FLAT')!;
  assert.equal(capexWorthy(f, false), false);
  assert.equal(capexWorthy(f, true), true);
});

test('a page with no yearly sales gives no row', () => { assert.equal(autoRowFromRaw({ T: {} }, 'X'), null); });

import { targetDate, groupProjects } from '../capex/core';
import { extractCapex, locationOf } from '../capex/extract';

test('target dates', () => {
  assert.equal(targetDate('Q2 FY28', '2026-11-01'), '2027-09-30');
  assert.equal(targetDate('FY27', '2026-11-01'), '2027-03-31');
  assert.equal(targetDate('March 2027', '2026-11-01'), '2027-03-31');
  assert.equal(targetDate('18 months', '2026-01-15'), '2027-07-15');
  assert.equal(targetDate(null, '2026-01-01'), null);
});

test('"commissioned" with a target still ahead is a plan, not done', () => {
  const text = 'The board approved the new plant at Hosur. The plant is to be commissioned by Q2 FY28 at a cost of Rs 200 crore.';
  const f = extractCapex(text, 'IN');
  const ev = { id: 'a1', market: 'IN' as const, ticker: 'X', company: 'X', date: '2026-11-20', source: 'NSE' as const, url: null, headline: text, text, facts: { ...f, stage: 'COMMISSIONED' as const } };
  const [p] = groupProjects([ev]);
  assert.notEqual(p.stage, 'COMMISSIONED');
  assert.equal(p.planned, true);
});

test('place names lose trailing words', () => {
  assert.equal(locationOf('new plant at Ambernath, Maharashtra One of the'), 'Ambernath, Maharashtra');
});

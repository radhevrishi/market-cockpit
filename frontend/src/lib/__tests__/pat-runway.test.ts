import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluatePatCandidate, patEligible, patFinancials, rankPatCandidates, type PatCandidate } from '../ai-screeners/pat-runway';
import type { GgStoredEntry } from '../growth-guidance';
import type { IntelEvidence } from '../intelligence/rank';
import type { InRaw } from '../screener/in-assemble';

const now = Date.parse('2026-12-19T12:00:00Z');
const annual = ['Mar 2023', 'Mar 2024', 'Mar 2025', 'Mar 2026'];
const quarters = ['Dec 2024', 'Mar 2025', 'Jun 2025', 'Sep 2025', 'Dec 2025', 'Mar 2026', 'Jun 2026', 'Sep 2026'];
const company = { t: 'EXAMPLE', n: 'Example Grid', ind: 'Heavy Electrical Equipment', sec: null, mc: 6500, perf3M: 25 };
const liquid = { ...company, tvSec: 'Producer Manufacturing', px: 100, scanPx: null, avgVol30: 300_000 };

function raw(pat: number): InRaw {
  const sales = [260, 270, 280, 290, 330, 350, 370, 390];
  return {
    v: 2, name: company.n, sector: null, industry: company.ind, bse: true,
    price: 100, mcapCr: 6500, roce: 20, cogsQ: {}, cogsA: {}, cash: {}, ann: [],
    T: {
      q: { headers: quarters, rows: { Sales: sales, 'Operating Profit': sales.map(x => x * 0.18), 'Net Profit': [22, 23, 24, 25, ...Array(4).fill(pat / 4)] } },
      a: { headers: [...annual, 'TTM'], rows: { Sales: [450, 600, 800, 1150, 1440], 'Operating Profit': [65, 85, 115, 180, 230], 'Net Profit': [60, 90, 130, 180, 9999] } },
      bs: { headers: ['Mar 2026'], rows: { 'Equity Capital': [50], Reserves: [600], Borrowings: [150] } },
      cf: { headers: annual, rows: { 'Cash from Operating Activity': [90, 110, 150, 220] } },
      r: { headers: annual, rows: { 'ROCE %': [16, 18, 19, 20] } },
    },
  };
}

const date = '2026-12-01';
const filing: IntelEvidence = { family: 'EVENT', tool: 'Order book', points: 10, line: 'Order received for grid equipment', date, url: 'https://example.test/filing.pdf', href: null };
const theme: IntelEvidence = { family: 'THEME', tool: 'Inflection Radar', points: 8, line: 'Power grid: industry inflection signal 75/100', date, url: null, href: null };
const guide: GgStoredEntry = {
  key: 'synthetic', docId: 'synthetic', date: '2025-11-02', metric: 'PAT', period: 'FY26', periodKind: 'FY',
  low: 25, high: 35, unit: '%', kind: 'MANAGEMENT_GUIDANCE', verification: 'VERIFIED',
  source: 'Example filing', sourceRank: 1, statement: 'Profit growth of 25% to 35% for FY26', growthOrigin: 'STATED',
};

test('PAT comes from four consecutive reported quarters with inclusive bounds', () => {
  assert.equal(patFinancials(raw(99.9), 'consolidated', now), null);
  assert.equal(patFinancials(raw(100), 'consolidated', now)?.patCr, 100);
  assert.equal(patFinancials(raw(400), 'standalone', now)?.basis, 'Standalone');
  assert.equal(patFinancials(raw(400.1), 'consolidated', now), null);
  const gap = raw(250);
  gap.T.q!.headers = quarters.map(q => q === 'Jun 2026' ? 'Aug 2026' : q);
  assert.equal(patFinancials(gap, 'consolidated', now), null);
  assert.equal(patFinancials(raw(250), 'consolidated', Date.parse('2027-07-14')), null);
  assert.equal(patFinancials(raw(250), 'consolidated', Date.parse('2026-09-10')), null);
});

test('cash conversion uses matching fiscal years and leaves missing debt unknown', () => {
  const f = patFinancials(raw(250), 'consolidated', now)!;
  assert.equal(f.cashYears, 2);
  assert.equal(f.cashRatio, 370 / 310);
  const missing = raw(250);
  missing.T.bs!.rows.Borrowings = [null];
  missing.T.cf!.rows['Cash from Operating Activity'] = [90, 110, 150, null];
  const filtered = patFinancials(missing, 'consolidated', Date.parse('2027-01-03'))!;
  assert.equal(filtered.debtEquity, null);
  assert.equal(filtered.cashRatio, null);
});

test('a report needs company evidence and corroboration for the highest tier', () => {
  const f = patFinancials(raw(250), 'consolidated', now)!;
  const result = evaluatePatCandidate(company, f, [filing, theme], [guide], now)!;
  assert.equal(result.tier, 'Evidence-backed');
  assert.equal(result.needed5y.toFixed(1), '32.0');
  assert.equal(result.salesAtGoalCr, 5760);
  assert.equal(result.checks.find(c => c.label === 'Management delivery')?.points, 10);
  for (const change of [{ url: 'javascript:void(0)' }, { date: '2027-01-05' }, { line: 'Letter of intent for grid equipment' }]) {
    const r = evaluatePatCandidate(company, f, [{ ...filing, ...change }, theme], [], now)!;
    assert.equal(r.tier, 'Review');
    assert.ok(!r.evidence.some(e => e.type === 'Filing'));
  }
  assert.equal(evaluatePatCandidate(company, f, [filing], [], now)?.tier, 'Review');
  assert.equal(evaluatePatCandidate(company, f, [filing, theme], [{ ...guide, verification: 'UNVERIFIED' }], now)?.checks.at(-1)?.points, 0);
  assert.equal(evaluatePatCandidate({ ...company, ind: 'Iron & Steel Products' }, f, [filing, theme], [guide], now)?.tier, 'Cycle risk');
  assert.equal(evaluatePatCandidate(company, { ...f, debtEquity: 2 }, [filing, theme], [guide], now), null);
});

test('market infrastructure can qualify; lenders and thinly traded names do not', () => {
  assert.equal(patEligible(liquid), true);
  assert.equal(patEligible({ ...liquid, avgVol30: 1000 }), false);
  assert.equal(patEligible({ ...liquid, ind: 'Housing Finance' }), false);
  assert.equal(patEligible({ ...liquid, ind: 'Exchange and Data Platform', tvSec: 'Finance' }), true);
});

test('never returns 50, keeps the best row per ticker and prioritizes stronger evidence', () => {
  const f = patFinancials(raw(250), 'consolidated', now)!;
  const base = evaluatePatCandidate(company, f, [filing, theme], [guide], now)!;
  const rows: PatCandidate[] = Array.from({ length: 60 }, (_, i) => ({ ...base, ticker: `TEST${i}`, score: 40 + i }));
  rows.push({ ...base, ticker: 'TEST59', score: 20 }, { ...base, ticker: 'CYCLE', score: 100, tier: 'Cycle risk' });
  const ranked = rankPatCandidates(rows);
  assert.equal(ranked.length, 40);
  assert.equal(new Set(ranked.map(r => r.ticker)).size, 40);
  assert.equal(ranked[0].ticker, 'TEST59');
  assert.deepEqual(ranked, rankPatCandidates(rows.reverse()));
});

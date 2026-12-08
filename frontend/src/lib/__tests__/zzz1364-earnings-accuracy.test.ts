// zzz1364 — earnings accuracy pass (live audit 8 Dec of the 10–14 Nov India sessions).
import test from 'node:test';
import assert from 'node:assert/strict';
import { indiaTopTierBaseCheck } from '../india-grade';
import { halfYearLabel } from '../india-eo-card-data';

const base = {
  salesY: null, patY: null, epsY: null, opmPct: null, opmPrevPct: null,
  salesCurCr: null, salesPrevCr: null, patCurCr: null, patPrevCr: null, epsPrev: null,
  cfoToPat: null, ocfAnnualCr: null, patAnnualCr: null, isLender: false, caveatTags: [], forensic: null, marketDriven: null,
} as any;

test('revenue too small to read holds back a top tier (BITS ₹0.44 Cr a quarter)', () => {
  const m = indiaTopTierBaseCheck({ ...base, salesCurCr: 0.44, salesPrevCr: 0.34 });
  assert.equal(m.length, 1);
  assert.match(m[0], /too small to read/);
});

test('a 4×+ jump from a tiny base is one quarter, not a business (QUESTCAP ₹1 Cr → ₹25 Cr)', () => {
  assert.match(indiaTopTierBaseCheck({ ...base, salesCurCr: 25, salesPrevCr: 1 })[0], /tiny base/);
  // a big base that doubles is fine; a small base that grows 2× is fine
  assert.deepEqual(indiaTopTierBaseCheck({ ...base, salesCurCr: 1108, salesPrevCr: 843 }), []);
  assert.deepEqual(indiaTopTierBaseCheck({ ...base, salesCurCr: 8, salesPrevCr: 4 }), []);
  // unknown figures never demote
  assert.deepEqual(indiaTopTierBaseCheck(base), []);
});

test('an investment company swinging from a loss follows markets (DHUNINV)', () => {
  const m = indiaTopTierBaseCheck({ ...base, salesCurCr: 203, salesPrevCr: 93, patCurCr: 101, patPrevCr: -33, marketDriven: 'investment company' });
  assert.match(m[0], /follows markets/);
  assert.deepEqual(indiaTopTierBaseCheck({ ...base, salesCurCr: 203, salesPrevCr: 93, patCurCr: 101, patPrevCr: -33 }), []);
});

test('half-yearly filers get an H label, quarterly filers none', () => {
  assert.equal(halfYearLabel(['Sep 2025', 'Mar 2026', 'Sep 2026']), 'H1 FY27');
  assert.equal(halfYearLabel(['Mar 2025', 'Sep 2025', 'Mar 2026']), 'H2 FY26');
  assert.equal(halfYearLabel(['Mar 2026', 'Jun 2026', 'Sep 2026']), null);
  // switched from half-yearly to quarterly: the last gap is 3 months
  assert.equal(halfYearLabel(['Sep 2025', 'Mar 2026', 'Jun 2026']), null);
  assert.equal(halfYearLabel(undefined), null);
});

import { trackRecord } from '../eo-track-record';
test('track record: entry after the filing day, excess over NIFTYBEES, split-proof chained returns', () => {
  const days = Array.from({ length: 30 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
  const sessions = days.map((d, i) => ({ d, r: { NIFTYBEES: 1.001, AAA: i === 1 ? 1.2 : 1.01, BBB: 0.99, CCC: 1 } as Record<string, number> }));
  const s = trackRecord([
    { t: 'AAA', tier: 'STRONG', fd: '2026-10-01', mc: 800, q: 'Q2 FY27' },
    { t: 'BBB', tier: 'AVOID', fd: '2026-10-01', mc: 300, q: 'Q2 FY27' },
    { t: 'ZZZ', tier: 'MIXED', fd: '2026-10-01', mc: 300, q: 'Q2 FY27' },
  ], sessions);
  assert.equal(s.noPrice, 1);
  // reaction day (10-02, +20%) is not part of the 5-session return
  assert.equal(s.byTier.STRONG.react.n, 1);
  assert.ok((s.byTier.STRONG[5].avgEx as number) > 4 && (s.byTier.STRONG[5].avgEx as number) < 5);
  assert.ok((s.byTier.AVOID[5].avgEx as number) < 0);
  assert.equal(s.investable.STRONG[5].n, 1);
  assert.equal(s.investable.AVOID[5].n, 0);
  assert.equal(s.byTier.STRONG[60].n, 0);   // not enough sessions yet
});

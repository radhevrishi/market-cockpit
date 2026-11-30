// zzz1310a — Company Lab forensic score: realistic fixture companies (clean compounder, paper earnings, receivables
// blow-up, thin data, lender), Beneish / Altman / Piotroski maths, India parsing from a real screener.in page, and how the
// forensic grade meets the overall score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { forensicReport, beneish, altman, piotroski } from '../company-lab/forensic';
import { labScore } from '../company-lab/score';
import { inAnnualRows } from '../company-lab/annual';
import { rawFromHtml } from '../screener/in-assemble';
import type { AnnualRow, ForensicYear } from '../company-lab/core';

type Y = { rev: number; ni: number; cfo: number; ta: number; debt?: number; eq?: number; recvD?: number; invD?: number; fz?: Partial<ForensicYear>; shares?: number; capex?: number };
const usRows = (ys: Y[]): AnnualRow[] => ys.map((y, i) => ({
  end: `${2020 + i}-12-31`, label: `FY${2020 + i}`, revenue: y.rev, netIncome: y.ni, eps: y.ni / 10, cfo: y.cfo, capex: -(y.capex ?? y.rev * 0.04), fcf: y.cfo - (y.capex ?? y.rev * 0.04),
  debt: y.debt ?? 0, shares: y.shares ?? 10, sbc: y.rev * 0.02, equity: y.eq ?? y.ta * 0.6,
  fz: {
    totalAssets: y.ta, curAssets: y.ta * 0.45, curLiab: y.ta * 0.2, totalLiab: y.ta * 0.4, retained: y.ta * 0.35,
    recv: y.recvD != null ? (y.recvD / 365) * y.rev : y.rev * 0.15, inv: y.invD != null ? (y.invD / 365) * y.rev * 0.6 : y.rev * 0.1, payables: y.rev * 0.08,
    ppe: y.ta * 0.3, dep: y.rev * 0.04, sga: y.rev * 0.2, gm: 40, ebit: y.ni * 1.35, pbt: y.ni * 1.3, tax: y.ni * 0.3, interest: (y.debt ?? 0) * 0.05,
    otherIncome: y.ni * 0.05, cash: y.ta * 0.1, ...y.fz,
  },
}));

// A clean compounder: revenue +15% a year, cash ≥ profit, steady working capital, no debt.
const clean = usRows([0, 1, 2, 3, 4, 5].map((i) => { const rev = 1000 * 1.15 ** i, ni = rev * 0.12; return { rev, ni, cfo: ni * 1.15, ta: rev * 0.9 }; }));
// Paper earnings: profit up fast, operating cash shrinking, receivables blowing up, shares issued.
const paper = usRows([0, 1, 2, 3, 4, 5].map((i) => { const rev = 500 * 1.3 ** i, ni = rev * (0.1 + i * 0.02); return { rev, ni, cfo: 60 - i * 15, ta: rev * 1.1, recvD: 60 + i * 25, shares: 10 * 1.08 ** i }; }));
// Receivables blow-up only (cash still OK-ish).
const recvBlow = usRows([0, 1, 2, 3, 4, 5].map((i) => { const rev = 800 * 1.1 ** i, ni = rev * 0.1; return { rev, ni, cfo: ni * 0.9, ta: rev, recvD: i < 3 ? 70 : 70 + (i - 2) * 30 }; }));

test('a clean compounder grades CLEAN and earns no serious family', () => {
  const f = forensicReport({ market: 'US', industry: 'Software', rows: clean, cap: 5000, dilution: 1, dilutionText: '+1%' });
  assert.equal(f.grade, 'CLEAN', `${f.score} ${f.reasons.join(' | ')}`);
  assert.deepEqual(f.severe, []);
  assert.ok(f.known >= 15, `known ${f.known}`);
  assert.equal(f.checks.find((c) => c.id === 'cash5')!.state, 'pass');
  assert.equal(f.checks.find((c) => c.id === 'promoter')!.avail, false);   // USA: insider data not in our data
});

test('a paper-earnings company is a RED FLAG with the cash and working-capital families serious', () => {
  const f = forensicReport({ market: 'US', industry: 'Electronic Components', rows: paper, cap: 2000, dilution: 36, dilutionText: '+36%' });
  assert.equal(f.grade, 'RED FLAG', `${f.score} ${f.reasons.join(' | ')}`);
  assert.ok(f.severe.includes('cash') && f.severe.includes('wc'));
  assert.ok(f.score! <= 35);
  assert.match(f.reasons[0], /^✗/);
  assert.equal(f.checks.find((c) => c.id === 'gap')!.state, 'fail');
});

test('a receivables blow-up alone makes one serious family → CONCERN at most', () => {
  const f = forensicReport({ market: 'US', industry: 'Machinery', rows: recvBlow, cap: 900, dilution: 0 });
  assert.equal(f.checks.find((c) => c.id === 'recv')!.state, 'fail');
  assert.deepEqual(f.severe, ['wc']);
  assert.ok(f.score! <= 55 && f.score! >= 35, String(f.score));
  assert.equal(f.grade, 'CONCERN');
});

test('thin data: no grade, no score, never a fail; missing figures are NOT KNOWN', () => {
  const rows: AnnualRow[] = [{ end: '2025-03-28', label: 'Mar 2025', revenue: 100, netIncome: 10, eps: 1, cfo: null, capex: null, fcf: null, debt: null, shares: null, sbc: null }];
  const f = forensicReport({ market: 'IN', industry: 'Textiles', rows, cap: 300 });
  assert.equal(f.grade, 'NOT ENOUGH DATA'); assert.equal(f.score, null); assert.equal(f.scoreForOverall, null);
  assert.ok(f.checks.every((c) => c.state === 'unknown'));
  // and the overall score is unchanged by a missing forensic read
  const base = { revQ: 30, accel: 'steady', epsG: 30, revY: 25, r40: 35, om: 15, omChg: 1, gmChg: 0, fcfPassed: 4, fcfKnown: 7, fcfM: 5, cfoPat: 0.9, de: 0.3, squeeze: 'Low', dilution: 1, stage: 2, tt: 5, rs: 80 } as const;
  assert.equal(labScore({ ...base, forensic: { score: null, grade: f.grade, scoreForOverall: null } }).score, labScore({ ...base }).score);
});

test('lenders: cash-flow based checks do not apply and are left out of coverage', () => {
  const f = forensicReport({ market: 'IN', industry: 'Banks - Private Sector', rows: clean, cap: 5000, dilution: 2 });
  assert.equal(f.lender, true);
  for (const id of ['cash3', 'sloan', 'recv', 'beneish', 'altman']) { const c = f.checks.find((x) => x.id === id)!; assert.equal(c.state, 'unknown'); assert.equal(c.avail, false); }
});

test('Beneish needs 6 of 8 inputs and names the missing ones; fast growth alone does not fail it', () => {
  const b = beneish(clean)!;
  assert.equal(b.known, 8); assert.ok(b.m! < -1.78, String(b.m));
  // India-style rows: no current assets split and no overheads → AQI and SGAI missing, still 6 known
  const india = clean.map((r) => ({ ...r, fz: { ...r.fz, curAssets: null, sga: null, otherLiab: r.fz!.curLiab, curLiab: null } }));
  const bi = beneish(india)!;
  assert.equal(bi.known, 6); assert.deepEqual(bi.missing.sort(), ['AQI', 'SGAI']); assert.ok(bi.m != null);
  // hyper growth (+80%) with clean receivables / margins → M can exceed −1.78 but the check WARNs, not fails
  const fast = usRows([0, 1, 2, 3].map((i) => { const rev = 100 * 1.8 ** i, ni = rev * 0.1; return { rev, ni, cfo: ni, ta: rev }; }));
  const ff = forensicReport({ market: 'US', industry: 'Software', rows: fast, cap: 900, dilution: 0 });
  assert.notEqual(ff.checks.find((c) => c.id === 'beneish')!.state, 'fail');
  assert.equal(beneish([clean[0]]), null);
});

test('Altman: Z for US manufacturers (market value), Z′′ elsewhere; zones', () => {
  const L = clean[clean.length - 1];
  assert.equal(altman(L, 'US', 'Industrial Machinery/Components', 5000)!.kind, 'Z');
  const z2 = altman(L, 'US', 'Software', 5000)!;
  assert.equal(z2.kind, "Z''"); assert.equal(z2.zone, 'safe');
  const dist = altman({ ...L, equity: 50, fz: { ...L.fz, curAssets: 100, curLiab: 400, retained: -600, ebit: -50, totalLiab: 1500, totalAssets: 1600 } }, 'US', 'Software', 100)!;
  assert.equal(dist.zone, 'distress');
});

test('Piotroski from yearly figures, with a snapshot fallback when ours cannot be worked out', () => {
  const p = piotroski(clean);
  assert.equal(p.known, 9); assert.ok(p.f! >= 5);
  const f = forensicReport({ market: 'US', industry: 'x', rows: clean.map((r) => ({ ...r, fz: undefined })), cap: null, snapshotFs: 7 });
  assert.equal(f.piotroski.from, 'screener'); assert.equal(f.piotroski.f, 7);
});

test('India: a real screener.in page (KMEW) parses into forensic figures and gives a forensic read', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'screener-company-kmew.html'), 'utf8');
  const rows = inAnnualRows(rawFromHtml(html, {}));
  const L = rows[rows.length - 1];
  assert.equal(L.label, 'Mar 2026'); assert.equal(L.fz?.pbt, 77); assert.equal(L.fz?.interest, 14); assert.equal(L.fz?.otherIncome, 19);   // last full year, not the TTM column
  assert.ok(L.fz?.totalAssets! > 0); assert.ok(L.fz?.recvDays != null); assert.equal(L.fz?.lender, false);
  assert.ok(Math.abs((L.fz?.tax ?? 99) - -0.8) < 0.3);   // Tax % −1 on the page
  const f = forensicReport({ market: 'IN', industry: 'Industrial', rows, cap: 4000, dilution: 3 });
  assert.ok(f.score != null && f.known >= 10, `${f.score} ${f.known}`);
  // checks India never has are not counted against coverage
  for (const id of ['sbc', 'shortDebt', 'oneOff', 'intang']) assert.equal(f.checks.find((c) => c.id === id)!.avail, false);
  for (const c of f.checks) assert.ok(['pass', 'warn', 'fail', 'unknown'].includes(c.state));
});

test('India promoter selling: −5 pts in a year fails, −2 warns', () => {
  const s = (chg: number) => forensicReport({ market: 'IN', industry: 'Chemicals', rows: clean, cap: 800, promChg: chg }).checks.find((c) => c.id === 'promoter')!.state;
  assert.equal(s(-6), 'fail'); assert.equal(s(-2.5), 'warn'); assert.equal(s(0.4), 'pass');
});

test('overall score: forensic joins safety, RED FLAG caps at 55, CONCERN at 65; caps never add', () => {
  const base = { revQ: 45, accel: 'accelerating', epsG: 60, revY: 40, r40: 55, om: 20, omChg: 3, gmChg: 1, fcfPassed: 6, fcfKnown: 7, fcfM: 10, cfoPat: 1.1, de: 0.2, squeeze: 'Low', dilution: 1, stage: 2, tt: 6, rs: 92 } as const;
  const none = labScore({ ...base }).score!;
  const good = labScore({ ...base, forensic: { score: 92, grade: 'CLEAN', scoreForOverall: 92 } });
  const red = labScore({ ...base, forensic: { score: 30, grade: 'RED FLAG', scoreForOverall: 30 } });
  const concern = labScore({ ...base, forensic: { score: 50, grade: 'CONCERN', scoreForOverall: 50 } });
  assert.ok(none > 65);
  assert.ok(good.score! >= none - 1, `${good.score} vs ${none}`);
  assert.ok(red.score! <= 55); assert.ok(red.caps.some((c) => /forensic red flag/.test(c)));
  assert.ok(concern.score! <= 65);
  const both = labScore({ ...base, redFlags: ['Paper earnings'], forensic: { score: 30, grade: 'RED FLAG', scoreForOverall: 30 } });
  assert.ok(both.score! <= 55 && both.score! >= 50, `caps take the lowest, not a sum: ${both.score}`);
  assert.ok(good.pillars.find((p) => p.id === 'safety')!.why.some((w) => /forensic 92/.test(w)));
});

test('scoreForOverall leaves out the share-count check the safety pillar already holds', () => {
  const f = forensicReport({ market: 'US', industry: 'Software', rows: clean, cap: 5000, dilution: 40, dilutionText: '+40%' });
  assert.equal(f.checks.find((c) => c.id === 'dilution')!.state, 'fail');
  assert.ok(f.scoreForOverall! > f.score!, `${f.scoreForOverall} > ${f.score}`);
});

test('wired: card field, Forensic column in layouts, card tab', () => {
  const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');
  assert.match(read('lib/company-lab/server.ts'), /card\.forensic = forensicReport\(/);
  const ct = read('app/(dashboard)/company-lab/compare-table.tsx');
  assert.match(ct, /id: 'forensic'/); assert.match(ct, /'Cash quality': \{ cols: \['score', 'forensic'/); assert.match(ct, /forensicAdded/);
  assert.match(read('app/(dashboard)/company-lab/page.tsx'), /'🔍 Forensic'/);
});

// zzz1419 — the forensic score: real companies that failed (accounts of the year BEFORE), healthy ones, missing data, both markets'
// hooks, and the two pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forensicBand, forensicLender, forensicRisk, forensicRowFields, forensicTip, readForensic, type FrYear } from '../forensic-risk';
import { inFiguresFromRaw, type InRaw } from '../screener/in-assemble';
import { FRAME_PLAN, INTEREST, usFigures, type FrameData } from '../screener/sec-assemble';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
// screener.in, ₹ crore, newest year first: assets, other liabilities, borrowings, equity capital, reserves, operating profit,
// depreciation, interest, net profit, operating cash, investing cash, debtor days
const RAW: Record<string, number[][]> = {
  JET: [[13006, 11742, 8403, 114, -7253, 156, 621, 849, -636, 1710, -362, 19], [12914, 10341, 9078, 114, -6619, 1534, 672, 859, 1499, 1011, 1600, 21], [17914, 12312, 10813, 114, -5324, 2350, 996, 885, 1212, 2512, -717, 26]],
  RCOM: [[96061, 18431, 49061, 1244, 27325, -383, 821, 255, -1283, -388, 812, 181], [101526, 23031, 46912, 1244, 30339, 7252, 4484, 2924, 660, 14106, -14950, 43], [91284, 13520, 39828, 1244, 36692, 7194, 3817, 2755, 623, 3158, -3126, 72]],
  ALOK: [[32706, 5511, 25506, 1358, 331, -1325, 561, 3442, -3083, -3032, -100, 421], [33383, 6791, 22037, 1358, 3197, -2696, 1063, 2874, -4357, -3006, 449, 171], [29941, 8290, 18009, 1377, 2265, 5042, 1522, 3513, 258, 3839, 156, 116]],
  MANPASAND: [[1234, 80, 0, 57, 1096, 140, 74, 1, 73, 146, -623, 39], [661, 59, 0, 50, 552, 111, 57, 6, 50, 82, -312, 47], [350, 43, 117, 38, 153, 64, 21, 11, 30, 53, -158, 61]],
  PIDILITE: [[12076, 3286, 382, 51, 8356, 2708, 341, 51, 1747, 2724, -1769, 49], [10505, 2902, 391, 51, 7161, 1986, 270, 48, 1289, 1558, -899, 47], [9494, 2675, 416, 51, 6353, 1856, 240, 42, 1207, 955, -558, 53]],
};
const yr = (r: number[]): FrYear => ({ assets: r[0], liab: r[1] + r[2], equity: r[3] + r[4], debt: r[2], ebit: r[5] - r[6], ebitda: r[5], interest: r[7], profit: r[8], cfo: r[9], fcf: r[9] + r[10], recvDays: r[11] });
const score = (k: string) => forensicRisk('IN', RAW[k].map(yr))!;
function page(k: string, over: Partial<InRaw> = {}): InRaw {
  const H = ['Mar 2016', 'Mar 2017', 'Mar 2018'], col = (i: number) => [...RAW[k]].reverse().map((r) => r[i]);
  const t = (rows: Record<string, number[]>) => ({ headers: H, rows }) as any;
  return { v: 2, name: k, sector: null, industry: null, bse: false, price: null, mcapCr: null, roce: null, cogsQ: {}, cogsA: {}, cash: {}, ann: [],
    T: { q: null, a: t({ Sales: [100, 100, 100], 'Operating Profit': col(5), Depreciation: col(6), Interest: col(7), 'Net Profit': col(8) }),
      bs: t({ 'Equity Capital': col(3), Reserves: col(4), Borrowings: col(2), 'Other Liabilities': col(1), 'Total Assets': col(0) }),
      cf: t({ 'Cash from Operating Activity': col(9), 'Cash from Investing Activity': col(10) }), r: t({ 'Debtor Days': col(11) }) }, ...over };
}

test('zzz1419 collapsed companies were in danger a year before; a healthy one is strong', () => {
  assert.equal(score('JET').score, 16);
  assert.equal(score('RCOM').score, 26);
  assert.equal(score('ALOK').score, 0);
  for (const k of ['JET', 'RCOM', 'ALOK']) assert.equal(forensicBand(score(k).score), 'DANGER', k);
  assert.equal(score('PIDILITE').score, 100);
});
test('zzz1419 known limit: a fraud with clean accounts is NOT caught (the text on the page says so)', () => {
  assert.equal(score('MANPASAND').score, 100);
  assert.match(forensicTip(readForensic({ fsc: 100, fscK: '12/13' }, 'IN')!), /cannot see fraud/);
});
test('zzz1419 India: the stored page gives the same score as the figures', () => {
  const f = inFiguresFromRaw(page('JET')).fr!;
  assert.equal(f.at, 'Mar 2018'); assert.equal(f.lender, false);
  assert.deepEqual(forensicRisk('IN', f.years), score('JET'));
  // a balance sheet without the yearly profit (a September half-year) is not used
  const half = page('JET'); half.T.bs = { headers: ['Mar 2016', 'Mar 2017', 'Mar 2018', 'Sep 2018'], rows: Object.fromEntries(Object.entries(half.T.bs!.rows).map(([k, v]) => [k, [...v, 1]])) } as any;
  assert.equal(inFiguresFromRaw(half).fr!.at, 'Mar 2018');
  const bank = page('JET'); (bank.T.a as any).rows = { Revenue: [1, 1, 1], 'Financing Profit': [1, 1, 1], 'Net Profit': [1, 1, 1] };
  assert.equal(inFiguresFromRaw(bank).fr!.lender, true);
  assert.equal(inFiguresFromRaw({ ...page('JET'), T: { q: null, a: null, bs: null, cf: null, r: null } }).fr, null);
});
test('zzz1419 USA: score from SEC frames, liabilities worked out when not filed, interest under any of its names', () => {
  const fd: FrameData = {}, put = (c: string, p: string, v: number) => { ((fd[c] ||= {})[p] ||= {})[1] = { v: v * 1e6, ...(p.length === 6 ? { s: `${p.slice(2)}-01-01`, e: `${p.slice(2)}-12-31` } : {}) }; };
  const years = ['CY2025', 'CY2024', 'CY2023', 'CY2022'], instants = ['CY2025Q4I', 'CY2025Q3I', 'CY2025Q2I', 'CY2025Q1I', 'CY2024Q4I', 'CY2024Q3I', 'CY2024Q2I', 'CY2024Q1I', 'CY2023Q4I'];
  [[1000, 950, -80, 60], [1000, 800, -40, 55], [1000, 700, -10, 50]].forEach(([assets, liab, ni, int], i) => {
    const y = years[i], I = `${y}Q4I`;
    put('Revenues', y, 500); put('OperatingIncomeLoss', y, 20 - i); put('NetIncomeLoss', y, ni); put(INTEREST[1], y, int); put('NetCashProvidedByUsedInOperatingActivities', y, -30);
    put('PaymentsToAcquirePropertyPlantAndEquipment', y, 10); put('Assets', I, assets); put('StockholdersEquity', I, assets - liab); put('LongTermDebtNoncurrent', I, 600);
    put('CashAndCashEquivalentsAtCarryingValue', I, 20); put('AssetsCurrent', I, 100); put('LiabilitiesCurrent', I, 200);
  });
  const fr = usFigures(fd, 1, { quarters: ['CY2025Q4', 'CY2025Q3', 'CY2025Q2', 'CY2025Q1'], years, instants }).fr!;
  assert.equal(fr.at, '2025-12-31');
  assert.equal(fr.years[0]!.liab, 950); assert.equal(fr.years[0]!.interest, 60); assert.equal(fr.years[2]!.profit, -10); assert.equal(fr.years[0]!.fcf, -40);
  const r = forensicRisk('US', fr.years, 100)!;
  assert.equal(r.score, 0);
  assert.deepEqual(new Set(r.warnings.map((w) => w[0])), new Set(['liab', 'cover', 'cash', 'hole', 'repay', 'debt', 'equity', 'liabUp', 'loss', 'short', 'mcap']));
  for (const c of INTEREST) assert.ok(FRAME_PLAN.some((p) => p[0] === c && p[3] === 'a'), c);
});
test('zzz1419 missing figures never count as a pass or a fail; too few = no score', () => {
  const full = score('JET');
  const noCash = forensicRisk('IN', RAW.JET.map(yr).map((y) => ({ ...y, cfo: null, fcf: null })))!;
  assert.ok(noCash.known < full.known); assert.ok(!noCash.warnings.some((w) => ['cash', 'hole', 'borrow'].includes(w[0])));
  assert.equal(forensicRisk('IN', [{ ...yr(RAW.JET[0]), interest: null, cfo: null, fcf: null, recvDays: null, profit: null }]), null);
  assert.equal(forensicRisk('IN', []), null);
  assert.equal(forensicRisk('US', [{ ...yr(RAW.JET[0]), assets: 0 }]), null);
  assert.deepEqual(forensicRowFields('IN', null, { marketCap: 5, lender: false }), { fscN: 'thin' });
});
test('zzz1419 a worse figure never raises the score', () => {
  const base = RAW.PIDILITE.map(yr), s = (y0: Partial<FrYear>, mc = 1e6) => forensicRisk('IN', [{ ...base[0], ...y0 }, base[1], base[2]], mc)!.score;
  let last = 101;
  for (const liab of [3000, 8500, 9500, 11000, 13000]) { const v = s({ liab }); assert.ok(v <= last); last = v; }
  for (const bad of [{ cfo: -5 }, { profit: -5 }, { ebit: -5 }, { recvDays: 200 }, { equity: -1 }]) assert.ok(s(bad) < s({}), JSON.stringify(bad));
  assert.ok(s({}, 1000) < s({}, 1e6));
});
test('zzz1419 bands and lenders', () => {
  assert.deepEqual([0, 40, 41, 60, 61, 79, 80, 100].map(forensicBand), ['DANGER', 'DANGER', 'WEAK', 'WEAK', 'OK', 'OK', 'STRONG', 'STRONG']);
  for (const i of ['Major Banks', 'Private Sector Bank', 'Non Banking Financial Company (NBFC)', 'Housing Finance Company', 'Life Insurance', 'Property-Casualty Insurers', 'Real Estate Investment Trusts', 'Blank Checks', 'Savings Institutions', 'Stockbroking & Allied', 'Finance: Consumer Services', 'Investment Managers', 'Microfinance Institutions']) assert.equal(forensicLender('x', i), true, i);
  for (const i of ['Computer Software: Prepackaged Software', 'Airline', 'Semiconductors', 'Residential, Commercial Projects', 'Capital Goods', 'Medical/Dental Instruments', 'Pharmaceuticals', 'Trading & Distributors', 'Biotechnology: Pharmaceutical Preparations']) assert.equal(forensicLender('x', i), false, i);
  assert.equal(readForensic(forensicRowFields('US', null, { marketCap: 1, lender: true }), 'US')!.score, null);
});
test('zzz1419 stored on the row and read back in plain words, biggest warning first', () => {
  const row = forensicRowFields('IN', { at: 'Mar 2018', years: RAW.JET.map(yr) }, { marketCap: 1000, lender: false, now: Date.parse('2018-12-01') });
  const f = readForensic(JSON.parse(JSON.stringify(row)), 'IN')!;
  assert.equal(f.band, 'DANGER'); assert.equal(f.at, 'Mar 2018');
  assert.match(f.warnings[0].text, /Owes more than it owns/);
  assert.deepEqual(f.warnings.map((w) => w.points), f.warnings.map((w) => w.points).sort((a, b) => b - a));
  assert.equal(f.score, Math.max(0, 100 - f.warnings.reduce((s, w) => s + w.points, 0)));
  assert.equal(readForensic({ t: 'X' }, 'IN').score, null);   // a snapshot built before the score
});
test('zzz1419 both pages show it, and a filter that hides names also gives the reason', () => {
  const cc = read('components/command-center/CommandCenter.tsx'), tg = read('app/(dashboard)/transformational-gainers/page.tsx');
  assert.match(cc, /th\('fsc','Forensic'\)/); assert.match(tg, /tg-forensic/);
  for (const s of [cc, tg]) { assert.match(s, /band !== 'DANGER'/); assert.match(s, /label: 'Forensic score not in the danger zone'/); assert.match(s, /<ForensicPanel/); }
  assert.match(read('app/api/v1/stock-screener/route.ts'), /SLIM_FR = \['fsc', 'fscH', 'fscAt', 'fscW', 'fscK', 'fscM', 'fscQ', 'fscN'\]/);
});

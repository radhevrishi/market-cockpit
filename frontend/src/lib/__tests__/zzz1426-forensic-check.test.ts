// zzz1426 — "are you sure your forensic scores are correct?": years before group accounts, accounts that are too old, what a high
// score says, cash notes without points, and yearly accounts from a company's own SEC file (GAAP, IFRS, other currencies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountsAgeDays, forensicCashNotes, forensicRisk, forensicRowFields, forensicTip, readForensic, FR_WORD, type FrYear } from '../forensic-risk';
import { inFiguresFromRaw, type InRaw } from '../screener/in-assemble';
import { betterForensic, capIn, factsDue, forensicFromFacts, FORENSIC_FACTS_VERSION, OLD_CIK } from '../screener/forensic-facts';
import { FACTS } from './fixtures/zzz1426-facts';

const NOW = Date.parse('2026-12-22');
const good = (over: Partial<FrYear> = {}): FrYear => ({ assets: 1000, liab: 300, equity: 700, debt: 100, ebit: 150, ebitda: 180, interest: 10, profit: 100, cfo: 120, fcf: 60, recvDays: 40, curA: 400, curL: 150, ...over } as FrYear);

test('zzz1426 a parent-only year "(S)" counts as an earlier year; the newest year is never one', () => {
  const headers = ['Mar 2024 (S)', 'Mar 2025', 'Mar 2026'], t = (rows: Record<string, number[]>, h = headers) => ({ headers: h, rows }) as any;
  const raw = { v: 2, name: 'X', sector: null, industry: null, bse: false, price: null, mcapCr: null, roce: null, cogsQ: {}, cogsA: {}, cash: {}, ann: [],
    T: { q: null, a: t({ Sales: [100, 100, 100], 'Operating Profit': [60, 80, 100], Depreciation: [5, 6, 7], Interest: [10, 11, 12], 'Net Profit': [30, 47, 62] }),
      bs: t({ 'Equity Capital': [48, 53, 67], Reserves: [360, 500, 850], Borrowings: [290, 320, 471], 'Other Liabilities': [70, 80, 90], 'Total Assets': [768, 953, 1478] }),
      cf: t({ 'Cash from Operating Activity': [-20, 30, 40], 'Cash from Investing Activity': [-90, -60, -140] }), r: t({ 'Debtor Days': [30, 31, 32] }) } } as unknown as InRaw;
  const fr = inFiguresFromRaw(raw).fr!;
  assert.equal(fr.at, 'Mar 2026');
  assert.deepEqual(fr.years.map((y) => y!.debt), [471, 320, 290]);
  assert.equal(forensicRisk('IN', fr.years)!.unread.includes('borrow'), false);
  // debt +62% while three years burned cash: the check that stayed unread without the third year
  assert.ok(forensicRisk('IN', fr.years)!.warnings.some((w) => w[0] === 'borrow'));
  const without = forensicRisk('IN', [fr.years[0], fr.years[1], null])!;
  assert.ok(without.unread.includes('borrow')); assert.ok(without.score > forensicRisk('IN', fr.years)!.score);
});

test('zzz1426 accounts older than 20 months are not scored, and the reason says so', () => {
  assert.equal(accountsAgeDays('Mar 2026', Date.parse('2026-03-31')), 0);
  assert.equal(accountsAgeDays('2025-12-31', Date.parse('2026-12-31')), 365);
  assert.equal(accountsAgeDays('junk'), null);
  const f = (at: string) => forensicRowFields('US', { at, years: [good(), good(), good()] }, { marketCap: 1e5, lender: false, now: NOW });
  assert.equal(typeof f('2025-06-30').fsc, 'number');
  assert.deepEqual(f('2024-12-31'), { fscN: 'old', fscAt: '2024-12-31' });
  const r = readForensic(f('2024-12-31'), 'US')!;
  assert.equal(r.score, null); assert.match(r.note, /20 months old \(2024-12-31\)\.$/);
});

test('zzz1426 a high score says "Low risk", and weak cash is shown next to it without taking points', () => {
  assert.equal(FR_WORD.STRONG, 'Low risk');
  const years = [good({ cfo: 20, fcf: -60, equity: 1000 }), good({ cfo: 40, fcf: -50 }), good({ cfo: 30, fcf: -40, equity: 500 })];
  assert.deepEqual(forensicCashNotes(years), [['conv', 0.3], ['fcf3', -150], ['issue', 0.6]]);
  const row = forensicRowFields('IN', { at: 'Mar 2026', years }, { marketCap: 1e5, lender: false, now: NOW });
  const f = readForensic(JSON.parse(JSON.stringify(row)), 'IN')!;
  assert.equal(f.score, 100 - f.warnings.reduce((s, w) => s + w.points, 0));
  assert.match(f.notes[0], /Only 30% of three years of profit arrived as cash/);
  assert.match(forensicTip(f), /bankruptcy check/); assert.match(forensicTip(f), /no points off/);
  // healthy cash, or a year missing: no note
  assert.deepEqual(forensicCashNotes([good({ equity: 900 }), good({ equity: 800 }), good()]), []);
  assert.deepEqual(forensicCashNotes([good({ cfo: 1 }), good({ cfo: 1 }), null]), []);
});

test('zzz1426 checks that could not be read are named', () => {
  const f = readForensic(forensicRowFields('IN', { at: 'Mar 2026', years: [good({ interest: null }), good(), good()] }, { marketCap: 1e5, lender: false, now: NOW }), 'IN')!;
  assert.ok(f.unread.includes('interest cover')); assert.match(forensicTip(f), /with them the score could be lower/);
});

test('zzz1426 SEC file: GAAP, a trailing year in a 10-Q is no fiscal year, restated figures win', () => {
  const x = forensicFromFacts(FACTS.gaap)!;
  assert.equal(x.at, '2025-12-31'); assert.equal(x.cur, 'USD');
  assert.deepEqual(x.years.map((y) => y?.assets), [1000, 900, 800]);
  assert.equal(x.years[1]!.profit, 45);   // 50 first, 45 in the next report
  assert.equal(x.years[0]!.fcf, 70); assert.equal(x.years[0]!.debt, 300);
});
test('zzz1426 SEC file: IFRS in euros keeps its currency; the dollar market value is turned into euros, or stays unread', () => {
  const x = forensicFromFacts(FACTS.ifrs)!;
  assert.equal(x.cur, 'EUR'); assert.equal(x.years[0]!.debt, 200); assert.equal(x.years[0]!.liab, 600);
  assert.equal(Math.round(capIn(1150, 'EUR', new Map([['EUR', 1.15]]))!), 1000);
  assert.equal(capIn(1150, 'EUR', new Map()), null); assert.equal(capIn(1150, 'USD', new Map()), 1150);
});
test('zzz1426 SEC file: debt filed under a name we do not read = unknown, never zero', () => {
  assert.equal(forensicFromFacts(FACTS.odd)!.years[0]!.debt, null);
  assert.equal(forensicFromFacts(FACTS.none)!.years[0]!.debt, 0);
  assert.equal(forensicFromFacts({ facts: {} }), null);
  assert.equal(OLD_CIK.XOM, 34088);
});
test('zzz1426 newer accounts win; for the same year the fuller reading; the company\'s own file on a tie', () => {
  const k = (x: { at: string | null; n: number }) => x.n, a = { at: '2025-12-31', n: 8 };
  assert.equal(betterForensic(a, { at: '2026-09-30', n: 7 }, k)!.at, '2026-09-30');
  assert.equal(betterForensic(a, { at: '2024-12-31', n: 12 }, k), a);
  assert.equal(betterForensic(a, { at: '2025-12-28', n: 12 }, k)!.n, 12);
  assert.notEqual(betterForensic(a, { at: '2025-12-31', n: 8 }, k), a);   // zzz1433
  assert.equal(betterForensic(a, { at: '2025-12-31', n: 7 }, k), a);
  assert.equal(betterForensic(a, null, k), a); assert.equal(betterForensic(null, a, k), a);
  const c = { ver: FORENSIC_FACTS_VERSION, read: new Date(NOW - 3 * 86_400_000).toISOString() };
  assert.equal(factsDue(c, NOW), false); assert.equal(factsDue({ ...c, ver: 0 }, NOW), true); assert.equal(factsDue(c, NOW + 12 * 86_400_000), true); assert.equal(factsDue(undefined), true);
});

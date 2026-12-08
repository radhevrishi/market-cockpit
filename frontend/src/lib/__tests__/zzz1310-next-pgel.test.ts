// zzz1310b — Next PGEL score: fixtures modelled on the owner's PGEL study and candidate table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextPgelOf, pgelInputFrom, pgelForBoard, runwayScore, yearsFromInRaw, promHistoryFromInRaw, PGEL_MIN_FILTER, type PgelInput, type PgelYear } from '../transformational/next-pgel';

const yr = (label: string, o: Partial<PgelYear>): PgelYear => ({ label, sales: null, op: null, dep: null, np: null, eps: null, interest: null, borrowings: null, equityCap: null, reserves: null, netBlock: null, cwip: null, cfo: null, cfi: null, debtorDays: null, wcDays: null, roce: null, ...o });
const base = (o: Partial<PgelInput>): PgelInput => ({
  market: 'IN', ticker: 'X', company: 'X Ltd', marketCap: null, theme: null, industry: null, texts: [], kinds: [], official: true, durationYears: false,
  orderToRevenuePct: null, orderEvents: 0, dilution: false, facts: { revenueYoY: null, patYoY: null, marginNow: null, marginPrior: null, cfoToPat: null },
  snap: null, years: [], promHistory: [], guidance: { raised: null, cut: null }, ...o,
});

// PGEL around 2021: plastics + tooling → ODM washing machines, AC indoor units with in-house heat-exchanger coils, Tier-1 AC customer
const PGEL_YEARS: PgelYear[] = [
  yr('Mar 2018', { sales: 399, op: 25, dep: 12, np: 4, eps: 2.4, interest: 14, borrowings: 170, equityCap: 16, reserves: 120, netBlock: 210, cwip: 10, cfo: 20, cfi: -30, debtorDays: 55, wcDays: 40, roce: 6 }),
  yr('Mar 2019', { sales: 512, op: 33, dep: 14, np: 7, eps: 4.2, interest: 15, borrowings: 180, equityCap: 16, reserves: 140, netBlock: 230, cwip: 12, cfo: 30, cfi: -35, debtorDays: 56, wcDays: 42, roce: 8 }),
  yr('Mar 2020', { sales: 640, op: 42, dep: 16, np: 3, eps: 1.6, interest: 16, borrowings: 188, equityCap: 16, reserves: 157, netBlock: 254, cwip: 15, cfo: 35, cfi: -45, debtorDays: 58, wcDays: 44, roce: 9 }),
  yr('Mar 2021', { sales: 703, op: 58, dep: 17, np: 12, eps: 6.0, interest: 14, borrowings: 185, equityCap: 16, reserves: 173, netBlock: 273, cwip: 30, cfo: 60, cfi: -45, debtorDays: 62, wcDays: 46, roce: 12 }),
];
const PGEL_TEXTS = [
  'Commercial production commenced at the new AC indoor-unit line; heat-exchanger coils now made in-house (backward integration)',
  'ODM washing-machine platform: designed and developed a second fully automatic platform; customer qualification completed',
  'Repeat orders from a Tier-1 AC customer; product business reached 28% of total revenue',
];

test('PGEL-2021-like small manufacturer scores high, several milestones', () => {
  const r = nextPgelOf(base({ marketCap: 800, theme: 'Electronics / EMS / semiconductors', industry: 'Consumer Electronics', texts: PGEL_TEXTS, kinds: ['NEW_BUSINESS', 'CAPACITY', 'ORDERS'], orderEvents: 2,
    snap: { ps: 1.1, pe: 35, de: 0.6, revTTMYoY: 12, roceFY: 12, roceP: 9, prom: 58 }, years: PGEL_YEARS, promHistory: [58, 58, 58, 58, 58] }));
  assert.ok(r.score >= PGEL_MIN_FILTER, `score ${r.score}`);
  assert.ok(r.stage >= 3, r.stageLabel);
  const s = Object.fromEntries(r.tests.map((t) => [t.id, t.state]));
  assert.equal(s.valueChain, 'PASS'); assert.equal(s.backward, 'PASS'); assert.equal(s.customer, 'PASS'); assert.equal(s.revenueMix, 'PASS'); assert.equal(s.capacity, 'PASS');
  assert.ok((r.columns.runway ?? 0) >= 8);
  assert.equal(r.tests.length, 10);
});

test('the same story in a large company is capped at 45', () => {
  const r = nextPgelOf(base({ marketCap: 52_000, theme: 'Electronics / EMS / semiconductors', industry: 'Consumer Electronics', texts: PGEL_TEXTS, kinds: ['NEW_BUSINESS', 'CAPACITY'], orderEvents: 2, years: PGEL_YEARS }));
  assert.ok(r.score <= 45, `score ${r.score}`);
  assert.equal(r.large, true);
  assert.match(r.verdict, /Large company/);
  assert.ok((r.columns.runway ?? 10) <= 2);
});

test('pure order-flow EPC company with weak figures scores low', () => {
  const r = nextPgelOf(base({ marketCap: 3000, theme: 'Infrastructure / construction / EPC', industry: 'Civil Construction', texts: ['Bagged order worth ₹500 Cr from NHAI for a highway project'], kinds: ['ORDERS'], orderEvents: 1, orderToRevenuePct: 15,
    snap: { ps: 0.8, pe: 22, de: 1.8, debtEbitdaA: 4.5 },
    years: [
      yr('Mar 2023', { sales: 3600, op: 430, dep: 40, np: 180, eps: 10, interest: 150, borrowings: 1500, equityCap: 50, reserves: 1100, netBlock: 600, cfo: 50, cfi: -60, debtorDays: 90, wcDays: 120, roce: 15 }),
      yr('Mar 2024', { sales: 3700, op: 400, dep: 42, np: 160, eps: 9, interest: 170, borrowings: 1700, equityCap: 50, reserves: 1250, netBlock: 610, cfo: 20, cfi: -50, debtorDays: 100, wcDays: 130, roce: 13 }),
      yr('Mar 2025', { sales: 3750, op: 360, dep: 45, np: 120, eps: 6.5, interest: 190, borrowings: 1900, equityCap: 50, reserves: 1360, netBlock: 620, cfo: -40, cfi: -40, debtorDays: 125, wcDays: 160, roce: 10 }),
    ] }));
  assert.ok(r.score < 45, `score ${r.score}`);
  assert.equal(r.tests.find((t) => t.id === 'valueChain')!.state, 'FAIL');
  assert.equal(r.negFcf.state, 'BAD_NEGATIVE');
  assert.ok(r.warnings.some((w) => /receivables/.test(w)));
  assert.equal(r.survival.state, 'WEAK');
});

test('no data: tests are NOT KNOWN (never failed); zzz1341 — an unknown earns a quarter mark, so no data scores low (≈ 25)', () => {
  const r = nextPgelOf(base({}));
  assert.ok(r.tests.every((t) => t.state === 'UNKNOWN'), JSON.stringify(r.tests.map((t) => t.state)));
  assert.equal(r.known, 0);
  assert.ok(r.score >= 20 && r.score <= 30, `score ${r.score}`);
  assert.ok(r.score < PGEL_MIN_FILTER);
  assert.ok(r.milestones.every((m) => m.state === 'not known'));
  assert.equal(r.columns.transformation, null);
});

test('US small cap from snapshot figures only (Unimech-like: tooling → recurring aerospace parts)', () => {
  const r = nextPgelOf(base({ market: 'US', marketCap: 450, theme: 'Defence & aerospace', industry: 'Aerospace', kinds: ['ORDERS', 'APPROVAL'], orderEvents: 2, durationYears: true,
    texts: ['10-year long-term agreement with a Tier-1 aerospace customer; 250 parts First Article Inspection qualified; AS9100 certified plant commissioned'],
    snap: { ps: 3, pe: 38, de: 0.2, revTTMYoY: 60, epsTTMYoY: 70, opmTTM: 18, opmFY: 14, roceFY: 20, roceP: 14, fcfmTTM: 6, bb: 0 } }));
  assert.ok(r.score >= PGEL_MIN_FILTER, `score ${r.score}`);
  assert.equal(r.tests.find((t) => t.id === 'barrier')!.state, 'PASS');
  assert.equal(r.tests.find((t) => t.id === 'customer')!.state, 'PASS');
});

test('capex-led negative FCF with orders is GOOD; MoU-only customer fails', () => {
  const good = nextPgelOf(base({ marketCap: 1000, theme: 'Defence & aerospace', texts: ['Repeat order worth ₹200 Cr; new plant commissioned'], kinds: ['ORDERS'], orderEvents: 2,
    years: [yr('Mar 2024', { sales: 300, op: 50, np: 25, cfo: 30, cfi: -20 }), yr('Mar 2025', { sales: 400, op: 70, np: 35, cfo: 30, cfi: -90 })] }));
  assert.equal(good.negFcf.state, 'GOOD_NEGATIVE');
  const mou = nextPgelOf(base({ marketCap: 900, theme: 'Defence & aerospace', texts: ['Signed an MoU to explore artillery shell supply'], kinds: ['STRATEGIC'] }));
  assert.equal(mou.tests.find((t) => t.id === 'customer')!.state, 'FAIL');
});

test('runway calibrated on the candidate study', () => {
  assert.equal(runwayScore('IN', 1348, 76), 7);
  assert.equal(runwayScore('IN', 6738, 33), 4);
  assert.equal(runwayScore('IN', 15546, 83), 3);
  assert.equal(runwayScore('IN', null, 10), null);
});

test('stored screener.in page → years and promoter history; board helper keys by company', () => {
  const raw = { T: {
    a: { headers: ['Mar 2024', 'Mar 2025', 'TTM'], rows: { 'Sales +': [100, 130, 140], 'Net Profit +': [10, 14, 15], 'EPS in Rs': [1, 1.4, 1.5], 'Operating Profit': [15, 21, 22] } },
    bs: { headers: ['Mar 2024', 'Mar 2025', 'Sep 2025'], rows: { 'Borrowings +': [20, 25, 30], 'Equity Capital': [10, 10, 10] } },
    cf: { headers: ['Mar 2024', 'Mar 2025'], rows: { 'Cash from Operating Activity +': [12, 15] } },
    r: { headers: ['Mar 2024', 'Mar 2025'], rows: { 'Debtor Days': [60, 80], 'ROCE %': [14, 18] } },
  }, shpQ: { h: ['Jun', 'Sep'], prom: [55, 53], fii: [], dii: [] } };
  const ys = yearsFromInRaw(raw);
  assert.equal(ys.length, 2);
  assert.equal(ys[1].sales, 130); assert.equal(ys[1].borrowings, 25); assert.equal(ys[1].cfo, 15); assert.equal(ys[1].debtorDays, 80); assert.equal(ys[1].roce, 18);
  assert.deepEqual(promHistoryFromInRaw(raw), [55, 53]);
  assert.deepEqual(yearsFromInRaw(null), []);
  const item: any = { market: 'IN', ticker: 'ABC', company: 'Abc', marketCap: 500, theme: 'Defence & aerospace', industry: 'Aerospace', headline: 'Order worth ₹50 Cr', whatChanged: null, quote: null, signals: [], kind: 'ORDERS', evidence: 'official', durationYears: false, orderToRevenuePct: 10, dilution: false, facts: { revenueYoY: 30, patYoY: 40, marginNow: null, marginPrior: null, cfoToPat: null }, sessionDate: '2026-11-20' };
  const board = pgelForBoard([item, { ...item, sessionDate: '2026-11-25', headline: 'Second order worth ₹60 Cr' }], () => ({ years: ys }));
  assert.deepEqual(Object.keys(board), ['IN:ABC']);
  assert.equal(pgelInputFrom([item], {}).orderEvents, 1);
  assert.ok(board['IN:ABC'].score >= 0 && board['IN:ABC'].score <= 100);
});

// zzz1311 — tests adapted to the kind of business
import { nextPgelOf as pg2 } from '../transformational/next-pgel';
const baseIn = (over: Record<string, unknown>) => ({ market: 'IN', ticker: 'X', company: 'X', marketCap: 2000, theme: null, industry: null, texts: [], kinds: [], official: true, durationYears: false, orderToRevenuePct: null, orderEvents: 0, dilution: false, facts: { revenueYoY: null, patYoY: null, marginNow: null, marginPrior: null, cfoToPat: null }, snap: null, years: [], promHistory: [], guidance: { raised: null, cut: null }, ...over }) as any;
test('zzz1311 — a lender is not scored (framework does not apply)', () => {
  const r = pg2(baseIn({ theme: 'Financials / lending', industry: 'Non Banking Financial Company (NBFC)', texts: ['AUM grew 40% and we opened 50 new branches'] }));
  assert.equal(r.biz, 'LENDER'); assert.ok(r.na);
  assert.equal(r.tests.find((t) => t.id === 'backward')!.state, 'NA');
});
test('zzz1311 — a software company is read with service tests, not factory tests', () => {
  const r = pg2(baseIn({ theme: 'Software / IT services / SaaS', industry: 'Computers - Software & Consulting', texts: ['Our SaaS platform now earns recurring subscription revenue; we opened new delivery centres in Pune and Texas'], snap: { ps: 4 } }));
  assert.equal(r.biz, 'SERVICE'); assert.ok(!r.na);
  const b = r.tests.find((t) => t.id === 'backward')!, c = r.tests.find((t) => t.id === 'capacity')!;
  assert.equal(b.name, 'Own product / recurring revenue'); assert.equal(b.state, 'PASS');
  assert.equal(c.name, 'Scaling capacity'); assert.ok(c.state === 'PASS' || c.state === 'PARTIAL');
  assert.notEqual(r.tests.find((t) => t.id === 'foundation')!.state, 'FAIL');
});
test('zzz1311 — a hotel company: backward integration does not apply and is not counted', () => {
  const r = pg2(baseIn({ theme: 'Hotels / travel / leisure', industry: 'Hotels & Resorts', texts: ['added 200 keys'] }));
  assert.equal(r.biz, 'ASSET'); assert.equal(r.of, 9);
  assert.equal(r.tests.find((t) => t.id === 'backward')!.state, 'NA');
});

// zzz1312 — the owner's check of the board: falling sales + falling profit scored 63–68; a name with 2 of 10 tests known scored 58.
test('zzz1312: falling sales and profit in the latest quarter caps the score at 45', () => {
  const r = nextPgelOf(base({ marketCap: 800, theme: 'Electronics / EMS / semiconductors', industry: 'Consumer Electronics', texts: PGEL_TEXTS, kinds: ['NEW_BUSINESS', 'CAPACITY', 'ORDERS'], orderEvents: 2,
    facts: { revenueYoY: -7.5, patYoY: -56, marginNow: null, marginPrior: null, cfoToPat: null },
    snap: { ps: 1.1, pe: 35, de: 0.6, revTTMYoY: 12, roceFY: 12, roceP: 9, prom: 58 }, years: PGEL_YEARS, promHistory: [58, 58, 58, 58, 58] }));
  assert.ok(r.score <= 45, `score ${r.score}`);
  assert.ok(r.caps.some((c) => /both falling/.test(c)), r.caps.join(' | '));
});
test('zzz1312: under half the tests known caps the score at 55', () => {
  const r = nextPgelOf(base({ marketCap: 800, theme: 'Power grid / transformers / T&D', industry: 'Electrical Equipment', texts: ['received vendor approval from MSEDCL for isolators'], kinds: ['APPROVAL'] }));
  assert.ok(r.known < Math.ceil((r.of ?? 10) / 2), `${r.known}/${r.of}`);
  assert.ok(r.score <= 55, `score ${r.score}`);
});
test('zzz1312: a strong latest quarter reaches the financial-inflection milestone; slow sales cap at 60', () => {
  const r = nextPgelOf(base({ marketCap: 3000, theme: 'Auto / EV components', industry: 'Castings & Forgings', texts: ['commenced commercial production at the new forging line'], kinds: ['CAPACITY'],
    facts: { revenueYoY: 42.7, patYoY: 133, marginNow: null, marginPrior: null, cfoToPat: null } }));
  assert.equal(r.milestones[3].state, 'reached', r.milestones[3].why);
  const slow = nextPgelOf(base({ marketCap: 800, theme: 'Electronics / EMS / semiconductors', industry: 'Consumer Electronics', texts: PGEL_TEXTS, kinds: ['NEW_BUSINESS', 'CAPACITY', 'ORDERS'], orderEvents: 2,
    facts: { revenueYoY: 3, patYoY: 26, marginNow: null, marginPrior: null, cfoToPat: null },
    snap: { ps: 1.1, pe: 35, de: 0.6, revTTMYoY: 12, roceFY: 12, roceP: 9, prom: 58 }, years: PGEL_YEARS, promHistory: [58, 58, 58, 58, 58] }));
  assert.ok(slow.score <= 60, `score ${slow.score}`);
});

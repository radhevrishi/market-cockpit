// zzz1341 — Next Cupid score: Cupid itself, as the public record stood in Aug 2025 (before ~36x), must read as a strong pattern;
// lookalikes with one signal, a large company and a shrinking business must not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextCupidOf, quartersFromInRaw, type CupidInput } from '../transformational/next-cupid';
import type { PgelInput } from '../transformational/next-pgel';

const base = (o: Partial<PgelInput> = {}): PgelInput => ({
  market: 'IN', ticker: 'X', company: 'X Ltd', marketCap: 4_000, theme: 'Pharma CDMO / API / healthcare', industry: 'Healthcare products',
  texts: [], kinds: [], official: true, durationYears: false, orderToRevenuePct: null, orderEvents: 0, dilution: false,
  facts: { revenueYoY: null, patYoY: null, marginNow: null, marginPrior: null, cfoToPat: null },
  snap: { pe: 75, de: 0.02, netDebt: -150, prom: 45, perf1Y: 20 }, years: [], promHistory: [44.6, 44.9, 45.2, 45.6], guidance: { raised: null, cut: null }, ...o,
});
const Q = (rows: Array<[string, number, number, number]>) => rows.map(([label, sales, op, np]) => ({ label, sales, op, np }));

// Cupid, Aug 2025 (Q1 FY26 results): sales 60 vs 39, profit 15 vs 8; FY26 guidance ₹335 Cr / ₹100 Cr on FY25 ₹183 / ₹41 Cr
const cupid: CupidInput = {
  base: base({
    ticker: 'CUPID', company: 'Cupid Ltd', marketCap: 4_000, orderToRevenuePct: 23, orderEvents: 2, kinds: ['ORDERS', 'APPROVAL', 'GUIDANCE'],
    texts: [
      'Cupid bags ₹42 Cr order from the Government of Tanzania for supply of male condoms',
      'International orders worth ₹70.81 Cr received from Brazil, South Africa and Tanzania',
      'Prequalified in the South African national tender; UNFPA lubricant business restarted',
      'Domestic B2C revenue expected at ₹125 crore in FY26 against ₹60 crore in FY25',
      'New Palava facility to raise male condom capacity from 480 million to 1,250 million pieces a year',
      'CE certification expected for four diagnostic products; WHO prequalification for malaria kit underway',
      'Own consumer brand now present at 100,000+ retail touchpoints; entry into new FMCG categories',
    ],
  }),
  quarters: Q([['Jun 2024', 39, 7, 8], ['Sep 2024', 42, 10, 10], ['Dec 2024', 46, 11, 11], ['Mar 2025', 56, 13, 12], ['Jun 2025', 60, 16, 15]]),
  guides: [{ date: '2025-08-12', metric: 'REVENUE', period: 'FY26', low: 83, high: 83 }, { date: '2025-08-12', metric: 'PAT', period: 'FY26', low: 144, high: 144 }],
  capex: [{ date: '2025-02-14', headline: 'Palava plant', text: 'male condom capacity 480 million to 1,250 million', capRatio: 2.6, stage: 'BUILDING' }],
  extraTexts: [],
};

test('Cupid (Aug 2025) reads as a strong Cupid pattern', () => {
  const r = nextCupidOf(cupid);
  assert.ok(r.score >= 80, `${r.score} ${r.caps.join(' | ')} ${r.traits.map((t) => `${t.id}:${t.state}`).join(' ')}`);
  assert.equal(r.converging, true);
  assert.equal(r.proof.state, 'PROVEN');
  assert.equal(r.traits.find((t) => t.id === 'valuation')!.state, 'PASS', 'P/E 75 ÷ guided profit +144% ≈ 0.5 — cheap on guided growth');
});

test('Cupid in Feb 2025 (before results accelerated) is capped as a story', () => {
  const r = nextCupidOf({ ...cupid, quarters: Q([['Dec 2023', 40, 12, 9], ['Mar 2024', 63, 31, 24], ['Jun 2024', 39, 7, 8], ['Sep 2024', 42, 10, 10], ['Dec 2024', 46, 11, 11]]) });
  assert.ok(r.score <= 72 && r.score >= 55, String(r.score));
});

test('one order alone is not a Cupid', () => {
  const r = nextCupidOf({ base: base({ orderToRevenuePct: 30, orderEvents: 1, texts: ['Company bags order worth ₹50 Cr from a domestic customer'] }), quarters: Q([['Jun 2025', 50, 8, 5], ['Jun 2026', 60, 10, 6]]), guides: [], capex: [], extraTexts: [] });
  assert.ok(r.score < 50, String(r.score));
});

test('large company capped at 45', () => {
  const r = nextCupidOf({ ...cupid, base: { ...cupid.base, marketCap: 60_000 } });
  assert.ok(r.score <= 45);
});

test('shrinking sales capped at 40; guidance cut capped at 45', () => {
  const r = nextCupidOf({ ...cupid, quarters: Q([['Jun 2024', 60, 16, 15], ['Jun 2025', 50, 10, 8]]) });
  assert.ok(r.score <= 40, String(r.score));
  const c = nextCupidOf({ ...cupid, guides: [...cupid.guides, { date: '2025-11-01', metric: 'REVENUE', period: 'FY26', low: 40, high: 40, revision: 'LOWERED' }] });
  assert.ok(c.score <= 45, String(c.score));
});

test('quarters from a screener.in page with a gap match the year-ago quarter by date', () => {
  const qs = quartersFromInRaw({ T: { q: { headers: ['Dec 2021', 'Sep 2023', 'Sep 2024'], rows: { 'Sales +': [37, 36, 42], 'Operating Profit': [4, 8, 10], 'Net Profit +': [2, 7, 10] } } } });
  assert.equal(qs.length, 3);
  const r = nextCupidOf({ base: base(), quarters: qs, guides: [], capex: [], extraTexts: [] });
  assert.match(r.traits.find((t) => t.id === 'leverage')!.why, /sales \+17%/);
});

// zzz1342 — false matches found on the live board
test('zzz1342: board labels, a US home market, "revenue-generating capacity" and a routine launch are not evidence', () => {
  const us = nextCupidOf({
    base: base({ market: 'US', ticker: 'Y', marketCap: 2_000, kinds: ['NEW_BUSINESS'], texts: [
      'New product launch', 'New facility / plant', 'Capacity commissioned / production started',
      'Revenue from customers in the United States grew 12% this quarter.',
      'Maximize revenue-generating capacity without increasing the existing safety-stock buffer.',
      'We launched a new feature on our platform for value-added services.',
    ] }),
    quarters: [], guides: [], capex: [], extraTexts: [], labels: ['New product launch', 'New facility / plant', 'Capacity commissioned / production started'],
  });
  const st = (id: string) => us.traits.find((t) => t.id === id)?.state;
  assert.equal(st('exports'), 'NONE');
  assert.notEqual(st('capacity'), 'PASS');
  assert.equal(st('transformation'), 'NONE');
  assert.ok(!us.traits.some((t) => /New product launch|New facility \/ plant/.test(t.why) && t.state !== 'NONE' && t.id !== 'capacity'));
});
test('zzz1342: a measured capacity step in a filing sentence still passes', () => {
  const r = nextCupidOf({ base: base({ texts: ['Phase-2 commercial production began; capacity increased from 245,000 MT to 520,000 MT.'] }), quarters: [], guides: [], capex: [], extraTexts: [] });
  assert.equal(r.traits.find((t) => t.id === 'capacity')?.state, 'PASS');
});
test('zzz1342b: "double wall lines", industry capacity and slide blobs are not a capacity step; "doubling our capacity from 60 to 120 tonnes per day" is', () => {
  const cap = (texts: string[]) => nextCupidOf({ base: base({ texts }), quarters: [], guides: [], capex: [], extraTexts: [] }).traits.find((t) => t.id === 'capacity')!;
  assert.notEqual(cap(['So, we already utilized more than 80% of the capacity as on date for both the double wall lines.']).state, 'PASS');
  assert.notEqual(cap(['Total hydro capacity is projected to rise from 42 GW to 67 GW by 2031, reflecting national demand.']).state, 'PASS');
  assert.equal(cap(['In Cheese, we are doubling our capacity from 60 metric tons per day to 120 metric tons per day.']).state, 'PASS');
});
test('zzz1342d: an industry figure ("capacity in India to triple") is not the company\'s step', () => {
  const r = nextCupidOf({ base: base({ texts: ['Demand Environment Transformer capacity in India to triple from ~110 GVA to ~300 GVA by FY28E.'] }), quarters: [], guides: [], capex: [], extraTexts: [] });
  assert.notEqual(r.traits.find((t) => t.id === 'capacity')?.state, 'PASS');
});

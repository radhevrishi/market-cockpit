import { test } from 'node:test';
import assert from 'node:assert/strict';
import { growthStatementHold } from '../guidance-prior-match';
import { lineOf } from '../company-library';

const rev = (statement: string, o: any = {}) => lineOf({ metric: 'REVENUE', display: '+17%', low: 17, high: 17, statement, sourceDate: '2026-11-10', ...o }, 'Some Company');

test('growth of past years is not guidance (Power Mech)', () => {
  assert.match(String(rev('Revenue grew ~3.2x over five years (17%+ CAGR) alongside a 67 b.p.s expansion in EBITDA margins over the last 5 years.').check), /past years/);
  assert.equal(growthStatementHold('We expect revenue to grow 17% a year over the next five years', 'REVENUE', null), null);
  assert.equal(growthStatementHold('Having grown 20% over the last 5 years, we will grow 25% this year', 'REVENUE', null), null);
});
test('growth of the market is not growth of the company (Orient Cable, Suraksha)', () => {
  assert.match(String(rev('the networking cable market itself is roughly growing at about 18% to 19% CAGR for the next 6 years expectedly.').check), /market/);
  assert.match(String(rev('Diagnostic market expected to grow at 10-12% CAGR between FY24 & FY28').check), /market/);
  assert.equal(rev('The market is growing at 10% and we will grow at 17%').check, null);
});
test('an amount far below the sales of today is marked as a part, a company-wide percentage is not', () => {
  assert.match(String(rev('INR70 crores to INR80 crores revenue we can generate in FY28', { implied: true, low: -66, high: -64 }).check), /one part/);
  assert.equal(rev('we expect revenue growth of somewhere between 12% and 15%', { low: 12, high: 15 }).check, null);
  assert.equal(rev('Total ARR of $558 to $560 million, representing 3% to 4% year-over-year growth on a reported basis', { low: 3, high: 4 }).check, null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFinals, applyFinalsToDay, commonTicker, finalCard, finalKey, PRELIM_TAG, RELEASE_ONLY_TAG, wantsFinal } from '../us-final-grades';

const listed = new Map([['MBIN', 'Merchants Bancorp'], ['PFX', 'PhenixFIN Corporation'], ['ATLC', 'Atlanticus Holdings Corporation'], ['GOOG', 'Alphabet Inc.'], ['GOOGL', 'Alphabet Inc.'], ['ABCD', 'Other Company']]);
test('a note or preferred symbol becomes the common share of the same company only', () => {
  assert.equal(commonTicker('MBINN', 'Merchants Bancorp', listed), 'MBIN');
  assert.equal(commonTicker('PFXNZ', 'PhenixFIN Corp', listed), 'PFX');
  assert.equal(commonTicker('GOOGL', 'Alphabet Inc', listed), null);
  assert.equal(commonTicker('ABCDE', 'Merchants Bancorp', listed), null);
  assert.equal(commonTicker('MBINN', 'Merchants Bancorp', new Map()), null);
});
const old = { ticker: 'P', tier: 'STRONG', filing_date: '2026-11-18', period_end: '2026-10-31', prelim: true, caveat_tags: [PRELIM_TAG] };
test('a preliminary card is replaced by the full grade of the same quarter', () => {
  assert.equal(wantsFinal(old, '2026-12-22'), true); assert.equal(wantsFinal(old, '2026-11-19'), false);
  assert.equal(finalCard(old, { ticker: 'P', tier: 'MIXED', period_end: '2026-07-31' }), null);
  assert.equal(finalCard(old, { ticker: 'P', tier: 'MIXED', period_end: '2026-11-01', prelim: true }), null);
  const f = finalCard(old, { ticker: 'P', tier: 'MIXED', period_end: '2026-11-01', filing_date: '2026-11-18' })!;
  const day = applyFinalsToDay({ by_tier: { BLOCKBUSTER: [], STRONG: [old], MIXED: [], AVOID: [] } }, { [finalKey(old)]: f }, '2026-12-22');
  assert.equal(day.by_tier.STRONG.length, 0); assert.equal(day.by_tier.MIXED[0].final_of.tier, 'STRONG');
});
test('a note card never doubles the common share, and an old preliminary card says why', () => {
  const note = { ticker: 'MBINN', tier: 'STRONG', filing_date: '2026-10-28', period_end: '2026-09-30' }, f = { ...note, ticker: 'MBIN' };
  assert.deepEqual(applyFinals([note], { [finalKey(note)]: f }, '2026-12-22').map((r) => r.ticker), ['MBIN']);
  assert.deepEqual(applyFinals([note, f], { [finalKey(note)]: f }, '2026-12-22').map((r) => r.ticker), ['MBIN']);
  const slg = { ...old, ticker: 'SLG', filing_date: '2026-10-22' };
  assert.deepEqual(applyFinals([slg], {}, '2026-12-22')[0].caveat_tags, [RELEASE_ONLY_TAG]);
  const same = [{ ticker: 'A', tier: 'STRONG', filing_date: '2026-12-01' }]; assert.equal(applyFinals(same, {}, '2026-12-22'), same);
});

import { dealMaths, offerFromText, plausibleExpiry, plausibleOffer } from '../special-sit-deals';
import { isWeakEvidence } from '../inflection/core';
test('a deal value, a fee or a preferred-share term is never the offer per share', () => {
  assert.equal(offerFromText('Offer to Purchase All of the Outstanding Shares of Common Stock at a net purchase price of $35,000,000 in cash'), null);
  assert.equal(offerFromText('the depositary will deduct a fee of $0.05 per ADS from the consideration in the tender offer'), null);
  assert.equal(offerFromText('option payments in an amount equal to one-twelfth of 10% per annum of the merger consideration of $25.00 per share'), null);
  assert.equal(plausibleOffer(35_000_000, 0.038, 0.03), false); assert.equal(plausibleOffer(0.05, 8.14, 12.64), false);
  assert.equal(plausibleOffer(16, 15.93, 6.36), true); assert.equal(plausibleOffer(4.13, 11.54, 6.93), true);
  assert.equal(plausibleExpiry('2027-09-30', '2026-11-20'), null); assert.equal(plausibleExpiry('2027-01-09', '2026-11-20'), '2027-01-09');
});
test('no odds when the share had already risen before the filing', () => {
  const m = dealMaths({ offer: 74, now: 71.82, before: 71.19, expiry: null, partial: false, today: '2026-12-22', state: 'OPEN' });
  assert.equal(m.oddsPct, null); assert.match(m.read, /already risen/);
});
test('adverts, stock tips and one company\'s figures are no industry signal', () => {
  for (const t of ['Power Transformer Market to Hit USD 62.49 Billion by 2034 as AI and Grid Shortage Collide', '3 Uranium Stocks to Watch in 2027 as Nuclear Demand Rises - Nasdaq', 'NRB Bearings PAT surges 77% to ₹146 crore in FY26']) assert.ok(isWeakEvidence(t), t);
  for (const t of ['Class 8 truck orders hit all-time high in November, ACT says', 'A Transformer Shortage Threatens the Age of Electricity', "Japan's Machine Tool Orders Rise 46.2% in November", 'India’s electronics exports to hit record $50B in April-December']) assert.ok(!isWeakEvidence(t), t);
});

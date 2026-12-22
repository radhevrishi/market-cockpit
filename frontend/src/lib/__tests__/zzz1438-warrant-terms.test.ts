// zzz1438 — warrant terms, checked on phrases from real filings (Sept–Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { warrantPriceOf, warrantCountOf, promoterRead } from '../warrant-momentum';
import { warrantStage } from '../warrant-register';

test('warrant price: the issue price, never the face value, the part payment or a total', () => {
  assert.equal(warrantPriceOf('fully convertible warrants at an issue price of Rs. 164 per warrant (including a premium of Rs. 154 each) of face value Rs. 10/- each'), 164);
  assert.equal(warrantPriceOf('Equity Shares of face value of Rs. 10/- each'), null);
  assert.equal(warrantPriceOf('having face value of Rs. 2/- each aggregating to Rs. 63,96,00,000'), null);
});
test('number of warrants, not shares issued on conversion', () => {
  assert.equal(warrantCountOf('allotment of 3900000 fully convertible warrants'), 3900000);
  assert.equal(warrantCountOf('allotment of 51,00,000 fully convertible warrants to Aurum RealEstate Developers Limited, the Promoter'), 5100000);
  assert.equal(warrantCountOf('allotted 10,00,000 Securities by conversion of warrants'), null);
});
test('promoter read: "non-promoter" is not promoter money', () => {
  assert.equal(promoterRead('Allotment of warrants to non-promoter category\n\nbody').subscribed, false);
  assert.equal(promoterRead('allotment of 51,00,000 fully convertible warrants to Aurum RealEstate Developers Limited, the Promoter\n\nbody').subscribed, true);
  assert.equal(promoterRead('allotment of 8294000 warrants to Promoter Group entity\n\nbody').subscribed, true);
});
test('a lapse and forfeiture is the end of the issue', () => {
  assert.equal(warrantStage('Lapse and Forfeiture of 15,00,000 Convertible Warrants'), 'LAPSED');
});

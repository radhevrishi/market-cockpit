import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleOffer, stateFromText } from '../special-sit-deals';

test('an offer that expired is over (Sturm Ruger, live 22 Dec 2026)', () => {
  assert.equal(stateFromText('at a price of $44.80 per share (the “Tender Offer”), which expired at one minute after 11:59 p.m.'), 'CLOSED');
  assert.equal(stateFromText('The Offer expired on December 1, 2026.'), 'CLOSED');
});
test('a waiting period that expired, or a coming end date, is not the end of the offer', () => {
  assert.equal(stateFromText('The waiting period under the HSR Act applicable to the Offer, which began in May, expired at 11:59 p.m.'), null);
  assert.equal(stateFromText('The Offer will expire on January 5, 2027, unless extended.'), null);
  assert.equal(stateFromText('withdrawal rights if the Offer has not expired at that time'), null);
});
test('an old offer for part of the shares without an end date is not shown as open', () => {
  const b = { partial: true, expiry: null, filed: '2026-09-29', today: '2026-12-22' };
  assert.equal(staleOffer(b), true);
  assert.equal(staleOffer({ ...b, filed: '2026-12-01' }), false);
  assert.equal(staleOffer({ ...b, partial: false }), false);
  assert.equal(staleOffer({ ...b, expiry: '2027-01-02' }), false);
});

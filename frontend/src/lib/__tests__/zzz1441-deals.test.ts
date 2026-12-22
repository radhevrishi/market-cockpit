import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealMaths, expiryFromText, isPartialOffer, offerFromText, sortDeals, stateFromText, targetFromSentence, undisturbed, type DealRow } from '../special-sit-deals';

test('the offer is the stated price per share, never a par value or a deal total', () => {
  assert.equal(offerFromText('Offer to Purchase All Outstanding Shares of Common Stock of Ultralife Corporation at $16.00 per share, payable in cash')!.price, 16);
  assert.equal(offerFromText('OFFER TO PURCHASE FOR CASH UP TO 650,000 SHARES OF ITS COMMON STOCK, PAR VALUE $.01 PER SHARE, AT A PURCHASE PRICE OF $75.00 PER SHARE')!.price, 75);
  assert.equal(offerFromText('purchase up to 20,000,000 outstanding ordinary shares, par value $0.0001 per share (the “Shares”), of Yatra Online, Inc., at $1.10 per Share')!.price, 1.1);
  assert.equal(offerFromText('of Oatly Group AB (publ) at $0.2065 per Ordinary Share or $4.13 per American Depositary Share by Verlinvest S.A.')!.price, 4.13);
  assert.equal(offerFromText('Intuit to sell Mailchimp to Bending Spoons at a price of $3.6 billion'), null);
  assert.equal(offerFromText('will receive $47.50 in cash per share')!.price, 47.5);
  assert.equal(offerFromText('The Board declared a regular cash dividend of $0.17 per share on the common stock'), null);
});
test('partial offers, state and end date are read from the words', () => {
  assert.equal(isPartialOffer('Offer to Purchase for Cash Up to 1,975,000 Shares (Subject to Increase) of Common Stock'), true);
  assert.equal(isPartialOffer('Offer to Purchase All Outstanding Shares of Common Stock at $2.70 per share'), false);
  assert.equal(stateFromText('Purchaser has accepted for payment and will promptly pay for all shares validly tendered.'), 'CLOSED');
  assert.equal(stateFromText('the parties have mutually agreed to terminate the merger agreement'), 'ENDED');
  assert.equal(stateFromText('The offer remains open.'), null);
  assert.equal(expiryFromText('The Offer will expire at one minute after 11:59 p.m., New York City time, on December 24, 2026. Purchaser extended the offer until January 8, 2027.'), '2027-01-08');
});
test('the price before the news is the close before the jump', () => {
  const bars = [6.3, 6.4, 6.36, 15.6, 15.7, 15.8].map((c, i) => ({ d: `2026-10-${22 + i}`, c }));
  assert.deepEqual(undisturbed(bars, '2026-10-26'), { price: 6.36, day: '2026-10-24', jumpPct: 145.3 });
  assert.equal(undisturbed([10, 10.1, 10.2].map((c, i) => ({ d: `2026-10-0${i + 1}`, c })), '2026-10-03')!.price, 10.1);
});
test('deal arithmetic', () => {
  const m = dealMaths({ offer: 20, now: 18, before: 12, expiry: '2027-03-22', partial: false, today: '2026-12-22', state: 'OPEN' });
  assert.equal(m.gapPct, 11.1); assert.equal(m.failPct, -33.3); assert.equal(m.oddsPct, 75); assert.equal(m.yearlyPct, 45.1);
  assert.equal(dealMaths({ offer: 7, now: 6.28, before: 6.12, expiry: null, partial: true, today: '2026-12-22', state: 'OPEN' }).oddsPct, null);
  assert.match(dealMaths({ offer: 16, now: 17, before: 10, expiry: null, partial: false, today: '2026-12-22', state: 'OPEN' }).read, /higher bid/);
  assert.equal(dealMaths({ offer: 16, now: 15.9, before: 6, expiry: null, partial: false, today: '2026-12-22', state: 'CLOSED' }).gapPct, null);
});
test('headline targets and order', () => {
  assert.equal(targetFromSentence('Ashland to be acquired by Clariant in ~$4.7B deal'), 'Ashland');
  assert.equal(targetFromSentence('Capital One to buy Cars.com for about $993 million'), 'Cars.com');
  const row = (t: string, gap: number | null, state: DealRow['state']) => ({ ticker: t, state, partial: false, filed: '2026-12-01', maths: { gapPct: gap } }) as unknown as DealRow;
  assert.deepEqual(sortDeals([row('A', null, 'OPEN'), row('B', 3, 'OPEN'), row('C', 9, 'CLOSED'), row('D', 8, 'OPEN')]).map((r) => r.ticker), ['D', 'B', 'A', 'C']);
});

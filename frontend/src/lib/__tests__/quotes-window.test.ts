import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quotesWindow } from '../quotes-window';
import { projectQuotePayload, shapeQuotesPayload, parseQuotesListOptions } from '../lean-view';
test('US regular trading has a short quote TTL when India is closed and cannot inherit an overnight build', () => {
  const us = (iso: string) => quotesWindow('us', new Date(iso));
  const intraday = us('2026-06-15T18:00Z');
  assert.equal(intraday.freshMs, 90000);
  assert.notEqual(us('2026-06-14T18:00Z').key, intraday.key);
  assert.notEqual(quotesWindow('india', new Date('2026-06-15T18:00Z')).freshMs, intraday.freshMs);
  assert.equal(quotesWindow('india', new Date('2026-06-15T05:30Z')).freshMs, 90000);
});
test('a late portfolio ticker survives a projection that omits its identifier', () => {
  const rows = {
    stocks: [
      { ticker: 'F', price: 101 },
      { ticker: 'V', price: 207 },
    ],
  };
  const options = parseQuotesListOptions(new URLSearchParams('tickers=V'));
  assert.deepEqual(projectQuotePayload(shapeQuotesPayload(rows, options), new Set(['price']), 1).stocks, [
    { price: 207 },
  ]);
  assert.equal(rows.stocks.length, 2);
});

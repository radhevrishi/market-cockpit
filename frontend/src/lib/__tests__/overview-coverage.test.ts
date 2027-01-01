import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readQuotes, completeQuotes, prevOf } from '../../app/(dashboard)/_home/book-read';

test('a fallback close can price holdings without making the book live or inventing a flat day', async () => {
  const saved = globalThis.fetch;
  try {
    for (const chg of [null, '', ' ', false, -100, -102, 'Infinity', 0, '5']) {
      globalThis.fetch = async url => Response.json(String(url).includes('stock-screener')
        ? {rows:[{t:'ABC',px:105,chg}]}
        : {stocks:[{ticker:'XYZ',price:105,changePercent:chg}]});
      const prices = await readQuotes('IN',['ABC','XYZ']);
      assert.equal(completeQuotes(['ABC','XYZ'],prices),false);
      assert.equal(completeQuotes(['XYZ'],prices),true);
      assert.equal(completeQuotes(['XYZ','OTHER'],prices),false);
      for (const k of ['ABC','XYZ']) assert.equal(prevOf(prices.get(k)!), chg === 0 ? 105 : chg === '5' ? 100 : null);
    }
  } finally { globalThis.fetch = saved; }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { bareTicker, capText, marketOf, quickFacts } from '../quick-card';
import { fetchYahooSparkBatch } from '../yahoo';

test('market from exchange or ticker ending; unknown stays unknown', () => {
  assert.equal(marketOf('KROSS', 'NSE'), 'IN'); assert.equal(marketOf('544150'), 'IN'); assert.equal(marketOf('X.NS'), 'IN');
  assert.equal(marketOf('PLTR', 'nyse'), 'US'); assert.equal(marketOf('ACE'), null); assert.equal(bareTicker('NSE:KROSS'), 'KROSS');
});
test('sizes in each currency; missing figures are a dash', () => {
  assert.equal(capText(1740, 'IN'), '₹1,740 Cr · Small'); assert.equal(capText(492284, 'US'), '$492.3B · Large'); assert.equal(capText(undefined, 'US'), '—');
  const f = Object.fromEntries(quickFacts({ t: 'A', px: 110, sma50: 100, de: 99 }, 'US', null).map((x) => [x.label, x.value]));
  assert.equal(f['Against 50-day average'], '+10.0%'); assert.equal(f['P/E'], '—'); assert.equal(f['Debt ÷ equity'], 'not meaningful');
});
test('ACE in New York never gets the price of ACE in Mumbai', async () => {
  const real = globalThis.fetch;
  const r = (symbol: string, p: number) => ({ symbol, response: [{ meta: { regularMarketPrice: p, previousClose: p } }] });
  globalThis.fetch = (async (u: string) => new Response(JSON.stringify({ spark: { result: [r('ACE', 280), r('ACE.NS', 1320)].filter((x) => new URL(u).searchParams.get('symbols')!.split(',').includes(x.symbol)) } }))) as unknown as typeof fetch;
  try {
    const m = await fetchYahooSparkBatch(['ACE', 'ACE.NS'], true);
    assert.equal(m.get('ACE')?.lastPrice, 280); assert.equal(m.get('ACE.NS')?.lastPrice, 1320);
    assert.equal((await fetchYahooSparkBatch(['ACE.NS'], true)).get('ACE'), undefined);
  } finally { globalThis.fetch = real; }
});

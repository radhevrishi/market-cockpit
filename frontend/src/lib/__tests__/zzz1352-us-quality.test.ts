import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usQualityGate } from '../transformational/core';

const facts = (revenueYoY: number | null) => ({ revenueYoY, patYoY: null, marginNow: null, marginPrior: null, cfoToPat: null }) as any;
const good = { px: 22, avgVol30: 800_000, exch: ['NASDAQ'], nmTTM: 4, ind: 'Industrial Machinery', ps: 3 };

test('zzz1352 a real US small/mid grower passes', () => {
  assert.deepEqual(usQualityGate({ market: 'US', marketCap: 1_500, facts: facts(22) }, good), { fails: [], missing: [] });
});
test('zzz1352 each rule fails on its own', () => {
  const f = (o: any, mc = 1_500, g: number | null = 22) => usQualityGate({ market: 'US', marketCap: mc, facts: facts(g) }, { ...good, ...o })!.fails;
  assert.deepEqual(f({}, 200), ['under $300M']);
  assert.deepEqual(f({}, 12_000), ['over $10B']);
  assert.deepEqual(f({ px: 3, avgVol30: 5_000_000 }), ['price under $5']);
  assert.deepEqual(f({ avgVol30: 100_000 }), ['under $5M traded a day']);
  assert.deepEqual(f({ exch: ['OTC'] }), ['not on NYSE / Nasdaq']);
  assert.deepEqual(f({ nmTTM: -10 }, 1_500, 5), ['sales growth under 15% and not profitable']);
  assert.deepEqual(f({ ind: 'Biotechnology', ps: null, nmTTM: -50 }, 1_500, 40), ['pre-revenue biotech']);
});
test('zzz1352 missing data is listed, not failed; India is not checked', () => {
  const g = usQualityGate({ market: 'US', marketCap: null, facts: facts(null) }, null)!;
  assert.deepEqual(g.fails, []);
  assert.deepEqual(g.missing, ['market cap', 'price', 'traded value', 'exchange', 'sales growth / profit']);
  assert.equal(usQualityGate({ market: 'IN', marketCap: 100, facts: facts(1) }, null), null);
});

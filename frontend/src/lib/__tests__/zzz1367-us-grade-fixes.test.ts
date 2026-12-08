import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRevenueRowLabel } from '../us-pr-financials';
import { repairUsMarketCap } from '../us-mcap-repair';

test('total revenue rows Copart and Buckle print are read', () => {
  assert.equal(isRevenueRowLabel('Total service revenues and vehicle sales'), true);
  assert.equal(isRevenueRowLabel('SALES, Net of returns and allowances'), true);
  assert.equal(isRevenueRowLabel('Total revenues'), true);
  assert.equal(isRevenueRowLabel('Net sales'), true);
  // parts and costs are still refused
  assert.equal(isRevenueRowLabel('Service revenues'), false);
  assert.equal(isRevenueRowLabel('Cost of vehicle sales'), false);
  assert.equal(isRevenueRowLabel('Deferred revenue'), false);
});

test('market value from the exchange list when the filing count is one class or missing', () => {
  const hov: any = { market_cap_musd: 46, market_cap_bucket: 'micro' };
  assert.equal(repairUsMarketCap(hov, 378), true);
  assert.equal(hov.market_cap_musd, 378);
  assert.equal(hov.market_cap_bucket, 'small');
  const wmg: any = { market_cap_musd: null };
  assert.equal(repairUsMarketCap(wmg, 17769), true);
  assert.equal(wmg.market_cap_bucket, 'large');
  const ok: any = { market_cap_musd: 4189, market_cap_bucket: 'mid' };
  assert.equal(repairUsMarketCap(ok, 4163), false);
  assert.equal(ok.market_cap_musd, 4189);
  assert.equal(repairUsMarketCap({ market_cap_musd: 10 }, null), false);
});

import { catTypeOf, cleanCatLine, catSize, leadCatalyst, pickDiverseCatalysts } from '../home-catalysts';

test('Home catalysts: typed, sized, cleaned', () => {
  // an order stated as a share of sales is an order win, not a "business change"
  assert.equal(catTypeOf({ family: 'RADAR', line: 'possible business change — One order ≈ 28% of annual sales — earnings visibility' }), 'ORDER');
  // a bank has no plants
  assert.equal(catTypeOf({ family: 'EVENT', line: 'Capacity commissioned / production started (multibagger chance medium)' }, { industry: 'Banks', company: 'ESAF Small Finance Bank Ltd' }), null);
  assert.equal(catTypeOf({ family: 'EVENT', line: 'Capacity commissioned / production started' }, { industry: 'Plastic products' }), 'CAPACITY');
  // filler gone, no word cut in half
  const c = cleanCatLine('TPL through its wholly owned subsidiary commenced commercial operations within committed timeline at Bhuj (Gujarat) for manufactur (multibagger chance medium)');
  assert.ok(!/multibagger/.test(c) && c.endsWith('for…'), c);
  assert.equal(cleanCatLine('Merit Medical Announces Acquisition of Boston Scientific&amp;s Coils'), 'Merit Medical Announces Acquisition of Boston Scientific&s Coils');
  // sizes
  assert.equal(catSize('ORDER', { family: 'RADAR', line: 'One order ≈ 28% of annual sales' })!.factor, 1.35);
  const o = catSize('ORDER', { family: 'EVENT', line: 'secured new orders worth over ₹1,000 crore' }, { market: 'IN', mc: 2400 })!;
  assert.match(o.text, /₹1,000 Cr ≈ 42% of market value/);
  assert.equal(catSize('GUIDANCE', { family: 'GUIDANCE', line: 'verified guidance raise — revenue FY27 1.9–2 B → 2 B (+3%)' })!.factor, 0.45);
});

test('a small guidance raise does not lead over a strong result', () => {
  const elf = { key: 'ELF', score: 74, market: 'US', evidence: [
    { family: 'EARNINGS', line: 'STRONG Q2 FY27 result — sales +51%, profit +902%', points: 18, date: '2026-11-04' },
    { family: 'GUIDANCE', line: 'verified guidance raise — revenue FY27 1.9–2 B → 2 B (+3%)', points: 10, date: '2026-11-04' },
  ] };
  assert.equal(leadCatalyst(elf, Date.parse('2026-12-08'))!.type, 'RESULTS');
  const out = pickDiverseCatalysts([elf], 8, 2, Date.parse('2026-12-08'));
  assert.equal(out[0].cat.others[0], 'GUIDANCE');
});

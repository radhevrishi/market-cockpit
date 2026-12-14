import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePE, calculatePS, calculateEvEbitda } from '../valuation-calculators';
import { scenarioExpectedValue } from '../valuation-decision';
import { sizingErrors } from '../sizing-input';
import { niftySymbols, peQuotes, scanRows } from '../rerating-data';

const pe = { ticker: 'ZZTEST', currentMarketCapCr: 1000, horizonMonths: 12, forwardPATCr: 100, bearPE: 8, basePE: 12, bullPE: 16 };

test('manual cap keeps correct returns without borrowing the previous price', () => {
  const result = calculatePE(pe);
  assert.deepEqual(result.cases.map(c => c.marketCapCr), [800, 1200, 1600]);
  assert.equal(result.cases[1].upsidePct, 20);
  assert.equal(result.cases[1].targetPrice, undefined);
  const stale = calculatePE({ ...pe, currentPrice: 367, sharesOutstandingCr: 13 });
  assert.equal(stale.cases[1].targetPrice, undefined);
  const consistent = calculatePE({ ...pe, currentPrice: 100, sharesOutstandingCr: 10 });
  assert.equal(consistent.cases[1].targetPrice, 120);
});

test('reject invalid earnings, capital, duration, and multiples before exposing a result', () => {
  for (const change of [{ forwardPATCr: -10 }, { currentMarketCapCr: 0 }, { horizonMonths: 0 },
    { horizonMonths: NaN }, { bearPE: 15 }, { basePE: Infinity }, { bullPE: -1 }]) {
    const result = calculatePE({ ...pe, ...change });
    assert.ok(result.error);
    assert.deepEqual(result.cases, []);
  }
  assert.ok(calculatePS({ ...pe, forwardRevenueCr: 100, bearPS: 1, basePS: 2, bullPS: 3, horizonMonths: 0 }).error);
  assert.ok(calculateEvEbitda({ ...pe, forwardEBITDACr: 100, bearMultiple: 1, baseMultiple: 2, bullMultiple: 3, currentMarketCapCr: 0 }).error);
  assert.equal(scenarioExpectedValue([{ label: 'Case', price: 109, prob: 100 }], 100, 0).verdict, 'INCOMPLETE');
});

test('annualize a 21 percent gain over two years at 10 percent', () => {
  const result = calculatePE({ ...pe, basePE: 12.1, horizonMonths: 24 });
  assert.ok(Math.abs(result.cases[1].annualizedPct - 10) < 1e-8);
});

test('allocation inputs reject invalid counts, nonpositive capital and out-of-range caps', () => {
  assert.equal(sizingErrors(-100, 150, -5).length, 3);
  assert.equal(sizingErrors(0, 1, 5).length, 1);
  assert.equal(sizingErrors(100, 1, 1.5).length, 1);
  assert.deepEqual(sizingErrors(100000, 1, 5), []);
  assert.deepEqual(sizingErrors(100, 100, 100), []);
});

test('earnings scan maps newest-first cards into chronological rows and preserves zeroes', () => {
  const rows = scanRows({ cards: [{symbol: 'test', period: 'Jun 2026', quarters: [{ period: 'Jun 2026', opm: 15 }, { period: 'Mar 2026', opm: 0 }], epsYoY: 23, revenueYoY: 0 }] });
  assert.deepEqual(rows[0].quarters.map(q => q.operating_margin), [0, 15]);
  assert.equal(rows[0].quarters[1].eps_yoy, 23);
  assert.equal(rows[0].quarters[1].revenue_yoy, 0);
  assert.equal(peQuotes({stocks: [{ticker: 'test.NS', peRatio: 13}]}).TEST.pe_ratio, 13);
});

test('missing data cannot masquerade as a successful scan', () => {
  assert.throws(() => scanRows({}));
  assert.throws(() => scanRows({cards: [{ symbol: 'TEST', dataQuality: 'PRICE_ONLY' }]}));
  assert.throws(() => peQuotes({stocks: []}));
});

test('chronological scan cards preserve the direction of the margin change', () => {
  const [row] = scanRows({ cards: [{ symbol: 'test.NS', period: 'Jun 2026', epsYoY: 45,
    quarters: [{ period: 'Mar 2026', opm: 9 }, { period: 'Jun 2026', opm: 11 }] }] });
  assert.equal(row.symbol, 'TEST');
  assert.deepEqual(row.quarters.map(q => q.operating_margin), [9, 11]);
  assert.equal(row.quarters[1].eps_yoy, 45);
  assert.deepEqual(niftySymbols([{ symbol: 'NIFTY 500' }, { symbol: 'TEST' }, { symbol: 'test' }]), ['TEST']);
  assert.throws(() => niftySymbols([]));
});

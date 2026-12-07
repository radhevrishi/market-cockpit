import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cagrPct, scenarioExpectedValue, maxEntryPrice, sensitivityGrid, axisAround, footballField } from '../valuation-decision';

const near = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('cagr: doubling in 5 years is ~14.87%; bad inputs give null; total loss is -100', () => {
  near(cagrPct(100, 200, 5)!, 14.87);
  assert.equal(cagrPct(0, 200, 5), null);
  assert.equal(cagrPct(100, 200, 0), null);
  assert.equal(cagrPct(100, 0, 3), -100);
});

test('scenarios: worked example — 25/50/25 on 70/150/250 at CMP 100, 3 years', () => {
  const r = scenarioExpectedValue([{ label: 'Bear', price: 70, prob: 25 }, { label: 'Base', price: 150, prob: 50 }, { label: 'Bull', price: 250, prob: 25 }], 100, 3, 15);
  near(r.expectedPrice, 155);                 // .25*70 + .5*150 + .25*250
  near(r.expectedReturnPct, 55);
  near(r.expectedCagrPct!, 15.73);
  near(r.lossChancePct, 25);
  near(r.worstReturnPct, -30);
  near(r.rewardRisk!, (0.5 * 50 + 0.25 * 150) / (0.25 * 30));   // 62.5 / 7.5 = 8.33
  assert.equal(r.verdict, 'ATTRACTIVE');
  assert.equal(r.probRescaled, false);
});

test('scenarios: probabilities that do not add to 100 are rescaled, not trusted', () => {
  const r = scenarioExpectedValue([{ label: 'A', price: 200, prob: 60 }, { label: 'B', price: 100, prob: 60 }], 100, 1);
  assert.equal(r.probRescaled, true);
  near(r.expectedPrice, 150);
  assert.equal(r.rewardRisk, null);            // no losing case
});

test('scenarios: value below CMP is AVOID; missing CMP is INCOMPLETE; zero-prob rows ignored', () => {
  assert.equal(scenarioExpectedValue([{ label: 'x', price: 80, prob: 100 }], 100, 2).verdict, 'AVOID');
  assert.equal(scenarioExpectedValue([{ label: 'x', price: 80, prob: 100 }], 0, 2).verdict, 'INCOMPLETE');
  const r = scenarioExpectedValue([{ label: 'x', price: 120, prob: 100 }, { label: 'y', price: 1, prob: 0 }], 100, 1);
  assert.equal(r.rows.length, 1);
});

test('scenarios: small positive expected return with big downside is STRETCHED', () => {
  const r = scenarioExpectedValue([{ label: 'Bear', price: 50, prob: 40 }, { label: 'Bull', price: 150, prob: 60 }], 100, 3, 15);
  near(r.expectedPrice, 110);
  assert.equal(r.verdict, 'STRETCHED');
});

test('entry price: target 200 in 3 yrs at 15% → 131.50; margin of safety and CAGR at CMP', () => {
  const r = maxEntryPrice({ targetPrice: 200, years: 3, hurdlePct: 15, cmp: 120 })!;
  near(r.maxEntry, 131.50);
  near(r.marginOfSafetyPct!, (131.503 - 120) / 131.503 * 100, 0.05);
  near(r.cagrAtCmpPct!, 18.56);
  assert.ok(r.ladder[0].maxEntry > r.ladder[r.ladder.length - 1].maxEntry, 'higher hurdle → lower entry');
  assert.equal(maxEntryPrice({ targetPrice: 0, years: 3, hurdlePct: 15 }), null);
});

test('entry price: dividends raise the price you can pay', () => {
  const a = maxEntryPrice({ targetPrice: 200, years: 3, hurdlePct: 15 })!;
  const b = maxEntryPrice({ targetPrice: 200, years: 3, hurdlePct: 15, dividendPerYear: 5 })!;
  near(b.maxEntry - a.maxEntry, 5 / 1.15 + 5 / 1.15 ** 2 + 5 / 1.15 ** 3);
});

test('grid: P/E — PAT 100 Cr, 20% growth, 25× in 2 yrs, 10 Cr shares → ₹360', () => {
  const g = sensitivityGrid({ driverNowCr: 100, years: 2, sharesCr: 10, cmp: 360, growthsPct: [10, 20], multiples: [20, 25] })!;
  near(g.cells[1][1].price, 100 * 1.44 * 25 / 10);
  near(g.cells[1][1].upsidePct, 0);
  assert.deepEqual(g.implied, { growthPct: 20, multiple: 25 });
});

test('grid: EV multiple subtracts net debt; price never negative; bad inputs null', () => {
  const g = sensitivityGrid({ driverNowCr: 10, years: 1, sharesCr: 1, cmp: 50, isEv: true, netDebtCr: 500, growthsPct: [0], multiples: [10] })!;
  assert.equal(g.cells[0][0].price, 0);
  assert.equal(sensitivityGrid({ driverNowCr: 10, years: 1, sharesCr: 0, cmp: 50, growthsPct: [0], multiples: [10] }), null);
});

test('axisAround: symmetric, rounded, floored', () => {
  assert.deepEqual(axisAround(20, 5), [10, 15, 20, 25, 30]);
  assert.deepEqual(axisAround(4, 3, 2, 1), [1, 4, 7, 10]);
});

test('football field: blended, median, spread, agreement, mis-ordered row repaired', () => {
  const f = footballField([
    { method: 'P/E', bear: 80, base: 100, bull: 130 },
    { method: 'DCF', bear: 140, base: 90, bull: 70 },       // typed backwards
    { method: 'EV/EBITDA', bear: 90, base: 110, bull: 140, weight: 2 },
  ], 80)!;
  near(f.blended, (100 + 90 + 220) / 4);
  assert.equal(f.medianBase, 100);
  assert.equal(f.low, 70); assert.equal(f.high, 140);
  near(f.spreadPct, 20 / 102.5 * 100);
  assert.equal(f.agreement, 'HIGH');
  assert.equal(f.aboveCmp, 3);
  assert.equal(footballField([{ method: 'x', bear: NaN, base: 1, bull: 2 }]), null);
  assert.equal(footballField([{ method: 'x', bear: 1, base: 2, bull: 3 }])!.agreement, 'SINGLE');
});

test('QA: return at CMP is the true IRR — buying at the max entry earns exactly the hurdle, dividends included', async () => {
  const { irrPct } = await import('../valuation-decision');
  const r = maxEntryPrice({ targetPrice: 200, years: 3, hurdlePct: 15, dividendPerYear: 5 })!;
  const again = maxEntryPrice({ targetPrice: 200, years: 3, hurdlePct: 15, dividendPerYear: 5, cmp: r.maxEntry })!;
  near(again.cagrAtCmpPct!, 15, 0.001);
  near(again.marginOfSafetyPct!, 0, 0.001);
  near(irrPct(100, 200, 5)!, 14.87);
});

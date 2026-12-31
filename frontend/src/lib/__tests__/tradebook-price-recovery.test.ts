import { test } from 'node:test';
import assert from 'node:assert/strict';
import { earlierEvents, fillMissingCloses, providerCloses, valuationBoundaries, verifiedProviderSymbol } from '../tradebook/price-recovery';
import { buildLedger, dayMs, isoDay, windowReturn, type Trade } from '../tradebook/core';

test('TradingView recovery verifies the exchange and symbol and uses India session dates', () => {
  assert.equal(verifiedProviderSymbol('BSE:TIMEX', 'BSE_DLY:TIMEX'), true);
  assert.equal(verifiedProviderSymbol('NSE:TIMEX', 'NSE:TIMEX'), true);
  assert.equal(verifiedProviderSymbol('NSE:TIMEX', 'BSE:TIMEX'), false);
  const ts = Date.parse('2026-12-18T03:45:00Z') / 1000;
  assert.deepEqual(providerCloses([{ v: [ts, 99, 102, 98, 100, 1000] }, { v: [ts, 99, 102, 98, 0] }]),
    [{ t: Date.parse('2026-12-18'), c: 100 }]);
});

test('history recovery preserves official/primary closes and rejects incompatible split scales', () => {
  const primary = [{ t: 1, c: 50 }, { t: 2, c: 52 }];
  const donor = [{ t: 0, c: 47 }, { t: 1, c: 49.9 }, { t: 2, c: 52.1 }, { t: 3, c: 55 }];
  assert.deepEqual(fillMissingCloses(primary, donor), [donor[0], ...primary, donor[3]]);
  assert.deepEqual(fillMissingCloses(primary, donor.map(x => ({ ...x, c: x.c * 2 }))), primary);
  assert.deepEqual(fillMissingCloses(primary, [donor[0], donor[3]]), primary);
  assert.deepEqual(fillMissingCloses(primary, donor, .00001), primary);
});


const older = { t: dayMs('2024-12-31'), c: 204.75 };
const newer = Array.from({length: 50}, (_,i) => ({t:dayMs('2025-02-05') + 86400000 * i, c:200+i}));
const donor = (outliers: number[], ratio = 1.038) => [older,...newer.map((x,i) => ({
  ...x, c:x.c * (outliers.includes(i) ? ratio : 1.003)
}))];

test('a later NSE listing can use older BSE prices despite isolated venue differences', () => {
  const bse = donor([1, 15, 25]);
  const extended = fillMissingCloses(newer, bse, .025, true);
  assert.deepEqual(extended, [older,...newer]);
  // Explicit equity recovery does not loosen the rules for the index.
  assert.deepEqual(fillMissingCloses(newer, bse), newer);
  assert.deepEqual(fillMissingCloses(newer, bse, .00001), newer);
});

test('reject noisy runs, short overlaps, permanent 2x changes and even one implausible scale change', () => {
  for (const candidate of [
    donor([1,2,3]), donor([1,4,8,12,16,20]), donor([12],2),
    donor([1]).slice(0,12), donor([]).map(x => ({...x,c: x.c * 2})),
    [...Array(25).fill(newer[0]), older],
  ]) assert.deepEqual(fillMissingCloses(newer, candidate, .025, true), newer);
  assert.deepEqual(fillMissingCloses([], [older,{t:2,c:0},{t:3,c:Infinity},{t:NaN,c:2}]), [older]);
});

test('calendar and fiscal openings reuse the preceding close, even across a holiday', () => {
  const bounds = valuationBoundaries(dayMs('2024-12-27'),dayMs('2026-12-30')).map(isoDay);
  assert.deepEqual(bounds, ['2024-12-31','2025-03-31','2025-12-30','2025-12-31','2026-03-31']);
  const makeTrade = (symbol:string,date:string,price:number):Trade => ({
    key:symbol,isin:symbol,symbol,date,exchange:'BSE',segment:'EQ',side:'buy',
    qty:10,price,orderId:'1',tradeId:'1',time:null
  });
  const l = buildLedger([makeTrade('A','2024-12-27',210.2),makeTrade('B','2025-03-26',362.2)]);
  const fiscalClose = { t:dayMs('2025-03-28'), c:312.4 };
  const b = newer.map(x => ({...x,t:x.t+365*86400000}));
  const eq = {
    A:fillMissingCloses(newer,donor([1]),.025,true),
    B:fillMissingCloses(b,[fiscalClose,...b],.025,true)
  };
  const mark = (s:string,t:number) => eq[s as keyof typeof eq].filter(x=>x.t<=t&&t-x.t<=7*86400000).at(-1)?.c??null;
  const period = (from:string,to:string) => windowReturn(l,'test',dayMs(from),dayMs(to),mark);
  const dec = period('2024-12-27','2024-12-31'), mar = period('2025-01-01','2025-03-31');
  assert.equal(dec.endValue,2047.5);
  assert.equal(dec.endValue,mar.startValue);
  assert.equal(mar.endValue,10 * (newer.at(-1)!.c + fiscalClose.c));
  assert.equal(mar.endValue,period('2025-04-01','2025-04-02').startValue);
  assert.ok(mar.simple!=null && mar.xirr!=null);
  assert.equal(period('2025-04-01','2025-04-15').simple,null);
});

test('pre-listing splits and dividends stay ordered without duplicating overlapping events', () => {
  const old = [{t:1,amount:.5},{t:5,amount:.7},{t:10,amount:.7},{t:11,amount:.8}];
  const recent = [{t:10,amount:.7}];
  assert.deepEqual(earlierEvents(recent,old,3,10),[old[1],recent[0]]);
  assert.deepEqual(earlierEvents(undefined,[{t:6,ratio:2}],3,10),[{t:6,ratio:2}]);
  assert.equal(earlierEvents(undefined,undefined,3,10),undefined);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillMissingCloses, providerCloses, verifiedProviderSymbol } from '../tradebook/price-recovery';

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

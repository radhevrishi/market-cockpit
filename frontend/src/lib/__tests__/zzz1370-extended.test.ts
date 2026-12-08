import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extendedReason } from '../extended';
test('extended rule', () => {
  assert.match(extendedReason({ px: 112, ema21: 100 })!, /12% above the 21-day EMA/);
  assert.match(extendedReason({ px: 108, ema21: 100, atrP: 2 })!, /4\.0 ATR/);
  assert.equal(extendedReason({ px: 102, ema21: 100, atrP: 2, sma50: 98 }), null);
  assert.match(extendedReason({ px: 104, ema21: 100, atrP: 2, sma50: 98 })!, /2\.0 ATR/);
  assert.match(extendedReason({ px: 112, ema21: 108, sma50: 100 })!, /12% above the 50-day/);
  assert.match(extendedReason({ px: 120, sma50: 100 })!, /50-day/);
  assert.match(extendedReason({ px: 110, trigger: 100 })!, /buy point/);
  assert.equal(extendedReason({ px: null, ema21: 50 }), null);
});

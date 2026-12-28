import test from 'node:test';
import assert from 'node:assert/strict';
import { currentRegime } from '../current-regime';

const stored = { kind: 'BULL', note: 'old', drawdownPct: -4.96, vix: 17.2, above200: 41, indexName: 'S&P 500' };

test('the live market state wins over the one stored hours ago, the rest is kept', () => {
  const r = currentRegime({ kind: 'CORRECTION', note: 'new', drawdownPct: -5.43 }, stored, 'S&P 500');
  assert.equal(r.kind, 'CORRECTION'); assert.equal(r.drawdownPct, -5.43); assert.equal(r.note, 'new'); assert.equal(r.vix, 17.2);
});
test('without a live state the stored one stands in, and nothing is made up', () => {
  assert.equal(currentRegime(null, stored, 'S&P 500').kind, 'BULL');
  assert.equal(currentRegime({ kind: 'UNKNOWN' }, stored, 'S&P 500').kind, 'BULL');
  assert.equal(currentRegime(null, null, 'S&P 500'), null);
  assert.equal(currentRegime({ kind: 'BEAR' }, null, 'Nifty 50').indexName, 'Nifty 50');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkContracts, impliedVol, spreadTier, emaFacts } from '../options-ideas/contract-check';
import { bs, type Chain } from '../options-ideas/options';

const NOW = new Date('2026-12-21T15:00:00Z');
const q = (strike: number, bid: number | null, ask: number | null, extra: Partial<{ iv: number | null; oi: number; volume: number; bidSize: number }> = {}) =>
  ({ strike, bid, ask, last: ask, iv: extra.iv ?? null, oi: extra.oi ?? 2000, volume: extra.volume ?? 300, bidSize: extra.bidSize ?? null });
const chain = (exp: string, calls: any[]): Chain => ({ expiries: [exp], byExpiry: { [exp]: { calls, puts: [] } }, source: 'test', asOf: null });

test('implied volatility recovers the volatility used to price', () => {
  const p = bs(100, 105, 0.25, 0.04, 0.35, true).price;
  assert.ok(Math.abs((impliedVol(p, 100, 105, 0.25, 0.04, true) ?? 0) - 0.35) < 1e-3);
  assert.equal(impliedVol(0.01, 100, 50, 0.25, 0.04, true), null);
});

test('spread tiers follow the PDF table, no bid is a fail', () => {
  assert.equal(spreadTier(2, 1).word, 'excellent');
  assert.equal(spreadTier(4, 1).word, 'good');
  assert.equal(spreadTier(8, 1).state, 'warn');
  assert.equal(spreadTier(12, 1).word, 'expensive');
  assert.equal(spreadTier(20, 1).word, 'avoid');
  assert.equal(spreadTier(null, null).state, 'fail');
});

test('a liquid 90-day near-the-money call before results meets every rule and ranks first', () => {
  const T = 90 / 365, mid = bs(100, 105, T, 0.04, 0.3, true).price;
  const good = q(105, mid * 0.99, mid * 1.01, { iv: 0.3, oi: 5000, volume: 800 });
  const far = q(118, 0.4, 0.6, { iv: 0.3, oi: 50, volume: 2 });
  const r = checkContracts({ chain: chain('2027-03-19', [far, good]), spot: 100, market: 'US', side: 'call', now: NOW, multiplier: 100, catalystDate: '2027-02-10', budget: 1500 });
  assert.equal(r.rows[0].strike, 105);
  assert.ok(r.rows[0].meetsAll, JSON.stringify(r.rows[0].checks.filter(c => c.state === 'fail')));
  assert.ok(r.rows[0].probability! > 0.2 && r.rows[0].probability! < 0.5);
  assert.ok(!r.rows[1].meetsAll);
  assert.equal(r.rows[1].checks.find(c => c.id === 'oi')!.state, 'fail');
  assert.equal(r.rows[1].checks.find(c => c.id === 'strike')!.state, 'fail');
});

test('results after expiry, IV over 60% and cost over budget are flagged', () => {
  const x = checkContracts({ chain: chain('2027-01-29', [q(100, 9, 10, { iv: 0.9 })]), spot: 100, market: 'US', side: 'call', now: NOW, multiplier: 100, catalystDate: '2027-02-15', budget: 500 }).rows[0];
  const st = (id: string) => x.checks.find(c => c.id === id)!.state;
  assert.equal(st('catalyst'), 'fail'); assert.equal(st('iv'), 'fail'); assert.equal(st('size'), 'fail'); assert.equal(st('dte'), 'fail');
  assert.ok(Math.abs(x.costPerContract - 1000) < 1e-9);
  assert.equal(x.exitLoss, 100);
});

test('EMA facts: rising series is rising and above', () => {
  const c = Array.from({ length: 60 }, (_, i) => 100 + i);
  const e = emaFacts(c, 21);
  assert.equal(e.rising, true);
  assert.ok(e.v! < c[c.length - 1]);
});

test('a contract with no bid ranks below one with fewer failed rules; closed-market note', () => {
  const T = 90 / 365, mid = bs(100, 105, T, 0.04, 0.3, true).price;
  const r = checkContracts({ chain: chain('2027-03-19', [q(100, null, 9, { iv: 0.3 }), q(105, mid * 0.99, mid * 1.01, { iv: 0.6, oi: 50 })]), spot: 100, market: 'US', side: 'call', now: NOW, multiplier: 100 });
  assert.equal(r.rows[0].strike, 105);
  const closed = checkContracts({ chain: chain('2027-03-19', [q(100, null, 9), q(105, null, 5)]), spot: 100, market: 'US', side: 'call', now: NOW, multiplier: 100 });
  assert.match(closed.note ?? '', /market is probably closed/);
});

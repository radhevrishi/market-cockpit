import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNseChain, mergeChains } from '../options-ideas/chain';

const v3 = (exp: string, K: number) => ({ records: { underlyingValue: 13000, timestamp: '21-Dec-2026 15:30:00', data: [
  { expiryDates: exp, strikePrice: K, CE: { buyPrice1: 300, sellPrice1: 310, buyQuantity1: 500, sellQuantity1: 400, impliedVolatility: 32, openInterest: 1200, totalTradedVolume: 150, lastPrice: 305 } },
] } });

test('NSE v3 chain rows parse (bid/ask, sizes, IV) and per-expiry answers merge', () => {
  const a = parseNseChain(v3('29-Dec-2026', 13000))!, b = parseNseChain(v3('25-Jan-2027', 13500))!;
  const q = a.byExpiry['2026-12-29'].calls[0];
  assert.deepEqual([q.bid, q.ask, q.bidSize, q.askSize, q.iv, q.oi], [300, 310, 500, 400, 0.32, 1200]);
  const m = mergeChains([a, null, b])!;
  assert.deepEqual(m.expiries, ['2026-12-29', '2027-01-25']);
  assert.equal(m.spot, 13000);
  assert.equal(mergeChains([null]), null);
});

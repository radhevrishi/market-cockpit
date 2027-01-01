import { test } from 'node:test';
import assert from 'node:assert/strict';
import { _setSnapshotReaderForTests } from '../screener/snapshot-cache';
import { loadReviewed } from '../transformational/reviewed';
import { loadItems } from '../transformational/store';
import { kvSet } from '../kv';

test('portfolio review matches the full board filtered by ticker, including duplicate events, dates and screener figures', async (t) => {
  // Always exercise the local memory store, even with a developer environment configured.
  for (const key of ['DATABASE_URL', 'POSTGRES_URL', 'PG_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) {
    const old = process.env[key];
    delete process.env[key];
    t.after(() => { if (old !== undefined) process.env[key] = old; });
  }
  _setSnapshotReaderForTests({
    async builtAt() { return null; },
    async full(market) { return { market, builtAt: '', meta: null, rows: [{ t: 'ABC', revQYoY: 48, epsQYoY: 90 }] as any }; },
  });
  t.after(() => _setSnapshotReaderForTests(null));
  const day = new Date().toISOString().slice(0, 10);
  const event = {
    market: 'IN', ticker: 'ABC', company: 'ABC Ltd', sessionDate: day, eventDate: day,
    movePct: 6, returns: { w1: 2, m1: 5, m3: 10 }, marketCap: 1500, kind: 'ORDERS', strength: 'TRANSFORMATIONAL', signals: ['Order / contract win'],
    headline: 'ABC secures orders worth Rs. 272 crores', evidence: 'official', facts: {},
  };
  await kvSet('transformational:v1:IN', [
    { ...event, id: 1 }, { ...event, id: 2, ticker: 'OTHER' },
    { ...event, id: 3, sessionDate: '2000-01-01' }, { ...event, id: 4 },
  ], 60);
  const wanted = new Set(['abc']);
  assert.deepEqual((await loadItems(60, 'IN', wanted)).map(x => x.id), [1, 4]);
  const full = await loadReviewed(60, 'IN');
  const held = await loadReviewed(60, 'IN', wanted);
  assert.equal(full.length, 3);
  assert.equal(held.length, 2);
  assert.equal(held[0].facts.revenueYoY, 48);
  assert.deepEqual(held, full.filter(x => x.ticker === 'ABC'));
  assert.deepEqual(await loadReviewed(60, 'IN', new Set()), []);
});

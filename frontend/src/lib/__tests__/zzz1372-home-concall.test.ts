import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topKeywordHits, crossStreams, homeDrop } from '../home-concall-streams';

test('keyword hits: one row per company, most hits first', () => {
  const r = topKeywordHits({ filings: [
    { symbol: 'AAA', company_name: 'A', hit_count: 3, hit_groups: ['x'] },
    { symbol: 'AAA', company_name: 'A', hit_count: 7, hit_groups: ['y'] },
    { symbol: 'BBB', company_name: 'B', hit_count: 5 },
  ] });
  assert.deepEqual(r.map((x) => [x.symbol, x.hits]), [['AAA', 7], ['BBB', 5]]);
});

test('cross streams: 2+ streams, counted once per stream', () => {
  const r = crossStreams({ filings: [{ symbol: 'AAA' }, { symbol: 'AAA' }] }, { filings: [{ symbol: 'AAA' }, { symbol: 'CCC' }] }, { filings: [{ symbol: 'AAA' }, { symbol: 'CCC' }, { symbol: 'DDD' }] });
  assert.deepEqual(r.map((x) => [x.symbol, x.count]), [['AAA', 3], ['CCC', 2]]);
});

test('home filter: large out, extended out, unknown kept', () => {
  assert.equal(homeDrop({ mc: 50_000 })?.kind, 'large');
  assert.equal(homeDrop({ mc: 2_000, px: 120, ema21: 100 })?.kind, 'extended');
  assert.equal(homeDrop({ mc: 2_000, px: 101, ema21: 100, sma50: 98 }), null);
  assert.equal(homeDrop(undefined), null);
});

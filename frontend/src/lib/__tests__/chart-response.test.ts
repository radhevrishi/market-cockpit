import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candleProblem } from '../chart-response';
import { _resetChartLoadCache, chartFetch, prefetchCharts, sharedChartCache } from '../chart-load-cache';

const bars = { t: [1, 2], o: [5, 6], h: [6, 8], l: [4, 5], c: [5, 7], v: [0, 100] };
const url = '/api/v1/chart/TEST?market=US&interval=1d';
const reply = (value: unknown) => ({ ok: true, status: 200, json: async () => ({ ok: true, bars: value }) });

test('daily and intraday candles must be complete, ordered and finite', () => {
  assert.equal(candleProblem(bars), null);
  assert.equal(candleProblem({ ...bars, s: ['2026-01-02', '2026-01-02'] }), null);
  for (const bad of [null, {}, { t: [] }, { ...bars, c: [8] }, { ...bars, h: [6, null] },
    { ...bars, l: [NaN, 5] }, { ...bars, v: [2, Infinity] }, { ...bars, t: [2, 1] },
    { ...bars, t: [1, 1] }, { ...bars, s: ['2026-01-02'] }]) {
    assert.ok(candleProblem(bad));
  }
});

test('a malformed refresh preserves valid cached data and permits recovery', async t => {
  t.after(() => _resetChartLoadCache());
  const batches = [bars, { ...bars, c: [] }, { ...bars, c: [5, 8] }];
  _resetChartLoadCache(async () => reply(batches.shift()));
  assert.ok((await chartFetch(url)).ok);
  const good = sharedChartCache().get(url);
  assert.ok(good);
  const rejected = await chartFetch(url);
  assert.equal(rejected.ok, false);
  assert.match((await rejected.json()).error, /Incomplete/);
  assert.equal(sharedChartCache().get(url), good);
  assert.ok((await chartFetch(url)).ok);
  assert.equal(sharedChartCache().get(url)?.data.bars.c[1], 8);
});

test('empty prefetch and coalesced requests never seed a blank chart', async t => {
  t.after(() => _resetChartLoadCache());
  let calls = 0;
  _resetChartLoadCache(async () => { calls++; return reply({ t: [] }); });
  prefetchCharts([url]);
  const result = await chartFetch(url);
  assert.equal(result.ok, false);
  assert.equal(calls, 1);
  assert.equal(sharedChartCache().has(url), false);
});

test('an aborted cell cannot apply a late response to the same URL after a switch', async t => {
  t.after(() => _resetChartLoadCache());
  let release!: () => void;
  _resetChartLoadCache(async () => {
    await new Promise<void>(resolve => { release = resolve; });
    return reply(bars);
  });
  const first = new AbortController();
  const old = chartFetch(url, { signal: first.signal });
  first.abort();
  const next = chartFetch(url);
  release();
  await assert.rejects(old, { name: 'AbortError' });
  const response = await next;
  assert.equal((await response.json()).bars.c[1], 7);
});

test('timeout clears the pending chart and permits a fresh request', async t => {
  t.after(() => _resetChartLoadCache());
  let attempts = 0;
  _resetChartLoadCache(async () => {
    if (!attempts++) throw new DOMException('Timed out', 'TimeoutError');
    return reply(bars);
  });
  await assert.rejects(chartFetch(url), /20 seconds/);
  assert.ok((await chartFetch(url)).ok);
  assert.equal(attempts, 2);
});

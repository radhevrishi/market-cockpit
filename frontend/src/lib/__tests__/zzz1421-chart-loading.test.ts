// zzz1421 — charts that stayed on "loading…": requests are repeated by themselves, a silent price-feed address no longer holds a
// chart, BSE-code-only companies get their chart, two open tabs do not overwrite each other's layout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { _resetChartLoadCache, chartFetch, isTransientStatus } from '../chart-load-cache';
import { firstFeedAnswer } from '../chart-data';
import { bseChartSymbol, pickIndianListing, plainCompanyName, searchTexts, type BseLookupDeps } from '../bse-chart-symbol';

const URL_A = '/api/v1/chart/AETHER?market=IN&interval=1wk&range=10y';
const answer = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
const series = (sym: string) => ({ symbol: sym, bars: [] } as any);
const hang = (signal: AbortSignal) => new Promise<never>((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));

test('a dropped connection and a restarting server are asked again without a click', async () => {
  let n = 0;
  _resetChartLoadCache(async () => { n++; if (n === 1) throw new TypeError('Failed to fetch'); return n === 2 ? answer(502, null) : answer(200, { ok: true, ticker: 'AETHER' }); });
  const r = await chartFetch(URL_A);
  assert.equal(r.ok, true); assert.equal(n, 3);
  _resetChartLoadCache();
});

test('"no price history" is final: asked once', async () => {
  let n = 0;
  _resetChartLoadCache(async () => { n++; return answer(404, { ok: false, error: 'No price history found' }); });
  assert.equal((await chartFetch(URL_A)).status, 404); assert.equal(n, 1);
  _resetChartLoadCache();
  assert.deepEqual([0, 404, 400, 401, 429, 503].map(isTransientStatus), [true, false, false, false, true, true]);
});

test('a silent feed address does not hold the chart: the next one is asked and the slow one is stopped', async () => {
  let stopped = false;
  const t0 = Date.now();
  const d = await firstFeedAnswer([(s) => { s.addEventListener('abort', () => { stopped = true; }); return hang(s); }, async () => ({ data: series('X') })], [0, 30]);
  assert.equal(d?.symbol, 'X'); assert.ok(Date.now() - t0 < 1000); assert.equal(stopped, true);
});

test('feed: a failure moves on at once, two "unknown symbol" end it, all failing gives null', async () => {
  const t0 = Date.now();
  assert.equal((await firstFeedAnswer([async () => 'failed', async () => ({ data: series('Y') })], [0, 5000]))?.symbol, 'Y');
  let third = 0;
  assert.equal(await firstFeedAnswer([async () => 'unknown-symbol', async () => 'unknown-symbol', async () => { third++; return 'failed'; }], [0, 5000, 9000]), null);
  assert.equal(third, 0);
  assert.equal(await firstFeedAnswer([async () => { throw new Error('x'); }, async () => 'failed'], [0, 5000]), null);
  assert.ok(Date.now() - t0 < 1000);
});

test('BSE code → symbol: exact company name only, never the first result', async () => {
  assert.equal(plainCompanyName('K.P. Green Engg. Ltd'), plainCompanyName('KP Green Engineering Limited'));
  assert.deepEqual(searchTexts('KP Green Engg. Ltd'), ['KP Green Engineering', 'KP Green Engg.']);
  const q = [{ symbol: 'KPIGREEN.NS', longname: 'KPI Green Energy Limited' }, { symbol: 'KPGEL.BO', longname: 'KP Green Engineering Limited', quoteType: 'EQUITY' }];
  assert.equal(pickIndianListing('KP Green Engg. Ltd', q), 'KPGEL.BO');
  assert.equal(pickIndianListing('KP Green', q), null);
  assert.equal(pickIndianListing('Same Co', [{ symbol: 'A.BO', longname: 'Same Co Ltd' }, { symbol: 'B.BO', longname: 'Same Co Limited' }]), null);   // two companies fit
  assert.equal(pickIndianListing('Same Co', [{ symbol: 'SAME', longname: 'Same Co' }]), null);   // not an Indian listing
});

test('BSE look-up: a hit and a real miss are kept, a failed look-up is not', async () => {
  const kept: any[] = [];
  const deps = (o: Partial<BseLookupDeps>): BseLookupDeps => ({ name: async () => ({ name: 'Millworks Technologies Ltd', nse: null }), search: async () => [{ symbol: 'MILLWORKS.BO', longname: 'Millworks Technologies Limited' }], get: async () => null, set: async (k, v, ttl) => { kept.push([k, v.symbol, ttl]); }, ...o });
  assert.equal(await bseChartSymbol('544826', deps({})), 'MILLWORKS.BO');
  assert.equal(await bseChartSymbol('544827', deps({ search: async () => [] })), null);
  assert.equal(await bseChartSymbol('544828', deps({ search: async () => null })), null);
  assert.equal(await bseChartSymbol('544829', deps({ name: async () => null })), null);
  assert.equal(await bseChartSymbol('544830', deps({ name: async () => ({ name: 'X Ltd', nse: 'XYZ' }) })), 'XYZ.NS');
  assert.deepEqual(kept.map((k) => [k[0].slice(-6), k[1], k[2] / 86_400]), [['544826', 'MILLWORKS.BO', 180], ['544827', null, 1], ['544830', 'XYZ.NS', 180]]);
});

test('wiring: the cell retries by itself, and a layout from another tab is not written back', () => {
  const src = (p: string) => readFileSync(join(process.cwd(), 'src', p), 'utf8');
  const cell = src('components/charts/MultiChart.tsx');
  assert.match(cell, /addEventListener\('online', go\)/); assert.match(cell, /addEventListener\('visibilitychange', go\)/);
  assert.match(src('components/command-center/CommandCenter.tsx'), /if \(remoteRef\.current === L\) return;/);
});

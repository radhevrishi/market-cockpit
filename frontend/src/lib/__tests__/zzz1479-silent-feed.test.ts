// zzz1479 — a price feed that gave no answer is asked again after seconds, not after a minute; an unknown symbol is not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { failTtlMs, getDailySeries, _setChartSeriesStore } from '../chart-data';

const chart = () => { const t: number[] = [], c: number[] = []; const now = Math.floor(Date.now() / 86_400_000) * 86_400; for (let i = 60; i > 0; i--) { t.push(now - i * 86_400); c.push(100 + i); }
  return { chart: { result: [{ meta: { symbol: 'ZZTEST', dataGranularity: '1d', gmtoffset: 0 }, timestamp: t, indicators: { quote: [{ open: c, high: c, low: c, close: c, volume: c.map(() => 1000) }] } }] } }; };

test('silent feed: a second try two seconds later really asks again and gets the prices', async () => {
  const real = globalThis.fetch; let down = true, n = 0;
  _setChartSeriesStore(null);
  globalThis.fetch = (async () => { n++; return down ? new Response('', { status: 503 }) : Response.json(chart()); }) as any;
  try {
    assert.equal(await getDailySeries('IN', 'ZZTEST', '5y'), null);
    const first = n; down = false;
    assert.equal(await getDailySeries('IN', 'ZZTEST', '5y'), null); assert.equal(n, first, 'at once: not asked again');
    await new Promise((r) => setTimeout(r, 1_700));
    assert.ok((await getDailySeries('IN', 'ZZTEST', '5y'))?.bars.length);
    globalThis.fetch = (async () => { n++; return new Response('', { status: 404 }); }) as any;
    assert.equal(await getDailySeries('US', 'ZZNONE', '5y'), null);
    const k = n; await new Promise((r) => setTimeout(r, 1_700));
    assert.equal(await getDailySeries('US', 'ZZNONE', '5y'), null); assert.equal(n, k, 'an unknown symbol keeps the full minute');
  } finally { globalThis.fetch = real; }
});

test('after two silent answers the feed gets its minute of rest', () => {
  assert.deepEqual([undefined, 1, 2, 3].map(failTtlMs), [60_000, 1_500, 1_500, 60_000]);
});

test('Command Center: the list leaves room for the chart', () => {
  assert.match(readFileSync(join(__dirname, '../../components/command-center/CommandCenter.tsx'), 'utf8'), /min\(\$\{L\.leftW\}px, 100% - /);
});

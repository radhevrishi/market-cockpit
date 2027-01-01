import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commoditySpec, commoditySymbol, fmtDollarVolume } from '../commodities';
import { barDollarVolume, dollarVolumeAverage, dollarVolumeBars, inrToUsdRate } from '../dollar-volume';
import { parseCommodityBars } from '../commodity-history';
import { cleanTicker, validTicker, type Bar } from '../chart-math';
import { cellUrl, cleanGrid, defaultGrid, fullChartHref, gridFromParams } from '../multichart';

const bar = (date: string, c: number, v: number): Bar => ({ t: Date.parse(date), c, o: c, h: c, l: c, v });

test('resolves named futures and TradingView aliases without treating an equity ticker as a future', () => {
  assert.equal(commoditySymbol('COMEX:GC1!'), 'GC=F');
  assert.equal(cleanTicker('COMEX:SI1!'), 'SI=F');
  assert.equal(validTicker('US', 'GC=F'), true);
  assert.equal(validTicker('IN', 'GC=F'), false);
  assert.equal(validTicker('US', 'UNKNOWN=F'), false);
  assert.equal(commoditySymbol('ZS'), null);
  const c = gridFromParams(defaultGrid(), 'CBOT:ZC1!', 'IN').cells[0];
  assert.equal(c.t, 'ZC=F');
  assert.equal(c.m, 'US');
  assert.match(cellUrl(c), /chart\/ZC%3DF\?market=US/);
  assert.match(fullChartHref(c), /t=ZC%3DF&m=US/);
  assert.equal(cleanGrid({ n: 1, cells: [{ ...c, tf: '15m' }] }).cells[0].tf, 'D');
});

test('gold, silver, oil and cents-quoted corn use verified multipliers', () => {
  assert.equal(barDollarVolume(2500, 1000, commoditySpec('GC=F')?.multiplier), 250_000_000);
  assert.equal(barDollarVolume(30, 400, commoditySpec('SI=F')?.multiplier), 60_000_000);
  assert.equal(barDollarVolume(-37, 10, commoditySpec('CL=F')?.multiplier), 370_000);
  assert.equal(barDollarVolume(445, 100, commoditySpec('ZC=F')?.multiplier), 2_225_000);
  assert.deepEqual(dollarVolumeBars([bar('2026-12-21', 449, 25311)], 'ZC=F', 'USX', 'D'), [568231950]);
  assert.deepEqual(dollarVolumeBars([bar('2026-12-21', 449, 25311)], 'ZC=F', 'USD', 'D'), [568231950]);
  assert.deepEqual(dollarVolumeBars([bar('2026-12-21', 449, 25311)], 'NVDA', 'USX', 'D'), [null]);
  assert.equal(barDollarVolume(2500, 0), null);
  assert.equal(fmtDollarVolume(250_000_000), '$250.00M');
});

test('aggregates daily dollar volumes before computing weekly prices and withholds partial totals', () => {
  const bars = [bar('2026-12-14', 30, 400), bar('2026-12-15', 40, 100)];
  assert.deepEqual(dollarVolumeBars(bars, 'SI=F', 'USD', 'W'), [80_000_000]);
  assert.deepEqual(dollarVolumeBars([...bars, bar('2026-12-16', 40, 0)], 'SI=F', 'USD', 'W'), [null]);
  assert.equal(dollarVolumeAverage([60_000_000, 20_000_000], 2), 40_000_000);
  assert.equal(dollarVolumeAverage([60_000_000, null], 2), null);
});

test('uses dated FX for INR and never labels unconverted rupees as dollars', () => {
  const rates = new Map([['2026-12-14', 80], ['2026-12-16', 100]]);
  assert.equal(inrToUsdRate('2026-12-15', rates), 1 / 80);
  assert.equal(inrToUsdRate('2026-12-22', rates), null);
  const bars = [bar('2026-12-15', 160, 1000), bar('2026-12-16', 100, 1000)];
  assert.deepEqual(dollarVolumeBars(bars, 'INFY', 'INR', 'D', rates), [2000, 1000]);
  assert.deepEqual(dollarVolumeBars(bars, 'INFY', 'INR', 'D'), [null, null]);
  assert.deepEqual(dollarVolumeBars(bars, 'INFY', null, 'D'), [null, null]);
});

test('delayed futures fallback keeps actual contract volume and rejects malformed bars', () => {
  const stamp = Date.parse('2026-12-18T14:30:00Z') / 1000;
  assert.deepEqual(parseCommodityBars([{ v: [stamp, 2500, 2510, 2490, 2505, 400] },
    { v: [stamp + 86400, 2500, 2400, 2400, 2505, 600] }]),
    [bar('2026-12-18', 2505, 400)].map(x => ({ ...x, o: 2500, h: 2510, l: 2490 })));
});

test('commodity chart API returns per-bar notional and one venue-specific daily price series', async () => {
  const { NextRequest } = await import('next/server');
  const { GET } = await import('../../app/api/v1/chart/[ticker]/route');
  const { GET: getCommodities } = await import('../../app/api/v1/commodities/route');
  const { _resetChartDataForTests, _setChartSeriesStore } = await import('../chart-data');
  const original = global.fetch;
  const seen: string[] = [];
  _resetChartDataForTests();
  _setChartSeriesStore(null);
  global.fetch = (async (input: string) => {
    const url = new URL(input);
    const ticker = decodeURIComponent(url.pathname.split('/').at(-1)!);
    seen.push(ticker);
    const timestamp = Array.from({ length: 20 }, (_, i) => Date.UTC(2026, 10, i + 1, 16) / 1000);
    const close = timestamp.map(() => ticker === 'GC=F' ? 2500 : ticker === 'ZC=F' ? 449 : 30);
    return Response.json({ chart: { result: [{ timestamp, meta: { symbol: ticker, currency: ['ZC=F', 'ZW=F', 'ZS=F', 'KC=F', 'SB=F', 'CT=F'].includes(ticker) ? 'USX' : 'USD', dataGranularity: '1d' },
      indicators: { quote: [{ open: close, close, high: close, low: close, volume: timestamp.map(() => 400) }] } }] } });
  }) as typeof fetch;
  try {
    for (const [ticker, expected] of [['GC=F', 100_000_000], ['SI=F', 60_000_000], ['ZC=F', 8_980_000]] as const) {
      const result = await GET(new NextRequest('http://local/chart?market=US&interval=1d'), { params: Promise.resolve({ ticker }) });
      assert.equal(result.status, 200);
      const data = await result.json();
      assert.equal(data.ticker, ticker);
      assert.equal(data.bars.dv.at(-1), expected);
      assert.equal(data.bars.v.at(-1), 400);
      assert.equal(data.dollarVolume.average20, expected);
    }
    assert.deepEqual(seen, ['GC=F', 'SI=F', 'ZC=F']);
    const catalog = await (await getCommodities()).json();
    assert.equal(catalog.rows.length, 17);
    assert.ok(catalog.rows.every((row: { dollarVolume: number | null }) => (row.dollarVolume ?? 0) > 0));
    assert.deepEqual(catalog.rows.find((row: { symbol: string }) => row.symbol === 'ZC=F'),
      { symbol: 'ZC=F', price: 449, change: 0, asOf: '2026-11-20', dollarVolume: 8_980_000, average20: 8_980_000 });
  } finally { global.fetch = original; _resetChartDataForTests(); _setChartSeriesStore(null); }
});

test('a provider response with another futures symbol never enters the shared chart cache', async () => {
  const { chartFetch, sharedChartCache } = await import('../chart-load-cache');
  const url = cellUrl({ t: 'SI=F', m: 'US', tf: 'D' });
  const original = global.fetch;
  try {
    const valid = {
      ok: true, ticker: 'SI=F', symbol: 'SI=F', market: 'US', interval: '1d', basis: 'price',
      bars: { t: [1735776000000], o: [30], h: [32], l: [29], c: [31], v: [1000] },
    };
    global.fetch = (async () => Response.json({ ...valid, symbol: 'GC=F' })) as typeof fetch;
    const rejected = await chartFetch(url);
    assert.equal(rejected.status, 502);
    assert.equal(sharedChartCache().has(url), false);
    global.fetch = (async () => Response.json({ ...valid, bars: {} })) as typeof fetch;
    assert.equal((await chartFetch(url)).status, 502);
    assert.equal(sharedChartCache().has(url), false);
    global.fetch = (async () => Response.json(valid)) as typeof fetch;
    const retried = await chartFetch(url);
    assert.equal(retried.ok, true);
    assert.equal((await retried.json()).symbol, 'SI=F');
    assert.equal(sharedChartCache().has(url), true);
    const defaults = '/api/v1/chart/SI%3DF';
    try {
      assert.equal((await chartFetch(defaults)).ok, true);
    } finally {
      sharedChartCache().delete(defaults);
    }
  } finally {
    global.fetch = original;
    sharedChartCache().delete(url);
  }
});

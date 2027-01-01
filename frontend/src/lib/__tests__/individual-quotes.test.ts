import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectQuotes,
  exactSymbols,
  indiaQuoteWindow,
  nseTimestamp,
  quoteTimestamp,
  settledRow,
  sparkRow,
} from '../individual-quotes';
import { GET } from '../../app/api/market/quote/route';

const date = '2026-06-15';
const now = Date.parse(date + 'T06:00:00Z');
const wait = () => new Promise<never>(() => {});

test('symbol identity and first occurrence survive normalisation', () => {
  assert.deepEqual(exactSymbols(' ATLANTAELE,atlascycle,SJS,sjs,GVT&D,borana,!,abc.ns'), [
    'ATLANTAELE',
    'ATLASCYCLE',
    'SJS',
    'GVT&D',
    'BORANA',
  ]);
  assert.equal(exactSymbols(Array.from({ length: 40 }, (_, i) => 'S' + i).join(',')).length, 20);
});

test('India session boundaries isolate last close, preopen and current trades', () => {
  const window = (iso: string) => indiaQuoteWindow(new Date(iso + 'Z'));
  assert.equal(window('2026-06-14T05:00').date, '2026-06-12');
  assert.equal(window(date + 'T03:00').date, '2026-06-12');
  assert.equal(window(date + 'T03:35').key, date + ':pre');
  assert.equal(window(date + 'T03:45').key, date + ':regular');
  assert.equal(window(date + 'T10:00').closed, false);
  assert.equal(window(date + 'T13:00').key, date + ':closed');
  assert.equal(nseTimestamp('15-Jun-2026 11:30:00'), now);
  assert.equal(quoteTimestamp(now, date, now), new Date(now).toISOString());
  for (const ms of [now - 86400000, now + 120000, NaN, null])
    assert.equal(quoteTimestamp(ms, date, now), null);
});

test('reject malformed bars and avoid making up high/low or accepting an old Spark price', () => {
  assert.equal(settledRow('S', date, [105, 100, 200, 101, 110, 99])?.changePercent, 5);
  for (const bar of [[105, 0, 200, 101, 110, 99], [105, 100, 200, 101, 102, 99], [105, 100, 200], null])
    assert.equal(settledRow('S', date, bar), null);
  const input = { marketTime: now, lastPrice: 100, prevClose: 100, pChange: null, companyName: null };
  assert.equal(sparkRow('S', date, input, now)?.dayHigh, null);
  assert.equal(sparkRow('S', date, { ...input, marketTime: now - 86400000 }, now), null);
});

test('rapid full batch does not pay NSE wait or start expensive fallback', async () => {
  let backups = 0;
  const rows = await collectQuotes(
    ['A', 'B'],
    wait,
    async () =>
      new Map([
        ['A', 1],
        ['B', 2],
      ]),
    async () => {
      backups++;
      return new Map();
    },
    1000,
    1,
  );
  assert.deepEqual([...rows.values()], [1, 2]);
  assert.equal(backups, 0);
});

test('collect mixed providers, request only the missing symbols', async () => {
  let asked: string[] = [];
  const rows = await collectQuotes(
    ['A', 'B', 'C'],
    async (t) => (t === 'A' ? 1 : null),
    async () =>
      new Map([
        ['B', 2],
        ['D', 4],
      ]),
    async (missing) => {
      asked = missing;
      return new Map([['C', 3]]);
    },
    1000,
  );
  assert.deepEqual(asked, ['C']);
  assert.deepEqual([...rows.keys()].sort(), ['A', 'B', 'C']);
});
test('a provider outage cannot lose partial results or mutate them after the deadline', async () => {
  let release!: (n: number) => void;
  const late = new Promise<number>((r) => {
    release = r;
  });
  const rows = await collectQuotes(
    ['A', 'B'],
    async (t) => (t === 'A' ? 1 : late),
    async () => {
      throw Error('offline');
    },
    wait,
    25,
    5,
  );
  release(2);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([...rows], [['A', 1]]);
});

test('two reversed cold quote lists share one Spark call, preserve order, and reuse quotes per symbol', async (t) => {
  t.mock.method(Date, 'now', () => now);
  let spark = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (!String(url).includes('/finance/spark')) return wait();
    spark++;
    return Response.json({
      spark: {
        result: ['SJS.NS', 'ATLANTAELE.NS'].map((symbol) => ({
          symbol,
          response: [
            { meta: { regularMarketTime: now / 1000, regularMarketPrice: 102, previousClose: 100 } },
          ],
        })),
      },
    });
  });
  const call = (symbols: string) => GET(new Request('https://localhost/api/market/quote?symbols=' + symbols));
  const [a, b] = await Promise.all([call('sjs,ATLANTAELE'), call('ATLANTAELE,SJS')]);
  assert.match(a.headers.get('server-timing') || '', /providers/);
  assert.deepEqual(
    (await a.json()).stocks.map((s: any) => s.ticker),
    ['SJS', 'ATLANTAELE'],
  );
  assert.deepEqual(
    (await b.json()).stocks.map((s: any) => s.ticker),
    ['ATLANTAELE', 'SJS'],
  );
  const c = await call('SJS');
  assert.doesNotMatch(c.headers.get('server-timing') || '', /providers/);
  assert.equal((await c.json()).stocks[0].price, 102);
  assert.equal(spark, 1);
});

test('regular hours reject pre-open, future, or stale quotes but retain closing dates off-hours', () => {
  const opening = Date.parse(date + 'T03:45:00Z');
  assert.equal(quoteTimestamp(opening - 60_000, date, opening), null);
  assert.equal(quoteTimestamp(now - 31 * 60_000, date, now), null);
  assert.ok(quoteTimestamp(now - 16 * 60_000, date, now));
  assert.ok(quoteTimestamp(Date.parse(date + 'T10:00:00Z'), date, Date.parse(date + 'T17:00:00Z')));
});

test('one stalled fallback chart does not drop the earlier valid responses', async () => {
  let canRead: ((symbol: string) => boolean) | undefined;
  const result = await collectQuotes<number>(
    ['A', 'B'],
    wait,
    wait,
    async (_, publish, pending) => {
      canRead = pending;
      publish(10, 'A');
      assert.equal(pending('A'), false);
      assert.equal(pending('B'), true);
      return wait();
    },
    25,
    1,
  );
  assert.deepEqual([...result], [['A', 10]]);
  assert.equal(canRead?.('B'), false);
});

test('fast batch skips NSE calls for covered symbols, failure still starts primary immediately', async () => {
  const asked: string[] = [];
  const primary = async (t: string) => {
    asked.push(t);
    return 1;
  };
  await collectQuotes(
    ['A', 'B', 'C'],
    primary,
    async () =>
      new Map([
        ['A', 3],
        ['B', 4],
      ]),
    wait,
    1000,
    350,
    140,
  );
  assert.deepEqual(asked, ['C']);
  await collectQuotes(
    ['D'],
    primary,
    async () => {
      throw Error('offline');
    },
    wait,
    1000,
    350,
    140,
  );
  assert.deepEqual(asked, ['C', 'D']);
});

test('missing Spark gets a dated NSE quote, with one request shared across concurrent lists', async (t) => {
  t.mock.method(Date, 'now', () => now);
  let rows = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const u = new URL(String(url));
    if (!u.pathname.includes('quote-equity')) return Response.json({});
    rows++;
    await new Promise((resolve) => setImmediate(resolve));
    return Response.json({
      info: { symbol: u.searchParams.get('symbol') },
      priceInfo: { lastPrice: 123, previousClose: 100 },
      metadata: { lastUpdateTime: '15-Jun-2026 11:30:00' },
    });
  });
  const call = (symbols: string) => GET(new Request('https://localhost/api/market/quote?symbols=' + symbols));
  const results = await Promise.all([call('RELIANCE,GVT%26D'), call('GVT%26D,BORANA')]);
  assert.equal(rows, 3);
  assert.equal((await results[0].json()).stocks[1].ticker, 'GVT&D');
  const q = (await results[1].json()).stocks[0];
  assert.equal(q.priceSource, 'nse');
  assert.equal(q.changePercent, 23);
  assert.equal(q.quoteTime, new Date(now).toISOString());
});

test('a stale Spark print and an issuer mismatch fall back to the exact live chart', async (t) => {
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(String(url)).pathname;
    const meta = {
      symbol: 'TEST.NS',
      regularMarketTime: now / 1000,
      regularMarketPrice: 123,
      previousClose: 100,
    };
    if (path.includes('/finance/chart/')) return Response.json({ chart: { result: [{ meta }] } });
    if (path.includes('/finance/spark'))
      return Response.json({
        spark: {
          result: [
            {
              symbol: 'TEST.NS',
              response: [
                { meta: { ...meta, regularMarketPrice: 90, regularMarketTime: now / 1000 - 86400 } },
              ],
            },
          ],
        },
      });
    return Response.json({
      info: { symbol: 'OTHER' },
      priceInfo: { lastPrice: 125, previousClose: 100 },
      metadata: { lastUpdateTime: '15-Jun-2026 11:30:00' },
    });
  });
  const r = await GET(new Request('https://localhost/api/market/quote?symbols=TEST'));
  const q = (await r.json()).stocks[0];
  assert.equal(q.ticker, 'TEST');
  assert.equal(q.price, 123);
  assert.equal(q.priceSource, 'yahoo');
});

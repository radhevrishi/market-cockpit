import { _nseLatestReset } from '../nse-bse-feed';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { GET as feed } from '../../app/api/v1/concall-intel/live-feed/route';
import { GET as news } from '../../app/api/v1/news/route';
import { readAllEvidence, readEvidence, readPersistentBottlenecks } from '../news/evidence-accumulator';
import { buildContaminationMap } from '../news/node-ticker-accumulator';
import { kvSet } from '../kv';
import { earningsPrices, applyPrices } from '../earnings-prices';
import { normalizeTicker } from '../tickers';

// Isolate all route fixtures from configured production or developer stores.
for (const key of [
  'DATABASE_URL',
  'PG_URL',
  'POSTGRES_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'KV_REST_API_TOKEN',
  'KV_REST_API_URL',
])
  delete process.env[key];

const feedRead = (query: string) =>
  feed(new NextRequest('https://localhost/api/v1/concall-intel/live-feed?' + query));
const newsRead = (query: string) => news(new Request('https://localhost/api/v1/news?' + query));
const memory = (globalThis as any).__MC_LIVE_FEED_MEMO__ as Map<string, any>;

test('full, summary, bullish-only and exchange views can share one feed without losing data', async () => {
  const filings = [
    { symbol: 'SJS', exchange: 'NSE', is_high_bullish: true },
    { symbol: 'ACME', exchange: 'BSE', is_high_bullish: false },
  ];
  const payload = {
    filings,
    fetch_status: { state: 'OK' },
    generated_at: new Date(Date.now() - 120_000).toISOString(),
    count_total: 2,
  };
  const key = 'concall-feed:v26:days:7';
  memory.set(key, { payload, ts: Date.now() });
  try {
    const [a, b, c, d] = await Promise.all(
      ['view=summary', 'exchange=BSE', 'bullishOnly=1', ''].map(feedRead),
    );
    assert.match(a.headers.get('server-timing') || '', /feed/);
    assert.ok(Number(a.headers.get('x-mc-cache-age')) >= 120);
    assert.equal((await a.json()).filings.length, 0);
    assert.deepEqual((await b.json()).filings, [filings[1]]);
    assert.deepEqual((await c.json()).filings, [filings[0]]);
    assert.deepEqual((await d.json()).filings, filings);
  } finally {
    memory.delete(key);
  }
});

test('same-day evidence and ticker breadth retain decay, ordering and per-node identities after bulk reads', async () => {
  const last_seen = new Date().toISOString();
  for (const node of ['MEMORY_INFRA', 'COMPUTE_INFRA']) {
    await kvSet(
      'evidence:v2:' + node,
      {
        node,
        cumulative_score: node === 'COMPUTE_INFRA' ? 25 : 2,
        sample_count: 1,
        last_seen,
        confidence_pct: 1,
        top_samples: [{ source: 'Exchange', tier: 'PRIMARY', recorded_at: last_seen, title: 'Result' }],
      },
      300,
    );
    await kvSet(
      'beneficiary:node:v1:' + node,
      {
        entries: [
          { ticker: 'RELIANCE.NS', score: 4, last_seen },
          { ticker: 'TCS', score: 0.1, last_seen },
        ],
      },
      300,
    );
  }
  const nodes = ['MEMORY_INFRA', 'NONE', 'COMPUTE_INFRA', 'AGRI_INFRA'] as const;
  const rows = await readAllEvidence([...nodes]);
  assert.deepEqual(
    rows.map((x) => x.node),
    ['COMPUTE_INFRA', 'MEMORY_INFRA'],
  );
  assert.deepEqual(rows[0], await readEvidence('COMPUTE_INFRA'));
  const persistent = await readPersistentBottlenecks({ nodes: [...nodes], min_confidence: 0, limit: 1 });
  assert.equal(persistent[0].node, 'COMPUTE_INFRA');
  const counts = await buildContaminationMap();
  assert.equal(counts['RELIANCE.NS'], 2);
  assert.equal(counts.TCS, undefined);
  const r = await newsRead('evidence=1');
  assert.match(r.headers.get('server-timing') || '', /ledger/);
  assert.deepEqual((await r.json()).nodes, rows);
});

test('news searches and watchlist ranking never mutate shared base articles', async () => {
  const memo = (globalThis as any).__MC_NEWS_MEMO__;
  const key = 'news:articles:v39';
  const articles = Array.from({ length: 10 }, (_, i) => ({
    id: i,
    title: 'Title ' + i + ' &amp; text',
    source_name: 'NSE',
    region: i % 2 ? 'IN' : 'US',
    tickers: ['A' + i],
    importance_score: 1,
    article_type: 'GENERAL',
    summary: '',
  }));
  const original = structuredClone(articles);
  memo.set(key, { ts: Date.now(), articles });
  try {
    const [india, us] = await Promise.all(
      ['region=IN&search=title%201&watchlist=A1', 'region=US'].map(newsRead),
    );
    const a = await india.json(),
      b = await us.json();
    assert.equal(a.length, 1);
    assert.equal(a[0].id, 1);
    assert.equal(b.length, 5);
    assert.ok(b.every((r: any) => r.region === 'US'));
    assert.equal(india.headers.get('x-news-served-from'), 'live');
    assert.deepEqual(articles, original);
  } finally {
    memo.delete(key);
  }
});

test('earnings price batches stream before completion, preserve manual metadata, and encode exact symbols', async (t) => {
  const symbols = ['GVT&D', 'SJS', 'BORANA', 'M&M', 'RELIANCE'];
  assert.deepEqual(symbols.map(normalizeTicker), symbols);
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    if (url.includes('quotes?'))
      return Response.json({
        stocks: [
          { ticker: 'SJS', price: 1200, marketCap: 15e7 },
          { ticker: 'M&M', price: 10, staleEOD: true },
          { ticker: 'BORANA', price: 0 },
        ],
      });
    return Response.json({
      stocks: [
        { ticker: 'GVT&D', price: 20, marketCap: 123 },
        { ticker: 'SJS', price: 123 },
        { ticker: 'BORANA', price: 55 },
        { ticker: 'M&M', price: 32 },
      ],
    });
  });
  const updates: string[][] = [];
  let cards = symbols.map((symbol) => ({ symbol, cmp: 100, mcap: 10, isConviction: true }));
  await earningsPrices([...symbols, 'M&M'], new AbortController().signal, (prices) => {
    updates.push([...prices.keys()]);
    cards = applyPrices(cards, prices);
  });
  assert.deepEqual(updates, [['SJS'], ['GVT&D', 'BORANA', 'M&M']]);
  assert.equal(urls[1], '/api/market/quote?symbols=GVT%26D,BORANA,M%26M,RELIANCE');
  assert.deepEqual(
    cards.map((c) => [c.cmp, c.mcap]),
    [
      [20, 123],
      [1200, 15],
      [55, 10],
      [32, 10],
      [100, 10],
    ],
  );
  assert.ok(cards.every((c) => c.isConviction));
});

test('cancelled earnings enrichment cannot publish an old price or start the next wave', async (t) => {
  const ctl = new AbortController();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    ctl.abort();
    return Response.json({ stocks: [{ ticker: 'SJS', price: 100 }] });
  });
  await earningsPrices(['SJS', 'BORANA'], ctl.signal, () => assert.fail('stale update'));
  assert.equal(requests, 1);
});

test('simultaneous cold diagnostics share one unscored request and filter the exact day window', async (t) => {
  let exchange = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (!String(url).includes('nseindia.com/api/corporate-announcements')) return Response.json([]);
    exchange++;
    return Response.json([
      { subject: 'Filing', symbol: 'SJS', an_dt: new Date().toISOString() },
      { subject: 'Ancient', symbol: 'OLD', an_dt: '2020-12-01T04:36:29Z' },
    ]);
  });
  const [a, b] = await Promise.all([
    feedRead('days=14&cacheOnly=1&fields=symbol'),
    feedRead('days=14&cacheOnly=1&view=summary'),
  ]);
  const c = await feedRead('days=14&cacheOnly=1&bullishOnly=1');
  assert.deepEqual((await a.json()).filings, [{ symbol: 'SJS' }]);
  assert.deepEqual((await b.json()).filings, []);
  assert.deepEqual((await c.json()).filings, []);
  assert.equal(exchange, 1);
  assert.equal(memory.has('concall-feed:v26:days:14'), false);
});

test('cold feed requests score once, stale readers preserve original timestamp and a forced read skips the cached feed', async (t) => {
  _nseLatestReset();
  let exchange = 0;
  let release!: () => void;
  const blocker = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const target = String(url);
    if (target.includes('nseindia.com/api/corporate-announcements')) {
      exchange++;
      await blocker;
      return Response.json([
        { subject: 'Earnings Call Transcript', symbol: 'SJS', an_dt: new Date().toISOString() },
        { subject: 'Earnings Call Transcript', symbol: 'OLD', an_dt: '2010-12-01T04:36:29Z' },
      ]);
    }
    if (target.includes('api.bseindia.com')) return Response.json({ Table: [] });
    return Response.json([]);
  });
  const key = 'concall-feed:v26:days:4';
  const generated_at = new Date().toISOString();
  const payload = { filings: [{ symbol: 'OLD' }], generated_at, fetch_status: { state: 'OK' } };
  memory.set(key, { payload, ts: Date.now() - 70000 });
  try {
    const [a, b] = await Promise.all([feedRead('days=4'), feedRead('days=4&view=summary')]);
    assert.equal(a.headers.get('x-mc-cache'), 'stale');
    assert.equal(a.headers.get('cache-control'), 'no-store');
    assert.equal((await a.json()).generated_at, generated_at);
    assert.equal((await b.json()).cacheStatus, 'STALE_REFRESHING');
    memory.delete(key);
    const cold = Promise.all([feedRead('days=4'), feedRead('days=4&view=summary')]);
    release();
    const [full, summary] = await cold;
    assert.equal(exchange, 1);
    assert.deepEqual(
      (await full.json()).filings.map((row: any) => row.symbol),
      ['SJS'],
    );
    assert.deepEqual((await summary.json()).filings, []);
    memory.set(key, { payload, ts: Date.now() });
    const forced = await feedRead('days=4&force=1');
    assert.equal(forced.headers.get('x-mc-cache'), 'miss');
    assert.equal((await forced.json()).filings[0].symbol, 'SJS');
  } finally {
    release();
    memory.delete(key);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { dayMs } from '../tradebook/core';
import { comparisonData, dailyMove, median, openReturns } from '../portfolio-performance';
import { fetchPortfolioQuotes, stockQuote } from '../../app/(dashboard)/portfolio/helpers';

const from = '2025-01-02',
  to = '2026-01-02',
  checked = to + 'T11:30:00Z';
const holding = { symbol: 'ABC', entryPrice: 100, quantity: 2 };
const lot = { symbol: 'ABC', qty: 2, date: from, px: 100 };
const position = {
  symbol: 'ABC',
  isin: 'INE000000123',
  qty: 2,
  cost: 200,
  value: 240,
  avgCost: 100,
  price: 120,
  pnl: 40,
  pnlPct: 20,
  weight: 1,
  firstBuy: from,
  daysHeld: 365,
  ltcgPct: 0,
};
const snapshot = {
  builtAt: checked,
  priceDate: to,
  holdings: [position],
  unmatchedIsins: [],
  openLots: [lot],
};
const series = [110, 95].map((c) => [
  { t: dayMs(from), c: 100 },
  { t: dayMs('2026-01-01'), c: 100 },
  { t: dayMs(to), c },
]);
const near = (a: number | null | undefined, b: number) =>
  assert.ok(a != null && Math.abs(a - b) < 0.001, String(a) + ' expected ' + b);

test('one-year open lots use the same rupees and dates for Nifty 50 and Nifty 500', () => {
  const data = comparisonData(snapshot, series, checked);
  const out = openReturns(data, [holding]);
  near(out.book.xirr, 20);
  near(out.returns.get('ABC'), 20);
  near(out.indices[0].xirr, 10);
  near(out.indices[1].xirr, -5);
  near(out.indices[0].gainPct, 10);
  near(out.indices[1].gainPct, -5);
  near(data.daily[1]?.returnPct, -5);
});

test('two purchases and one missing index close never substitute a nearby session or a smaller base', () => {
  const fresh = { ...lot, qty: 1, date: '2026-01-01' };
  const data = comparisonData(
    { ...snapshot, openLots: [{ ...lot, qty: 1 }, fresh] },
    [series[0], series[1].filter((p) => p.t !== dayMs(fresh.date))],
    checked,
  );
  const out = openReturns(data, [holding]);
  near(out.indices[0].gainPct, 10);
  assert.equal(out.indices[1].xirr, null);
  assert.equal(out.indices[1].gainPct, null);
  assert.equal(data.daily[1], null);
  assert.equal(out.count, 1);
});

test('reject unmatched executions, ambiguous symbol mappings, changed lots or holdings and invalid purchase dates', () => {
  for (const s of [
    null,
    { ...snapshot, unmatchedIsins: [position.isin] },
    { ...snapshot, holdings: [position, position] },
    { ...snapshot, openLots: [{ ...lot, date: '2025-02-30' }] },
    { ...snapshot, openLots: [{ ...lot, date: '2027-01-01' }] },
    { ...snapshot, openLots: [{ ...lot, qty: 3 }] },
    { ...snapshot, openLots: [{ ...lot, px: 99 }] },
    { ...snapshot, holdings: [{ ...position, value: null }] },
  ]) {
    const data = comparisonData(s, series, checked);
    assert.deepEqual(data.positions, []);
    assert.equal(openReturns(data, [holding]).book.xirr, null);
  }
  const data = comparisonData(snapshot, series, checked);
  for (const holdings of [
    [holding, { ...holding, symbol: 'ABC-BE' }],
    [{ ...holding, quantity: 1 }],
    [{ ...holding, entryPrice: 101 }],
  ]) {
    assert.equal(openReturns(data, holdings).count, 0);
  }
});

test('short holding period shows price gain only', () => {
  const data = comparisonData({ ...snapshot, openLots: [{ ...lot, date: '2026-01-01' }] }, series, checked);
  const out = openReturns(data, [holding]);
  assert.equal(out.book.xirr, null);
  assert.equal(out.indices[1].xirr, null);
  near(out.book.gainPct, 20);
  near(out.indices[1].gainPct, -5);
});

test('daily returns have prior value denominator, suppress unknowns, reject mixed and intraday benchmark dates', () => {
  const a = { cmp: 90, currentValue: 90, dayPnl: -10, dayKnown: true, quoteTime: checked };
  const b = { ...a, dayKnown: false };
  const d = dailyMove([a, b]);
  assert.equal(d.count, 1);
  near(d.pct, -10);
  near(d.profit, -10);
  assert.equal(d.day, to);
  assert.equal(d.atClose, true);
  assert.equal(dailyMove([b]).profit, null);
  const mixed = dailyMove([a, { ...a, dayPnl: 10, quoteTime: from+'T11:30:00Z' }]);
  assert.equal(mixed.day, null);
  assert.equal(mixed.profit, null);
  assert.equal(mixed.pct, null);
  assert.equal(mixed.mixed, true);
  assert.equal(mixed.atClose, false);
  assert.equal(dailyMove([a, { ...a, quoteTime: undefined }]).profit, null);
  assert.equal(dailyMove([{ ...a, quoteTime: to + 'T05:30:00Z' }]).atClose, false);
  assert.equal(median([10, 30]), 20);
  assert.equal(median([30, -10, 0]), 0);
  assert.equal(median([]), null);
});

test('India quote parsing distinguishes no day evidence from a confirmed flat close', () => {
  const row = {
    ticker: 'ABC',
    price: 100,
    change: 0,
    changePercent: 0,
    company: 'ABC',
    industry: '',
    sector: '',
    dayHigh: 100,
    dayLow: 100,
  };
  assert.equal(stockQuote(row).dayKnown, false);
  assert.equal(stockQuote({ ...row, previousClose: 100 }).dayKnown, true);
  assert.equal(stockQuote({ ...row, previousClose: 90, staleEOD: true }).dayKnown, false);
  near(stockQuote({ ...row, previousClose: 80 }).changePercent, 25);
  near(stockQuote({ ...row, changePercent: 25 }).change, 20);
});

test('1,200 missing prices have a hard limit of 8 total quote requests', async (t) => {
  const fetcher = t.mock.method(globalThis, 'fetch', async (input: string) => {
    const symbols = new URL(input, 'https://fixture.test').searchParams.get('symbols');
    const tickers = symbols?.split(',') ?? ['UNRELATED'];
    return Response.json({ stocks: tickers.map(ticker => ({ticker, price:100})) });
  });
  const result = await fetchPortfolioQuotes(
    Array.from({ length: 1200 }, (_, i) => 'CO' + i),
    new AbortController().signal,
  );
  assert.equal(fetcher.mock.callCount(), 8);
  assert.equal(new Set(result.filter(q => q.ticker !== 'UNRELATED').map(q => q.ticker)).size, 60);
});

test('same-day executions are aggregated before comparison', () => {
  const part = { ...lot, qty: 1 };
  const data = comparisonData({ ...snapshot, openLots: [part, part] }, series, checked);
  assert.equal(data.positions[0].lots.length, 1);
  assert.equal(data.positions[0].lots[0].cost, 200);
  near(openReturns(data, [holding]).book.xirr, 20);
});

test('the private comparison endpoint rejects anonymous requests before reading the book', async () => {
  const { GET } = await import('../../app/api/v1/portfolio/comparisons/route');
  const response = await GET(new Request('https://fixture.test/api/v1/portfolio/comparisons'));
  assert.equal(response.status, 403);
  assert.doesNotMatch(await response.text(), /positions|lots/);
});

test('a cold feed uses targeted requests instead of a forced market rebuild for a normal book', async (t) => {
  const calls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input, 'https://fixture.test');
    calls.push(url);
    const symbols = url.searchParams.get('symbols')?.split(',') ?? ['UNRELATED'];
    return Response.json({ stocks: symbols.map(ticker => ({ticker, price:100})) });
  });
  const result = await fetchPortfolioQuotes(
    Array.from({ length: 52 }, (_, i) => 'S' + i),
    new AbortController().signal,
  );
  assert.equal(calls.filter(u => u.pathname === '/api/market/quotes').length,1);
  assert.equal(calls.some(u => u.searchParams.has('refresh')),false);
  assert.equal(result.filter(s => s.ticker !== 'UNRELATED').length,52);
});

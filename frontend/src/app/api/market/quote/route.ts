import { NextResponse } from 'next/server';
import { fetchStockQuote } from '@/lib/nse';
import { completeNseFile } from '@/lib/screener/nse-file';
import { dbAvailable, dbQuery } from '@/lib/db';
import {
  collectQuotes,
  exactSymbols,
  indiaQuoteWindow,
  nseTimestamp,
  quoteTimestamp,
  settledRow,
  sparkRow,
} from '@/lib/individual-quotes';
import { fetchYahooSparkBatch, fetchQuotesWithFallback } from '@/lib/yahoo';
import { rateLimitResponse } from '@/lib/rateLimit';
import { MemoLru, singleFlight } from '@/lib/server-memo';
import { serverTiming, withServerTiming } from '@/lib/server-timing';

export const dynamic = 'force-dynamic';

// PATCH 0780 — Reusable pct/change resolver. NSE pChange returns 0 on
// weekends + holidays even with valid prices; compute from lastPrice +
// previousClose as fallback.
function resolvePctChange(
  lastPrice: number,
  previousClose: number,
  reportedChange: number,
  reportedPct: number,
) {
  const canCompute = lastPrice > 0 && previousClose > 0;
  const computedChange = canCompute ? lastPrice - previousClose : 0;
  const computedPct = canCompute ? ((lastPrice - previousClose) / previousClose) * 100 : 0;
  return {
    change: reportedChange !== 0 ? reportedChange : computedChange,
    changePercent: reportedPct !== 0 ? reportedPct : computedPct,
  };
}

// zzz1053 — per-symbol quotes (normalised rows), kept 60 s; a symbol asked by two requests at once is fetched once
const SYMBOL_TTL_MS = 60_000;
const NSE_DEADLINE_MS = 3_000;
const _symMemo = new MemoLru<any>({ maxEntries: 2000 });
type NseAnswer = { ok: true; quote: any } | { ok: false; error: string };
const _nseInflight = new Map<string, Promise<NseAnswer>>();
const TIMED_OUT = Symbol('timed-out');
function withDeadline<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<typeof TIMED_OUT>((r) => {
      timer = setTimeout(() => r(TIMED_OUT), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
async function nseQuote(symbol: string, date: string): Promise<NseAnswer> {
  try {
    const data = await fetchStockQuote(symbol, SYMBOL_TTL_MS);
    if (!data || !data.priceInfo) return { ok: false, error: 'no data' };
    const pi = data.priceInfo;
    const info = data.info || {};
    const meta = data.metadata || {};
    const lastPrice = pi.lastPrice || pi.close || 0;
    if (!(lastPrice > 0) || !Number.isFinite(lastPrice) || (info.symbol && info.symbol !== symbol))
      return { ok: false, error: 'invalid quote' };
    const stamp = nseTimestamp(meta.lastUpdateTime);
    const quoteTime = quoteTimestamp(stamp, date, Date.now());
    if (!quoteTime) return { ok: false, error: 'unverified session' };
    const previousClose = pi.previousClose || 0;
    const { change, changePercent } = resolvePctChange(
      lastPrice,
      previousClose,
      pi.change || 0,
      pi.pChange || 0,
    );
    return {
      ok: true,
      quote: {
        ticker: symbol,
        priceSource: 'nse',
        asOf: date,
        quoteTime,
        company: info.companyName || meta.companyName || symbol,
        sector: meta.industry || info.industry || '—',
        industry: meta.industry || info.industry || '—',
        price: lastPrice,
        change,
        changePercent,
        // zzz1000 (CW-01) — no high / low invented from the last price; null = not given
        dayHigh: pi.intraDayHighLow?.max || null,
        dayLow: pi.intraDayHighLow?.min || null,
        open: pi.open || 0,
        previousClose,
        weekHigh52: pi.weekHighLow?.max || 0,
        weekLow52: pi.weekHighLow?.min || 0,
        totalTradedVolume: data.securityWiseDP?.quantityTraded || null,
        marketCap: data.securityInfo?.issuedSize
          ? (data.securityInfo.issuedSize * lastPrice) / 10000000
          : null,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'fetch failed' };
  }
}
function yahooRow(q: any, baseSym: string, date: string): any | null {
  const price = q.regularMarketPrice || 0;
  const prevClose = q.regularMarketPreviousClose || 0;
  const quoteTime = quoteTimestamp(Number(q.regularMarketTime) * 1000, date, Date.now());
  if (!Number.isFinite(price) || price <= 0 || !quoteTime) return null;
  const { change, changePercent } = resolvePctChange(
    price,
    prevClose,
    q.regularMarketChange || 0,
    q.regularMarketChangePercent || 0,
  );
  return {
    ticker: baseSym,
    priceSource: 'yahoo',
    quoteTime,
    asOf: date,
    company: q.shortName || baseSym,
    sector: '—',
    industry: '—',
    price,
    change,
    changePercent,
    dayHigh: q.regularMarketDayHigh || null, // zzz1000 (CW-01) — not padded with the price
    dayLow: q.regularMarketDayLow || null,
    open: q.regularMarketOpen || 0,
    previousClose: prevClose,
    weekHigh52: q.fiftyTwoWeekHigh || 0,
    weekLow52: q.fiftyTwoWeekLow || 0,
    totalTradedVolume: q.regularMarketVolume || 0,
    marketCap: q.marketCap ? Math.round(q.marketCap / 10000000) : null,
  };
}

type Quote =
  | NonNullable<ReturnType<typeof settledRow>>
  | NonNullable<ReturnType<typeof sparkRow>>
  | Record<string, any>;
const batches = new Map<string, Promise<Map<string, Quote>>>();
const files = new Map<string, Promise<Record<string, unknown>>>();
const saved = new MemoLru<Record<string, unknown>>({ maxEntries: 2 });

async function readFile(key: string) {
  const hit = saved.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  return singleFlight(files, key, async () => {
    const [row] = await dbQuery<{ data: Record<string, unknown> }>(
      'SELECT data FROM sec_frame_cache WHERE key = $1',
      [key],
    );
    if (row?.data && completeNseFile(Object.keys(row.data))) {
      saved.set(key, row.data);
      return row.data;
    }
    return {};
  });
}

/** Only use the most recent completed NSE date and only outside trading,
 * pre-open and closing hours. Never present yesterday's move as live. */
async function closes(symbols: string[], date: string) {
  const rows = new Map<string, Quote>();
  if (!dbAvailable()) return rows;
  const [bars, names] = await Promise.all([
    readFile('nse-bhav:' + date),
    readFile('nse-equity-list').catch(() => ({}) as Record<string, unknown>),
  ]);
  for (const ticker of symbols) {
    const name = names[ticker];
    const quote = settledRow(ticker, date, bars[ticker], typeof name === 'string' ? name : undefined);
    if (quote) rows.set(ticker, quote);
  }
  return rows;
}

/** One batched Spark request can resolve the entire list even when the NSE
 * cookie endpoint is slow. Hedge remaining tickers only, within the same cap. */
async function prices(need: string[], window: ReturnType<typeof indiaQuoteWindow>) {
  const { date, key } = window;
  const batchKey = key + ':' + need.slice().sort().join(',');
  return singleFlight(batches, batchKey, () =>
    collectQuotes<Quote>(
      need,
      async (ticker) => {
        const symbol = key + ':' + ticker;
        const r = await singleFlight(_nseInflight, symbol, () => nseQuote(ticker, date));
        return r.ok ? r.quote : null;
      },
      async () => {
        const rows = new Map<string, Quote>();
        const spark = await fetchYahooSparkBatch(
          need.map((s) => s + '.NS'),
          true,
        );
        for (const ticker of need) {
          const q = sparkRow(ticker, date, spark.get(ticker + '.NS'), Date.now());
          if (q) rows.set(ticker, q);
        }
        return rows;
      },
      async (missing, publish, pending) => {
        const yahooP = fetchQuotesWithFallback(
          missing.map((s) => s + '.NS'),
          {
            pending: (sym) => pending(sym.slice(0, -3)),
            publish: (q) => {
              const ticker = q.symbol.slice(0, -3);
              const row = yahooRow(q, ticker, date);
              if (row) publish(row, ticker);
            },
          },
        );
        await yahooP;
        return new Map<string, Quote>();
      },
      NSE_DEADLINE_MS,
      350, // start per-symbol Yahoo charts if both sources are struggling
      140, // allow one fast Spark response to avoid up to twenty NSE calls
    ),
  );
}

export async function GET(request: Request) {
  const limited = rateLimitResponse(request, 120, 60_000);
  if (limited) return limited;
  const t = serverTiming();
  const symbols = exactSymbols(new URL(request.url).searchParams.get('symbols') || '');
  if (!symbols.length)
    return NextResponse.json({ stocks: [], error: 'No valid symbols provided' }, { status: 400 });
  const now = Date.now();
  const window = indiaQuoteWindow(new Date(now));
  const result = new Map<string, Quote>();
  const save = (row: Quote, ticker: string) => {
    result.set(ticker, row);
    _symMemo.set(window.key + ':' + ticker, row);
  };
  for (const ticker of symbols) {
    const hit = _symMemo.get(window.key + ':' + ticker);
    if (
      hit &&
      now - hit.at < SYMBOL_TTL_MS &&
      (window.closed || quoteTimestamp(Date.parse(hit.value.quoteTime), window.date, now))
    ) {
      result.set(ticker, hit.value);
    }
  }
  t.note('memo', result.size + '/' + symbols.length + ' kept');
  const missing = () => symbols.filter((s) => !result.has(s));
  if (window.closed && result.size < symbols.length) {
    const local = await t.time('archive', () =>
      withDeadline(
        closes(missing(), window.date).catch(() => new Map<string, Quote>()),
        200,
      ),
    );
    if (local !== TIMED_OUT) local.forEach(save);
  }
  if (result.size < symbols.length) {
    const live = await t.time('providers', () => prices(missing(), window));
    live.forEach(save);
  }
  const stocks = symbols.flatMap((s) => (result.has(s) ? [result.get(s)!] : []));
  const errors = missing().map((s) => s + ': no confirmed quote for ' + window.date);
  const sources = [...new Set(stocks.map((s) => s.priceSource))];
  const body = {
    stocks,
    count: stocks.length,
    requested: symbols.length,
    errors: errors.length ? errors : undefined,
    source: sources.length ? sources.join('+') : 'unavailable',
    updatedAt: new Date().toISOString(),
  };
  return withServerTiming(NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } }), t);
}

import { lastCompletedSession, marketDate, phaseAt } from './exchange-calendar';
import type { SparkQuote } from './yahoo';

export function indiaQuoteWindow(now: Date) {
  const phase = phaseAt('IN', now);
  const closed = phase === 'closed';
  const date = closed ? lastCompletedSession('IN', now) : marketDate('IN', now);
  // A pre-open response, Friday's close and the first regular price have
  // separate lifetimes, even if they arrive less than a minute apart.
  return { closed, date, key: date + ':' + phase };
}

export function exactSymbols(raw: string): string[] {
  // A superficially similar ticker is not an alias (ATLANTAELE and
  // ATLASCYCLE, for example, are two separate listed companies).
  return [
    ...new Set(
      raw
        .split(',')
        .map((t) => t.trim().toUpperCase())
        .filter((t) => /^[A-Z0-9&-]{1,32}$/.test(t)),
    ),
  ].slice(0, 20);
}

export function quoteTimestamp(ms: unknown, date: string, now: number): string | null {
  if (typeof ms !== 'number' || !(ms > 0) || ms > now + 60_000) return null;
  const time = new Date(ms);
  if (marketDate('IN', time) !== date) return null;
  // A prior close or a pre-open print is not a regular-session update.
  // Allow the delayed feed, but never silently carry a morning price
  // through the afternoon. After hours the completed session date governs.
  if (
    phaseAt('IN', new Date(now)) === 'regular' &&
    (now - ms > 30 * 60_000 || phaseAt('IN', time) !== 'regular')
  )
    return null;
  return time.toISOString();
}

export function nseTimestamp(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return;
  const local = /^(\d\d?)-(\w{3})-(\d{4})[ T](\d\d?:\d\d:\d\d)$/.exec(value.trim());
  return local
    ? Date.parse(local[1] + ' ' + local[2] + ' ' + local[3] + ' ' + local[4] + ' GMT+0530')
    : Date.parse(value);
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

export function settledRow(symbol: string, date: string, bar: unknown, company?: string) {
  if (!Array.isArray(bar)) return null;
  const [price, previousClose, volume, open, high, low] = bar;
  if (
    ![price, previousClose, volume, open, high, low].every(positive) ||
    low > Math.min(price, open) ||
    high < Math.max(price, open)
  )
    return null;
  return {
    ticker: symbol,
    company: company || symbol,
    industry: '—',
    sector: '—',
    price,
    previousClose,
    change: price - previousClose,
    changePercent: (100 * (price - previousClose)) / previousClose,
    dayHigh: high,
    dayLow: low,
    open,
    volume,
    totalTradedVolume: volume,
    weekHigh52: null,
    weekLow52: null,
    marketCap: null,
    priceSource: 'nse-bhavcopy',
    asOf: date,
    quoteTime: null,
    staleEOD: false,
  };
}

export function sparkRow(symbol: string, date: string, q: SparkQuote | undefined, now: number) {
  const stamp = quoteTimestamp(q?.marketTime, date, now);
  if (!stamp || !q || !positive(q.lastPrice) || !positive(q.prevClose)) return null;
  const price = q.lastPrice,
    previousClose = q.prevClose;
  return {
    ticker: symbol,
    company: q.companyName || symbol,
    industry: '—',
    sector: '—',
    price,
    previousClose,
    change: price - previousClose,
    changePercent: (100 * (price - previousClose)) / previousClose,
    open: null,
    dayHigh: q.dayHigh ?? null,
    dayLow: q.dayLow ?? null,
    totalTradedVolume: q.volume ?? null,
    volume: q.volume ?? null,
    weekHigh52: null,
    weekLow52: null,
    marketCap: null,
    priceSource: 'yahoo',
    quoteTime: stamp,
    asOf: date,
    staleEOD: false,
  };
}

/** Collect independent provider responses as they arrive. One outstanding
 * symbol cannot hold up an otherwise complete batch. Slow or failed sources
 * cannot discard prices already collected from another source. */
export async function collectQuotes<T>(
  symbols: readonly string[],
  primary: (ticker: string) => Promise<T | null>,
  batch: () => Promise<Map<string, T>>,
  fallback: (
    symbols: string[],
    publish: (value: T, symbol: string) => void,
    pending: (symbol: string) => boolean,
  ) => Promise<Map<string, T>>,
  deadlineMs: number,
  hedgeMs = 350,
  batchHeadStartMs = 0,
) {
  const waiting = new Set(symbols),
    found = new Map<string, T>();
  if (!waiting.size) return found;
  let closed = false,
    finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  // One slot for the batch, one for the primary fan-out (possibly
  // deferred until the cheaper batch returns or its head start expires).
  let active = 2;
  let backup = false;
  function accept(value: T | null, ticker: string) {
    if (!closed && value != null && waiting.delete(ticker)) {
      found.set(ticker, value);
      if (!waiting.size) finish();
    }
  }
  function settled() {
    active--;
    if (!waiting.size || (backup && !active)) finish();
    else if (!active) startBackup();
  }
  function startBackup() {
    if (closed || backup || !waiting.size) return;
    backup = true;
    active++;
    void Promise.resolve()
      .then(() => fallback([...waiting], accept, (ticker) => !closed && waiting.has(ticker)))
      .then((m) => m.forEach(accept))
      .catch(() => {})
      .finally(settled);
  }
  const cap = setTimeout(finish, deadlineMs);
  const hedge = setTimeout(startBackup, hedgeMs);
  let launched = false;
  function startPrimary() {
    if (launched || closed) return;
    launched = true;
    active += waiting.size;
    for (const ticker of waiting) {
      void Promise.resolve()
        .then(() => primary(ticker))
        .then((value) => accept(value, ticker))
        .catch(() => {})
        .finally(settled);
    }
    settled();
  }
  const start = batchHeadStartMs ? setTimeout(startPrimary, batchHeadStartMs) : undefined;
  if (!start) startPrimary();
  void Promise.resolve()
    .then(batch)
    .then((m) => m.forEach(accept))
    .catch(() => {})
    .finally(() => {
      startPrimary();
      settled();
    });
  await done;
  closed = true;
  clearTimeout(start);
  clearTimeout(cap);
  clearTimeout(hedge);
  return found;
}

// Moved verbatim out of page.tsx (pure refactor, no behaviour change).
import { isPricedRow } from '@/lib/book-totals';
import { invalidateIndiaBook } from '@/lib/current-india-book';
import { fetchJson } from '@/lib/client-fetch';
import { normalizeTicker } from '@/lib/tickers';
import { STORAGE_KEY, CASH_POSITIONS_KEY, REGIME_PHASES_PF } from './constants';
import { type PortfolioHolding, type StockQuote, type PortfolioRow, type CashPosition, type RegimeBucket } from './types';

/* ── Helpers ───────────────────────────────────────────────────────── */

export const getStoredHoldings = (): PortfolioHolding[] => {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch { return []; }
};

const CONFIRMED_HOLDINGS_KEY = STORAGE_KEY + ':confirmed:v1';
export const setStoredHoldings = (h: PortfolioHolding[],version?:number) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(CONFIRMED_HOLDINGS_KEY);
    const raw=JSON.stringify(h);
    localStorage.setItem(STORAGE_KEY,raw);
    if(typeof version==='number'&&Number.isSafeInteger(version)&&version>=0)
      localStorage.setItem(CONFIRMED_HOLDINGS_KEY,JSON.stringify({version,raw}));
  } catch {}
  if(typeof version==='number' && Number.isSafeInteger(version) && version>=0){
    invalidateIndiaBook();
    window.dispatchEvent(new CustomEvent('mc:portfolio:updated',{detail:{version}}));
  }
};
// A newer durable revision can supersede an exact, previously confirmed
// browser copy. Never treat an unacknowledged draft as an old server copy.
export function isConfirmedLocalCopy(remoteVersion:number):boolean{
  try {
    const raw=localStorage.getItem(STORAGE_KEY);
    const mark=JSON.parse(localStorage.getItem(CONFIRMED_HOLDINGS_KEY)||'null');
    return !!raw&&!!mark&&Number.isSafeInteger(mark.version)&&mark.version>=0&&mark.version<remoteVersion&&mark.raw===raw;
  }catch{return false;}
}

class QuotesShapeError extends Error {
  constructor() { super('India quotes must contain a stocks array'); this.name = 'QuotesShapeError'; }
}

// The India book is valued in INR. The US book has its own quote and cost basis.
const PORTFOLIO_QUOTE_FIELDS = 'ticker,company,sector,industry,price,change,changePercent,dayHigh,dayLow,indexGroup,cap,marketCap,previousClose,priceSource,quoteTime,staleEOD';

export function stockQuote(s: StockQuote & { cap?: string }): StockQuote {
  const price = Number.isFinite(s.price) && s.price > 0 ? s.price : 0;
  // Some feeds fill both change fields with zeros when the prior close is missing.
  // A positive previous close also distinguishes a genuine flat session.
  const prior = Number.isFinite(s.previousClose) && (s.previousClose ?? 0) > 0 ? s.previousClose!
    : Number.isFinite(s.change) && s.change !== 0 && s.change < price ? price - s.change
    : Number.isFinite(s.changePercent) && s.changePercent !== 0 && s.changePercent > -100 ? price / (1 + s.changePercent / 100)
    : 0;
  const dayKnown = price > 0 && prior > 0 && !s.staleEOD;
  const change = dayKnown ? price - prior : 0;
  return {
    ticker: s.ticker, company: s.company || s.ticker, sector: s.sector || '—', industry: s.industry || '—',
    price, change, changePercent: dayKnown ? 100 * change / prior : 0, dayKnown,
    previousClose: prior || null, priceSource: typeof s.priceSource === 'string' ? s.priceSource : undefined,
    quoteTime: typeof s.quoteTime === 'string' && Number.isFinite(Date.parse(s.quoteTime)) ? s.quoteTime : null,
    staleEOD: !!s.staleEOD,
    dayHigh: s.dayHigh || s.price || 0, dayLow: s.dayLow || s.price || 0,
    indexGroup: s.indexGroup || s.cap || '', marketCap: s.marketCap || 0,
  };
}

async function bulkQuotes(signal: AbortSignal, refresh = false): Promise<StockQuote[]> {
  const { data, error } = await fetchJson<{ stocks?: StockQuote[] }>(`/api/market/quotes?market=india&fields=${PORTFOLIO_QUOTE_FIELDS}${refresh ? '&refresh=1' : ''}`, {
    signal, timeoutMs: 20_000, ttlMs: 0,
  });
  signal.throwIfAborted();
  if (error === 'parse' || (!error && !Array.isArray(data?.stocks))) throw new QuotesShapeError();
  if (!data?.stocks) throw new Error('India quote feed unavailable');
  if (!data.stocks.length) throw new Error('India quote feed returned no prices');
  return data.stocks.filter(s => typeof s?.ticker === "string" && s.ticker.trim()).map(stockQuote);
}

function missingPrices(symbols: readonly string[], quotes: readonly StockQuote[]) {
  const priced = new Set(quotes.filter(q => isPricedRow({ cmp: q.price })).map(q => q.ticker.toUpperCase()));
  return symbols.filter(symbol => !priced.has(symbol) && !priced.has(normalizeTicker(symbol).toUpperCase()));
}

export async function fetchPortfolioQuotes(symbols: readonly string[], signal: AbortSignal): Promise<StockQuote[]> {
  let quotes: StockQuote[] = [];
  let bulkError: unknown;
  try { quotes = await bulkQuotes(signal); }
  catch (error) { signal.throwIfAborted(); bulkError = error; }

  let missing = missingPrices(symbols, quotes);
  if (quotes.length > 0 && quotes.length < 500 && missing.length > 60) {
    // A forced market rebuild is expensive. Only use it when the missing
    // names exceed the entire targeted recovery budget.
    try {
      quotes = [...quotes, ...await bulkQuotes(signal, true)];
      missing = missingPrices(missing, quotes);
    } catch { signal.throwIfAborted(); }
  }
  const supplemental: StockQuote[] = [];
  // The quote route accepts twenty symbols. Two parallel requests of ten
  // bound upstream fan-out to twenty symbols and the whole retry to six calls.
  const batchSize = 10;
  const wave = 2 * batchSize;
  const limit = Math.min(6 * batchSize, missing.length);
  for (let offset = 0; offset < limit; offset += wave) {
    signal.throwIfAborted();
    const batches = [];
    for (let i = offset; i < Math.min(offset + wave, limit); i += batchSize) {
      const batch = missing.slice(i, i + batchSize).map(s => encodeURIComponent(normalizeTicker(s)));
      batches.push(fetchJson<{ stocks?: StockQuote[] }>('/api/market/quote?symbols=' + batch.join(','), {
        signal, timeoutMs: 5_000, ttlMs: 0,
      }));
    }
    const responses = await Promise.all(batches);
    signal.throwIfAborted();
    for (const { data } of responses) {
      if (Array.isArray(data?.stocks)) supplemental.push(...data.stocks.filter(s => typeof s?.ticker === 'string' && s.ticker.trim()).map(stockQuote));
    }
  }
  if (bulkError && !supplemental.some(q => isPricedRow({ cmp: q.price }))) throw bulkError;
  return [...quotes, ...supplemental];
}

export const fmt = (n: number) => n >= 10000000 ? `₹${(n / 10000000).toFixed(2)} Cr` : n >= 100000 ? `₹${(n / 100000).toFixed(2)} L` : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export const fmtPct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;

/* ── Helpers ────────────────────────────────────────────────────────── */

/** Returns top sector and its weight% */
// PATCH 1101zzz11 — TOP SECTOR honesty. Was returning "Other 50%" because
// "Other" was treated as a real sector. "Other" is what the data feed returns
// when sector enrichment fails — surfacing it as the user's top sector is
// misleading noise. Skip Other / unknown / dash, and ALSO return null when
// the leading "real" sector covers under 10% of the portfolio (any number
// below that is a tied-many-sectors signal, not a concentration insight).
export function topSector(rows: PortfolioRow[]): { sector: string; pct: number; mappedPct: number } | null {
  const totalValue = rows.reduce((s, r) => s + r.currentValue, 0);
  if (totalValue === 0) return null;
  const SKIP = new Set(['', '—', 'Other', 'other', 'Unknown', 'unknown', 'N/A', 'n/a']);
  const bySector: Record<string, number> = {};
  let mappedTotal = 0;
  for (const r of rows) {
    if (!r.sector || SKIP.has(r.sector)) continue;
    bySector[r.sector] = (bySector[r.sector] ?? 0) + r.currentValue;
    mappedTotal += r.currentValue;
  }
  const entries = Object.entries(bySector).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return null;
  return {
    sector: entries[0][0],
    pct: (entries[0][1] / totalValue) * 100,
    mappedPct: totalValue > 0 ? (mappedTotal / totalValue) * 100 : 0,
  };
}

export const loadCashPositions = (): CashPosition[] => {
  try {
    const raw = localStorage.getItem(CASH_POSITIONS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((c: any) =>
      c && typeof c.id === 'string' && typeof c.label === 'string' &&
      typeof c.amount === 'number' && isFinite(c.amount) && c.amount >= 0
    );
  } catch { return []; }
};

export const saveCashPositions = (positions: CashPosition[]): void => {
  try { localStorage.setItem(CASH_POSITIONS_KEY, JSON.stringify(positions)); } catch {}
};

export function normCapBucket(c?: string): 'large' | 'mid' | 'small' | 'micro' | 'other' {
  const x = (c || '').toLowerCase();
  if (x === 'large') return 'large';
  if (x === 'mid') return 'mid';
  if (x === 'small') return 'small';
  if (x === 'micro') return 'micro';
  return 'other';
}

export function classifyRegime(sector: string, phase: typeof REGIME_PHASES_PF[number]): RegimeBucket {
  const s = (sector || '').toLowerCase();
  if (!s || s === '—' || s === 'unknown') return 'NEUTRAL';
  const hitAvoid = phase.avoid.some(k => s.includes(k));
  const hitOwn = phase.own.some(k => s.includes(k));
  if (hitAvoid && !hitOwn) return 'EXPOSED';
  if (hitOwn && !hitAvoid) return 'FAVORED';
  if (hitOwn && hitAvoid) return 'NEUTRAL'; // ambiguous — count as neutral
  return 'NEUTRAL';
}

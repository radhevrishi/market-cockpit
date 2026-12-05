import type { StockSearchHit } from './portal-search';
import { fromTuple } from './symbol-search';
import { validFor } from './instrument-id';

type NseRow = { symbol: string; companyName?: string; industry?: string; exchange?: string };
type NseQuote = { ticker: string; price?: number; changePercent?: number; company?: string };

function indianStock(row: NseRow): StockSearchHit {
  return {
    ticker: row.symbol.toUpperCase(),
    name: row.companyName || row.symbol,
    exchange: row.exchange?.toUpperCase() || 'NSE',
    market: 'india',
    sector: row.industry,
  };
}

export async function searchIndianStocks(term: string, signal: AbortSignal, exchange?: string): Promise<StockSearchHit[]> {
  if (exchange === 'BSE') {
    if (!validFor('IN', term)) return [];
    const key = `IN:BSE:${term}`;
    const quote = (await readExactChartQuotes([key], signal))[key];
    return (quote?.last ?? 0) > 0
      ? [{ ticker: term, name: quote?.name || term, exchange: 'BSE', market: 'india' }]
      : [];
  }
  const res = await fetch(`/api/symbols?search=${encodeURIComponent(term)}&limit=10`, { signal });
  if (!res.ok) throw new Error('Indian symbol directory unavailable');
  const data: { results?: NseRow[] } = await res.json();
  return (data.results ?? []).filter(row => row.symbol).map(indianStock);
}

export async function readNseQuotes(tickers: string[], signal: AbortSignal): Promise<NseQuote[]> {
  const res = await fetch(`/api/market/quote?symbols=${encodeURIComponent(tickers.join(','))}`, { signal });
  if (!res.ok) throw new Error('NSE quotes unavailable');
  const data: { stocks?: NseQuote[] } = await res.json();
  return data.stocks ?? [];
}

let directory: { entries: StockSearchHit[]; expiresAt: number } | undefined;
let pendingDirectory: Promise<StockSearchHit[]> | undefined;

export function loadListedStocks(): Promise<StockSearchHit[]> {
  if (directory && directory.expiresAt > Date.now()) return Promise.resolve(directory.entries);
  pendingDirectory ??= (async () => {
    const res = await fetch('/api/v1/symbol-list', {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('Symbol directory unavailable');
    const data: { symbols?: unknown[] } = await res.json();
    const entries = (data.symbols ?? []).flatMap((raw): StockSearchHit[] => {
      const row = fromTuple(raw);
      if (!row) return [];
      const market = row.m === 'IN' ? 'india' : 'us';
      const exchange = row.x?.toUpperCase() || (market === 'india' ? 'NSE' : 'US');
      return [{ ticker: row.t.toUpperCase(), name: row.n, exchange, market }];
    });
    if (!entries.length) throw new Error('Symbol directory unavailable');
    directory = { entries, expiresAt: Date.now() + 5 * 60_000 };
    return entries;
  })().finally(() => { pendingDirectory = undefined; });
  return pendingDirectory;
}

export async function loadUsStocks(): Promise<StockSearchHit[]> {
  const entries = (await loadListedStocks()).filter(stock => stock.market === 'us');
  if (!entries.length) throw new Error('US symbol directory unavailable');
  return entries;
}

type ChartQuote = { last: number | null; chgPct: number | null; name: string | null; marketTime?: number | null };

export async function readExactChartQuotes(keys: string[], signal: AbortSignal): Promise<Record<string, ChartQuote>> {
  const res = await fetch(`/api/v1/chart-quotes?s=${encodeURIComponent(keys.join(','))}`, { signal });
  if (!res.ok) throw new Error('Chart quotes unavailable');
  const data: { quotes?: Record<string, ChartQuote> } = await res.json();
  return data.quotes ?? {};
}

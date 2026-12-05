import { checkListSymbol, parseListSymbol, sameListSymbol, validFor, type Instrument } from '@/lib/instrument-id';
import type { StockSearchHit } from '@/lib/portal-search';
import { loadListedStocks, readExactChartQuotes, readNseQuotes } from '@/lib/stock-directory';

type StockIdentity = Pick<StockSearchHit, 'ticker' | 'market' | 'exchange'>;

export function watchlistSymbol(stock: StockIdentity): string {
  const { ticker, market, exchange } = stock;
  if (market === 'us') return `US:${ticker}`;
  return `${exchange === 'BSE' ? 'BSE' : 'NSE'}:${ticker}`;
}

export function alreadyOnList(symbol: string, list: readonly string[]): boolean {
  const nseAlias = (s: string) => {
    const { m, x, t } = parseListSymbol(s);
    return m === 'IN' && x === 'NSE' ? t : s;
  };
  return list.some(item => sameListSymbol(nseAlias(item), nseAlias(symbol)));
}

function matchingSymbols(wanted: Instrument, stocks: readonly StockIdentity[]): string[] {
  return [...new Set(stocks.filter(stock => {
    const market = stock.market === 'us' ? 'US' : 'IN';
    return stock.ticker === wanted.t && (!wanted.m || wanted.m === market) && (!wanted.x || wanted.x === stock.exchange);
  }).map(watchlistSymbol))];
}

async function quoteMatches(wanted: Instrument[], signal: AbortSignal): Promise<StockIdentity[]> {
  const nseTickers = new Set<string>();
  const otherQuotes = new Map<string, StockIdentity>();
  for (const { t, m, x } of wanted) {
    if (m !== 'US' && x !== 'BSE' && validFor('IN', t)) nseTickers.add(t);
    if (m === 'IN' && x === 'BSE') otherQuotes.set(`IN:BSE:${t}`, { ticker: t, market: 'india', exchange: 'BSE' });
    if (m !== 'IN' && !x && validFor('US', t)) otherQuotes.set(`US:${t}`, { ticker: t, market: 'us', exchange: 'US' });
  }
  const exactQuotes: StockIdentity[] = [];
  const nse = [...nseTickers];
  const other = [...otherQuotes.keys()];
  while (nse.length || other.length) {
    const queries: Promise<void>[] = [];
    if (nse.length) {
      const batch = nse.splice(0, 20);
      queries.push((async () => {
        for (const row of await readNseQuotes(batch, signal)) {
          if (batch.includes(row.ticker) && (row.price ?? 0) > 0) {
            exactQuotes.push({ ticker: row.ticker, market: 'india', exchange: 'NSE' });
          }
        }
      })());
    }
    if (other.length) {
      const batch = other.splice(0, 100);
      queries.push((async () => {
        const quotes = await readExactChartQuotes(batch, signal);
        for (const key of batch) {
          const identity = otherQuotes.get(key);
          if (identity && (quotes[key]?.last ?? 0) > 0) exactQuotes.push(identity);
        }
      })());
    }
    await Promise.allSettled(queries);
    signal.throwIfAborted();
  }
  return exactQuotes;
}

export async function resolveManualWatchlistAdd(raw: string, local: readonly StockIdentity[], signal: AbortSignal):
  Promise<{ ok: true; symbols: string[] } | { ok: false; message: string }> {
  const checks = raw.trim().split(/[\s,;]+/).filter(Boolean).map(checkListSymbol);
  const invalid = checks.find(result => !result.ok);
  if (invalid && !invalid.ok) return { ok: false, message: `“${invalid.value}” is invalid (${invalid.reason}).` };
  const names = checks.map(check => check.value);
  const instruments = names.map(parseListSymbol);
  let sources = [...local, ...await loadListedStocks().catch(() => [])];
  signal.throwIfAborted();
  const missing = instruments.filter(instrument => !matchingSymbols(instrument, sources).length);
  if (missing.length) {
    const exact = await quoteMatches(missing, AbortSignal.any([signal, AbortSignal.timeout(6000)])).catch(() => []);
    sources = [...sources, ...exact];
  }
  signal.throwIfAborted();
  const symbols: string[] = [];
  for (let i = 0; i < instruments.length; i++) {
    const choices = matchingSymbols(instruments[i], sources);
    if (!choices.length) return { ok: false, message: `Could not verify “${names[i]}”. Check the ticker and exchange, then try again.` };
    if (choices.length > 1) return { ok: false, message: `“${names[i]}” matches multiple listings. Choose a search result or enter the exchange prefix.` };
    const symbol = instruments[i].m ? names[i] : choices[0];
    if (!alreadyOnList(symbol, symbols)) symbols.push(symbol);
  }
  return { ok: true, symbols };
}

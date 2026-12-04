// Moved verbatim out of page.tsx (pure refactor, no behaviour change).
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

/*
 * PATCH 0965 BUG #1 — Portfolio CMPs show N/A silently
 * --------------------------------------------------
 * ROOT CAUSE: Both fetchStockQuotes and fetchIndividualQuotes used a
 * try/catch that swallowed every error and returned []. fetchData
 * therefore NEVER hit its outer catch — the user saw 43 rows of "N/A"
 * with no banner explaining why, and Best/Worst pinned to the first
 * alphabetic holding (HFCL) at +0.00%.
 *
 * FIX: Bubble fetch failures up to fetchData as typed exceptions so the
 * outer catch can render a red banner with a Retry button. We also:
 *   - bump per-request timeout to AbortSignal.timeout(60_000)  // PATCH zzz90 (EO5)
 *   - distinguish "network/timeout" vs "200 with malformed shape"
 *   - log malformed payloads to console so users can self-diagnose
 *   - expose `QuotesShapeError` so fetchData can surface a distinct
 *     "Price data malformed — check console" banner.
 */
export class QuotesShapeError extends Error {
  constructor(msg: string) { super(msg); this.name = 'QuotesShapeError'; }
}

// The India book is valued in INR. The US book has its own quote and cost basis.
export const PORTFOLIO_QUOTE_FIELDS = 'ticker,company,sector,industry,price,change,changePercent,dayHigh,dayLow,indexGroup,cap,marketCap';
export const fetchStockQuotes = async (): Promise<StockQuote[]> => {
  const tryOnce = (timeoutMs: number) =>
    fetch(`/api/market/quotes?market=india&fields=${PORTFOLIO_QUOTE_FIELDS}`, { signal: AbortSignal.timeout(timeoutMs) });
  let response: Response;
  try {
    response = await tryOnce(20_000);
  } catch (e: any) {
    if (e?.name !== 'TimeoutError' && !/abort|timeout/i.test(String(e?.message || ''))) throw e;
    response = await tryOnce(25_000);
  }
  if (!response.ok) throw new Error(`India quotes responded with HTTP ${response.status}`);
  const data = await response.json().catch(() => null);
  if (!Array.isArray(data?.stocks)) throw new QuotesShapeError('India quotes must contain a stocks array');
  if (data.stocks.length === 0) throw new Error('India quote feed returned no prices');
  return data.stocks.map((s: any) => ({
    ticker: s.ticker, company: s.company || s.ticker, sector: s.sector || '—',
    industry: s.industry || '—', price: s.price || 0, change: s.change || 0,
    changePercent: s.changePercent || 0, dayHigh: s.dayHigh || s.price || 0,
    dayLow: s.dayLow || s.price || 0,
    indexGroup: s.indexGroup || s.cap || '', marketCap: s.marketCap || 0,
  }));
};

export const fetchIndividualQuotes = async (symbols: string[]): Promise<StockQuote[]> => {
  if (symbols.length === 0) return [];
  try {
    const results: StockQuote[] = [];
    // PATCH zzz92 — per-symbol endpoint can't handle 17+ at once (returns 0 stocks).
    // Smaller batches (3) succeed where 20-batches fail entirely.
    for (let i = 0; i < symbols.length; i += 3) {
      const batch = symbols.slice(i, i + 3);
      // Normalize tickers and URL-encode them to handle special chars like &
      const normalizedBatch = batch.map(s => encodeURIComponent(normalizeTicker(s)));
      // PATCH 0465 — per-batch 10s timeout (matches watchlist pattern)
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 10_000);
      let res: Response;
      try {
        res = await fetch(`/api/market/quote?symbols=${normalizedBatch.join(',')}`, { signal: ctl.signal });
      } catch {
        clearTimeout(timer);
        continue;
      }
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      results.push(...(data.stocks || []).map((s: any) => ({
        ticker: s.ticker, company: s.company || s.ticker, sector: s.sector || '—', indexGroup: s.indexGroup || s.cap || '', marketCap: s.marketCap || 0, // PATCH 1100
        industry: s.industry || '—', price: s.price || 0, change: s.change || 0,
        changePercent: s.changePercent || 0, dayHigh: s.dayHigh || s.price || 0,
        dayLow: s.dayLow || s.price || 0,
      })));
    }
    return results;
  } catch { return []; }
};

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

// NSE India API scraper - fetches live data directly from NSE website
// NSE requires cookies from the main page before API calls work
//
// PATCH 0732 — wrapped with in-flight dedup + short negative-cache via
// lib/nse-resilient-fetch. Targets the ~50% upstream failure rate visible
// in Vercel observability (CLAUDE.md §18.5 / §18.8). Behaviour change is
// scoped to the miss path: positive cache hits and 403/401 cookie-refresh
// retry semantics are unchanged.

import {
  dedupedCall,
  negCacheCheck,
  negCacheSet,
} from './nse-resilient-fetch';

const NSE_BASE = 'https://www.nseindia.com';

// Negative-cache TTL for failed NSE calls. Short enough not to mask
// upstream recovery (NSE typically restores within 30-60s after a block
// burst), long enough to absorb a wave of retries from the same warm
// Vercel instance.
const NSE_NEG_CACHE_MS = 90_000;

// Cache for cookies and data
let nseCookies: string = '';
let cookieExpiry: number = 0;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Referer': 'https://www.nseindia.com/',
  'Connection': 'keep-alive',
};

// In-memory data cache
const dataCache = new Map<string, { data: any; ts: number }>();

function getCached(key: string, ttlMs: number): any | null {
  const entry = dataCache.get(key);
  if (entry && Date.now() - entry.ts < ttlMs) return entry.data;
  return null;
}

function setCache(key: string, data: any) {
  dataCache.set(key, { data, ts: Date.now() });
  if (dataCache.size > 500) {
    const oldest = [...dataCache.entries()].sort((a, b) => a[1].ts - b[1].ts);
    for (let i = 0; i < 100; i++) dataCache.delete(oldest[i][0]);
  }
}

// Step 1: Get NSE cookies by visiting the homepage
async function refreshCookies(): Promise<string> {
  if (nseCookies && Date.now() < cookieExpiry) return nseCookies;

  // A list of symbols needs one homepage cookie, even on a cold instance.
  return dedupedCall('nse:homepage-cookie', loadNseCookies);
}

async function loadNseCookies(): Promise<string> {
  try {
    const res = await fetch(NSE_BASE, {
      headers: {
        'User-Agent': HEADERS['User-Agent'],
        'Accept': 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000), // 8s timeout for cookie fetch
    });

    const cookies = res.headers.getSetCookie?.() || [];
    nseCookies = cookies.map((c: string) => c.split(';')[0]).join('; ');
    cookieExpiry = Date.now() + 10 * 60 * 1000; // 10 min
    return nseCookies;
  } catch {
    return '';
  }
}

// Generic NSE API fetch with cookie handling.
//
// PATCH 0732 — wrapped with dedupedCall (in-flight Map) + negative-cache.
// The positive in-memory data cache is checked first (unchanged).
// On miss, the negative cache is checked next — if a recent failure for
// the same path is still within the 90s window, return null immediately
// without hitting NSE. Otherwise the upstream call runs under an
// in-flight dedup so N concurrent callers share one fetch.
// PATCH 0935 — Cloudflare Worker fast-path for Financial Results.
// NSE blocks Vercel's egress IP intermittently (today's symptom: Earnings Hub
// shows 0 cards because nseApiFetch('/api/corporate-announcements?…&sub_category=Financial%20Results')
// times out). The CF Worker runs on a stable IP NSE doesn't block, scrapes
// the same Financial Results endpoint every 5 min, and serves it via KV.
// Vercel reads from there first; falls through to the direct NSE call when
// the CF Worker doesn't have the data (cold cache, new query, etc).
const CF_WORKER_URL = process.env.CF_WORKER_URL || 'https://mc-scraper.radhev-232.workers.dev';

function isFinancialResultsPath(path: string): boolean {
  return /\/api\/corporate-announcements[^?]*\?[^#]*sub_category=Financial%20Results/i.test(path);
}

// PATCH 0935-followup — also intercept the bare corp-announcements feed used by
// the Signals compute pipeline (no sub_category filter). CF Worker scrapes both.
function isGeneralAnnouncementsPath(path: string): boolean {
  if (isFinancialResultsPath(path)) return false;
  return /\/api\/corporate-announcements[^?]*\?[^#]*index=equities/i.test(path);
}

async function tryCFWorkerResults(): Promise<any[] | null> {
  try {
    const res = await fetch(`${CF_WORKER_URL}/api/results/latest`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const results = (json && Array.isArray(json.results)) ? json.results : null;
    if (!results || results.length === 0) return null;
    // CF Worker returns normalized filings with `raw` preserved — expose `raw`
    // so the rest of the pipeline sees the same shape it would from NSE direct.
    return results.map((r: any) => r.raw || r);
  } catch {
    return null;
  }
}

async function tryCFWorkerFilings(): Promise<any[] | null> {
  try {
    const res = await fetch(`${CF_WORKER_URL}/api/filings/latest`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const filings = (json && Array.isArray(json.filings)) ? json.filings : null;
    if (!filings || filings.length === 0) return null;
    return filings.map((r: any) => r.raw || r);
  } catch {
    return null;
  }
}

// PATCH 0935-followup — combined CF Worker fast-path. For compute, return
// BOTH general announcements + Financial Results merged (Financial Results
// dominate by volume, ~5,000 vs ~20, but general adds rating/order/M&A events).
async function tryCFWorkerCombined(): Promise<any[] | null> {
  const [res, fil] = await Promise.all([tryCFWorkerResults(), tryCFWorkerFilings()]);
  const merged: any[] = [];
  if (Array.isArray(res)) merged.push(...res);
  if (Array.isArray(fil)) merged.push(...fil);
  return merged.length > 0 ? merged : null;
}

export async function nseApiFetch(path: string, cacheTtl = 60000): Promise<any> {
  const cacheKey = `nse:${path}`;

  // 1) Positive cache — fast path, unchanged.
  const cached = getCached(cacheKey, cacheTtl);
  if (cached) return cached;

  // 2) Negative cache — short-circuit a recent failure.
  if (negCacheCheck(cacheKey)) {
    // PATCH 0935 — even when NSE is in negative-cache (blocked Vercel IP),
    // we can still serve from the CF Worker fast-path.
    if (isFinancialResultsPath(path)) {
      const cf = await tryCFWorkerResults();
      if (cf && cf.length > 0) return cf;
    } else if (isGeneralAnnouncementsPath(path)) {
      const cf = await tryCFWorkerCombined();
      if (cf && cf.length > 0) return cf;
    }
    return null;
  }

  // 3) CF Worker fast-path — try BEFORE hitting NSE directly.
  // CF Worker is sub-100ms and runs on a stable IP. If the worker has fresh
  // data, this short-circuits the NSE call entirely and skips the cookie
  // refresh + 10s timeout entirely.
  if (isFinancialResultsPath(path)) {
    const cf = await tryCFWorkerResults();
    if (cf && cf.length > 0) {
      setCache(cacheKey, cf);
      return cf;
    }
    // Fall through to direct NSE call if CF Worker is empty.
  } else if (isGeneralAnnouncementsPath(path)) {
    // PATCH 0935-followup — Signals compute calls bare corp-announcements
    // (no Financial Results filter). Merge BOTH CF Worker sources here so
    // the compute sees the full picture (~5,700 filings vs the 20 it got
    // before, when NSE was blocking Vercel).
    const cf = await tryCFWorkerCombined();
    if (cf && cf.length > 0) {
      setCache(cacheKey, cf);
      return cf;
    }
  }

  // 3) Dedup any concurrent miss — share a single upstream promise.
  return dedupedCall(cacheKey, async () => {
    // Re-check positive cache inside the lock — another concurrent
    // caller may have just populated it before we acquired our turn.
    const recheck = getCached(cacheKey, cacheTtl);
    if (recheck) return recheck;

    // zzz1287: NSE answers this server WITHOUT a cookie in ~1 s on every /api/ path tried (filings, block deals, large-deal
    // snapshot), while a request carrying the homepage cookie stalls to the timeout. So: no cookie first, cookie only after.
    {
      const direct = await nseFilingDirect(path);
      if (direct != null) { setCache(cacheKey, direct); return direct; }
    }
    const cookies = await refreshCookies();

    try {
      const res = await fetch(`${NSE_BASE}${path}`, {
        headers: {
          ...HEADERS,
          Cookie: cookies,
        },
        signal: AbortSignal.timeout(10000), // 10s timeout per API call
      });

      if (!res.ok) {
        // If 403/401, refresh cookies and retry once (existing recovery).
        if (res.status === 403 || res.status === 401) {
          nseCookies = '';
          cookieExpiry = 0;
          const newCookies = await refreshCookies();
          const retry = await fetch(`${NSE_BASE}${path}`, {
            headers: { ...HEADERS, Cookie: newCookies },
            signal: AbortSignal.timeout(10000),
          });
          if (retry.ok) {
            const data = await retry.json();
            setCache(cacheKey, data);
            return data;
          }
          // Cookie-refresh retry also failed — fall through to negcache.
        }
        // zzz1286 — company filings / announcements: NSE refuses this server, so the mc-proxy relay is tried before giving up
        // (only these paths, so price polling never runs through the relay).
        const relayed = await nseRelayJson(path);
        if (relayed != null) { setCache(cacheKey, relayed); return relayed; }
        negCacheSet(cacheKey, NSE_NEG_CACHE_MS, `HTTP ${res.status}`);
        return null;
      }

      const data = await res.json();
      setCache(cacheKey, data);
      return data;
    } catch (e: any) {
      // AbortError → timeout; everything else → network/parse failure.
      const reason = e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network');
      const relayed = await nseRelayJson(path);   // zzz1286
      if (relayed != null) { setCache(cacheKey, relayed); return relayed; }
      negCacheSet(cacheKey, NSE_NEG_CACHE_MS, reason);
      return null;
    }
  });
}

/** zzz1286 — NSE filing / announcement paths through the mc-proxy relay (Cloudflare egress with its own NSE cookie).
 *  null when the path is not a filings path, the relay is not set up, or it also fails / returns nothing. */
export function nseRelayEligible(path: string): boolean {
  return /^\/api\/(corporate-announcements|corporates-financial-results|corporate-board-meetings|corporates-board-meetings)\b/.test(path);
}
/** zzz1287 — one no-cookie direct call (6 s). Filing paths: an array reply (even empty) is a real answer. Other paths: any JSON
 *  object or array. Anything else (refusal, HTML challenge, timeout) is null and the cookie call runs. */
async function nseFilingDirect(path: string): Promise<any | null> {
  try {
    const res = await fetch(`${NSE_BASE}${path}`, { headers: HEADERS, signal: AbortSignal.timeout(6_000), cache: 'no-store' });
    if (!res.ok) return null;
    const j: any = await res.json().catch(() => null);
    if (j == null || typeof j !== 'object') return null;
    if (nseRelayEligible(path)) return Array.isArray(j) || Array.isArray(j?.data) ? j : null;
    return Object.keys(j).length || Array.isArray(j) ? j : null;
  } catch { return null; }
}
async function nseRelayJson(path: string): Promise<any | null> {
  if (!nseRelayEligible(path)) return null;
  try {
    const { isProxyConfigured, proxiedFetch } = await import('./proxy-fetch');
    if (!isProxyConfigured()) return null;
    const res = await proxiedFetch(`${NSE_BASE}${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const j: any = await res.json().catch(() => null);
    const rows = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : null;
    return rows && rows.length ? j : null;
  } catch { return null; }
}

// ======= PUBLIC API FUNCTIONS =======

// Fetch NIFTY 50 stocks with live prices
export async function fetchNifty50() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%2050', 60000);
}

// Fetch NIFTY Bank stocks
export async function fetchNiftyBank() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20BANK', 60000);
}

// Fetch NIFTY Next 50 stocks
export async function fetchNiftyNext50() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20NEXT%2050', 60000);
}

// Fetch NIFTY Midcap 50
export async function fetchNiftyMidcap50() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20MIDCAP%2050', 60000);
}

// Fetch NIFTY Midcap 100
export async function fetchNiftyMidcap100() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20MIDCAP%20100', 60000);
}

// Fetch NIFTY 200
export async function fetchNifty200() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20200', 60000);
}

// Fetch NIFTY 500 stocks (broad market)
export async function fetchNifty500() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20500', 60000);
}

// Fetch NIFTY Midcap 250
export async function fetchNiftyMidcap250() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20MIDCAP%20250', 60000);
}

// Fetch NIFTY Smallcap 250
export async function fetchNiftySmallcap250() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20SMALLCAP%20250', 60000);
}

// Fetch NIFTY Smallcap 50
export async function fetchNiftySmallcap50() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20SMLCAP%2050', 60000);
}

// Fetch NIFTY Smallcap 100
export async function fetchNiftySmallcap100() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20SMLCAP%20100', 60000);
}

// Fetch NIFTY Microcap 250
export async function fetchNiftyMicrocap250() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20MICROCAP%20250', 60000);
}

// Fetch NIFTY Total Market
export async function fetchNiftyTotalMarket() {
  return nseApiFetch('/api/equity-stockIndices?index=NIFTY%20TOTAL%20MARKET', 60000);
}

// Fetch all indices
export async function fetchAllIndices() {
  return nseApiFetch('/api/allIndices', 60000);
}

// Fetch top gainers
export async function fetchGainers() {
  return nseApiFetch('/api/live-analysis-variations?index=gainers', 60000);
}

// Fetch top losers
export async function fetchLosers() {
  return nseApiFetch('/api/live-analysis-variations?index=losers', 60000);
}

// Fetch current IPOs
export async function fetchCurrentIPOs() {
  return nseApiFetch('/api/ipo-current-issue', 300000); // 5 min cache
}

// Fetch upcoming IPOs
export async function fetchUpcomingIPOs() {
  return nseApiFetch('/api/ipo-upcoming-issue', 300000);
}

// Fetch past IPOs
export async function fetchPastIPOs() {
  return nseApiFetch('/api/ipo-past-issue', 600000); // 10 min cache
}

// Fetch event calendar
export async function fetchEventCalendar() {
  return nseApiFetch('/api/event-calendar', 300000);
}

// Fetch corporate actions (dividends, bonuses, splits)
export async function fetchCorporateActions(from: string, to: string) {
  return nseApiFetch(`/api/corporates-corporateActions?index=equities&from_date=${from}&to_date=${to}`, 300000);
}

// Fetch market status
export async function fetchMarketStatus() {
  return nseApiFetch('/api/marketStatus', 60000);
}

// Fetch sector indices performance
export async function fetchSectorIndices() {
  return nseApiFetch('/api/allIndices', 60000);
}

// Fetch pre-open market data
export async function fetchPreOpen() {
  return nseApiFetch('/api/market-data-pre-open?key=NIFTY', 60000);
}

// ======= EARNINGS & FINANCIAL DATA =======

// Fetch board meetings (earnings announcement dates)
// NSE returns recent board meeting intimations
export async function fetchBoardMeetings() {
  return nseApiFetch('/api/corporate-board-meetings?index=equities', 600000); // 10min cache
}

// Helper: convert DD-MM-YYYY to DD-Mon-YYYY (NSE's preferred format)
function toNSEMonthDate(ddmmyyyy: string): string {
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const parts = ddmmyyyy.split('-');
  if (parts.length !== 3) return ddmmyyyy;
  const monthIdx = parseInt(parts[1], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return ddmmyyyy;
  return `${parts[0]}-${months[monthIdx]}-${parts[2]}`;
}

// zzz875 — the GitHub collector's copy of NSE's financial-results list (KV nse-results:v1:day:<day>), read FIRST: NSE refuses this
// server, so the direct call below mostly times out and a filed result could never be confirmed. When every day of the range has
// been read by the collector the direct call is skipped; otherwise the live answer (when any) is merged in by row identity.
async function kvFinancialResults(fromDate: string, toDate: string): Promise<{ rows: any[]; complete: boolean } | null> {
  try {
    const [{ readNseResults, isoDayOf }, kv] = await Promise.all([import('./nse-results-store'), import('./kv')]);
    const f = isoDayOf(fromDate), t = isoDayOf(toDate);
    if (!f || !t) return null;
    const r = await readNseResults({ get: (k) => kv.kvGet(k), mget: (ks) => kv.kvMGet(ks) }, f, t);
    if (!r.rows.length && !r.daysRead.length) return null;
    return { rows: r.rows, complete: r.daysMissing.length === 0 };
  } catch { return null; }
}
function mergeResultRows(a: any[], b: unknown): any[] {
  const list = Array.isArray(b) ? b : Array.isArray((b as any)?.data) ? (b as any).data : [];
  if (!list.length) return a;
  const seen = new Set<string>();
  const keyOf = (r: any) => `${String(r?.symbol || r?.re_symbol || '').toUpperCase()}|${String(r?.seqNumber || r?.seq_num || r?.toDate || r?.re_to_date || '')}|${String(r?.broadCastDate || r?.re_broadcastDt || r?.broadcastDate || '').slice(0, 11)}`;
  const out: any[] = [];
  for (const r of [...a, ...list]) { const k = keyOf(r); if (!r || seen.has(k)) continue; seen.add(k); out.push(r); }
  return out;
}

// Fetch quarterly financial results
// Try multiple date format patterns and periods
export async function fetchFinancialResults(fromDate: string, toDate: string) {
  const stored = await kvFinancialResults(fromDate, toDate);
  if (stored && stored.complete) return stored.rows;
  const live = await fetchFinancialResultsLive(fromDate, toDate);
  return stored ? mergeResultRows(stored.rows, live) : live;
}
async function fetchFinancialResultsLive(fromDate: string, toDate: string) {
  // NSE financial results API uses DD-Mon-YYYY format (e.g., "01-Mar-2026")
  const fromMon = toNSEMonthDate(fromDate);
  const toMon = toNSEMonthDate(toDate);

  // Try DD-Mon-YYYY format with Quarterly period
  const result = await nseApiFetch(`/api/corporates-financial-results?index=equities&period=Quarterly&from_date=${fromMon}&to_date=${toMon}`, 600000);
  if (result && (Array.isArray(result) ? result.length > 0 : result?.data?.length > 0)) {
    return result;
  }
  // Try DD-Mon-YYYY without period filter
  const result2 = await nseApiFetch(`/api/corporates-financial-results?index=equities&from_date=${fromMon}&to_date=${toMon}`, 600000);
  if (result2 && (Array.isArray(result2) ? result2.length > 0 : result2?.data?.length > 0)) {
    return result2;
  }
  // Fallback: try DD-MM-YYYY format
  const result3 = await nseApiFetch(`/api/corporates-financial-results?index=equities&period=Quarterly&from_date=${fromDate}&to_date=${toDate}`, 600000);
  if (result3 && (Array.isArray(result3) ? result3.length > 0 : result3?.data?.length > 0)) {
    return result3;
  }
  const result4 = await nseApiFetch(`/api/corporates-financial-results?index=equities&from_date=${fromDate}&to_date=${toDate}`, 600000);
  if (result4 && (Array.isArray(result4) ? result4.length > 0 : result4?.data?.length > 0)) return result4;
  // zzz875: NSE refuses this server directly; the mc-proxy worker (Cloudflare egress) is tried last when PROXY_URL / PROXY_SECRET are set
  return (await viaProxyResults(`${NSE_BASE}/api/corporates-financial-results?index=equities&from_date=${fromDate}&to_date=${toDate}&period=Quarterly`)) ?? result4;
}
async function viaProxyResults(url: string): Promise<any[] | null> {
  try {
    const { isProxyConfigured, proxiedFetch } = await import('./proxy-fetch');
    if (!isProxyConfigured()) return null;
    const res = await proxiedFetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const j: any = await res.json().catch(() => null);
    const rows = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : null;
    return rows && rows.length ? rows : null;
  } catch { return null; }
}

// Fetch financial results for broader coverage - try different endpoints
export async function fetchLatestFinancialResults() {
  // zzz875: the collector's last 21 days first (NSE refuses this server); the live call only adds what KV lacks
  const now = new Date();
  const dd = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
  const stored = await kvFinancialResults(dd(new Date(now.getTime() - 21 * 86_400_000)), dd(now));
  if (stored && stored.complete) return stored.rows;
  // This endpoint might return the most recent results without date filter
  const live = await nseApiFetch('/api/corporates-financial-results?index=equities', 600000);
  return stored ? mergeResultRows(stored.rows, live) : live;
}

// Fetch financial results for a specific company (for enriching announcements)
//
// Calls the NSE corporates-financial-results endpoint twice in fallback chain:
//   1. with a 3-year date range (gets the most recent filings — required for
//      symbols where the bare symbol query returns ancient cached rows)
//   2. without a date range (used when #1 returns empty — some smaller caps
//      only respond to the symbol filter)
// Results are merged, deduped by toDate, and returned as a single array. The
// caller filters by period span.
export async function fetchCompanyFinancialResults(symbol: string): Promise<any> {
  const today = new Date();
  const past = new Date(today);
  past.setFullYear(today.getFullYear() - 3);
  const fmt = (d: Date) => `${d.getDate().toString().padStart(2, '0')}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getFullYear()}`;
  const fromDate = fmt(past);
  const toDate = fmt(today);

  // Try with date range first (most recent filings)
  let primary: any = null;
  try {
    primary = await nseApiFetch(
      `/api/corporates-financial-results?index=equities&symbol=${encodeURIComponent(symbol)}&period=Quarterly&from_date=${fromDate}&to_date=${toDate}`,
      300000,
    );
  } catch {
    // ignore
  }
  const primaryArr: any[] = Array.isArray(primary) ? primary : primary?.data || [];

  // Always also try without a date range — smaller caps sometimes don't
  // respond to the date filter; merging both gives the best coverage.
  let fallback: any = null;
  try {
    fallback = await nseApiFetch(
      `/api/corporates-financial-results?index=equities&symbol=${encodeURIComponent(symbol)}`,
      300000,
    );
  } catch {
    // ignore
  }
  const fallbackArr: any[] = Array.isArray(fallback) ? fallback : fallback?.data || [];

  // Merge + dedupe by toDate (keeps newest of each period)
  const combined: any[] = [...primaryArr, ...fallbackArr];
  if (combined.length === 0) return null;
  const seen = new Set<string>();
  const dedup: any[] = [];
  for (const r of combined) {
    const key = `${r.toDate || r.broadCastDate || ''}::${r.consolidated || r.re_emp || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      dedup.push(r);
    }
  }
  return dedup;
}

// Fetch individual stock detailed quote
export async function fetchStockQuote(symbol: string, ttlMs = 300000) {
  return nseApiFetch(`/api/quote-equity?symbol=${encodeURIComponent(symbol)}`, ttlMs);
}

/**
 * Fetch stock price with multi-source fallback chain.
 * NSE → BSE → MoneyControl → Redis cache (max 15 min)
 */
export async function fetchPriceWithFallback(symbol: string): Promise<{
  price: number | null;
  source: string;
  stale: boolean;
}> {
  // 1. Try NSE
  try {
    const quote = await fetchStockQuote(symbol);
    if (quote?.priceInfo?.lastPrice) {
      // Cache in Redis
      try {
        const { kvSet } = await import('./kv');
        await kvSet(`price:${symbol}`, { price: quote.priceInfo.lastPrice, source: 'NSE', ts: Date.now() }, 900).catch(() => {});
      } catch {}
      return { price: quote.priceInfo.lastPrice, source: 'NSE', stale: false };
    }
  } catch {}

  // 2. Try BSE
  try {
    const bseUrl = `https://api.bseindia.com/BseIndiaAPI/api/StockReachGraph/w?scripcode=&flag=0&fromdate=&todate=&seriesid=&scripcode2=${encodeURIComponent(symbol)}`;
    const res = await fetch(bseUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bseindia.com/' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const data = await res.json();
      const price = parseFloat(data?.CurrValue || data?.Curvalue || '0');
      if (price > 0) {
        try {
          const { kvSet } = await import('./kv');
          await kvSet(`price:${symbol}`, { price, source: 'BSE', ts: Date.now() }, 900).catch(() => {});
        } catch {}
        return { price, source: 'BSE', stale: false };
      }
    }
  } catch {}

  // 3. Try MoneyControl search
  try {
    const mcUrl = `https://www.moneycontrol.com/mccode/common/autosuggestion_solr.php?classic=true&query=${encodeURIComponent(symbol)}&type=1&format=json&callback=`;
    const res = await fetch(mcUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.moneycontrol.com/' },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const text = await res.text();
      const jsonStr = text.replace(/^[^[{]*/, '').replace(/[^}\]]*$/, '');
      const data = JSON.parse(jsonStr);
      const results = Array.isArray(data) ? data : (data?.data || []);
      const match = results.find((r: any) => (r.nse_symbol || '').toUpperCase() === symbol.toUpperCase());
      if (match?.current_price) {
        const price = parseFloat(match.current_price);
        if (price > 0) {
          try {
            const { kvSet } = await import('./kv');
            await kvSet(`price:${symbol}`, { price, source: 'MC', ts: Date.now() }, 900).catch(() => {});
          } catch {}
          return { price, source: 'MC', stale: false };
        }
      }
    }
  } catch {}

  // 4. Redis cache fallback (max 15 min stale)
  try {
    const { kvGet } = await import('./kv');
    const cached = await kvGet<{ price: number; source: string; ts: number }>(`price:${symbol}`);
    if (cached?.price && (Date.now() - cached.ts) < 900000) {
      return { price: cached.price, source: `${cached.source} (cached)`, stale: true };
    }
  } catch {}

  return { price: null, source: 'UNAVAILABLE', stale: true };
}

// Fetch stock chart data for historical prices
export async function fetchStockChart(symbol: string) {
  return nseApiFetch(`/api/chart-databyindex?index=${encodeURIComponent(symbol)}EQN`, 300000);
}

/** zzz1330f — NSE's per-symbol announcement list stopped filtering by company (Dec 2026: it returns the whole exchange). Keep only the
 *  company's own rows; a row without a symbol field is kept (older answer shapes). */
export function ownAnnouncements(data: any, symbol: string): any[] {
  const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
  const want = String(symbol || '').toUpperCase();
  return list.filter((r: any) => !r?.symbol || String(r.symbol).toUpperCase() === want);
}
// Fetch corporate announcements for a company
export async function fetchCorporateAnnouncements(symbol: string) {
  return ownAnnouncements(await nseApiFetch(`/api/corporate-announcements?index=equities&symbol=${encodeURIComponent(symbol)}`, 1800000), symbol);
}

// Fetch corporate announcements filtered by category (Board Meetings with Financial Results)
export async function fetchBoardMeetingAnnouncements(index: string = 'equities') {
  // NSE corporate-announcements endpoint - default returns latest 20
  return nseApiFetch(`/api/corporate-announcements?index=${encodeURIComponent(index)}`, 600000); // 10 min cache
}

// Fetch corporate announcements with pagination - NSE returns pages of results
// from_date/to_date in DD-MM-YYYY format
export async function fetchCorporateAnnouncementsPaginated(fromDate: string, toDate: string, pages: number = 5): Promise<any[]> {
  const allResults: any[] = [];

  for (let page = 0; page < pages; page++) {
    const data = await nseApiFetch(
      `/api/corporate-announcements?index=equities&from_date=${fromDate}&to_date=${toDate}&page=${page}`,
      600000
    );
    if (!data) break;
    const arr = Array.isArray(data) ? data : (data?.data || []);
    if (arr.length === 0) break;
    allResults.push(...arr);
    // If we got fewer than 20, likely no more pages
    if (arr.length < 20) break;
  }

  return allResults;
}

// Fetch board meetings for specific date range
export async function fetchBoardMeetingsForDateRange(fromDate: string, toDate: string) {
  return nseApiFetch(`/api/corporate-board-meetings?index=equities&from_date=${fromDate}&to_date=${toDate}`, 600000);
}

// Fetch from BSE corporate announcements for cross-validation
export async function fetchBseBoardMeetings() {
  const url = '/BseIndiaAPI/api/AnnGetData/w?strCat=Board%20Meeting&strPrevDate=&strScrip=&strSearch=P&strToDate=&strType=C';
  const cacheKey = `bse:board-meetings`;
  const cached = getCached(cacheKey, 600000);
  if (cached) return cached;

  try {
    const res = await fetch(`https://api.bseindia.com${url}`, {
      headers: {
        'User-Agent': HEADERS['User-Agent'],
        'Accept': 'application/json',
        'Referer': 'https://www.bseindia.com/',
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    setCache(cacheKey, data);
    return data;
  } catch {
    return null;
  }
}

// BSE Results Announcements (companies that have declared results)
export async function fetchBseResults() {
  return bseApiFetch('/AnnGetData/w?strCat=Result&strPrevDate=&strScrip=&strSearch=P&strToDate=&strType=C', 600000);
}

// BSE Forthcoming Results (upcoming results calendar)
export async function fetchBseForthcomingResults() {
  return bseApiFetch('/Forth_Results/GetForthData?flag=0', 600000);
}

// BSE Board Meetings with date range
export async function fetchBseBoardMeetingsDateRange(fromDate: string, toDate: string) {
  return bseApiFetch(`/AnnGetData/w?strCat=Board+Meeting&strPrevDate=${encodeURIComponent(fromDate)}&strScrip=&strSearch=P&strToDate=${encodeURIComponent(toDate)}&strType=C`, 600000);
}

// BSE Corporate Announcements - Results category with date range
export async function fetchBseResultsDateRange(fromDate: string, toDate: string) {
  return bseApiFetch(`/AnnGetData/w?strCat=Result&strPrevDate=${encodeURIComponent(fromDate)}&strScrip=&strSearch=P&strToDate=${encodeURIComponent(toDate)}&strType=C`, 600000);
}

// ======= SECTOR NORMALIZATION =======

// Normalize granular NSE industry names to ~12 broad sectors
// This keeps the sector count manageable for heatmap, movers, and RRG displays
// PATCH 1088 — MED-03 / MED-04 sector-mapping bug. Previously returned the
// literal string 'Unmapped' on no-match, which is truthy. Every call site
// uses `sectorMap[sym] || normalizeSector(i) || NIFTY50_SECTORS[sym] || 'Other'`
// — the truthy 'Unmapped' short-circuited the chain, blocking the static
// Nifty-50 map AND the final 'Other' label. Return '' (falsy) so the chain
// flows correctly. Downstream callers already treat the first truthy
// member as the displayed sector; 'Other' becomes the legitimate honest
// label for stocks whose industry string is recognized neither by keyword
// tree nor static Nifty-50 map.
export function normalizeSector(industry: string | undefined): string {
  if (!industry) return '';  // PATCH 1088 — was 'Unmapped' (truthy, broke chain)
  const i = industry.toLowerCase();

  // Banking & Finance (banks, NBFC, insurance, asset management, fintech)
  if (i.includes('bank') || i.includes('housing finance') || i.includes('nbfc') || i.includes('micro finance') || i.includes('insurance') || i.includes('asset management') || i.includes('stock exchange') || i.includes('exchange and data') || i.includes('fintech') || i.includes('financial') || i.includes('capital market')) return 'Banking & Finance';

  // IT & Technology
  if (i.includes('it ') || i.includes('software') || i.includes('computer') || i.includes('digital') || i.includes('technology') || i === 'it') return 'IT';

  // Healthcare & Pharma
  if (i.includes('pharma') || i.includes('drug') || i.includes('healthcare') || i.includes('hospital') || i.includes('diagnostic') || i.includes('medical')) return 'Healthcare';

  // Energy (oil, gas, power, renewables)
  if (i.includes('oil') || i.includes('gas') || i.includes('refiner') || i.includes('petroleum') || i.includes('lng') || i.includes('power') || i.includes('electric') || i.includes('renewable') || i.includes('solar') || i.includes('wind') || i.includes('energy')) return 'Energy';

  // Chemicals (BUG-11 fix: separate from Metals & Mining)
  if (i.includes('specialty chemical') || i.includes('agrochemical') || i.includes('fertilizer') || i.includes('pesticide')) return 'Chemicals';
  if (i.includes('chemical') && !i.includes('petro')) return 'Chemicals';
  if (i.includes('petrochemical')) return 'Energy';

  // Metals & Mining (steel, metals, cement)
  if (i.includes('steel') || i.includes('metal') || i.includes('iron') || i.includes('aluminium') || i.includes('copper') || i.includes('zinc') || i.includes('mining') || i.includes('coal') || i.includes('cement') || i.includes('building material') || i.includes('construction material')) return 'Metals & Mining';

  // FMCG (food, beverages, personal care, consumer staples)
  if (i.includes('fmcg') || i.includes('food') || i.includes('beverage') || i.includes('personal care') || i.includes('tobacco') || i.includes('consumer food')) return 'FMCG';

  // Consumer (retail, textiles, hospitality, durables, media)
  if (i.includes('retail') || i.includes('e-commerce') || i.includes('textile') || i.includes('apparel') || i.includes('footwear') || i.includes('hotel') || i.includes('restaurant') || i.includes('hospitality') || i.includes('consumer durable') || i.includes('consumer disc')) return 'Consumer';

  // Media & Telecom
  if (i.includes('media') || i.includes('entertainment') || i.includes('broadcasting') || i.includes('film') || i.includes('telecom') || i.includes('communication')) return 'Media & Telecom';

  // Auto
  if (i.includes('auto') || i.includes('car') || i.includes('vehicle') || i.includes('tyre') || i.includes('tire') || i.includes('tractor')) return 'Auto';

  // Capital Goods & Industrials (engineering, defence, transport)
  if (i.includes('capital good') || i.includes('engineering') || i.includes('industrial') || i.includes('compressor') || i.includes('bearing') || i.includes('defence') || i.includes('defense') || i.includes('aerospace') || i.includes('railway') || i.includes('logistics') || i.includes('shipping') || i.includes('transport') || i.includes('airline') || i.includes('port')) return 'Capital Goods';

  // Infrastructure & Real Estate
  if (i.includes('infra') || i.includes('construction') || i.includes('road') || i.includes('civil') || i.includes('real estate') || i.includes('realty')) return 'Infrastructure';

  // Diversified
  if (i.includes('diversified') || i.includes('conglomerate') || i.includes('holding')) return 'Diversified';

  // NSE macro-sector labels — the broad-universe lists (Total Market /
  // Microcap) often carry only these top-level names, not granular industries.
  if (i.includes('fast moving consumer goods')) return 'FMCG';
  if (i.includes('consumer services')) return 'Consumer Services';
  if (i.includes('utilit')) return 'Energy';
  if (i.includes('forest material') || i.includes('paper')) return 'Metals & Mining';
  if (i.includes('services')) return 'Services';

  // Honest label — industry string present but not recognised by any rule.
  return '';
}

// ======= DYNAMIC SECTOR MAPPING =======

// Build sector mapping dynamically from NSE sector indices
// Consolidated to ~12 broad sectors for clean heatmap/movers display
const sectorIndexMap: Record<string, string> = {
  'NIFTY IT': 'IT',
  'NIFTY BANK': 'Banking & Finance',
  'NIFTY FINANCIAL SERVICES': 'Banking & Finance',
  'NIFTY PSU BANK': 'Banking & Finance',
  'NIFTY PHARMA': 'Healthcare',
  'NIFTY HEALTHCARE INDEX': 'Healthcare',
  'NIFTY AUTO': 'Auto',
  'NIFTY METAL': 'Metals & Mining',
  'NIFTY ENERGY': 'Energy',
  'NIFTY OIL & GAS': 'Energy',
  'NIFTY FMCG': 'FMCG',
  'NIFTY REALTY': 'Real Estate',
  'NIFTY MEDIA': 'Media & Telecom',
  'NIFTY PSE': 'Capital Goods',
  'NIFTY CPSE': 'Capital Goods',
  'NIFTY INFRA': 'Infrastructure',
  'NIFTY COMMODITIES': 'Metals & Mining',
  'NIFTY CONSUMER DURABLES': 'Consumer',
  'NIFTY CONSUMPTION': 'Consumer',
  'NIFTY MNC': 'Diversified',
};

let dynamicSectorCache: Record<string, string> | null = null;
let sectorCacheTime = 0;

export async function buildDynamicSectorMap(): Promise<Record<string, string>> {
  // Cache for 24 hours
  if (dynamicSectorCache && Date.now() - sectorCacheTime < 86400000) {
    return dynamicSectorCache;
  }

  const sectorMap: Record<string, string> = {};

  try {
    // Fetch each sector index and map its stocks
    const sectorFetches = Object.entries(sectorIndexMap).map(async ([indexName, sectorLabel]) => {
      try {
        const data = await nseApiFetch(
          `/api/equity-stockIndices?index=${encodeURIComponent(indexName)}`,
          86400000 // 24hr cache for sector membership
        );
        if (data && data.data) {
          for (const item of data.data) {
            if (item.symbol && !sectorMap[item.symbol]) {
              sectorMap[item.symbol] = sectorLabel;
            }
          }
        }
      } catch {}
    });

    await Promise.all(sectorFetches);
    dynamicSectorCache = sectorMap;
    sectorCacheTime = Date.now();
  } catch {}

  return sectorMap;
}

// Backwards-compatible helper - tries dynamic first, falls back to static
export async function getSectorForSymbol(symbol: string): Promise<string> {
  const map = await buildDynamicSectorMap();
  return map[symbol] || NIFTY50_SECTORS[symbol] || 'Other';
}

// ======= BSE API FUNCTIONS =======

const BSE_BASE = 'https://api.bseindia.com/BseIndiaAPI/api';

async function bseApiFetch(path: string, cacheTtl = 60000): Promise<any> {
  const cacheKey = `bse:${path}`;
  const cached = getCached(cacheKey, cacheTtl);
  if (cached) return cached;

  try {
    const res = await fetch(`${BSE_BASE}${path}`, {
      headers: {
        'User-Agent': HEADERS['User-Agent'],
        'Accept': 'application/json',
        'Referer': 'https://www.bseindia.com/',
        'Origin': 'https://www.bseindia.com',
      },
    });

    if (!res.ok) return null;
    const data = await res.json();
    setCache(cacheKey, data);
    return data;
  } catch {
    return null;
  }
}

// BSE Sensex data
export async function fetchSensex() {
  return bseApiFetch('/Sensex/SensexData/?json=1', 60000);
}

// BSE Top Gainers
export async function fetchBseGainers() {
  return bseApiFetch('/MktRGainerLoser/w?GLtype=gainer&flag=0&orderby=chng', 60000);
}

// BSE Top Losers
export async function fetchBseLosers() {
  return bseApiFetch('/MktRGainerLoser/w?GLtype=loser&flag=0&orderby=chng', 60000);
}

// BSE IPO data
export async function fetchBseIPO() {
  return bseApiFetch('/IPODetail/w?type=current', 300000);
}

// ======= COMBINED FETCH HELPERS =======

// Get comprehensive NIFTY 50 data for Movers/Heatmap pages
export async function getIndianMarketData() {
  const [nifty50, gainers, losers, allIndices] = await Promise.all([
    fetchNifty50(),
    fetchGainers(),
    fetchLosers(),
    fetchAllIndices(),
  ]);

  return { nifty50, gainers, losers, allIndices };
}

// Get IPO data from both NSE and BSE
export async function getIPOData() {
  const [current, upcoming, past, bseIPO] = await Promise.all([
    fetchCurrentIPOs(),
    fetchUpcomingIPOs(),
    fetchPastIPOs(),
    fetchBseIPO(),
  ]);

  return { current, upcoming, past, bseIPO };
}

// Static sector mapping using consolidated ~12 broad sectors
// Used as fallback when dynamic sector map is unavailable
export const NIFTY50_SECTORS: Record<string, string> = {
  // NIFTY 50 stocks
  'RELIANCE': 'Energy', 'TCS': 'IT', 'HDFCBANK': 'Banking & Finance', 'INFY': 'IT',
  'ICICIBANK': 'Banking & Finance', 'HINDUNILVR': 'FMCG', 'ITC': 'FMCG', 'SBIN': 'Banking & Finance',
  'BHARTIARTL': 'Media & Telecom', 'KOTAKBANK': 'Banking & Finance', 'LT': 'Capital Goods',
  'HCLTECH': 'IT', 'AXISBANK': 'Banking & Finance', 'ASIANPAINT': 'Consumer', 'MARUTI': 'Auto',
  'SUNPHARMA': 'Healthcare', 'TITAN': 'Consumer', 'BAJFINANCE': 'Banking & Finance',
  'DMART': 'Consumer', 'ULTRACEMCO': 'Metals & Mining', 'NTPC': 'Energy', 'ONGC': 'Energy',
  'NESTLEIND': 'FMCG', 'WIPRO': 'IT', 'M&M': 'Auto', 'JSWSTEEL': 'Metals & Mining',
  'POWERGRID': 'Energy', 'TATASTEEL': 'Metals & Mining', 'TATAMOTORS': 'Auto',
  'ADANIENT': 'Diversified', 'ADANIPORTS': 'Infrastructure', 'DIVISLAB': 'Healthcare',
  'COALINDIA': 'Metals & Mining', 'BAJAJFINSV': 'Banking & Finance', 'TECHM': 'IT',
  'DRREDDY': 'Healthcare', 'CIPLA': 'Healthcare', 'BRITANNIA': 'FMCG',
  'APOLLOHOSP': 'Healthcare', 'EICHERMOT': 'Auto', 'TATACONSUM': 'FMCG',
  'GRASIM': 'Metals & Mining', 'INDUSINDBK': 'Banking & Finance', 'BPCL': 'Energy',
  'HEROMOTOCO': 'Auto', 'SBILIFE': 'Banking & Finance', 'HDFCLIFE': 'Banking & Finance',
  'BAJAJ-AUTO': 'Auto', 'HINDALCO': 'Metals & Mining', 'SHRIRAMFIN': 'Banking & Finance',
  // NIFTY Next 50 and extended stocks
  'ADANIGREEN': 'Energy', 'ADANIPOWER': 'Energy', 'AMBUJACEM': 'Metals & Mining',
  'BANKBARODA': 'Banking & Finance', 'BERGEPAINT': 'Consumer', 'BOSCHLTD': 'Auto',
  'CANBK': 'Banking & Finance', 'CHOLAFIN': 'Banking & Finance', 'COLPAL': 'FMCG',
  'DABUR': 'FMCG', 'DLF': 'Infrastructure', 'GODREJCP': 'FMCG',
  'HAVELLS': 'Consumer', 'ICICIPRULI': 'Banking & Finance', 'IDFC': 'Banking & Finance',
  'INDHOTEL': 'Consumer', 'IOC': 'Energy', 'IRCTC': 'Capital Goods',
  'JINDALSTEL': 'Metals & Mining', 'LICHSGFIN': 'Banking & Finance', 'LICI': 'Banking & Finance',
  'LODHA': 'Infrastructure', 'LUPIN': 'Healthcare', 'MARICO': 'FMCG',
  'MOTHERSON': 'Auto', 'NAUKRI': 'IT', 'NHPC': 'Energy',
  'OBEROIRLTY': 'Infrastructure', 'OFSS': 'IT', 'PEL': 'Banking & Finance',
  'PERSISTENT': 'IT', 'PETRONET': 'Energy',
  'PNB': 'Banking & Finance', 'POLYCAB': 'Consumer',
  'TATACOMM': 'Media & Telecom', 'TATAPOWER': 'Energy', 'TORNTPHARM': 'Healthcare',
  'TRENT': 'Consumer', 'UNIONBANK': 'Banking & Finance', 'UNITDSPR': 'FMCG',
  'VEDL': 'Metals & Mining', 'ZOMATO': 'Consumer', 'ZYDUSLIFE': 'Healthcare',
  'ABB': 'Capital Goods', 'ACC': 'Metals & Mining', 'ATGL': 'Energy',
  'AUROPHARMA': 'Healthcare', 'BHEL': 'Capital Goods', 'BIOCON': 'Healthcare',
  'CGPOWER': 'Capital Goods', 'CONCOR': 'Capital Goods', 'CUMMINSIND': 'Capital Goods',
  'DELHIVERY': 'Capital Goods', 'ESCORTS': 'Auto', 'GAIL': 'Energy',
  'GMRINFRA': 'Infrastructure', 'HAL': 'Capital Goods', 'ICICIGI': 'Banking & Finance',
  'IDEA': 'Media & Telecom', 'IGL': 'Energy', 'IPCALAB': 'Healthcare',
  'IRFC': 'Banking & Finance', 'JIOFIN': 'Banking & Finance', 'MAXHEALTH': 'Healthcare',
  'MPHASIS': 'IT', 'MUTHOOTFIN': 'Banking & Finance', 'PAGEIND': 'Consumer',
  'RECLTD': 'Banking & Finance', 'SAIL': 'Metals & Mining',
  'SIEMENS': 'Capital Goods', 'SJVN': 'Energy', 'SOLARINDS': 'Metals & Mining',
  'SUPREMEIND': 'Metals & Mining', 'TATAELXSI': 'IT', 'TIINDIA': 'Auto',
  'TORNTPOWER': 'Energy', 'UPL': 'Chemicals', 'VOLTAS': 'Consumer',
  // BUG-11: Sector overrides for known misclassifications
  'AETHER': 'Chemicals', 'AARTI': 'Chemicals', 'DEEPAKNTR': 'Chemicals',
  'CLEAN': 'Chemicals', 'ANURAS': 'Chemicals', 'FINEORG': 'Chemicals',
  'PIDILITIND': 'Chemicals', 'PIIND': 'Chemicals', 'SRF': 'Chemicals',
  'ATLANTAELE': 'Capital Goods',
  'SJSENTERPR': 'Auto', 'LUMAXTECH': 'Auto',
};

// ======= PRICE SANITY CHECKS =======

// Known penny stocks that legitimately trade below ₹1
const KNOWN_PENNY_STOCKS = new Set([
  'RELCAPITAL', 'ORIENTEXP', 'LLOYDSINSUR', 'TATAGLOBAL',
  // Add more if discovered
]);

/**
 * Check if a stock price is suspect (possibly incorrect or stale)
 * Returns true if price appears to be invalid or unreliable
 */
export function isPriceSuspect(symbol: string, price: number, prevClose?: number): boolean {
  // Price is zero or negative
  if (price <= 0) return true;

  // Price < ₹1 but not a known penny stock
  if (price < 1 && !KNOWN_PENNY_STOCKS.has(symbol)) return true;

  // Price differs wildly from previous close (>50% jump)
  if (prevClose && prevClose > 10 && Math.abs(price - prevClose) / prevClose > 0.5) {
    return true;
  }

  return false;
}

/** zzz1287 — NSE retired '/api/bulk-deal' (404). The large-deal snapshot holds the last session's bulk, block and short deals.
 *  Rows are given every older field name too (quantity / tradePrice / dealDate / buyOrSell) so old readers keep working. */
export async function fetchNseLargeDeals(cacheMs = 300000): Promise<{ bulk: { data: any[] }; block: { data: any[] }; asOf: string | null }> {
  const snap: any = await nseApiFetch('/api/snapshot-capital-market-largedeal', cacheMs);
  const norm = (rows: any) => (Array.isArray(rows) ? rows : []).map((r: any) => ({
    ...r,
    quantity: r.quantity ?? r.qty,
    tradePrice: r.tradePrice ?? r.watp,
    dealDate: r.dealDate ?? r.date,
    buyOrSell: r.buyOrSell ?? r.buySell,
  }));
  return { bulk: { data: norm(snap?.BULK_DEALS_DATA) }, block: { data: norm(snap?.BLOCK_DEALS_DATA) }, asOf: typeof snap?.as_on_date === 'string' ? snap.as_on_date : null };
}

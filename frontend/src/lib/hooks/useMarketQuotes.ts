// AUDIT_100 #76 — Shared React Query key for /api/market/quotes.
//
// Movers, Heatmap, Screener, Watchlists, Portfolio all hit the same
// /api/market/quotes endpoint independently. Inside /market-snapshot the
// user toggles between Heatmap and Movers and pays two separate network
// hits within the same minute. This hook lifts the fetch to a shared React
// Query cache so consumers ride the same payload while it's fresh.
//
// Default staleTime = 60s (movers/heatmap update intra-day, not tick-by-tick).
// Callers that want fresher data pass `staleTime: 0`.
//
// PATCH 0544 — Module-scope cache + in-flight dedupe for non-React-Query
// consumers. Movers and Heatmap pages use plain useState/useEffect polling
// (not React Query) — migrating them to RQ would be invasive surgery on
// large stateful components. Instead, `fetchQuotesShared(...)` is a thin
// wrapper around `fetch('/api/market/quotes?...')` that:
//   1. Returns the in-flight Promise if a request to the same URL is
//      already pending (dedupe — two pages mounting in the same tick
//      share one network call).
//   2. Returns a cached payload if it was fetched within `cacheTtlMs`
//      (default 60s, matching the RQ hook's staleTime).
// Both pages now call `fetchQuotesShared('india', { signal })` instead of
// raw fetch, so consecutive tab switches inside /market-snapshot don't
// double the NSE API quota burn.

import { useQuery } from '@tanstack/react-query';
import { moverFields } from '../mover-quotes';
import { sharedFetchJson } from '@/lib/tab-shared-fetch';

export type MarketQuote = {
  symbol?: string;
  ticker?: string;
  price?: number;
  changePercent?: number;
  change_percent?: number;
  volume?: number;
  high?: number;
  low?: number;
  marketCap?: number;
  [k: string]: any;
};

export type QuotesResponse = {
  stocks?: MarketQuote[];
  quotes?: MarketQuote[];
  generated_at?: string;
  [k: string]: any;
};

export type QuotesOpts = {
  market?: 'india' | 'us';
  index?: string;
  staleTime?: number;
  refetchInterval?: number | false;
  enabled?: boolean;
};

const DEFAULT_STALE_MS = 60_000; // 1 min — quotes are intra-day, not tick

export function useMarketQuotes(opts: QuotesOpts = {}) {
  const market = opts.market ?? 'india';
  const index = opts.index;
  const key = ['market-quotes', market, index ?? 'all'];

  return useQuery<QuotesResponse>({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ market });
      if (index) params.set('index', index);
      const res = await fetch(`/api/market/quotes?${params.toString()}`, { signal });
      if (!res.ok) throw new Error(`quotes ${res.status}`);
      return res.json();
    },
    staleTime: opts.staleTime ?? DEFAULT_STALE_MS,
    refetchInterval: opts.refetchInterval ?? false,
    refetchOnWindowFocus: false,
    enabled: opts.enabled ?? true,
  });
}

// PATCH 0544 — shared module-scope cache + in-flight dedupe for non-RQ pages.

type CacheEntry = { ts: number; payload: QuotesResponse };
const _payloadCache = new Map<string, CacheEntry>();
const _inFlight = new Map<string, {promise:Promise<QuotesResponse>;force:boolean}>();

export type FetchQuotesOpts = {
  grid?:boolean;
  market?: 'india' | 'us';
  index?: string;
  /** Force a fresh fetch even if cached payload is still fresh. */
  force?: boolean;
  /** TTL beyond which the cached payload is considered stale. Default 60_000. */
  cacheTtlMs?: number;
  /** Caller's AbortSignal. PATCH 0552 — attached ONLY on a per-caller wrapper
   *  promise so a single unmount does not cancel the shared in-flight fetch
   *  for other live consumers. The underlying network request runs to
   *  completion regardless of any one caller's abort. */
  signal?: AbortSignal;
};

export async function fetchQuotesShared(opts: FetchQuotesOpts = {}): Promise<QuotesResponse> {
  const market = opts.market ?? 'india';
  const index = opts.index;
  const params = new URLSearchParams({ market });
  if (index) params.set('index', index);
  if(opts.grid)params.set('fields',moverFields);
  const url = `/api/market/quotes?${params.toString()}`;
  const ttl = opts.cacheTtlMs ?? DEFAULT_STALE_MS;
  if(opts.signal?.aborted)throw new DOMException('Caller aborted','AbortError');

  const pending=_inFlight.get(url);
  if (!opts.force&&!pending?.force) {
    const cached = _payloadCache.get(url);
    if (cached && Date.now() - cached.ts < ttl) return cached.payload;
  }

  // A manual refresh supersedes a regular poll and updates the same cache.
  // Concurrent refreshes share the new fetch. Never let a slower old poll
  // replace a more recent quote or clear a newer request's in-flight entry.
  let shared=pending?.promise;
  if (!shared || (opts.force&&!pending?.force)) {
    const force=!!opts.force;
    const run=async()=>{
      const json=force?await fetch(url+'&refresh=1',{cache:'no-store'}).then(r=>{
        if(!r.ok)throw new Error(`quotes ${r.status}`);
        return r.json() as Promise<QuotesResponse>;
      }):await sharedFetchJson<QuotesResponse>(url,ttl);
      if(!json)throw new Error('quotes unavailable');
      if(_inFlight.get(url)?.promise===shared){
        _payloadCache.set(url,{ts:Date.now(),payload:json});
        return json;
      }
      return _inFlight.get(url)?.promise??_payloadCache.get(url)?.payload??json;
    };
    shared=run().finally(()=>{
      if(_inFlight.get(url)?.promise===shared)_inFlight.delete(url);
    });
    _inFlight.set(url,{promise:shared,force});
  }

  // If caller didn't pass a signal, just return the shared promise directly.
  if (!opts.signal) return shared;

  // Per-caller abort race: caller's signal rejects this wrapper, but the
  // shared promise keeps running and resolves for the other consumers.
  return new Promise<QuotesResponse>((resolve, reject) => {
    const onAbort = () => {
      const err = new DOMException('Caller aborted', 'AbortError');
      reject(err);
    };
    if (opts.signal!.aborted) { onAbort(); return; }
    opts.signal!.addEventListener('abort', onAbort, { once: true });
    shared!.then(
      (val) => { opts.signal!.removeEventListener('abort', onAbort); resolve(val); },
      (err) => { opts.signal!.removeEventListener('abort', onAbort); reject(err); },
    );
  });
}

/** Test/diagnostic helper — wipe shared cache. */
export function _clearQuotesSharedCache() {
  _payloadCache.clear();
  _inFlight.clear();
}

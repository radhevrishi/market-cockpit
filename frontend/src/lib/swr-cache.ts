/**
 * zzz855 — stale-while-revalidate cache for heavy API routes.
 *
 * Layers (fastest first):
 *   1. in-process memory (per Node instance, parsed object — no JSON parse cost)
 *   2. KV (Upstash / kv.ts in-memory fallback), envelope { v: 1, ts, value }
 *   3. build() — the route's real computation
 *
 * Rules (owner's correctness rules):
 *   - fresh (age < freshMs)           → serve, state 'hit'
 *   - stale (freshMs ≤ age < maxStaleMs) → serve the last-good value at once, state 'stale',
 *                                         refresh in the background (single-flight)
 *   - nothing usable / older than maxStaleMs → build synchronously (single-flight per instance)
 *   - a failed or EMPTY rebuild never overwrites last-good. If the synchronous rebuild fails and an
 *     old last-good value exists, that value is served labelled 'stale' with its true age.
 *   - the age is always reported (ageMs / builtAt) so routes can label stale data; the helper never
 *     invents an as_of field in the body — routes decide what to put there.
 *
 * Single flight: one in-flight build per key per instance (shared promise), plus a short KV lock
 * (SET NX EX) so several instances don't all rebuild the same stale key in the background.
 */
import { kvGet, kvSet, kvSetNX, kvDel } from './kv';

export type SwrState = 'hit' | 'stale' | 'miss';

export interface SwrStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds?: number): Promise<void>;
  setNX(key: string, value: unknown, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
}

export const kvSwrStore: SwrStore = {
  get: (k) => kvGet(k),
  set: (k, v, ttl) => kvSet(k, v, ttl),
  setNX: (k, v, ttl) => kvSetNX(k, v, ttl),
  del: (k) => kvDel(k),
};

export interface SwrOptions<T> {
  /** Logical cache key (namespaced internally as `swr:<key>`). */
  key: string;
  /** Age below which the value is served as a plain hit. */
  freshMs: number;
  /** Age below which a stale value is served instantly while refreshing. Beyond it the request rebuilds synchronously. */
  maxStaleMs: number;
  build: () => Promise<T>;
  /** Return false for an empty / failed payload; such values are never cached and never replace last-good. */
  isUsable?: (v: T) => boolean;
  /** Keep the parsed value in process memory (default true). */
  memory?: boolean;
  /** Write to KV (default true). Set false for per-instance-only caches. */
  kv?: boolean;
  /** KV expiry in seconds (default: maxStaleMs + 1 day, so last-good outlives the stale window). */
  kvTtlS?: number;
  /** Cross-instance refresh lock TTL (default 120 s). */
  lockTtlS?: number;
  /** Skip all cached layers and rebuild now (e.g. ?refresh=1). Still single-flight; still never caches an empty result. */
  force?: boolean;
  /** zzz1070 — a synchronous (cold / too-old) build is awaited at most this long. Past it the request gets the too-old last-good
   *  value (state 'stale', refreshing) when one exists, else SwrPendingError — while the build KEEPS RUNNING (single-flight) and
   *  writes its result for the next request. Unset = wait for the build (old behaviour). */
  waitMs?: number;
  /** Maximum Redis lookup delay; on timeout, retain memory fallback and start an ordinary build. Unset preserves default semantics. */
  readWaitMs?: number;
  /** Minimum time between failed stale-background rebuild attempts. Opt-in for expensive feeds. */
  failureRetryMs?: number;
  store?: SwrStore;
  now?: () => number;
}

export interface SwrResult<T> {
  value: T;
  state: SwrState;
  /** Age of the value in ms (0 for a fresh build). */
  ageMs: number;
  /** Epoch ms when the value was built. */
  builtAt: number;
  /** A background refresh was started (or was already running) for this request. */
  refreshing: boolean;
  /** Where the value came from. */
  source: 'memory' | 'kv' | 'build';
  /** The synchronous rebuild failed and an older last-good value was served instead. */
  rebuildFailed?: boolean;
}

interface Envelope<T> { v: 1; ts: number; value: T }

const MEM_MAX = 200;
const G = globalThis as any;
const MEM: Map<string, Envelope<unknown>> = G.__MC_SWR_MEM__ || new Map();
G.__MC_SWR_MEM__ = MEM;
const INFLIGHT: Map<string, Promise<Envelope<unknown>>> = G.__MC_SWR_INFLIGHT__ || new Map();
G.__MC_SWR_INFLIGHT__ = INFLIGHT;
const REFRESHING: Set<string> = G.__MC_SWR_REFRESHING__ || new Set();
G.__MC_SWR_REFRESHING__ = REFRESHING;
// Persist across Next.js module reloads. Only used when failureRetryMs is opted into.
const FAILED_RETRY_AFTER: Map<string, number> = G.__MC_SWR_FAILED_RETRY_AFTER__ || new Map();
G.__MC_SWR_FAILED_RETRY_AFTER__ = FAILED_RETRY_AFTER;

const kvKeyOf = (k: string) => `swr:${k}`;
const lockKeyOf = (k: string) => `swr:lock:${k}`;

function memPut(key: string, env: Envelope<unknown>) {
  if (MEM.has(key)) MEM.delete(key);
  MEM.set(key, env);
  while (MEM.size > MEM_MAX) { const first = MEM.keys().next().value; if (first === undefined) break; MEM.delete(first); }
}

function isEnvelope(x: any): x is Envelope<unknown> {
  return !!x && typeof x === 'object' && x.v === 1 && typeof x.ts === 'number' && 'value' in x;
}

/** zzz1450 — drop the kept answer of a key (memory and store): the next reader builds it from the changed data. */
export async function swrForget(key: string): Promise<void> { MEM.delete(key); try { await kvDel(kvKeyOf(key)); } catch { /* it expires */ } }

/** Default emptiness test: null/undefined, empty array, or object with no keys = not usable. */
export function defaultUsable(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object') return Object.keys(v as object).length > 0;
  return true;
}

/** Build once per key per instance; write memory + KV only when the result is usable. Rejects when unusable. */
function runBuild<T>(o: SwrOptions<T>, store: SwrStore, now: () => number, useMem: boolean, useKv: boolean): Promise<Envelope<T>> {
  const existing = INFLIGHT.get(o.key);
  if (existing) return existing as Promise<Envelope<T>>;
  const usable = o.isUsable || defaultUsable;
  const p = (async () => {
    const value = await o.build();
    if (!usable(value)) throw new SwrUnusableError(o.key, value);
    const env: Envelope<T> = { v: 1, ts: now(), value };
    if (useMem) memPut(o.key, env);
    if (useKv) {
      const ttl = o.kvTtlS ?? Math.ceil(o.maxStaleMs / 1000) + 86400;
      try { await store.set(kvKeyOf(o.key), env, ttl); } catch { /* memory still has it */ }
    }
    return env;
  })();
  INFLIGHT.set(o.key, p);
  const clear = () => { if (INFLIGHT.get(o.key) === p) INFLIGHT.delete(o.key); };
  p.then(clear, clear);
  return p;
}

/** Thrown when a build returns an empty/unusable value. `value` carries it so a caller can still pass it through uncached. */
export class SwrUnusableError extends Error {
  constructor(key: string, public readonly value?: unknown) { super(`swr: build for ${key} returned an empty/unusable payload; last-good kept`); this.name = 'SwrUnusableError'; }
}

/** zzz1070 — the build is still running after `waitMs` and there is no older value to serve: answer "being built, ask again". */
export class SwrPendingError extends Error {
  constructor(key: string) { super(`swr: ${key} is still being built`); this.name = 'SwrPendingError'; }
}

function refreshInBackground<T>(o: SwrOptions<T>, store: SwrStore, now: () => number, useMem: boolean, useKv: boolean): boolean {
  if (INFLIGHT.has(o.key) || REFRESHING.has(o.key)) return true;
  // An upstream outage must not re-run costly PDF/feed analysis for every reader.
  // Forced refreshes intentionally bypass this guard via the synchronous path.
  if ((o.failureRetryMs ?? 0) > 0 && (FAILED_RETRY_AFTER.get(o.key) ?? 0) > now()) return false;
  REFRESHING.add(o.key);   // marked synchronously so concurrent stale requests in this instance start one refresh
  const lockTtl = o.lockTtlS ?? 120;
  void (async () => {
    let locked = true;
    if (useKv) {
      try { locked = await store.setNX(lockKeyOf(o.key), now(), lockTtl); } catch { locked = true; }
    }
    if (!locked) { REFRESHING.delete(o.key); return; }   // another instance is refreshing; it will write KV
    try {
      await runBuild(o, store, now, useMem, useKv);
      FAILED_RETRY_AFTER.delete(o.key);
    } catch (e: any) {
      if ((o.failureRetryMs ?? 0) > 0) {
        // Bound growth if many one-off query keys fail at once.
        if (FAILED_RETRY_AFTER.size >= 200) FAILED_RETRY_AFTER.delete(FAILED_RETRY_AFTER.keys().next().value as string);
        FAILED_RETRY_AFTER.set(o.key, now() + (o.failureRetryMs ?? 0));
      }
      console.warn(`[swr] background refresh failed for ${o.key}: ${e?.message || e}`);
    }
    finally {
      if (useKv && locked) { try { await store.del(lockKeyOf(o.key)); } catch { /* lock TTL expires */ } }
      REFRESHING.delete(o.key);
    }
  })();
  return true;
}

// Bound a slow KV read independently of the rebuild deadline. Late rejection is
// observed by Promise.race; timer is cleared when the read completes early.
/** Keys whose stored value was still arriving at the read deadline (zzz1230). */
const LATE_READS = new Map<string, number>();
const STORE_READS = new WeakMap<SwrStore, Map<string, Promise<Envelope<unknown> | null>>>();
function sharedStoreRead<T>(store: SwrStore, key: string): Promise<Envelope<T> | null> {
  let reads = STORE_READS.get(store);
  if (!reads) { reads = new Map(); STORE_READS.set(store, reads); }
  const existing = reads.get(key);
  if (existing) return existing as Promise<Envelope<T> | null>;
  const p = Promise.resolve().then(() => store.get<Envelope<T>>(key));
  reads.set(key, p);
  const clear = () => { if (reads!.get(key) === p) reads!.delete(key); };
  p.then(clear, clear);
  return p;
}
/** Bound diagnostic work; estimate retained object size without serializing large
 * cached payloads or retaining references after the sample. This is not RSS. */
export function estimateSwrRetained(values:Iterable<unknown>,nodeBudget=25000){
  let bytes=0,visited=0,truncated=false;
  const seen=new WeakSet<object>();
  function visit(v:unknown,depth:number):void{
    if(visited>=nodeBudget||depth>32){truncated=true;return}
    visited++;
    if(typeof v==='string'){bytes+=v.length*2+16;return}
    if(v===null||typeof v!=='object'){bytes+=8;return}
    if(seen.has(v))return;
    seen.add(v);bytes+=32;
    if(ArrayBuffer.isView(v)){bytes+=v.byteLength;return}
    if(v instanceof ArrayBuffer){bytes+=v.byteLength;return}
    if(Array.isArray(v)){
      for(let i=0;i<v.length;i++){if(visited>=nodeBudget){truncated=true;break}visit(v[i],depth+1)}
    }else{
      for(const key in v){
        if(!Object.prototype.hasOwnProperty.call(v,key))continue;
        if(visited>=nodeBudget){truncated=true;break}
        bytes+=key.length*2+8;
        const desc=Object.getOwnPropertyDescriptor(v,key);
        if(desc&&'value' in desc)visit(desc.value,depth+1);
      }
    }
  }
  for(const value of values){if(visited>=nodeBudget){truncated=true;break}visit(value,0)}
  return {estimatedBytes:bytes,visited,truncated};
}
export function swrMemoryStats() {
  const size=estimateSwrRetained(MEM.values());
  return { entries: MEM.size, builds: INFLIGHT.size, refreshing: REFRESHING.size, lateReads: LATE_READS.size,
    estimatedMb:Math.round(size.estimatedBytes/1048576*10)/10,estimateTruncated:size.truncated,estimateVisited:size.visited };
}

async function boundedRead<T>(read: Promise<T>, ms?: number): Promise<T | null> {
  if (ms == null || ms < 0) return read;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T | null>([
      read,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function swrGet<T>(o: SwrOptions<T>): Promise<SwrResult<T>> {
  const store = o.store || kvSwrStore;
  const now = o.now || Date.now;
  const useMem = o.memory !== false;
  const useKv = o.kv !== false;
  const usable = o.isUsable || defaultUsable;

  let env: Envelope<T> | null = null;
  let source: SwrResult<T>['source'] = 'memory';
  if (!o.force) {
    if (useMem) {
      const m = MEM.get(o.key) as Envelope<T> | undefined;
      if (m) env = m;
    }
    // memory miss, or memory only holds a stale value: KV may hold a newer one written by another instance
    if (useKv && (!env || (now() - env.ts >= o.freshMs && !INFLIGHT.has(o.key) && !REFRESHING.has(o.key)))) {
      try {
        // zzz1230 — a stored value too big to arrive within readWaitMs (the 90-day radar scan, ~7 MB) used to be thrown away:
        // the request then started a full cold rebuild and every poll timed out the same way, so the page spun "building"
        // for minutes. The read now keeps going after the deadline and fills memory when it lands; meanwhile, with nothing
        // in memory, the caller is told "pending" WITHOUT starting a rebuild (unless forced).
        const read = sharedStoreRead<T>(store, kvKeyOf(o.key));
        let settled = false;
        read.then((v) => { settled = true; return v; }, () => { settled = true; return null; });
        const k = await boundedRead(read, o.readWaitMs);
        if (!settled && k === null) {
          read.then((late) => {
            if (useMem && isEnvelope(late) && usable(late.value as T)) {
              const cur = MEM.get(o.key) as Envelope<T> | undefined;
              if (!cur || late.ts > cur.ts) memPut(o.key, late as Envelope<T>);
              LATE_READS.delete(o.key);
            }
          }, () => { /* store down */ });
          // a store that keeps failing to answer for a minute is treated as empty: build after all
          const since = LATE_READS.get(o.key);
          if (!env && !o.force && (!since || Date.now() - since < 60_000)) {
            if (!since) LATE_READS.set(o.key, Date.now());
            throw new SwrPendingError(o.key);
          }
        } else LATE_READS.delete(o.key);
        if (isEnvelope(k) && usable(k.value as T) && (!env || k.ts > env.ts)) {
          env = k as Envelope<T>;
          source = 'kv';
          if (useMem) memPut(o.key, env);
        }
      } catch (e) { if (e instanceof SwrPendingError) throw e; /* KV down: memory or build */ }
    }
  }

  if (env) {
    const age = Math.max(0, now() - env.ts);
    if (age < o.freshMs) return { value: env.value, state: 'hit', ageMs: age, builtAt: env.ts, refreshing: false, source };
    if (age < o.maxStaleMs) {
      const refreshing = refreshInBackground(o, store, now, useMem, useKv);
      return { value: env.value, state: 'stale', ageMs: age, builtAt: env.ts, refreshing, source };
    }
  }

  // cold, forced, or too old: build synchronously (shared per instance)
  try {
    const p = runBuild(o, store, now, useMem, useKv);
    let built: Envelope<T>;
    if (o.waitMs != null && o.waitMs >= 0) {
      p.catch(() => { /* a build that outlives the request reports through its own log */ });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<'late'>((res) => { timer = setTimeout(() => res('late'), o.waitMs); });
      const first = await Promise.race([p, late]).finally(() => { if (timer) clearTimeout(timer); });
      if (first === 'late') {
        if (env) return { value: env.value, state: 'stale', ageMs: Math.max(0, now() - env.ts), builtAt: env.ts, refreshing: true, source };
        throw new SwrPendingError(o.key);
      }
      built = first as Envelope<T>;
    } else built = await p;
    return { value: built.value, state: 'miss', ageMs: Math.max(0, now() - built.ts), builtAt: built.ts, refreshing: false, source: 'build' };
  } catch (e) {
    if (e instanceof SwrPendingError) throw e;
    // too-old / forced rebuild failed: an honest old value beats an error, labelled stale with its real age
    let fallback = env;
    if (!fallback && o.force) {
      const m = useMem ? (MEM.get(o.key) as Envelope<T> | undefined) : undefined;
      if (m) fallback = m;
      if (!fallback && useKv) {
        try { const k = await boundedRead(sharedStoreRead<T>(store, kvKeyOf(o.key)), o.readWaitMs); if (isEnvelope(k) && usable(k.value as T)) fallback = k as Envelope<T>; } catch { /* none */ }
      }
    }
    if (fallback) {
      return { value: fallback.value, state: 'stale', ageMs: Math.max(0, now() - fallback.ts), builtAt: fallback.ts, refreshing: false, source: source, rebuildFailed: true };
    }
    throw e;
  }
}

/** Pure in-process memo (no KV) for short-lived derived values, e.g. a per-request overlay. Same SWR + single-flight rules. */
export function swrMemo<T>(o: Omit<SwrOptions<T>, 'kv' | 'store'>): Promise<SwrResult<T>> {
  return swrGet({ ...o, kv: false });
}

/** Response headers describing the cache state. Age is the true age of the payload. */
export function swrHeaders(r: Pick<SwrResult<unknown>, 'state' | 'ageMs' | 'builtAt'>, cacheControl?: string): Record<string, string> {
  const h: Record<string, string> = {
    'x-mc-cache': r.state,
    'x-mc-cache-age': String(Math.round(r.ageMs / 1000)),
    'x-mc-built-at': new Date(r.builtAt).toISOString(),
  };
  if (cacheControl) h['Cache-Control'] = cacheControl;
  return h;
}

/** Browser-only cache (routes sit behind the owner cookie — never `public`). */
export function privateCache(maxAgeS: number, staleWhileRevalidateS: number): string {
  return `private, max-age=${Math.max(0, Math.round(maxAgeS))}, stale-while-revalidate=${Math.max(0, Math.round(staleWhileRevalidateS))}`;
}

/** Test hook: drop the in-process layers. */
export function __resetSwrForTests(): void {
  MEM.clear();
  INFLIGHT.clear();
  REFRESHING.clear();
  FAILED_RETRY_AFTER.clear();
  LATE_READS.clear();
}

/** Test hook: resolve once no build or background refresh is running. */
export async function __swrSettled(maxTicks = 1000): Promise<void> {
  for (let i = 0; i < maxTicks && (INFLIGHT.size > 0 || REFRESHING.size > 0); i++) await new Promise((r) => setImmediate(r));
}

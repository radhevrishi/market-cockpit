/**
 * Key-Value store abstraction for Market Cockpit
 *
 * Uses Upstash Redis when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set.
 * Falls back to globalThis in-memory store (survives warm serverless instances only).
 *
 * Setup:
 * 1. Go to Vercel Dashboard → Storage → Create → Upstash Redis
 * 2. Connect to your project — env vars are auto-added
 * 3. Redeploy
 *
 * zzz1049 — Upstash is billed per command. Reads of shared (non-personal) keys go through a short memory cache
 * (lib/kv-read-cache.ts, 60 s for a value, 30 s for "missing", one shared read per key at a time); every write made
 * here updates or drops the cached copy. Personal data, locks and rate counters are never cached. Every command sent
 * is counted per hour by key family (memory only) — see kvUsageSnapshot() and /api/v1/system-status → kvUsage.
 * Off switch: KV_READ_CACHE=0.
 */

import { Redis } from '@upstash/redis';
import { noteGradedWrite } from './graded-dirty';
import { gzipSync, gunzipSync, gzip } from 'node:zlib';
import { createHash } from 'node:crypto';
import { MemoryKvStore } from './kv-memory';
import { VERSIONED_SET_LUA, parseVersionedResult, type VersionedValue } from './kv-versioned';
import { KvReadCache, KvUsage, readThrough, isCacheableKey, RestFallbackLearner, keyFamily as mgetFamily } from './kv-read-cache';
import { pgKv, pgUrl, decodeValue, type PgKv } from './kv-pg';

let redis: Redis | null = null;
let redisAvailable: boolean | null = null;

// ── zzz1230: storage backend ────────────────────────────────────────────────────────────────────────────────────────
// 'pg'      — the app's own PostgreSQL (lib/kv-pg): no per-command bill. Default whenever DATABASE_URL is set.
// 'upstash' — Upstash Redis (the old store). Forced with KV_BACKEND=upstash (rollback switch).
// While on 'pg', Upstash is only READ, and only until every key has been copied over (lib/kv-maintenance): a key missing
// here is looked up there once and copied (with its remaining lifetime). After the copy is complete Upstash is never asked.
export type KvBackend = 'upstash' | 'pg';
export function kvBackend(): KvBackend {
  const f = String(process.env.KV_BACKEND || '').toLowerCase();
  if (f === 'upstash') return 'upstash';
  return pgUrl() ? 'pg' : 'upstash';
}
const onPg = (): boolean => kvBackend() === 'pg';
function pgStore(): PgKv | null { return onPg() ? pgKv() : null; }

/** The Upstash REST address, whatever the backend (used only to read keys not yet copied). */
export function upstashCreds(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}
/** One Upstash REST pipeline call (counted). Null on any failure. */
export async function upstashPipeline(cmds: Array<Array<string | number>>, label = 'migrate'): Promise<any[] | null> {
  const c = upstashCreds();
  if (!c || !cmds.length) return null;
  try {
    KV_USAGE.record(label, String(cmds[0][1] ?? label), cmds.length);
    const r = await fetch(`${c.url}/pipeline`, {
      method: 'POST', headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds), cache: 'no-store', signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) return null;
    const j: any = await r.json();
    return Array.isArray(j) && j.length === cmds.length ? j : null;
  } catch { return null; }
}

// Copy-on-read while the Upstash copy is not finished.
const MIG: { done: boolean | null; checkedAt: number; seen: Set<string> } =
  (globalThis as any).__MC_KV_MIG__ || ((globalThis as any).__MC_KV_MIG__ = { done: null, checkedAt: 0, seen: new Set<string>() });
export const UPSTASH_MIGRATION_META = 'upstash-migration';
/** True while keys may still exist only in Upstash. */
export async function kvMigrating(): Promise<boolean> {
  if (!onPg() || !upstashCreds() || process.env.KV_UPSTASH_MIGRATION === '0') return false;
  if (MIG.done !== null && Date.now() - MIG.checkedAt < 5 * 60_000) return !MIG.done;
  try { const m: any = await pgKv()!.metaGet(UPSTASH_MIGRATION_META); MIG.done = !!m?.done; } catch { MIG.done = MIG.done ?? false; }
  MIG.checkedAt = Date.now();
  return !MIG.done;
}
export function noteMigrationDone(done: boolean): void { MIG.done = done; MIG.checkedAt = Date.now(); }
/** Reads keys from Upstash (value + remaining lifetime) and copies the ones found into Postgres (never over a newer copy).
 *  Each key is asked at most once per server process. Returns the raw text per key. */
async function copyFromUpstash(keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const pg = pgKv();
  const ask = keys.filter((k) => !MIG.seen.has(k));
  if (!pg || !ask.length) return out;
  if (MIG.seen.size > 50_000) MIG.seen.clear();
  for (let i = 0; i < ask.length; i += 50) {
    const chunk = ask.slice(i, i + 50);
    const res = await upstashPipeline(chunk.flatMap((k) => [['GET', k], ['PTTL', k]]), 'get(migrate)');
    if (!res) continue;   // not marked seen: a later read retries
    for (let j = 0; j < chunk.length; j++) {
      MIG.seen.add(chunk[j]);
      const raw = res[2 * j]?.result;
      const pttl = Number(res[2 * j + 1]?.result);
      if (typeof raw !== 'string') continue;
      out.set(chunk[j], raw);
      try { await pg.setIfAbsent(chunk[j], raw, pttl > 0 ? new Date(Date.now() + pttl) : null); } catch { /* served anyway */ }
    }
  }
  return out;
}
/** Before a read-modify-write (versioned save, lock, counter, budget script) the key must already be here. */
async function migrateKeys(keys: string[]): Promise<void> {
  if (!(await kvMigrating())) return;
  const pg = pgKv(); if (!pg) return;
  const have = await pg.existsMany(keys).catch(() => keys.map(() => true));
  const missing = keys.filter((_, i) => !have[i]);
  if (missing.length) await copyFromUpstash(missing);
}
/** pg text → value: one JSON parse (as the Upstash client), plus the REST path's tolerance for a value stored double-encoded. */
function pgDecode<T>(raw: string): T | null {
  let v: any = decodeValue(raw);
  if (typeof v === 'string' && /^\s*[[{"]/.test(v)) { try { v = JSON.parse(v); } catch { /* a plain string */ } }
  return unpackLarge<T>(v);
}

/** The store client: the Postgres adapter (same method subset as the Upstash client) or the Upstash client. */
function getRedis(): Redis | null {
  if (onPg()) return pgKv() as unknown as Redis | null;
  if (redisAvailable === false) return null;
  if (redis) return redis;

  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    redisAvailable = false;
    console.log('[KV] No Redis credentials found. Using in-memory fallback. Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN for persistence.');
    return null;
  }

  try {
    redis = new Redis({ url, token });
    redisAvailable = true;
    console.log('[KV] Upstash Redis connected');
    return redis;
  } catch (e) {
    console.error('[KV] Failed to initialize Redis:', e);
    redisAvailable = false;
    return null;
  }
}

/** Upstash REST for the app's own reads and writes — none while the store is Postgres. */
function restCreds(): { url: string; token: string } | null {
  return onPg() ? null : upstashCreds();
}

// In-memory fallback store
// Versioned key avoids treating legacy non-expiring Map entries as fresh.
// zzz1196 — bounded when Redis is configured (it holds everything; this copy only answers during a Redis outage): rebuildable
// market data up to KV_MEM_FALLBACK_MB (default 48 MB), personal state / locks always kept (isCacheableKey = false for those).
const MEM_STORE: MemoryKvStore = (globalThis as any).__MC_KV_STORE_V3__ || new MemoryKvStore(Date.now, {
  maxBytes: (onPg() || upstashCreds()) ? Math.max(8, Number(process.env.KV_MEM_FALLBACK_MB) || 48) * 1024 * 1024 : undefined,
  pinned: (k) => !isCacheableKey(k),
});
(globalThis as any).__MC_KV_STORE_V3__ = MEM_STORE;
/** zzz1196: the fallback store's size, for the memory samples. */
export function kvMemStoreSize() { return MEM_STORE.size(); }
/** Periodic cleanup, no remote writes or eviction of usable data. */
export function kvMemMaintenance() {
  const expired=MEM_STORE.pruneExpired();
  const readExpired=READ_CACHE.pruneExpired();
  // Identical-write suppression cannot use a record older than this maximum window.
  const now=Date.now();let fingerprintsPruned=0;
  for(const [key,record] of LAST_WRITE)if(now-record.at>=SKIP_WINDOW_CAP_MS){LAST_WRITE.delete(key);fingerprintsPruned++}
  return {expired,...MEM_STORE.retainedBytes(),readExpired,fingerprintsPruned};
}

// ── zzz1049: memory read cache + command counters ────────────────────────────
const READ_CACHE: KvReadCache = (globalThis as any).__MC_KV_READ_CACHE__ || new KvReadCache({
  maxBytes: Math.max(8, Number(process.env.KV_READ_CACHE_MB) || 64) * 1024 * 1024,
  maxEntryBytes: 12 * 1024 * 1024,
  hitTtlMs: Math.max(0, Number(process.env.KV_READ_CACHE_TTL_S ?? 60)) * 1000,
  missTtlMs: Math.max(0, Number(process.env.KV_READ_CACHE_MISS_TTL_S ?? 30)) * 1000,
});
(globalThis as any).__MC_KV_READ_CACHE__ = READ_CACHE;
const READ_INFLIGHT = new Map<string, Promise<string | null>>();
export const KV_USAGE: KvUsage = (globalThis as any).__MC_KV_USAGE__ || new KvUsage();
const REST_LEARN: RestFallbackLearner = (globalThis as any).__MC_KV_REST_LEARN__ || new RestFallbackLearner();   // zzz1203
(globalThis as any).__MC_KV_REST_LEARN__ = REST_LEARN;
(globalThis as any).__MC_KV_USAGE__ = KV_USAGE;

/** For callers that talk to the Upstash REST API directly, so the per-hour counter stays complete. */
export function kvCountExternal(op: string, key: string, commands = 1, bytes = 0): void { KV_USAGE.record(op, key, commands, bytes); }
const readCacheOn = (): boolean => process.env.KV_READ_CACHE !== '0' && (onPg() || !!restCreds());
/** Usage + cache numbers for /api/v1/system-status. */
export function kvUsageSnapshot() {
  const s = READ_CACHE.size();
  return {
    backend: kvBackend(),
    migratingFromUpstash: MIG.done === null ? null : !MIG.done,
    ...KV_USAGE.snapshot(),
    restRetry: { skippedMisses: REST_LEARN.skipped, families: REST_LEARN.snapshot().sort((a, b) => b.tried - a.tried).slice(0, 15) },
    readCache: { on: readCacheOn(), entries: s.entries, mb: Math.round(s.bytes / 1e4) / 100, hits: READ_CACHE.hits, knownMissingHits: READ_CACHE.missHits, storeReads: READ_CACHE.loads, evictions: READ_CACHE.evictions, expiredPruned:READ_CACHE.expiredPruned, ttlS: READ_CACHE.opts.hitTtlMs / 1000 },
  };
}
/** Test/admin helper: forget every cached read. */
export function _clearKvReadCache(): void { READ_CACHE.clear(); READ_INFLIGHT.clear(); LAST_WRITE.clear(); }

/** After a write: keep the written value as the cached copy (non-string values only — a string is stored raw and the
 *  client may JSON-parse it on the way back, so its read shape is not known here), or drop it. */
function noteWrite(key: string, value: any, serialized: string | null, ttlSeconds?: number): void {
  if (typeof serialized === 'string' && typeof value !== 'string' && value !== null && value !== undefined) READ_CACHE.put(key, serialized, ttlSeconds);
  else READ_CACHE.invalidate(key);
}

// zzz1049 — a write of the SAME value shortly after this process wrote it is skipped (it would only re-set the TTL).
// Window: 10 % of the TTL, at most 10 minutes (no TTL: 10 minutes), so the key can expire at most that much earlier.
// Personal / lock / counter keys are never skipped.
const LAST_WRITE = new Map<string, { hash: string; at: number; ttl: number | null }>();
const SKIP_WINDOW_CAP_MS = 10 * 60_000;
export function unchangedWriteSkippable(prev: { hash: string; at: number; ttl: number | null } | undefined, hash: string, ttlSeconds: number | undefined, now: number): boolean {
  if (!prev || prev.hash !== hash) return false;
  const ttl = ttlSeconds && ttlSeconds > 0 ? ttlSeconds : null;
  if ((prev.ttl === null) !== (ttl === null)) return false;
  const windowMs = ttl === null ? SKIP_WINDOW_CAP_MS : Math.min(SKIP_WINDOW_CAP_MS, ttl * 100);
  return now - prev.at < windowMs;
}

/**
 * Get a value from the KV store
 */
// zzz985 — a value too big for the shared cache (feeds of 8–11 MB: filings windows, the concall feed, special situations)
// was skipped and rebuilt from scratch after every restart, freezing requests for 10–15 s. Such values are now stored
// gzip-compressed (JSON shrinks ~10×) in a small wrapper; every reader here unpacks it. Values under the cap are untouched.
const GZ_MARK = '__mc_gz';
export function packLarge(serialized: string): { [GZ_MARK]: 1; d: string } {
  return { [GZ_MARK]: 1, d: gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 }).toString('base64') };
}
// zzz1344 — the same packing off the main thread: an 8–11 MB value took a few hundred ms of synchronous gzip inside
// kvSet, holding every other request. zlib's async gzip runs in the thread pool; the bytes are identical.
export function packLargeAsync(serialized: string): Promise<{ [GZ_MARK]: 1; d: string }> {
  return new Promise((resolve, reject) => gzip(Buffer.from(serialized, 'utf8'), { level: 6 }, (err, out) => (err ? reject(err) : resolve({ [GZ_MARK]: 1, d: out.toString('base64') }))));
}
export function unpackLarge<T = any>(v: any): T {
  if (v && typeof v === 'object' && v[GZ_MARK] === 1 && typeof v.d === 'string') {
    try { return JSON.parse(gunzipSync(Buffer.from(v.d, 'base64')).toString('utf8')) as T; } catch { return null as unknown as T; }
  }
  return v as T;
}

export async function kvGet<T = any>(key: string): Promise<T | null> {
  if (readCacheOn() && READ_CACHE.canCache(key)) {
    const before = READ_CACHE.hits + READ_CACHE.missHits;
    const v = await readThrough<T>(READ_CACHE, READ_INFLIGHT, key, () => kvGetFromStore<T>(key));
    if (READ_CACHE.hits + READ_CACHE.missHits > before) KV_USAGE.cacheServed++;
    return v;
  }
  return (await kvGetFromStore<T>(key)).value;
}

/** One store read, no memory cache. `failed` = the store could not be asked, so a null is not proof of absence. */
async function kvGetFromStore<T = any>(key: string): Promise<{ value: T | null; failed: boolean }> {
  // PATCH 1018 — client FIRST (fast for small/cached keys), then a BOUNDED
  // raw-REST fallback only when the client returns nothing. The previous
  // raw-REST-primary version added an unbounded HTTP round-trip to every read
  // and could hang, pushing /api/market/quotes past Railway's 30s maxDuration
  // (→ "Movers fetch timed out"). Client reads are fast; raw-REST handles the
  // large blobs the @upstash client returns empty for (universe/mover-reasons).
  // zzz1049: note a MISS therefore costs two commands — the memory cache keeps "missing" for 30 s.
  let failed = false;
  let clientMissed = false;
  const pg = pgStore();
  if (pg) {
    try {
      const raw = await pg.getRaw(key);
      if (raw !== null) return { value: pgDecode<T>(raw), failed: false };
      if (await kvMigrating()) {
        const got = (await copyFromUpstash([key])).get(key);
        if (got !== undefined) return { value: pgDecode<T>(got), failed: false };
      }
      return { value: null, failed: false };
    } catch (e) {
      console.error(`[KV] Postgres GET failed for ${key}:`, (e as any)?.message || e);
      const mem = MEM_STORE.get(key);
      if (mem) { try { return { value: JSON.parse(mem) as T, failed: true }; } catch { return { value: mem as unknown as T, failed: true }; } }
      return { value: null, failed: true };
    }
  }
  const r = getRedis();
  if (r) {
    try {
      KV_USAGE.record('get', key);
      const val = await r.get<T>(key);
      if (val !== null && val !== undefined) return { value: unpackLarge<T>(val), failed: false };
      clientMissed = true;
    } catch (e) {
      failed = true;
      console.error(`[KV] Redis GET failed for ${key}:`, e);
    }
  }
  // zzz1203: a clean client miss in a family whose REST retries never find anything is trusted (saves one command per miss)
  if (clientMissed && process.env.KV_REST_RETRY_ALWAYS !== '1' && !REST_LEARN.shouldRetry(key)) { REST_LEARN.skipped++; return { value: null, failed: false }; }
  const creds = restCreds();
  if (creds) {
    failed = true;
    try {
      KV_USAGE.record('get(rest)', key);
      const resp = await fetch(`${creds.url}/get/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${creds.token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        const j: any = await resp.json().catch(() => null);
        if (j && typeof j === 'object' && 'result' in j) failed = false;
        const raw: any = j?.result;
        if (clientMissed && j && typeof j === 'object' && 'result' in j) REST_LEARN.note(key, raw !== null && raw !== undefined);
        if (raw !== null && raw !== undefined) {
          if (typeof raw === 'string') {
            KV_USAGE.record('get(rest)', key, 0, raw.length);
            try { let p: any = JSON.parse(raw); if (typeof p === 'string') p = JSON.parse(p); return { value: unpackLarge<T>(p), failed: false }; }
            catch { return { value: raw as unknown as T, failed: false }; }
          }
          return { value: unpackLarge<T>(raw), failed: false };
        }
      }
    } catch { /* fall through to memory */ }
  }
  const mem = MEM_STORE.get(key);
  if (mem) {
    try { return { value: JSON.parse(mem) as T, failed }; } catch { return { value: mem as unknown as T, failed }; }
  }
  return { value: null, failed };
}

/** Backup reads must distinguish absent data from unavailable storage. Never served from the memory cache. */
export async function kvGetDurable<T = any>(key: string): Promise<T | null> {
  const pg = pgStore();
  if (pg) {
    const raw = await pg.getRaw(key);
    if (raw !== null) return decodeValue<T>(raw);
    if (await kvMigrating()) { const got = (await copyFromUpstash([key])).get(key); if (got !== undefined) return decodeValue<T>(got); }
    return null;
  }
  const r = getRedis();
  if (!r) throw new Error('Durable storage is unavailable');
  KV_USAGE.record('get(durable)', key);
  return await r.get<T>(key);
}

/** Financial records require confirmed absence, even during legacy migration.
 * Unlike ordinary market data, a failed legacy lookup must not seed an empty book.
 * Existing PostgreSQL values remain authoritative; only missing keys need the legacy check. */
export async function kvGetPortfolioDurable<T>(key:string):Promise<T|null>{
  const pg=pgStore();
  if(!pg)return kvGetDurable<T>(key);
  const raw=await pg.getRaw(key);
  if(raw!==null)return decodeValue<T>(raw);
  if(!upstashCreds()||process.env.KV_UPSTASH_MIGRATION==='0')return null;
  const meta=await pg.metaGet<{done?:boolean}>(UPSTASH_MIGRATION_META);
  if(meta?.done===true)return null;
  const result=await upstashPipeline([['GET',key],['PTTL',key]],'get(portfolio-migration)');
  if(!result||result.some(x=>!x||x.error||!Object.prototype.hasOwnProperty.call(x,'result')))throw Error('Legacy portfolio read unavailable');
  const old=result[0].result;
  const ttl=Number(result[1].result);
  if(old===null&&ttl===-2){
    // Recheck local storage after the legacy call in case another writer won.
    return decodeValue<T>(await pg.getRaw(key));
  }
  if(typeof old!=='string'||ttl!==-1)throw Error('Legacy portfolio record needs reconciliation');
  await pg.setIfAbsent(key,old,null);
  const copied=await pg.getRaw(key);
  if(copied===null)throw Error('Legacy portfolio copy not confirmed');
  return decodeValue<T>(copied);
}

/**
 * zzz814 — read MANY keys in ONE Upstash command (MGET). A 60-day India
 * earnings window is ~84 graded days; reading them one GET at a time would be
 * 84 commands per page open against a request-metered quota. Uses the raw
 * REST endpoint (the same path kvGet falls back to for large blobs, which the
 * client sometimes returns empty for), then the client's mget, then per-key
 * kvGet (in-memory mode / REST unavailable). Returns values in key order,
 * null for a missing key.
 * zzz1049: keys held in the memory read cache are answered from it; only the rest go into the MGET.
 */
// zzz1353: values are shared, not round-tripped through JSON for every read: a lone caller gets them as read; when several
// callers joined the same read each gets its own structured copy (one caller can never change another's values).
const MARKET_BATCH_INFLIGHT=new Map<string,{run:Promise<{values:Array<unknown>;batched:boolean}>;waiters:number}>();
async function readSharedMarketBatch<T>(keys:string[]):Promise<{values:Array<T|null>;batched:boolean}>{
  // Exact ordered keys avoid mixing markets, account scopes, duplicate positions,
  // or response ordering. No persistence or added TTL.
  if(keys.length===0||!keys.every(k=>READ_CACHE.canCache(k)))return kvMGetFromStore<T>(keys);
  const id=JSON.stringify(keys);
  let entry=MARKET_BATCH_INFLIGHT.get(id);
  if(!entry){
    const run=kvMGetFromStore<unknown>(keys);
    const e={run,waiters:0};
    MARKET_BATCH_INFLIGHT.set(id,e);
    const clear=()=>{if(MARKET_BATCH_INFLIGHT.get(id)===e)MARKET_BATCH_INFLIGHT.delete(id)};
    run.then(clear,clear);
    entry=e;
  }
  entry.waiters++;
  const got=await entry.run;
  if(entry.waiters<=1)return got as {values:Array<T|null>;batched:boolean};
  return {values:got.values.map(v=>v==null?null:structuredClone(v) as T),batched:got.batched};
}
export async function kvMGet<T = any>(keys: string[]): Promise<Array<T | null>> {
  if (keys.length === 0) return [];
  if (!readCacheOn()) return (await kvMGetFromStore<T>(keys)).values;
  const out: Array<T | null> = new Array(keys.length).fill(null);
  const need: number[] = [];
  keys.forEach((k, i) => {
    if (!READ_CACHE.canCache(k)) { need.push(i); return; }
    const h = READ_CACHE.get(k);
    if (h.found) { KV_USAGE.cacheServed++; out[i] = h.text === null ? null : (JSON.parse(h.text) as T); }
    else need.push(i);
  });
  if (!need.length) return out;
  const needKeys = need.map((i) => keys[i]);
  const got = await readSharedMarketBatch<T>(needKeys);
  need.forEach((i, j) => {
    const v = got.values[j];
    out[i] = v;
    if (!READ_CACHE.canCache(keys[i])) return;
    if (v !== null && v !== undefined) { try { READ_CACHE.put(keys[i], JSON.stringify(v)); } catch { /* not cached */ } }
    else if (got.batched) READ_CACHE.put(keys[i], null);
  });
  return out;
}

/** zzz1222 — key families whose one-shot MGET answer went over Upstash's 10 MB limit, and the most keys asked at once since.
 *  Each over-limit MGET is recovered by splitting, but Upstash still counts (and e-mails) it; remembering the safe batch
 *  size means the same page does not hit the limit again on every load. */
const MGET_SAFE_KEYS = new Map<string, number>();
export function mgetSafeKeys(family: string): number | null { return MGET_SAFE_KEYS.get(family) ?? null; }
export function noteMgetTooLarge(family: string, keysAsked: number): void {
  const now = Math.max(1, Math.floor(keysAsked / 2));
  const prev = MGET_SAFE_KEYS.get(family);
  MGET_SAFE_KEYS.set(family, prev == null ? now : Math.min(prev, now));
}

async function kvMGetFromStore<T = any>(keys: string[]): Promise<{ values: Array<T | null>; batched: boolean }> {
  const pg = pgStore();
  if (pg) {
    try {
      const raws = await pg.mgetRaw(keys);
      if (raws.some((r) => r === null) && await kvMigrating()) {
        const got = await copyFromUpstash(keys.filter((_, i) => raws[i] === null));
        keys.forEach((k, i) => { if (raws[i] === null && got.has(k)) raws[i] = got.get(k)!; });
      }
      return { values: raws.map((r) => (r === null ? null : pgDecode<T>(r))), batched: true };
    } catch (e) {
      console.error('[KV] Postgres MGET failed:', (e as any)?.message || e);
      return { values: keys.map(() => null), batched: false };
    }
  }
  const fam = mgetFamily(keys[0]);
  const safe = mgetSafeKeys(fam);
  if (safe != null && keys.length > safe) {
    const parts: Array<{ values: Array<T | null>; batched: boolean }> = [];
    for (let i = 0; i < keys.length; i += safe) parts.push(await kvMGetFromStore<T>(keys.slice(i, i + safe)));
    return { values: parts.flatMap((p) => p.values), batched: parts.every((p) => p.batched) };
  }
  // Upstash rejects batches whose aggregate payload exceeds its 10 MiB
  // ceiling. Split ONLY on this specific error: normal days remain one MGET,
  // while oversized days recover without treating missing data as a real zero.
  const tooLarge = (s: string) => /max request size exceeded|request (?:body |payload )?too large|response too large|10485760/i.test(s);
  const splitLarge = async (): Promise<{ values: Array<T | null>; batched: boolean }> => {
    noteMgetTooLarge(fam, keys.length);
    if (keys.length < 2) return { values: await Promise.all(keys.map((k) => kvGet<T>(k))), batched: false };
    const pivot = Math.ceil(keys.length / 2);
    const [left, right] = await Promise.all([
      kvMGetFromStore<T>(keys.slice(0, pivot)),
      kvMGetFromStore<T>(keys.slice(pivot)),
    ]);
    return { values: [...left.values, ...right.values], batched: left.batched && right.batched };
  };
  const parse = (raw: any): any => {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'string') {
      try { let p: any = JSON.parse(raw); if (typeof p === 'string') p = JSON.parse(p); return unpackLarge(p); }
      catch { return raw; }
    }
    return unpackLarge(raw);
  };
  const creds = restCreds();
  if (creds) {
    try {
      KV_USAGE.record('mget', keys[0]);
      const resp = await fetch(creds.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(['MGET', ...keys]),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const text = await resp.text();
      if (resp.ok) {
        KV_USAGE.record('mget', keys[0], 0, text.length);
        let j: any = null; try { j = JSON.parse(text); } catch { j = null; }
        if (Array.isArray(j?.result) && j.result.length === keys.length) {
          return { values: j.result.map((v: any) => parse(v) as T | null), batched: true };
        }
      }
      if (tooLarge(text)) return splitLarge();
    } catch { /* fall through */ }
  }
  const r = getRedis();
  if (r) {
    try {
      KV_USAGE.record('mget', keys[0]);
      const vals = await r.mget<any[]>(...keys);
      if (Array.isArray(vals) && vals.length === keys.length) return { values: vals.map((v) => parse(v) as T | null), batched: true };
    } catch (e) {
      if (tooLarge(String(e))) return splitLarge();
      console.error('[KV] Redis MGET failed:', e);
    }
  }
  return { values: await Promise.all(keys.map((k) => kvGet<T>(k))), batched: false };
}

/**
 * Set a value in the KV store with optional TTL (seconds).
 *
 * PATCH 1018 — Upstash imposes a 10 MB Max Request Size on the REST API.
 * Writes larger than that get rejected and the cache silently stays empty,
 * which makes every subsequent read pay the full recompute cost AND triggers
 * "Max Request Size limit" alerts to the account owner. The concall-intel
 * live-feed payload at days=180 is ~12 MB, so this guard is necessary.
 *
 * Strategy: skip the REMOTE write if the serialized payload exceeds the safe
 * threshold (8 MB — keep a 2 MB safety margin below the 10 MB hard cap).
 * Memory cache is still populated so the current request returns fast; only
 * the cross-instance KV cache is skipped for over-sized blobs.
 */
const KV_REMOTE_MAX_BYTES = 8 * 1024 * 1024;  // 8 MB safety cap (Upstash hard limit is 10 MB)
/** zzz1147 — above this size ON THE WIRE a value is stored compressed (readers outside the app read the smaller keys as plain JSON) */
const KV_PACK_ABOVE_BYTES = KV_REMOTE_MAX_BYTES;
/** zzz1230 — Postgres has no 10 MB request limit (values over 8 MB are still stored compressed, to save space). */
const remoteMaxBytes = (): number => (onPg() ? 256 * 1024 * 1024 : KV_REMOTE_MAX_BYTES);
/** zzz1147 — bytes the value takes inside the request body (JSON-escaped once more by the client). Pure. */
export function requestBytesOf(serialized: string): number { return Buffer.byteLength(JSON.stringify(serialized), 'utf8'); }

/** Personal data must receive a durable acknowledgement before reporting success. Never skipped, never cached. */
export async function kvSetVersioned<T extends VersionedValue>(key: string, value: T, baseVersion: number | null | undefined) {
  const base = baseVersion ?? 0;
  if (!Number.isSafeInteger(base) || base < 0 || base >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid base version');
  const serialized = JSON.stringify({ ...value, version: base + 1 });
  if (requestBytesOf(serialized) > remoteMaxBytes()) throw new Error('Durable KV value exceeds the storage limit');
  const r = getRedis();
  if (!r) throw new Error('Durable storage is unavailable; save was not confirmed');
  READ_CACHE.invalidate(key); LAST_WRITE.delete(key);
  if (onPg()) await migrateKeys([key]);
  else KV_USAGE.record('eval(versioned-set)', key, 1, serialized.length);
  const result = parseVersionedResult<T>(await r.eval(VERSIONED_SET_LUA, [key], [serialized, baseVersion ?? 0]));
  if (result.ok && result.row) MEM_STORE.set(key, JSON.stringify(result.row));
  return result;
}

/** Durable write: always sent and acknowledged (never skipped, never cached). */
export async function kvSetDurable(key: string, value: any, ttlSeconds?: number): Promise<void> {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  if (typeof serialized !== 'string' || requestBytesOf(serialized) > remoteMaxBytes()) {   // zzz1147: the size as sent
    throw new Error('Durable KV value exceeds the storage limit or is not serializable');
  }
  const r = getRedis();
  if (!r) throw new Error('Durable storage is unavailable; save was not confirmed');
  READ_CACHE.invalidate(key); LAST_WRITE.delete(key);
  if (!onPg()) KV_USAGE.record('set(durable)', key, 1, serialized.length);
  const result = ttlSeconds ? await r.set(key, value, { ex: ttlSeconds }) : await r.set(key, value);
  if (result !== 'OK') throw new Error('Durable storage did not acknowledge the save');
  MEM_STORE.set(key, serialized, ttlSeconds);
}

/** zzz1211 — a write to an extraction record drops the reader's 30-minute process copy of it (lib/guidance-extract-reader). */
function forgetExtractCopy(key: string): void {
  if (!key.startsWith('guidance-extract:v1:')) return;
  const m = (globalThis as any).__MC_EXTRACT_MEMO__ as Map<string, unknown> | undefined;
  if (m) m.delete(key.slice('guidance-extract:v1:'.length));
}
export async function kvSet(key: string, value: any, ttlSeconds?: number): Promise<void> {
  forgetExtractCopy(key);
  noteGradedWrite(key);   // zzz1455 — the results book re-reads this day
  const original = value;
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);

  // Always update memory store (fast path)
  MEM_STORE.set(key, serialized, ttlSeconds);

  // zzz1049 — same value written moments ago by this process: nothing to send
  const r0 = getRedis();
  const skippable = !!r0 && typeof serialized === 'string' && READ_CACHE.canCache(key);
  const hash = skippable ? createHash('sha1').update(serialized).digest('base64') : '';
  if (skippable && unchangedWriteSkippable(LAST_WRITE.get(key), hash, ttlSeconds, Date.now())) {
    KV_USAGE.writesSkipped++;
    noteWrite(key, value, serialized, ttlSeconds);
    return;
  }

  // PATCH 1018 — skip oversized remote writes (Upstash 10 MB limit)
  const serializedBytes = Buffer.byteLength(serialized, 'utf8');
  // zzz1147 — Upstash limits the REQUEST, and the client sends the value as a JSON string inside the command, so every quote and
  // backslash in the value is escaped once more: a 7.9 MB JSON value became a request over 10 MB (Upstash "Max Request Size" email,
  // 19 Oct). The size checked is now the value as it is actually sent; anything over 8 MB on the wire is stored compressed (base64 of
  // gzip has no quotes to escape, and is several times smaller).
  // zzz1348 — the escaped size only decides values between half the cap and the cap: anything bigger is over the cap anyway, anything
  // under half cannot reach it (escaping at most doubles a JSON text). JSON.stringify of a 30–60 MB string just to measure it held
  // the server ~0.5 s at the screener / guidance-universe writes.
  const wireBytes = serializedBytes > KV_PACK_ABOVE_BYTES ? serializedBytes + 2
    : serializedBytes * 2 + 2 <= KV_PACK_ABOVE_BYTES && !/[\u0000-\u001f\ud800-\udfff]/.test(serialized) ? serializedBytes + 2
      : requestBytesOf(serialized);
  if (wireBytes > KV_PACK_ABOVE_BYTES) {
    // zzz985: store it compressed instead of not at all
    let packed: { __mc_gz: 1; d: string } | null = null;
    try { packed = await packLargeAsync(serialized); } catch { packed = null; }
    const packedBytes = packed ? packed.d.length + 20 : Infinity;
    if (!packed || packedBytes > remoteMaxBytes()) {
      console.warn(`[KV] Skipping remote SET for ${key} — payload ${(wireBytes / 1048576).toFixed(1)} MB on the wire > ${(KV_REMOTE_MAX_BYTES / 1048576).toFixed(0)} MB safety cap even compressed. (Memory cache still populated.)`);
      READ_CACHE.invalidate(key); LAST_WRITE.delete(key);
      return;
    }
    value = packed;
  }

  const r = getRedis();
  if (r) {
    try {
      if (!onPg()) KV_USAGE.record('set', key, 1, Math.min(serializedBytes, KV_REMOTE_MAX_BYTES));
      if (ttlSeconds) {
        await r.set(key, value, { ex: ttlSeconds });
      } else {
        await r.set(key, value);
      }
      noteWrite(key, original, serialized, ttlSeconds);
      if (skippable) {
        if (LAST_WRITE.size > 5000) LAST_WRITE.clear();
        LAST_WRITE.set(key, { hash, at: Date.now(), ttl: ttlSeconds && ttlSeconds > 0 ? ttlSeconds : null });
      }
    } catch (e) {
      READ_CACHE.invalidate(key); LAST_WRITE.delete(key);
      console.error(`[KV] ${onPg() ? 'Postgres' : 'Redis'} SET failed for ${key}:`, (e as any)?.message || e);
    }
  } else {
    READ_CACHE.invalidate(key);
  }
}

/**
 * Delete a key from the KV store
 */
export async function kvDel(key: string): Promise<void> {
  forgetExtractCopy(key);
  MEM_STORE.delete(key);
  READ_CACHE.invalidate(key); LAST_WRITE.delete(key);
  const r = getRedis();
  if (r) {
    if (!onPg()) KV_USAGE.record('del', key);
    try { await r.del(key); } catch (e) { console.error(`[KV] DEL failed for ${key}:`, e); }
  }
  // while copying from Upstash, its copy must go too, or a later read would bring the deleted value back
  if (onPg() && await kvMigrating()) { MIG.seen.add(key); await upstashPipeline([['DEL', key]], 'del(migrate)'); }
}

/**
 * Atomic SET-IF-NOT-EXISTS (distributed lock primitive)
 * Returns true if the lock was acquired, false if it already exists.
 * zzz1049: a key used here is a lock / once-marker — it is never served from the memory read cache.
 */
export async function kvSetNX(key: string, value: any, ttlSeconds: number): Promise<boolean> {
  READ_CACHE.markUncacheable(key); LAST_WRITE.delete(key);
  const r = getRedis();
  if (r) {
    try {
      if (onPg()) await migrateKeys([key]);   // a lock / send-once marker held in Upstash must still hold here
      else KV_USAGE.record('setnx', key);
      const result = await r.set(key, value, { nx: true, ex: ttlSeconds });
      return result === 'OK';
    } catch (e) {
      console.error(`[KV] Redis SETNX failed for ${key}:`, e);
      return false;
    }
  }
  // In-memory fallback
  if (MEM_STORE.has(key)) return false;
  MEM_STORE.set(key, typeof value === 'string' ? value : JSON.stringify(value), ttlSeconds);
  return true;
}

/** zzz883 — atomic add (never loses an update when two calls write at once). Returns the new total, or null when Redis is off. */
export async function kvIncrByFloat(key: string, by: number, ttlSeconds?: number): Promise<number | null> {
  const r = getRedis();
  if (!r || !Number.isFinite(by)) return null;
  READ_CACHE.markUncacheable(key); LAST_WRITE.delete(key);
  try {
    if (onPg()) await migrateKeys([key]);   // a spend counter must continue from its Upstash total
    else KV_USAGE.record('incrbyfloat', key, ttlSeconds ? 2 : 1);
    const v = await r.incrbyfloat(key, by);
    if (ttlSeconds) await r.expire(key, ttlSeconds).catch(() => {});
    return Number(v);
  } catch (e) { console.error(`[KV] INCRBYFLOAT failed for ${key}:`, e); return null; }
}

/** Durable atomic accounting only: never substitute process memory or a cached value. */
export async function kvEvalDurable(script: string, keys: string[], args: Array<string | number>): Promise<unknown | null> {
  const r = getRedis();
  if (!r) return null;
  for (const key of keys) { READ_CACHE.markUncacheable(key); LAST_WRITE.delete(key); }
  try {
    if (onPg()) await migrateKeys(keys);
    else KV_USAGE.record('eval(accounting)', keys[0] || 'accounting', 1);
    return await r.eval(script, keys, args);
  } catch { return null; }
}
/** zzz883 — atomic set add (job-name index etc.). */
export async function kvSAdd(key: string, member: string, ttlSeconds?: number): Promise<boolean> {
  const r = getRedis();
  if (!r) return false;
  READ_CACHE.markUncacheable(key);
  if (!onPg()) KV_USAGE.record('sadd', key, ttlSeconds ? 2 : 1);
  try { await r.sadd(key, member); if (ttlSeconds) await r.expire(key, ttlSeconds).catch(() => {}); return true; } catch { return false; }
}

/**
 * Atomic rename: swap temp key to production key
 * Writes temp first, then overwrites production atomically.
 */
export async function kvSwap(tempKey: string, prodKey: string, ttlSeconds?: number): Promise<boolean> {
  READ_CACHE.invalidate(tempKey); READ_CACHE.invalidate(prodKey); LAST_WRITE.delete(tempKey); LAST_WRITE.delete(prodKey);
  const r = getRedis();
  if (r) {
    try {
      // Read temp value and write to prod in two ops (Upstash REST doesn't support RENAME)
      if (!onPg()) KV_USAGE.record('swap', prodKey, 3);
      const val = await r.get(tempKey);
      if (val === null) return false;
      if (ttlSeconds) {
        await r.set(prodKey, val, { ex: ttlSeconds });
      } else {
        await r.set(prodKey, val);
      }
      await r.del(tempKey);
      // Also update memory store
      const serialized = typeof val === 'string' ? val : JSON.stringify(val);
      MEM_STORE.set(prodKey, serialized, ttlSeconds);
      MEM_STORE.delete(tempKey);
      return true;
    } catch (e) {
      console.error(`[KV] Redis SWAP failed ${tempKey} → ${prodKey}:`, e);
      return false;
    }
  }
  // In-memory fallback
  const val = MEM_STORE.get(tempKey);
  if (!val) return false;
  MEM_STORE.set(prodKey, val, ttlSeconds);
  MEM_STORE.delete(tempKey);
  return true;
}

/**
 * Check if Redis is available
 */
export function isRedisAvailable(): boolean {
  return getRedis() !== null;
}

/**
 * zzz919 — EXISTS for many keys in Upstash pipeline calls (chunks of 500).
 * Never reads a payload, so it is cheap even for megabyte values, and a
 * missing key costs one pipeline slot instead of two round trips (kvGet
 * retries a miss over raw REST). Returns null when the REST backend is not
 * configured or any chunk fails — callers then fall back to reading.
 * zzz1049: each key is one billed command; keys held in the memory read cache are answered without asking.
 */
export async function kvExistsMany(keys: string[]): Promise<boolean[] | null> {
  if (keys.length === 0) return [];
  const pg = pgStore();
  if (pg) {
    try {
      const have = await pg.existsMany(keys);
      if (have.some((h) => !h) && await kvMigrating()) {
        const idx = have.map((h, i) => (h ? -1 : i)).filter((i) => i >= 0);
        for (let i = 0; i < idx.length; i += 500) {
          const part = idx.slice(i, i + 500);
          const res = await upstashPipeline(part.map((j) => ['EXISTS', keys[j]]), 'exists(migrate)');
          if (!res) return null;
          part.forEach((j, n) => { if (Number(res[n]?.result) > 0) have[j] = true; });
        }
      }
      return have;
    } catch { return null; }
  }
  const creds = restCreds();
  if (!creds) return null;
  const out: Array<boolean | null> = keys.map((k) => {
    if (!readCacheOn() || !READ_CACHE.canCache(k)) return null;
    const h = READ_CACHE.get(k);
    if (!h.found) return null;
    KV_USAGE.cacheServed++;
    return h.text !== null;
  });
  const ask = out.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  for (let i = 0; i < ask.length; i += 500) {
    const idx = ask.slice(i, i + 500);
    const chunk = idx.map((j) => keys[j]);
    try {
      KV_USAGE.record('exists', chunk[0], chunk.length);
      const r = await fetch(`${creds.url}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(chunk.map((k) => ['EXISTS', k])),
        cache: 'no-store', signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) return null;
      const j: any = await r.json();
      if (!Array.isArray(j) || j.length !== chunk.length) return null;
      j.forEach((x: any, n: number) => {
        const exists = Number(x?.result) > 0;
        out[idx[n]] = exists;
        if (!exists && readCacheOn()) READ_CACHE.put(chunk[n], null);   // known missing (a present key's value is not known here)
      });
    } catch { return null; }
  }
  return out as boolean[];
}


/** zzz1230 — a read that tells "missing" (null) from "could not ask" (throws). Never served from the memory cache. */
export async function kvGetStrict<T = any>(key: string): Promise<T | null> {
  const r = await kvGetFromStore<T>(key);
  if (r.failed) throw new Error('KV read failed');
  return r.value;
}

/** zzz1230 — the stored text exactly as written (for the Upstash-compatible relay that external collectors use). */
export async function kvGetRaw(key: string): Promise<string | null> {
  const pg = pgStore();
  if (pg) {
    const raw = await pg.getRaw(key);
    if (raw !== null) return raw;
    if (await kvMigrating()) return (await copyFromUpstash([key])).get(key) ?? null;
    return null;
  }
  const c = upstashCreds();
  if (!c) { const m = MEM_STORE.get(key); return m ?? null; }
  KV_USAGE.record('get(rest)', key);
  const resp = await fetch(`${c.url}/get/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${c.token}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!resp.ok) throw new Error(`KV HTTP ${resp.status}`);
  const j: any = await resp.json();
  const raw = j?.result;
  return raw === null || raw === undefined ? null : typeof raw === 'string' ? raw : JSON.stringify(raw);
}

/** zzz1230 — store size + copy progress for /api/v1/system-status. */
export async function kvBackendStatus(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { backend: kvBackend(), upstashConfigured: !!upstashCreds() };
  const pg = pgStore();
  if (pg) {
    try { out.postgres = await pg.stats(); out.pool=await pg.poolStats(); } catch (e: any) { out.postgres = { error: String(e?.message || e).slice(0, 160) }; }
    try { out.migration = await pg.metaGet(UPSTASH_MIGRATION_META); } catch { /* none */ }
  }
  return out;
}

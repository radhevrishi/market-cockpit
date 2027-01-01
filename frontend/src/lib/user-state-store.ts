// zzz883 — the owner's personal data, kept on the server (Rishi: "protect my data"; the audit found decisions, theses, ledgers and
// saved valuations lived ONLY in one browser, and the server book copy expired after 60 days).
//
// Store: Postgres `user_state` (current value + version) and `user_state_history` (every saved version, last 60 kept per key).
// Mirror: Redis `user-state:v1:<key>` with NO expiry, so the data survives even when Postgres is down.
// Personal data never goes in source code or logs: values are only read/written through the protected /api/v1/user-state route.
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getPool } from './db';
import { ensureSchema } from './db-migrate';
import { kvGet, kvGetDurable, kvSet, kvSetVersioned } from './kv';
import { US_BOOK_KEY, US_BOOK_OWNER } from './us-book-store';
import type { UsBook } from './us-book/model';
import { alertDefinitions } from './alerts/backup';
import { readTradebookSnapshot } from './tradebook/backup';

/** The browser keys that hold personal data. Anything else is refused (no arbitrary storage). */
import { FAVORITE_KEYS } from './command-center/screen-favorites';
export const USER_STATE_KEYS = [
  'mc:decisions:v1', 'mc:thesis:v1', 'mc:bets:own:v1', 'mc:action-list:decided:v1', 'mc:last-place:v1', 'mc:coffeecan:v1', 'mc:mb-ledger:v1', 'mc:mb-tags:v1', 'mc:signal-log:v1',
  'mc:saved-valuations:v1', 'mc:book-flags:v1', 'mc_portfolio_holdings', 'mc_portfolio_cash_positions_v1', 'mc_watchlist_tickers',
  'mc:conviction-beats:v1', 'mc:conviction-beats-us:v1', 'mc:saved-views:v1', 'mc:news-alerts:v1', 'mc:notes:bundle',
  'mc:chart-drawings:v1', 'mc:chart-settings:v1',   // zzz937 — /charts
  ...FAVORITE_KEYS,
  'mc:command-center:v1',
  'mc:command-center:review:v1',   // zzz1332: Command Center flags / notes / status, synced across devices
  'mc:command-center:results:v1',   // zzz1335: Command Center results table — quarterly / yearly and how many periods
  'mc:command-center:overlays:v1',                  // zzz1326 — Command Center chart overlays (lines / vol marks / setups)                           // zzz1320 — Command Center layout (market, screen, charts, panel sizes)
  'mc:chart-watchlists:v1',                         // zzz940 — /charts watchlist panel
  'mc:chart-layouts:v1',                            // zzz944 — /charts named layouts
  'mc:stock-screens:v1',   // zzz938 — saved stock screens
  'mc:stock-screens-hidden:v1',   // zzz1043 — built-in stock screens the owner removed from his list
  'mc:pine-screens:v1',    // zzz983 — saved Pine screens (chart-pattern screens)
  'mc:screen-shortlists:v1', 'mc:chart-drawing-sets:v1', 'mc:screen-review:v1',   // zzz969 — saved screener shortlists; named drawing sets per chart
  'mc:company-lab:v1', 'mc:company-lab:layouts:v1', 'mc:company-lab:marks:v1', 'mc:company-lab:view:v1',   // zzz1292 — Company Lab list + saved column layouts
] as const;
export type UserStateKey = (typeof USER_STATE_KEYS)[number];
// zzz1071 — 8 MB (was 3 MB): the US Conviction Beats list (2.2 MB in the browser, over 3 MB once wrapped for sending) was refused
// with 413 on every sync, so it was never backed up. Large values keep fewer old versions (HISTORY_KEEP_LARGE).
export const MAX_VALUE_BYTES = 8_000_000;
const HISTORY_KEEP = 60;
const HISTORY_KEEP_LARGE = 10;
const LARGE_VALUE_BYTES = 1_000_000;
const kvKey = (k: string) => `user-state:v1:${k}`;

export function isUserStateKey(k: unknown): k is UserStateKey { return typeof k === 'string' && (USER_STATE_KEYS as readonly string[]).includes(k); }
/** zzz883: canonical JSON (object keys sorted) — Postgres JSONB re-orders keys, so a plain JSON.stringify hash would not survive a round trip. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as any)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
export function hashOf(v: unknown): string { return createHash('sha256').update(canonicalJson(v)).digest('hex').slice(0, 24); }

export interface UserStateRow { key: string; value: unknown; hash: string; version: number; updatedAt: string; device?: string | null }
export interface UserStateMeta { key: string; hash: string; version: number; updatedAt: string; bytes: number }
export class UserStateConflict extends Error {
  constructor(public version: number, public hash: string) { super('Another device saved a newer version; local changes were not overwritten'); }
}

async function pgOk(): Promise<boolean> { return getPool() ? ensureSchema() : false; }
/** zzz1053 — hash of each stored value, by its (version, updated_at): lets ?list=1 skip re-reading unchanged values. Hashes only. */
const _listHash = new Map<string, { sig: string; hash: string }>();

export async function listUserState(): Promise<{ store: 'postgres' | 'redis'; keys: UserStateMeta[] }> {
  if (await pgOk()) {
    // zzz1053 — READ path only. This used to fetch EVERY stored value (all personal data, MBs) on each list just to hash it.
    // Now: the cheap metadata first; a value is fetched and hashed only when its (version, updated_at) is not one already hashed
    // in this process. Every save bumps version + updated_at, so a changed value is always re-read; the hash is still computed
    // from the stored value (canonical JSON). Only hashes are kept in memory, never the data. Writes are untouched.
    const pool = getPool()!;
    const meta = (await pool.query('SELECT key, version, bytes, updated_at FROM user_state ORDER BY key')).rows;
    const sig = (r: any) => `${Number(r.version)}|${new Date(r.updated_at).getTime()}`;
    const stale = meta.filter((r: any) => _listHash.get(r.key)?.sig !== sig(r)).map((r: any) => r.key);
    const fresh = new Map<string, any>();
    if (stale.length) {
      for (const r of (await pool.query('SELECT key, value, version, bytes, updated_at FROM user_state WHERE key = ANY($1)', [stale])).rows) {
        _listHash.set(r.key, { sig: sig(r), hash: hashOf(r.value) });
        fresh.set(r.key, r);   // this key's own consistent row (it may have been saved between the two reads)
      }
    }
    const keys: UserStateMeta[] = [];
    for (const m of meta) {
      const r = fresh.get(m.key) || m;
      const h = _listHash.get(r.key);
      if (!h || h.sig !== sig(r)) continue;   // deleted between the two reads
      keys.push({ key: r.key, hash: h.hash, version: Number(r.version), bytes: Number(r.bytes), updatedAt: new Date(r.updated_at).toISOString() });
    }
    return { store: 'postgres', keys };
  }
  const out: UserStateMeta[] = [];
  for (const k of USER_STATE_KEYS) {
    const r = await kvGet<UserStateRow>(kvKey(k)).catch(() => null);
    if (r) out.push({ key: k, hash: r.hash, version: r.version, updatedAt: r.updatedAt, bytes: JSON.stringify(r.value).length });
  }
  return { store: 'redis', keys: out };
}

export async function getUserState(key: UserStateKey): Promise<UserStateRow | null> {
  if (await pgOk()) {
    const r = (await getPool()!.query('SELECT key, value, hash, version, device, updated_at FROM user_state WHERE key = $1', [key])).rows[0];
    if (r) return { key: r.key, value: r.value, hash: hashOf(r.value), version: Number(r.version), device: r.device, updatedAt: new Date(r.updated_at).toISOString() };
  }
  return (await kvGet<UserStateRow>(kvKey(key)).catch(() => null)) || null;
}

/**
 * Saves a value. `baseVersion` is the version the device last saw: if the server already moved past it (another device saved),
 * a different value requires the exact current version. Same hash = safe no-op.
 */
export async function putUserState(key: UserStateKey, value: unknown, opts: { baseVersion?: number | null; device?: string | null } = {}): Promise<{ ok: boolean; version: number; hash: string; conflict: boolean; store: string; unchanged?: boolean }> {
  const json = JSON.stringify(value ?? null);
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > MAX_VALUE_BYTES) throw new Error(`value too large (${bytes} bytes, max ${MAX_VALUE_BYTES})`);
  const hash = hashOf(value);
  const device = opts.device ? String(opts.device).slice(0, 40) : null;
  let version = 1; let conflict = false; let store = 'redis'; let unchanged = false;
  if (await pgOk()) {
    const pool = getPool()!; const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // Row locks cannot serialize two inserts when no row exists yet.
      await c.query('SELECT pg_advisory_xact_lock(883, hashtext($1))', [key]);
      const cur = (await c.query('SELECT hash, version FROM user_state WHERE key = $1 FOR UPDATE', [key])).rows[0];
      if (cur && cur.hash === hash) { await c.query('COMMIT'); return { ok: true, version: Number(cur.version), hash, conflict: false, store: 'postgres', unchanged: true }; }
      version = cur ? Number(cur.version) + 1 : 1;
      if ((opts.baseVersion ?? 0) !== Number(cur?.version ?? 0)) throw new UserStateConflict(Number(cur?.version ?? 0), cur?.hash ?? '');
      await c.query(`INSERT INTO user_state (key, value, hash, version, bytes, device, updated_at) VALUES ($1, $2::jsonb, $3, $4, $5, $6, now())
                     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, hash = EXCLUDED.hash, version = EXCLUDED.version, bytes = EXCLUDED.bytes, device = EXCLUDED.device, updated_at = now()`,
        [key, json, hash, version, bytes, device]);
      await c.query('INSERT INTO user_state_history (key, value, hash, version, device) VALUES ($1, $2::jsonb, $3, $4, $5)', [key, json, hash, version, device]);
      await c.query(`DELETE FROM user_state_history WHERE key = $1 AND id NOT IN (SELECT id FROM user_state_history WHERE key = $1 ORDER BY saved_at DESC LIMIT ${bytes > LARGE_VALUE_BYTES ? HISTORY_KEEP_LARGE : HISTORY_KEEP})`, [key]);
      await c.query('COMMIT');
      store = 'postgres';
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  } else {
    const row = { key, value, hash, version, device, updatedAt: new Date().toISOString() } satisfies UserStateRow;
    const result = await kvSetVersioned(kvKey(key), row, opts.baseVersion);
    if (!result.ok) throw new UserStateConflict(result.row?.version ?? 0, result.row?.hash ?? '');
    return { ok: true, version: result.row!.version, hash, conflict: false, store, unchanged: result.unchanged };
  }
  // the Redis mirror never expires (it is the fallback copy, not a cache)
  // no TTL: KV mirror of the user's personal data (Postgres is the record of truth; this copy must not vanish either)
  const row = { key, value, hash, version, device, updatedAt: new Date().toISOString() } satisfies UserStateRow;
  if (store === 'postgres') await kvSet(kvKey(key), row).catch(() => {});
  return { ok: true, version, hash, conflict, store, unchanged };
}

export async function userStateHistory(key: UserStateKey, limit = 20): Promise<Array<{ version: number; hash: string; savedAt: string; device: string | null; bytes: number }>> {
  if (!(await pgOk())) return [];
  const rows = (await getPool()!.query('SELECT version, hash, device, saved_at, length(value::text) AS bytes FROM user_state_history WHERE key = $1 ORDER BY saved_at DESC LIMIT $2', [key, Math.min(60, Math.max(1, limit))])).rows;
  return rows.map((r: any) => ({ version: Number(r.version), hash: r.hash, savedAt: new Date(r.saved_at).toISOString(), device: r.device, bytes: Number(r.bytes) }));
}

async function readBackupItems(db: Pick<PoolClient, 'query'>): Promise<UserStateRow[]> {
  const { rows } = await db.query('SELECT key, value, version, device, updated_at FROM user_state WHERE key = ANY($1::text[]) ORDER BY key', [USER_STATE_KEYS]);
  return rows.map(r => ({ key: r.key, value: r.value, hash: hashOf(r.value), version: Number(r.version), device: r.device, updatedAt: new Date(r.updated_at).toISOString() }));
}

/** Full export for the nightly off-site backup (protected route only). */
export async function exportUserState(includeTradebook = false) {
  let items: UserStateRow[] = [];
  const postgres = await pgOk();
  let tradebook, priceAlerts;
  if (includeTradebook) {
    if (!postgres) throw new Error('Tradebook backup requires PostgreSQL');
    const client = await getPool()!.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await client.query("SET LOCAL TIME ZONE 'UTC'");
      items = await readBackupItems(client);
      const snapshot = await readTradebookSnapshot(client);
      const definitions = await alertDefinitions(client);
      priceAlerts = { definitions, hash: hashOf(definitions) };
      await client.query('COMMIT');
      tradebook = { snapshot, hash: hashOf(snapshot) };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  } else if (postgres) {
    items = await readBackupItems(getPool()!);
  } else {
    for (const k of USER_STATE_KEYS) { const r = await kvGetDurable<UserStateRow>(kvKey(k)); if (r) items.push(r); }
  }
  const key = US_BOOK_KEY(US_BOOK_OWNER);
  const value = await kvGetDurable<UsBook>(key);
  const backup = { exportedAt: new Date().toISOString(), store: postgres ? 'postgres' : 'redis', items, usBook: { key, value, hash: hashOf(value) } };
  return tradebook ? { formatVersion: 3, ...backup, tradebook, priceAlerts } : { formatVersion: 2, ...backup };
}

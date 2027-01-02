'use client';
// zzz883 — keeps the owner's personal browser data (decisions, theses, ledgers, saved valuations, book, bench, notes …) copied
// to the server, and brings it back on a new device or after the browser is cleared.
//
// Every 60 s (and when the tab is hidden) it compares each key with what the server last confirmed:
//   • local changed since the last sync      → PUT to the server
//   • local unchanged, server moved forward  → another device saved: take the server copy
//   • local missing, server has it           → restore
// Nothing is ever deleted on either side by this code; every server write is kept in history (last 60 versions per key).
import { USER_STATE_KEYS_CLIENT, NOTES_PREFIX, NOTES_BUNDLE } from './user-vault-keys';
import { VAULT_MERGERS, VAULT_BASE_KEYS, vaultMergeLost } from './chart-sync';

import { storeOverflow } from './vault-overflow';   // zzz1093
const META_KEY = 'mc:vault:meta:v1';
const DEVICE_KEY = 'mc:vault:device:v1';
// A genuine 409 needs an explicit owner decision. Don't retry the same stale
// version on every 60s poll (or on every open browser tab).
const CONFLICT_PAUSED_PREFIX = 'mc:vault:conflict-paused:';
export function pendingVaultConflicts(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try { return USER_STATE_KEYS_CLIENT.filter((k) => localStorage.getItem(CONFLICT_PAUSED_PREFIX + k) === '1'); }
  catch { return []; }
}
export interface VaultMetaEntry { hash: string; version: number }
export type VaultAction = { kind: 'push' } | { kind: 'pull' } | { kind: 'none' };

/** Pure: what to do for one key. `localHash` null = nothing stored locally. */
export function vaultPlan(localHash: string | null, last: VaultMetaEntry | undefined, server: VaultMetaEntry | undefined): VaultAction {
  if (localHash == null) return server ? { kind: 'pull' } : { kind: 'none' };
  if (!server) return { kind: 'push' };
  if (server.hash === localHash) return { kind: 'none' };
  // first contact on this device while the server already holds a copy: the server copy wins (a fresh browser often starts with an
  // empty default that must never overwrite real data); the local value is kept in a local backup key first
  if (!last) return { kind: 'pull' };
  const localChanged = !last || last.hash !== localHash;
  if (localChanged) return { kind: 'push' };
  return server.version > (last?.version ?? 0) ? { kind: 'pull' } : { kind: 'none' };
}

/** Small stable hash (FNV-1a) — enough to notice a change; the server keeps its own sha256. */
export function quickHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${h.toString(16)}:${s.length}`;
}

function readLocal(key: string): unknown | null {
  if (key === NOTES_BUNDLE) {
    const out: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(NOTES_PREFIX)) out[k] = localStorage.getItem(k) || ''; }
    return Object.keys(out).length ? out : null;
  }
  const raw = localStorage.getItem(key);
  if (raw == null) return null;
  try { return { __raw: raw, parsed: JSON.parse(raw) }; } catch { return { __raw: raw }; }
}
function writeLocal(key: string, value: any): void {
  if (key === NOTES_BUNDLE) { for (const [k, v] of Object.entries(value || {})) if (k.startsWith(NOTES_PREFIX) && localStorage.getItem(k) == null) localStorage.setItem(k, String(v)); return; }
  if (value && typeof value.__raw === 'string') localStorage.setItem(key, value.__raw);
}
const localHashOf = (v: unknown | null) => (v == null ? null : quickHash(JSON.stringify(v)));

/** zzz944 — the parsed JSON inside a stored wrapper ({__raw, parsed}) or null. */
export function unwrapVaultValue(v: any): unknown {
  if (!v || typeof v !== 'object') return null;
  if (v.parsed !== undefined) return v.parsed;
  if (typeof v.__raw === 'string') { try { return JSON.parse(v.__raw); } catch { return null; } }
  return null;
}
/** zzz1074 — the copy of a three-way-merged key that this device last synced (see VAULT_BASE_KEYS). */
const BASE_PREFIX = 'mc:vault:base:';
export function readVaultBase(key: string): unknown {
  try { const raw = localStorage.getItem(BASE_PREFIX + key); return raw == null ? null : JSON.parse(raw); } catch { return null; }
}
function rememberBase(key: string, value: unknown): void {
  if (!VAULT_BASE_KEYS.has(key)) return;
  try { const v = unwrapVaultValue(value); if (v != null) localStorage.setItem(BASE_PREFIX + key, JSON.stringify(v)); } catch { /* quota: the next merge is a union */ }
}
/** zzz944 — for keys that are merged (chart drawings, chart layouts): combine both copies; say whether this device's copy
 *  changes and whether the server needs the merged copy. Pure. */
export function mergeDecision(localParsed: unknown, serverParsed: unknown, merger: (l: unknown, s: unknown, b?: unknown) => unknown, baseParsed?: unknown): { merged: unknown; changedLocal: boolean; needPush: boolean } {
  const merged = merger(localParsed, serverParsed, baseParsed);
  const m = JSON.stringify(merged);
  return { merged, changedLocal: m !== JSON.stringify(localParsed), needPush: m !== JSON.stringify(serverParsed) };
}

// Per-tab, in-memory version numbers only. A 304 still runs the entire
// local comparison so unsaved edits, cleared keys and conflicts are handled.
type ServerVersion = { key: string; version: number };
let lastList: { device: string; tag: string; keys: ServerVersion[] } | undefined;
async function readVersions(device: string): Promise<ServerVersion[]> {
  const prior = lastList?.device === device ? lastList : undefined;
  lastList = undefined; // on any failed read the next request is unconditional
  const r = await fetch('/api/v1/user-state?list=1&versions=1', {
    cache: 'no-store', signal: AbortSignal.timeout(15_000),
    headers: prior ? { 'If-None-Match': prior.tag } : undefined,
  });
  const tag = r.headers.get('etag');
  if (r.status === 304 && prior && tag === prior.tag) {
    lastList = prior;
    return prior.keys;
  }
  if (!r.ok) throw new Error(`list HTTP ${r.status}`);
  const j = await r.json();
  if (j?.ok === false || !Array.isArray(j?.keys) || j.keys.some((k: ServerVersion) =>
    typeof k?.key !== 'string' || !Number.isSafeInteger(k.version) || k.version < 0))
    throw new Error('Invalid saved data index');
  const keys = j.keys.map(({ key, version }: ServerVersion) => ({ key, version }));
  if (tag) lastList = { device, tag, keys };
  return keys;
}

let running = false;
export async function syncVaultOnce(): Promise<{ pushed: string[]; pulled: string[]; error?: string }> {
  if (running || typeof window === 'undefined' || typeof localStorage === 'undefined') return { pushed: [], pulled: [] };
  running = true;
  const pushed: string[] = []; const pulled: string[] = [];
  try {
    let meta: Record<string, VaultMetaEntry> = {};
    try { meta = JSON.parse(localStorage.getItem(META_KEY) || '{}') || {}; } catch { meta = {}; }
    let device = localStorage.getItem(DEVICE_KEY);
    if (!device) { device = `d-${Math.random().toString(36).slice(2, 10)}`; localStorage.setItem(DEVICE_KEY, device); }
    const versions = await readVersions(device);
    // Local hashes are comparable only at the server version we last saved.
    const server: Record<string, VaultMetaEntry> = Object.create(null);
    for (const { key, version } of versions)
      server[key] = { hash: meta[key]?.version === version ? meta[key].hash : `srv:${version}`, version };
    for (const key of USER_STATE_KEYS_CLIENT) {
      // Never auto-overwrite either side while the owner has a pending conflict.
      // Independent keys can still sync; the banner survives tab reloads.
      // zzz1247 — a paused key is settled automatically (no banner): tried again at most every 10 minutes
      if (localStorage.getItem(CONFLICT_PAUSED_PREFIX + key) === '1') {
        const lastTry = Number(localStorage.getItem(CONFLICT_TRY_PREFIX + key) || 0);
        if (Date.now() - lastTry < 10 * 60_000) continue;
        localStorage.setItem(CONFLICT_TRY_PREFIX + key, String(Date.now()));
        if (await autoResolveConflict(key, meta, device)) pushed.push(key);
        continue;
      }
      const local = readLocal(key); const lh = localHashOf(local);
      // zzz944: merged keys — when the server holds a copy this device has not merged yet, combine both instead of letting one
      // replace the other (first contact used to hand the server copy the win and wiped this device's chart drawings)
      const merger = VAULT_MERGERS[key];
      const srv = server[key];
      if (merger && local != null && srv && (!meta[key] || meta[key].version !== srv.version)) {
        const g = await fetch(`/api/v1/user-state?key=${encodeURIComponent(key)}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
        if (!g.ok) continue;
        const gj = await g.json();
        if (!gj.found) continue;
        const baseV = VAULT_BASE_KEYS.has(key) ? readVaultBase(key) : undefined;
        const dec = mergeDecision(unwrapVaultValue(local), unwrapVaultValue(gj.value), merger, baseV);
        // zzz1078 (B03) — a limit reached during the merge: both copies are kept for recovery and the user is told
        const lostMsg = vaultMergeLost(key, unwrapVaultValue(local), unwrapVaultValue(gj.value), baseV);
        if (lostMsg) {
          // zzz1093 (R2) — the copy is checked after writing; the notice says when it could NOT be kept
          const kept = storeOverflow(localStorage, key, { at: new Date().toISOString(), message: lostMsg, local: unwrapVaultValue(local), server: unwrapVaultValue(gj.value) });
          window.dispatchEvent(new CustomEvent('mc:vault:overflow', { detail: { key, message: lostMsg, kept } }));
        }
        if (dec.changedLocal) {
          try { localStorage.setItem(`mc:vault:backup:${key}`, JSON.stringify({ at: new Date().toISOString(), value: local })); } catch { /* quota */ }
          writeLocal(key, { __raw: JSON.stringify(dec.merged) });
          pulled.push(key);
        }
        const now = readLocal(key); const nh = localHashOf(now)!;
        if (dec.needPush && now != null) {
          const p = await fetch('/api/v1/user-state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value: now, baseVersion: Number(gj.version), device }), signal: AbortSignal.timeout(20_000) });
          if (p.ok) { const pj = await p.json(); meta[key] = { hash: nh, version: Number(pj.version) }; pushed.push(key); rememberBase(key, now); }
        } else {
          meta[key] = { hash: nh, version: Number(gj.version) };
          rememberBase(key, now);
        }
        continue;
      }
      const plan = vaultPlan(lh, meta[key], server[key]);
      // zzz1074 — already in step and no base kept yet: this copy is the base for the next three-way merge
      if (plan.kind === 'none' && local != null && VAULT_BASE_KEYS.has(key) && readVaultBase(key) == null && server[key]?.hash === lh) rememberBase(key, local);
      if (plan.kind === 'push' && local != null) {
        const p = await fetch('/api/v1/user-state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value: local, baseVersion: meta[key]?.version ?? null, device }), signal: AbortSignal.timeout(20_000) });
        if (p.status === 409) {
          // zzz1247 — the owner found the "Another device saved a newer copy" banner useless: both copies are combined
          // automatically (this device's edit wins on the same item; the server keeps every earlier version in its history).
          localStorage.setItem(`mc:vault:conflict:${key}`, JSON.stringify({ at: new Date().toISOString(), value: local }));
          if (await autoResolveConflict(key, meta, device)) { pushed.push(key); continue; }
          // could not settle now (network / edited meanwhile): pause this key quietly, the next syncs try again
          localStorage.setItem(CONFLICT_PAUSED_PREFIX + key, '1');
          localStorage.setItem(CONFLICT_TRY_PREFIX + key, String(Date.now()));
          return { pushed, pulled, error: `Sync conflict for ${key}; local edits preserved, will retry` };
        }
        if (!p.ok) return { pushed, pulled, error: `save HTTP ${p.status}` };
        const pj = await p.json();
        if (!pj.ok) return { pushed, pulled, error: 'save was not confirmed' };
        meta[key] = { hash: lh!, version: Number(pj.version) }; pushed.push(key); rememberBase(key, local);
        localStorage.setItem(META_KEY, JSON.stringify(meta));
      } else if (plan.kind === 'pull') {
        if (local != null) { try { localStorage.setItem(`mc:vault:backup:${key}`, JSON.stringify({ at: new Date().toISOString(), value: local })); } catch { /* quota */ } }
        const g = await fetch(`/api/v1/user-state?key=${encodeURIComponent(key)}&raw=1`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
        if (g.ok) {
          const gj = await g.json();
          if (gj.found) {
            // The user may edit while the network request is in flight.
            if (localHashOf(readLocal(key)) !== lh) return { pushed, pulled, error: 'Local edit changed during sync; pull deferred' };
            writeLocal(key, gj.value); meta[key] = { hash: localHashOf(readLocal(key)) || '', version: Number(gj.version) }; pulled.push(key); rememberBase(key, readLocal(key));
            localStorage.setItem(META_KEY, JSON.stringify(meta));
          }
        }
      }
    }
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    if (pulled.length) window.dispatchEvent(new CustomEvent('mc:vault:restored', { detail: { keys: pulled } }));
    if (pushed.length) window.dispatchEvent(new CustomEvent('mc:vault:pushed', { detail: { keys: pushed, at: Date.now() } }));
    return { pushed, pulled };
  } catch (e: any) {
    return { pushed, pulled, error: String(e?.message || e) };
  } finally { running = false; }
}

const CONFLICT_TRY_PREFIX = 'mc:vault:conflict-try:';
const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/**
 * zzz1247 — settle a save conflict without asking. Objects (lists keyed by ticker / id) are combined: items from both devices are
 * kept and this device's version wins on the same item. Anything else: this device's edit wins. The replaced server copy stays in
 * the server's version history and in a local backup (mc:vault:backup:server:<key>). Returns false when it could not settle now.
 */
export async function autoResolveConflict(key: string, meta: Record<string, VaultMetaEntry>, device: string | null): Promise<boolean> {
  try {
    const local = readLocal(key); if (local == null) return false;
    const lh = localHashOf(local);
    const g = await fetch(`/api/v1/user-state?key=${encodeURIComponent(key)}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    if (!g.ok) return false;
    const gj = await g.json();
    let changedLocal = false;
    if (gj.found) {
      try { localStorage.setItem(`mc:vault:backup:server:${key}`, JSON.stringify({ at: new Date().toISOString(), version: gj.version, value: gj.value })); } catch { /* quota */ }
      if (localHashOf(readLocal(key)) !== lh) return false;   // edited while reading: next sync
      if (key === NOTES_BUNDLE) {
        const before = JSON.stringify(local);
        writeLocal(key, gj.value);   // adds only notes this device does not have
        changedLocal = JSON.stringify(readLocal(key)) !== before;
      } else {
        const lv = unwrapVaultValue(local), sv = unwrapVaultValue(gj.value);
        if (isPlainObject(lv) && isPlainObject(sv)) {
          const merged = { ...sv, ...lv };
          if (JSON.stringify(merged) !== JSON.stringify(lv)) { writeLocal(key, { __raw: JSON.stringify(merged) }); changedLocal = true; }
        }
      }
    }
    const now = readLocal(key); if (now == null) return false;
    const p = await fetch('/api/v1/user-state', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value: now, baseVersion: gj.found ? Number(gj.version) : null, device }), signal: AbortSignal.timeout(20_000) });
    if (!p.ok) return false;
    const pj = await p.json();
    if (!pj.ok) return false;
    meta[key] = { hash: localHashOf(now)!, version: Number(pj.version) };
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    rememberBase(key, now);
    localStorage.setItem(CONFLICT_PAUSED_PREFIX + key, '0');
    if (changedLocal) window.dispatchEvent(new CustomEvent('mc:vault:restored', { detail: { keys: [key] } }));
    return true;
  } catch { return false; }
}

/** Explicit resolution from the conflict notice; every server write remains version checked. */
export async function resolveVaultConflict(key: string, choice: 'local' | 'server'): Promise<void> {
  if (!(USER_STATE_KEYS_CLIENT as readonly string[]).includes(key)) throw new Error('Unknown saved-data key');
  const local = readLocal(key); const hash = localHashOf(local);
  const response = await fetch(`/api/v1/user-state?key=${encodeURIComponent(key)}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error('Could not read the saved copy');
  const server = await response.json();
  if (!server.ok || !server.found) throw new Error('Saved copy is unavailable');
  if (localHashOf(readLocal(key)) !== hash) throw new Error('Your local copy changed; try again');
  let version = Number(server.version);
  if (choice === 'local') {
    if (local == null) throw new Error('Local copy is unavailable');
    const put = await fetch('/api/v1/user-state', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value: local, baseVersion: version, device: localStorage.getItem(DEVICE_KEY) }), signal: AbortSignal.timeout(20_000) });
    if (!put.ok) throw new Error(put.status === 409 ? 'The saved copy changed again; try again' : 'Save was not confirmed');
    const saved = await put.json();
    if (!saved.ok) throw new Error('Save was not confirmed');
    version = Number(saved.version);
  } else {
    localStorage.setItem(`mc:vault:conflict:${key}`, JSON.stringify({ at: new Date().toISOString(), value: local }));
    writeLocal(key, server.value);
  }
  let meta: Record<string, any>;
  try { meta = JSON.parse(localStorage.getItem(META_KEY) || '{}') || {}; } catch { meta = {}; }
  // A newer local edit during PUT must still be detected by the next sync.
  meta[key] = { hash: choice === 'local' ? hash : localHashOf(readLocal(key)), version };
  localStorage.setItem(META_KEY, JSON.stringify(meta));
  rememberBase(key, choice === 'local' ? local : readLocal(key));
  // Only a successful explicit resolution lifts the write block.
  localStorage.setItem(CONFLICT_PAUSED_PREFIX + key, '0');
  window.dispatchEvent(new CustomEvent('mc:vault:restored', { detail: { keys: [key] } }));
}

/** Starts the background sync (idempotent). Returns a stop function. */
export function startVaultSync(intervalMs = 60_000): () => void {
  if (typeof window === 'undefined') return () => {};
  const w = window as any;
  if (w.__mcVault) return w.__mcVault;
  const tick = () => { void syncVaultOnce(); };
  const first = setTimeout(tick, 4_000);
  // zzz1198 (cost audit item 7): a hidden tab does not poll — it syncs once as it is hidden (pending edits are saved) and
  // once when it is shown again (picks up other devices). A tab can only be edited while visible, so nothing is missed.
  const iv = setInterval(() => { if (document.visibilityState !== 'hidden') tick(); }, intervalMs);
  const onHide = () => { tick(); };
  document.addEventListener('visibilitychange', onHide);
  const stop = () => { clearTimeout(first); clearInterval(iv); document.removeEventListener('visibilitychange', onHide); w.__mcVault = null; };
  w.__mcVault = stop;
  return stop;
}

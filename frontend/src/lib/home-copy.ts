// zzz1428 — the copy of Home kept on THIS device (offline page, past days). IndexedDB `mc-home-copy`: store `days` holds one record a
// day (90 kept), each encrypted with AES-GCM; store `keys` holds the key, made here and marked "not extractable" (no script can read
// its bytes). What that protects: the raw browser files on disk. It does NOT protect against someone using this browser profile.
// Signing out deletes the whole database. public/offline.html reads the same database with its own small copy of `open` + `decrypt`.
import { isHomeState, type HomeState } from './home-state';
export const COPY_DB = 'mc-home-copy', COPY_KEEP = 90, COPY_OFF = 'mc:home-copy:off:v1', COPY_EVENT = 'mc:home-copy:updated';
const ok = () => typeof indexedDB !== 'undefined' && typeof crypto !== 'undefined' && !!crypto.subtle;
export const copyOn = (): boolean => { try { return localStorage.getItem(COPY_OFF) !== '1'; } catch { return true; } };

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(COPY_DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('keys'); r.result.createObjectStore('days'); };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };   // lets a sign-out in another tab delete it
    r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
  });
}
const ask = <T>(r: IDBRequest<T>): Promise<T> => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function keyOf(db: IDBDatabase, make: boolean): Promise<CryptoKey | null> {
  const k = await ask(db.transaction('keys').objectStore('keys').get('k')); if (k || !make) return (k as CryptoKey) ?? null;
  const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  // two tabs may get here together: `add` fails for the second, which then uses the first one's key
  await ask(db.transaction('keys', 'readwrite').objectStore('keys').add(fresh, 'k')).catch(() => null);
  return (await ask(db.transaction('keys').objectStore('keys').get('k'))) as CryptoKey;
}
export async function saveCopy(s: HomeState): Promise<boolean> {
  if (!ok() || !copyOn()) return false;
  const db = await open();
  try {
    const key = await keyOf(db, true); if (!key) return false;
    const iv = crypto.getRandomValues(new Uint8Array(12)), data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(s)));
    if (!copyOn()) return false;
    const st = db.transaction('days', 'readwrite').objectStore('days'); await ask(st.put({ iv, data }, s.day));
    const keys = (await ask(db.transaction('days').objectStore('days').getAllKeys())).map(String).sort();
    if (keys.length > COPY_KEEP) { const del = db.transaction('days', 'readwrite').objectStore('days'); await Promise.all(keys.slice(0, keys.length - COPY_KEEP).map((k) => ask(del.delete(k)))); }
  } finally { db.close(); }
  window.dispatchEvent(new CustomEvent(COPY_EVENT)); return true;
}
/** Every readable day, oldest first; `last` = only the newest one. */
export async function readCopy(last = false): Promise<HomeState[]> {
  if (!ok()) return [];
  const db = await open();
  try {
    const key = await keyOf(db, false); if (!key) return [];
    let days = (await ask(db.transaction('days').objectStore('days').getAllKeys())).map(String).sort(); if (last) days = days.slice(-1);
    const out: HomeState[] = [];
    for (const d of days) { try { const r: any = await ask(db.transaction('days').objectStore('days').get(d)); const s = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv }, key, r.data))); if (isHomeState(s)) out.push(s); } catch { /* that day is unreadable */ } }
    return out;
  } finally { db.close(); }
}
/** Deletes every kept day and the key. */
export function clearCopy(): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise((res) => { const r = indexedDB.deleteDatabase(COPY_DB); const done = () => { try { window.dispatchEvent(new CustomEvent(COPY_EVENT)); } catch { /* */ } res(); }; r.onsuccess = done; r.onerror = done; r.onblocked = () => setTimeout(done, 1500); });
}
export async function setCopyOn(on: boolean): Promise<void> { try { if (on) localStorage.removeItem(COPY_OFF); else localStorage.setItem(COPY_OFF, '1'); } catch { /* */ } if (!on) await clearCopy(); }

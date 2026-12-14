// zzz1382 — the Zerodha (Kite) login survives a restart. Before, the session lived only in the web process's memory, so every
// deploy or restart (several a day) dropped it and the owner had to log in again although Zerodha's own token was still valid
// until 06:00 IST. Now the session is kept ENCRYPTED (AES-256-GCM, key = SHA-256 of KITE_API_SECRET + CRON_SECRET — never stored)
// in the key-value store until it expires, deleted when the sync stops, and picked up again when the server starts.
// Pure helpers (seal / open) are tested; the store calls are best-effort.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const KITE_SESSION_KEY = 'zerodha:auto-session:v1';
export interface StoredKiteSession {
  owner: string; alias: string; accountHash: string; expires: number; revision: number;
  credentials: { apiKey: string; accessToken: string; expectedUserId: string };
}

function keyFrom(env: Record<string, string | undefined>): Buffer | null {
  const a = env.KITE_API_SECRET || '', b = env.CRON_SECRET || '';
  if (!a && !b) return null;
  return createHash('sha256').update(`kite-session:v1:${a}:${b}`).digest();
}

export function sealSession(s: StoredKiteSession, env: Record<string, string | undefined> = process.env): string | null {
  const key = keyFrom(env);
  if (!key) return null;
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(s), 'utf8'), c.final()]);
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${body.toString('base64')}`;
}

export function openSession(sealed: unknown, env: Record<string, string | undefined> = process.env, now = Date.now()): StoredKiteSession | null {
  if (typeof sealed !== 'string' || !sealed.startsWith('v1.')) return null;
  const key = keyFrom(env);
  if (!key) return null;
  try {
    const [, iv, tag, body] = sealed.split('.');
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    const s = JSON.parse(Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8')) as StoredKiteSession;
    if (!s?.credentials?.accessToken || !(Number(s.expires) > now)) return null;
    return s;
  } catch { return null; }
}

export async function saveKiteSession(s: StoredKiteSession): Promise<void> {
  const sealed = sealSession(s);
  if (!sealed) return;
  const ttl = Math.floor((s.expires - Date.now()) / 1000);
  if (ttl <= 60) return;
  try { const { kvSet } = await import('./kv'); await kvSet(KITE_SESSION_KEY, sealed, ttl); } catch { /* best-effort: the session still works until restart */ }
}
export async function loadKiteSession(): Promise<StoredKiteSession | null> {
  try { const { kvGet } = await import('./kv'); return openSession(await kvGet<string>(KITE_SESSION_KEY)); } catch { return null; }
}
export async function clearKiteSession(): Promise<void> {
  try { const { kvDel } = await import('./kv'); await kvDel(KITE_SESSION_KEY); } catch { /* expires by itself */ }
}

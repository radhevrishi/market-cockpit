// zzz1485 — small rules behind moving through the portal: keys in lists, back to the same spot, the next company of a list,
// files dropped anywhere, going on where you stopped. Pure parts first; the browser stores at the end.
import { tickerFromHref } from './desktop-keys';
import { hubFor } from './nav-hubs';
export interface Co { t: string; m: 'IN' | 'US' | null }

/** The company a link opens, with its market where the link or the page says it. */
export function companyOf(href: string, page = '/'): Co | null {
  const t = tickerFromHref(href); if (!t) return null;
  const u = new URL(href, 'https://x.invalid'), raw = (u.searchParams.get('symbol') || u.searchParams.get('ticker') || '').toUpperCase(), mk = (u.searchParams.get('market') || u.searchParams.get('m') || '').toUpperCase();
  const m = /^US/.test(mk) || /^(US|NASDAQ|NYSE|AMEX):/.test(raw) ? 'US' : /^IN/.test(mk) || /^(IN|NSE|BSE):/.test(raw) || /\.(NS|BO)$/.test(raw) || /^\d{6}$/.test(t) ? 'IN' : /[?&]market=US|\/us-|conviction-beats-us/i.test(page) ? 'US' : null;
  return { t, m };
}
export const sameCo = (a: Co, b: Co) => a.t === b.t && (!a.m || !b.m || a.m === b.m);

/** Pages with their own keys, or where a renewed page would cost work. */
export const ownKeys = (path: string, search = ''): boolean => /^\/(charts|command-center)\b/.test(path) || (path === '/screeners' && /view=pine/.test(search)) || /^\/pine/.test(path) || (/^\/guidance(-upgrades)?$/.test(path) && !/ws=(?!board)/.test(search));
export const keepsWork = (path: string): boolean => /^\/(charts|command-center|settings|concall-intel|earnings-analysis|valuation)\b/.test(path);

/** 1 = next, -1 = previous, or the job of the key. */
export type ListKey = 1 | -1 | 'open' | 'chart' | 'watch' | 'reject' | 'alert';
export const listKey = (e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): ListKey | null =>
  e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ? null : ({ j: 1, k: -1, Enter: 'open', c: 'chart', w: 'watch', r: 'reject', a: 'alert' } as Record<string, ListKey>)[e.key.length === 1 ? e.key.toLowerCase() : e.key] ?? null;

export interface KeptList { from: string; href: string; items: Co[]; at: number }
export function around(l: KeptList | null, c: Co): { i: number; n: number; prev: Co | null; next: Co | null } | null {
  const i = l ? l.items.findIndex((x) => sameCo(x, c)) : -1; if (!l || i < 0 || l.items.length < 2) return null;
  return { i: i + 1, n: l.items.length, prev: l.items[i - 1] ?? null, next: l.items[i + 1] ?? null };
}

/** What a dropped file is, by its name and its first lines. */
export function dropKind(name: string, head: string): 'ibkr' | 'zerodha' | null {
  const h = head.replace(/^\uFEFF/, '').slice(0, 4000);
  if (/^"?Statement"?,"?Header"?,/i.test(h) || (/interactive brokers/i.test(h) && /^"?(Open Positions|Trades|Cash Report)"?,/im.test(h))) return 'ibkr';
  if (/\.csv$/i.test(name) && /symbol/i.test(h) && /trade[_ ]?date/i.test(h) && /trade[_ ]?id/i.test(h)) return 'zerodha';
  return /\.xlsx?$/i.test(name) && /tradebook/i.test(name) ? 'zerodha' : null;
}
export const DROP_HREF = { ibkr: '/us-portfolio-book?tab=manage', zerodha: '/portfolio?tab=tradebook' } as const;

/** Ask once more? Only for a read of our own that the network or a restarting server cut off. */
export const askAgain = (method: string, url: string, origin: string, status: number | 'network'): boolean => {
  if (method.toUpperCase() !== 'GET') return false; let u: URL; try { u = new URL(url, origin); } catch { return false; }
  return u.origin === origin && u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/auth') && (status === 'network' || status === 502 || status === 503 || status === 504);
};

export function pageName(path: string, search = ''): string {
  if (path === '/') return 'Home';
  const c = path === '/stock-sheet' ? tickerFromHref(`${path}?${search.replace(/^\?/, '')}`) : null; if (c) return `the company page of ${c}`;
  return hubFor(path, search)?.tab.label.replace(/^[^\p{L}\p{N}]+/u, '') || path.slice(1).replace(/[-/]/g, ' ');
}
export const PLACE_KEY = 'mc:last-place:v1';
export interface Place { href: string; name: string; at: number; dev: string }
/** The page another device was on, in the last 12 hours. */
export const continueAt = (p: Place | null, dev: string, now: number): Place | null => (p && typeof p.href === 'string' && /^\/(?!\/)/.test(p.href) && p.href !== '/' && p.dev !== dev && now - p.at < 12 * 3_600_000 && now >= p.at - 60_000 ? p : null);

// ── browser stores ─────────────────────────────────────────────────────────
const read = <T,>(s: 'localStorage' | 'sessionStorage', k: string): T | null => { try { return JSON.parse(window[s].getItem(k) || 'null') as T | null; } catch { return null; } };
const write = (s: 'localStorage' | 'sessionStorage', k: string, v: unknown) => { try { window[s].setItem(k, JSON.stringify(v)); } catch { /* not kept */ } };
export const keptList = () => read<KeptList>('sessionStorage', 'mc:list:v1');
export const keepList = (l: KeptList) => write('sessionStorage', 'mc:list:v1', l);
export const readPlace = () => read<Place>('localStorage', PLACE_KEY);
export const writePlace = (p: Place) => write('localStorage', PLACE_KEY, p);
export function deviceId(): string { let d = read<string>('localStorage', 'mc:device:v1'); if (typeof d !== 'string') { d = Math.random().toString(36).slice(2, 10); write('localStorage', 'mc:device:v1', d); } return d; }
const RECENT = 'mc:recent-companies:v1';
export const recentCompanies = (): Co[] => { const v = read<Co[]>('localStorage', RECENT); return Array.isArray(v) ? v.filter((x) => typeof x?.t === 'string') : []; };
export const seenCompany = (c: Co) => write('localStorage', RECENT, [c, ...recentCompanies().filter((x) => !sameCo(x, c))].slice(0, 12));

let dropped: { kind: 'ibkr' | 'zerodha'; files: File[] } | null = null;
export const DROP_EVENT = 'mc:file-drop';
export const giveDrop = (d: NonNullable<typeof dropped>) => { dropped = d; window.dispatchEvent(new Event(DROP_EVENT)); };
/** The page that reads this kind takes the files (once). */
export function takeDrop(kind: 'ibkr' | 'zerodha'): File[] | null { if (dropped?.kind !== kind) return null; const f = dropped.files; dropped = null; return f; }

/** Text typed on this page and not sent yet: the page is not renewed under his hands. */
const typed = new Set<HTMLElement>();
export const noteTyping = (el: EventTarget | null) => { if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button'].includes(el.type)) || (el instanceof HTMLElement && el.isContentEditable)) typed.add(el); };
export const hasTyping = () => { for (const e of typed) { if (!e.isConnected || !(e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement ? e.value : e.textContent)) typed.delete(e); } return typed.size > 0 || !!document.querySelector('dialog[open],[role="dialog"]'); };
export const RENEW_EVENT = 'mc:page-renew';

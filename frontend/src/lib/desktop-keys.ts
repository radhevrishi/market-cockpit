// zzz1379 — Mac desktop app: keyboard shortcuts (pure). The portal installs as an app (Safari "Add to Dock" or Chrome "Install
// page as app"); in that window ⌘1–7 open the seven hubs, ⌘0 Home, ⌘[ / ⌘] back / forward, ⌘K search (GlobalSearch), ? this
// list. In an ordinary browser tab ⌘1–9 belong to the browser (switch tabs), so there the hubs are on ⌥1–7 instead.
import { HUBS } from './nav-hubs';

export interface KeyLike { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }
export type DeskAction = { kind: 'go'; href: string; label: string } | { kind: 'back' } | { kind: 'forward' } | { kind: 'help' } | { kind: 'note' } | { kind: 'glance' } | null;

const digitOf = (e: KeyLike): number | null => {
  const m = /^Digit([0-9])$/.exec(e.code || '');
  if (m) return Number(m[1]);
  return /^[0-9]$/.test(e.key) ? Number(e.key) : null;
};

export function deskShortcut(e: KeyLike, opts: { mac: boolean; standalone: boolean; typing: boolean }): DeskAction {
  const cmd = opts.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const d = digitOf(e);
  // hubs: ⌘digit in the app window, ⌥digit in a browser tab
  const hubMod = opts.standalone ? cmd && !e.altKey && !e.shiftKey : e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey;
  if (hubMod && d != null) {
    if (d === 0) return { kind: 'go', href: '/', label: 'Home' };
    const h = HUBS[d - 1];
    return h ? { kind: 'go', href: h.home, label: `${h.icon} ${h.label}` } : null;
  }
  if (opts.standalone && cmd && !e.altKey && !e.shiftKey) {
    if (e.key === '[') return { kind: 'back' };
    if (e.key === ']') return { kind: 'forward' };
  }
  if (!opts.typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.key === '?') return { kind: 'help' };
    if (!e.shiftKey && e.key.toLowerCase() === 'n') return { kind: 'note' };     // zzz1428
    if (!e.shiftKey && e.key.toLowerCase() === 'g') return { kind: 'glance' };
  }
  return null;
}

/** zzz1428 — the company a link points to, so that dragging it drops the ticker instead of a long address. */
export function tickerFromHref(href: string): string | null {
  let u: URL; try { u = new URL(href, 'https://x.invalid'); } catch { return null; }
  const q = u.searchParams.get('symbol') || u.searchParams.get('ticker') || u.searchParams.get('s') || '';
  const m = /^\/(?:stock-sheet|company|stock)\/([^/]+)$/.exec(u.pathname);
  let t = q; if (!t && m) { try { t = decodeURIComponent(m[1]); } catch { return null; } }
  t = t.toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX|IN|US):/, '').replace(/\.(NS|BO)$/, '');
  return /^[A-Z0-9][A-Z0-9&.\-]{0,19}$/.test(t) ? t : null;
}

/** The list shown by "?" — what each key does in this window. */
export function shortcutList(opts: { mac: boolean; standalone: boolean }): Array<[string, string]> {
  const c = opts.mac ? '⌘' : 'Ctrl+';
  const hub = opts.standalone ? c : opts.mac ? '⌥' : 'Alt+';
  return [
    ...HUBS.map((h, i) => [`${hub}${i + 1}`, `${h.icon} ${h.label}`] as [string, string]),
    [`${hub}0`, '🏠 Home'],
    [`${c}K`, 'Search a company or page'],
    ...(opts.standalone ? [[`${c}[`, 'Back'], [`${c}]`, 'Forward'], [`${c}R`, 'Reload']] as Array<[string, string]> : []),
    ['N', 'Quick note on a company'],
    ['G', 'Glance window (euro total, top action)'],
    ['J / K', 'Next / previous company in a list (and on the company page)'],
    ['Enter', 'Open the marked company'],
    ['C  W  R  A', 'Marked company: chart, watchlist, reject, price alert'],
    ['?', 'Show this list'],
  ];
}

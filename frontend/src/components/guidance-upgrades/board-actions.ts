'use client';
// zzz1429 — one-click actions of the Raise board. Each one uses the site's own store, so the result shows up on the page that owns it.
import { CHART_WATCHLISTS_KEY, activeList, addItem, findItem, itemKey, sanitizeStore, updateList } from '@/lib/chart-watchlist';
import { createAlertApi } from '@/lib/alerts/client';
import { quickNoteInput } from '@/lib/quick-note';
import { readDecisions, setDecision } from '@/lib/decisions';
import { changeText } from '@/lib/guidance-board/view';
import type { GbRow } from '@/lib/guidance-board/types';

type Done = { ok: boolean; text: string };
export function addToWatchlist(r: GbRow): Done {
  try {
    const raw = localStorage.getItem(CHART_WATCHLISTS_KEY); if (!raw) return { ok: false, text: 'Open the Chart page once first, so that a watchlist exists.' };
    const s = sanitizeStore(JSON.parse(raw)), l = activeList(s), it = { m: r.m, t: r.t };
    if (findItem(l, itemKey(it))) return { ok: true, text: `Already on “${l.name}”` };
    const val = JSON.stringify(updateList(s, l.id, (x) => addItem(x, null, it)));
    localStorage.setItem(CHART_WATCHLISTS_KEY, val);
    window.dispatchEvent(new StorageEvent('storage', { key: CHART_WATCHLISTS_KEY, newValue: val }));
    return { ok: true, text: `Added to “${l.name}”` };
  } catch { return { ok: false, text: 'Not added: this browser blocks storage.' }; }
}
export async function alertBelow(r: GbRow): Promise<Done> {
  if (!r.px) return { ok: false, text: 'No price for this company.' };
  const cur = r.m === 'IN' ? '₹' : '$', v = r.px.pre;
  if (r.px.last <= v) return { ok: false, text: `The price is already under ${cur}${v}.` };
  const s = await createAlertApi({ name: `${r.t}: raise taken back`, target: { kind: 'ticker', id: `${r.m}:${r.t}`, label: r.t }, conditions: [{ type: 'price_cross_down', value: v }], interval: 'D', trigger: 'once', session: 'regular', expiresAt: null, message: `${r.t} is back under the price before its guidance raise of ${r.d} (${cur}${v}).`, notify: { app: true, toast: true, browser: true, telegram: true, email: false, push: true } });
  return s.ok ? { ok: true, text: `Alert set under ${cur}${v}` } : { ok: false, text: s.error || 'Not saved' };
}
export function saveNote(r: GbRow): Done {
  try {
    const x = quickNoteInput(readDecisions(), r.t, r.m, `Guidance ${r.k === 'CUT' ? 'cut' : 'raise'} ${r.d}: ${changeText(r)}. ${r.stop[0] ?? ''}`.trim());
    if ('error' in x) return { ok: false, text: x.error ?? 'Not saved' };
    setDecision(x.input); return { ok: true, text: 'Saved in the Decision Logbook' };
  } catch { return { ok: false, text: 'Not saved: this browser blocks storage.' }; }
}

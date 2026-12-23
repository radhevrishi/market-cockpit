// zzz1456 — the Conviction Beats list as other pages need it: the same companies, the same rules and the same order as the Conviction Beats
// page, straight from the server's list (/api/v1/results-book?view=conviction). Nothing has to be opened first, nothing depends on this browser.
// Before this, Command Center, Home and the Action Cockpit judged stored entries that lack debt, free float and trend; a missing figure passes.
import type { BookMarket, BookTier, Phase } from './results-book';

export interface Pick { t: string; c: string; tier: BookTier; d: string; ph: Phase; pts: number; mc?: number; ok?: 'unknown' }
export interface PicksAnswer { ok: true; market: BookMarket; at: string; rows: Pick[] }

/** Smallest company shown by default: ₹ crore / $ million. The Conviction Beats page opens with the same line. */
export const PICKS_MIN_CAP: Record<BookMarket, number> = { IN: 500, US: 300 };
const ORDER: Phase[] = ['READY', 'HOLD', 'WAIT', 'EXT', 'FADE'];
export const isLate = (p: { ph: Phase }) => p.ph === 'EXT' || p.ph === 'FADE';

/** Top grades that meet the criteria (or miss none we know of), in the page's order: status first, then points. */
export function picksFrom(rows: ReadonlyArray<{ t: string; c: string; fd: string; tier: BookTier; ph: Phase; pts: number; mc?: number | null; ok?: 'pass' | 'fail' | 'unknown' | null }>): Pick[] {
  return rows.filter((r) => (r.tier === 'BLOCKBUSTER' || r.tier === 'STRONG') && r.ok !== 'fail')
    .map((r) => ({ t: r.t, c: r.c, tier: r.tier, d: r.fd, ph: r.ph, pts: r.pts, ...(r.mc != null ? { mc: r.mc } : {}), ...(r.ok === 'pass' ? {} : { ok: 'unknown' as const }) }))
    .sort((a, b) => ORDER.indexOf(a.ph) - ORDER.indexOf(b.ph) || b.pts - a.pts || a.t.localeCompare(b.t));
}
export const bigEnough = (m: BookMarket, p: { mc?: number }) => (p.mc ?? 0) >= PICKS_MIN_CAP[m];

const KEEP_MS = 60_000;
const shared: Partial<Record<BookMarket, { at: number; p: Promise<PicksAnswer | null> }>> = {};
async function read(m: BookMarket): Promise<PicksAnswer | null> {
  for (let k = 0; k < 2; k++) {
    try {
      const r = await fetch(`/api/v1/results-book?view=conviction&market=${m}`, { signal: AbortSignal.timeout(k ? 30_000 : 12_000) });
      const j = r.ok ? await r.json() : null;
      if (j?.ok && Array.isArray(j.rows)) return j;
    } catch { /* asked once more */ }
    if (!k) await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}
/** One read a minute for the whole tab; a failed read is not kept. null = the server could not answer. */
export function fetchPicks(m: BookMarket): Promise<PicksAnswer | null> {
  const old = shared[m];
  if (old && Date.now() - old.at < KEEP_MS) return old.p;
  const p = read(m).then((j) => { if (!j && shared[m]?.p === p) delete shared[m]; return j && { ...j, rows: j.rows.filter((x) => bigEnough(m, x)) }; });
  shared[m] = { at: Date.now(), p };
  return p;
}

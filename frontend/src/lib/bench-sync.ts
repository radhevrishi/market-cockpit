// zzz1455 — this browser's copy of Conviction Beats follows the server list by itself, on every page of the site.
//
// About 45 pages and parts read the copy in this browser (home chips, screeners, book watch …). It used to be filled only by opening
// Earnings Opportunities date by date, or by a 45-day walk on the Conviction Beats tab. Now one small request (a 304 when nothing
// changed) every 10 minutes and whenever the site comes back into view brings the whole season: new names in, new grades over old
// ones, names that no longer have a top grade out. Names removed by hand (×) stay out until their next result.
import type { ConvictionEntry } from './conviction-beats';

type Entry = { ticker: string; filing_date?: string | null; tier?: string; quarter?: any; fiscal_year?: any; added_at?: string; [k: string]: any };
export interface Reconciled<E> { map: Record<string, E>; added: number; regraded: number; removed: string[]; changed: boolean }

const day = (v: unknown) => String(v || '').slice(0, 10);
/** Filings removed by hand. Twenty or more taken off in the same few seconds is "Clear all" / "Rebuild", not a decision on each name. */
export function handRemoved(bin: ReadonlyArray<any>): Set<string> {
  const at = new Map<number, number>(), slot = (e: any) => Math.floor((Date.parse(e?.removed_at) || 0) / 10_000);
  for (const e of bin) at.set(slot(e), (at.get(slot(e)) || 0) + 1);
  const out = new Set<string>();
  for (const e of bin) if ((at.get(slot(e)) || 0) < 20 && e?.ticker) out.add(`${String(e.ticker).toUpperCase()}|${day(e.filing_date)}`);
  return out;
}

/** Pure: the browser's map brought in line with the server's list. `from` = first day the server list covers; `complete` = names missing there have left. */
export function reconcileBench<E extends Entry>(mapIn: Record<string, E>, server: readonly E[], o: { bin: ReadonlyArray<any>; from: string; complete: boolean; now: string }): Reconciled<E> {
  const map = { ...mapIn }, gone = handRemoved(o.bin), on = new Set<string>(), removed: string[] = [];
  let added = 0, regraded = 0, changed = false;
  for (const s of server) {
    const t = String(s.ticker || '').toUpperCase();
    if (!t) continue;
    on.add(t);
    if (gone.has(`${t}|${day(s.filing_date)}`)) continue;
    const cur = map[t];
    if (!cur) { map[t] = { ...s, ticker: t, added_at: o.now }; added++; changed = true; continue; }
    if (day(cur.filing_date) > day(s.filing_date)) continue;                      // this browser already has a newer filing
    const same = day(cur.filing_date) === day(s.filing_date) || (cur.quarter && cur.quarter === s.quarter && cur.fiscal_year === s.fiscal_year);
    if (!same && cur.quarter && cur.fiscal_year && !map[`${t}@${cur.quarter}-${cur.fiscal_year}`]) map[`${t}@${cur.quarter}-${cur.fiscal_year}`] = cur;   // the older quarter stays as history
    const next: any = same ? { ...cur } : { added_at: cur.added_at };
    for (const [k, v] of Object.entries(s)) if (v != null && k !== 'added_at') next[k] = v;
    next.ticker = t; delete next._not_on_server; delete next._tier_now; delete next.now_tier;
    if (cur.tier !== s.tier || !same) regraded++;
    if (JSON.stringify(next) !== JSON.stringify(cur)) { map[t] = next; changed = true; }
  }
  if (o.complete) for (const [k, e] of Object.entries(map)) {
    if (k.includes('@') || on.has(k) || day(e.filing_date) < o.from) continue;     // history and results from before the list: kept
    delete map[k]; removed.push(k); changed = true;
  }
  return { map, added, regraded, removed, changed };
}

const EVERY_MS = 10 * 60_000, RELEASED = 'mc:cb:since-released:v1';
const last: Record<string, number> = {}, seen: Record<string, string> = {};
const running: Partial<Record<'IN' | 'US', Promise<Reconciled<any> | null>>> = {};
/** One market now; a read under way is shared. Quiet: a failed read changes nothing. */
export function syncBench(market: 'IN' | 'US', force = false): Promise<Reconciled<any> | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (running[market]) return running[market]!;
  if (!force && Date.now() - (last[market] || 0) < EVERY_MS - 5_000) return Promise.resolve(null);
  last[market] = Date.now();
  const p = syncNow(market, force).finally(() => { delete running[market]; });
  running[market] = p;
  return p;
}
/** Both copies are current, or the time is up: for a page that reads them once while it opens. */
export function benchCurrent(maxMs = 6_000): Promise<void> {
  return Promise.race([Promise.all([syncBench('IN'), syncBench('US')]).then(() => undefined), new Promise<void>((r) => setTimeout(r, maxMs))]);
}
async function syncNow(market: 'IN' | 'US', force: boolean): Promise<Reconciled<any> | null> {
  try {
    const r = await fetch(`/api/v1/results-book?view=bench&market=${market}`, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) });
    const j = r.ok ? await r.json() : null;
    if (!Array.isArray(j?.entries) || j.entries.length < 20) return null;
    if (!force && seen[market] === j.updatedAt) return null;
    const o = { from: String(j.from), complete: j.complete === true, now: new Date().toISOString() };
    let out: Reconciled<any>;
    if (market === 'IN') {
      const m = await import('./conviction-beats'), { serverBenchToCbEntries } = await import('./conviction-filter-india');
      // The start date came with the "Clear all / Rebuild" buttons, which existed because the list could not renew itself. It is lifted
      // once (it hid most of the season); setting one again on the page is respected.
      if (!localStorage.getItem(RELEASED)) { if (m.getBenchSince()) m.setBenchSince(null); localStorage.setItem(RELEASED, o.now); }
      const since = m.getBenchSince(), list = serverBenchToCbEntries(j.entries).filter((e) => !since || day(e.filing_date) >= since);
      out = reconcileBench<ConvictionEntry & Entry>(m.readConvictionBeats() as any, list as any, { ...o, bin: m.readConvictionBin() });
      if (out.changed) m.storeConvictionMap(out.map as any);
    } else {
      const m = await import('./conviction-beats-us');
      await m.hydrateUsConviction();
      out = reconcileBench<any>(m.readUsConviction() as any, j.entries, { ...o, bin: m.readUsConvictionBin() });
      if (out.changed) m.storeUsConvictionMap(out.map as any);
    }
    seen[market] = j.updatedAt;
    return out;
  } catch { last[market] = Date.now() - EVERY_MS + 60_000; return null; }   // try again in a minute
}
/** Keeps both copies current while the site is open. Returns the stop function. */
export function startBenchSync(): () => void {
  const go = () => { if (document.visibilityState === 'visible') void syncBench('IN').then(() => syncBench('US')); };
  const first = setTimeout(go, 4_000), timer = setInterval(go, 60_000);
  document.addEventListener('visibilitychange', go);
  return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener('visibilitychange', go); };
}

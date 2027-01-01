'use client';
// zzz1308 — keeps the Technicals rows in this browser (mb_tech_rows_usa_v1 / mb_tech_rows_ind_v1) up to date on EVERY page,
// not only when the Technicals tab is opened. Many pages read these rows (Entry Desk, Cockpit, Theme Rotation, alerts, engines),
// and they were frozen at the first pull. Pulls when the server has a newer build or when rows are from before the fix.
import { TV_MANIFEST_URL, tvFileUrl } from '@/lib/screener-data-loader';
import { whenIdle, visibleInterval } from '@/lib/shell-fetch';
import type { USARow } from '@/lib/multibagger-usa-scoring';
import { mergeServerPull, tagRows } from './tech-merge';

const LAST_KEY = 'mb_tech_last_pulled_sync_v1';
const KEYS = { usa: 'mb_tech_rows_usa_v1', ind: 'mb_tech_rows_ind_v1' } as const;
function backgroundRead(url: string) {
  // Revalidate public snapshots by ETag. Personal exports are no-store on
  // the server. Never allow one stalled transfer to pin the refresh lock.
  return fetch(url, { cache: 'no-cache', priority: 'low', signal: AbortSignal.timeout(30_000) });
}

let running = false;

const read = (k: string): any[] => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };

export async function refreshTechRowsIfStale(): Promise<'pulled' | 'fresh' | 'failed'> {
  if (running || typeof window === 'undefined') return 'fresh';
  // zzz1343 — at most one manifest check every 10 minutes per browser (it ran on every page load, up to 2.5 s server time each)
  const CHECK_KEY = 'mb_tech_last_check_v1';
  try { const lc = Number(localStorage.getItem(CHECK_KEY) || 0); if (Date.now() - lc < 10 * 60_000) return 'fresh'; localStorage.setItem(CHECK_KEY, String(Date.now())); } catch { /* storage blocked */ }
  running = true;
  try {
    const manifest = await backgroundRead(TV_MANIFEST_URL).then((r) => (r.ok ? r.json() : null));
    const sync: string | undefined = manifest?.lastSync;
    if (!sync) return 'failed';
    const last = localStorage.getItem(LAST_KEY);
    // the "rows from before the fix" scan parses both big saved lists — done until it once finds none, then remembered
    const FROZEN_OK = 'mb_tech_rows_tagged_v1';
    const frozen = localStorage.getItem(FROZEN_OK) === '1' ? false : [...read(KEYS.usa), ...read(KEYS.ind)].some((r) => !r?._src);
    if (!frozen) { try { localStorage.setItem(FROZEN_OK, '1'); } catch { /* ignore */ } }
    if (!frozen && last && Date.parse(sync) <= Date.parse(last)) return 'fresh';
    const files: { name: string }[] = (manifest.files || []).filter((f: any) => f.ok);
    if (!files.length || manifest.fail > 0) return 'failed';
    const { collectTechCsv } = await import('./tech-csv');
    const usa: USARow[] = [], ind: USARow[] = [];
    // Reserve capacity for interactive work. Keep manifest order because
    // mergeServerPull picks the first row for symbols in multiple screens.
    for (let i = 0; i < files.length; i += 2) {
      // A failed request must not release the two-read limit while its
      // sibling is still downloading and a new refresh can already start.
      const pair = await Promise.allSettled(files.slice(i, i + 2).map(async f => {
        const response = await backgroundRead(tvFileUrl(f.name));
        if (!response.ok) throw Error('Screener file unavailable');
        return response.text();
      }));
      for (const csv of pair) {
        if (csv.status === 'rejected') return 'failed';
        await collectTechCsv(csv.value, { usa, ind });
      }
    }
    // A newer manual pull in this tab or another tab wins. Never replace
    // saved rows with a partial response or mark failed work as complete.
    const current = localStorage.getItem(LAST_KEY);
    if (current && Date.parse(current) > Date.parse(sync)) return 'fresh';
    if (!usa.length && !ind.length) return 'failed';   // never wipe the kept rows on an empty answer
    if (usa.length) localStorage.setItem(KEYS.usa, JSON.stringify(mergeServerPull(read(KEYS.usa), tagRows(usa, 'server', sync)).rows));
    if (ind.length) localStorage.setItem(KEYS.ind, JSON.stringify(mergeServerPull(read(KEYS.ind), tagRows(ind, 'server', sync)).rows));
    localStorage.setItem(LAST_KEY, sync);
    try { window.dispatchEvent(new CustomEvent('mb-tech-updated')); } catch { /* ignore */ }
    return 'pulled';
  } catch { return 'failed'; } finally { running = false; }
}

/** Starts the refresher: once when idle, then every 20 minutes while the site is open. */
export function startTechRefresh(): () => void {
  let cancelIdle: (() => void) | undefined;
  let missedFirst = false;
  const run = () => {
    cancelIdle?.();
    cancelIdle = whenIdle(() => {
      if (document.hidden) { missedFirst = true; return; }
      void refreshTechRowsIfStale();
    });
  };
  const show = () => {
    if (!document.hidden && missedFirst) { missedFirst = false; run(); }
  };
  const first = window.setTimeout(() => {
    if (document.hidden) missedFirst = true;
    else run();
  }, 4000);
  const stop = visibleInterval(run, 20 * 60_000);
  document.addEventListener('visibilitychange', show);
  return () => {
    window.clearTimeout(first);
    stop();
    document.removeEventListener('visibilitychange', show);
    cancelIdle?.();
  };
}

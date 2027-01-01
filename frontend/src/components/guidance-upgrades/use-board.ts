'use client';
// Focus and the discovery table consume the same payload. Keep one subscription,
// one request and one timer per market, even when both workspaces are mounted.
import { useMemo, useSyncExternalStore } from 'react';
import type { GbMarket, GbPayload } from '@/lib/guidance-board/types';

const markets = ['US', 'IN'] as const;
const normalInterval = 10 * 60_000;
type Snapshot = {
  data: Partial<Record<GbMarket, GbPayload>>;
  err: Partial<Record<GbMarket, string>>;
  busy: boolean;
  checkedAt: number;
};
const initial: Snapshot = { data: {}, err: {}, busy: true, checkedAt: 0 };
let snapshot = initial;
const listeners = new Set<() => void>();
const running: Partial<Record<GbMarket, Promise<void>>> = {};
const timers: Partial<Record<GbMarket, number>> = {};
const due = { IN: 0, US: 0 }, misses = { IN: 0, US: 0 };

function publish(update: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...update };
  for (const fn of listeners) fn();
}
function schedule(m: GbMarket) {
  window.clearTimeout(timers[m]);
  if (!listeners.size || document.hidden) return;
  timers[m] = window.setTimeout(() => { if (!document.hidden) void get(m); }, Math.max(0, due[m] - Date.now()));
}
function get(m: GbMarket, force = false): Promise<void> {
  const request = running[m];
  if (request) return request;
  if (!force && due[m] > Date.now()) {
    schedule(m);
    return Promise.resolve();
  }
  window.clearTimeout(timers[m]);
  const result = (async () => {
    let transient = true;
    try {
      const r = await fetch('/api/v1/guidance-board?market=' + m.toLowerCase(), { signal: AbortSignal.timeout(45_000) });
      transient = r.status === 408 || r.status === 429 || r.status >= 500;
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok || j.market !== m || !Array.isArray(j.rows) ||
          !Number.isFinite(Date.parse(j.builtAt)) || typeof j.sourceAt !== 'string') {
        throw new Error(j?.error || 'The board could not be read.');
      }
      misses[m] = 0;
      due[m] = Date.now() + normalInterval;
      publish({ data: { ...snapshot.data, [m]: j }, err: { ...snapshot.err, [m]: undefined } });
    } catch (e) {
      // A 503 starts the server's first build. Retry only the affected market,
      // with capped backoff. Preserve any previous successful snapshot.
      const delay = transient ? Math.min(60, 10 * 2 ** Math.min(misses[m]++, 3)) : normalInterval / 1000;
      due[m] = Date.now() + delay * 1000;
      const why = e instanceof Error ? (e.name === 'TimeoutError' ? 'The server did not answer in time.' : e.message) : 'The board could not be read.';
      publish({ err: { ...snapshot.err, [m]: why + (transient ? ' Retrying automatically.' : '') } });
    }
  })().finally(() => {
    delete running[m];
    publish({ busy: !!(running.US || running.IN), checkedAt: Date.now() });
    schedule(m);
  });
  running[m] = result;
  if (!snapshot.busy) publish({ busy: true });
  return result;
}
async function read(force = false) { await Promise.all(markets.map(m => get(m, force))); }
function resume() {
  if (!document.hidden) void read();
  else for (const m of markets) window.clearTimeout(timers[m]);
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) {
    document.addEventListener('visibilitychange', resume);
    resume();
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      document.removeEventListener('visibilitychange', resume);
      for (const m of markets) window.clearTimeout(timers[m]);
    }
  };
}
export function useBoard() {
  const { data, err, busy, checkedAt } = useSyncExternalStore(subscribe, () => snapshot, () => initial);
  const packs = useMemo(() => markets.map(m => data[m]).filter((p): p is GbPayload => !!p), [data]);
  const rows = useMemo(() => packs.flatMap(p => p.rows), [packs]);
  return { packs, rows, err, busy, read, checkedAt };
}

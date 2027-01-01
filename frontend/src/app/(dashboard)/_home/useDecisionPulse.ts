'use client';
import { useSyncExternalStore } from 'react';
import { visibleUpdates } from '@/lib/visible-updates';
import type { DecisionPulse } from '@/lib/screener/decision-pulse';

type State = { p: DecisionPulse | null; failed: boolean };
const initial: State = { p: null, failed: false };
const empty = () => initial;

// The overview and the latest-session list share one request and retry
// timer per visible market. Never fetch the full Command Center on Home.
function pulse(m: 'IN' | 'US') {
  const subscribers = new Set<() => void>();
  let current = initial;
  let stop: (() => void) | undefined;
  function publish(state: State) {
    current = state;
    subscribers.forEach(fn => fn());
  }
  async function read(signal: AbortSignal) {
    try {
      const res = await fetch('/api/v1/stock-screener?view=pulse&market=' + m, {
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (signal.aborted) return false;
      if (!data.ok || data.market !== m || !(data.total > 0) || !data.session ||
        !(data.active <= data.checked && data.checked <= data.total &&
          data.above <= data.observed && data.observed <= data.total)) throw Error();
      publish({ p: data, failed: false });
      return !!data.checked;
    } catch {
      if (!signal.aborted) publish({ p: current.p, failed: true });
      return false;
    }
  }
  function subscribe(fn: () => void) {
    subscribers.add(fn);
    stop ??= visibleUpdates(read, 180_000);
    return () => {
      subscribers.delete(fn);
      if (!subscribers.size) {
        stop?.();
        stop = undefined;
        current = initial;
      }
    };
  }
  return { subscribe, snapshot: () => current };
}
const feeds = { IN: pulse('IN'), US: pulse('US') };
export function useDecisionPulse(m: 'IN' | 'US') {
  const feed = feeds[m];
  return useSyncExternalStore(feed.subscribe, feed.snapshot, empty);
}

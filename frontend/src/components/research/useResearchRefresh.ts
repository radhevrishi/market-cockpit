'use client';
import { useEffect, useRef } from 'react';

/** Existing API reads only. Never force a server rebuild or run a paid review.
 * Stagger retries after errors, stop while offline or hidden, catch up on return. */
export function useResearchRefresh(
  key: string | null,
  read: () => void,
  failed: boolean,
  busy = false,
  period = 600000,
) {
  const callback = useRef(read);
  const retry = useRef(0);
  useEffect(() => {
    callback.current = read;
  });
  useEffect(() => {
    retry.current = 0;
  }, [key]);
  useEffect(() => {
    if (!key || busy) return;
    if (!failed) retry.current = 0;
    let timer: ReturnType<typeof setTimeout>;
    const cadence = () => (failed ? Math.min(period, 45000 * 2 ** Math.min(retry.current, 4)) : period);
    let next = Date.now() + cadence();
    const check = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      if (Date.now() >= next) {
        if (failed) retry.current++;
        next = Date.now() + cadence();
        callback.current();
      }
      timer = setTimeout(check, Math.max(1, next - Date.now()));
    };
    const back = () => {
      if (failed) next = 0;
      check();
    };
    check();
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', check);
    };
  }, [key, busy, failed, period]);
}

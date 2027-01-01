/** A single read at a time, with an immediate catch-up after a hidden or offline
 * interval. Data reads only. Never replay a user's write or forced rebuild. */
export function visibleUpdates(
  read: (signal: AbortSignal) => Promise<boolean>,
  intervalMs: number,
  initial = true,
  hooks = { doc: document, win: window, time: Date.now, online: () => navigator.onLine !== false },
) {
  const { doc, win, time, online } = hooks;
  let timer: ReturnType<typeof setTimeout> | undefined,
    busy = false,
    attempt = 0;
  let next = time() + (initial ? 0 : intervalMs);
  const ctl = new AbortController();
  const check = () => {
    clearTimeout(timer);
    if (busy || ctl.signal.aborted || doc.hidden || !online()) return;
    const delay = next - time();
    if (delay > 0) {
      timer = setTimeout(check, delay);
      return;
    }
    busy = true;
    void Promise.resolve()
      .then(() => (ctl.signal.aborted ? false : read(ctl.signal)))
      .catch(() => false)
      .then((ok) => {
        busy = false;
        if (ctl.signal.aborted) return;
        attempt = ok ? 0 : Math.min(5, attempt + 1);
        next = time() + (ok ? intervalMs : Math.min(intervalMs, 20_000 * 2 ** (attempt - 1)));
        check();
      });
  };
  const reconnect = () => {
    next = 0;
    check();
  };
  win.addEventListener('online', reconnect);
  win.addEventListener('offline', check);
  doc.addEventListener('visibilitychange', check);
  check();
  return () => {
    ctl.abort();
    clearTimeout(timer);
    win.removeEventListener('online', reconnect);
    win.removeEventListener('offline', check);
    doc.removeEventListener('visibilitychange', check);
  };
}

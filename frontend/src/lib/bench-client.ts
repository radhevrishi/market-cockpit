'use client';
// zzz1343 — one shared read of /api/v1/bench (~170 KB) per 30 seconds in the browser. The Conviction tab read it three times per
// visit (two effects on /watchlists + the book hook). Callers get the same parsed answer; a failed read is not kept.
let shared: { at: number; p: Promise<any | null> } | null = null;
const KEEP_MS = 30_000;

export function fetchBenchShared(): Promise<any | null> {
  if (shared && Date.now() - shared.at < KEEP_MS) return shared.p;
  const p = fetch('/api/v1/bench', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((j) => { if (!j && shared?.p === p) shared = null; return j; });
  shared = { at: Date.now(), p };
  return p;
}

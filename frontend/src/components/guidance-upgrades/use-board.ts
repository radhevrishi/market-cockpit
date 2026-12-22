'use client';
// zzz1429 / zzz1430 — the Raise board's data, read once and shared by the board and the Focus list (one request per market, repeated every 10 minutes).
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GbMarket, GbPayload } from '@/lib/guidance-board/types';

const mem: Partial<Record<GbMarket, { p: GbPayload; at: number }>> = {}, running: Partial<Record<GbMarket, Promise<GbPayload>>> = {};
async function load(m: GbMarket, force = false): Promise<GbPayload> {
  const h = mem[m]; if (!force && h && Date.now() - h.at < 5 * 60_000) return h.p;
  return (running[m] ??= (async () => {
    const r = await fetch(`/api/v1/guidance-board?market=${m.toLowerCase()}`, { signal: AbortSignal.timeout(45_000) }), j = await r.json().catch(() => null);
    if (!j?.ok) throw new Error(j?.error || 'The board could not be read.');
    mem[m] = { p: j, at: Date.now() }; return j as GbPayload;
  })().finally(() => { delete running[m]; }));
}
export function useBoard() {
  const [data, setData] = useState<Partial<Record<GbMarket, GbPayload>>>({}), [err, setErr] = useState<Partial<Record<GbMarket, string>>>({}), [busy, setBusy] = useState(true);
  const read = useCallback(async (force = false) => {
    setBusy(true);
    await Promise.all((['US', 'IN'] as const).map((m) => load(m, force).then((p) => { setData((o) => (o[m] === p ? o : { ...o, [m]: p })); setErr((o) => (o[m] ? { ...o, [m]: undefined } : o)); }).catch((e) => setErr((o) => ({ ...o, [m]: String(e?.name === 'TimeoutError' ? 'The server did not answer in time.' : e?.message || e) })))));
    setBusy(false);
  }, []);
  useEffect(() => { void read(); const t = setInterval(() => { if (!document.hidden) void read(); }, 10 * 60_000); return () => clearInterval(t); }, [read]);
  const packs = useMemo(() => (['US', 'IN'] as const).map((m) => data[m]).filter((p): p is GbPayload => !!p), [data]), rows = useMemo(() => packs.flatMap((p) => p.rows), [packs]);
  return { packs, rows, err, busy, read };
}

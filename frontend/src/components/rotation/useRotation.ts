'use client';
// zzz1424 — one fetch per market, kept in memory, so changing market, tab or theme never waits. Re-read every 10 minutes while visible.
import { useCallback, useEffect, useState } from 'react';
import type { Market } from '@/lib/theme-rotation/types';
import type { RotationPayload } from '@/lib/rotation-engine/types';

const mem: Partial<Record<Market, { p: RotationPayload; at: number }>> = {};
const busy: Partial<Record<Market, Promise<RotationPayload>>> = {};
function load(m: Market, force = false): Promise<RotationPayload> {
  const old = mem[m];
  if (!force && old && Date.now() - old.at < 9 * 60_000) return Promise.resolve(old.p);
  if (busy[m]) return busy[m]!;
  const go = (async () => {
    const r = await fetch(`/api/market/rotation-engine?market=${m}${force ? '&refresh=1' : ''}`, { signal: AbortSignal.timeout(70_000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok || j.market !== (m === 'india' ? 'IN' : 'US') || !j.session || !j.builtAt ||
      !Array.isArray(j.stocks) || !j.stocks.length || !Array.isArray(j.groups) || !Array.isArray(j.lists) ||
      !Array.isArray(j.feed) || !j.bar || !j.left || !j.track || !Array.isArray(j.notes)) {
      throw new Error(typeof j?.error === 'string' ? j.error : 'The page data could not be read.');
    }
    mem[m] = { p: j, at: Date.now() };
    return j as RotationPayload;
  })().finally(() => { delete busy[m]; });
  busy[m] = go;
  return go;
}
export function useRotation(m: Market, reload: number): { p: RotationPayload | null; err: string | null; loading: boolean } {
  const [s, set] = useState<{ m: Market; p: RotationPayload | null; err: string | null; loading: boolean }>({ m, p: null, err: null, loading: true });
  const run = useCallback(async (force: boolean, alive: () => boolean) => {
    for (let k = 0; k < 6 && alive(); k++) {
      try { const p = await load(m, force && k === 0); if (alive()) set({ m, p, err: null, loading: false }); return; }
      catch (e) { if (alive()) set({ m, p: mem[m]?.p ?? null, err: String((e as Error)?.message || e), loading: k < 5 }); }
      if (alive() && k < 5) await new Promise((r) => setTimeout(r, 20_000));
    }
  }, [m]);
  useEffect(() => {
    let on = true;
    set({ m, p: mem[m]?.p ?? null, err: null, loading: true });
    void run(reload > 0, () => on);
    const id = setInterval(() => { if (document.visibilityState === 'visible') void run(false, () => on); }, 10 * 60_000);
    // the other market is read quietly afterwards, so the switch is instant
    const t = setTimeout(() => { if (on) void load(m === 'us' ? 'india' : 'us').catch(() => {}); }, 4_000);
    return () => { on = false; clearInterval(id); clearTimeout(t); };
  }, [m, reload, run]);
  return s.m === m ? s : { p: mem[m]?.p ?? null, err: null, loading: true };
}

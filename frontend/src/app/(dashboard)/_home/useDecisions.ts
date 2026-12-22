'use client';
// zzz1416 — one read for everything Home shows about its own past: signals, the sell rule, the owner's habits, euro cost, links.
import { useEffect, useMemo, useState } from 'react';
import type { ScoreRow, DocLink } from '@/lib/signal-scorecard';
import type { SxSummary } from '@/lib/screener/sell-history';
import type { Behaviour, EuroGain } from '@/lib/tradebook/behaviour';
import type { RegimeTest } from '@/lib/regime-model';

export type EuroRead = { by: Record<string, EuroGain>; missing: string[]; qty: Record<string, number>; rate: number } | null;
export interface Decisions {
  scorecard: ScoreRow[] | null; sell: Partial<Record<'IN' | 'US', SxSummary | null>> | null; behaviour: Behaviour | null; pending: boolean;
  euro: EuroRead;
  /** zzz1422 — the same from the IBKR statement's trades */ us?: { behaviour: Behaviour | null; left: string[]; pending: boolean; has: boolean; euro: EuroRead } | null;
  regime: Record<'IN' | 'US', RegimeTest | null> | null; links: Array<DocLink & { market: 'IN' | 'US' }> | null;
}
/** undefined = still reading, null = could not be read. */
export function useDecisions(held: ReadonlyArray<{ sym: string; market: 'IN' | 'US' }> | null): Decisions | null | undefined {
  const [d, setD] = useState<Decisions | null | undefined>(undefined);
  const key = useMemo(() => (held ? held.map((h) => `${h.market}:${h.sym}`).sort().join(',') : null), [held]);
  useEffect(() => {
    if (key == null) return;
    let alive = true; const all = key ? key.split(',') : [], of = (m: string) => all.filter((x) => x.startsWith(`${m}:`)).map((x) => x.slice(3));
    fetch('/api/v1/portfolio/home-decisions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ holdings: { IN: of('IN'), US: of('US') } }), signal: AbortSignal.timeout(65_000) })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { if (alive) setD(j?.ok ? j : null); });
    return () => { alive = false; };
  }, [key]);
  return d;
}

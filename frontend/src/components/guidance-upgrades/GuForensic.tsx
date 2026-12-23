'use client';
// zzz1448 — the forensic score (lib/forensic-risk.ts, same score as Command Center and Transformational Gainers) on every guidance list.
import React from 'react';
import { ForensicChip, ForensicPanel } from '@/components/ForensicBadge';
import { useForensic } from '@/lib/use-debt-equity';
import type { ForensicRead } from '@/lib/forensic-risk';
import { R } from './gu-tokens';

type Name = { market?: string | null; ticker?: string | null };
export type ForensicOf = (market: string | null | undefined, ticker: string | null | undefined) => ForensicRead | undefined;

/** One look-up for a list with companies of both markets. */
export function useGuForensic(rows: ReadonlyArray<Name>): ForensicOf {
  const key = rows.map((r) => `${r.market}:${r.ticker}`).join(',');
  const [inn, us] = React.useMemo(() => [rows.filter((r) => r.market === 'IN').map((r) => r.ticker), rows.filter((r) => r.market === 'US').map((r) => r.ticker)], [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const fIn = useForensic(inn, 'IN'); const fUs = useForensic(us, 'US');
  return React.useCallback((m, t) => (t ? (m === 'IN' ? fIn(t) : m === 'US' ? fUs(t) : undefined) : undefined), [fIn, fUs]);
}

export function GuForensicChip({ f }: { f: ForensicRead | undefined }) {
  return <span data-gu-forensic style={{ fontSize: 12, color: R.dim, whiteSpace: 'nowrap' }}>{f ? <ForensicChip f={f} label="🛡 Forensic" /> : '🛡 …'}</span>;
}

/** The full read (warnings and what was checked) for one opened company. */
export function GuForensicPanel({ market, ticker }: Name) {
  const of = useGuForensic(React.useMemo(() => [{ market, ticker }], [market, ticker]));
  if (!ticker) return null;
  const f = of(market, ticker);
  return f ? <ForensicPanel f={f} /> : <div style={{ fontSize: 12.5, color: R.dim }}>🛡 Forensic score: loading…</div>;
}

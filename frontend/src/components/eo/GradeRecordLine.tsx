'use client';
// zzz1414c — under the grade chips: how each grade did over the 20 sessions after the filing (lib/eo-track-record), so the
// grade is never shown without its record. Same stored result as the "Track record" panel further up.
import { useEffect, useState } from 'react';

type Cell = { n: number; medEx: number | null; hit: number | null };
type Rec = { from: string | null; to: string | null; costPct?: number; investable?: Record<string, Record<string, Cell>> };
const kept: Partial<Record<'IN' | 'US', Rec | null>> = {};
const TIERS = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'] as const;
export const MIN_N = 20;

export default function GradeRecordLine({ market }: { market: 'IN' | 'US' }) {
  const [rec, setRec] = useState<Rec | null | undefined>(kept[market]);
  useEffect(() => {
    if (kept[market] !== undefined) { setRec(kept[market]); return; }
    let alive = true;
    fetch(`/api/v1/earnings/track-record?market=${market}`, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!j) return; const v = (j.result as Rec) || null; if (v) kept[market] = v; if (alive) setRec(v); }).catch(() => undefined);
    return () => { alive = false; };
  }, [market]);
  if (rec === undefined) return null;
  const base: React.CSSProperties = { fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-4)', lineHeight: 1.5, flexBasis: '100%' };
  if (rec === null) return <div style={base}>Past record of the grades: {market === 'US' ? 'not worked out yet (built every weekend).' : 'being worked out.'}</div>;
  const cells = TIERS.map((t) => ({ t, c: rec.investable?.[t]?.[20] }));
  if (!cells.some((x) => (x.c?.n ?? 0) >= MIN_N)) return <div style={base}>Past record of the grades: too few finished 20-session periods yet.</div>;
  const s = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
  return (
    <div data-testid="eo-grade-record" style={base} title={`Results filed ${rec.from ?? ''} to ${rec.to ?? ''}. Bought at the close of the first session after the filing, held 20 sessions, against the index${rec.costPct ? `, less ${rec.costPct}% for trading costs` : ', before trading costs'}. The past, not a forecast.`}>
      📈 20 sessions later, typical result against the index{rec.costPct ? ' after costs' : ''}:{' '}
      {cells.map(({ t, c }, i) => <span key={t}>{i ? ' · ' : ''}{t}{' '}
        {c && c.n >= MIN_N && c.medEx != null ? <><b style={{ color: c.medEx > 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{s(c.medEx)} pts</b> ({c.hit}% beat it, {c.n})</> : <>too few ({c?.n ?? 0})</>}</span>)}
    </div>
  );
}

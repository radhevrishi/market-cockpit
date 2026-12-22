'use client';
// zzz1445 — small pieces that carry the AI screens into other pages: the filter chip and the two-score cell.
import type { AiCols, AiColumns } from '@/lib/use-ai-columns';

export function MomentumChip({ on, ai, n, onClick }: { on: boolean; ai: AiColumns; n?: number; onClick: () => void }) {
  const c = '#A78BFA';
  return (
    <button type="button" data-testid="em-chip" onClick={onClick} aria-pressed={on}
      title="Earnings Momentum screen: strong result, weekly Stage 2, strength rank 80 or more, moving averages in order, and not far above the 50-day line. Small and mid companies only. A company without a score never passes."
      style={{ fontSize: 'var(--mc-text-xs)', fontWeight: 800, padding: '5px 10px', borderRadius: 999, cursor: 'pointer', border: `${on ? 2 : 1}px solid ${c}`,
        background: `color-mix(in srgb, ${c} ${on ? 26 : 8}%, transparent)`, color: `color-mix(in srgb, ${c} 55%, var(--mc-text-1))` }}>
      {on ? '✓ ' : ''}⚡ Earnings momentum{on && ai.state === 'loading' ? ' (loading…)' : on && ai.state === 'error' ? ' (could not be read)' : on && n != null ? ` (${n})` : ''}
    </button>
  );
}

/** "5-Bagger 72 ✓ / 100-Bagger 61": both scores in one narrow cell. */
export function BaggerCell({ c, state }: { c: AiCols | null; state: AiColumns['state'] }) {
  if (!c) return <span style={{ fontSize: 12, color: 'var(--mc-text-4)' }} title={state === 'ready' ? 'Not scored: large company, too little trading, or too few figures.' : undefined}>{state === 'loading' ? '…' : state === 'error' ? 'not read' : '—'}</span>;
  const line = (k: string, x: AiCols['eps']) => (
    <span title={x.h} style={{ display: 'flex', gap: 5, alignItems: 'baseline', whiteSpace: 'nowrap' }}>
      <span style={{ fontSize: 11, color: 'var(--mc-text-4)', minWidth: 26 }}>{k}</span>
      <span style={{ fontSize: 14, fontWeight: 800, color: x.p ? 'var(--mc-bullish)' : 'var(--mc-text-2)' }}>{x.s ?? 'n/a'}{x.p ? ' ✓' : ''}</span>
    </span>);
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>{line('5x', c.eps)}{line('100x', c.hb)}</div>;
}

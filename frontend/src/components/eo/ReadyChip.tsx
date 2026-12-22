'use client';
// zzz1414b — one click on the Earnings Opportunities pages: BLOCKBUSTER + STRONG, weekly Stage 2, not extended.
import { READY_TEXT } from '@/lib/entry-status';

export default function ReadyChip({ on, top, n, of, wait, onClick }: { on: boolean; /** BLOCKBUSTER + STRONG are the tiers picked */ top: boolean; n: number; of: number; wait: boolean; onClick: () => void }) {
  const c = 'var(--mc-cyan)';
  return (
    <button type="button" data-testid="eo-ready-chip" onClick={onClick} aria-pressed={on} title={`${READY_TEXT} ${n} of ${of} top-graded results qualify before the other filters.`}
      style={{ fontSize: 'var(--mc-text-xs)', fontWeight: 800, padding: '5px 10px', borderRadius: 999, cursor: 'pointer', border: `${on ? 2 : 1}px solid ${c}`,
        background: `color-mix(in srgb, ${c} ${on ? 26 : 8}%, transparent)`, color: `color-mix(in srgb, ${c} 55%, var(--mc-text-1))` }}>
      {on ? '✓ ' : ''}🎯 {on && !top ? 'Stage 2 + not extended (all picked grades)' : <>Top grade + Stage 2 + not extended ({wait ? '…' : n})</>}
    </button>
  );
}

/** In every "nothing to show" message: says the filter is on, and turns it off. */
export function ReadyOffNote({ on, onOff }: { on: boolean; onOff: () => void }) {
  if (!on) return null;
  return <span> The filter “Stage 2 + not extended” is on.{' '}
    <button type="button" onClick={onOff} style={{ background: 'none', border: 'none', color: 'var(--mc-cyan)', fontWeight: 800, cursor: 'pointer', fontSize: 13 }}>Turn it off</button></span>;
}

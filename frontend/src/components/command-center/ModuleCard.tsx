'use client';
// zzz1431 — the one card every part of the control panel uses: title, headline, date, how sure, at most three lines, link, loading and error.
import type { ReactNode } from 'react';
import NavLink from '@/components/NavLink';
import type { CardState } from '@/lib/command-center/control';

const TONE = { good: 'var(--mc-bullish)', bad: 'var(--mc-bearish)', warn: 'var(--mc-warn)' } as const;
const when = (iso: string | null) => { const t = Date.parse(iso || ''); if (!Number.isFinite(t)) return 'date not known'; const d = new Date(t), day = /^\d{4}-\d\d-\d\d$/.test(iso!); return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', ...(day ? { timeZone: 'UTC' } : { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }) }); };
export function ModuleCard({ id, title, state, href, linkText, onRetry, children }: { id: string; title: string; state: CardState; href: string; linkText: string; onRetry?: () => void; children?: ReactNode }) {
  const d = state.s === 'ok' ? state.data : null;
  return (
    <section data-card={id} data-state={state.s} aria-label={title} aria-busy={state.s === 'loading'} style={{ border: '1px solid var(--mc-border-2)', borderRadius: 10, background: 'var(--mc-bg-1)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
        <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0, color: 'var(--mc-text-1)' }}>{title}</h2>
        {d && <span title={d.why} style={{ marginLeft: 'auto', fontSize: 12, color: d.confidence === 'Low' ? 'var(--mc-warn)' : 'var(--mc-text-3)', cursor: 'help', whiteSpace: 'nowrap' }}>{d.confidence} confidence</span>}
      </div>
      {state.s === 'loading' && <div role="status" style={{ fontSize: 13.5, color: 'var(--mc-text-3)' }}>Reading…</div>}
      {state.s === 'empty' && <div style={{ fontSize: 13.5, color: 'var(--mc-text-2)' }}>{state.text}</div>}
      {state.s === 'error' && <div role="alert" style={{ fontSize: 13.5, color: 'var(--mc-warn)' }}>Could not be read: {state.error}. {onRetry && <button type="button" onClick={onRetry} style={{ background: 'none', border: 0, padding: 0, color: 'var(--mc-cyan)', fontWeight: 700, cursor: 'pointer' }}>Try again</button>}</div>}
      {d && <>
        <div><span style={{ fontSize: 21, fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: d.tone ? TONE[d.tone] : 'var(--mc-text-1)' }}>{d.headline}</span>{d.sub && <div style={{ fontSize: 13, color: 'var(--mc-text-2)' }}>{d.sub}</div>}</div>
        <div>{d.top.slice(0, 3).map((x, i) => {
          const line = <><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.label}</span><b style={{ marginLeft: 'auto', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: x.tone ? TONE[x.tone] : 'var(--mc-text-1)' }}>{x.value}</b></>, st = { display: 'flex', gap: 10, padding: '3px 0', fontSize: 13.5, color: 'var(--mc-text-2)', textDecoration: 'none' } as const;
          return <div key={i}>{x.href ? <NavLink href={x.href} style={st}>{line}</NavLink> : <div style={st}>{line}</div>}{x.share != null && <div aria-hidden style={{ height: 4, borderRadius: 2, background: 'var(--mc-bg-3)' }}><div style={{ height: 4, borderRadius: 2, width: `${Math.max(1, Math.min(100, x.share))}%`, background: x.tone ? TONE[x.tone] : 'var(--mc-cyan)' }} /></div>}</div>;
        })}</div>
      </>}
      {children}
      {d?.note && <div style={{ fontSize: 12.5, color: 'var(--mc-text-3)' }}>{d.note}</div>}
      <div style={{ marginTop: 'auto', display: 'flex', gap: 8, fontSize: 12, color: 'var(--mc-text-3)', alignItems: 'baseline' }}>{d && <span>As of {when(d.asOf)}</span>}<NavLink href={href} style={{ marginLeft: 'auto', color: 'var(--mc-cyan)', fontWeight: 700, textDecoration: 'none' }}>{linkText}</NavLink></div>
    </section>
  );
}

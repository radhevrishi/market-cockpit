'use client';
// zzz1441 — US takeover offers as one table: offer, price now, the gap, what is lost if the deal fails and the odds today's price implies.
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import NavLink from '@/components/NavLink';
import { usePhone } from '@/lib/use-phone';
import type { DealRow } from '@/lib/special-sit-deals';

const money = (v: number | null) => (v == null ? '—' : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 })}`);
const pct = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`);
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }) : '—');
const cap = (m: number | null) => (m == null ? 'size not known' : m >= 1000 ? `$${(m / 1000).toFixed(1)}B` : `$${Math.round(m)}M`);
const tone = (v: number | null) => (v == null ? 'var(--mc-text-3)' : v >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)');
const STATE: Record<DealRow['state'], string> = { OPEN: 'Open', CLOSED: 'Completed', ENDED: 'Called off', UNKNOWN: 'Not clear' };

export default function DealTable() {
  const phone = usePhone();
  const [all, setAll] = useState(false);
  const [done, setDone] = useState(false);
  const q = useQuery<{ ok: boolean; rows: DealRow[]; builtAt?: string; error?: string }>({
    queryKey: ['special-sit-deals'], staleTime: 10 * 60_000, refetchInterval: 20 * 60_000,
    queryFn: async () => { const r = await fetch('/api/v1/special-situations/deals', { signal: AbortSignal.timeout(75_000) }); const j = await r.json(); if (!j.ok) throw new Error(j.error || 'Not available'); return j; },
  });
  const { shown, large, closed } = useMemo(() => {
    const rows = q.data?.rows || [];
    const open = rows.filter((r) => r.state === 'OPEN' || r.state === 'UNKNOWN');
    return { shown: (done ? rows : open).filter((r) => all || !r.large), large: (done ? rows : open).filter((r) => r.large).length, closed: rows.length - open.length };
  }, [q.data, all, done]);
  const th = { padding: '8px 10px', fontSize: 12, fontWeight: 700, color: 'var(--mc-text-3)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
  const td = { padding: '9px 10px', fontSize: 13.5, textAlign: 'right' as const, verticalAlign: 'top' as const, borderTop: '1px solid var(--mc-border-1)', fontVariantNumeric: 'tabular-nums' as const };
  const btn = (on: boolean) => ({ padding: '7px 12px', fontSize: 13, fontWeight: 700, borderRadius: 8, cursor: 'pointer', border: `1px solid ${on ? 'var(--mc-accent)' : 'var(--mc-border-1)'}`, color: on ? 'var(--mc-accent)' : 'var(--mc-text-2)', background: 'transparent' });
  return (
    <section data-ss-deals aria-label="US takeover offers">
      <h2 style={{ fontSize: 18, fontWeight: 800, margin: '4px 0 6px' }}>US takeover offers: what is left to earn, what can be lost</h2>
      <p style={{ fontSize: 14, color: 'var(--mc-text-2)', margin: '0 0 10px', maxWidth: 900, lineHeight: 1.5 }}>
        The gap is what a holder gains if the deal completes at the stated price. “If it fails” assumes the share falls back to its price before the news.
        “Odds priced in” is the chance of completion at which today’s price is fair. It is arithmetic, not a forecast. Costs and tax are not included.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button type="button" style={btn(!all)} onClick={() => setAll(!all)} aria-pressed={!all}>Small + mid only{large && !all ? ` (${large} larger hidden)` : ''}</button>
        <button type="button" style={btn(done)} onClick={() => setDone(!done)} aria-pressed={done}>Show finished deals ({closed})</button>
      </div>
      {q.isLoading && <p role="status">Reading the offers. The first read can take up to a minute.</p>}
      {q.error && <p role="alert">{(q.error as Error).message} <button type="button" style={btn(false)} onClick={() => void q.refetch()}>Try again</button></p>}
      {q.data && shown.length === 0 && <p role="status">No open US takeover offer in this size range.</p>}
      {phone ? shown.map((r) => (
        <article key={r.id} style={{ border: '1px solid var(--mc-border-1)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <div><Name r={r} /><div style={{ fontSize: 12.5, color: 'var(--mc-text-3)' }}>{r.kind} · {cap(r.mcapM)} · filed {day(r.filed)}</div></div>
            <div style={{ textAlign: 'right' }}><div style={{ fontSize: 18, fontWeight: 800, color: tone(r.maths.gapPct) }}>{pct(r.maths.gapPct)}</div><div style={{ fontSize: 12, color: 'var(--mc-text-3)' }}>gap</div></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: '10px 0', fontSize: 13.5 }}>
            {([['Offer', money(r.offer)], ['Price now', money(r.now)], ['Before news', money(r.before)], ['If it fails', pct(r.maths.failPct)], ['Odds priced in', r.maths.oddsPct == null ? '—' : `${r.maths.oddsPct}%`], ['Offer ends', day(r.expiry)]] as const).map(([k, v]) => <div key={k}><div style={{ fontSize: 12, color: 'var(--mc-text-3)' }}>{k}</div><strong>{v}</strong></div>)}
          </div>
          <Why r={r} />
        </article>
      )) : shown.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1080 }}>
            <thead><tr>{['Company', 'Offer', 'Price now', 'Gap', 'If it fails', 'Odds priced in', 'Offer ends', 'What it means'].map((h, i) => <th key={h} style={{ ...th, textAlign: i === 0 || i === 7 ? 'left' : 'right' }}>{h}</th>)}</tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id}>
                <td style={{ ...td, textAlign: 'left' }}><Name r={r} /><div style={{ fontSize: 12, color: 'var(--mc-text-3)' }}>{r.kind}{r.buyer ? ` by ${r.buyer}` : ''} · {cap(r.mcapM)} · filed {day(r.filed)}</div></td>
                <td style={td}>{money(r.offer)}</td>
                <td style={td}>{money(r.now)}<div style={{ fontSize: 11.5, color: 'var(--mc-text-3)' }}>{day(r.nowAt)}</div></td>
                <td style={{ ...td, fontWeight: 800, color: tone(r.maths.gapPct) }}>{pct(r.maths.gapPct)}{r.maths.yearlyPct != null && <div style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--mc-text-3)' }}>{pct(r.maths.yearlyPct)} a year</div>}</td>
                <td style={{ ...td, color: tone(r.maths.failPct) }}>{pct(r.maths.failPct)}<div style={{ fontSize: 11.5, color: 'var(--mc-text-3)' }}>{money(r.before)} on {day(r.beforeAt)}</div></td>
                <td style={td}>{r.maths.oddsPct == null ? '—' : `${r.maths.oddsPct}%`}</td>
                <td style={td}>{day(r.expiry)}</td>
                <td style={{ ...td, textAlign: 'left', maxWidth: 380 }}><Why r={r} /></td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      {q.data?.builtAt && <p style={{ fontSize: 12.5, color: 'var(--mc-text-3)', marginTop: 10 }}>Offer prices come from the SEC filing or the checked announcement. Prices are the newest daily close. Read {new Date(q.data.builtAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}. Not financial advice.</p>}
    </section>
  );
}

function Name({ r }: { r: DealRow }) {
  return r.ticker ? <NavLink href={`/command-center?symbol=${encodeURIComponent(r.ticker)}&market=US`} style={{ fontWeight: 800, fontSize: 15, color: 'var(--mc-accent)' }}>{r.ticker} <span style={{ fontWeight: 500, color: 'var(--mc-text-2)', fontSize: 13 }}>{r.name}</span></NavLink>
    : <span><strong style={{ fontSize: 15 }}>{r.name}</strong> <span style={{ fontSize: 12.5, color: 'var(--mc-text-3)' }}>{r.state === 'CLOSED' ? 'no ticker: no longer traded' : 'ticker not found'}</span></span>;
}
function Why({ r }: { r: DealRow }) {
  return <div style={{ fontSize: 13, lineHeight: 1.45 }}>
    <div style={{ color: 'var(--mc-text-1)' }}>{r.state !== 'OPEN' ? `${STATE[r.state]}. ` : ''}{r.maths.read}</div>
    {r.quote && <details><summary style={{ cursor: 'pointer', color: 'var(--mc-text-3)', fontSize: 12.5 }}>The words in the filing</summary><q style={{ color: 'var(--mc-text-3)' }}>{r.quote}</q></details>}
    {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--mc-cyan)', fontSize: 12.5 }}>Open the filing ↗</a>}
  </div>;
}

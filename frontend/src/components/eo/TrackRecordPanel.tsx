'use client';
// zzz1364 — "How did past grades do?" India earnings track record (lib/eo-track-record.ts), loaded only when opened.
import { useEffect, useState } from 'react';
import NavLink from '@/components/NavLink';

type Cell = { n: number; avgEx: number | null; medEx: number | null; hit: number | null; avgRet: number | null };
type Call = { t: string; c?: string; tier: string; fd: string; q: string | null; mc: number | null; react: number | null; ex: Record<string, number | null> };
type Res = {
  at: string; sessions: number; from: string | null; to: string | null; events: number; priced: number; noPrice: number;
  byTier: Record<string, Record<string, Cell>>; investable: Record<string, Record<string, Cell>>;
  best: Call[]; worst: Call[]; recent: Call[];
};
const TIERS = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'];
const TIER_C: Record<string, string> = { BLOCKBUSTER: '#a855f7', STRONG: '#10b981', MIXED: '#f59e0b', AVOID: '#ef4444' };
const sgn = (x: number | null | undefined) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(1)}%`);
const tone = (x: number | null | undefined) => (x == null ? 'var(--mc-text-4)' : x > 0 ? '#10b981' : x < 0 ? '#ef4444' : 'var(--mc-text-3)');
const th: React.CSSProperties = { textAlign: 'right', padding: '4px 8px', fontSize: 11.5, color: 'var(--mc-text-4)', fontWeight: 800, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { textAlign: 'right', padding: '5px 8px', fontSize: 13, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

function Table({ data, title }: { data: Record<string, Record<string, Cell>>; title: string }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--mc-text-2)', margin: '8px 0 4px' }}>{title}</div>
      <table style={{ borderCollapse: 'collapse', minWidth: 560 }}>
        <thead><tr>
          <th style={{ ...th, textAlign: 'left' }}>Grade</th>
          {[5, 20, 60].map((h) => <th key={h} style={th} colSpan={1}>{h} sessions: vs Nifty · beat it</th>)}
          <th style={th}>Names (20 s)</th>
        </tr></thead>
        <tbody>{TIERS.map((t) => (
          <tr key={t} style={{ borderTop: '1px solid var(--mc-border-2)' }}>
            <td style={{ ...td, textAlign: 'left', fontWeight: 900, color: TIER_C[t] }}>{t}</td>
            {[5, 20, 60].map((h) => { const c = data[t]?.[h]; return (
              <td key={h} style={td} title={c ? `average ${sgn(c.avgEx)} vs Nifty, median ${sgn(c.medEx)}, raw average ${sgn(c.avgRet)}, ${c.n} names` : ''}>
                <span style={{ color: tone(c?.avgEx), fontWeight: 800 }}>{sgn(c?.avgEx)}</span>
                <span style={{ color: 'var(--mc-text-4)' }}> · {c?.hit == null ? '—' : `${c.hit}%`}</span>
              </td>); })}
            <td style={{ ...td, color: 'var(--mc-text-4)' }}>{data[t]?.[20]?.n ?? 0}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

function Calls({ title, calls }: { title: string; calls: Call[] }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--mc-text-2)', margin: '10px 0 4px' }}>{title}</div>
      {calls.map((c) => (
        <div key={c.t + c.fd} style={{ display: 'flex', gap: 8, fontSize: 12.5, padding: '2px 0' }}>
          <NavLink href={`/command-center?symbol=${c.t}&market=IN`} style={{ color: 'var(--mc-text-1)', fontWeight: 800, textDecoration: 'none', minWidth: 96 }}>{c.t}</NavLink>
          <span style={{ color: TIER_C[c.tier], fontWeight: 800, minWidth: 90 }}>{c.tier}</span>
          <span style={{ color: 'var(--mc-text-4)', minWidth: 80 }}>{c.fd}</span>
          <span style={{ color: tone(c.ex['20']), fontWeight: 800, marginLeft: 'auto' }}>{sgn(c.ex['20'])} vs Nifty in 20 s</span>
        </div>
      ))}
    </div>
  );
}

export default function TrackRecordPanel() {
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<Res | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'building' | 'error'>('idle');
  useEffect(() => {
    if (!open || res) return;
    let alive = true; setState('loading');
    fetch('/api/v1/earnings/track-record', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      if (!alive) return;
      if (j?.result) { setRes(j.result); setState('idle'); } else setState(j?.building ? 'building' : 'error');
    }).catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [open, res]);
  const bb = res?.byTier?.BLOCKBUSTER?.[20], st = res?.byTier?.STRONG?.[20], av = res?.byTier?.AVOID?.[20];
  return (
    <details onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      style={{ border: '1px solid var(--mc-bg-4)', borderRadius: 'var(--mc-radius)', background: 'var(--mc-bg-1)', padding: '10px 12px', marginBottom: 12 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: 14, color: 'var(--mc-text-1)' }}>
        📈 Track record — how past grades did afterwards
        <span style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--mc-text-4)', marginLeft: 8 }}>share move after the results, against the Nifty</span>
      </summary>
      {state === 'loading' && <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 8 }}>Loading…</div>}
      {state === 'building' && <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 8 }}>Being worked out for the first time (reads NSE’s daily price files) — open again in a few minutes.</div>}
      {state === 'error' && <div style={{ fontSize: 13, color: '#ef4444', marginTop: 8 }}>Could not load the track record.</div>}
      {res && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 13, color: 'var(--mc-text-2)', lineHeight: 1.5 }}>
            {bb && st && av && bb.avgEx != null && st.avgEx != null && av.avgEx != null
              ? <>Over 20 sessions after the results, <b style={{ color: TIER_C.STRONG }}>STRONG</b> grades did {sgn(st.avgEx)} against the Nifty ({st.hit}% beat it),{' '}
                  <b style={{ color: TIER_C.BLOCKBUSTER }}>BLOCKBUSTER</b> {sgn(bb.avgEx)} ({bb.hit}%), and <b style={{ color: TIER_C.AVOID }}>AVOID</b> {sgn(av.avgEx)} ({av.hit}%).</>
              : 'Not enough finished periods yet for a 20-session reading.'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--mc-text-4)', marginTop: 4 }}>
            Bought at the close of the first session after the filing (the first-day jump is not counted), returns from NSE’s own adjusted daily closes, benchmark NIFTYBEES.
            {` ${res.priced} of ${res.events} graded results priced (${res.noPrice} not on NSE’s file — BSE-only), ${res.sessions} sessions ${res.from} → ${res.to}. Updated ${new Date(res.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`}
            {' '}Past grades, not a promise — the window is one results season.
          </div>
          <Table data={res.byTier} title="All companies — average vs Nifty · share that beat the Nifty" />
          <Table data={res.investable} title="Companies worth ₹500 Cr or more" />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
            <Calls title="Best top-tier calls (20 sessions)" calls={res.best} />
            <Calls title="Worst top-tier calls (20 sessions)" calls={res.worst} />
          </div>
        </div>
      )}
    </details>
  );
}

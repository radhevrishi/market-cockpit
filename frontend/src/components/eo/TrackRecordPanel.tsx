'use client';
// zzz1364 — "How did past grades do?" earnings track record (lib/eo-track-record.ts), loaded only when opened.
import { useEffect, useState } from 'react';
import NavLink from '@/components/NavLink';

type Cell = { n: number; avgEx: number | null; medEx: number | null; hit: number | null; avgRet: number | null };
type Call = { t: string; c?: string; tier: string; fd: string; q: string | null; mc: number | null; react: number | null; ex: Record<string, number | null> };
type Res = {
  at: string; sessions: number; from: string | null; to: string | null; events: number; priced: number; noPrice: number; beforeData?: number; daysMissing?: string[];
  byTier: Record<string, Record<string, Cell>>; investable: Record<string, Record<string, Cell>>;
  best: Call[]; worst: Call[]; recent: Call[]; costPct?: number;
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
          {[5, 20, 60].map((h) => <th key={h} style={th} colSpan={1}>{h} sessions: median vs index · beat it</th>)}
          <th style={th}>Names (20 s)</th>
        </tr></thead>
        <tbody>{TIERS.map((t) => (
          <tr key={t} style={{ borderTop: '1px solid var(--mc-border-2)' }}>
            <td style={{ ...td, textAlign: 'left', fontWeight: 900, color: TIER_C[t] }}>{t}</td>
            {[5, 20, 60].map((h) => { const c = data[t]?.[h]; return (
              <td key={h} style={td} title={c ? `average ${sgn(c.avgEx)} vs index, median ${sgn(c.medEx)}, raw average ${sgn(c.avgRet)}, ${c.n} names` : ''}>
                <span style={{ color: tone(c?.medEx), fontWeight: 800 }}>{sgn(c?.medEx)}</span>
                <span style={{ color: 'var(--mc-text-4)' }}> · {c?.hit == null ? '—' : `${c.hit}%`}</span>
              </td>); })}
            <td style={{ ...td, color: 'var(--mc-text-4)' }}>{data[t]?.[20]?.n ?? 0}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

function Calls({ title, calls, market }: { title: string; calls: Call[]; market: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--mc-text-2)', margin: '10px 0 4px' }}>{title}</div>
      {calls.map((c) => (
        <div key={c.t + c.fd} style={{ display: 'flex', gap: 8, fontSize: 12.5, padding: '2px 0' }}>
          <NavLink href={`/command-center?symbol=${c.t}&market=${market}`} style={{ color: 'var(--mc-text-1)', fontWeight: 800, textDecoration: 'none', minWidth: 96 }}>{c.t}</NavLink>
          <span style={{ color: TIER_C[c.tier], fontWeight: 800, minWidth: 90 }}>{c.tier}</span>
          <span style={{ color: 'var(--mc-text-4)', minWidth: 80 }}>{c.fd}</span>
          <span style={{ color: tone(c.ex['20']), fontWeight: 800, marginLeft: 'auto' }}>{sgn(c.ex['20'])} vs index in 20 s</span>
        </div>
      ))}
    </div>
  );
}

export default function TrackRecordPanel({ market = 'IN' }: { market?: 'IN' | 'US' }) {
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<Res | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'building' | 'none' | 'error'>('idle');
  useEffect(() => {
    if (!open || res) return;
    let alive = true; setState('loading');
    fetch(`/api/v1/earnings/track-record?market=${market}`, { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      if (!alive) return;
      if (j?.result) { setRes(j.result); setState('idle'); } else setState(j?.building ? 'building' : j?.note ? 'none' : 'error');
    }).catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [open, res, market]);
  const bb = res?.byTier?.BLOCKBUSTER?.[20], st = res?.byTier?.STRONG?.[20], av = res?.byTier?.AVOID?.[20];
  return (
    <details onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      style={{ border: '1px solid var(--mc-bg-4)', borderRadius: 'var(--mc-radius)', background: 'var(--mc-bg-1)', padding: '10px 12px', marginBottom: 12 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: 14, color: 'var(--mc-text-1)' }}>
        📈 Track record — how past grades did afterwards
        <span style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--mc-text-4)', marginLeft: 8 }}>share move after the results, against the index</span>
      </summary>
      {state === 'loading' && <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 8 }}>Loading…</div>}
      {state === 'building' && <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 8 }}>Being worked out for the first time (reads NSE’s daily price files) — open again in a few minutes.</div>}
      {state === 'none' && <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 8 }}>Not worked out yet. It is built every Saturday morning from the saved grades and daily prices.</div>}
      {state === 'error' && <div style={{ fontSize: 13, color: '#ef4444', marginTop: 8 }}>Could not load the track record.</div>}
      {res && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 13, color: 'var(--mc-text-2)', lineHeight: 1.5 }}>
            {bb && st && av && bb.medEx != null && st.medEx != null && av.medEx != null
              ? <>Over 20 sessions after the results, the middle <b style={{ color: TIER_C.BLOCKBUSTER }}>BLOCKBUSTER</b> did {sgn(bb.medEx)} against its index ({bb.hit}% beat it),{' '}
                  the middle <b style={{ color: TIER_C.STRONG }}>STRONG</b> {sgn(st.medEx)} ({st.hit}%), and the middle <b style={{ color: TIER_C.AVOID }}>AVOID</b> {sgn(av.medEx)} ({av.hit}%).{' '}
                  <b>{Math.min(bb.medEx, st.medEx) > av.medEx + 1 ? 'Top grades did better than AVOID.' : 'Top grades did not do clearly better than AVOID, so a grade alone is not a reason to buy.'}</b></>
              : 'Not enough finished periods yet for a 20-session reading.'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--mc-text-4)', marginTop: 4 }}>
            Bought at the close of the first session after the filing (the first-day jump is not counted), {market === 'US' ? 'split-adjusted daily closes, measured against the Russell 2000 ETF for companies under $10 billion and the S&P 500 ETF above that.' : 'returns from NSE’s own adjusted daily closes, measured against the Nifty Smallcap 250 ETF for companies under ₹30,000 Cr and the Nifty 50 ETF above that.'}
            {res.costPct ? ` ${res.costPct}% is taken off each result for the cost of buying and selling.` : ' Trading costs are not taken off yet.'}
            {` ${res.priced} of ${res.events} graded results priced (${res.noPrice} ${market === 'US' ? 'without prices' : 'not on NSE’s file — BSE-only'}${res.beforeData ? `, ${res.beforeData} filed before our price files start` : ''}), ${res.sessions} sessions ${res.from} → ${res.to}. Updated ${new Date(res.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`}
            {' '}Past grades, not a promise — the window is one results season.
          </div>
          <Table data={res.investable} title={market === 'US' ? 'Companies worth $300 million or more' : 'Companies worth ₹500 Cr or more'} />
          {market === 'IN' && <Table data={res.byTier} title="All companies" />}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
            <Calls title="Best top-tier calls (20 sessions)" calls={res.best} market={market} />
            <Calls title="Worst top-tier calls (20 sessions)" calls={res.worst} market={market} />
          </div>
        </div>
      )}
    </details>
  );
}

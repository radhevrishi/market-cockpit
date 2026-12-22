'use client';
// zzz1409 — top of Home: liquid stocks in Stage 2 / 2A that closed up 4%+ near the high of the day, most traded first (India + USA).
import { useEffect, useState, type CSSProperties } from 'react';
import NavLink from '@/components/NavLink';
import WhyMissing from '@/components/WhyMissing';   // zzz1415
import { askWhy } from '@/lib/why-ask';
import type { StrongCloseRow } from '@/lib/screener/strong-close';
import { STRONG_LIQ_TEXT } from '@/lib/screener/strong-close';
import type { ShCell, ShSummary } from '@/lib/screener/strong-history';

type Mk = 'IN' | 'US';
interface Side { ok: boolean; error?: string; session?: string | null; expected?: string; behind?: boolean; have?: number; of?: number; universe?: number; test?: ShSummary | null; rows?: StrongCloseRow[] }
const SHOWN = 10;
const day = (iso?: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
const value = (m: Mk, v: number) => (m === 'US' ? (v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`) : `₹${Math.round(v).toLocaleString('en-IN')} Cr`);
const cell: CSSProperties = { padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const small: CSSProperties = { fontSize: 13, color: 'var(--mc-text-4)' };

const pts = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`);
const Cells = ({ label, title, s }: { label: string; title: string; s: Record<string, ShCell> }) => (
  <tr style={{ borderTop: '1px solid var(--mc-border-2)' }}>
    <td style={{ ...cell, textAlign: 'left' }} title={title}>{label}</td>
    {['5', '20', '60'].map((h) => <td key={h} style={cell} title={`${s[h]?.n ?? 0} finished cases on ${s[h]?.days ?? 0} different days · average ${pts(s[h]?.mean ?? null)} points`}>
      <b style={{ color: (s[h]?.median ?? 0) > 0 ? 'var(--mc-bullish)' : 'var(--mc-text-2)' }}>{pts(s[h]?.median ?? null)}</b> <span style={{ color: 'var(--mc-text-4)' }}>· {s[h]?.beat ?? '—'}%</span></td>)}
    <td style={{ ...cell, color: 'var(--mc-text-4)' }}>{(s['20']?.n ?? 0).toLocaleString('en-US')}</td>
  </tr>
);
/** zzz1414 — did this rule work in the last two years? */
function Test({ m, t }: { m: Mk; t: ShSummary }) {
  const part = t.read < t.companies * 0.9;
  return (
    <details data-testid={`strong-test-${m}`} style={{ marginTop: 8, fontSize: 13.5, color: 'var(--mc-text-3)' }}>
      <summary style={{ cursor: 'pointer' }}><b>Did this rule work?</b> {t.verdict}</summary>
      <div style={{ overflowX: 'auto', marginTop: 6 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
          <thead><tr style={{ color: 'var(--mc-text-4)', fontSize: 12.5 }}>
            <th style={{ ...cell, textAlign: 'left', fontWeight: 600 }}>Middle result against the {m === 'US' ? 'S&P 500' : 'Nifty 50'}, points · % that beat it</th>
            {['5', '20', '60'].map((h) => <th key={h} style={{ ...cell, fontWeight: 600 }}>{h} sessions</th>)}<th style={{ ...cell, fontWeight: 600 }}>Cases</th></tr></thead>
          <tbody>
            <Cells label="Strong close, all" title="Every company on every session that met the rule of this list" s={t.strong} />
            <Cells label="· confirmed Stage 2" title="Weekly Stage 2 on that day" s={t.stage2} />
            <Cells label="· early 2A" title="Early Stage 2 on that day" s={t.stage2A} />
            <Cells label="Ordinary day, same kind of stock" title="The same liquid Stage 2 / 2A companies on every 10th session, without a strong close" s={t.ordinary} />
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 4 }}>
        {day(t.from)} {t.from?.slice(0, 4)} to {day(t.to)} {t.to?.slice(0, 4)}. Bought at the next session's open, sold at the close, less {t.cost}% assumed for costs. The index is measured from the close of the signal day. A company counts once in 20 sessions.
        By half: {t.halves.map((h) => `${h.from.slice(0, 7)} to ${h.to.slice(0, 7)} ${pts(h.strong.median)} (ordinary ${pts(h.ordinary.median)})`).join(' · ')}.
        Only companies still listed today are in it, so real results were probably a little worse.{part ? ` ${t.read.toLocaleString('en-US')} of ${t.companies.toLocaleString('en-US')} companies read so far.` : ''}
      </div>
    </details>
  );
}

function List({ m, side, owned }: { m: Mk; side: Side | null; owned: (m: Mk, t: string) => boolean }) {
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState('');
  const rows = side?.rows || [];
  const copy = async () => {
    try { await navigator.clipboard.writeText(rows.map((r) => (m === 'IN' ? `NSE:${r.t}` : r.t)).join(',')); setCopied('Copied'); }
    catch { setCopied('Copy was blocked'); }
    setTimeout(() => setCopied(''), 2500);
  };
  const thin = side?.of != null && side.universe ? side.of < side.universe * 0.5 : false;
  return (
    <div data-testid={`strong-${m}`} style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', alignItems: 'baseline', marginBottom: 4 }}>
        <b style={{ fontSize: 15, color: 'var(--mc-text-2)' }}>{m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}{side?.ok ? ` · ${rows.length}` : ''}</b>
        <span style={small}>{side?.session ? `close of ${day(side.session)} · ${STRONG_LIQ_TEXT[m]}` : ''}</span>
        {rows.length ? <button type="button" onClick={copy} title="Copies the tickers for a TradingView watchlist"
          style={{ marginLeft: 'auto', border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-text-3)', borderRadius: 8, fontSize: 12.5, padding: '1px 8px', cursor: 'pointer' }}>{copied || 'Copy tickers'}</button> : null}
      </div>
      {side?.behind ? <div style={{ fontSize: 13.5, color: 'var(--mc-warn)' }}>⚠ {day(side.expected)} has closed but its prices are not in yet. This is the session before.</div> : null}
      {side?.session && thin ? <div style={{ fontSize: 13.5, color: 'var(--mc-warn)' }}>⚠ {side.of?.toLocaleString('en-US')} of {side.universe?.toLocaleString('en-US')} companies read so far, names can be missing.</div> : null}
      {!side ? <div style={small}>Reading the last session…</div>
        : !side.ok ? <div style={{ fontSize: 14, color: 'var(--mc-warn)' }}>Could not be read: {side.error || 'no answer'}.</div>
        : !side.session ? <div style={small}>The day range is filled by the next data build.</div>
        : !rows.length ? <div style={small}>No liquid Stage 2 stock closed up 4% near its high that day.</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead><tr style={{ color: 'var(--mc-text-4)', fontSize: 12.5 }}>
                <th style={{ ...cell, textAlign: 'left', fontWeight: 600 }}>Stock</th>
                <th style={{ ...cell, fontWeight: 600 }} title="2 = confirmed weekly Stage 2. 2A = early: above the 50-day and a 30-week average that is not falling, but not yet confirmed by two weekly closes.">Stage</th>
                <th style={{ ...cell, fontWeight: 600 }}>Day</th>
                <th style={{ ...cell, fontWeight: 600 }} title="Daily closing range: (close − low) ÷ (high − low). 100% = closed on the high of the day.">DCR</th>
                <th style={{ ...cell, fontWeight: 600 }} title="Close × shares traded that day. The list is sorted by this.">Traded</th>
                <th style={{ ...cell, fontWeight: 600 }} title="Close against the 30-week average. More than about 20% above is extended.">vs 30W</th>
              </tr></thead>
              <tbody>{(all ? rows : rows.slice(0, SHOWN)).map((r) => (
                <tr key={r.t} style={{ borderTop: '1px solid var(--mc-border-2)' }}>
                  <td style={{ ...cell, textAlign: 'left', maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    <NavLink href={`/command-center?symbol=${encodeURIComponent(r.t)}&market=${m}`} title={[r.n, r.ind].filter(Boolean).join(' · ')} style={{ color: 'var(--mc-text-1)', fontWeight: 800, textDecoration: 'none' }}>{r.t}</NavLink>
                    {owned(m, r.t) ? <span title="You own this" style={{ marginLeft: 5 }}>💼</span> : null}
                    <span style={{ ...small, marginLeft: 6 }}>{r.n}</span>
                  </td>
                  <td style={{ ...cell, color: r.stage === '2' ? 'var(--mc-bullish)' : 'var(--mc-cyan)', fontWeight: 700 }} title={r.stage === '2' ? `Confirmed Stage 2${r.weeks != null ? ` for ${r.weeks} weeks` : ''}` : 'Early Stage 2, not confirmed by two weekly closes yet'}>{r.stage}</td>
                  <td style={{ ...cell, color: 'var(--mc-bullish)', fontWeight: 700 }}>+{r.chg.toFixed(1)}%</td>
                  <td style={cell}>{Math.round(r.dcr)}%</td>
                  <td style={cell}>{value(m, r.value)}</td>
                  <td style={{ ...cell, color: r.vsMa30 > 20 ? 'var(--mc-warn)' : 'var(--mc-text-3)' }}>+{r.vsMa30.toFixed(0)}%</td>
                </tr>
              ))}</tbody>
            </table>
            {rows.length > SHOWN ? <button type="button" onClick={() => setAll((v) => !v)} style={{ border: 0, background: 'transparent', color: 'var(--mc-cyan)', fontSize: 13.5, fontWeight: 700, padding: '4px 6px', cursor: 'pointer' }}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button> : null}
          </div>
        )}
      {side?.ok ? <WhyMissing testId={`strong-why-${m}`} scope={side.session ?? ''} style={{ marginTop: 8 }} check={(q) => askWhy(`/api/v1/home/strong-closes?market=${m}&why=${encodeURIComponent(q)}`)} /> : null}
      {side?.test ? <Test m={m} t={side.test} /> : null}
    </div>
  );
}

export default function StrongCloses({ show, owned }: { show: (m: Mk) => boolean; owned: (m: Mk, t: string) => boolean }) {
  const [d, setD] = useState<Record<Mk, Side> | null>(null);
  useEffect(() => {
    let alive = true;
    const read = async () => {
      const bad: Side = { ok: false, error: 'no answer' };
      const j = await fetch('/api/v1/home/strong-closes', { cache: 'no-store', signal: AbortSignal.timeout(30_000) }).then((r) => r.json()).catch(() => null);
      if (!alive) return;
      // a failed re-read keeps the list already shown
      setD((old) => (j?.IN && j?.US ? { IN: j.IN, US: j.US } : old ?? { IN: bad, US: bad }));
    };
    void read();
    const t = setInterval(() => { if (!document.hidden) void read(); }, 10 * 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return (
    <section id="home-strong" data-testid="home-strong" style={{ border: '1px solid var(--mc-border-2)', borderRadius: 14, background: 'var(--mc-bg-1)', padding: '14px 16px', minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', alignItems: 'baseline', marginBottom: 8 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900, color: 'var(--mc-text-1)' }}>🔥 Strong closes in Stage 2 / 2A</h2>
        <span style={small}>up 4%+, closed in the top fifth of the day (DCR above 80%), most traded first · a scan, not a buy call</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '14px 28px' }}>
        {show('IN') ? <List m="IN" side={d?.IN ?? null} owned={owned} /> : null}
        {show('US') ? <List m="US" side={d?.US ?? null} owned={owned} /> : null}
      </div>
    </section>
  );
}

'use client';
// zzz1416 — Home section 5: do the signals work, and what do the owner's own trades show? Describes the past; it gives no advice.
import { useState, type CSSProperties } from 'react';
import NavLink from '@/components/NavLink';
import type { ScoreRow } from '@/lib/signal-scorecard';
import type { Decisions } from './useDecisions';
import { STATUS_WORD, type SignalStatus } from '@/lib/signal-stats';

const box: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 14, background: 'var(--mc-bg-1)', padding: '14px 16px', minWidth: 0 };
const small: CSSProperties = { fontSize: 13.5, color: 'var(--mc-text-3)', lineHeight: 1.45 };
const n1 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`);
const inr = (v: number) => `${v < 0 ? '−' : ''}₹${Math.abs(v) >= 1e5 ? `${(Math.abs(v) / 1e5).toFixed(2)} L` : Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const usd = (v: number) => `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const tone = (v: number | null | undefined) => (v == null || v === 0 ? 'var(--mc-text-2)' : v > 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)');
const COLOR: Record<SignalStatus, string> = { WORKS: 'var(--mc-bullish)', NO_EDGE: 'var(--mc-text-2)', RETIRED: 'var(--mc-bearish)', EARLY: 'var(--mc-text-4)' };
const dm = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
const H = ({ children }: { children: string }) => <h2 style={{ margin: '0 0 2px', fontSize: 18, fontWeight: 800, color: 'var(--mc-text-1)' }}>{children}</h2>;
const cell: CSSProperties = { padding: '6px 10px 6px 0', verticalAlign: 'top', whiteSpace: 'nowrap' };

function Row({ r }: { r: ScoreRow }) {
  const [open, setOpen] = useState(false);
  const few = r.n < 30;
  return (<>
    <tr style={{ borderTop: '1px solid var(--mc-border-1)' }}>
      <td style={{ ...cell, whiteSpace: 'normal', minWidth: 180 }}><button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ border: 0, background: 'transparent', padding: 0, font: 'inherit', fontWeight: 800, color: 'var(--mc-text-1)', textAlign: 'left', cursor: 'pointer' }}>{r.market === 'IN' ? '🇮🇳' : '🇺🇸'} {r.name} <span aria-hidden style={{ color: 'var(--mc-text-4)' }}>{open ? '▴' : '▾'}</span></button></td>
      <td style={cell}><b style={{ color: COLOR[r.status] }}>{STATUS_WORD[r.status]}</b></td>
      <td style={{ ...cell, textAlign: 'right' }}>{r.n.toLocaleString('en-GB')}</td>
      <td style={{ ...cell, textAlign: 'right' }}>{few ? 'not enough' : n1(r.mid)}</td>
      <td style={{ ...cell, textAlign: 'right' }}>{few ? '—' : <><b style={{ color: r.status === 'WORKS' || r.status === 'RETIRED' ? tone(r.edge) : 'var(--mc-text-2)' }}>{n1(r.edge)}</b>{r.lo != null && r.hi != null ? <span style={{ color: 'var(--mc-text-4)' }}> ({n1(r.lo)} to {n1(r.hi)})</span> : null}</>}</td>
      <td style={{ ...cell, textAlign: 'right' }}>{few || r.beat == null ? '—' : `${r.beat}%`}</td>
    </tr>
    {open ? <tr><td colSpan={6} style={{ padding: '0 0 10px', ...small, whiteSpace: 'normal' }}>{r.note} Compared with {r.vs}.{r.from && r.to ? ` ${dm(r.from)} to ${dm(r.to)}.` : ''}{r.brier != null ? ` Prediction error of its hit rate (Brier): ${r.brier.toFixed(3)}; a coin scores 0.250, lower is better.` : ''}{r.halfLife != null ? ` Half of the effect came within ${r.halfLife} sessions.` : ''}</td></tr> : null}
  </>);
}

export function Scorecard({ d, show }: { d: Decisions | null | undefined; show: (m: 'IN' | 'US') => boolean }) {
  const rows = (d?.scorecard || []).filter((r) => show(r.market));
  const reg = d?.regime;
  return (
    <section data-testid="home-scorecard" style={box}>
      <H>🎯 Do these signals work?</H>
      <div style={{ ...small, marginBottom: 8 }}>Each signal is judged by its own past: points against the index over the next 20 sessions, then against ordinary days or lower grades. &quot;Helped&quot; needs the whole 90% range above zero and at least a year of separate months.</div>
      {d === undefined ? <div style={small}>Reading the records…</div> : !rows.length ? <div style={small}>The records could not be read.</div> : (
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, color: 'var(--mc-text-2)', fontVariantNumeric: 'tabular-nums' }}>
          <thead><tr style={{ fontSize: 12.5, color: 'var(--mc-text-4)', textAlign: 'right' }}><th style={{ textAlign: 'left' }}>Signal</th><th style={{ textAlign: 'left' }}>Verdict</th><th style={{ paddingRight: 10 }}>Cases</th><th style={{ paddingRight: 10 }}>Middle, against index</th><th style={{ paddingRight: 10 }}>Better than comparison (90% range)</th><th style={{ paddingRight: 10 }}>Beat index</th></tr></thead>
          <tbody>{rows.map((r) => <Row key={r.id} r={r} />)}</tbody>
        </table></div>
      )}
      {reg ? <div style={{ ...small, marginTop: 10 }}>{(['IN', 'US'] as const).filter(show).map((m) => reg[m] ? <div key={m}><b style={{ color: 'var(--mc-text-2)' }}>{m === 'IN' ? '🇮🇳 Nifty 50' : '🇺🇸 S&P 500'} calm / stormy model:</b> {reg[m]!.calmNow}% chance of the calm state now. Tested over {reg[m]!.years} years: {reg[m]!.verdict}</div> : null)}</div> : null}
      <div style={{ ...small, fontSize: 13, color: 'var(--mc-text-4)', marginTop: 8 }}>Only companies listed today are in these tests; the ones that failed are missing. That flatters buy signals and makes selling look worse than it was.</div>
    </section>
  );
}

export function Mirror({ d, market = 'IN' }: { d: Decisions | null | undefined; market?: 'IN' | 'US' }) {
  const us = market === 'US', b = us ? d?.us?.behaviour : d?.behaviour, pending = us ? d?.us?.pending : d?.pending, cash = us ? usd : inr;
  return (
    <section data-testid={us ? 'home-mirror-us' : 'home-mirror'} style={box}>
      <H>{us ? '🪞 Your habits (US trades)' : '🪞 Your habits (India trades)'}</H>
      <div style={{ ...small, marginBottom: 8 }}>From your {us ? 'IBKR statement' : 'Zerodha tradebook'}{b?.from && b?.to ? `, ${dm(b.from)} to ${dm(b.to)}` : ''}.{us && d?.us?.left.length ? ` Left out, no price history that fits the trades: ${d.us.left.join(', ')}.` : ''}</div>
      {d === undefined ? <div style={small}>Reading your trades…</div> : us && d?.us && !d.us.has ? <div style={{ fontSize: 14, color: 'var(--mc-text-2)', lineHeight: 1.5 }}>Your IBKR import has holdings but no trade dates. In IBKR open Performance &amp; Reports, Statements, Activity Statement, choose a custom period and download the CSV. Then read it in <NavLink href="/us-portfolio-book" style={{ color: 'var(--mc-cyan)', fontWeight: 700 }}>US Portfolio Book, Manage tab</NavLink> with “Read trades only”.</div>
        : !b ? <div style={small}>{pending ? 'Being worked out from your trades now (a few minutes). Open Home again later.' : us ? 'The US trades could not be read.' : 'No tradebook to read.'}</div> : (
        <div style={{ display: 'grid', gap: 12, fontSize: 14, color: 'var(--mc-text-2)', lineHeight: 1.45 }}>
          <div><b style={{ color: 'var(--mc-text-1)' }}>Sell signals you held through</b>
            {b.signals.kept.done < 10 ? <div>Not enough yet ({b.signals.kept.done} finished).</div> : <div>{b.signals.kept.done} times you kept at least half your shares 3 sessions after the signal. Over the next 20 sessions the middle move was <b style={{ color: tone(b.signals.kept.mid) }}>{n1(b.signals.kept.mid)}%</b>, {b.signals.kept.worse}% went lower, and all together it {b.signals.kept.amount < 0 ? 'cost' : 'gained'} <b style={{ color: tone(b.signals.kept.amount) }}>{cash(Math.abs(b.signals.kept.amount))}</b>.{b.signals.sold.done >= 10 ? ` In the ${b.signals.sold.done} cases where you had sold, the middle move afterwards was ${n1(b.signals.sold.mid)}%.` : ''}</div>}
            {b.signals.worst.length ? <div style={small}>Most costly: {b.signals.worst.slice(0, 4).map((c) => `${c.symbol} ${dm(c.date)} (${cash(c.amount!)})`).join(', ')}.</div> : null}
            <div style={{ ...small, fontSize: 13, color: 'var(--mc-text-4)' }}>The rule exists since 7 Dec 2026. Earlier cases show what it would have said, not a signal you ignored.</div></div>
          <div><b style={{ color: 'var(--mc-text-1)' }}>Buying after a fast run</b>
            {b.chase.after.n < 20 ? <div>Not enough yet: {b.chase.after.n} buys came within 5 sessions of a 20% rise.</div> : <div>{b.chase.after.n} buys came after a rise of 20% or more in 5 sessions: <b style={{ color: tone(b.chase.after.mid) }}>{n1(b.chase.after.mid)}</b> points against the {us ? 'Russell 2000' : 'Smallcap 100'} after 20 sessions ({b.chase.after.beat}% beat it). Your {b.chase.other.n} other buys: <b style={{ color: tone(b.chase.other.mid) }}>{n1(b.chase.other.mid)}</b> ({b.chase.other.beat}%).</div>}</div>
          <div><b style={{ color: 'var(--mc-text-1)' }}>How long you hold</b>
            {b.hold.winners.n + b.hold.losers.n < 20 ? <div>Not enough closed positions yet.</div> : <div>Winners: {b.hold.winners.days} days, {n1(b.hold.winners.pct)}% (middle of {b.hold.winners.n}). Losers: {b.hold.losers.days} days, {n1(b.hold.losers.pct)}% (middle of {b.hold.losers.n}). {b.hold.winShare}% of sales were at a profit.{b.hold.losers.days! > b.hold.winners.days! * 1.2 ? ' You keep losers longer than winners.' : b.hold.winners.days! > b.hold.losers.days! * 1.2 ? ' You keep winners longer than losers.' : ' About the same time for both.'}</div>}</div>
          {b.unread ? <div style={{ ...small, fontSize: 13, color: 'var(--mc-text-4)' }}>{b.unread} companies have no usable daily prices and are left out.</div> : null}
        </div>
      )}
    </section>
  );
}

export function Links({ d, show }: { d: Decisions | null | undefined; show: (m: 'IN' | 'US') => boolean }) {
  const rows = (d?.links || []).filter((x) => show(x.market));
  if (!d) return null;   // only a link a document states
  return (
    <section data-testid="home-links" style={box}>
      <H>🔗 Companies tied to your holdings</H>
      <div style={{ ...small, marginBottom: 6 }}>Only ties a company document states, with the sentence. News on the one can matter for the other.</div>
      {!rows.length ? <div style={{ ...small, fontSize: 13.5 }}>{d.links ? 'No stored company document names a tie with one of your holdings yet.' : 'The documents could not be read just now.'}</div> : null}
      {rows.slice(0, 12).map((x) => <div key={`${x.market}:${x.holding}|${x.other}`} style={{ padding: '6px 0', borderTop: '1px solid var(--mc-border-1)', fontSize: 14 }}><b style={{ color: 'var(--mc-text-1)' }}>{x.holding} ↔ {x.name}</b><div style={small}>“{x.line}”{x.date ? ` (${dm(x.date)})` : ''}</div></div>)}
    </section>
  );
}

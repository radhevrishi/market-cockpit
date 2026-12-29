'use client';
// zzz1485 — week, month and year of the book. The kept review shows at once; an old one is built again in the background.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import NavLink from '@/components/NavLink';
import { ACT_WORD } from '@/lib/action-list';
import { TRADE_WORD } from '@/lib/autopilot';
import { against, type Period, type Review } from '@/lib/review';

const card: CSSProperties = { background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderRadius: 9, padding: 16, breakInside: 'avoid', marginBottom: 12 };
const h: CSSProperties = { fontSize: 15.5, fontWeight: 800, color: 'var(--mc-text-1)', margin: '0 0 8px' }, dim: CSSProperties = { fontSize: 13.5, color: 'var(--mc-text-3)', lineHeight: 1.5 };
const NAME = { IN: 'India', US: 'USA' } as const, tone = (v: number) => (v > 0 ? 'var(--mc-bullish)' : v < 0 ? 'var(--mc-bearish)' : 'var(--mc-text-2)');
const pc = (v: number, n = 1) => `${v > 0 ? '+' : ''}${v.toFixed(n)}%`, dd = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const co = (m: 'IN' | 'US', t: string) => `/stock-sheet?ticker=${encodeURIComponent(t)}&market=${m}`;
const Co = ({ m, t }: { m: 'IN' | 'US'; t: string }) => <NavLink href={co(m, t)} style={{ color: 'var(--mc-text-1)', fontWeight: 700, textDecoration: 'none' }}>{t}</NavLink>;
const Row = ({ children }: { children: ReactNode }) => <li style={{ display: 'flex', gap: 10, justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', padding: '5px 0', borderTop: '1px solid var(--mc-border-1)', fontSize: 14.5 }}>{children}</li>;
const List = ({ children }: { children: ReactNode }) => <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{children}</ul>;
const get = async (q: string, ms: number): Promise<any> => { const r = await fetch(`/api/v1/review?${q}`, { cache: 'no-store', signal: AbortSignal.timeout(ms) }); return r.ok ? r.json() : null; };
const LABEL: Record<Period, string> = { week: 'Week', month: 'Month', year: 'Year' };

export default function ReviewView({ onPeriod }: { onPeriod?: (p: Period) => void }) {
  const [p, setP] = useState<Period>('week'), [r, setR] = useState<Partial<Record<Period, Review | null>>>({}), [busy, setBusy] = useState<Period | null>(null), [err, setErr] = useState('');
  const go = (x: Period, write = true) => { setP(x); onPeriod?.(x); if (write) { const u = new URL(location.href); u.searchParams.set('p', x); history.replaceState(history.state, '', u); } };
  useEffect(() => { const x = new URLSearchParams(location.search).get('p'); if (x === 'month' || x === 'year') go(x, false); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = async (x: Period) => { setBusy(x); setErr(''); try { const j = await get(`p=${x}&fresh=1`, 280_000); if (!j?.ok) throw 0; setR((o) => ({ ...o, [x]: j.r })); } catch { setErr('The review could not be built just now. Try again in a minute.'); } finally { setBusy(null); } };
  useEffect(() => {
    let on = true; if (r[p] !== undefined) return;
    void get(`p=${p}`, 20_000).then((j) => { if (!on) return; setR((o) => ({ ...o, [p]: j?.r ?? null })); if (j?.old !== false) void fresh(p); }).catch(() => { if (on) void fresh(p); });
    return () => { on = false; };
  }, [p]);   // eslint-disable-line react-hooks/exhaustive-deps
  const x = r[p], b = (on: boolean): CSSProperties => ({ minHeight: 38, padding: '0 16px', borderRadius: 8, border: `1px solid ${on ? 'var(--mc-cyan)' : 'var(--mc-border-2)'}`, background: on ? 'var(--mc-bg-3)' : 'transparent', color: on ? 'var(--mc-text-1)' : 'var(--mc-text-3)', fontSize: 14.5, fontWeight: 700, cursor: 'pointer' });
  return (
    <div data-testid="review" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0 14px' }}>
        {(['week', 'month', 'year'] as Period[]).map((k) => <button key={k} type="button" aria-pressed={p === k} onClick={() => go(k)} style={b(p === k)}>{LABEL[k]}</button>)}
        <button type="button" onClick={() => void fresh(p)} disabled={!!busy} style={{ ...b(false), fontWeight: 600 }}>{busy === p ? 'Building…' : 'Build again'}</button>
        <span style={dim}>{x ? `${x.span.label}, ${dd(x.span.from)} to ${dd(x.span.to)}. Built ${new Date(x.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })}.` : busy ? 'The first build takes up to two minutes.' : ''}</span>
      </div>
      {err && <div role="alert" style={{ ...dim, color: 'var(--mc-warn)', marginBottom: 10 }}>{err}</div>}
      {x && <Body r={x} />}
    </div>
  );
}

function Body({ r }: { r: Review }) {
  const year = r.span.p === 'year', word = year ? 'this year' : r.span.p === 'month' ? 'in the month' : 'this week';
  return (
    <div style={{ columnWidth: 420, columnGap: 12 }}>
      {year && r.year.map((y) => (
        <section key={y.m} style={card}>
          <h2 style={h}>{NAME[y.m]}: your trades and holdings</h2>
          {y.pct != null ? <div style={{ fontSize: 26, fontWeight: 800, color: tone(y.pct) }}>{pc(y.pct)}{y.idx != null && <span style={{ ...dim, marginLeft: 10 }}>{y.index} {pc(y.idx)}, you were {against(y.pct, y.idx)}</span>}</div> : null}
          {y.closed > 0 && <p style={{ ...dim, margin: '6px 0' }}>{y.closed} companies sold in full or in part, {y.won} of them with a gain.</p>}
          {y.best.length > 0 && <><b style={{ fontSize: 13.5 }}>Best sales</b><List>{y.best.map((s) => <Row key={s.t}><Co m={y.m} t={s.t} /><span style={{ color: tone(s.pnl) }}>{s.pct != null ? pc(s.pct, 0) : 'gain'}</span></Row>)}</List></>}
          {y.worst.length > 0 && <><b style={{ fontSize: 13.5, display: 'block', marginTop: 8 }}>Worst sales</b><List>{y.worst.map((s) => <Row key={s.t}><Co m={y.m} t={s.t} /><span style={{ color: tone(s.pnl) }}>{s.pct != null ? pc(s.pct, 0) : 'loss'}</span></Row>)}</List></>}
          {y.note && <p style={{ ...dim, margin: '8px 0 0' }}>{y.note}</p>}
          <p style={{ ...dim, margin: '8px 0 0' }}>The return counts when money went in and out. The index line puts the same money into the index on the same days.</p>
        </section>
      ))}
      {r.parts.map((p) => (
        <section key={p.m} style={card}>
          <h2 style={h}>{NAME[p.m]}: the companies you hold now, {word}</h2>
          {p.pct == null ? <div style={dim}>No prices to compare.</div> : <>
            <div style={{ fontSize: 26, fontWeight: 800, color: tone(p.pct) }}>{pc(p.pct)}{p.idx != null && <span style={{ ...dim, marginLeft: 10 }}>{p.index} {pc(p.idx)}, you were {against(p.pct, p.idx)}</span>}</div>
            <List>{[...p.up, ...p.down].map((s) => <Row key={s.t}><span><Co m={p.m} t={s.t} /> <span style={dim}>{s.n !== s.t ? s.n : ''}</span></span><span><b style={{ color: tone(s.pct) }}>{pc(s.pct)}</b> <span style={dim}>{s.part > 0 ? '+' : ''}{s.part.toFixed(2)} points of the total</span></span></Row>)}</List>
            <p style={{ ...dim, margin: '8px 0 0' }}>Today&apos;s share counts at the prices of then and now, without buys and sells in between.{p.read < p.of ? ` ${p.of - p.read} of ${p.of} have no price at the start and are left out.` : ''}{p.end ? ` Last close ${dd(p.end)}.` : ''}</p>
          </>}
        </section>
      ))}
      <section style={card}>
        <h2 style={h}>Checklist</h2>
        <List>{r.tasks.map((t) => <Row key={t.id}><span><span aria-hidden style={{ color: t.done ? 'var(--mc-bullish)' : 'var(--mc-warn)', fontWeight: 800, marginRight: 8 }}>{t.done ? '✓' : '○'}</span><NavLink href={t.href} style={{ color: 'var(--mc-text-1)', textDecoration: 'none' }}>{t.text}</NavLink><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{t.done ? 'done' : 'open'}</span></span><span style={dim}>{t.how}</span></Row>)}</List>
        <p style={{ ...dim, margin: '8px 0 0' }}>Ticks itself from what the portal knows. Nothing to click here.</p>
      </section>
      <section style={card}>
        <h2 style={h}>Decisions still open ({r.open.length})</h2>
        {r.open.length ? <List>{r.open.slice(0, 14).map((o) => <Row key={`${o.m}${o.t}${o.act}`}><span><b>{ACT_WORD[o.act]}</b> <Co m={o.m} t={o.t} /></span><span style={{ ...dim, flex: '1 1 220px' }}>{o.todo}</span></Row>)}</List> : <div style={dim}>{r.gaps.includes('action list') ? 'The action list could not be read.' : r.gaps.includes('part of the action list') ? 'None so far, but not everything could be read. Home says what is missing.' : 'None. Every sell, trim, add and buy is decided.'}</div>}
        {r.waiting.length > 0 && <p style={{ ...dim, margin: '10px 0 0' }}>Watch marks older than three months: {r.waiting.slice(0, 20).map((w, i) => <span key={w.m + w.t}>{i ? ', ' : ''}<Co m={w.m} t={w.t} /></span>)}</p>}
      </section>
      <section style={card}>
        <h2 style={h}>Trades {word}</h2>
        {r.trades.length ? <List>{r.trades.slice(0, 30).map((t) => <Row key={t.id}><span>{TRADE_WORD[t.k]} <Co m={t.m} t={t.t} /></span><span style={dim}>{dd(t.d)}</span></Row>)}</List> : <div style={dim}>None noted. Trades are noted when your book changes through Zerodha or an Interactive Brokers file (since 29 December 2026).</div>}
        {r.checks.map((c) => <p key={c.days} style={{ ...dim, margin: '8px 0 0' }}>After {c.days} days, {c.good} of {c.n} decisions were right against the index.</p>)}
      </section>
      {r.span.p === 'week' && <section style={card}>
        <h2 style={h}>Next week</h2>
        {r.next.length ? <List>{r.next.slice(0, 20).map((n) => <Row key={n.m + n.t}><Co m={n.m} t={n.t} /><span style={dim}>reports {dd(n.d)}</span></Row>)}</List> : <div style={dim}>{r.gaps.includes('results calendar') ? 'The results calendar could not be read.' : 'None of your companies is in the results calendar.'}</div>}
        {r.shut.map((s) => <p key={s.m + s.d} style={{ ...dim, margin: '8px 0 0' }}>{dd(s.d)}: {s.early ? 'US shares trade only until 19:00.' : `no trading in ${s.m === 'IN' ? 'India' : 'the USA'}.`}</p>)}
      </section>}
      {r.gaps.length > 0 && <p style={{ ...dim, color: 'var(--mc-warn)' }}>Not readable this time: {r.gaps.join(', ')}.</p>}
    </div>
  );
}

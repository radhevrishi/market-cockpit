'use client';
// zzz1463 — the check before a buy, one look for Home, Command Center and the Company page: does the amount fit the real book, how much is
// usual, how much is the most, and which line decides. Figures from lib/buy-check; it speaks about size and risk, never about buying.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BUY_LINES, buyLine, type BuyCheck as Check } from '@/lib/buy-check';
import { middleSize, readBookEur, readChecks, type BookPos, type BookRead } from '@/lib/buy-check-client';

type Mk = 'IN' | 'US';
const TONE = { good: 'var(--mc-bullish)', warn: 'var(--mc-warn)', bad: 'var(--mc-bearish)' } as const;
const eur = (v: number) => `${v < 0 ? '−' : ''}€${Math.abs(Math.round(v)).toLocaleString('en-GB')}`;
const pc = (v: number) => `${v.toFixed(1)}%`;
const field: CSSProperties = { fontSize: 16, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)', minWidth: 0, boxSizing: 'border-box' };
const dim: CSSProperties = { fontSize: 13, color: 'var(--mc-text-3)', lineHeight: 1.5 };

function Row({ k, children }: { k: string; children: ReactNode }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 12px', padding: '6px 0', borderTop: '1px solid var(--mc-border-1)', lineHeight: 1.5 }}><dt style={{ color: 'var(--mc-text-3)', flex: '0 0 130px' }}>{k}</dt><dd style={{ margin: 0, flex: '1 1 170px', color: 'var(--mc-text-1)' }}>{children}</dd></div>;
}

export function BuyResult({ c }: { c: Check }) {
  const l = buyLine(c), r = c.risk, more = c.heldEur > 0 ? ' more' : '', add = r?.ok && r.addEur != null ? Math.round(r.addEur) : null, s = c.sector;
  return (
    <div data-testid="buy-check" data-state={c.state} aria-live="polite" style={{ fontSize: 14 }}>
      <div style={{ borderLeft: `4px solid ${TONE[l.tone]}`, paddingLeft: 10, margin: '8px 0' }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: TONE[l.tone] }}>{l.word}</div>
        <div style={{ color: 'var(--mc-text-1)', lineHeight: 1.5 }}>{l.text}</div>
      </div>
      {c.warnings.map((w) => <div key={w} style={{ color: 'var(--mc-warn)', lineHeight: 1.5, marginBottom: 4 }}>⚠ {w}</div>)}
      <dl style={{ margin: '6px 0 0' }}>
        <Row k="Its part of the book">{pc(c.name.before)} → <b>{pc(c.name.after)}</b></Row>
        {s && <Row k={s.label}>{pc(s.before)} → <b>{pc(s.after)}</b>{s.names.length ? <div style={dim}>With {s.names.slice(0, 5).join(', ')}{s.names.length > 5 ? ` and ${s.names.length - 5} more` : ''}</div> : <div style={dim}>You own no other share of this group.</div>}</Row>}
        {add != null && <Row k="On a bad day"><b>{add < 0 ? `${eur(-add)} less lost` : `${eur(add)} more lost`}</b><div style={dim}>Average of the worst 1 day in 20. The same {eur(c.amount)} spread over your present shares: {eur(r!.bookEur ?? 0)}.</div></Row>}
        {c.fallPct != null && c.lossEur != null && <Row k={`If it falls ${c.fallPct.toFixed(0)}%`}><b>{eur(c.lossEur)} lost</b>{c.heldEur > 0 ? <span style={dim}> with what you already hold</span> : null}</Row>}
        {c.alike.length > 0 && <Row k="Moves most like">{c.alike.map((a) => `${a.key} ${a.corr.toFixed(2)}`).join(', ')}<div style={dim}>1 = always together, 0 = no link.{c.market === 'IN' ? ' In India these links often fade within a year, so they only give a hint.' : ''}</div></Row>}
      </dl>
      <details style={{ marginTop: 6 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--mc-cyan)', fontWeight: 700, padding: '6px 0', fontSize: 13.5 }}>Why at most {eur(c.maxEur ?? 0)}{more}?</summary>
        {c.limits.map((x) => <div key={x.id} style={{ display: 'flex', gap: 10, padding: '4px 0', color: x.id === c.by ? 'var(--mc-text-1)' : 'var(--mc-text-3)', fontWeight: x.id === c.by ? 700 : 400, lineHeight: 1.45 }}><span style={{ flex: 1 }}>{x.text[0].toUpperCase() + x.text.slice(1)}</span><span style={{ whiteSpace: 'nowrap' }}>{x.maxEur < BUY_LINES.least ? 'no room' : `${eur(x.maxEur)}${more}`}</span></div>)}
        {c.unknown.length > 0 && <div style={{ color: 'var(--mc-warn)' }}>Not known: {c.unknown.join(', ')}.</div>}
        <div style={dim}>The smallest line counts. The usual size gives this share the risk of an average holding: a wilder share gets less money. Based on one past year; the lines are rules of thumb, not proven best values. Taxes and fees are not in it.</div>
      </details>
    </div>
  );
}

/** With `positions` it uses the book the page already read; without, it reads the book itself. With `sym` the ticker is fixed. */
export default function BuyCheck({ positions, sym, market }: { positions?: readonly BookPos[]; sym?: string; market?: Mk }) {
  const [book, setBook] = useState<BookRead | string | null>(positions ? { positions: [...positions], gaps: [] } : null);
  const [t, setT] = useState(''), [m, setM] = useState<Mk>(market ?? 'IN'), [amt, setAmt] = useState<string | null>(null), [r, setR] = useState<Check | string | null>(null), run = useRef(0), [turn, setTurn] = useState(0);
  useEffect(() => { if (positions) { setBook({ positions: [...positions], gaps: [] }); return undefined; } let on = true; setBook(null); readBookEur().then((b) => on && setBook(b)).catch((e) => on && setBook(String(e?.message || e))); return () => { on = false; }; }, [positions, turn]);
  const pos = book && typeof book !== 'string' ? book.positions : null, first = pos?.length ? middleSize(pos) : 1000, amount = amt === null ? first : Number(amt.replace(/,/g, ''));
  const ask = useCallback((s: string, k: Mk, v: number) => {
    if (!pos?.length) return; if (!s) { setR('Enter a ticker.'); return; } if (!(v >= 100 && v <= 100_000)) { setR('Enter an amount from €100 to €100,000.'); return; }
    const me = ++run.current; setR('Reading a year of prices…');
    readChecks(pos, [`${k}:${s}`], v).then((x) => { if (me === run.current) setR(x[0] ?? `${s} is not in our ${k === 'IN' ? 'India' : 'USA'} data.`); }).catch((e) => { if (me === run.current) setR(`Could not be read (${e?.name === 'TimeoutError' ? 'it took too long' : String(e?.message || e)}). Press Check to try again.`); });
  }, [pos]);
  const ready = !!pos?.length;
  useEffect(() => { if (sym && market && ready) ask(sym, market, first); }, [sym, market, ready]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (typeof book === 'string') return <div style={{ color: 'var(--mc-warn)' }}>Your book could not be read: {book}. <button type="button" onClick={() => setTurn((n) => n + 1)} style={{ ...field, fontSize: 14, color: 'var(--mc-cyan)', cursor: 'pointer' }}>Try again</button></div>;
  if (!book) return <div style={dim}>Reading your book…</div>;
  if (!ready) return <div style={dim}>{book.gaps.length ? `Your book could not be read: ${book.gaps.join('; ')}.` : 'No holdings found on this device. Open Portfolio Book once, then come back.'}</div>;
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); ask(sym ?? t.trim().toUpperCase(), market ?? m, amount); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {!sym && <><input aria-label="Ticker" placeholder="Ticker" value={t} onChange={(e) => { setT(e.target.value); setR(null); run.current++; }} style={{ ...field, width: 120 }} />
          <select aria-label="Market" value={m} onChange={(e) => { setM(e.target.value as Mk); setR(null); run.current++; }} style={field}><option value="IN">India</option><option value="US">USA</option></select></>}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--mc-text-3)' }}>€<input aria-label="Amount in euros" inputMode="decimal" value={amt ?? String(first)} onChange={(e) => setAmt(e.target.value)} style={{ ...field, width: 96 }} /></label>
        <button type="submit" style={{ ...field, color: 'var(--mc-cyan)', fontWeight: 700, cursor: 'pointer' }}>Check</button>
      </form>
      {book.gaps.length > 0 && <div style={{ color: 'var(--mc-warn)', fontSize: 13, marginTop: 6 }}>Not counted: {book.gaps.join('; ')}.</div>}
      {typeof r === 'string' ? <div role="status" style={{ ...dim, marginTop: 8 }}>{r}</div> : r ? <BuyResult c={r} /> : !sym ? <div style={{ ...dim, marginTop: 6 }}>Shows if the amount fits your book, how much is usual and how much is the most. {eur(first)} is your middle holding.</div> : null}
    </div>
  );
}

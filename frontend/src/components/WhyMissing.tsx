'use client';
// zzz1415 — one small box for every list: "Why is a name missing?" Type a ticker or company, see each rule with its figure.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { WhyAnswer } from '@/lib/why-missing';

const HEAD: Record<WhyAnswer['verdict'], string> = { listed: 'var(--mc-bullish)', hidden: 'var(--mc-warn)', absent: 'var(--mc-text-2)', choose: 'var(--mc-text-2)' };
const btn: CSSProperties = { border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-text-2)', borderRadius: 8, fontSize: 13, fontWeight: 700, padding: '4px 10px', cursor: 'pointer' };

/** `check` answers for the list as it is now. `scope` = filters + the names on screen, as text: when it changes, the same question is
 *  asked again, so an answer never outlives the list it was about. Use `key` for the market, where the question itself is a new one. */
export default function WhyMissing({ check, scope = '', placeholder = 'Ticker or company', testId = 'why-missing', style }: {
  check: (q: string) => WhyAnswer | Promise<WhyAnswer>; scope?: string; placeholder?: string; testId?: string; style?: CSSProperties;
}) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<WhyAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = useRef(0), asked = useRef('');
  const ask = async (text: string) => {
    const t = text.trim();
    if (!t) return;
    const id = ++run.current;
    asked.current = t;
    setBusy(true); setErr('');
    try { const a = await check(t); if (id === run.current) setRes(a); }
    catch (e: any) { if (id === run.current) { setRes(null); setErr(/timeout|abort/i.test(`${e?.name} ${e?.message}`) ? 'No answer in time. Try again.' : `Could not check: ${String(e?.message || e)}`); } }
    if (id === run.current) setBusy(false);
  };
  const latest = useRef(ask);
  latest.current = ask;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (asked.current) void latest.current(asked.current);
  }, [scope]);
  return (
    <details data-testid={testId} style={{ fontSize: 13.5, color: 'var(--mc-text-3)', ...style }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Why is a name missing?</summary>
      <form onSubmit={(e) => { e.preventDefault(); void ask(q); }} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0' }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="Ticker or company to check" autoCapitalize="characters" spellCheck={false}
          style={{ fontSize: 13.5, padding: '4px 9px', borderRadius: 8, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-2)', color: 'var(--mc-text-1)', width: 190, maxWidth: '100%', boxSizing: 'border-box' }} />
        <button type="submit" disabled={busy || !q.trim()} style={btn}>{busy ? 'Checking…' : 'Check'}</button>
      </form>
      <div aria-live="polite">
        {err ? <div style={{ color: 'var(--mc-warn)' }}>{err}</div> : null}
        {res ? <WhyAnswerView a={res} pick={(t) => { setQ(t); void ask(t); }} /> : null}
      </div>
    </details>
  );
}

export function WhyAnswerView({ a, pick }: { a: WhyAnswer; pick?: (t: string) => void }) {
  return (
    <div data-why={a.t} data-verdict={a.verdict} style={{ display: 'grid', gap: 5, lineHeight: 1.45 }}>
      <div style={{ color: HEAD[a.verdict], fontWeight: 800 }}>{a.headline}{a.n && a.n !== a.t ? <span style={{ color: 'var(--mc-text-4)', fontWeight: 400 }}> {a.n}</span> : null}</div>
      {a.options?.length ? <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{a.options.map((o) => <button key={o.q ?? o.t} type="button" style={btn} onClick={() => pick?.(o.q ?? o.t)}>{o.t} <span style={{ fontWeight: 400, color: 'var(--mc-text-4)' }}>{o.n}</span></button>)}</div> : null}
      {a.steps.length ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 3 }}>
          {a.steps.map((s, i) => (
            <li key={i} style={{ display: 'grid', gridTemplateColumns: '16px minmax(0, 1fr)', gap: 6 }}>
              <span aria-label={s.ok == null ? 'note' : s.ok ? 'met' : 'not met'} style={{ color: s.ok == null ? 'var(--mc-text-4)' : s.ok ? 'var(--mc-bullish)' : 'var(--mc-bearish)', fontWeight: 800 }}>{s.ok == null ? '·' : s.ok ? '✓' : '✗'}</span>
              <span><span style={{ color: s.ok === false ? 'var(--mc-text-1)' : 'var(--mc-text-2)', fontWeight: s.ok === false ? 700 : 400 }}>{s.label}</span>{s.detail ? <span style={{ color: 'var(--mc-text-4)' }}>: {s.detail}</span> : null}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

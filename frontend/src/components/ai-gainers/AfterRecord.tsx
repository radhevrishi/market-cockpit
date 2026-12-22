'use client';
// zzz1442 — "What happened after the big day?" for AI Daily Gainers. Shows the stored record only; it never calls a price feed.
import { useEffect, useState } from 'react';
import { C } from './tokens';
import type { GaGroup, GaRecord, GaStat } from '@/lib/gainers-after';

type After = Omit<GaRecord, 'rows'> & { names: number; verdict: string };
const NAME: Record<GaGroup, string> = { NEWS: 'Verified, material news', SMALL: 'Small or unverified news', NONE: 'No news found', BAD: 'Negative news' };

const cell = (s: GaStat) => (s.n < 5 || s.excess == null
  ? <span style={{ color: C.faint }}>{s.n ? `${s.n} so far` : 'none yet'}</span>
  : <span><b style={{ color: s.excess >= 0 ? C.green : C.red }}>{s.excess >= 0 ? '+' : ''}{s.excess}</b> <span style={{ color: C.dim }}>· {s.beat}% beat it · {s.n}</span></span>);

export function AfterRecord({ market }: { market: 'IN' | 'US' }) {
  const [state, setState] = useState<{ m: string; v: After | null; err?: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/v1/ai-gainers/research?market=${market}&after=1`, { signal: AbortSignal.timeout(20_000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { if (live) setState({ m: market, v: j?.after ?? null }); })
      .catch(() => { if (live) setState({ m: market, v: null, err: true }); });
    return () => { live = false; };
  }, [market]);
  if (!state || state.m !== market) return null;
  const v = state.v;
  const box = { border: `1px solid ${C.border}`, borderRadius: 10, background: C.bg, padding: '10px 12px', fontSize: 13, lineHeight: 1.5, color: C.text } as const;
  if (!v) return <section data-testid="gainers-after" style={{ ...box, color: C.dim }}>{state.err ? 'The record of past names could not be read.' : 'What happened after the big day: the record starts tonight. Nothing is stored yet.'}</section>;
  const th = { textAlign: 'left', padding: '4px 8px 4px 0', color: C.dim, fontWeight: 600 } as const, td = { padding: '5px 8px 5px 0', borderTop: `1px solid ${C.border}` } as const;
  return (
    <section data-testid="gainers-after" style={box}>
      <div style={{ fontWeight: 800 }}>What happened after the big day?</div>
      <div style={{ margin: '2px 0 8px' }}>{v.verdict}</div>
      <table style={{ width: '100%', maxWidth: 720, borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead><tr><th style={th}>Label on the day</th><th style={th}>After 5 sessions</th><th style={th}>After 20 sessions</th></tr></thead>
        <tbody>
          <tr><td style={{ ...td, fontWeight: 700 }}>All names</td><td style={td}>{cell(v.all[0])}</td><td style={td}>{cell(v.all[1])}</td></tr>
          {v.groups.map((g) => <tr key={g.g}><td style={td}>{NAME[g.g]}</td><td style={td}>{cell(g.h[0])}</td><td style={td}>{cell(g.h[1])}</td></tr>)}
        </tbody>
      </table>
      <div style={{ marginTop: 8, fontSize: 12, color: C.dim }}>
        Points against the {v.index} over the same days, from the close of the big day, after {v.costPct}% trading costs. The middle name is shown, not the average.
        {' '}{v.names} names kept{v.from ? ` since ${v.from}` : ''}; prices {v.at ? `worked out ${v.at.slice(0, 10)}` : 'are worked out tonight'}. A company counts once in 28 days. The past does not promise anything about the next names.
      </div>
    </section>
  );
}

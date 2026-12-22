'use client';
// zzz1443 — "Does this list work?": one line under a list with its own record after 5, 20 and 60 sessions, details when opened.
import { useEffect, useState } from 'react';
import { sentenceOf, type LrStat, type LrView } from '@/lib/list-record-text';

const mem = new Map<string, Promise<LrView | null>>();
const load = (m: string) => {
  if (!mem.has(m)) mem.set(m, fetch(`/api/v1/list-record?market=${m}`, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error()))).catch(() => { mem.delete(m); return null; }));
  return mem.get(m)!;
};
const sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;
const cell = (s: LrStat) => (!s.n || s.median == null ? <span style={{ color: 'var(--mc-text-3)' }}>none yet</span> : <><b>{sg(s.median)}</b><span style={{ color: 'var(--mc-text-3)' }}> · {s.ahead}% ahead · {s.n}</span></>);

export default function ListRecord({ market, ids }: { market: 'IN' | 'US'; ids: string[] }) {
  const [st, setSt] = useState<{ m: string; v: LrView | null } | null>(null);
  useEffect(() => { let on = true; load(market).then((v) => on && setSt({ m: market, v })); return () => { on = false; }; }, [market]);
  if (!st || st.m !== market) return null;
  const box = { fontSize: 13, lineHeight: 1.5, color: 'var(--mc-text-2)', margin: '6px 0', minWidth: 0, maxWidth: '100%' } as const;
  if (!st.v) return <div data-testid="list-record" style={box}>Does this list work? The record could not be read.</div>;
  const v = st.v, rows = ids.map((id) => v.lists.find((l) => l.id === id)).filter((l): l is LrView['lists'][number] => !!l);
  if (!rows.length) return <div data-testid="list-record" style={box}><b>Does this list work?</b> Its record starts after the next session. Nothing is stored yet.</div>;
  const th = { textAlign: 'left', padding: '4px 10px 4px 0', color: 'var(--mc-text-3)', fontWeight: 700 } as const, td = { padding: '5px 10px 5px 0', borderTop: '1px solid var(--mc-border-1)', verticalAlign: 'top' } as const;
  return (
    <details data-testid="list-record" style={box}>
      <summary style={{ cursor: 'pointer' }}><b>Does this list work?</b> {rows.length > 1 ? `${rows[0].name}: ` : ''}{sentenceOf(rows[0], v.index)}</summary>
      <div style={{ padding: '6px 0 4px 14px', maxWidth: 820 }}>
        <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', fontSize: 12.5, width: '100%' }}>
          <thead><tr>{['List', '5 sessions', '20 sessions', '60 sessions'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((l) => <tr key={l.id}><td style={{ ...td, fontWeight: 700 }}>{l.name}{l.warn ? ' (should fall behind)' : ''}</td>{l.h.map((s, i) => <td key={i} style={td}>{cell(s)}</td>)}</tr>)}</tbody>
        </table></div>
        <p style={{ margin: '8px 0 0', color: 'var(--mc-text-3)' }}>Points against the {v.index}, from the opening price of the next session, after {v.costPct}% trading costs. The middle name is shown, not the average. A name counts once in 60 days. The names are stored after each session and never changed later{v.at ? `; last update ${v.at.slice(0, 10)}` : ''}. The past does not promise anything about the next names.</p>
      </div>
    </details>
  );
}

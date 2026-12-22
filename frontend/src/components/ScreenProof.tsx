'use client';
// zzz1432 — one line under a list: what happened after this same list on past dates (lib/screen-proof, data/screen-proof.json).
// Made by scripts/screen-proof; the figures are fixed and carry their date. A list without a test shows nothing.
import { useEffect, useState } from 'react';
import type { Proof, ProofState } from '@/lib/screen-proof';

type P = Proof & { name: string; bear?: 1 };
type File = { at: string; markets: Record<'IN' | 'US', { from: string; to: string; dates: number; companies: number; cases: number; lists: Record<string, P> }> };
const word = (p: P): [string, string] => (p.s === 'EARLY' ? ['Too few cases to judge', 'var(--mc-text-3)'] : p.s === 'NONE' ? ['No proven edge', 'var(--mc-text-2)']
  : p.s === 'HELPED' ? [p.bear ? 'Did the opposite: names rose more' : 'Did better so far', 'var(--mc-bullish)'] : [p.bear ? 'Warning worked so far' : 'Did worse so far', 'var(--mc-bearish)']);
const sg = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`);
const mon = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const ORDER: Record<ProofState, number> = { HELPED: 0, NONE: 1, EARLY: 2, HURT: 3 };

export default function ScreenProof({ market, id }: { market: 'IN' | 'US'; id: string }) {
  const [f, setF] = useState<File | null>(null), [open, setOpen] = useState(false);
  useEffect(() => { let on = true; import('@/data/screen-proof.json').then((j) => on && setF(j.default as unknown as File)).catch(() => {}); return () => { on = false; }; }, []);
  const M = f?.markets[market], p = M?.lists[id]; if (!f || !M || !p) return null;
  const [w, col] = word(p), other = f.markets[market === 'IN' ? 'US' : 'IN'].lists[id], kind = id.split(':')[0];
  const all = Object.entries(M.lists).filter(([k]) => k.startsWith(`${kind}:`)).sort(([, a], [, b]) => ORDER[a.s] - ORDER[b.s] || (b.x20 ?? -99) - (a.x20 ?? -99));
  const td = { padding: '4px 10px 4px 0', textAlign: 'right' as const, whiteSpace: 'nowrap' as const, fontVariantNumeric: 'tabular-nums' as const };
  return (
    <details data-testid="screen-proof" onToggle={(e) => setOpen(e.currentTarget.open)} style={{ fontSize: 13, color: 'var(--mc-text-2)', margin: '6px 0', lineHeight: 1.5, minWidth: 0, maxWidth: '100%' }}>
      <summary style={{ cursor: 'pointer' }}><b style={{ color: col }}>{w}.</b> After 20 sessions this list was {sg(p.x20)} points against the average company{p.over != null ? `, and ${p.over}% of its names beat the middle one` : ''}.</summary>
      {open && <div style={{ padding: '6px 0 4px 14px', maxWidth: 820 }}>
        <p style={{ margin: '0 0 6px' }}>The live rules were run again on {M.dates} past dates, {mon(M.from)} to {mon(M.to)}, over {M.companies} small and mid caps picked at random. {p.n.toLocaleString('en-GB')} names came up. Likely range: {sg(p.lo)} to {sg(p.hi)} points. After 60 sessions: {sg(p.x60)}.{other ? ` Same list in ${market === 'IN' ? 'the USA' : 'India'}: ${sg(other.x20)}.` : ''}</p>
        <p style={{ margin: '0 0 8px', color: 'var(--mc-text-3)' }}>Bought at the next open, before costs. Failed companies are missing, so weak lists look better than they were. With this many lists, one or two look good by luck. Test date: {f.at}.</p>
        <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr>{['List', '20 sessions', 'Range', '60 sessions', 'Names', 'Result'].map((h, i) => <th key={h} style={{ ...td, textAlign: i % 5 ? 'right' : 'left', color: 'var(--mc-text-3)', fontWeight: 700 }}>{h}</th>)}</tr></thead>
          <tbody>{all.map(([k, q]) => { const [t, c] = word(q); return <tr key={k} style={{ borderTop: '1px solid var(--mc-border-1)', fontWeight: k === id ? 800 : 400 }}><td style={{ ...td, textAlign: 'left', whiteSpace: 'normal', minWidth: 120 }}>{q.name}</td><td style={td}>{sg(q.x20)}</td><td style={td}>{sg(q.lo)} to {sg(q.hi)}</td><td style={td}>{sg(q.x60)}</td><td style={td}>{q.n.toLocaleString('en-GB')}</td><td style={{ ...td, textAlign: 'left', color: c }}>{t}</td></tr>; })}</tbody>
        </table></div>
      </div>}
    </details>
  );
}

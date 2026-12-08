'use client';
// zzz1341 — the Next Cupid chip and panel (lib/transformational/next-cupid): the 12 traits with points, demand vs capacity
// engines, the results proof, the caps, and the score after each reported quarter.
import React from 'react';
import { R, tint } from '@/components/special-situations/radar-tokens';
import type { CupidState, NextCupid } from '@/lib/transformational/next-cupid';

export const cupidColor = (s: number) => (s >= 80 ? R.green : s >= 65 ? R.cyan : s >= 50 ? R.amber : R.grey);
const ST_COL: Record<CupidState, string> = { PASS: R.green, PARTIAL: R.amber, NONE: R.faint, FAIL: R.red };
const ST_WORD: Record<CupidState, string> = { PASS: '✓ Yes', PARTIAL: '◐ Some', NONE: '– Not seen', FAIL: '✗ Against' };
export type HistPoint = { q: string; s: number; at: string };

/** "after Sep 2026: 62 · before: 48 (Jun 2026)" — the score after each reported quarter. */
export function histLine(h: HistPoint[] | undefined): { now: HistPoint; prev: HistPoint | null } | null {
  if (!h || !h.length) return null;
  return { now: h[h.length - 1], prev: h.length > 1 ? h[h.length - 2] : null };
}
export function HistTag({ h }: { h: HistPoint[] | undefined }) {
  const x = histLine(h);
  if (!x || !x.prev) return null;
  const d = x.now.s - x.prev.s;
  return <div style={{ fontSize: 10, whiteSpace: 'nowrap', color: d > 0 ? R.green : d < 0 ? R.red : R.faint }} title={`Re-scored after each result. ${h!.map((p) => `${p.q}: ${p.s}`).join(' → ')}`}>{d > 0 ? '▲' : d < 0 ? '▼' : '='}{Math.abs(d)} vs {x.prev.q}</div>;
}

export function CupidChip({ c, hist, onOpen }: { c: NextCupid | null | undefined; hist?: HistPoint[]; onOpen?: () => void }) {
  if (!c) return <span style={{ fontSize: 11, color: R.faint }} title="No Next Cupid read for this company yet">—</span>;
  if (c.na) return <span style={{ fontSize: 11, color: R.faint }} title={c.verdict}>🧪 n/a</span>;
  const col = cupidColor(c.score);
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen?.(); }}
      title={`${c.verdict}. ${c.engines} of 12 traits with evidence${c.converging ? ' — demand and capacity converging' : ''}. ${c.proof.why}.${c.quarter ? ` Based on results up to ${c.quarter}; re-scored after each result.` : ''} Click for the traits.`}
      style={{ cursor: 'pointer', textAlign: 'left', font: 'inherit', background: tint(col, 10), border: `1px solid ${col}`, borderRadius: 8, padding: '3px 8px', color: R.text }}>
      <div style={{ fontSize: 13, fontWeight: 900, color: col, whiteSpace: 'nowrap' }}>🧪 {c.score}{c.converging ? ' ⚡' : ''}</div>
      <div style={{ fontSize: 10.5, color: R.dim, whiteSpace: 'nowrap' }}>{c.engines}/12 traits</div>
      <div style={{ fontSize: 10.5, whiteSpace: 'nowrap', color: c.proof.state === 'PROVEN' ? R.green : c.proof.state === 'EARLY' ? R.amber : R.faint }}>{c.proof.state === 'PROVEN' ? 'results proving' : c.proof.state === 'EARLY' ? 'results early' : 'no proof yet'}</div>
      <HistTag h={hist} />
    </button>
  );
}

export function CupidPanel({ c, hist }: { c: NextCupid | null | undefined; hist?: HistPoint[] }) {
  if (!c || c.na) return null;
  const col = cupidColor(c.score);
  const cell: React.CSSProperties = { padding: '5px 8px', borderBottom: `1px solid ${R.border}`, verticalAlign: 'top', fontSize: 12 };
  return (
    <div style={{ border: `1px solid ${tint(col, 50)}`, borderRadius: 10, padding: '10px 12px', margin: '4px 0 10px', background: R.bg }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <b style={{ fontSize: 14, color: col }}>🧪 Next Cupid {c.score}/100 · {c.verdict}</b>
        <span style={{ fontSize: 12, color: c.proof.state === 'PROVEN' ? R.green : R.amber }}>{c.proof.why}</span>
        {c.quarter && <span style={{ fontSize: 12, color: R.faint }}>based on results up to {c.quarter} — re-scored after each result</span>}
      </div>
      {hist && hist.length > 1 && <div style={{ fontSize: 12, color: R.dim, marginTop: 3 }}>Score after each result: {hist.map((p) => `${p.q} ${p.s}`).join(' → ')}</div>}
      <div style={{ fontSize: 12, marginTop: 4 }}>
        <span style={{ color: R.cyan, fontWeight: 700 }}>Demand engines:</span> {c.demand.length ? c.demand.join(', ') : 'none yet'} ·{' '}
        <span style={{ color: R.violet, fontWeight: 700 }}>Capacity / capability engines:</span> {c.supply.length ? c.supply.join(', ') : 'none yet'}
        {c.converging && <b style={{ color: R.green }}> · ⚡ converging (the Cupid pattern)</b>}
      </div>
      {c.caps.length > 0 && <div style={{ fontSize: 11.5, color: R.amber, marginTop: 3 }}>Adjusted: {c.caps.join(' · ')}</div>}
      <div style={{ overflowX: 'auto', marginTop: 6 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Trait', 'Points', 'Result', 'Evidence'].map((h) => <th key={h} style={{ ...cell, fontSize: 10.5, textTransform: 'uppercase', color: R.faint, textAlign: 'left' }}>{h}</th>)}</tr></thead>
          <tbody>
            {c.traits.map((t) => (
              <tr key={t.id}>
                <td style={{ ...cell, fontWeight: 700, minWidth: 200 }}>{t.name}</td>
                <td style={{ ...cell, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{t.points}/{t.weight}</td>
                <td style={{ ...cell, color: ST_COL[t.state], fontWeight: 800, whiteSpace: 'nowrap' }}>{ST_WORD[t.state]}</td>
                <td style={{ ...cell, color: R.dim }}>{t.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: R.faint, marginTop: 6 }}>A trait with no evidence scores zero — a Cupid is found by evidence piling up across demand and capacity. Rules only; read the filings before acting.</div>
    </div>
  );
}

export function CupidExplainer() {
  return (
    <details style={{ fontSize: 12.5, margin: '4px 0' }}>
      <summary style={{ cursor: 'pointer', color: R.cyan, fontWeight: 700 }}>🧪 What is the “Next Cupid” score?</summary>
      <div style={{ lineHeight: 1.55, marginTop: 4, color: R.dim }}>
        Cupid Ltd went from about ₹12.5 (Mar 2025, market value ≈ ₹1,700 Cr) to about ₹446 (Dec 2026), roughly 36x in 20 months. Before the run, the public record already showed:
        guidance far above the past (domestic B2C ₹60 → ₹125 Cr; company FY26 ₹335 Cr revenue / ₹100 Cr profit = +83% / +144%), government and export orders
        (₹42 Cr Tanzania ≈ 23% of a year’s sales; ₹71 Cr international orders; UNFPA / WHO prequalification), capacity multiplying (male condoms 480 → 1,250 million a year),
        new engines (own brand at 100,000+ outlets, diagnostics, FMCG), profit growing far faster than sales, no debt, promoter buying, and a P/E that looked high (≈ 75) but
        was about 0.5× the guided profit growth.<br />
        The score has 12 traits with your weights: guidance 15 · exports 12 · capacity 10 · orders 10 · new engine 10 · operating leverage 10 · tailwind 8 · approvals 5 ·
        distribution 5 · credibility 5 · balance sheet 5 · valuation gap 5. A trait with no evidence scores 0. +6 / +10 when demand engines and capacity engines converge (⚡).
        Capped at 65 until a quarter shows sales +25% with profit growing faster, at 50 for losses, 45 for a guidance cut or a large company.
        It is re-scored after every result (▲ / ▼ vs the previous quarter). A daily scan reads every small / mid grower in the market, not only this board.
      </div>
    </details>
  );
}

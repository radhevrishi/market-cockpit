'use client';
// zzz1310b — the Next PGEL chip (score, stage, how many tests were known) and the full panel: the 10 tests, the five milestones,
// the candidate-study columns, the filters and the warning signs. An additional read — nothing else on the board changes.
import React from 'react';
import { R, tint } from '@/components/special-situations/radar-tokens';
import type { NextPgel, PgelState } from '@/lib/transformational/next-pgel';

export const pgelColor = (s: number, large = false) => (large ? R.grey : s >= 75 ? R.green : s >= 60 ? R.cyan : s >= 45 ? R.amber : R.grey);
const ST_COL: Record<PgelState, string> = { PASS: R.green, PARTIAL: R.amber, FAIL: R.red, UNKNOWN: R.faint, NA: R.faint };
const ST_WORD: Record<PgelState, string> = { PASS: '✓ Pass', PARTIAL: '◐ Partial', FAIL: '✗ Fail', UNKNOWN: '? Not known', NA: '– Does not apply' };
const BIZ_WORD: Record<string, string> = { MAKER: 'maker', SERVICE: 'service business — factory tests swapped for service ones', ASSET: 'asset-based business — backward integration left out', LENDER: 'lender' };

export function PgelChip({ p, onOpen }: { p: NextPgel | null | undefined; onOpen?: () => void }) {
  if (!p) return <span style={{ fontSize: 11, color: R.faint }} title="No Next PGEL read for this company yet">—</span>;
  if (p.na) return <button type="button" onClick={(e) => { e.stopPropagation(); onOpen?.(); }} title={p.na} style={{ cursor: 'pointer', font: 'inherit', background: 'transparent', border: `1px dashed ${R.border}`, borderRadius: 8, padding: '3px 8px', color: R.faint, fontSize: 11.5 }}>🧬 n/a<div style={{ fontSize: 10 }}>lender</div></button>;
  const c = pgelColor(p.score, p.large);
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen?.(); }}
      title={`${p.verdict}. ${p.stageLabel}. ${p.known} of ${p.of ?? 10} tests known from our data. Click to see the tests.`}
      style={{ cursor: 'pointer', textAlign: 'left', font: 'inherit', background: tint(c, 10), border: `1px solid ${c}`, borderRadius: 8, padding: '3px 8px', color: R.text }}>
      <div style={{ fontSize: 13, fontWeight: 900, color: c, whiteSpace: 'nowrap' }}>🧬 {p.score}</div>
      <div style={{ fontSize: 10.5, color: R.dim, whiteSpace: 'nowrap' }}>{p.stage}/5 milestones</div>
      <div style={{ fontSize: 10.5, color: R.faint, whiteSpace: 'nowrap' }}>{p.known}/{p.of ?? 10} known</div>
    </button>
  );
}

const colWord = (v: number | null) => (v == null ? '—' : `${v}/10`);

export function PgelPanel({ p }: { p: NextPgel | null | undefined }) {
  if (!p) return null;
  const c = pgelColor(p.score, p.large);
  const cell: React.CSSProperties = { padding: '5px 8px', borderBottom: `1px solid ${R.border}`, verticalAlign: 'top', fontSize: 12 };
  return (
    <div style={{ border: `1px solid ${tint(c, 50)}`, borderRadius: 10, padding: '10px 12px', margin: '4px 0 10px', background: R.bg }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <b style={{ fontSize: 14, color: c }}>🧬 Next PGEL {p.na ? 'does not apply' : `${p.score}/100 · ${p.verdict}`}</b>
        {p.biz && p.biz !== 'MAKER' && <span style={{ fontSize: 12, color: R.cyan }}>read as a {BIZ_WORD[p.biz]}</span>}
        <span style={{ fontSize: 12, color: R.dim }}>{p.stageLabel}</span>
        <span style={{ fontSize: 12, color: R.faint }}>{p.na ? p.na : `${p.known} of ${p.of ?? 10} tests known from our data (an unknown test earns a quarter mark — evidence has to be shown)`}</span>
      </div>
      {p.caps.length > 0 && <div style={{ fontSize: 11.5, color: R.amber, marginTop: 3 }}>Held down by: {p.caps.join(' · ')}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
        {([['Transformation', p.columns.transformation], ['Moat', p.columns.moat], ['Customer proof', p.columns.customerProof], ['Financial quality', p.columns.financialQuality], ['100x starting runway', p.columns.runway]] as Array<[string, number | null]>).map(([k, v]) => (
          <div key={k} style={{ border: `1px solid ${R.border}`, borderRadius: 8, padding: '4px 10px', minWidth: 110 }}>
            <div style={{ fontSize: 10.5, color: R.faint, textTransform: 'uppercase', letterSpacing: 0.4 }}>{k}</div>
            <div style={{ fontSize: 16, fontWeight: 900, color: v == null ? R.faint : v >= 7 ? R.green : v >= 4 ? R.amber : R.red }}>{colWord(v)}</div>
          </div>
        ))}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['#', 'Test', 'What we want to see', 'Result', 'Evidence'].map((h) => <th key={h} style={{ ...cell, fontSize: 10.5, textTransform: 'uppercase', color: R.faint, textAlign: 'left' }}>{h}</th>)}</tr></thead>
          <tbody>
            {p.tests.map((t) => (
              <tr key={t.id}>
                <td style={{ ...cell, color: R.faint }}>{t.n}</td>
                <td style={{ ...cell, fontWeight: 700, whiteSpace: 'nowrap' }}>{t.name}</td>
                <td style={{ ...cell, color: R.dim, minWidth: 180 }}>{t.want}</td>
                <td style={{ ...cell, color: ST_COL[t.state], fontWeight: 800, whiteSpace: 'nowrap' }}>{ST_WORD[t.state]}</td>
                <td style={{ ...cell, minWidth: 260 }}>{t.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10, marginTop: 10, fontSize: 12 }}>
        <div>
          <b>Five milestones</b>
          <ol style={{ margin: '3px 0 0', paddingLeft: 18, lineHeight: 1.5 }}>
            {p.milestones.map((m) => <li key={m.n}><span style={{ color: m.state === 'reached' ? R.green : m.state === 'not yet' ? R.amber : R.faint, fontWeight: 700 }}>{m.state === 'reached' ? '✓' : m.state === 'not yet' ? '…' : '?'} {m.name}</span> <span style={{ color: R.dim }}>— {m.why}</span></li>)}
          </ol>
        </div>
        <div>
          {[p.perShare, p.survival].map((f) => (
            <div key={f.name} style={{ marginBottom: 6 }}>
              <b>{f.name}: </b><span style={{ color: f.state === 'GOOD' ? R.green : f.state === 'WEAK' ? R.red : f.state === 'MIXED' ? R.amber : R.faint, fontWeight: 700 }}>{f.state === 'UNKNOWN' ? 'not known' : f.state.toLowerCase()}</span>
              {f.lines.length > 0 && <div style={{ color: R.dim }}>{f.lines.join(' · ')}</div>}
            </div>
          ))}
          <div><b>Negative free cash flow: </b><span style={{ color: p.negFcf.state === 'BAD_NEGATIVE' ? R.red : p.negFcf.state === 'GOOD_NEGATIVE' || p.negFcf.state === 'POSITIVE' ? R.green : R.faint, fontWeight: 700 }}>
            {({ POSITIVE: 'not negative', GOOD_NEGATIVE: 'good (growth capex)', BAD_NEGATIVE: 'bad (cash being eaten)', MIXED_NEGATIVE: 'unclear', UNKNOWN: 'not known' } as const)[p.negFcf.state]}</span>
            <div style={{ color: R.dim }}>{p.negFcf.why}</div></div>
        </div>
        <div>
          <b style={{ color: p.warnings.length ? R.red : R.text }}>Warning signs ({p.warnings.length})</b>
          {p.warnings.length ? <ul style={{ margin: '3px 0 0', paddingLeft: 18, lineHeight: 1.5 }}>{p.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : <div style={{ color: R.dim }}>None found in our data (receivables, asset turnover, promoter holding, dilution, debt, margins).</div>}
        </div>
      </div>
      <div style={{ fontSize: 11, color: R.faint, marginTop: 6 }}>Rules only, from the filings on this board and our stock-screener figures. A research guide, not a tested probability.</div>
    </div>
  );
}

export function PgelExplainer() {
  return (
    <details style={{ fontSize: 12.5, marginTop: 8, color: R.dim }}>
      <summary style={{ cursor: 'pointer', color: R.cyan, fontWeight: 700 }}>🧬 What is the “Next PGEL” score?</summary>
      <div style={{ marginTop: 4, lineHeight: 1.55, maxWidth: 980 }}>
        PG Electroplast went from plastic parts to making complete appliances before it became a 100-bagger. The score asks whether a
        company on this board shows the same path. It runs 10 tests: existing foundation, long-term demand, move to harder products,
        entry barriers, customer proof, parts made in-house, capacity backed by orders, new products becoming a big part of sales,
        better returns and cash, and management plus valuation room. Each test is Pass, Partial, Fail or Not known. Unknown tests pull the
        score toward 50 — they never count as a fail. It also checks five milestones (capability → customer validation → capacity
        commissioned → financial inflection → cash conversion), per-share growth, debt, good vs bad negative free cash flow and warning
        signs. A story with no proven milestone stays at 55 or below; a large company (India ₹30,000 Cr+, USA $10B+) at 45 or below.
        It is an extra view — the multibagger read, evidence chain and everything else work as before.
      </div>
    </details>
  );
}

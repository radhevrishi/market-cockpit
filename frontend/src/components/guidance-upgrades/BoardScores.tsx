'use client';
// zzz1430 — the company scores inside the Raise board: one short cell each, and the full checks of the opened row.
import React, { useState } from 'react';
import { R } from './gu-tokens';
import { btn } from './GuBits';
import { SkyBreakdownRow } from './GuSkyGold';
import { MbBreakdownRow } from './GuMultibagger';
import { OppBreakdownRow } from './GuOpportunity';
import { DECISION_META, DELIVERY_META } from '@/lib/gu-decision';
import { fmtPrice } from '@/lib/gu-fair-value';
import { priceVsPeers } from '@/lib/gu-peer-value';
import { overallWord } from '@/lib/gu-overall';
import type { ScoreBundle } from '@/lib/gu-score-bundle';

export const scoreTone = (v: number | null | undefined, good = 65, mid = 50) => (v == null ? R.faint : v >= good ? R.green : v >= mid ? R.text : R.amber);
export const Num = ({ v, good, mid, big, title }: { v: number | null | undefined; good?: number; mid?: number; big?: boolean; title?: string }) => <b title={title} style={{ fontSize: big ? 17 : 14.5, color: scoreTone(v, good, mid) }}>{v ?? '—'}</b>;
export function PeerText({ b }: { b: ScoreBundle }) {
  const p = b.facts?.peer; if (!p) return <span style={{ color: R.faint }}>—</span>;
  const v = priceVsPeers(p), near = Math.abs(v) < 13;
  return <span title={p.line} style={{ whiteSpace: 'nowrap' }}><b style={{ color: near ? R.dim : v < 0 ? R.green : R.red }}>{near ? 'In line' : v < 0 ? `${-v}% below` : v > 100 ? `${(1 + v * 0.01).toFixed(1)}× peers` : `${v}% above`}</b></span>;
}
export function DecisionText({ b }: { b: ScoreBundle }) {
  const m = DECISION_META[b.dec.decision], d = DELIVERY_META[b.dec.delivery];
  return <span title={m.help}><b style={{ color: m.color, fontSize: 12.5 }}>{m.label}</b><div style={{ fontSize: 11.5, color: d.color }}>{d.label}</div></span>;
}
type Tab = 'sky' | 'mb' | 'opp';
/** Everything behind the scores of one company; the three check lists open one at a time. */
export function BoardScoreDetail({ b }: { b: ScoreBundle }) {
  const [tab, setTab] = useState<Tab | null>(null), p = b.facts?.peer, fv = b.fv, line: React.CSSProperties = { fontSize: 13, lineHeight: 1.5 };
  const pickT = (k: Tab, label: string, v: number | null) => <button type="button" aria-expanded={tab === k} onClick={() => setTab(tab === k ? null : k)} style={{ ...btn(R.cyan, tab === k), fontSize: 13 }}>{label} {v ?? 'not enough data'} {tab === k ? '▲' : '▼'}</button>;
  return (
    <section aria-label="Company scores" style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,330px),1fr))', gap: 22 }}>
        <div>
          <b style={{ fontSize: 13 }}>Overall {b.overall ? `${b.overall.score} · ${overallWord(b.overall.score)}` : 'not known'}</b>
          <div style={line}>{b.overall ? b.overall.parts.map((x) => `${x.label} ${x.v ?? 'unknown'} × ${Math.round(x.w * 100)}%`).join(' + ') + (b.overall.parts.some((x) => x.v == null) ? '. The unknown part is left out, so this figure is less sure.' : '') : 'Fewer than two of the three parts are known.'}</div>
          {b.row.growthNote && <div style={{ ...line, color: R.dim }}>Growth used in the checks: {b.row.growthNote}.</div>}
        </div>
        <div>
          <b style={{ fontSize: 13 }}>Price against comparable companies</b>
          <div style={line}>{p ? p.line : 'No comparison: sales, margin or size is missing, or the company is a lender.'}</div>
          {fv.ok && fv.base && <div style={line}>Share price {fmtPrice(fv.price, fv.currency)}. Comparable value {fmtPrice(fv.base.fair, fv.currency)}, usual spread {fmtPrice(fv.bear?.fair, fv.currency)} to {fmtPrice(fv.bull?.fair, fv.currency)}. The spread is wide, so this is a rough guide, not a target.</div>}
        </div>
        <div>
          <b style={{ fontSize: 13, color: DECISION_META[b.dec.decision].color }}>{DECISION_META[b.dec.decision].label} · conviction {b.dec.conviction}</b>
          <div style={line}>{b.dec.deliveryText}</div>
          {b.dec.pegText && <div style={line}>{b.dec.pegText}</div>}
          <div style={{ ...line, color: b.dec.fresh.stale ? R.amber : R.dim }}>{b.dec.fresh.text}</div>
        </div>
      </div>
      <div className="gu-noprint" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{pickT('sky', 'Next Sky Gold', b.sky.score)}{pickT('mb', 'Multibagger', b.mb.score)}{pickT('opp', 'Opportunity', b.opp.score)}</div>
      {tab && <div className="gu-scroll" tabIndex={0} role="region" aria-label="Checks behind the score"><table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
        {tab === 'sky' ? <SkyBreakdownRow s={b.sky} facts={b.facts} cols={1} /> : tab === 'mb' ? <MbBreakdownRow m={b.mb} cols={1} /> : <OppBreakdownRow o={b.opp} cols={1} />}
      </tbody></table></div>}
    </section>
  );
}

'use client';
// zzz1424 — layer 1: the market in one line, always on screen.
import React, { useState } from 'react';
import { T, tint } from '@/components/dashboard/theme-rotation/tokens';
import type { MarketState, RotationPayload } from '@/lib/rotation-engine/types';
import { day, n1, pct, toneOf, whole } from './bits';

const TONE: Record<MarketState, string> = { RISK_ON: T.up, SELECTIVE: T.info, CHOPPY: T.warn, RISK_OFF: T.down, UNKNOWN: T.absent };
const Cell = ({ k, children, title }: { k: string; children: React.ReactNode; title?: string }) => <div className="rot-cell" title={title}><span>{k}</span><b>{children}</b></div>;

export function RegimeBar({ p }: { p: RotationPayload }) {
  const [open, setOpen] = useState(false);
  const { bar } = p, b = bar.breadth, c = TONE[bar.state], f = bar.flows;
  return (
    <section className="rot-bar" aria-label="Market conditions">
      <div className="rot-bar-row">
        <button type="button" className="rot-state" aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ color: c, background: tint(c, 13), borderColor: tint(c, 45) }} title="Show the six checks">
          {bar.label} <small>{open ? '▴' : '▾'}</small>
        </button>
        {bar.benches.map((x) => (
          <Cell key={x.name} k={x.name} title={`${x.name}, close of ${day(x.last)}: ${pct(x.vs20)} from the 20-day line, ${pct(x.vs50)} from the 50-day, ${pct(x.vs200)} from the 200-day, ${x.dd}% below its high`}>
            <span style={{ color: toneOf(x.d1) }}>{pct(x.d1)}</span>
            <i>{([['20', x.vs20], ['50', x.vs50], ['200', x.vs200]] as const).map(([k, v]) => <em key={k} style={{ color: toneOf(v) }}>{v == null ? '·' : v > 0 ? '▲' : '▼'}{k}</em>)}</i>
          </Cell>
        ))}
        {b ? <>
          <Cell k="Above 20 / 50 / 200-day" title={`${b.n} liquid companies`}>{whole(b.a20)} <s>/</s> {whole(b.a50)}{b.a50p != null && b.a50 != null ? <small style={{ color: toneOf(b.a50 - b.a50p) }}> {n1(b.a50 - b.a50p, 0)}</small> : null} <s>/</s> {whole(b.a200)}</Cell>
          <Cell k="Up / down"><span style={{ color: T.up }}>{b.adv}</span> <s>/</s> <span style={{ color: T.down }}>{b.dec}</span></Cell>
          <Cell k="52-week highs / lows"><span style={{ color: T.up }}>{b.nh}</span> <s>/</s> <span style={{ color: T.down }}>{b.nl ?? '—'}</span></Cell>
          <Cell k="In Stage 2">{whole(b.st2)}</Cell>
        </> : <Cell k="Breadth">not read yet</Cell>}
        {p.market === 'IN' ? (f ? <>
          <Cell k={`FII ${day(f.d)} (5 days)`} title="Net cash-market buying, ₹ Cr"><span style={{ color: toneOf(f.fii) }}>{cr(f.fii)}</span> <small style={{ color: toneOf(f.fii5) }}>({cr(f.fii5)})</small></Cell>
          <Cell k="DII (5 days)" title="Net cash-market buying, ₹ Cr"><span style={{ color: toneOf(f.dii) }}>{cr(f.dii)}</span> <small style={{ color: toneOf(f.dii5) }}>({cr(f.dii5)})</small></Cell>
        </> : <Cell k="FII / DII">not read</Cell>) : null}
      </div>
      {open ? (
        <div className="rot-votes">
          <p>{bar.why} This describes conditions. It is not a rule for how much cash to hold: every breadth rule tested on this site did worse than simply staying invested.</p>
          <ul>{bar.votes.map((v) => <li key={v.label}><b style={{ color: v.v == null ? T.faint : v.v > 0 ? T.up : v.v < 0 ? T.down : T.warn }}>{v.v == null ? '○' : v.v > 0 ? '▲' : v.v < 0 ? '▼' : '●'}</b> {v.label}: <span>{v.value}</span></li>)}</ul>
        </div>
      ) : null}
    </section>
  );
}
const cr = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-IN')}`);

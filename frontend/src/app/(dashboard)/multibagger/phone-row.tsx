'use client';
// zzz1442 — one company on a phone: what it is, the score, and the five facts that decide whether to open it. A tap opens the full
// row below, as on a computer (the nine-column table was cut off after the score, with 270 px of height per company).
import React from 'react';
import type { AiCols } from '@/lib/use-ai-columns';
import { CARD2, F, GREEN, MUTED, RED, TEXT, YELLOW } from './constants';

export interface PhoneFact { k: string; v: string; good?: boolean | null }
const pct = (v?: number | null) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${Math.abs(v) >= 1000 ? '999+' : Math.round(v)}%`);

export function usFacts(r: { revenueGrowthQtr?: number; epsGrowthQtr?: number; opmTtm?: number; fcfMarginAnn?: number; pe?: number; forwardPe?: number; marketCapB?: number }): PhoneFact[] {
  const pe = r.forwardPe && r.forwardPe > 0 ? r.forwardPe : r.pe && r.pe > 0 ? r.pe : null;
  return [
    { k: 'Sales', v: pct(r.revenueGrowthQtr), good: r.revenueGrowthQtr == null ? null : r.revenueGrowthQtr >= 20 },
    { k: 'EPS', v: pct(r.epsGrowthQtr), good: r.epsGrowthQtr == null ? null : r.epsGrowthQtr >= 20 },
    { k: 'Op. margin', v: r.opmTtm == null ? '—' : `${r.opmTtm.toFixed(0)}%`, good: r.opmTtm == null ? null : r.opmTtm >= 10 },
    { k: 'FCF margin', v: r.fcfMarginAnn == null ? '—' : `${r.fcfMarginAnn.toFixed(0)}%`, good: r.fcfMarginAnn == null ? null : r.fcfMarginAnn >= 10 },
    { k: 'P/E', v: pe == null ? '—' : pe.toFixed(0) },
    { k: 'Size', v: r.marketCapB == null ? '—' : r.marketCapB >= 1 ? `$${r.marketCapB.toFixed(1)}B` : `$${Math.round(r.marketCapB * 1000)}M` },
  ];
}

export function inFacts(r: { yoySalesGrowth?: number; yoyProfitGrowth?: number; roce?: number; opm?: number; pe?: number; marketCapCr?: number }): PhoneFact[] {
  return [
    { k: 'Sales', v: pct(r.yoySalesGrowth), good: r.yoySalesGrowth == null ? null : r.yoySalesGrowth >= 15 },
    { k: 'Profit', v: pct(r.yoyProfitGrowth), good: r.yoyProfitGrowth == null ? null : r.yoyProfitGrowth >= 20 },
    { k: 'ROCE', v: r.roce == null ? '—' : `${r.roce.toFixed(0)}%`, good: r.roce == null ? null : r.roce >= 20 },
    { k: 'Op. margin', v: r.opm == null ? '—' : `${r.opm.toFixed(0)}%`, good: null },
    { k: 'P/E', v: r.pe == null || r.pe <= 0 ? '—' : r.pe.toFixed(0) },
    { k: 'Size', v: r.marketCapCr == null ? '—' : `₹${Math.round(r.marketCapCr).toLocaleString('en-IN')} Cr` },
  ];
}

/** zzz1445 — the two long-term AI screens; nothing when the company is not scored. */
export function baggerFacts(c: AiCols | null): PhoneFact[] {
  if (!c) return [];
  const f = (k: string, x: AiCols['eps']): PhoneFact => ({ k, v: x.s == null ? '—' : `${x.s}${x.p ? ' ✓' : ''}`, good: x.p ? true : null });
  return [f('5-Bagger', c.eps), f('100-Bagger', c.hb)];
}

export function MbPhoneRow({ rank, symbol, company, score, grade, color, facts, warn, open }: {
  rank: number; symbol: string; company?: string; score: number; grade: string; color: string; facts: PhoneFact[]; warn?: string | null; open: boolean;
}) {
  return (
    <div style={{ paddingRight: 26 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: F.xs, color: MUTED, minWidth: 18 }}>{rank}</span>
        <span style={{ fontSize: F.lg, fontWeight: 800, color: TEXT }}>{symbol}</span>
        <span style={{ fontSize: F.sm, color: MUTED, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{company}</span>
        <span style={{ fontSize: F.xl, fontWeight: 900, color }}>{score}</span>
        <span style={{ fontSize: F.sm, fontWeight: 800, color, border: `1px solid ${color}55`, borderRadius: 6, padding: '1px 7px' }}>{grade}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginTop: 8 }}>
        {facts.map((f) => (
          <div key={f.k} style={{ background: CARD2, borderRadius: 6, padding: '5px 8px' }}>
            <div style={{ fontSize: 11, color: MUTED }}>{f.k}</div>
            <div style={{ fontSize: F.sm, fontWeight: 700, color: f.good == null || f.v === '—' ? TEXT : f.good ? GREEN : YELLOW }}>{f.v}</div>
          </div>
        ))}
      </div>
      {warn && <div style={{ fontSize: F.xs, color: RED, marginTop: 6 }}>{warn}</div>}
      <div style={{ fontSize: F.xs, color: MUTED, marginTop: 6 }}>{open ? '▾ Close' : '▸ Why this score'}</div>
    </div>
  );
}

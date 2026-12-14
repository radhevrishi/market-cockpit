'use client';
// zzz1377 — Multibagger column on the Guidance focus list: score + band + stage / evidence / changes-at-once, and a breakdown row.
import React, { useEffect, useState } from 'react';
import { R, tint } from './gu-tokens';
import { MB_BAND, type Multibagger, type MbRadar } from '@/lib/gu-multibagger';
import { EVIDENCE_BANDS } from '@/lib/transformation-framework';

/** India concall reads from the Transformation Radar for the listed tickers (absent = not read). */
export function useRadarReads(sig: string): Record<string, MbRadar> {
  const [m, setM] = useState<Record<string, MbRadar>>({});
  useEffect(() => {
    if (!sig) return;
    const ctl = new AbortController();
    fetch(`/api/v1/guidance-upgrades/framework?tickers=${encodeURIComponent(sig)}`, { signal: ctl.signal })
      .then((x) => (x.ok ? x.json() : null)).then((j) => { if (j?.ok) setM(j.companies || {}); }).catch(() => {});
    return () => ctl.abort();
  }, [sig]);
  return m;
}

export function MbHead({ on, onSort }: { on: boolean; onSort: () => void }) {
  return (
    <button type="button" onClick={onSort} aria-pressed={on} title="Sort by the multibagger score (inflection stage, evidence, transformations at once, validation); click again for the focus order"
      style={{ all: 'unset', cursor: 'pointer', color: on ? R.green : R.dim, fontWeight: 800 }}>
      Multibagger {on ? '▼' : '⇅'}
    </button>
  );
}

export function MbCell({ m, open, onToggle, td }: { m: Multibagger | null; open: boolean; onToggle: () => void; td: React.CSSProperties }) {
  if (!m) return <td data-c="mb" style={{ ...td, color: R.dim, fontSize: 12 }}>…</td>;
  const color = m.band ? MB_BAND[m.band].color : R.dim;
  return (
    <td data-c="mb" data-mb={m.band ?? 'NA'} style={{ ...td, minWidth: 150 }}>
      <button type="button" onClick={onToggle} aria-expanded={open} title="Open every part of the score" style={{ all: 'unset', cursor: 'pointer', display: 'grid', gap: 2 }}>
        <span style={{ fontWeight: 900, color, fontSize: 15 }}>{m.score ?? '—'} <span style={{ fontSize: 11.5, fontWeight: 700 }}>{m.label}</span></span>
        <span style={{ fontSize: 11.5, color: m.stage.sweet ? R.green : R.dim }}>
          {m.stage.n != null ? `Stage ${m.stage.n} · ${m.stage.name}${m.stage.source === 'figures' ? ' (from figures)' : ''}` : 'Stage not known'}
        </span>
        <span style={{ fontSize: 11.5, color: R.dim }}>Evidence {m.evidence.total}/11 · {m.patterns.count} change{m.patterns.count === 1 ? '' : 's'} at once</span>
        <span style={{ fontSize: 11, color: R.cyan }}>{open ? '▲ hide' : '▼ why'}</span>
      </button>
    </td>
  );
}

const RES_COLOR: Record<string, string> = { PASS: '#16A34A', PARTIAL: '#CA8A04', FAIL: '#DC2626', UNKNOWN: '#94A3B8', yes: '#16A34A', no: '#DC2626', unknown: '#94A3B8' };
const RES_MARK: Record<string, string> = { PASS: '✓', PARTIAL: '½', FAIL: '✗', UNKNOWN: '?', yes: '✓', no: '✗', unknown: '?' };

export function MbBreakdownRow({ m, cols }: { m: Multibagger; cols: number }) {
  const box: React.CSSProperties = { border: `1px solid ${tint(R.grey, 30)}`, borderRadius: 8, padding: '8px 10px', display: 'grid', gap: 4, fontSize: 12.5, alignContent: 'start' };
  return (
    <tr data-mb-open><td colSpan={cols} style={{ padding: '8px 8px 14px', background: tint(R.grey, 6) }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 8 }}>
        <b style={{ fontSize: 14, color: m.band ? MB_BAND[m.band].color : R.text }}>{m.score ?? '—'} · {m.label}</b>
        <span style={{ fontSize: 12.5 }}>Action: <b>{m.action}</b></span>
        <span style={{ fontSize: 12, color: R.dim }}>Evidence band: {EVIDENCE_BANDS[m.evidence.band].meaning}</span>
        <span style={{ fontSize: 11.5, color: R.dim, marginLeft: 'auto' }}>{Math.round(m.coverage * 100)}% of the score rests on known figures · a research lead, not a recommendation</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
        <div style={box}>
          <b>Score parts</b>
          {m.parts.map((p) => (
            <div key={p.id} style={{ display: 'grid', gap: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><span>{p.label}</span><b style={{ color: p.known ? R.text : R.dim }}>{p.points}/{p.max}</b></div>
              <div style={{ height: 4, background: tint(R.grey, 25), borderRadius: 2 }}><div style={{ width: `${(p.points / p.max) * 100}%`, height: 4, background: R.green, borderRadius: 2 }} /></div>
              <span style={{ fontSize: 11.5, color: R.dim }}>{p.detail}</span>
            </div>
          ))}
          {m.caps.length > 0 && <div style={{ color: R.amber, fontSize: 11.5 }}>{m.caps.map((c) => <div key={c}>⚑ {c}</div>)}</div>}
        </div>
        <div style={box}>
          <b>Story → Evidence ({m.evidence.total} of 11)</b>
          <span style={{ fontSize: 11.5, color: R.dim }}>{m.evidence.source}</span>
          {m.evidence.items.map((x) => (
            <div key={x.n} title={x.why} style={{ display: 'grid', gridTemplateColumns: '18px 1fr', gap: 4 }}>
              <b style={{ color: RES_COLOR[x.state] }}>{RES_MARK[x.state]}</b>
              <span>{x.n}. {x.label} <span style={{ color: R.dim, fontSize: 11.5 }}>— {x.why}</span></span>
            </div>
          ))}
        </div>
        <div style={box}>
          <b>Inflection stage</b>
          <span>{m.stage.n != null ? <>Stage <b>{m.stage.n}</b> of 10 — {m.stage.name}{m.stage.sweet ? <b style={{ color: R.green }}> · sweet spot</b> : ''}</> : 'Not known'}</span>
          <span style={{ fontSize: 11.5, color: R.dim }}>{m.stage.text}</span>
          <b style={{ marginTop: 6 }}>Transformations at once ({m.patterns.count})</b>
          <span>{m.patterns.names.length ? m.patterns.names.join(' · ') : 'none repeated yet'}</span>
          <span style={{ fontSize: 11.5, color: R.dim }}>{m.patterns.source} — the framework looks for 3–5 independent changes before earnings catch up</span>
          <b style={{ marginTop: 6 }}>Validation</b>
          {m.validation.map((v) => <div key={v.key}><b style={{ color: RES_COLOR[v.result] }}>{RES_MARK[v.result]}</b> {v.label}: <span style={{ color: R.dim }}>{v.text}</span></div>)}
        </div>
        {(m.plus.length > 0 || m.minus.length > 0) && (
          <div style={box}>
            {m.plus.length > 0 && <><b style={{ color: R.green }}>For</b>{m.plus.map((x) => <span key={x}>+ {x}</span>)}</>}
            {m.minus.length > 0 && <><b style={{ color: R.red, marginTop: 4 }}>Against</b>{m.minus.map((x) => <span key={x}>− {x}</span>)}</>}
          </div>
        )}
      </div>
    </td></tr>
  );
}

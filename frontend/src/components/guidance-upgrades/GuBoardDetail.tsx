'use client';
// zzz1429 — one opened row of the Raise board: why it has its score, the price around the day, earlier statements, peers, what would prove it wrong.
import React, { useState } from 'react';
import { R, tint } from './gu-tokens';
import { btn } from './GuBits';
import { GuForensicPanel } from './GuForensic';
import { BEAT, day, sgn } from './GuBoard';
import { BoardScoreDetail } from './BoardScores';
import EntryPlan from '@/components/results/EntryPlan';
import type { ScoreBundle } from '@/lib/gu-score-bundle';
import { addToWatchlist, alertBelow, saveNote } from './board-actions';
import { changeText, eurM, eurText, KIND_WORD } from '@/lib/guidance-board/view';
import { GbResearchPanel } from './GbResearch';
import type { GbPayload, GbPrice, GbRow } from '@/lib/guidance-board/types';

const H = ({ children }: { children: React.ReactNode }) => <div style={{ fontSize: 13, fontWeight: 800, margin: '0 0 6px' }}>{children}</div>;
function Spark({ p }: { p: GbPrice }) {
  const s = p.sp ?? []; if (s.length < 3) return null;
  const lo = Math.min(...s, 100), hi = Math.max(...s, 100), W = 340, HT = 92, x = (i: number) => 4 + (i / (s.length - 1)) * (W - 8), y = (v: number) => HT - 6 - ((v - lo) / (hi - lo || 1)) * (HT - 20), k = p.spI ?? 0;
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${HT}`} style={{ width: '100%', maxWidth: 420, display: 'block' }} role="img" aria-label={`Available price history through ${p.lastD}. It is ${sgn((s[s.length - 1] - 100))} against the close before the announcement.`}>
        <line x1={4} x2={W - 4} y1={y(100)} y2={y(100)} stroke={R.border} strokeDasharray="3 3" />
        <line x1={x(k)} x2={x(k)} y1={10} y2={HT - 4} stroke={R.violet} strokeWidth={1} />
        <text x={Math.min(x(k) + 4, W - 80)} y={10} fontSize={10} fill={R.dim}>prior close</text>
        <polyline points={s.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} fill="none" stroke={s[s.length - 1] >= 100 ? R.green : R.red} strokeWidth={1.8} strokeLinejoin="round" />
      </svg>
      <figcaption style={{ fontSize: 12, color: R.dim }}>Dashed line marks the close before the announcement. Last close {p.lastD}.</figcaption>
    </figure>
  );
}
export function GuBoardDetail({ r, b, all, fx, onPick }: { r: GbRow; b: ScoreBundle | null; all: readonly GbRow[]; fx: GbPayload['fx']; onPick: (id: string) => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const hist = all.filter((x) => x.m === r.m && x.t === r.t && x.id !== r.id && x.k !== 'INITIATE').sort((a, b) => b.d.localeCompare(a.d)).slice(0, 8);
  const current = (v:GbRow) => v.k==='RAISE' && !v.newer && !v.research?.expired;
  const peers = all.filter(x=>x.m===r.m && x.t!==r.t && current(x) && ((r.ind && x.ind===r.ind)||(r.sec && x.sec===r.sec)))
    .sort((a,b)=>(b.research?.score??-1)-(a.research?.score??-1)||b.d.localeCompare(a.d))
    .filter((x,i,rows)=>rows.findIndex(o=>o.t===x.t)===i).slice(0,6);
  const card: React.CSSProperties = { minWidth: 0 }, line: React.CSSProperties = { fontSize: 13, lineHeight: 1.5 };
  return (
    <div style={{ padding: '14px 16px 18px', background: tint(R.cyan, 4), display: 'grid', gap: 18 }}>
      <div className="gu-noprint" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" style={btn(R.cyan, true)} onClick={() => setMsg(addToWatchlist(r))}>Add to watchlist</button>
        {r.px && current(r) && <button type="button" style={btn(R.cyan)} disabled={busy} onClick={async () => { setBusy(true); setMsg(await alertBelow(r)); setBusy(false); }}>{busy ? 'Saving…' : 'Alert if the raise is taken back'}</button>}
        <button type="button" style={btn(R.cyan)} onClick={() => setMsg(saveNote(r))}>Note in logbook</button>
        <a href={`/charts?ticker=${encodeURIComponent(r.t)}&market=${r.m}`} style={{ ...btn(R.dim), textDecoration: 'none' }}>Open chart</a>
        {msg && <span role="status" style={{ fontSize: 12.5, color: msg.ok ? R.green : R.amber }}>{msg.text}</span>}
      </div>
      <GbResearchPanel r={r} all={all}/>
      {b && <details><summary>Company scores from Focus</summary><BoardScoreDetail b={b} /></details>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,330px),1fr))', gap: 22 }}>
        <div style={card}>
          <H>Share price and estimates</H>
          {r.k==='CONTEXT'&&<div style={line}>Price reaction omitted for context-only disclosures.</div>}
          {r.bc && <div style={line}>Against the latest quarterly beat · <b style={{color:BEAT[r.bc.v][1]}}>{BEAT[r.bc.v][0]}</b>{r.bc.ratio!=null?` (${r.bc.ratio}× the beat)`:''}</div>}
          {r.gap?.pct!=null && <div style={line}>Guidance versus consensus at first observation · {sgn(r.gap.pct)}. Estimates may already reflect this disclosure.</div>}
          {r.est?.chg!=null && <div style={line}>EPS estimate change for {r.est.end} · {sgn(r.est.chg)} through {r.est.at?.slice(0,10)}</div>}
          {r.px ? <><Spark p={r.px} />
            <div style={{ ...line, marginTop: 6 }}>Two days: {sgn(r.px.react)}{r.px.reactA != null && <> ({sgn(r.px.reactA)} without the index{r.exp != null && <>; usual for this size {sgn(r.exp)}</>})</>}. Then against the index: {(['1', '5', '20', '60'] as const).map((h, i) => `${h} ${h === '1' ? 'session' : 'sessions'} ${sgn(r.px!.f[i])}`).join(', ')}.</div>
            <div style={line}>{r.px.run != null ? <>Prior 20 sessions · {sgn(r.px.run)} against the index.</> : 'Pre-event comparison unavailable. It requires 21 earlier closes and matching index data.'}</div></> : <div style={{ ...line, color: R.dim }}>{r.k==='INITIATE'?'Prices are not assessed for first targets.':'Price history unavailable for this disclosure.'}</div>}
        </div>
        {current(r) && <div style={card}><H>Price and risk levels</H><EntryPlan t={r.t} m={r.m} /></div>}
        <div style={card}>
          {r.stop.length > 0 && <><H>What would prove the raise wrong</H><ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>{r.stop.map((s, i) => <li key={i} style={line}>{s}</li>)}</ul></>}
          <H>Context</H>
          <div style={line}>{r.sec||'Sector unknown'} · {r.tide==='sector'?'Frequent upgrades':r.tide==='against'?'Frequent cuts':'No clear trend'} in the last 60 days</div>
          {r.stage != null && <div style={line}>Stage {r.stage} · strength rating {r.rs ?? 'not known'}</div>}
          <GuForensicPanel market={r.m} ticker={r.t} />
        </div>
        <div style={card}>
          <H>Earlier and later statements</H>
          {hist.length ? hist.map((h) => <div key={h.id} style={line}><button type="button" onClick={() => onPick(h.id)} style={link}>{day(h.d)}</button> {KIND_WORD[h.k]}: {changeText(h)}</div>) : <div style={{ ...line, color: R.dim }}>No other statement in the last 120 days.</div>}
        </div>
        <div style={card}>
          <H>Raises of similar companies</H>
          {peers.length ? peers.map((p) => <div key={p.id} style={line}><button type="button" onClick={() => onPick(p.id)} style={link}>{p.t}</button> <span style={{ color: R.dim }}>{eurText(eurM(p, fx))}</span> · {changeText(p)} · score {p.research?.score??'—'}</div>) : <div style={{ ...line, color: R.dim }}>No raise from the same industry or sector.</div>}
        </div>
      </div>
    </div>
  );
}
const link: React.CSSProperties = { background: 'none', border: 0, padding: 0, color: R.cyan, fontWeight: 700, cursor: 'pointer', fontSize: 13 };

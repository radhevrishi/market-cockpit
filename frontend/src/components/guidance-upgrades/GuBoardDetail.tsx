'use client';
// zzz1429 — one opened row of the Raise board: why it has its score, the price around the day, earlier statements, peers, what would prove it wrong.
import React, { useState } from 'react';
import { R, tint } from './gu-tokens';
import { btn } from './GuBits';
import { GuForensicPanel } from './GuForensic';
import { BEAT, day, sgn, tone } from './GuBoard';
import { BoardScoreDetail } from './BoardScores';
import EntryPlan from '@/components/results/EntryPlan';
import type { ScoreBundle } from '@/lib/gu-score-bundle';
import { addToWatchlist, alertBelow, saveNote } from './board-actions';
import { changeText, eurM, eurText, KIND_WORD } from '@/lib/guidance-board/view';
import { showRange } from '@/lib/guidance-board/normalise';
import { HALF_LIFE_DAYS, PART_NAME } from '@/lib/guidance-board/config';
import type { GbPayload, GbPrice, GbRow } from '@/lib/guidance-board/types';

const H = ({ children }: { children: React.ReactNode }) => <div style={{ fontSize: 13, fontWeight: 800, margin: '0 0 6px' }}>{children}</div>;
function Spark({ p }: { p: GbPrice }) {
  const s = p.sp ?? []; if (s.length < 3) return null;
  const lo = Math.min(...s, 100), hi = Math.max(...s, 100), W = 340, HT = 92, x = (i: number) => 4 + (i / (s.length - 1)) * (W - 8), y = (v: number) => HT - 6 - ((v - lo) / (hi - lo || 1)) * (HT - 20), k = p.spI ?? 0;
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${HT}`} style={{ width: '100%', maxWidth: 420, display: 'block' }} role="img" aria-label={`Share price from 20 sessions before the announcement until ${p.lastD}. It is ${sgn((s[s.length - 1] - 100))} against the close before the announcement.`}>
        <line x1={4} x2={W - 4} y1={y(100)} y2={y(100)} stroke={R.border} strokeDasharray="3 3" />
        <line x1={x(k)} x2={x(k)} y1={10} y2={HT - 4} stroke={R.violet} strokeWidth={1} />
        <text x={Math.min(x(k) + 4, W - 80)} y={10} fontSize={10} fill={R.dim}>announced</text>
        <polyline points={s.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} fill="none" stroke={s[s.length - 1] >= 100 ? R.green : R.red} strokeWidth={1.8} strokeLinejoin="round" />
      </svg>
      <figcaption style={{ fontSize: 12, color: R.dim }}>Dashed line: close before the announcement. Last close {day(p.lastD)}.</figcaption>
    </figure>
  );
}
export function GuBoardDetail({ r, b, all, fx, onPick }: { r: GbRow; b: ScoreBundle | null; all: readonly GbRow[]; fx: GbPayload['fx']; onPick: (id: string) => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const hist = all.filter((x) => x.m === r.m && x.t === r.t && x.id !== r.id && x.k !== 'INITIATE').sort((a, b) => b.d.localeCompare(a.d)).slice(0, 8);
  const pool = all.filter((x) => x.m === r.m && x.t !== r.t && x.sc && !x.newer), peers = (r.ind ? pool.filter((x) => x.ind === r.ind) : []).concat(r.sec ? pool.filter((x) => x.sec === r.sec && x.ind !== r.ind) : []).slice(0, 6).sort((a, b) => b.sc!.now - a.sc!.now);
  const card: React.CSSProperties = { minWidth: 0 }, line: React.CSSProperties = { fontSize: 13, lineHeight: 1.5 };
  return (
    <div style={{ padding: '14px 16px 18px', background: tint(R.cyan, 4), display: 'grid', gap: 18 }}>
      <div className="gu-noprint" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" style={btn(R.cyan, true)} onClick={() => setMsg(addToWatchlist(r))}>Add to watchlist</button>
        {r.px && r.k !== 'CUT' && <button type="button" style={btn(R.cyan)} disabled={busy} onClick={async () => { setBusy(true); setMsg(await alertBelow(r)); setBusy(false); }}>{busy ? 'Saving…' : 'Alert if the raise is taken back'}</button>}
        <button type="button" style={btn(R.cyan)} onClick={() => setMsg(saveNote(r))}>Note in logbook</button>
        <a href={`/charts?ticker=${encodeURIComponent(r.t)}&market=${r.m}`} style={{ ...btn(R.dim), textDecoration: 'none' }}>Open chart</a>
        {msg && <span role="status" style={{ fontSize: 12.5, color: msg.ok ? R.green : R.amber }}>{msg.text}</span>}
      </div>
      {b && <BoardScoreDetail b={b} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,330px),1fr))', gap: 22 }}>
        <div style={card}>
          <H>The figures</H>
          {r.ch.map((c, i) => <div key={i} style={line}>{c.name} {c.per}: {c.b ? <>{showRange(c.b, c)} → <b>{showRange(c.a, c)}</b> <span style={{ color: tone(c.d) }}>({sgn(c.d, c.pct ? ' points' : '%')})</span></> : showRange(c.a, c)}{c.est != null && !c.pct ? <span style={{ color: R.dim }}> · analysts had {showRange([c.est, c.est], c)}</span> : null}</div>)}
          {r.bc && <div style={line}>Against the last quarter’s beat: <b style={{ color: BEAT[r.bc.v][1] }}>{BEAT[r.bc.v][0]}</b>{r.bc.ratio != null ? ` (${r.bc.ratio}× the beat)` : ''}.</div>}
          {(r.gap?.pct != null || r.est?.chg != null) && <div style={line}>Analysts: {[r.gap?.pct != null ? `guide ${sgn(r.gap.pct)} against their figure` : '', r.est?.chg != null ? `profit per share estimate ${sgn(r.est.chg)} since` : ''].filter(Boolean).join(', ')}.</div>}
          {r.also.map((a, i) => <div key={i} style={{ ...line, color: R.dim }}>{a} (no old figure)</div>)}
          {!!r.text?.length && <blockquote style={{ margin: '8px 0 0', paddingLeft: 10, borderLeft: `2px solid ${R.border}`, fontSize: 12.5, color: R.dim }}>{r.text.map((t, i) => <div key={i}>New: “{t}”</div>)}{r.was && r.was !== r.text[0] && <div>Old: “{r.was}”</div>}</blockquote>}
          {r.k === 'UNSURE' && <p style={{ ...line, margin: '8px 0 0', color: R.amber }}>{r.fl.includes('other') ? 'Another measure moved (for example investment, shops or shares), not sales or profit.' : 'Not counted as a raise or a cut: the words do not confirm that the same guide moved.'}</p>}
          {r.why && <p style={{ ...line, margin: '8px 0 0' }}>Company’s reason: {r.why}</p>}
          <div style={{ fontSize: 12, color: R.dim, marginTop: 8 }}>{r.first ? `On this board since ${new Date(r.first).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : ''}{r.fl.includes('prior-fixed') ? ' The old figure was replaced by the newest one the company had given.' : ''}{r.fl.includes('wording') ? ' The type follows the figures, not the headline.' : ''}</div>
        </div>
        {r.sc && <div style={card}>
          <H>Raise score {r.sc.now}: why</H>
          {r.sc.parts.map((p) => (
            <div key={p.k} style={{ display: 'grid', gridTemplateColumns: '118px 58px 1fr', gap: 8, fontSize: 12.5, padding: '3px 0', alignItems: 'baseline' }}>
              <b>{PART_NAME[p.k]}</b><span style={{ color: p.pts == null ? R.faint : R.text, whiteSpace: 'nowrap' }}>{p.pts == null ? 'unknown' : `${Math.round(p.pts)} of ${p.max}`}</span><span style={{ color: R.dim }}>{p.why}</span>
            </div>
          ))}
          <div style={{ fontSize: 12, color: R.dim, marginTop: 6 }}>Sum {r.sc.s} ({r.sc.known}% of the points are known). After age: {r.sc.now}, range {r.sc.lo}–{r.sc.hi}. Age pulls it toward 40: half after {HALF_LIFE_DAYS} days. The weights are a judgement; the table below tests them. The analysts’ figure is the one stored with the results of that day and may already include the raise.</div>
        </div>}
        <div style={card}>
          <H>Share price</H>
          {r.px ? <><Spark p={r.px} />
            <div style={{ ...line, marginTop: 6 }}>Two days: {sgn(r.px.react)}{r.px.reactA != null && <> ({sgn(r.px.reactA)} without the index{r.exp != null && <>; usual for this size {sgn(r.exp)}</>})</>}. Then against the index: {(['1', '5', '20', '60'] as const).map((h, i) => `${h} ${h === '1' ? 'session' : 'sessions'} ${sgn(r.px!.f[i])}`).join(', ')}.</div>
            {r.px.run != null && <div style={line}>In the month before: {sgn(r.px.run)} against the index{r.px.run >= 15 ? ': part of the news was expected' : ''}.</div>}</> : <div style={{ ...line, color: R.dim }}>No daily prices for this company.</div>}
        </div>
        {r.k === 'RAISE' && !r.newer && <div style={card}><H>When to buy after the raise</H><EntryPlan t={r.t} m={r.m} /></div>}
        <div style={card}>
          {r.stop.length > 0 && <><H>What would prove the raise wrong</H><ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>{r.stop.map((s, i) => <li key={i} style={line}>{s}</li>)}</ul></>}
          <H>Context</H>
          <div style={line}>{r.tide === 'sector' ? `Many companies in ${r.sec} raise at the moment: part of this is the sector, not the company.` : r.tide === 'against' ? `More companies than usual in ${r.sec} are cutting: this raise goes against its sector.` : r.sec ? `No clear sector wave in ${r.sec}: this looks like the company’s own news.` : 'Sector not known.'}</div>
          {r.cred.guidesLow && <div style={line}>Raised three times or more and never cut on record: it probably guides low on purpose, so a raise is less of a surprise.</div>}
          {r.stage != null && <div style={line}>Stage {r.stage} · strength rating {r.rs ?? 'not known'}</div>}
          <GuForensicPanel market={r.m} ticker={r.t} />
        </div>
        <div style={card}>
          <H>Earlier and later statements</H>
          {hist.length ? hist.map((h) => <div key={h.id} style={line}><button type="button" onClick={() => onPick(h.id)} style={link}>{day(h.d)}</button> {KIND_WORD[h.k]}: {changeText(h)}</div>) : <div style={{ ...line, color: R.dim }}>No other statement in the last 120 days.</div>}
        </div>
        <div style={card}>
          <H>Raises of similar companies</H>
          {peers.length ? peers.map((p) => <div key={p.id} style={line}><button type="button" onClick={() => onPick(p.id)} style={link}>{p.t}</button> <span style={{ color: R.dim }}>{eurText(eurM(p, fx))}</span> · {sgn(p.ch[p.head]?.e)} · score {p.sc!.now}</div>) : <div style={{ ...line, color: R.dim }}>No raise from the same industry or sector.</div>}
        </div>
      </div>
    </div>
  );
}
const link: React.CSSProperties = { background: 'none', border: 0, padding: 0, color: R.cyan, fontWeight: 700, cursor: 'pointer', fontSize: 13 };

'use client';
// zzz1429 — the Raise board: every guidance raise, cut and repeat of 120 days in one ranked table, each row with its reasons, and below it
// the test of what happened afterwards. Reads /api/v1/guidance-board (one answer per market, stored by the hourly job).
import { useKept } from '@/lib/use-kept';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { R, tint, box } from './gu-tokens';
import { btn, Chip } from './GuBits';
import { GuBoardDetail } from './GuBoardDetail';
import { GuBoardStudy } from './GuBoardStudy';
import { boardCsv, changeText, eurM, eurText, filterRows, GB_DEFAULT, keyOf, KIND_WORD, type GbFilter } from '@/lib/guidance-board/view';
import { wordOf } from '@/lib/guidance-board/score';
import { orderByScore, scoreCells, SCORE_CSV, SCORE_SORTS, type ScoreKey, type ScoreMap } from '@/lib/guidance-board/scores';
import { overallWord } from '@/lib/gu-overall';
import { DecisionText, Num, PeerText } from './BoardScores';
import { useBoard } from './use-board';
import { GuForensicChip, useGuForensic } from './GuForensic';
import type { GbKind, GbRow } from '@/lib/guidance-board/types';
import { saveFile } from '@/components/rotation/bits';

export const sgn = (v: number | null | undefined, u = '%', dp = 1) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}${u}`);
export const tone = (v: number | null | undefined) => (v == null ? R.faint : v > 0 ? R.green : v < 0 ? R.red : R.dim);
export const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const KIND_TONE: Record<GbKind, string> = { RAISE: R.green, CUT: R.red, MIXED: R.amber, REAFFIRM: R.grey, INITIATE: R.violet, UNSURE: R.amber };
export const BEAT = { MORE: ['More than the beat', R.green], NO_BEAT: ['Raised without a beat', R.green], SAME: ['Beat passed on', R.dim], LESS: ['Less than the beat', R.amber] } as const;
const SEEN = 'mc:gu-board-seen:v1', PAGE = 40;

const Pick = ({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) => (
  <button type="button" aria-pressed={on} title={title} onClick={onClick} style={{ ...btn(on ? R.cyan : R.grey, on), fontSize: 12.5, padding: '5px 11px', color: on ? R.cyan : R.text }}>{children}</button>
);
export function ScoreCell({ r }: { r: GbRow }) {
  if (!r.sc) return <span style={{ color: R.faint }}>—</span>;
  const { now, lo, hi } = r.sc, w = wordOf(now), c = now >= 52 ? R.green : now >= 40 ? R.dim : R.amber;
  return (
    <div title={`Score today ${now}. If every unknown part turned out badly or well: ${lo} to ${hi}.`} style={{ minWidth: 92 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}><b style={{ fontSize: 16, color: c }}>{now}</b><span style={{ fontSize: 11.5, color: R.dim }}>{w}</span></div>
      <div aria-hidden style={{ position: 'relative', height: 4, borderRadius: 2, background: R.border, marginTop: 3 }}>
        <div style={{ position: 'absolute', left: `${lo}%`, width: `${Math.max(1, hi - lo)}%`, top: 0, bottom: 0, borderRadius: 2, background: tint(R.cyan, 38) }} />
        <div style={{ position: 'absolute', left: `${now}%`, width: 2, top: -2, bottom: -2, background: c }} />
      </div>
    </div>
  );
}

export function GuBoard({ held, scores, state, onAllSizes }: { held: string[]; /** zzz1430: the company scores, worked out once by the Focus list */ scores: ScoreMap; state: { reading: boolean; failed: boolean }; onAllSizes: (on: boolean) => void }) {
  const { packs, rows: all, err, busy, read } = useBoard(), [by, setBy] = useKept<ScoreKey>('mc:kept:guidance-upgrades-guboard:by', 'overall'), [min, setMin] = useKept('mc:kept:guidance-upgrades-guboard:min', 0);
  const [f, setF] = useState<GbFilter>(GB_DEFAULT), [open, setOpen] = useState<string | null>(null), [n, setN] = useState(PAGE), [cur, setCur] = useState(-1), [seenAt, setSeenAt] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const set = useCallback((x: Partial<GbFilter>) => { setF((o) => ({ ...o, ...x })); setN(PAGE); setCur(-1); }, []);
  useEffect(() => { try { const q = new URLSearchParams(window.location.search).get('q'); if (q) set({ q: q.trim() }); } catch { /* no window */ } }, [set]);   // zzz1435 — ?q= from Company Lab
  useEffect(() => { try { setSeenAt(localStorage.getItem(SEEN)); const t = setTimeout(() => { try { localStorage.setItem(SEEN, new Date().toISOString()); } catch { /* blocked */ } }, 20_000); return () => clearTimeout(t); } catch { return undefined; } }, []);

  const fx = packs[0]?.fx ?? { eurUsd: null, usdInr: null };
  const heldSet = useMemo(() => new Set(held), [held]), now = packs.reduce((x, p) => (p.builtAt > x ? p.builtAt : x), '') || new Date(0).toISOString();
  const scored = f.kind === 'RAISE' && !f.q;
  const forensic = useGuForensic(useMemo(() => all.map((r) => ({ market: r.m, ticker: r.t })), [all])), [safe, setSafe] = useKept('mc:kept:guidance-upgrades-guboard:safe', false);
  const danger = useCallback((r: GbRow) => forensic(r.m, r.t)?.band === 'DANGER', [forensic]);   // zzz1448 — a company without a score stays
  const base = useMemo(() => { const x = filterRows(all, f, { now, held: heldSet, seenAt }); return scored ? orderByScore(x, scores, by, min) : x; }, [all, f, now, heldSet, seenAt, scored, scores, by, min]);
  const nDanger = useMemo(() => base.filter(danger).length, [base, danger]), rows = useMemo(() => (safe ? base.filter((r) => !danger(r)) : base), [base, safe, danger]);
  useEffect(() => { onAllSizes(f.cap === 'ALL' || !!f.q); }, [f.cap, f.q, onAllSizes]);
  const sectors = useMemo(() => [...new Set(all.filter((r) => f.market === 'ALL' || r.m === f.market).map((r) => r.sec).filter((s): s is string => !!s))].sort(), [all, f.market]);
  const fresh = useMemo(() => (seenAt ? all.filter((r) => r.first && r.first > seenAt && r.k !== 'INITIATE').length : 0), [all, seenAt]);
  const counts = useMemo(() => { const w = filterRows(all, { ...f, kind: 'ALL', q: '' }, { now, held: heldSet, seenAt }); return { RAISE: w.filter((r) => r.k === 'RAISE' && !r.newer).length, CUT: w.filter((r) => r.k === 'CUT' || r.k === 'MIXED').length, REST: w.filter((r) => r.k === 'REAFFIRM' || r.k === 'INITIATE').length, CHECK: w.filter((r) => r.k === 'UNSURE').length, ALL: w.length }; }, [all, f, now, heldSet, seenAt]);
  const shown = rows.slice(0, n);
  const key = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea,button,a')) return;
    const d = e.key === 'j' || e.key === 'ArrowDown' ? 1 : e.key === 'k' || e.key === 'ArrowUp' ? -1 : 0;
    if (d) { e.preventDefault(); const i = Math.max(0, Math.min(shown.length - 1, cur + d)); setCur(i); body.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && shown[cur]) setOpen((o) => (o === shown[cur].id ? null : shown[cur].id));
    else if (e.key === 'Escape') setOpen(null);
  };
  const th: React.CSSProperties = { textAlign: 'left', fontSize: 11.5, fontWeight: 700, color: R.dim, padding: '8px 10px', borderBottom: `1px solid ${R.border}`, whiteSpace: 'nowrap', background: R.bg2 };
  const head = (k: ScoreKey, label: string, title: string) => <th style={th} title={title} aria-sort={scored && by === k ? 'descending' : undefined}>{scored ? <button type="button" onClick={() => { setBy(k); setN(PAGE); setCur(-1); }} style={{ all: 'unset', cursor: 'pointer', color: by === k ? R.cyan : R.dim }}>{label}{by === k ? ' ▼' : ''}</button> : label}</th>;
  const td: React.CSSProperties = { padding: '9px 10px', borderBottom: `1px solid ${R.border}`, verticalAlign: 'top', fontSize: 13.5 };
  if (!all.length) return (
    <div style={box({ padding: 14, fontSize: 13.5 })} role={busy ? 'status' : 'alert'}>
      {busy ? 'Reading the board…' : <>{err.US || err.IN || 'The board is empty.'} <button type="button" style={btn(R.cyan, true)} onClick={() => void read(true)}>Try again</button></>}
    </div>
  );
  return (
    <div className="gub" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <style>{CSS}</style>
      <div style={{ fontSize: 12.5, color: R.dim, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        {packs.map((p) => <span key={p.market}><b style={{ color: R.text }}>{p.market === 'US' ? 'USA' : 'India'}</b> {p.all.up} {p.all.up === 1 ? 'raise' : 'raises'}, {p.all.down} {p.all.down === 1 ? 'cut' : 'cuts'} in 60 days · read {new Date(p.sourceAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>)}
        {(['US', 'IN'] as const).filter((m) => err[m]).map((m) => <span key={m} role="alert" style={{ color: R.amber }}>{m === 'US' ? 'USA' : 'India'}: {err[m]}</span>)}
        {fresh > 0 && <button type="button" style={btn(R.violet, f.fresh)} onClick={() => set({ fresh: !f.fresh, kind: 'ALL', cap: 'ALL' })}>{fresh} new since your last visit</button>}
      </div>
      <div className="gu-noprint" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {([['RAISE', 'Raises'], ['CUT', 'Cuts and mixed'], ['REST', 'Repeated and first'], ['CHECK', 'To check'], ['ALL', 'All']] as const).map(([k, l]) => <Pick key={k} on={f.kind === k} onClick={() => set({ kind: k })}>{l} ({counts[k]})</Pick>)}
        <span aria-hidden style={{ width: 8 }} />
        {([['ALL', 'India + USA'], ['IN', 'India'], ['US', 'USA']] as const).map(([k, l]) => <Pick key={k} on={f.market === k} onClick={() => set({ market: k, sector: '' })}>{l}</Pick>)}
        <span aria-hidden style={{ width: 8 }} />
        <Pick on={f.cap === 'SMALL'} title="India up to ₹30,000 Cr, USA up to $10B" onClick={() => set({ cap: f.cap === 'SMALL' ? 'ALL' : 'SMALL' })}>Small and mid only</Pick>
        <Pick on={f.mine} onClick={() => set({ mine: !f.mine, cap: f.mine ? 'SMALL' : 'ALL' })}>My shares</Pick>
        <Pick on={safe} title="Leaves out companies with a forensic score of 40 or less. Companies without a score stay." onClick={() => { setSafe(!safe); setN(PAGE); setCur(-1); }}>🛡 Hide danger ({nDanger})</Pick>
      </div>
      <div className="gu-noprint" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="search" aria-label="Search company" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Company or ticker" style={{ ...sel, minWidth: 170 }} />
        <select aria-label="Sector" value={f.sector} onChange={(e) => set({ sector: e.target.value })} style={sel}><option value="">All sectors</option>{sectors.map((s) => <option key={s}>{s}</option>)}</select>
        <select aria-label="Size of the change" value={f.size} onChange={(e) => set({ size: Number(e.target.value) as GbFilter['size'] })} style={sel}><option value={0}>Any size</option><option value={5}>5% or more</option><option value={10}>10% or more</option></select>
        <select aria-label="Period" value={f.days} onChange={(e) => set({ days: Number(e.target.value) as GbFilter['days'] })} style={sel}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={120}>Last 120 days</option></select>
        {scored && <select aria-label="Order" value={by} onChange={(e) => { setBy(e.target.value as ScoreKey); setN(PAGE); setCur(-1); }} style={sel}>{SCORE_SORTS.map(([k, l]) => <option key={k} value={k}>Order: {l}</option>)}</select>}
        {scored && by !== 'peer' && by !== 'new' && <select aria-label="Lowest score to show" value={min} onChange={(e) => { setMin(Number(e.target.value)); setN(PAGE); }} style={sel}><option value={0}>Any score</option>{[45, 55, 65, 75].map((v) => <option key={v} value={v}>{v} or more</option>)}</select>}
        <button type="button" style={btn(R.dim)} onClick={() => saveFile(`guidance-board-${now.slice(0, 10)}.csv`, boardCsv(rows, fx, { head: SCORE_CSV, cells: (r) => scoreCells(r, scores) }))}>Save as CSV</button>
        <span style={{ fontSize: 12, color: R.dim }}>{rows.length} {rows.length === 1 ? 'row' : 'rows'}.<span className="gub-wide"> Keys: J and K move, Enter opens.</span></span>
      </div>
      {(state.reading || state.failed) && <div role="status" style={{ fontSize: 12.5, color: state.failed ? R.amber : R.dim }}>{state.failed ? 'Some company figures could not be read. The page tries again by itself; until then those scores show a dash.' : 'Reading company figures: the scores fill in and the order can still change.'}</div>}
      {f.kind === 'CHECK' && <div style={{ fontSize: 13, color: R.dim }}>Old and new figures differ here, but the company’s words do not say that this guide moved: they may belong to two different measures. Open a row to read both sentences. These rows have no score and are not in the test below.</div>}
      <div className="gu-scroll" style={box({ padding: 0 })} tabIndex={0} onKeyDown={key} aria-label="Guidance board">
        <table className="gub-main" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={th}>Company</th><th style={th}>What changed</th><th style={th} title="Change of the middle of the range">Size</th>
            <th style={th} title="Two-day move around the announcement · since then, against the index">Share price</th>
            {head('overall', 'Overall', 'Next Sky Gold 40%, Multibagger 35%, price against comparable companies 25%')}
            {head('sky', 'Sky Gold', 'Next Sky Gold: 0 to 100, growth, profit, returns, debt and risk checks')}
            {head('mb', 'Multibagger', 'Room to grow for years: 0 to 100')}
            {head('opp', 'Opportunity', 'What the guide would mean for profit and price: 0 to 100')}
            {head('peer', 'Price vs peers', 'Price for each unit of sales, against companies with the same margin, growth and sector')}
            <th style={th}>Decision</th>
            {head('raise', 'Raise score', 'Quality of the raise itself: size, beat, analysts, record, age')}
          </tr></thead>
          <tbody ref={body}>
            {shown.map((r, i) => {
              const c = r.ch[r.head], isOpen = open === r.id, e = eurText(eurM(r, fx)), b = r.k === 'RAISE' && !r.newer ? scores.get(keyOf(r)) ?? null : null;
              return (
                <React.Fragment key={r.id}>
                  <tr data-i={i} tabIndex={0} aria-expanded={isOpen} onClick={(ev) => { if ((ev.target as HTMLElement).closest('a,button')) return; setCur(i); setOpen(isOpen ? null : r.id); }} onKeyDown={(ev) => { if (ev.key === 'Enter' && ev.currentTarget === ev.target) { ev.stopPropagation(); setCur(i); setOpen(isOpen ? null : r.id); } }} style={{ background: cur === i || isOpen ? R.bg2 : undefined }}>
                    <td style={{ ...td, minWidth: 180, maxWidth: 260 }}>
                      <div><b>{r.t}</b> <span style={{ color: R.dim, fontSize: 12 }}>{r.m === 'IN' ? 'India' : 'USA'}{e ? ` · ${e}` : ''}</span>{heldSet.has(keyOf(r)) && <> <Chip color={R.cyan}>You own it</Chip></>}</div>
                      <div style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.n}</div>
                      <div style={{ fontSize: 12, color: R.dim }}>{r.sec ?? 'Sector not known'}</div>
                      <div style={{ marginTop: 3 }}><GuForensicChip f={forensic(r.m, r.t)} /></div>
                    </td>
                    <td style={{ ...td, minWidth: 230 }}>
                      <div><Chip color={KIND_TONE[r.k]}>{KIND_WORD[r.k]}</Chip> <span style={{ fontSize: 12, color: R.dim }}>{day(r.d)}{r.newer ? ` · newer guidance ${day(r.newer)}` : ''}</span></div>
                      <div style={{ marginTop: 3 }}>{changeText(r)}</div>
                      {r.ch.length > 1 && <div style={{ fontSize: 12, color: R.dim }}>+{r.ch.length - 1} more {r.ch.length === 2 ? 'measure' : 'measures'}</div>}
                      {(r.fl.includes('big') || r.fl.includes('one-off') || r.fl.includes('deal') || r.fl.includes('currency')) && <div style={{ fontSize: 12, color: R.amber }}>{r.fl.includes('big') ? 'Unusually large: check it' : r.fl.includes('one-off') ? 'Text names a one-off item' : r.fl.includes('deal') ? 'Text names a deal' : 'Text names currency'}</div>}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}><b style={{ color: tone(c?.d) }}>{sgn(c?.d, c?.pct ? ' pts' : '%')}</b>{c?.pct && c.e != null && <div style={{ fontSize: 12, color: R.dim }}>{sgn(c.e)} effect</div>}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}><div><span style={{ color: R.dim, fontSize: 12 }}>2 days </span><b style={{ color: tone(r.px?.react) }}>{sgn(r.px?.react)}</b></div><div><span style={{ color: R.dim, fontSize: 12 }}>since </span><b style={{ color: tone(r.px?.sinceA) }}>{sgn(r.px?.sinceA)}</b></div></td>
                    <td className="gub-s" data-l="Overall" style={td}>{b?.overall ? <><Num v={b.overall.score} good={65} mid={52} big /><div style={{ fontSize: 11.5, color: R.dim }}>{overallWord(b.overall.score)}{b.overall.parts.some((x) => x.v == null) ? ' · 2 of 3 parts' : ''}</div></> : <span style={{ color: R.faint }}>—</span>}</td>
                    <td className="gub-s" data-l="Sky Gold" style={td}><Num v={b?.sky.score} title={b?.sky.summary} /></td>
                    <td className="gub-s" data-l="Multibagger" style={td}><Num v={b?.mb.score} good={60} mid={45} /></td>
                    <td className="gub-s" data-l="Opportunity" style={td}><Num v={b?.opp.score} title={b && b.opp.score == null ? 'The guide gives no growth that can be checked against last year' : undefined} /></td>
                    <td className="gub-s" data-l="Price vs peers" style={td}>{b ? <PeerText b={b} /> : <span style={{ color: R.faint }}>—</span>}</td>
                    <td className="gub-s" data-l="Decision" style={{ ...td, minWidth: 104 }}>{b ? <DecisionText b={b} /> : <span style={{ color: R.faint }}>—</span>}</td>
                    <td className="gub-s" data-l="Raise score" style={td}><ScoreCell r={r} /></td>
                  </tr>
                  {isOpen && <tr><td colSpan={11} style={{ padding: 0, borderBottom: `1px solid ${R.border}` }}><GuBoardDetail b={b} r={r} all={all} fx={fx} onPick={(id) => { const t = all.find((x) => x.id === id); if (t) { set({ q: t.t, sector: '' }); setOpen(id); } }} /></td></tr>}
                </React.Fragment>
              );
            })}
            {!shown.length && <tr><td colSpan={11} style={{ ...td, color: R.dim }}>Nothing matches these filters. <button type="button" style={btn(R.cyan)} onClick={() => { setF(GB_DEFAULT); setN(PAGE); }}>Clear filters</button></td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > n && <button type="button" className="gu-noprint" style={{ ...btn(R.cyan), alignSelf: 'flex-start', fontSize: 13, padding: '7px 14px' }} onClick={() => setN(n + PAGE)}>Show {Math.min(PAGE, rows.length - n)} more of {rows.length}</button>}
      <GuBoardStudy packs={f.market === 'ALL' ? packs : packs.filter((p) => p.market === f.market)} onSector={(m, s) => set({ market: m, sector: s, kind: 'ALL', cap: 'ALL', q: '' })} />
    </div>
  );
}
const sel: React.CSSProperties = { fontSize: 13, padding: '6px 9px', borderRadius: 6, border: `1px solid ${R.border}`, background: R.bg, color: R.text };
const CSS = `.gub tr[data-i]{cursor:pointer}.gub tr[data-i]:hover{background:var(--mc-bg-2)}.gub tr[data-i]:focus-visible{outline:2px solid var(--mc-cyan);outline-offset:-2px}
@media(max-width:760px){.gub .gub-wide,.gub-main>thead{display:none}.gub-main,.gub-main>tbody,.gub-main>tbody>tr{display:block}
.gub tr[data-i]{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-bottom:1px solid var(--mc-bg-4);padding:6px 0}
.gub tr[data-i]>td{border-bottom:0!important;min-width:0!important;max-width:none!important;padding:5px 10px!important}
.gub tr[data-i]>td:nth-child(1),.gub tr[data-i]>td:nth-child(2){grid-column:1/4}.gub tr[data-i]>td:nth-child(4){grid-column:2/4}
.gub tr[data-i]>td.gub-s::before{content:attr(data-l);display:block;font-size:11px;color:var(--mc-text-3)}
.gub-main>tbody>tr:not([data-i])>td{display:block}.gub select{flex:1 1 42%;min-width:0}}`;

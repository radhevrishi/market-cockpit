'use client';
// zzz1429 — the Raise board: every guidance raise, cut and repeat of 120 days in one ranked table, each row with its reasons, and below it
// the test of what happened afterwards. Reads /api/v1/guidance-board (one answer per market, stored by the hourly job).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { R, tint, box } from './gu-tokens';
import { btn, Chip } from './GuBits';
import { GuBoardDetail } from './GuBoardDetail';
import { GuBoardStudy } from './GuBoardStudy';
import { boardCsv, changeText, eurM, eurText, filterRows, GB_DEFAULT, keyOf, KIND_WORD, type GbFilter } from '@/lib/guidance-board/view';
import { wordOf } from '@/lib/guidance-board/score';
import type { GbKind, GbMarket, GbPayload, GbRow } from '@/lib/guidance-board/types';
import { saveFile } from '@/components/rotation/bits';

export const sgn = (v: number | null | undefined, u = '%', dp = 1) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}${u}`);
export const tone = (v: number | null | undefined) => (v == null ? R.faint : v > 0 ? R.green : v < 0 ? R.red : R.dim);
export const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const KIND_TONE: Record<GbKind, string> = { RAISE: R.green, CUT: R.red, MIXED: R.amber, REAFFIRM: R.grey, INITIATE: R.violet, UNSURE: R.amber };
const BEAT = { MORE: ['More than the beat', R.green], NO_BEAT: ['Raised without a beat', R.green], SAME: ['Beat passed on', R.dim], LESS: ['Less than the beat', R.amber] } as const;
const SEEN = 'mc:gu-board-seen:v1', PAGE = 40;

const mem: Partial<Record<GbMarket, { p: GbPayload; at: number }>> = {};
async function load(m: GbMarket, force = false): Promise<GbPayload> {
  const h = mem[m]; if (!force && h && Date.now() - h.at < 5 * 60_000) return h.p;
  const r = await fetch(`/api/v1/guidance-board?market=${m.toLowerCase()}`, { signal: AbortSignal.timeout(45_000) }), j = await r.json().catch(() => null);
  if (!j?.ok) throw new Error(j?.error || 'The board could not be read.');
  mem[m] = { p: j, at: Date.now() }; return j;
}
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

export function GuBoard({ held }: { held: string[] }) {
  const [data, setData] = useState<Partial<Record<GbMarket, GbPayload>>>({}), [err, setErr] = useState<Partial<Record<GbMarket, string>>>({}), [busy, setBusy] = useState(true);
  const [f, setF] = useState<GbFilter>(GB_DEFAULT), [open, setOpen] = useState<string | null>(null), [n, setN] = useState(PAGE), [cur, setCur] = useState(-1), [seenAt, setSeenAt] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const set = useCallback((x: Partial<GbFilter>) => { setF((o) => ({ ...o, ...x })); setN(PAGE); setCur(-1); }, []);
  const read = useCallback(async (force = false) => {
    setBusy(true);
    await Promise.all((['US', 'IN'] as const).map((m) => load(m, force).then((p) => { setData((o) => ({ ...o, [m]: p })); setErr((o) => ({ ...o, [m]: undefined })); }).catch((e) => setErr((o) => ({ ...o, [m]: String(e?.name === 'TimeoutError' ? 'The server did not answer in time.' : e?.message || e) })))));
    setBusy(false);
  }, []);
  useEffect(() => { void read(); const t = setInterval(() => { if (!document.hidden) void read(); }, 10 * 60_000); return () => clearInterval(t); }, [read]);
  useEffect(() => { try { setSeenAt(localStorage.getItem(SEEN)); const t = setTimeout(() => { try { localStorage.setItem(SEEN, new Date().toISOString()); } catch { /* blocked */ } }, 20_000); return () => clearTimeout(t); } catch { return undefined; } }, []);

  const packs = useMemo(() => (['US', 'IN'] as const).map((m) => data[m]).filter((p): p is GbPayload => !!p), [data]);
  const all = useMemo(() => packs.flatMap((p) => p.rows), [packs]), fx = packs[0]?.fx ?? { eurUsd: null, usdInr: null };
  const heldSet = useMemo(() => new Set(held), [held]), now = packs.reduce((x, p) => (p.builtAt > x ? p.builtAt : x), '') || new Date(0).toISOString();
  const rows = useMemo(() => filterRows(all, f, { now, held: heldSet, seenAt }), [all, f, now, heldSet, seenAt]);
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
  const td: React.CSSProperties = { padding: '9px 10px', borderBottom: `1px solid ${R.border}`, verticalAlign: 'top', fontSize: 13.5 };
  if (!all.length) return (
    <div style={box({ padding: 14, fontSize: 13.5 })} role={busy ? 'status' : 'alert'}>
      {busy ? 'Reading the board…' : <>{err.US || err.IN || 'The board is empty.'} <button type="button" style={btn(R.cyan, true)} onClick={() => void read(true)}>Try again</button></>}
    </div>
  );
  return (
    <div className="gub" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <style>{'.gub tr[data-i]{cursor:pointer}.gub tr[data-i]:hover{background:var(--mc-bg-2)}.gub tr[data-i]:focus-visible{outline:2px solid var(--mc-cyan);outline-offset:-2px}@media(max-width:760px){.gub .gub-wide,.gub-main>thead{display:none}.gub-main,.gub-main>tbody,.gub-main>tbody>tr{display:block}.gub tr[data-i]{display:grid;grid-template-columns:minmax(0,1fr) auto;border-bottom:1px solid var(--mc-bg-4);padding:4px 0}.gub tr[data-i]>td{border-bottom:0!important;min-width:0!important;padding:5px 10px!important}.gub tr[data-i]>td:nth-child(1){grid-area:1/1}.gub tr[data-i]>td:nth-child(7){grid-area:1/2}.gub tr[data-i]>td:nth-child(2){grid-area:2/1/3/3}.gub tr[data-i]>td:nth-child(3){grid-area:3/1}.gub tr[data-i]>td:nth-child(6){grid-area:3/2}.gub-main>tbody>tr:not([data-i])>td{display:block}}'}</style>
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
      </div>
      <div className="gu-noprint" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="search" aria-label="Search company" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Company or ticker" style={{ ...sel, minWidth: 170 }} />
        <select aria-label="Sector" value={f.sector} onChange={(e) => set({ sector: e.target.value })} style={sel}><option value="">All sectors</option>{sectors.map((s) => <option key={s}>{s}</option>)}</select>
        <select aria-label="Size of the change" value={f.size} onChange={(e) => set({ size: Number(e.target.value) as GbFilter['size'] })} style={sel}><option value={0}>Any size</option><option value={5}>5% or more</option><option value={10}>10% or more</option></select>
        <select aria-label="Period" value={f.days} onChange={(e) => set({ days: Number(e.target.value) as GbFilter['days'] })} style={sel}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={120}>Last 120 days</option></select>
        <button type="button" style={btn(R.dim)} onClick={() => saveFile(`guidance-board-${now.slice(0, 10)}.csv`, boardCsv(rows, fx))}>Save as CSV</button>
        <span style={{ fontSize: 12, color: R.dim }}>{rows.length} {rows.length === 1 ? 'row' : 'rows'}.<span className="gub-wide"> Keys: J and K move, Enter opens.</span></span>
      </div>
      {f.kind === 'CHECK' && <div style={{ fontSize: 13, color: R.dim }}>Old and new figures differ here, but the company’s words do not say that this guide moved: they may belong to two different measures. Open a row to read both sentences. These rows have no score and are not in the test below.</div>}
      <div className="gu-scroll" style={box({ padding: 0 })} tabIndex={0} onKeyDown={key} aria-label="Guidance board">
        <table className="gub-main" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={th}>Company</th><th style={th}>What changed</th><th style={th} title="Change of the middle of the range">Size</th>
            <th style={th} className="gub-wide" title="Did the year’s guide rise by more than the last quarter beat analysts?">Against the beat</th>
            <th style={th} className="gub-wide" title="New guide against the analysts’ figure of that day · next year’s EPS estimate since before the announcement">Analysts</th>
            <th style={th} title="Two-day move around the announcement · since then, against the index">Share price</th><th style={th}>Score today</th>
          </tr></thead>
          <tbody ref={body}>
            {shown.map((r, i) => {
              const c = r.ch[r.head], isOpen = open === r.id, e = eurText(eurM(r, fx));
              return (
                <React.Fragment key={r.id}>
                  <tr data-i={i} tabIndex={0} aria-expanded={isOpen} onClick={(ev) => { if ((ev.target as HTMLElement).closest('a,button')) return; setCur(i); setOpen(isOpen ? null : r.id); }} onKeyDown={(ev) => { if (ev.key === 'Enter' && ev.currentTarget === ev.target) { ev.stopPropagation(); setCur(i); setOpen(isOpen ? null : r.id); } }} style={{ background: cur === i || isOpen ? R.bg2 : undefined }}>
                    <td style={{ ...td, minWidth: 180, maxWidth: 260 }}>
                      <div><b>{r.t}</b> <span style={{ color: R.dim, fontSize: 12 }}>{r.m === 'IN' ? 'India' : 'USA'}{e ? ` · ${e}` : ''}</span>{heldSet.has(keyOf(r)) && <> <Chip color={R.cyan}>You own it</Chip></>}</div>
                      <div style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.n}</div>
                      <div style={{ fontSize: 12, color: R.dim }}>{r.sec ?? 'Sector not known'}</div>
                    </td>
                    <td style={{ ...td, minWidth: 230 }}>
                      <div><Chip color={KIND_TONE[r.k]}>{KIND_WORD[r.k]}</Chip> <span style={{ fontSize: 12, color: R.dim }}>{day(r.d)}{r.newer ? ` · newer guidance ${day(r.newer)}` : ''}</span></div>
                      <div style={{ marginTop: 3 }}>{changeText(r)}</div>
                      {r.ch.length > 1 && <div style={{ fontSize: 12, color: R.dim }}>+{r.ch.length - 1} more {r.ch.length === 2 ? 'measure' : 'measures'}</div>}
                      {(r.fl.includes('big') || r.fl.includes('one-off') || r.fl.includes('deal') || r.fl.includes('currency')) && <div style={{ fontSize: 12, color: R.amber }}>{r.fl.includes('big') ? 'Unusually large: check the source' : r.fl.includes('one-off') ? 'Text names a one-off item' : r.fl.includes('deal') ? 'Text names a deal' : 'Text names currency'}</div>}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}><b style={{ color: tone(c?.d) }}>{sgn(c?.d, c?.pct ? ' pts' : '%')}</b>{c?.pct && c.e != null && <div style={{ fontSize: 12, color: R.dim }}>{sgn(c.e)} effect</div>}</td>
                    <td style={td} className="gub-wide">{r.bc ? <><span style={{ color: BEAT[r.bc.v][1], fontWeight: 600 }}>{BEAT[r.bc.v][0]}</span>{r.bc.ratio != null && <div style={{ fontSize: 12, color: R.dim }}>{r.bc.ratio}× the beat</div>}</> : <span style={{ color: R.faint }}>Not known</span>}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }} className="gub-wide"><div><span style={{ color: R.dim, fontSize: 12 }}>Guide </span><b style={{ color: tone(r.gap?.pct) }}>{sgn(r.gap?.pct)}</b></div><div><span style={{ color: R.dim, fontSize: 12 }}>EPS since </span><b style={{ color: tone(r.est?.chg) }}>{sgn(r.est?.chg)}</b></div></td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}><div><span style={{ color: R.dim, fontSize: 12 }}>2 days </span><b style={{ color: tone(r.px?.react) }}>{sgn(r.px?.react)}</b></div><div><span style={{ color: R.dim, fontSize: 12 }}>since </span><b style={{ color: tone(r.px?.sinceA) }}>{sgn(r.px?.sinceA)}</b></div></td>
                    <td style={td}><ScoreCell r={r} /></td>
                  </tr>
                  {isOpen && <tr><td colSpan={7} style={{ padding: 0, borderBottom: `1px solid ${R.border}` }}><GuBoardDetail r={r} all={all} fx={fx} onPick={(id) => { const t = all.find((x) => x.id === id); if (t) { set({ q: t.t, sector: '' }); setOpen(id); } }} /></td></tr>}
                </React.Fragment>
              );
            })}
            {!shown.length && <tr><td colSpan={7} style={{ ...td, color: R.dim }}>Nothing matches these filters. <button type="button" style={btn(R.cyan)} onClick={() => { setF(GB_DEFAULT); setN(PAGE); }}>Clear filters</button></td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > n && <button type="button" className="gu-noprint" style={{ ...btn(R.cyan), alignSelf: 'flex-start', fontSize: 13, padding: '7px 14px' }} onClick={() => setN(n + PAGE)}>Show {Math.min(PAGE, rows.length - n)} more of {rows.length}</button>}
      <GuBoardStudy packs={f.market === 'ALL' ? packs : packs.filter((p) => p.market === f.market)} onSector={(m, s) => set({ market: m, sector: s, kind: 'ALL', cap: 'ALL', q: '' })} />
    </div>
  );
}
const sel: React.CSSProperties = { fontSize: 13, padding: '6px 9px', borderRadius: 6, border: `1px solid ${R.border}`, background: R.bg, color: R.text };

'use client';
// zzz1424 — layer 2: rotation map and matrix. A click on either filters the leaders beside it.
import React, { useMemo, useState } from 'react';
import { T } from '@/components/dashboard/theme-rotation/tokens';
import { RrgMap } from '@/components/dashboard/theme-rotation/RrgMap';
import type { ThemeRow } from '@/lib/theme-rotation/types';
import { quadShown } from '@/lib/rotation-engine/groups';
import type { GroupRow, Quad, RotationPayload } from '@/lib/rotation-engine/types';
import { sortGroups, spread1m, type GroupSort } from '@/lib/rotation-engine/view';
import { rankChanges } from '@/lib/change-investigation';
import { Chip, n1, QuadTag, toneOf, whole } from './bits';

const QUADS: Quad[] = ['Leading', 'Improving', 'Weakening', 'Lagging'];
const place = (g: GroupRow) => g.board ?? (g.est ? { ...g.est, trail: [], vel: null, from: null } : null);
/** Which way the group is travelling now: the last step of its trail. */
export function heading(g: GroupRow): { arrow: string; speed: number } | null {
  const t = g.board?.trail;
  if (!t || t.length < 2) return null;
  const a = t[t.length - 2], b = t[t.length - 1], dx = b.x - a.x, dy = b.y - a.y, speed = Math.hypot(dx, dy);
  if (speed < 0.05) return { arrow: '·', speed: 0 };
  return { arrow: ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'][(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8], speed: Math.round(speed * 10) / 10 };
}

export const GroupPanel = React.memo(function GroupPanel({ p, sel, onSel }: { p: RotationPayload; sel: string | null; onSel: (id: string | null) => void }) {
  const [kind, setKind] = useState<'theme' | 'industry'>(sel?.startsWith('ind:') ? 'industry' : 'theme');
  const [quad, setQuad] = useState<Quad | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [sort, setSort] = useState<[GroupSort, 1 | -1]>(['rank', 1]);
  const all = useMemo(() => p.groups.filter((g) => g.kind === kind), [p, kind]);
  const change = useMemo(()=>rankChanges(all),[all]);
  const count = useMemo(() => { const c: Partial<Record<Quad, number>> = {}; for (const g of all) { const q = quadShown(g); if (q) c[q] = (c[q] || 0) + 1; } return c; }, [all]);
  const rows = useMemo(() => sortGroups(quad ? all.filter((g) => quadShown(g) === quad) : all, ...sort), [all, quad, sort]);
  const dots = useMemo(() => rows.flatMap((g) => {
    const at = place(g);
    return at ? [{ id: g.id, name: g.name, emoji: g.emoji, rsRatio: at.x, rsMomentum: at.y, quadrant: at.quad, trail: at.trail, quadrantMove: at.from && at.from !== at.quad ? { from: at.from, to: at.quad } : null } as unknown as ThemeRow] : [];
  }), [rows]);
  const mark = useMemo(() => new Set(sel ? [sel] : []), [sel]);
  const india = p.market === 'IN';
  const cols: Array<[GroupSort, string, string]> = [
    ['x3', 'vs index 3M', `Middle stock against the ${p.benchName}, points, 3 months`], ['x1', '1M', 'The same over one month'],
    ['st2', 'Stage 2', 'Share of the group’s stocks in weekly Stage 2'], ['a50', '>50-day', 'Share of the group’s stocks above their 50-day line'],
    ['ew', 'Equal − cap', 'One-month return with equal weights minus the return weighted by market value. Above zero: the smaller members lead. Below zero: a few large ones carry the group.'],
    ['vol', 'Volume', '10-day against 60-day average volume, middle stock'], ...(india ? [['dlv', 'Delivery', 'Change of the delivery share, points, middle stock'] as [GroupSort, string, string]] : []), ['lead', 'Leaders', 'Stocks with a score of 65 or more, of all liquid members'],
  ];
  const grid = { gridTemplateColumns: `minmax(130px,1.6fr) 100px ${cols.map(([k]) => (k === 'a50' ? 'minmax(66px,.6fr)' : 'minmax(46px,.6fr)')).join(' ')}` };
  const pick = (id: string) => onSel(sel === id ? null : id);
  return (
    <section className="rot-panel" aria-label="Theme rotation">
      <header>
        <h2>Rotation</h2>
        <Chip on={kind === 'theme'} onClick={() => { setKind('theme'); setQuad(null); }}>Themes</Chip>
        <Chip on={kind === 'industry'} onClick={() => { setKind('industry'); setQuad(null); }} title="Made by itself from the industry label of every liquid stock; 5 or more companies make a group">Industries</Chip>
        <span className="rot-sep" />
        {QUADS.map((q) => <Chip key={q} on={quad === q} onClick={() => setQuad(quad === q ? null : q)}>{q} {count[q] || 0}</Chip>)}
      </header>
      <div className="rot-tools">
        <span className="rot-note">Median RS · 1 week · {change.covered}/{all.length} groups</span>
        {[change.rising,change.falling].map(g=>g && <Chip key={g.id} on={sel===g.id} onClick={()=>{setQuad(null);pick(g.id);}}>
          {g.change>0?'↑':'↓'} {g.name} {g.rs1} → {g.rs}
        </Chip>)}
      </div>
      <p className="rot-note">Current members only. Historical membership unavailable. {p.left.stale} stale quotes excluded market-wide.</p>
      <div className="rot-map"><RrgMap themes={dots} hover={hover} setHover={setHover} onPick={pick} highlight={mark} /></div>
      <p className="rot-note">{kind === 'theme' ? `Against the ${p.benchName}, ${all.some((g) => g.board?.trail?.length) ? 'with an eight-week trail. Ringed = changed quadrant this week' : 'placed by the middle stock until the theme board is built'}.` : `Placed by the middle stock: lead over the ${p.benchName} in 3 months (→) and whether the last month ran faster (↑).`} Click a group to see its leaders.</p>
      <div className="rot-scroll rot-matrix" role="table" aria-label="Rotation matrix">
        <div className="rot-gr rot-head" role="row" style={grid}>
          <button type="button" onClick={() => setSort(['name', sort[0] === 'name' ? (sort[1] === 1 ? -1 : 1) : 1])}>{kind === 'theme' ? 'Theme' : 'Industry'}</button>
          <button type="button" onClick={() => setSort(['rank', sort[0] === 'rank' ? (sort[1] === 1 ? -1 : 1) : 1])}>Quadrant</button>
          {cols.map(([k, l, t]) => <button key={k} type="button" title={t} aria-sort={sort[0] === k ? (sort[1] === 1 ? 'ascending' : 'descending') : undefined} onClick={() => setSort([k, sort[0] === k ? (sort[1] === 1 ? -1 : 1) : -1])}>{l}{sort[0] === k ? (sort[1] === 1 ? ' ↑' : ' ↓') : ''}</button>)}
        </div>
        {rows.map((g) => {
          const h = heading(g), sp = spread1m(g), was = g.a50p;
          return (
            <div key={g.id} role="row" tabIndex={0} aria-selected={sel === g.id} className={`rot-gr${sel === g.id ? ' on' : ''}${hover === g.id ? ' hov' : ''}`} style={grid}
              onClick={() => pick(g.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(g.id); } }} onMouseEnter={() => setHover(g.id)} onMouseLeave={() => setHover(null)}>
              <span className="rot-name" title={g.name}>{g.emoji} {g.name} <small title={g.main ? 'Main names of this theme only' : undefined}>{g.n}{g.main ? ' main' : ''}</small></span>
              <span><QuadTag q={quadShown(g)} was={g.board?.from} soft={!g.board} />{h && h.speed ? <small title={`Moved ${h.speed} in the last week`}> {h.arrow}</small> : null}</span>
              {cols.map(([k]) => {
                if (k === 'x3' || k === 'x1' || k === 'dlv') { const v = g[k]; return <span key={k} style={{ color: toneOf(v) }}>{n1(v)}</span>; }
                if (k === 'ew') return <span key={k} style={{ color: toneOf(sp) }} title={g.e1 != null ? `Equal weights ${n1(g.e1)}%, by market value ${n1(g.c1)}% (1 month)` : undefined}>{n1(sp)}</span>;
                if (k === 'a50') return <span key={k}>{whole(g.a50)}{was != null && g.a50 != null && Math.abs(g.a50 - was) >= 5 ? <small style={{ color: toneOf(g.a50 - was) }}> {n1(g.a50 - was, 0)}</small> : null}</span>;
                if (k === 'st2') return <span key={k}>{whole(g.st2)}</span>;
                if (k === 'vol') return <span key={k} style={{ color: g.vol != null && g.vol >= 1.2 ? T.up : undefined }}>{g.vol == null ? '—' : `${g.vol.toFixed(2)}×`}</span>;
                return <span key={k}>{g.lead}</span>;
              })}
            </div>
          );
        })}
        {!rows.length ? <p className="rot-empty">No group in this quadrant.</p> : null}
      </div>
    </section>
  );
});

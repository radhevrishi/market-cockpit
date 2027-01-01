'use client';
import { DecisionStrip } from '@/components/research/DecisionStrip';
import { groupFocus } from '@/lib/rotation-decisions';
// zzz1424 — layer 2: rotation map and matrix. A click on either filters the leaders beside it.
import React, { useEffect, useMemo, useState } from 'react';
import { T } from '@/components/dashboard/theme-rotation/tokens';
import { RrgMap } from '@/components/dashboard/theme-rotation/RrgMap';
import type { ThemeRow } from '@/lib/theme-rotation/types';
import { quadShown } from '@/lib/rotation-engine/groups';
import type { GroupRow, Quad, RotationPayload } from '@/lib/rotation-engine/types';
import { sortGroups, spread1m, type GroupSort, WINDOWS, type MomentumWindow } from '@/lib/rotation-engine/view';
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

const kindOf = (id: string | null): GroupRow['kind'] => id?.startsWith('ind:') ? 'industry' : id?.startsWith('sec:') ? 'sector' : 'theme';
interface GroupProps {
  p: RotationPayload; sel: string | null; onSel: (id: string | null) => void;
  period: MomentumWindow; onPeriod: (period: MomentumWindow) => void;
}
export const GroupPanel = React.memo(function GroupPanel({ p, sel, onSel, period, onPeriod }: GroupProps) {
  const [kind, setKind] = useState<GroupRow['kind']>(kindOf(sel));
  const [quad, setQuad] = useState<Quad | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [sort, setSort] = useState<[GroupSort, 1 | -1]>(['rank', 1]);
  const all = useMemo(() => p.groups.filter((g) => g.kind === kind), [p, kind]);
  const sectors = useMemo(() => ({
    estimated: p.stocks.some(s => s.sectorEstimated),
    classified: p.stocks.filter(s => s.sec).length,
  }), [p]);
  const ordered = useMemo(() => sortGroups(all, period, -1).filter(g => g[period] != null), [all, period]);
  const ranks = useMemo(() => {
    const result = new Map<string, number>();
    let rank = 0;
    ordered.forEach((g, i) => {
      if (!i || ordered[i - 1][period] !== g[period]) rank = i + 1;
      result.set(g.id, rank);
    });
    return result;
  }, [ordered, period]);
  // Feed and company detail links can switch the grouping from outside this panel.
  useEffect(() => { if (sel) setKind(kindOf(sel)); }, [sel]);
  useEffect(() => {
    const g = sel && p.groups.find(item => item.id === sel);
    if (g && quad && quadShown(g) !== quad) setQuad(null);
  }, [sel, p, quad]);
  const switchKind = (next: GroupRow['kind']) => {
    if (kind !== next && sel) onSel(null);
    setKind(next);
    setQuad(null);
  };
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
    [period, WINDOWS[period] + ' pp', 'Median lead over ' + p.benchName + ', percentage points'],
    period === 'x1' ? ['x3', '3M pp', 'Median three-month lead'] : ['x1', '1M pp', 'Median one-month lead'],
    ['st2', 'Stage 2', 'Share of the group’s stocks in weekly Stage 2'], ['a50', '>50-day', 'Share of the group’s stocks above their 50-day line'],
    ['ew', 'Equal − cap', 'One-month return with equal weights minus the return weighted by market value. Above zero: the smaller members lead. Below zero: a few large ones carry the group.'],
    ['vol', 'Volume', '10-day against 60-day average volume, middle stock'], ...(india ? [['dlv', 'Delivery', 'Change of the delivery share, points, middle stock'] as [GroupSort, string, string]] : []), ['lead', 'Leaders', 'Stocks with a score of 65 or more, of all liquid members'],
  ];
  const grid = { gridTemplateColumns: `minmax(130px,1.6fr) 100px ${cols.map(([k]) => (k === 'a50' ? 'minmax(66px,.6fr)' : 'minmax(46px,.6fr)')).join(' ')}` };
  const pick = (id: string) => onSel(sel === id ? null : id);
  return (
    <section className="rot-panel" aria-label="Rotation by theme, sector or industry">
      <header>
        <h2>Rotation</h2>
        <Chip on={kind === 'theme'} onClick={() => switchKind('theme')}>Themes</Chip>
        <Chip on={kind === 'sector'} onClick={() => switchKind('sector')}>Sectors</Chip>
        <Chip on={kind === 'industry'} onClick={() => switchKind('industry')} title="Made by itself from the industry label of every liquid stock; 5 or more companies make a group">Industries</Chip>
        <span className="rot-sep" />
        {QUADS.map((q) => <Chip key={q} on={quad === q} onClick={() => {
          if (q !== quad && sel && !all.some(g => g.id === sel && quadShown(g) === q)) onSel(null);
          setQuad(quad === q ? null : q);
        }}>{q} {count[q] || 0}</Chip>)}
      </header>
      {kind === 'sector' && <div className="rot-note" aria-label="Sector coverage">
        <b>{sectors.estimated ? 'Estimated sectors' : 'Screener sectors'}</b>
        {' · '}{sectors.classified}/{p.stocks.length} classified · {p.stocks.length - sectors.classified} unclassified · {p.session}.
        {sectors.estimated && ' Direct coverage is low. The screener maps industries to sector groups, so individual classifications may differ from exchange labels.'}
        {' '}Groups need at least five liquid stocks.
      </div>}
      <div className="rot-tools" role="group" aria-label="Momentum window">
        <b>Momentum vs {p.benchName}</b>
        {(Object.keys(WINDOWS) as MomentumWindow[]).map(k =>
          <Chip key={k} on={period === k} onClick={() => { onPeriod(k); setSort([k, -1]); }}>{WINDOWS[k]}</Chip>)}
        <span>{ordered.length}/{all.length} ranked</span>
      </div>
      <div className="rot-tools">
        {!all.length ? <span className="rot-note">No eligible groups for this classification. Try another grouping.</span>
          : !ordered.length && <span className="rot-note">Relative returns unavailable for this window.</span>}
        {[ordered[0], ordered.length > 1 && ordered.at(-1)].map((g, i) => g &&
          <Chip key={g.id} on={sel === g.id} onClick={() => { setQuad(null); pick(g.id); }}>
            {i ? 'Lowest' : 'Highest'} · {g.name} {n1(g[period])} pp
          </Chip>)}
      </div>
      <div className="rot-tools">
        <span className="rot-note">Median RS · 1 week · {change.covered}/{all.length} groups</span>
        {[change.rising,change.falling].map(g=>g && <Chip key={g.id} on={sel===g.id} onClick={()=>{setQuad(null);pick(g.id);}}>
          {g.change>0?'↑':'↓'} {g.name} {g.rs1} → {g.rs}
        </Chip>)}
      </div>
      <DecisionStrip title="Relative leaders and laggards" scope={WINDOWS[period]+' vs '+p.benchName+' · '+rows.length+' groups shown'}
        cards={groupFocus(ordered.filter(g=>!quad||quadShown(g)===quad),period,sel).map(({id,...card})=>({...card,onClick:()=>{
          onSel(id);
          requestAnimationFrame(()=>document.querySelector('.rot-main > :nth-child(2)')?.scrollIntoView({block:'nearest'}));
        }}))} empty="No relative returns available for this window."/>
      <details className="rot-note">
        <summary>How to read ranks, rotation and breadth</summary>
        <p>Rank compares the median member return minus {p.benchName} in percentage points across all groups here, before quadrant or stock filters. Ties share a rank. The window changes the ranking and stock comparisons.</p>
        <p>Windows span 30, 90, 180 or 365 calendar days. Stocks start at the opening price on or before that date. The index uses the previous close as a proxy for its opening price. Opening gaps can affect the comparison. Both end at the same session close. Known listings younger than a window are excluded from that comparison.</p>
        <p>The map stays fixed. Solid labels use the theme price board. Dashed labels compare three-month relative returns with zero and one-month relative returns with one third of the three-month lead, using members measured in both windows. Ahead and accelerating means Leading. Ahead but slowing means Weakening. Behind and accelerating means Improving. Behind and slowing means Lagging.</p>
        <p>Small counts show members measured out of all liquid members. Returns and breadth need at least three members and 60% coverage. Historical membership unavailable. {p.left.stale} off-session prices excluded across the market.</p>
      </details>
      <p className="rot-note">Screener · {p.session} · {p.indexClose ? p.benchName + ' close ' + p.indexClose : 'matching index unavailable'}{kind === 'theme' && p.boardAt ? ' · Theme board ' + p.boardAt.slice(0, 10) : ''}</p>
      <div className="rot-map"><RrgMap themes={dots} hover={hover} setHover={setHover} onPick={pick} highlight={mark} /></div>
      <p className="rot-note">
        {kind === 'theme' && all.some(g => g.board) && <>Theme board · {p.boardBenchmark ?? 'benchmark unavailable'}. A ring marks a quadrant change this week. </>}
        {!dots.length ? 'Map unavailable for this selection.' :
          <>Dashed labels use the median stock. Right means ahead of {p.benchName} over 3M, up means accelerating over 1M.</>}
        {' '}Select a group to filter leaders.
      </p>
      <div className="rot-scroll rot-matrix" role="table" aria-label="Rotation matrix">
        <div className="rot-gr rot-head" role="row" style={grid}>
          <button type="button" onClick={() => setSort(['name', sort[0] === 'name' ? (sort[1] === 1 ? -1 : 1) : 1])}>{kind === 'theme' ? 'Theme' : kind === 'industry' ? 'Industry' : 'Sector'}</button>
          <button type="button" onClick={() => setSort(['rank', sort[0] === 'rank' ? (sort[1] === 1 ? -1 : 1) : 1])}>Quadrant</button>
          {cols.map(([k, l, t]) => <button key={k} type="button" title={t} aria-sort={sort[0] === k ? (sort[1] === 1 ? 'ascending' : 'descending') : undefined} onClick={() => setSort([k, sort[0] === k ? (sort[1] === 1 ? -1 : 1) : -1])}>{l}{sort[0] === k ? (sort[1] === 1 ? ' ↑' : ' ↓') : ''}</button>)}
        </div>
        {rows.map((g) => {
          const h = heading(g), sp = spread1m(g), was = g.a50p;
          return (
            <div key={g.id} role="row" tabIndex={0} aria-selected={sel === g.id} className={`rot-gr${sel === g.id ? ' on' : ''}${hover === g.id ? ' hov' : ''}`} style={grid}
              onClick={() => pick(g.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(g.id); } }} onMouseEnter={() => setHover(g.id)} onMouseLeave={() => setHover(null)}>
              <span className="rot-name" title={g.name}>{ranks.has(g.id) && <b>#{ranks.get(g.id)} </b>}{g.emoji} {g.name} <small title={g.main ? 'Main names of this theme only' : undefined}>{g.n}{g.main ? ' main' : ''}</small></span>
              <span><QuadTag q={quadShown(g)} was={g.board?.from} soft={!g.board} />{h && h.speed ? <small title={`Moved ${h.speed} in the last week`}> {h.arrow}</small> : null}</span>
              {cols.map(([k]) => {
                const coverage = g.coverage && (k === 'st2' || k === 'a50' || k === 'x1' || k === 'x3' || k === 'x6' || k === 'x12')
                  ? <small style={{ display: 'block' }} title="Measured members / all members">{g.coverage[k]}/{g.n}</small> : null;
                if (k === 'x3' || k === 'x1' || k === 'x6' || k === 'x12' || k === 'dlv') { const v = g[k]; return <span key={k} style={{ color: toneOf(v) }}>{n1(v)}{coverage}</span>; }
                if (k === 'ew') return <span key={k} style={{ color: toneOf(sp) }} title={g.e1 != null ? `Equal weights ${n1(g.e1)}%, by market value ${n1(g.c1)}% (1 month)` : undefined}>{n1(sp)}</span>;
                if (k === 'a50') return <span key={k}>{whole(g.a50)}{was != null && g.a50 != null && Math.abs(g.a50 - was) >= 5 ? <small style={{ color: toneOf(g.a50 - was) }}> {n1(g.a50 - was, 0)}</small> : null}{coverage}</span>;
                if (k === 'st2') return <span key={k}>{whole(g.st2)}{coverage}</span>;
                if (k === 'vol') return <span key={k} style={{ color: g.vol != null && g.vol >= 1.2 ? T.up : undefined }}>{g.vol == null ? '—' : `${g.vol.toFixed(2)}×`}</span>;
                return <span key={k}>{g.lead}</span>;
              })}
            </div>
          );
        })}
        {!rows.length ? <p className="rot-empty">{quad ? 'No group in this quadrant.' : 'No groups with enough members available.'}</p> : null}
      </div>
    </section>
  );
});

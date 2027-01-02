'use client';
import {AdrBadge} from '@/components/AdrBadge';
import { PeerCheck } from '@/components/rotation/PeerCheck';
import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import { BusinessSupport } from './BusinessSupport';
import { readDecisions, subscribeDecisions, decisionLookup } from '@/lib/decisions';
import { alignedReturns, leadershipRead } from '@/lib/change-investigation';
import { openChartList } from '@/lib/command-center/chart-list';
import { useRotationScope } from '@/components/useAskScope';
// zzz1424 — layer 3: the leaders of the chosen theme, or of the whole market. Only the rows on screen are drawn, so 3,000 stocks scroll freely.
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { T } from '@/components/dashboard/theme-rotation/tokens';
import type { Market } from '@/lib/theme-rotation/types';
import { PART_LABEL, SCORE_BANDS, WEIGHTS, type PartKey } from '@/lib/rotation-engine/config';
import type { RotationPayload, StockRow } from '@/lib/rotation-engine/types';
import { csvText, filterStocks, pivotGap, sortStocks, tvText, windowOf, WINDOWS, type MomentumWindow, type SortKey } from '@/lib/rotation-engine/view';
import { HeldDot, useHeld } from '@/components/market-leadership/PerfTabs';
import { Chip, copyText, n1, pct, saveFile, toneOf } from './bits';

const ROW = 44, PARTS = Object.keys(WEIGHTS) as PartKey[];
const money = (v: number, m: Market) => (m === 'india' ? `₹${v.toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${v}M`);
const scoreTone = (s: number | null) => (s == null ? T.faint : s >= SCORE_BANDS.leader ? T.up : s >= SCORE_BANDS.strong ? T.info : T.dim);

export interface LeadersProps { period: MomentumWindow; p: RotationPayload; market: Market; group: string | null; onGroup: (id: string | null) => void; list: string | null; onList: (id: string | null) => void }
export const LeadersTable = React.memo(function LeadersTable({ period, p, market, group, onGroup, list, onList }: LeadersProps) {
  const m = p.market, held = useHeld(market);
  const [smallMid, setSmallMid] = useState(true), [stage2, setStage2] = useState(false), [good, setGood] = useState(false), [clean, setClean] = useState(true);
  const [q, setQ] = useState(''), dq = useDeferredValue(q);
  const [sort, setSort] = useState<[SortKey, 1 | -1]>(['s', -1]);
  const [open, setOpen] = useState<string | null>(null), [note, setNote] = useState('');
  const chosen = useMemo(() => (list ? p.lists.find((l) => l.id === list) ?? null : null), [p, list]);
  const listSet = useMemo(() => (chosen ? new Set(chosen.t) : null), [chosen]);
  const names = useMemo(() => new Map(p.groups.map((g) => [g.id, g.name])), [p]);
  const nameOf = useCallback((id: string | null) => (id ? names.get(id) ?? id.replace(/^(ind|sec):/, '') : ''), [names]);
  const gate = useTrendGate(m,'rotation');
  const eligible = useMemo(() => sortStocks(filterStocks(p.stocks, { group, list: listSet, smallMid, stage2, minScore: good ? SCORE_BANDS.strong : 0, hideFlags: clean, q: dq }, m).map(row=>alignedReturns(row,p.session,p.indexClose)), ...sort), [p, group, listSet, smallMid, stage2, good, clean, dq, sort, m]);

  const rows = useMemo(() => eligible.filter(r => gate.pass(r.t)), [eligible, gate.pass]);
  const momentum = useMemo(() => sortStocks(rows.filter(r => r[period] != null), period, -1), [rows, period]);
  useEffect(() => {
    setSort(prev => prev[0] in WINDOWS ? [period, prev[1]] : prev);
  }, [period]);
  const read = useMemo(() => leadershipRead(rows), [rows]);
  const [days,setDays]=useState(60);
  const [marks,setMarks]=useState<ReturnType<typeof readDecisions>>({});
  useEffect(()=>{
    const refresh=()=>setMarks(readDecisions());
    refresh();
    return subscribeDecisions(refresh);
  },[]);
  const watched=useMemo(()=>new Set(rows.filter(r=>decisionLookup(marks,r.t,m)?.status==='WATCH').map(r=>r.t)),[rows,marks,m]);
  const leader=rows.find(r=>r.t===read.top);
  const selectedGroup = p.groups.find(g=>g.id === group);
  useRotationScope(market, () => ({
    label: ['Rotation Command', nameOf(group), chosen?.name].filter(Boolean).join(' · '),
    symbols: rows.map(r => r.t),
  }));

  const box = useRef<HTMLDivElement>(null), [win, setWin] = useState({ top: 0, h: 700 });
  useEffect(() => {
    const el = box.current; if (!el) return;
    const read = () => setWin({ top: el.scrollTop, h: el.clientHeight || 700 });
    read(); el.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => { el.removeEventListener('scroll', read); ro.disconnect(); };
  }, []);
  useEffect(() => { if (box.current) box.current.scrollTop = 0; }, [group, list, dq, sort, smallMid, stage2, good, clean, m]);
  const { from, to } = windowOf(rows.length, win.top, win.h, ROW);
  const say = (s: string) => { setNote(s); setTimeout(() => setNote(''), 2_500); };
  const label = chosen ? chosen.name : group ? `${nameOf(group)} leaders` : 'Market-wide leaders';
  const openSelection = (destination?: string) => openChartList(m, rows.map(r=>r.t), rows[0].t, label, destination, m==='IN' ? rows.map(r=>/^\d+$/.test(r.t) ? 'BSE' : r.ex) : undefined);
  const by = (k: SortKey, first: 1 | -1 = -1) => setSort(sort[0] === k ? [k, sort[1] === 1 ? -1 : 1] : [k, first]);
  const H = ({ k, children, title, first }: { k: SortKey; children: React.ReactNode; title: string; first?: 1 | -1 }) => (
    <button type="button" title={title} aria-sort={sort[0] === k ? (sort[1] === 1 ? 'ascending' : 'descending') : undefined} onClick={() => by(k, first)}>{children}{sort[0] === k ? (sort[1] === 1 ? ' ↑' : ' ↓') : ''}</button>
  );
  const x = open ? rows.find((s) => s.t === open) ?? null : null;
  return (
    <section className="rot-panel rot-leaders" aria-label="Leaders">
      <header>
        <h2>{label}</h2><span className="rot-count">{rows.length}</span>
        <Chip on={!group && !list} onClick={() => { onGroup(null); onList(null); }} title="All groups together">Market-wide</Chip>
        {group ? <Chip on onClick={() => onGroup(null)}>{nameOf(group)} ✕</Chip> : null}
        {chosen ? <Chip on onClick={() => onList(null)}>{chosen.name} ✕</Chip> : null}
        <span className="rot-sep" />
        <input aria-label="Search ticker, company or industry" placeholder="Ticker, company, industry" value={q} onChange={(e) => setQ(e.target.value)} />
      </header>
      <TrendControl gate={gate} symbols={p.stocks.map(x=>x.t)} />
      <div className="rot-tools">
        <Chip on={smallMid} onClick={() => setSmallMid((v) => !v)} title={m === 'IN' ? 'Up to ₹30,000 Cr. Off = all sizes' : 'Up to $10B. Off = all sizes'}>Small + mid only</Chip>
        <Chip on={good} onClick={() => setGood((v) => !v)}>Score {SCORE_BANDS.strong}+</Chip>
        <Chip on={stage2} onClick={() => setStage2((v) => !v)}>Stage 2</Chip>
        <Chip on={clean} onClick={() => setClean((v) => !v)} title="Hides stocks locked at a circuit limit and companies whose accounts look like those of firms that failed (forensic score 40 or less)">Hide warnings</Chip>
        <span className="rot-sep" />
        <Chip title="Copies the list as shown, for TradingView" onClick={async () => say((await copyText(tvText(rows.slice(0, 500), label, m))) ? `${Math.min(500, rows.length)} copied` : 'Copy was blocked by the browser')}>Copy for TradingView</Chip>
        <Chip onClick={() => { saveFile(`leaders-${m}-${p.session}.csv`, csvText(rows, nameOf)); say('CSV saved'); }}>CSV</Chip>
        <span role="status" className="rot-say">{note}</span>
      </div>
      <PeerCheck scope="leaders" payload={p} items={rows.map(r=>({m,t:r.t,x:r.ex??undefined}))} onPick={it=>{setOpen(it.t);requestAnimationFrame(()=>box.current?.parentElement?.querySelector('.rot-detail')?.scrollIntoView({block:'nearest'}))}}/>
      {rows.length > 0 && <>
        <div className="rot-tools">
          <Chip onClick={() => openSelection()}>Chart {rows.length} in order</Chip>
          <label>Events <select value={days} onChange={e=>setDays(Number(e.target.value))}>
            {[7,14,30,60].map(n=><option key={n} value={n}>{n}d</option>)}
          </select></label>
          <Chip onClick={() => openSelection('/business-change?view=industry&eventDays='+days)}>Check Business Change →</Chip>
        </div>
        <div className="rot-tools" role="group" aria-label="Stock momentum">
          <span>{WINDOWS[period]} vs {p.benchName} · {momentum.length}/{rows.length} measured</span>
          {[momentum[0], momentum.length > 1 && momentum.at(-1)].map((r, i) => r &&
            <Chip key={r.t} on={open === r.t} onClick={() => setOpen(open === r.t ? null : r.t)}>
              {i ? 'Lowest' : 'Highest'} · {r.t} {n1(r[period])} pp
            </Chip>)}
        </div>
        <div className="rot-note" aria-live="polite">
          <b>{read.count ? `${read.ahead}/${read.count} beat ${p.benchName}` : 'Relative returns unavailable'}</b> · 1M equal weight {n1(read.average)} pp
          {read.top && <> · without {read.top} {n1(read.without)} pp</>}
          {leader?.x1!=null && read.count>1 && <> · {leader.t} contributes {n1(leader.x1/read.count)} pp</>}
          {read.average!=null && read.average>0 && read.without!=null && read.without<=0 && <strong> · Only ahead with the top name</strong>}
          {read.count < rows.length && <> · {rows.length-read.count} missing or unmatched</>}
          {read.count < 5 && ' · thin coverage'}
          <br/>Index close {p.indexClose ?? 'unverified'} · Only matching closes enter the 1M comparison. Scores can include older prices.
          <br/>EPS up YoY {read.epsKnown ? `${read.epsUp}/${read.epsKnown}` : 'unknown'} · {rows.filter(r=>held.has(r.t.toUpperCase())).length} held · {watched.size} on watchlist among visible names · {p.session}
          {selectedGroup && <div>Full group median RS (4 weeks → 1 week → now) {selectedGroup.rs4 ?? '—'} → {selectedGroup.rs1 ?? '—'} → {selectedGroup.rs ?? '—'} · current membership. Mappings may overlap. Verify demand separately.</div>}
          {selectedGroup && <BusinessSupport key={m+days+p.session} market={m} days={days} symbols={rows.map(r=>r.t)}/>}
        </div>
      </>}
      {chosen ? <p className="rot-note">{chosen.rule} Not a buy or sell signal.</p> : null}
      <div className="rot-scroll rot-list" ref={box} role="table" aria-label={label} aria-rowcount={rows.length}>
        <div className="rot-lr rot-head" role="row">
          <H k="t" first={1} title="Company">Company</H>
          <H k="s" title="Composite leadership score, 0 to 100. Click a row for its parts.">Score</H>
          <H k="rs" title="Relative strength rank among all liquid stocks, 1 to 99; small figure = change in 4 weeks">RS</H>
          <H k={period} title={'Excess return over ' + p.benchName + ' in percentage points'}>{WINDOWS[period]} vs index</H>
          <span>Stage</span>
          <H k="udv" title={m === 'IN' ? 'Accumulation grade and up / down volume; small figure = delivery share' : 'Accumulation grade and up / down volume'}>Footprint</H>
          <H k="ct" title="Tightness of the base, 0 to 100">Base</H>
          <H k="dd" first={1} title="Below the 52-week high">Off high</H>
          <H k="eps" title="Latest quarter against the year before: sales / earnings per share">Growth</H>
          <H k="chg" title={`Session of ${p.session}`}>Session</H>
        </div>
        <div style={{ height: rows.length * ROW, position: 'relative' }}>
          {rows.slice(from, to).map((s, i) => <Row market={m} key={s.t} period={period} session={p.session} s={s} top={(from + i) * ROW} on={open === s.t} watched={watched.has(s.t)} held={held.has(s.t.toUpperCase())} sub={nameOf(group && s.th !== group ? s.ind : s.th ?? s.ind)} onOpen={setOpen} />)}
        </div>
        {!rows.length ? <p className="rot-empty">No stock passes these filters. {smallMid ? 'Try switching “Small + mid only” off.' : ''}</p> : null}
      </div>
      {x ? <Detail x={x} p={p} market={market} nameOf={nameOf} onClose={() => setOpen(null)} onGroup={(g) => { onList(null); onGroup(g); }} /> : null}
    </section>
  );
});

const Row = React.memo(function Row({ market, s, period, session, top, on, held, watched, sub, onOpen }: { market:'IN'|'US'; s: StockRow; period: MomentumWindow; session:string; top: number; on: boolean; held: boolean; watched:boolean; sub: string; onOpen: (t: string | null) => void }) {
  const d4 = s.rs != null && s.rs4 != null ? s.rs - s.rs4 : null;
  return (
    <div role="row" tabIndex={0} aria-expanded={on} className={`rot-lr rot-abs${on ? ' on' : ''}`} style={{ top, height: ROW }} onClick={() => onOpen(on ? null : s.t)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(on ? null : s.t); } }}>
      <span className="rot-co"><b>{s.t}</b><HeldDot on={held} />{watched && <em>Watch</em>}{s.fl.includes('circuit') ? <em title="Closed locked at a circuit limit: not a free market price">locked</em> : null}{s.fl.includes('danger') ? <em title="Forensic score 40 or less">accounts</em> : null}<small title={s.n}><AdrBadge ticker={s.t} market={market}/> · {s.n}{sub ? ` · ${sub}` : ''}</small></span>
      <span className="rot-score" title={s.s == null ? `Only ${s.cov} of 100 points could be judged` : s.cap ? `Held down: ${s.cap}` : undefined}><b style={{ color: scoreTone(s.s) }}>{s.s ?? '—'}{s.cap ? '*' : ''}</b><i><u style={{ width: `${s.s ?? 0}%`, background: scoreTone(s.s) }} /></i></span>
      <span>{s.rs ?? '—'}<small style={{ color: toneOf(d4) }}>{d4 == null ? '' : n1(d4, 0)}</small></span>
      <span style={{ color: toneOf(s[period]) }}>{n1(s[period])}<small>{period === 'x1' ? '3M ' + n1(s.x3) : '1M ' + n1(s.x1)}</small></span>
      <span>{s.st == null ? '—' : <>{s.st}{s.st === 2 && s.h === 0 ? ' ▾' : ''}<small>{s.wk != null ? `${s.wk} wk` : ''}</small></>}</span>
      <span>{s.acc ?? '—'} {s.udv != null ? `${s.udv.toFixed(1)}×` : ''}<small>{s.dl != null ? `dlv ${Math.round(s.dl)}%` : s.vb != null && s.vb <= 10 ? 'vol. breakout' : s.vq === 1 ? 'quiet pullback' : ''}</small></span>
      <span>{s.ct ?? '—'}<small>{s.ctp != null && s.bo == null ? pivotGap(s.ctp) : s.bo != null ? `out ${s.bo}d` : ''}</small></span>
      <span>{s.dd == null ? '—' : s.dd < 0.5 ? 'at high' : `−${s.dd.toFixed(0)}%`}</span>
      <span>{pct(s.rev, 0)}<small style={{ color: toneOf(s.eps) }}>{s.eps == null ? '' : `EPS ${pct(s.eps, 0)}`}</small></span>
      <span style={{ color: toneOf(s.chg) }}>{pct(s.chg)}{s.priceDate !== session && <small>{s.priceDate ?? 'undated'}</small>}</span>
    </div>
  );
});

function Detail({ x, p, market, nameOf, onClose, onGroup }: { x: StockRow; p: RotationPayload; market: Market; nameOf: (id: string | null) => string; onClose: () => void; onGroup: (id: string) => void }) {
  const q = `ticker=${encodeURIComponent(x.t)}&market=${p.market}`;
  return (
    <aside className="rot-detail" aria-label={`${x.t} score`}>
      <div className="rot-detail-top">
        <div><b>{x.t}</b> {x.n} <span>{money(x.mc, market)}, {p.market === 'IN' ? `₹${x.adv} Cr` : `$${x.adv}M`} traded a day</span></div>
        <div>{x.th ? <Chip onClick={() => onGroup(x.th!)}>{nameOf(x.th)}</Chip> : null}{(x.also || []).map((id) => <Chip key={id} onClick={() => onGroup(id)}>{nameOf(id)}</Chip>)}{x.ind && p.groups.some((g) => g.id === x.ind) ? <Chip onClick={() => onGroup(x.ind!)}>{nameOf(x.ind)}</Chip> : null}
          <Link href={`/charts?${q}`}>Chart</Link><Link href={`/company-lab?add=${p.market}:${encodeURIComponent(x.t)}`}>Company Lab</Link><button type="button" className="rot-chip" onClick={onClose} aria-label="Close">✕</button></div>
      </div>
      <div className="rot-parts">
        {PARTS.map((k) => { const [a, b] = x.p[k]; return <div key={k}><span>{PART_LABEL[k]}</span><i><u style={{ width: b ? `${(a / b) * 100}%` : 0 }} /></i><b>{b ? `${a} of ${b}` : 'not known'}</b></div>; })}
      </div>
      <p>{x.s == null ? `No score: only ${x.cov} of 100 points could be judged.` : `Score ${x.s}${x.cap ? `, held down because it is ${x.cap}` : ''}. ${x.cov < 100 ? `${100 - x.cov} points could not be judged and are left out, not counted as zero. ` : ''}`}
        {' '}Against the {p.benchName}: 1 month {n1(x.x1)}, 3 months {n1(x.x3)}, 6 months {n1(x.x6)}, 12 months {n1(x.x12)} points. From the 50-day line {pct(x.v50)}, from the 200-day {pct(x.v200)}.
        {x.rev != null ? ` Sales ${pct(x.rev, 0)} in the latest quarter (last 12 months ${pct(x.revT, 0)}).` : ''}{x.eps != null ? ` EPS ${pct(x.eps, 0)} (last 12 months ${pct(x.epsT, 0)}).` : ''}{x.dc != null ? ` Delivery share changed by ${n1(x.dc)} points.` : ''}</p>
    </aside>
  );
}

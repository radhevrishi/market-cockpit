'use client';
import {AdrBadge} from '@/components/AdrBadge';
import { DecisionStrip } from '@/components/research/DecisionStrip';
import { useResearchRefresh } from '@/components/research/useResearchRefresh';
import { changeLabel,riskFocus } from '@/lib/rotation-decisions';
import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import { useRotationScope } from '@/components/useAskScope';
import { themesForRegion } from '@/lib/theme-universe';
import { rotationSymbols } from '@/lib/ask-themes';
// ═══════════════════════════════════════════════════════════════════════════
// MARKET LEADERSHIP & RISK  (zzz1290) — one command centre over the site's existing engines:
//   • /api/market/leadership-risk — benchmark structure, distribution days, rally / follow-through, breadth and leader health
//     (built on the stock-screener snapshot = the Technicals engine), emerging names, regime, risk posture, recovery checks
//   • Theme Rotation (useThemeRotationModel — the SAME model the Theme Rotation tab renders) + Theme Cycle classification
//   • /api/market/theme-cycle — past 15%+ falls for the historical comparison
// USA and India are evaluated independently; the cross-market table only pairs themes with a real counterpart.
// Nothing here is a buy or sell signal.
// ═══════════════════════════════════════════════════════════════════════════
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { Market, ThemeRow } from '@/lib/theme-rotation/types';
import type { ThemeView } from '@/lib/theme-rotation/view-model';
import type { MarketPayload } from '@/lib/market-leadership/server';
import type { EpisodeRow } from '@/lib/theme-cycle/core';
import { CROSS_PAIRS, crossVerdict, fmtN, fmtP, type Leader, type Tone } from '@/lib/market-leadership/core';
import { dailyBrief, type BriefLine } from '@/lib/market-leadership/brief';
import { classifyCycle, leadershipTransitions, survivalClass, watchlistOrder, STATE_LABEL, STATE_HELP, SURVIVAL_LABEL, type CycleRead, type CycleState, type SurvivalClass } from '@/lib/theme-cycle/classify';
import { previousStates } from '@/lib/theme-cycle/memory';
import { useThemeRotationModel } from '@/components/dashboard/theme-rotation/useThemeModel';
import { card } from '@/components/dashboard/theme-rotation/ui';
import { T, tint } from '@/components/dashboard/theme-rotation/tokens';
import { usePerf, PerformanceTab, CyclesTab, BestCompanies, useHeld, HeldDot } from './PerfTabs';
import './market-leadership.css';
import { CyclePanel } from '@/components/dashboard/theme-rotation/CyclePanel';
import {stockReview,filterStockReview,type ReviewFilter,type ReviewSort,type ReviewState} from '@/lib/market-leadership/stock-review';

export type Tab = 'overview' | 'risk' | 'leaders' | 'themes' | 'performance' | 'cycles' | 'compare';
type ThemeSection='radar'|'all'|'resilience'|'failed'|'held';

type LR = MarketPayload & { ok: boolean; error?: string; detail?: string; ageMin?: number };
const MK: Record<Market, { code: 'US' | 'IN'; q: string; flag: string; name: string }> = {
  us: { code: 'US', q: 'us', flag: '🇺🇸', name: 'USA' },
  india: { code: 'IN', q: 'india', flag: '🇮🇳', name: 'India' },
};
const TONE: Record<Tone, string> = { good: T.up, warn: T.warn, bad: T.down, neutral: T.flat, unknown: T.absent };
const REGIME_TONE: Record<string, string> = {
  STRONG_UPTREND: T.up, UPTREND_UNDER_PRESSURE: T.warn, MARKET_CORRECTION: T.down, SEVERE_CORRECTION: T.down, BEAR_MARKET: T.alarm,
  EARLY_RECOVERY: T.info, CONFIRMED_RECOVERY: T.up, MIXED: T.flat, INSUFFICIENT_DATA: T.absent,
};
const POSTURE_TONE: Record<string, string> = { AGGRESSIVE: T.up, NORMAL: T.up, CAUTIOUS: T.warn, DEFENSIVE: T.down, RECOVERY: T.info, INSUFFICIENT: T.absent };
const LEADER_TONE: Record<Leader['state'], string> = { HEALTHY: T.up, UNDER_PRESSURE: T.warn, BROKEN: T.down, RECOVERING: T.info };
const LEADER_LABEL: Record<Leader['state'], string> = { HEALTHY: 'Healthy', UNDER_PRESSURE: 'Under pressure', BROKEN: 'Broken', RECOVERING: 'Recovering' };
const SURV_TONE: Record<SurvivalClass, string> = {
  CONFIRMED_LEADER: T.up, EMERGING_LEADER: T.up, RECOVERING: T.accent, STABILISING: T.info, HOLDING_UP: T.up, FALLING_LESS: T.flat,
  IN_LINE: T.absent, FALLING_HARD: T.down, BROKEN: T.alarm,
};
const SURV_ORDER: SurvivalClass[] = ['CONFIRMED_LEADER', 'EMERGING_LEADER', 'RECOVERING', 'STABILISING', 'HOLDING_UP', 'FALLING_LESS', 'IN_LINE', 'FALLING_HARD', 'BROKEN'];
const KIND: Record<BriefLine['kind'], [string, string]> = { data: ['DATA', T.dim], calc: ['CALC', T.info], read: ['READ', T.accent], unknown: ['UNKNOWN', T.absent] };

const pct = (f: number | null | undefined, dp = 0) => (typeof f === 'number' && isFinite(f) ? `${f > 0 ? '+' : f < 0 ? '−' : ''}${Math.abs(f * 100).toFixed(dp)}%` : '—');
const pts = (v: number | null | undefined) => (typeof v === 'number' && isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}` : '—');
const fmtDay = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
const fmtMon = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

// ── data hooks ─────────────────────────────────────────────────────────────
function useLR(reload: number, poll:number, selection:Market|'both') {
  const [d, setD] = useState<Record<Market, LR | null>>({ us: null, india: null });
  const [err, setErr] = useState<Record<Market, string | null>>({ us: null, india: null });
  const [tick, setTick] = useState(0);
  const lastReload = React.useRef(0);
  const staleTries = React.useRef(0);
  useEffect(() => {
    let dead = false;
    const force = reload !== lastReload.current; lastReload.current = reload;
    ((selection==='both'?['us','india']:[selection]) as Market[]).forEach(async (m) => {
      try {
        const r = await fetch(`/api/market/leadership-risk?market=${m}${force && reload ? '&refresh=1' : ''}`, { cache: 'no-store', signal: AbortSignal.timeout(70_000) });
        const j = (await r.json()) as LR;
        if (dead) return;
        if (r.ok && j.ok && j.market===MK[m].code && j.posture && j.recovery && Array.isArray(j.recovery.checks)) {
          setD((x) => ({ ...x, [m]: j })); setErr((x) => ({ ...x, [m]: null }));
          // zzz1291 — an old copy was served while the server rebuilds: ask again shortly so the page never sits on it
          if ((j.ageMin ?? 0) > 45 && staleTries.current < 4) { staleTries.current++; setTimeout(() => !dead && setTick((t) => t + 1), 75_000); }
        }
        else { setErr((x) => ({ ...x, [m]: j.error || 'unavailable' })); setTimeout(() => !dead && setTick((t) => t + 1), 30_000); }
      } catch { if (!dead) { setErr((x) => ({ ...x, [m]: 'Request timed out — retrying.' })); setTimeout(() => !dead && setTick((t) => t + 1), 30_000); } }
    });
    return () => { dead = true; };
  }, [reload, tick, poll,selection]);
  return { d, err };
}
function useCycleHist(enabled: boolean, selected: Market, revision:number) {
  const [d, setD] = useState<Record<Market, { episodes: EpisodeRow[]; benchName: string } | null>>({ us: null, india: null });
  useEffect(() => {
    if(!enabled)return;
    let dead = false;
    ([selected] as Market[]).forEach(async (m) => {
      for (let k = 0; k < 4 && !dead; k++) {
        try { const j = await (await fetch(`/api/market/theme-cycle?region=${m}`, { cache: 'no-store', signal: AbortSignal.timeout(100_000) })).json(); if (j?.ok) { if (!dead) setD((x) => ({ ...x, [m]: j })); return; } } catch { /* retry */ }
        await new Promise((r) => setTimeout(r, 30_000));
      }
    });
    return () => { dead = true; };
  }, [enabled,selected,revision]);
  return d;
}
interface ThemeSide { payload: any; views: ThemeView[]; reads: Map<string, CycleRead>; nameOf: (id: string) => string; benchName: string; payloadOk: boolean; loading: boolean; error: string | null; ref: any }
function useThemeSide(region: Market,reload:number): ThemeSide {
  const m = useThemeRotationModel(region, 0);
  const previousReload=React.useRef(reload);
  const load=m.board.load;
  useEffect(()=>{
    if(previousReload.current===reload)return;
    previousReload.current=reload;
    void load(region,true);
  },[region,load,reload]);
  const views = useMemo(()=>m.vm?.themes || [],[m.vm]);
  const prev = useMemo(() => (typeof window === 'undefined' ? new Map<string, CycleState>() : previousStates(region)), [region]);
  const reads = useMemo(() => {
    const out = new Map<string, CycleRead>();
    if (!m.payload) return out;
    for (const v of views) out.set(v.row.id, classifyCycle({ row: v.row, L: v.a.layers, flags: v.a.flags, bench: m.payload.benchmarkRet, ref: m.payload.cycleRef, previous: prev.get(v.row.id) ?? null }));
    return out;
  }, [views, m.payload, prev]);
  const nameOf = useMemo(() => { const by = new Map(views.map((v) => [v.row.id, `${v.row.emoji} ${v.row.name}`])); return (id: string) => by.get(id) || id; }, [views]);
  return { payload: m.payload, views, reads, nameOf, benchName: m.payload?.benchmark?.name || (region === 'us' ? 'S&P 500' : 'Nifty 500'), payloadOk: !!m.payload, loading: m.board.loading, error: m.board.error ?? null, ref: m.payload?.cycleRef ?? null };
}

// Only mount the expensive theme data sources required by the visible view.
// Publishing from a memoized child keeps the selected tab and filters intact.
const EMPTY_THEME: ThemeSide = {
  payload:null, views:[], reads:new Map(), nameOf:id=>id, benchName:'',
  payloadOk:false, loading:true, error:null, ref:null
};
const ThemeSource=React.memo(function ThemeSource({region,reload,publish}:{
  region:Market;reload:number;publish:(v:ThemeSide)=>void
}){
  const value=useThemeSide(region,reload);
  useEffect(()=>{publish(value)},[value,publish]);
  useEffect(()=>()=>{publish(EMPTY_THEME)},[publish]);
  return null;
});

// ── small UI bits ──────────────────────────────────────────────────────────
const Pill = ({ c, children, title, big }: { c: string; children: React.ReactNode; title?: string; big?: boolean }) => (
  <span title={title} style={{ display: 'inline-block', fontSize: big ? 15 : 11, fontWeight: 900, padding: big ? '4px 10px' : '2px 7px', borderRadius: 6, color: c, background: tint(c, 13), border: `1px solid ${tint(c, 42)}`, whiteSpace: 'nowrap' }}>{children}</span>
);
const H2 = ({ n, children, hint }: { n: number; children: React.ReactNode; hint?: React.ReactNode }) => (
  <div className="mlr-section">
    <h2 data-section={n} style={{fontSize:17,fontWeight:800,margin:0,letterSpacing:0.1}}>{children}</h2>
    {hint ? <span style={{ fontSize: 11.5, color: T.faint }}>{hint}</span> : null}
  </div>
);
const Dot = ({ c }: { c: string }) => <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: c, marginRight: 6, flex: '0 0 auto' }} />;
const Stat = ({ label, value, sub, c }: { label: string; value: React.ReactNode; sub?: React.ReactNode; c?: string }) => (
  <div className="mlr-stat" style={{...card}}>
    <div className="mlr-stat-label">{label}</div>
    <div className="mlr-stat-value" style={{color:c||T.text,fontVariantNumeric:'tabular-nums'}}>{value}</div>
    {sub ? <div style={{ fontSize: 11.5, color: T.dim }}>{sub}</div> : null}
  </div>
);
const Btn = ({ on, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button className="mlr-btn" type="button" aria-pressed={on} onClick={onClick} style={{ fontSize: 12.5, fontWeight: 800, padding: '5px 12px', borderRadius: 7, cursor: 'pointer', border: `1px solid ${on ? T.accent : T.border2}`, background: on ? tint(T.accent, 15) : 'transparent', color: on ? T.accent : T.dim }}>{children}</button>
);

// ── 1. executive card ──────────────────────────────────────────────────────
function ExecCard({ m, p, err, sel, onSel }: { m: Market; p: LR | null; err: string | null; sel: boolean; onSel: () => void }) {
  const mk = MK[m];
  if (!p) return <div style={{ ...card, minHeight: 170 }}><div style={{ fontWeight: 900 }}>{mk.flag} {mk.name}</div><div style={{ color: T.faint, fontSize: 12.5, marginTop: 10 }}>{err || 'Reading benchmark, breadth and leaders…'}</div></div>;
  const rc = REGIME_TONE[p.regime.regime] || T.flat, pc = POSTURE_TONE[p.posture.posture] || T.flat;
  const h = p.health;
  return (
    <div onClick={onSel} style={{ ...card, cursor: 'pointer', borderColor: sel ? tint(T.accent, 60) : T.border, boxShadow: sel ? `0 0 0 1px ${tint(T.accent, 40)}` : undefined, padding: '12px 14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 900 }}>{mk.flag} {mk.name} <span style={{ fontSize: 11.5, color: T.faint, fontWeight: 600 }}>· {p.bench?.name || 'benchmark n/a'}</span></div>
        <span style={{ fontSize: 10.5, color: T.faint }}>{p.bench ? `index to ${fmtDay(p.bench.last)}` : ''}{p.ageMin != null ? ` · built ${p.ageMin}m ago` : ''}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0', flexWrap: 'wrap' }}>
        <Pill c={rc} big title="Multi-factor regime — see the factors below">{p.regime.label}</Pill>
        <Pill c={pc} title={`Risk level: ${p.posture.level}`}>{p.posture.label} · risk {p.posture.level.toLowerCase()}</Pill>
        {!p.regime.complete ? <Pill c={T.warn} title={`Missing: ${p.regime.missing.join(', ')}`}>partial data</Pill> : null}
      </div>
      <div style={{ fontSize: 12, color: T.dim, marginBottom: 8, lineHeight: 1.45 }}>{p.regime.reasons.join('; ')}.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '4px 12px' }}>
        {p.regime.factors.map((f) => (
          <div key={f.key} title={f.note} style={{ display: 'flex', alignItems: 'flex-start', fontSize: 11.5, lineHeight: 1.35, minWidth: 0 }}>
            <Dot c={TONE[f.tone]} /><span style={{ minWidth: 0 }}><b style={{ color: T.text }}>{f.label}:</b> <span style={{ color: T.dim }}>{f.value}</span></span>
          </div>
        ))}
      </div>
      {h ? (
        <div style={{ marginTop: 10, display: 'flex', gap: 14, alignItems: 'baseline', flexWrap: 'wrap', borderTop: `1px dashed ${T.border}`, paddingTop: 8 }}>
          <span style={{ fontSize: 22, fontWeight: 900, color: p.leaders.filter(l=>l.vs200!=null&&l.vs200<0).length > h.n / 2 ? T.down : T.up, fontVariantNumeric: 'tabular-nums' }}>{p.leaders.filter(l=>l.vs200!=null&&l.vs200<0).length} of {h.n}</span>
          <span style={{ fontSize: 12, color: T.dim }}>leaders below their 200-day line · <b style={{ color: T.up }}>{h.above200} above</b> · {p.leaders.filter(l=>l.vs200==null).length} unknown · {p.leaders.filter(l=>l.vs200===0).length} on line · {h.healthy} healthy</span>
        </div>
      ) : null}
    </div>
  );
}

// ── 3. benchmark chart (price, 50 / 200-day, volume, distribution days) ───
function BenchChart({ p }: { p: MarketPayload }) {
  const ch = p.chart; const b = p.bench;
  if (!ch || !b || ch.c.length<2) return <div style={{ color: T.faint, fontSize: 12.5 }}>No benchmark history.</div>;
  const W = 760, H = 260, VH = 60, L = 8, R = 60;
  const n = ch.c.length;
  const vals = [...ch.c, ...ch.ma50.filter((x): x is number => x != null), ...ch.ma200.filter((x): x is number => x != null)];
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const x = (i: number) => L + (i / (n - 1)) * (W - L - R);
  const y = (v: number) => 8 + (1 - (v - lo) / (hi - lo || 1)) * (H - VH - 24);
  const vmax = Math.max(...ch.v, 1);
  const line = (arr: Array<number | null>) => arr.map((v, i) => (v == null ? '' : `${i && arr[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');
  const distSet = new Set(b.dist.days.map((d) => d.d));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }} role="img" aria-label={`${b.name} with 50- and 200-day lines and distribution days`}>
      {ch.v.map((v, i) => { const h = (v / vmax) * (VH - 6); return <rect key={i} x={x(i) - 1.6} y={H - 16 - h} width={3.2} height={h} fill={distSet.has(ch.d[i]) ? T.down : tint(T.dim, 45)} />; })}
      <path d={line(ch.ma200)} fill="none" stroke={T.warn} strokeWidth={1.6} strokeDasharray="5 4" />
      <path d={line(ch.ma50)} fill="none" stroke={T.info} strokeWidth={1.4} />
      <path d={line(ch.c)} fill="none" stroke={T.text} strokeWidth={1.8} />
      {ch.d.map((d, i) => (distSet.has(d) ? <circle key={d} cx={x(i)} cy={y(ch.c[i])} r={3.6} fill={T.down}><title>{`Distribution day ${d}`}</title></circle> : null))}
      {b.rally.ftdDay && ch.d.indexOf(b.rally.ftdDay) >= 0 ? <g><circle cx={x(ch.d.indexOf(b.rally.ftdDay))} cy={y(ch.c[ch.d.indexOf(b.rally.ftdDay)])} r={5} fill="none" stroke={T.up} strokeWidth={2} /><title>Follow-through day</title></g> : null}
      <text x={L} y={H - 2} fontSize={10.5} fill={T.faint}>{fmtDay(ch.d[0])}</text>
      <text x={W - R} y={H - 2} fontSize={10.5} fill={T.faint} textAnchor="end">{fmtDay(ch.d[n - 1])}</text>
    </svg>
  );
}

function Spark({ vals, color, w = 120, h = 26 }: { vals: Array<number | null>; color: string; w?: number; h?: number }) {
  const v = vals.filter((x): x is number => x != null);
  if (v.length < 2) return <span style={{ fontSize: 11, color: T.faint }}>builds daily</span>;
  const lo = Math.min(...v), hi = Math.max(...v);
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - lo) / (hi - lo || 1)) * (h - 4)).toFixed(1)}`).join('');
  return <svg width={w} height={h} style={{ display: 'block' }}><path d={d} fill="none" stroke={color} strokeWidth={1.6} /></svg>;
}

// ── 4. survival map (themes over the same peak → trough → today window) ───
function SurvivalMap({ side, region }: { side: ThemeSide; region: Market }) {
  const ref = side.ref;
  const rows = side.views.map((v) => v.row).filter((t) => t.cycle?.fall != null && t.cycle?.sincePeak != null);
  if (!ref || !rows.length) return <div style={{ ...card, color: T.faint, fontSize: 12.5 }}>{side.payloadOk ? `${side.benchName} has had no 5%+ correction in the last nine months, so there is no common fall to measure themes against. Use the theme evidence table for relative strength instead.` : 'Theme Rotation is loading…'}</div>;
  const cls = new Map(rows.flatMap(t=>{const r=side.reads.get(t.id);return r?[[t.id,survivalClass(t,r)] as const]:[]}));
  const sorted = rows.filter(t=>cls.has(t.id)).sort((a, b) => SURV_ORDER.indexOf(cls.get(a.id)!) - SURV_ORDER.indexOf(cls.get(b.id)!) || b.cycle!.sincePeak! - a.cycle!.sincePeak!);
  if(!sorted.length)return <div style={{...card,color:T.faint}}>Theme evidence unavailable for this window.</div>;
  const vals = sorted.flatMap((t) => [t.cycle!.fall!, t.cycle!.sincePeak!]).concat([ref.benchFall, ref.benchSincePeak]).map((v: number) => v * 100);
  const lo = Math.floor(Math.min(...vals) / 10) * 10, hi = Math.max(10, Math.ceil(Math.max(...vals) / 10) * 10);
  const x=(v:number)=>Math.max(0,Math.min(100,(v*100-lo)/(hi-lo)*100));
  return <div style={{...card,padding:12}}>
   <p style={{fontSize:13,color:T.dim,margin:'0 0 8px'}}>Common benchmark window: {fmtDay(ref.peak)} to {fmtDay(ref.trough)} and latest available close. Hollow marker = fall; filled marker = since high. Vertical guides = benchmark readings.</p>
   <div className="mlr-survival-scroll"><div className="mlr-survival-inner">
    <div className="mlr-survival" style={{fontWeight:650,color:T.dim}}><span>Theme</span><span style={{display:'flex',justifyContent:'space-between'}}><span>{lo}%</span><span>{hi}%</span></span><span>In fall</span><span>Since high</span><span>Evidence state</span></div>
    {sorted.map(t=>{const state=cls.get(t.id)!,color=SURV_TONE[state],fall=t.cycle!.fall!,now=t.cycle!.sincePeak!,a=x(fall),b=x(now);return <div className="mlr-survival" key={t.id}>
     <span style={{fontWeight:600}}>{t.emoji} {t.name}</span>
     <div className="mlr-survival-track" role="img" aria-label={t.name+': '+pct(fall)+' in fall; '+pct(now)+' since high'}>
      {[ref.benchFall,ref.benchSincePeak].map((v,i)=><span key={i} style={{position:'absolute',height:'100%',left:x(v)+'%',borderLeft:'1px dashed '+T.dim}}/>)}
      <span style={{position:'absolute',top:8,height:4,left:Math.min(a,b)+'%',width:Math.abs(a-b)+'%',background:color,opacity:.45}}/>
      <span style={{position:'absolute',top:4,left:a+'%',width:12,height:12,borderRadius:'50%',border:'2px solid '+color,background:T.card,transform:'translateX(-50%)'}}/>
      <span style={{position:'absolute',top:4,left:b+'%',width:12,height:12,borderRadius:'50%',background:color,transform:'translateX(-50%)'}}/>
     </div><span style={{fontVariantNumeric:'tabular-nums'}}>{pct(fall,1)}</span><span style={{fontVariantNumeric:'tabular-nums'}}>{pct(now,1)}</span><span style={{color,fontWeight:600}}>{SURVIVAL_LABEL[state]}</span>
    </div>})}
   </div></div><p style={{fontSize:12,color:T.faint,marginBottom:0}}>{region==='india'?'Indian sector indices or member baskets.':'US sector/theme ETFs.'} Dates are aligned across themes.</p>
  </div>;
}

// ── main ───────────────────────────────────────────────────────────────────
/** zzz1424 — a section of the Rotation & Leadership page, which owns the market, the tab, the header and Refresh. */
export default function MarketLeadership({ market: sel, onMarket, tab, onTab: pickTab, reload }: { market: Market; onMarket: (m: Market) => void; tab: Tab; onTab: (t: Tab) => void; reload: number }) {
  const [poll, setPoll] = useState(0);
  const { d: lr, err } = useLR(reload,poll,tab==='compare'||tab==='overview'?'both':sel);
  const [us,setUs]=useState(EMPTY_THEME), [ind,setInd]=useState(EMPTY_THEME);
  const bothThemes=tab==='compare'||tab==='overview';
  const needTheme=tab==='themes'||tab==='cycles';
  const [themeSection,setThemeSection]=useState<ThemeSection>('radar');
  const [allThemes,setAllThemes]=useState(false);
  const [compareFilter,setCompareFilter]=useState('all');
  const side = sel === 'us' ? us : ind;
  const p = lr[sel];
  const [showAllLeaders, setShowAllLeaders] = useState(false);
  const [openTheme, setOpenTheme] = useState<string | null>(null);
  const [historyOpen,setHistoryOpen]=useState(false);
  const hist=useCycleHist(tab==='cycles',sel,reload+poll);
  const [themeQuery,setThemeQuery]=useState('');
  const [leaderFilter,setLeaderFilter]=useState<ReviewFilter>('all');
  const [leaderQuery,setLeaderQuery]=useState('');
  const [leaderSort,setLeaderSort]=useState<ReviewSort>('priority');
  const selectMarket = onMarket;
  useEffect(() => { setOpenTheme(null); setShowAllLeaders(false); }, [sel]);
  // zzz1291 — always live: everything re-reads every 10 minutes while the page is open (the server caches keep it cheap)
  useResearchRefresh('leadership:'+sel,()=>setPoll(r=>r+1),false);
  const perf = usePerf(sel, reload + poll, ['leaders','themes','performance','cycles'].includes(tab));
  const held = useHeld(sel);
  const perfTheme = useMemo(() => new Map((perf.d?.themes || []).map((t) => [t.id, t])), [perf.d]);

  const themeBrief = (s: ThemeSide) => {
    if (!s.payloadOk) return null;
    const rows = s.views.map((v) => v.row);
    const byRel = rows.filter((t) => t.cycle?.relSincePeak != null || t.ret).sort((a, b) => (a.cycle?.relSincePeak ?? -(0)) - (b.cycle?.relSincePeak ?? 0));
    const reads = [...s.reads.values()];
    const holding = rows.filter((t) => { const r = s.reads.get(t.id); return r && (survivalClass(t, r) === 'HOLDING_UP' || survivalClass(t, r) === 'FALLING_LESS'); }).map((t) => s.nameOf(t.id));
    return {
      mostDamaged: byRel.filter((t) => (t.cycle?.relSincePeak ?? 0) <= -5).slice(0, 5).map((t) => s.nameOf(t.id)),
      holdingUp: holding,
      early: reads.filter((r) => r.state === 'EARLY_ROTATION' || r.state === 'STABILISING').sort(watchlistOrder).map((r) => s.nameOf(r.id)),
      emerging: reads.filter((r) => r.state === 'EMERGING_LEADER' || r.state === 'CONFIRMED_LEADER').map((r) => s.nameOf(r.id)),
      failed: reads.filter((r) => r.state === 'FAILED_TRANSITION').map((r) => s.nameOf(r.id)),
    };
  };
  const briefs = useMemo(() => ({ us: dailyBrief(lr.us, themeBrief(us)), india: dailyBrief(lr.india, themeBrief(ind)) }), [lr, us, ind]); // eslint-disable-line react-hooks/exhaustive-deps

  const themeRows = useMemo(() => side.views.flatMap(v=>{const r=side.reads.get(v.row.id);return r?[{v,r,s:survivalClass(v.row,r)}]:[]}), [side]);
  const radar = useMemo(() => themeRows.filter((x) => ['EMERGING_LEADER', 'EARLY_ROTATION', 'STABILISING', 'FAILED_TRANSITION'].includes(x.r.state)).sort((a, b) => watchlistOrder(a.r, b.r)), [themeRows]);
  const filteredThemes=(themeSection==='radar'?radar.filter(x=>x.r.state!=='FAILED_TRANSITION'):themeRows.filter(x=>themeSection==='all'||(themeSection==='held'?!!perfTheme.get(x.v.row.id)?.members.some(mm=>held.has(mm.t)):themeSection==='failed'?['BROKEN','FAILED_TRANSITION'].includes(x.r.state):['HOLDING_UP','FALLING_LESS','RECOVERING','CONFIRMED_LEADER','EMERGING_LEADER'].includes(x.s)))).filter(({v})=>!themeQuery.trim()||(v.row.name+' '+v.row.id).toLowerCase().includes(themeQuery.trim().toLowerCase()));
  const visibleThemes=themeSection==='radar'?filteredThemes:filteredThemes.slice().sort((a,b)=>SURV_ORDER.indexOf(a.s)-SURV_ORDER.indexOf(b.s)||(b.r.rel12w??-Infinity)-(a.r.rel12w??-Infinity));
  const trans = useMemo(() => leadershipTransitions(side.views.map((v) => v.row), side.reads, 6), [side]);
  const cross = useMemo(() => CROSS_PAIRS.map((pr) => {
    const a = us.views.find((v) => v.row.id === pr.us), b = ind.views.find((v) => v.row.id === pr.india);
    const ra = a ? us.reads.get(a.row.id) : undefined, rb = b ? ind.reads.get(b.row.id) : undefined;
    const sum = (r?: CycleRead) => (r ? { rel12w: r.rel12w, improving: ['EMERGING_LEADER', 'EARLY_ROTATION', 'CONFIRMED_LEADER'].includes(r.state), weakening: ['BROKEN', 'FAILED_TRANSITION', 'NOT_READY'].includes(r.state) } : null);
    return { pr, a, b, ra, rb, verdict: crossVerdict(sum(ra), sum(rb)) };
  }), [us, ind]);

  const memberThemes=useMemo(()=>{const map=new Map<string,string[]>();for(const t of perf.d?.themes??[])for(const mm of t.members){const k=mm.t.trim().toUpperCase(),a=map.get(k)??[];a.push(t.name);map.set(k,a)}return map},[perf.d]);
  const reviewRows=useMemo(()=>stockReview(p?.leaders??[],p?.emerging??[],held,memberThemes),[p,held,memberThemes]);
  const gate=useTrendGate(sel==='india'?'IN':'US','rotation');
  const eligibleLeaders=reviewRows.filter(l=>gate.pass(l.t));
  const filteredLeaders=filterStockReview(eligibleLeaders,leaderFilter,leaderQuery,leaderSort);
  const leadersShown=showAllLeaders?filteredLeaders:filteredLeaders.slice(0,20);
  const label=(s:ReviewState)=>s==='EMERGING'?'Emerging':s==='UNASSESSED'?'Not on shortlist':LEADER_LABEL[s];
  const tone=(s:ReviewState)=>s==='EMERGING'?T.info:s==='UNASSESSED'?T.absent:LEADER_TONE[s];
  const pctKnown=(v:number|null)=>v==null?'—':fmtN(v)+'%';
  useRotationScope(sel, () => {
    if (tab === 'leaders') return { label: 'Leaders · ' + leaderFilter, symbols: filteredLeaders.map(l => l.t) };
    const ids = tab === 'themes' ? visibleThemes.map(x => x.v.row.id) : side.payloadOk?side.views.map(v=>v.row.id):themesForRegion(sel).map(t=>t.id);
    const active = tab === 'themes' && openTheme && ids.includes(openTheme) ? [openTheme] : ids;
    const label = tab === 'themes' ? 'Theme cycle · ' + (active.length === 1 ? side.nameOf(active[0]) : themeSection) : 'Rotation · ' + tab;
    const symbols = [
      ...active.flatMap(id => perfTheme.get(id)?.members.map(mm => mm.t) ?? []),
      ...rotationSymbols(sel === 'india' ? 'IN' : 'US', active.filter(id => !perfTheme.has(id))),
    ];
    return { label: label + ' · ' + active.length + ' themes', symbols: ['themes','performance'].includes(tab) ? symbols.filter(gate.pass) : symbols };
  });
  const eps = hist[sel]?.episodes || [];

  return (
    <div style={{color:T.text}}>
      {(bothThemes||(needTheme&&sel==='us'))&&<ThemeSource region="us" reload={reload} publish={setUs}/>}
      {(bothThemes||(needTheme&&sel==='india'))&&<ThemeSource region="india" reload={reload} publish={setInd}/>}
      {(bothThemes||needTheme)&&[...(bothThemes?['us','india'] as const:[sel])].map(m=>{
        const current=m==='us'?us:ind;
        return current.error?<p key={m} role="status">{MK[m].name} · {current.error} {current.payloadOk?'Last successful themes shown. ':''}Retrying automatically.</p>:null;
      })}
      <div className="mlr-asof"><span>Completed-session data; not buy or sell signals.</span><span><b>{MK[sel].flag} {MK[sel].name}</b></span><span>Benchmark close: {p?.bench?.last??'—'}</span><span>Stock snapshot: {p?.snapshotAt?new Date(p.snapshotAt).toLocaleString('en-GB',{timeZone:'UTC',hour12:false})+' UTC':'—'}</span><span>Cache age: {p?.ageMin!=null?p.ageMin+' min':'—'}</span>{err[sel]&&<span role="status" style={{color:T.warn}}>Refresh failed — retained data shown where available</span>}{p&&!p.regime.complete&&<span style={{color:T.warn}}>Partial evidence</span>}</div>
      {['themes','performance'].includes(tab) && <TrendControl gate={gate} symbols={Array.from(memberThemes.keys())}/>}
      {err[sel]&&p&&<p role="alert">Refresh failed. Previous market snapshot shown. Retrying automatically.</p>}
      {tab==='risk'&&p&&<DecisionStrip title="What could change the risk assessment" scope={MK[sel].name+' · '+(p.bench?.last??'benchmark date unavailable')} cards={riskFocus(p)}/>}
      {tab==='themes'&&side.payloadOk&&<DecisionStrip title="Theme changes to check" scope={visibleThemes.length+' shown · returns vs '+side.benchName}
        cards={visibleThemes.slice(0,3).map(({v,r})=>({
          name:v.row.name,label:STATE_LABEL[r.state],
          numbers:'4w '+changeLabel(r.rel4w)+' · 12w '+changeLabel(r.rel12w),
          risk:['FAILED_TRANSITION','BROKEN'].includes(r.state),
          check:r.invalidation||r.milestone,onClick:()=>{setOpenTheme(v.row.id);requestAnimationFrame(()=>document.getElementById('ml-theme-'+v.row.id)?.scrollIntoView({block:'center'}));}
        }))} empty="No themes match these filters."/>}
      {tab==='compare'&&us.payloadOk&&ind.payloadOk&&<DecisionStrip title="Cross-market differences" scope="12 weeks vs each local index · largest gap first"
        cards={cross.filter(x=>(compareFilter==='all'||x.verdict===compareFilter)&&x.ra?.rel12w!=null&&x.rb?.rel12w!=null)
          .sort((a,b)=>Math.abs(b.ra!.rel12w!-b.rb!.rel12w!)-Math.abs(a.ra!.rel12w!-a.rb!.rel12w!)).slice(0,3)
          .map(({pr,ra,rb,verdict})=>({name:pr.label,label:verdict,numbers:'US '+changeLabel(ra?.rel12w)+' · IN '+changeLabel(rb?.rel12w),
          check:'US '+STATE_LABEL[ra!.state]+' · IN '+STATE_LABEL[rb!.state],risk:verdict==='Both deteriorating'}))}
        empty="No matched theme pairs with both readings."/>}
      {tab === 'overview' && (<>

      {p&&<>
      <H2 n={2}>Today’s decision context · {MK[sel].name}</H2>
      <div style={{fontSize:12,color:T.faint,marginBottom:8}}>Benchmark through {p.bench?.last??'unknown'} · stock snapshot {p.snapshotAt?.slice(0,10)??'unknown'}{err[sel]?' · latest refresh failed; retained data shown':''}</div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(150px,100%),1fr))',gap:8}}>
      <Stat label="Risk posture" value={p.posture.label} c={POSTURE_TONE[p.posture.posture]}/>
      <Stat label="Above 50-day" value={p.breadth?.a50==null?'—':fmtN(p.breadth.a50)+'%'} sub={p.snapshotAt?.slice(0,10)}/>
      <Stat label="Above 200-day" value={p.breadth?.a200==null?'—':fmtN(p.breadth.a200)+'%'}/>
      <Stat label="Distribution" value={p.bench?.dist.volumeOk?p.bench.dist.count:'—'} sub={p.bench?.dist.trend}/>
      <Stat label="Healthy leaders" value={p.health?`${p.health.healthy}/${p.health.n}`:'—'}/>
      <Stat label="Emerging stocks" value={p.emerging.length}/>
      </div>
      <div style={{...card,marginTop:8,display:'grid',gap:8,padding:12}}>{briefs[sel].filter(l=>['What changed','Watch next','Invalidation','Data quality'].includes(l.label)).map(l=><div key={l.label} style={{display:'grid',gridTemplateColumns:'minmax(100px,150px) minmax(0,1fr)',gap:8,fontSize:13}}><b>{l.label}</b><span style={{color:T.dim}}>{l.text}</span></div>)}</div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}><Btn onClick={()=>pickTab('risk')}>Review risk evidence →</Btn><Btn onClick={()=>pickTab('themes')}>Find leading themes →</Btn><Btn onClick={()=>pickTab('leaders')}>Review stock leadership →</Btn><Link href={'/command-center?market='+MK[sel].code+'&screen=convergence'} style={{color:T.accent,alignSelf:'center',fontWeight:800}}>Open Prime Setups →</Link></div>
      </>}
      {!p&&<div role="status" style={{...card,padding:12,marginTop:12}}>{err[sel]||'Market snapshot unavailable or loading'}</div>}
      <details style={{marginTop:12}}><summary style={{cursor:'pointer',fontWeight:800}}>Both markets · executive regime comparison</summary>
      <H2 n={1} hint="Each market judged on its own data. Click a card for its detail below.">Executive market regime</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 10 }}>
        <ExecCard m="us" p={lr.us} err={err.us} sel={sel === 'us'} onSel={() => selectMarket('us')} />
        <ExecCard m="india" p={lr.india} err={err.india} sel={sel === 'india'} onSel={() => selectMarket('india')} />
      </div>

</details>
      <details style={{marginTop:12}}><summary style={{cursor:'pointer',fontWeight:800}}>Full daily market brief · both markets</summary>
      <H2 n={2} hint="Every line comes from a figure on this page. DATA = observed · CALC = calculated · READ = interpretation · UNKNOWN = not available.">Detailed brief</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 10 }}>
        {(['us', 'india'] as Market[]).map((m) => (
          <div key={m} style={{ ...card, padding: '10px 12px' }}>
            <div style={{ fontWeight: 900, marginBottom: 4 }}>{MK[m].flag} {MK[m].name}</div>
            {briefs[m].map((l) => (
              <div key={l.label} style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 8, fontSize: 12, lineHeight: 1.45, padding: '3px 0', borderTop: `1px solid ${T.border}` }}>
                <span style={{ color: T.faint, fontWeight: 800 }}>{l.label} <span style={{ fontSize: 9, fontWeight: 900, color: KIND[l.kind][1], marginLeft: 3 }}>{KIND[l.kind][0]}</span></span>
                <span style={{ color: T.dim }}>{l.text}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      </details>
      </>)}
      {tab === 'risk' && p ? (
        <>
          <H2 n={10} hint="A reading of market conditions — not an allocation or a cash percentage.">Risk posture &amp; discipline</H2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 10 }}>
            <div style={{ ...card, padding: '10px 12px', borderColor: tint(POSTURE_TONE[p.posture.posture], 45) }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><Pill c={POSTURE_TONE[p.posture.posture]} big>{p.posture.label}</Pill><span style={{ fontSize: 12, color: T.dim }}>Risk level: <b>{p.posture.level}</b></span></div>
              <div style={{ fontSize: 12, color: T.dim, margin: '6px 0', lineHeight: 1.5 }}>{p.posture.evidence.map((e) => <div key={e}>• {e}</div>)}</div>
              {([['Avoid', p.posture.avoid, T.down], ['Watch', p.posture.watch, T.info], ['Would improve the posture', p.posture.improve, T.up], ['Would worsen it', p.posture.worsen, T.warn]] as Array<[string, string[], string]>).map(([lab, list, c]) => list.length && list[0] !== '—' ? (
                <div key={lab} style={{ fontSize: 12.5, lineHeight: 1.5, marginTop: 4 }}><b style={{ color: c }}>{lab}</b>{list.map((x) => <div key={x}>• {x}</div>)}</div>
              ) : null)}
            </div>
            <div style={{ ...card, padding: '10px 12px' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><b>Recovery confirmation</b><Pill c={/Confirmed|Not in/.test(p.recovery.stage) ? T.up : /deteriorating/.test(p.recovery.stage) ? T.down : T.info}>{p.recovery.stage}</Pill></div>
              <div style={{ fontSize: 11.5, color: T.faint, margin: '2px 0 6px' }}>Several independent checks — no single day or moving-average cross decides.</div>
              {p.recovery.checks.map((c) => (
                <div key={c.label} style={{ display: 'grid', gridTemplateColumns: '20px 1fr auto', gap: 6, fontSize: 12.5, padding: '3px 0', borderTop: `1px solid ${T.border}` }}>
                  <span style={{ color: c.state === 'met' ? T.up : c.state === 'not-met' ? T.down : T.absent, fontWeight: 900 }}>{c.state === 'met' ? '✓' : c.state === 'not-met' ? '✗' : '?'}</span>
                  <span>{c.label}</span><span style={{ color: T.faint, fontSize: 11.5 }}>{c.detail}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {(tab==='risk'||tab==='leaders')&&(!p ? <div style={{ ...card, marginTop: 10, color: T.faint, fontSize: 12.5 }}>{err[sel] || 'Loading…'}</div> : (
        <>
          {tab === 'risk' && (<>
          <H2 n={3} hint={`${p.bench?.name ?? ''} — completed sessions${p.liveSession ? `; today's session (${p.liveSession}) joins once it closes` : ''}.`}>The market: structure &amp; distribution</H2>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2.1fr) minmax(260px, 1fr)', gap: 10 }} className="mlr-two">
            <div style={{ ...card, padding: '8px 10px' }}>
              <BenchChart p={p} />
              <div style={{ display: 'flex', gap: 14, fontSize: 11, color: T.dim, flexWrap: 'wrap' }}>
                <span><b style={{ color: T.text }}>━</b> index</span><span><b style={{ color: T.info }}>━</b> 50-day</span><span><b style={{ color: T.warn }}>╌</b> 200-day</span><span><b style={{ color: T.down }}>●</b> distribution day</span><span><b style={{ color: T.up }}>○</b> follow-through day</span>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
              {p.bench ? (
                <div style={{ ...card, borderColor: tint(p.bench.dist.level === 'heavy' ? T.down : p.bench.dist.level === 'pressure' ? T.warn : T.up, 50), padding: '10px 12px' }}>
                  <div style={{ fontSize: 26, fontWeight: 900, color: p.bench.dist.level === 'heavy' ? T.down : p.bench.dist.level === 'pressure' ? T.warn : T.up }}>{p.bench.dist.volumeOk ? `${p.bench.dist.count} distribution days` : 'Volume n/a'}</div>
                  <div style={{ fontSize: 12, color: T.dim }}>in the last 25 sessions · 4–5 = pressure, 6+ = heavy · {p.bench.dist.trend}{p.bench.dist.ago5 != null ? ` (5 sessions ago ${p.bench.dist.ago5}, 10 ago ${p.bench.dist.ago10 ?? '—'}, 20 ago ${p.bench.dist.ago20 ?? '—'})` : ''}{p.bench.dist.cluster10 >= 3 ? ` · ${p.bench.dist.cluster10} in the last 10 sessions (clustered)` : ''}</div>
                  {p.bench.dist.days.length ? <div style={{ fontSize: 11.5, color: T.dim, marginTop: 4 }}>{p.bench.dist.days.map((d) => `${fmtDay(d.d)} ${fmtP(d.chg, 2)}`).join(' · ')}</div> : null}
                  <div style={{ fontSize: 10.5, color: T.faint, marginTop: 4 }}>Down ≥ 0.2% on higher volume than the day before; drops out after 25 sessions or once the index closes 5% above it. Stalling days not counted. Never used alone.</div>
                </div>
              ) : null}
              {p.bench ? (
                <div style={{ ...card, padding: '8px 10px', fontSize: 12 }}>
                  <div style={{ fontWeight: 900, marginBottom: 2 }}>Rally attempt</div>
                  <div style={{ color: T.dim }}>{p.bench.rally.state === 'no-correction' ? 'No 7%+ correction in the last six months — no rally attempt to track.' : p.bench.rally.state === 'follow-through' ? `Low ${fmtDay(p.bench.rally.lowDay)}; follow-through ${fmtDay(p.bench.rally.ftdDay)} (+${p.bench.rally.ftdGain}% on higher volume). Index ${fmtP(p.bench.rally.fromLow)} from the low. One piece of evidence — leaders and breadth must confirm.` : p.bench.rally.state === 'attempt' ? `Day ${p.bench.rally.day} of a rally attempt from the ${fmtDay(p.bench.rally.lowDay)} low — no follow-through yet (needs ≥ 1.25% up on higher volume from day 4).` : p.bench.rally.state === 'failed' ? 'The last rally attempt failed — the low was undercut.' : `Still making lows (latest ${fmtDay(p.bench.rally.lowDay)}). No rally attempt has started.`}</div>
                </div>
              ) : null}
            </div>
          </div>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr style={{ color: T.faint, fontSize: 11, textAlign: 'right' }}><th style={{ textAlign: 'left', padding: '4px 6px' }}>Benchmark</th><th>vs 20-day</th><th>vs 50-day</th><th>vs 200-day</th><th>50-day line</th><th>200-day line</th><th>Off high</th><th>Volatility (normal)</th><th>1 wk</th><th>1 mo</th><th>3 mo</th><th>Distribution</th></tr></thead>
              <tbody>{p.benches.map((b) => (
                <tr key={b.name} style={{ borderTop: `1px solid ${T.border}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  <td style={{ textAlign: 'left', padding: '5px 6px', fontWeight: 800 }}>{b.name}</td>
                  {[b.vs20, b.vs50, b.vs200].map((v, i) => <td key={i} style={{ color: (v ?? 0) >= 0 ? T.up : T.down }}>{fmtP(v)}</td>)}
                  <td style={{ color: b.slope50 === 'rising' ? T.up : b.slope50 === 'falling' ? T.down : T.dim }}>{b.slope50 ?? '—'}</td>
                  <td style={{ color: b.slope200 === 'rising' ? T.up : b.slope200 === 'falling' ? T.down : T.dim }}>{b.slope200 ?? '—'}</td>
                  <td style={{ color: b.dd >= 10 ? T.down : b.dd >= 5 ? T.warn : T.dim }}>−{b.dd.toFixed(1)}%</td>
                  <td>{b.vol20 ?? '—'}% ({b.volMedian ?? '—'}%)</td>
                  <td>{fmtP(b.ret.w1)}</td><td>{fmtP(b.ret.m1)}</td><td>{fmtP(b.ret.m3)}</td>
                  <td>{b.dist.volumeOk ? `${b.dist.count} · ${b.dist.trend}` : 'n/a'}</td>
                </tr>))}</tbody>
            </table>
            {p.benchMissing.length ? <div style={{ fontSize: 11, color: T.warn }}>Not available: {p.benchMissing.join('; ')}</div> : null}
          </div>

          <H2 n={4} hint={p.breadth ? `${p.breadth.n} liquid ${sel === 'us' ? 'US' : 'Indian'} stocks from the stock screener (the Technicals data), as of ${p.snapshotAt?.slice(0, 10) ?? '—'}.` : undefined}>Breadth</H2>
          {p.breadth ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              <Stat label="Above 20-day" value={pctKnown(p.breadth.a20)} c={p.breadth.a20==null?T.absent:p.breadth.a20>=50?T.up:T.down} sub={<Spark vals={p.breadthHistory.map((h) => h.a20)} color={T.info} />} />
              <Stat label="Above 50-day" value={pctKnown(p.breadth.a50)} c={p.breadth.a50==null?T.absent:p.breadth.a50>=50?T.up:T.down} sub={<>{p.breadth.a50Prev != null ? `yesterday ${p.breadth.a50Prev}%` : ''}<Spark vals={p.breadthHistory.map((h) => h.a50)} color={T.info} /></>} />
              <Stat label="Above 200-day" value={pctKnown(p.breadth.a200)} c={p.breadth.a200==null?T.absent:p.breadth.a200>=50?T.up:T.down} sub={<Spark vals={p.breadthHistory.map((h) => h.a200)} color={T.info} />} />
              <Stat label="52-wk highs / lows" value={<span><span style={{ color: T.up }}>{p.breadth.nh}</span> / <span style={{ color: T.down }}>{p.breadth.nlKnown ? p.breadth.nl : 'n/a'}</span></span>} sub="within 1% of the high / low" />
              <Stat label="Advancing / declining" value={<span><span style={{ color: T.up }}>{p.breadth.adv}</span> / <span style={{ color: T.down }}>{p.breadth.dec}</span></span>} sub="last session" />
              <Stat label="Weekly stage 2 / 4" value={<span><span style={{ color: T.up }}>{fmtN(p.breadth.stage2)}%</span> / <span style={{ color: T.down }}>{fmtN(p.breadth.stage4)}%</span></span>} sub={`advancing / declining stage, ${p.breadth.nStage} read`} />
            </div>
          ) : <div style={{ ...card, color: T.faint, fontSize: 12.5 }}>Screener snapshot not available — breadth unknown.</div>}

          </>)}
          {tab === 'leaders' && (<>
          <H2 n={5}>Stock leadership &amp; portfolio watch</H2>
          <div>Totals include the full universe. The EMA filter applies to the company list below.</div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(150px,100%),1fr))',gap:8}}>
            <Stat label="Tracked leaders" value={p.leaders.length} sub="Historical run-up universe"/>
            <Stat label="Healthy / recovering" value={p.health?p.health.healthy+p.health.recovering:'—'} c={T.up}/>
            <Stat label="Under pressure / broken" value={p.health?p.health.pressure+p.health.broken:'—'} c={T.down}/>
            <Stat label="Emerging shortlist" value={p.emerging.length} c={T.info}/>
            <Stat label="Holdings in review" value={reviewRows.filter(r=>r.held).length}/>
            <Stat label="Holdings not assessed here" value={reviewRows.filter(r=>r.state==='UNASSESSED').length} c={T.dim}/>
          </div>
          <TrendControl gate={gate} symbols={reviewRows.map(l=>l.t)}/>
          <DecisionStrip title="Leadership checks" scope={filteredLeaders.length+' shown · '+reviewRows.filter(l=>l.held&&!gate.pass(l.t)).length+' holdings hidden by trend filters'}
            cards={filteredLeaders.slice(0,3).map(l=>({name:l.t,label:(l.held?'Held · ':'')+label(l.state),numbers:'RS '+(l.rs??'—')+' · 1M vs market '+changeLabel(l.relM1)+' · vs 50D '+fmtP(l.vs50),
            check:l.why,risk:['UNDER_PRESSURE','BROKEN'].includes(l.state),
            onClick:()=>{const el=document.getElementById('ml-stock-'+l.t);el?.querySelector('details')?.setAttribute('open','');el?.scrollIntoView({block:'center'});}}))}
            empty="No leaders in this selection. Check filters and EMA coverage."/>
          <div style={{...card,marginTop:10,padding:12}}>
            <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center',marginBottom:10}}>
              {([['all','All'],['held','My holdings'],['risk','Under pressure / broken'],['emerging','Emerging'],['healthy','Healthy / recovering'],['unassessed','Not on shortlist']] as Array<[ReviewFilter,string]>).map(([k,l])=><Btn key={k} on={leaderFilter===k} onClick={()=>{setLeaderFilter(k);setShowAllLeaders(false)}}>{l} · {filterStockReview(eligibleLeaders,k,'','priority').length}</Btn>)}
            </div>
            <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',marginBottom:10}}>
              <input aria-label="Search leadership stocks" placeholder="Ticker, company, industry or theme" value={leaderQuery} onChange={e=>{setLeaderQuery(e.target.value);setShowAllLeaders(false)}} style={{minWidth:220,flex:'1 1 240px',maxWidth:420,padding:7,border:'1px solid '+T.border,borderRadius:6,background:T.bg,color:T.text}}/>
              <label>Sort <select value={leaderSort} onChange={e=>{setLeaderSort(e.target.value as ReviewSort);setShowAllLeaders(false)}} style={{padding:6,marginLeft:5,background:T.bg,color:T.text,border:'1px solid '+T.border}}><option value="priority">Portfolio &amp; review priority</option><option value="rs">RS high to low</option><option value="relM1">Relative 1M strength</option><option value="dd">Closest to high</option><option value="damage">Largest drawdown</option></select></label>
              <span style={{color:T.faint,fontSize:12}}>{filteredLeaders.length} unique stocks</span>
            </div>
            <div style={{overflowX:'auto'}}>
            <table style={{width:'100%',minWidth:850,borderCollapse:'collapse',fontSize:12.5}}>
              <thead><tr style={{textAlign:'right',color:T.faint,fontSize:11}}>{['Company / theme','Status','Run-up','Off high','vs 50DMA','vs 200DMA','RS','vs market 1M'].map((h,i)=><th key={h} style={{padding:8,textAlign:i<2?'left':'right'}}>{h}</th>)}</tr></thead>
              <tbody>{leadersShown.map(l=><tr key={l.t} id={'ml-stock-'+l.t} style={{borderTop:'1px solid '+T.border,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>
                <td style={{textAlign:'left',padding:8,maxWidth:280,overflowWrap:'anywhere'}}><Link href={'/charts?ticker='+encodeURIComponent(l.t)+'&market='+MK[sel].code} style={{color:T.text,fontWeight:800}}>{l.t}</Link><HeldDot on={l.held}/> <AdrBadge ticker={l.t} market={sel==="india"?"IN":"US"}/><div style={{color:T.dim}}>{l.n!==l.t?l.n:''}{l.listedMonths?' · listed '+l.listedMonths+'m ago':''}</div><small style={{color:T.faint}}>{[l.ind,...l.themes.slice(0,2)].filter(Boolean).join(' · ')}</small></td>
                <td style={{textAlign:'left',padding:8,maxWidth:230}}><b style={{color:tone(l.state)}}>{label(l.state)}</b><details style={{fontSize:11,color:T.dim,marginTop:3}}><summary style={{cursor:'pointer'}}>Evidence</summary>{l.why}{l.stage!==null?' · weekly Stage '+l.stage:''}</details></td>
                <td>{l.runUp==null?'—':fmtP(l.runUp)}</td><td>{l.dd==null?'—':fmtP(-l.dd)}</td><td>{fmtP(l.vs50)}</td><td>{fmtP(l.vs200)}</td><td>{l.rs??'—'}</td><td>{pts(l.relM1)}</td>
              </tr>)}</tbody>
            </table></div>
            {!filteredLeaders.length&&<p style={{color:T.faint}}>No matching stocks.</p>}
            {filteredLeaders.length>20&&<Btn onClick={()=>setShowAllLeaders(v=>!v)}>{showAllLeaders?'Show 20':'Show all '+filteredLeaders.length}</Btn>}
            <p style={{fontSize:11,color:T.faint,marginBottom:0}}>Emerging is a separate shortlist, not a confirmed buy. Unassessed holdings remain visible without inventing their trend or RS. {p.leaderRule}</p>
          </div>
          {p.health&&<details style={{...card,marginTop:8,padding:10}}><summary style={{cursor:'pointer',fontWeight:800}}>Leader health diagnostics</summary><div style={{display:'grid',gap:6,marginTop:8,fontSize:12}}><div>Above 200-day: {p.leaders.filter(l=>l.vs200!=null&&l.vs200>0).length} · Below: {p.leaders.filter(l=>l.vs200!=null&&l.vs200<0).length} · Exactly on line: {p.leaders.filter(l=>l.vs200===0).length} · Unknown: {p.leaders.filter(l=>l.vs200==null).length}</div><div>New highs: {p.health.newHighs} · New lows: {p.health.newLows??'—'} · RS improving: {p.health.rsUp} · RS weakening: {p.health.rsDown} · Concentration: {p.health.concentration??'—'}</div><div>Still holding: {p.holding.slice(0,10).map(l=>l.t).join(', ')||'None'}</div><div>Just below 200DMA: {p.nearMiss.slice(0,5).map(l=>l.t+' '+fmtP(l.vs200)).join(', ')||'None'}</div></div></details>}
          </>)}
        </>
      ))}

      {tab === 'themes' && (<>
      <H2 n={6}>Theme leadership &amp; rotation</H2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(150px,100%),1fr))',gap:8}}>
        <Stat label="Themes with evidence" value={themeRows.length}/>
        <Stat label="Emerging / early rotation" value={radar.filter(x=>x.r.state==='EMERGING_LEADER'||x.r.state==='EARLY_ROTATION').length} c={T.up}/>
        <Stat label="Stabilising" value={radar.filter(x=>x.r.state==='STABILISING').length} c={T.info}/>
        <Stat label="Failed transitions" value={themeRows.filter(x=>x.r.state==='FAILED_TRANSITION').length} c={T.down}/>
      </div>
      <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center',margin:'12px 0'}}>
        {([['radar','Next leaders'],['all','All themes'],['resilience','Resilient / recovering'],['failed','Broken / failed'],['held','My holdings']] as Array<[ThemeSection,string]>).map(([k,l])=><Btn key={k} on={themeSection===k} onClick={()=>{setThemeSection(k);setAllThemes(false);setOpenTheme(null)}}>{l}</Btn>)}
        <span style={{fontSize:12,color:T.faint}}>{visibleThemes.length} matching themes</span>
      </div>
            {side.payloadOk ? (
        <div style={{ ...card, padding: '6px 8px', overflowX: 'auto' }}>
          <label style={{display:'block',margin:'4px 0 10px'}}>Find theme <input value={themeQuery} onChange={e=>{setThemeQuery(e.target.value);setAllThemes(false)}} placeholder="Name or group" style={{marginLeft:8,padding:6,border:'1px solid '+T.border,borderRadius:6,background:T.bg,color:T.text}}/></label>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr style={{ color: T.faint, fontSize: 10.5, textAlign: 'right' }}>
              <th style={{ textAlign: 'left', padding: '4px' }}>Theme</th><th style={{ textAlign: 'left' }}>Through the fall</th><th style={{ textAlign: 'left' }}>Cycle stage</th>
              <th title="Theme return over the benchmark's peak → trough">In the fall</th><th title="vs market, points">vs mkt</th><th>Since high</th><th>vs mkt 4w / 12w / 26w</th><th title="Share of members above their 50 / 200-day line">Breadth 50 / 200</th><th style={{ textAlign: 'left' }}>RS · BRD · ERN · CAT</th><th style={{ textAlign: 'left' }}>Verdict</th>
            </tr></thead>
            <tbody>{(allThemes?visibleThemes:visibleThemes.slice(0,20)).map(({ v, r, s }) => {
              const t = v.row, bs = t.breadthStats; const open = openTheme === t.id;
              const g = (d: CycleRead['dims'][keyof CycleRead['dims']]) => ({ up: ['▲', T.up], partial: ['◐', T.info], down: ['▼', T.down], flat: ['●', T.flat], unknown: ['○', T.absent] } as const)[d];
              return (
                <React.Fragment key={t.id}>
                  <tr id={'ml-theme-'+t.id} onClick={() => setOpenTheme(open ? null : t.id)} style={{ borderTop: `1px solid ${T.border}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums', cursor: 'pointer', background: open ? tint(T.accent, 5) : undefined }}>
                    <td style={{textAlign:'left',padding:8,minWidth:160,fontWeight:800}}><button type="button" aria-expanded={open} onClick={e=>{e.stopPropagation();setOpenTheme(open?null:t.id)}} style={{textAlign:'left',background:'transparent',color:T.text,border:0,padding:0,fontWeight:800,cursor:'pointer'}}>{open?'▾':'▸'} {t.emoji} {t.name}</button></td>
                    <td style={{ textAlign: 'left' }}><span style={{ color: SURV_TONE[s], fontWeight: 800 }}>{SURVIVAL_LABEL[s]}</span></td>
                    <td style={{textAlign:'left'}} title={STATE_HELP[r.state]}>{STATE_LABEL[r.state]}<div style={{fontSize:11,color:T.faint}}>{r.confidence} confidence · {r.improving} improving</div></td>
                    <td>{pct(t.cycle?.fall)}</td><td style={{ color: (t.cycle?.relFall ?? 0) >= 0 ? T.up : T.down }}>{pts(t.cycle?.relFall)}</td><td>{pct(t.cycle?.sincePeak)}</td>
                    <td>{pts(r.rel4w)} / {pts(r.rel12w)} / {pts(r.rel26w)}</td>
                    <td>{bs && bs.n ? `${Math.round((bs.above50 / bs.n) * 100)}%` : '—'} / {bs && bs.n200 && bs.above200!=null ? `${Math.round(((bs.above200 ?? 0) / bs.n200) * 100)}%` : '—'}</td>
                    <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{(['market', 'breadth', 'earnings', 'catalysts'] as const).map((k) => { const [gl, c] = g(r.dims[k]); return <span key={k} style={{ color: c, marginRight: 6, fontWeight: 900 }}>{gl}</span>; })}</td>
                    <td style={{ textAlign: 'left', color: T.dim }}>{t.verdict || '—'}</td>
                  </tr>
                  {open ? <tr><td colSpan={10} style={{ padding: '6px 10px', background: tint(T.accent, 4), fontSize: 12, lineHeight: 1.5 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                      <div><b style={{ color: T.up }}>For</b>{r.forEvidence.map((e) => <div key={e}>• {e}</div>)}</div>
                      <div><b style={{ color: T.down }}>Against / missing</b>{r.againstEvidence.map((e) => <div key={e}>• {e}</div>)}</div>
                      <div><b>Next confirmation</b><div>{r.milestone}</div><b>Invalidation</b><div>{r.invalidation}</div>
                        <Link href={`/market-leadership?tab=evidence&market=${sel}`} style={{ color: T.accent, fontSize: 11.5 }}>Full evidence in Theme evidence →</Link></div>
                      <div><b>Best companies</b><BestCompanies pass={gate.pass} th={perfTheme.get(t.id)} m={sel} max={5}/><Btn onClick={()=>{setLeaderQuery(t.name);setLeaderFilter('all');setShowAllLeaders(false);pickTab('leaders')}}>Review tracked stocks in theme →</Btn></div>
                    </div>
                  </td></tr> : null}
                </React.Fragment>
              );
            })}</tbody>
          </table>
          {!visibleThemes.length&&<p style={{color:T.faint}}>No matching themes with evidence.</p>}{visibleThemes.length>20&&<Btn onClick={()=>setAllThemes(v=>!v)}>{allThemes?'Show 20':'Show all '+visibleThemes.length}</Btn>}
          <div style={{ fontSize: 10.5, color: T.faint, padding: 4 }}>▲ improving (against an earlier period, enough names) · ◐ partly · ● steady · ▼ weakening · ○ no data. RS counts relative strength and price structure as ONE vote.</div>
        </div>
      ) : <div style={{ ...card, color: T.faint, fontSize: 12.5 }}>{side.error || 'Theme Rotation is loading (the first build of the day can take a minute)…'}</div>}

      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}}><Btn onClick={()=>{setLeaderFilter('emerging');setLeaderQuery('');setShowAllLeaders(false);pickTab('leaders')}}>Review emerging stocks · {p?.emerging.length??'—'}</Btn><Link href={'/market-leadership?tab=evidence&market='+sel} style={{color:T.accent,alignSelf:'center',fontSize:12}}>Specialist theme research →</Link></div>
      <details style={{...card,marginTop:10,padding:10}}><summary style={{cursor:'pointer',fontWeight:800}}>Same-window drawdown &amp; survival map</summary><SurvivalMap side={side} region={sel}/></details>
      <details style={{...card,marginTop:10,padding:10}}><summary style={{cursor:'pointer',fontWeight:800}}>Potential leadership transitions · {trans.length}</summary>
      <H2 n={9} hint="Related themes only (same group or moving together). Relative-strength divergence — not evidence that money moved.">Potential leadership transitions</H2>
      {trans.length ? (
        <div style={{ ...card, padding: '6px 8px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr style={{ color: T.faint, fontSize: 10.5, textAlign: 'left' }}><th style={{ padding: 4 }}>Losing relative strength</th><th>Gaining</th><th style={{ textAlign: 'right' }}>RS gap 4w</th><th style={{ textAlign: 'right' }}>Breadth (above 50-day)</th><th>Earnings</th><th>Link</th><th>Against</th><th>Confidence</th></tr></thead>
            <tbody>{trans.map((t) => (
              <tr key={`${t.from}-${t.to}`} style={{ borderTop: `1px solid ${T.border}` }} title={`Invalidates if: ${t.invalidation}`}>
                <td style={{ padding: 4, color: T.down, fontWeight: 800 }}>{side.nameOf(t.from)} <span style={{ color: T.faint }}>{pts(t.fromRel4w)}</span></td>
                <td style={{ color: T.up, fontWeight: 800 }}>{side.nameOf(t.to)} <span style={{ color: T.faint }}>{pts(t.toRel4w)}</span></td>
                <td style={{ textAlign: 'right' }}>{pts(t.rsGap4w)}</td>
                <td style={{ textAlign: 'right' }}>{t.breadthFrom ?? '—'}% → {t.breadthTo ?? '—'}%</td>
                <td>{t.earningsFrom} → {t.earningsTo}</td><td>{t.basis}</td>
                <td style={{ color: T.warn }}>{t.against.join('; ') || '—'}</td><td>{t.confidence}</td>
              </tr>))}</tbody>
          </table>
        </div>
      ) : <div style={{ ...card, color: T.faint, fontSize: 12.5 }}>No related pair shows a relative-strength hand-over of 4+ points over 4 weeks.</div>}

      </details>
      </>)}
      {tab === 'performance' && <PerformanceTab pass={gate.pass} m={sel} d={perf.d} err={perf.err} />}
      {tab === 'cycles' && <CyclesTab m={sel} d={perf.d} err={perf.err} history={<>
      {side.payload&&<details open={historyOpen} onToggle={e=>setHistoryOpen(e.currentTarget.open)} style={{...card,marginTop:10,padding:10}}><summary style={{cursor:'pointer',fontWeight:800}}>Historical drawdown &amp; resilience map</summary>{historyOpen&&<CyclePanel region={sel} payload={side.payload} views={side.views} nameOf={side.nameOf} onPick={id=>{setOpenTheme(id);setThemeQuery('');setThemeSection('all');setAllThemes(true);pickTab('themes')}} benchName={side.benchName}/>}</details>}
      <H2 n={11} hint="Past 15%+ falls of the same benchmark, every figure over each fall's own dates. Later returns are shown only for completed falls.">Historical comparison</H2>
      {eps.length ? (
        <div style={{ ...card, padding: '6px 8px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr style={{ color: T.faint, fontSize: 10.5, textAlign: 'right' }}><th style={{ textAlign: 'left', padding: 4 }}>Fall</th><th>Depth</th><th>High → low</th><th style={{ textAlign: 'left' }}>Hit hardest</th><th style={{ textAlign: 'left' }}>Held up best</th><th style={{ textAlign: 'left' }}>Last boom's leaders</th><th>Market next 12m</th><th style={{ textAlign: 'left' }}>Led the next 12m</th></tr></thead>
            <tbody>
              {p?.bench && p.bench.dd >= 5 && !eps.some((e) => e.ongoing) ? (
                <tr style={{ borderTop: `1px solid ${T.border}`, textAlign: 'right', background: tint(T.accent, 6) }}>
                  <td style={{ textAlign: 'left', padding: 4, fontWeight: 900 }}>Now (open)</td><td>−{p.bench.dd.toFixed(1)}%</td><td>{days(p.bench.highDay, p.bench.last)}d so far</td>
                  <td colSpan={5} style={{ textAlign: 'left', color: T.faint }}>Below the 15% history threshold — see the survival map above for this fall.</td>
                </tr>
              ) : null}
              {[...eps].reverse().map((e) => (
                <tr key={e.peak} style={{ borderTop: `1px solid ${T.border}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums', background: e.ongoing ? tint(T.accent, 6) : undefined }}>
                  <td style={{ textAlign: 'left', padding: 4, fontWeight: 800 }}>{e.name.split(' · ')[0]}{e.ongoing ? ' (open)' : ''} <span style={{ color: T.faint, fontWeight: 400 }}>{fmtMon(e.peak)}</span></td>
                  <td style={{ color: T.down }}>{pct(e.bench.fall)}</td><td>{days(e.peak, e.trough)}d</td>
                  <td style={{ textAlign: 'left' }}>{e.worst ? `${e.worst.name} ${pct(e.worst.fall)}` : '—'}</td>
                  <td style={{ textAlign: 'left' }}>{e.least ? `${e.least.name} ${pct(e.least.fall)}` : '—'}</td>
                  <td style={{ textAlign: 'left' }}>{e.leaders.join(', ') || '—'}{e.leadersFall != null ? ` (${pct(e.leadersFall)})` : ''}</td>
                  <td>{e.ongoing ? 'not yet' : pct(e.bench.next12)}</td>
                  <td style={{ textAlign: 'left' }}>{e.ongoing ? '—' : e.nextTop.map((n) => `${n.name}${n.fallRank ? ` (#${n.fallRank} in fall)` : ''}`).join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 10.5, color: T.faint, padding: 4 }}>"#N in fall" = how that sector ranked by fall (1 = fell least). Next-12-month figures are after each low — shown only once the year has passed, never for the open fall. Breadth and leader counts are not on file for past falls, so they are not compared.</div>
        </div>
      ) : <div style={{ ...card, color: T.faint, fontSize: 12.5 }}>Building the long history (first build can take a few minutes)…</div>}

      </>} />}
      {tab === 'compare' && (<>
      <H2 n={12} hint="Only themes with a real counterpart in both markets. US strength does not imply Indian strength.">USA vs India — leadership comparison</H2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(420px,100%),1fr))',gap:10}}><ExecCard m="us" p={lr.us} err={err.us} sel={sel==='us'} onSel={()=>selectMarket('us')}/><ExecCard m="india" p={lr.india} err={err.india} sel={sel==='india'} onSel={()=>selectMarket('india')}/></div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',margin:'10px 0'}}><label>Comparison filter <select aria-label="Comparison filter" value={compareFilter} onChange={e=>setCompareFilter(e.target.value)}><option value="all">All comparable themes</option>{[...new Set(cross.map(x=>x.verdict))].map(v=><option key={v}>{v}</option>)}</select></label><span style={{fontSize:12,color:T.faint}}>{cross.filter(x=>compareFilter==='all'||x.verdict===compareFilter).length} pairs</span></div>
      <div style={{ ...card, padding: '6px 8px', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead><tr style={{ color: T.faint, fontSize: 10.5, textAlign: 'right' }}><th style={{ textAlign: 'left', padding: 4 }}>Comparable theme</th><th style={{ textAlign: 'left' }}>🇺🇸 stage</th><th>🇺🇸 vs mkt 12w</th><th>🇺🇸 breadth</th><th style={{ textAlign: 'left' }}>🇮🇳 stage</th><th>🇮🇳 vs mkt 12w</th><th>🇮🇳 breadth</th><th style={{ textAlign: 'left' }}>Reading</th></tr></thead>
          <tbody>{cross.filter(x=>compareFilter==='all'||x.verdict===compareFilter).map(({ pr, a, b, ra, rb, verdict }) => {
            const br = (v?: ThemeView) => (v?.row.breadthStats?.n ? `${Math.round((v.row.breadthStats.above50 / v.row.breadthStats.n) * 100)}%` : '—');
            const vc = verdict === 'Both improving' ? T.up : verdict === 'Both deteriorating' ? T.down : verdict === 'Divergence' ? T.warn : verdict === 'No comparable data' ? T.absent : T.info;
            return (
              <tr key={pr.label} style={{ borderTop: `1px solid ${T.border}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                <td style={{ textAlign: 'left', padding: 4, fontWeight: 800 }}>{pr.label} <span style={{ color: T.faint, fontWeight: 400 }}>{a?.row.name ?? '—'} · {b?.row.name ?? '—'}</span></td>
                <td style={{ textAlign: 'left' }}>{ra ? STATE_LABEL[ra.state] : '—'}</td><td style={{ color: (ra?.rel12w ?? 0) >= 0 ? T.up : T.down }}>{pts(ra?.rel12w)}</td><td>{br(a)}</td>
                <td style={{ textAlign: 'left' }}>{rb ? STATE_LABEL[rb.state] : '—'}</td><td style={{ color: (rb?.rel12w ?? 0) >= 0 ? T.up : T.down }}>{pts(rb?.rel12w)}</td><td>{br(b)}</td>
                <td style={{ textAlign: 'left', color: vc, fontWeight: 800 }}>{verdict}</td>
              </tr>
            );
          })}</tbody>
        </table>
        <div style={{ fontSize: 10.5, color: T.faint, padding: 4 }}>Each side is measured against its own market (S&amp;P 500 / Nifty 50). "USA leading" = US theme 5+ points stronger vs its market over 12 weeks than the Indian one vs its market. No financial link between the two is assumed.</div>
      </div>

      </>)}
      <details style={{ fontSize: 11, color: T.faint, marginTop: 18, lineHeight: 1.6 }}><summary style={{cursor:'pointer'}}>Methodology and data sources</summary>
        <b>Method.</b> Regime: trend (benchmark vs 50 / 200-day lines and their slopes), drawdown from the 52-week high, distribution days, breadth (share of liquid stocks above their 50 / 200-day lines), leader health, volatility and the rally attempt are each shown; the label needs several of them to agree and says which data is missing. Leaders are picked by their run-up into the 52-week high, so leaders that have since broken stay in the count. Breadth and leaders come from the stock screener snapshot (the same data as the Technicals and Stock Screener pages); themes from Theme Rotation; past falls from Theme Cycle. Educational decision support — not investment advice.
      </details>

    </div>
  );
}

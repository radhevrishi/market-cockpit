'use client';
import focus from './HomeFocus.module.css';
import {sections,rooms,homeLocation,type HomeRoom} from '@/lib/home-focus';
import { useSince } from './useSince';
// zzz1363 — the new Home: one morning page that answers "what needs me today?" in plain English.
//   1. Market: India + USA regime, open / closed, breadth, VIX
//   2. Your book today: value, today's P&L, total gain, biggest moves (India ₹ and USA $ kept apart)
//   3. Needs action: exit-rule signals on holdings, holdings reporting soon, holdings that just reported
//   4. Opportunities: new STRONG / BLOCKBUSTER results that pass the Quality Preset, names at an entry, top catalysts
// Every block loads on its own (a slow source never holds the others) and links to the tab with the full list.
// Sources are the same the tabs use: live quotes, /api/v1/exit-rule, earnings-grades, calendars, the Conviction
// Beats lists + preset, and the stored Intelligence ranking (rebuilt 3× a weekday). No AI is called.
import { currentRegime, REGIME_EVENT } from '@/lib/current-regime';
import { exitHomeLine } from '@/lib/exit-home';
import StrongCloses from './StrongCloses';   // zzz1409
import EmaReclaims from './EmaReclaims';
import HomeIpoReclaims from './HomeIpoReclaims';
import BookRisk, { SinceLast, eur, type EurPos, type HomeRisk } from './BookRisk';   // zzz1407
import { completeQuotes, eurPositions, norm, prevOf, readIndia, readIndiaCash, readQuotes, readUs, usCashNow, usDroppedNow, type Held, type Px } from './book-read';   // zzz1428
import HomeTools from './HomeTools';
import PastDays from './PastDays';
import { saveCopy } from '@/lib/home-copy';
import { bookTotals, kasselDay, type HomeState } from '@/lib/home-state';
import DailyShortlist from './DailyShortlist';
import { dailyShortlist } from '@/lib/daily-shortlist';
import InvestorOverview from './InvestorOverview';
import RecentEarnings, { useRecentEarnings } from './RecentEarnings';
import { verdictFigures, verdictHref } from '@/lib/home-verdicts';
import IdeasList, { mergeIdeas, type Idea } from './IdeasList';   // zzz1416
import DayNote from './DayNote';
import CashEntry from './CashEntry';
import { Scorecard, Mirror, Links } from './CheckYourself';
import { useDecisions } from './useDecisions';
import TodayActions from './TodayActions';
import { inScope, useActionList } from '@/components/action-list/ActionList';   // zzz1474
import { ACT_WORD, sentence, splitRows } from '@/lib/action-list';
import { waitingRisk } from '@/lib/screener/sell-history';
import { independentSources, SOURCE_WORD } from '@/lib/evidence-sources';
import { alertsOf, thesisKey, type ThesisAlert } from '@/lib/thesis-check';
import type { ThesisBook } from '@/lib/thesis-check-server';
import { readTheses } from '@/lib/thesis-store';
import { breadthNote, costOfWaiting, diffSnap, gateProblems, isToday, orderActions, sellKind, type ActKind, type Change, type Gate, type Snap } from '@/lib/home-actions';
import { marketDate } from '@/lib/exchange-calendar';
import { pollWhenVisible } from '@/lib/client-fetch';
import { deadMoneyLine } from '@/lib/dead-money';
import { pickDiverseCatalysts, CAT_LABEL, type CatType } from '@/lib/home-catalysts';
import { Children, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import NavLink from '@/components/NavLink';
import { setDockBadge } from '@/components/pwa/DesktopShortcuts';
import { NewsCard, TransformCard, ConcallStreamsCard, LongRunwayCard, TgBestCard, useMyNames } from './BriefFeeds';
import { extendedReason, EXTENDED_RULE } from '@/lib/extended';
import { sessionOpen } from '@/lib/exchange-calendar';
import { getConvictionList } from '@/lib/conviction-beats';
import { fetchPicks } from '@/lib/results-picks';
import { benchCurrent } from '@/lib/bench-sync';
import { getUsConvictionList, passesUsConvictionFilter, usPresetFilters } from '@/lib/conviction-beats-us';
import { passesConvictionFilter, FILTER_DEFAULT, indiaPresetFilters } from '@/lib/conviction-filter-india';

// zzz1398 — order of the flat-holdings groups on Home
const DM_ORDER: Record<string, number> = { BREAKOUT: 0, BASE: 1, SINKING: 2 };

type Mk = 'IN' | 'US';

const pct = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
const money = (m: Mk, v: number | null | undefined, compact = false) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (m === 'IN') {
    if (compact && a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
    if (compact && a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)} L`;
    return `${sign}₹${a.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  }
  return `${sign}$${a.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
};
const tone = (v: number | null | undefined): string => (v == null ? 'var(--mc-text-3)' : v > 0 ? 'var(--mc-bullish)' : v < 0 ? 'var(--mc-bearish)' : 'var(--mc-text-2)');
// zzz1407 — "today" is the exchange's date (was UTC: from midnight to 05:30 in India the day was one behind)
const dayDiff = (iso: string, m: 'IN' | 'US' = 'IN') => {
  const t = Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  const today = Date.parse(`${marketDate(m, new Date())}T00:00:00Z`);
  return Math.round((t - today) / 86_400_000);
};
const whenText = (d: number) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : d === -1 ? 'yesterday' : d > 0 ? `in ${d} days` : `${-d} days ago`);

// ── small UI pieces ────────────────────────────────────────────────────────
const card: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 14, background: 'var(--mc-bg-1)', padding: '14px 16px', minWidth: 0 };
function Card({ id, title, link, linkLabel = 'Open →', children, note }: { id?: string; title: string; link?: string; linkLabel?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section id={id} style={{ ...card, scrollMarginTop: 90 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: note ? 2 : 10 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--mc-text-1)' }}>{title}</h2>
        {link ? <NavLink href={link} style={{ marginLeft: 'auto', fontSize: 15, color: 'var(--mc-cyan)', textDecoration: 'none', whiteSpace: 'nowrap' }}>{linkLabel}</NavLink> : null}
      </div>
      {note ? <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)', marginBottom: 10, lineHeight: 1.4 }}>{note}</div> : null}
      {children}
    </section>
  );
}
// zzz1379 — masonry columns: cards stack top-down in each column, so a short card leaves no blank space beside a tall one
// zzz1383 — CSS columns balanced badly (a long sell-rule card left the rest of the row empty). Cards now go into explicit
// columns in reading order (1st, 2nd, 3rd… across, then the next row), each column stacking its cards with no gaps.
const brick: CSSProperties = { minWidth: 0 };
function Masonry({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [cols, setCols] = useState(2);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const fit = () => setCols(Math.max(1, Math.min(4, Math.floor((el.clientWidth + 14) / (440 + 14)))));
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const items = Children.toArray(children);
  const columns: ReactNode[][] = Array.from({ length: cols }, () => []);
  items.forEach((c, i) => columns[i % cols].push(c));
  return (
    <div ref={ref} style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 14, alignItems: 'start' }}>
      {columns.map((col, i) => <div key={i} style={{ display: 'grid', gap: 14, alignContent: 'start', minWidth: 0 }}>{col}</div>)}
    </div>
  );
}
function SectionHead({ id, n, title, sub }: { id: string; n: number; title: string; sub: string }) {
  return (
    <div id={id} style={{ display: 'flex', flexWrap:'wrap', alignItems: 'baseline', gap: 10, margin: '0 2px 2px', scrollMarginTop: 90, borderBottom: '2px solid var(--mc-border-2)', paddingBottom: 5 }}>
      <span style={{ fontSize: 13, fontWeight: 900, color: '#000', background: 'var(--mc-cyan)', borderRadius: 999, width: 22, height: 22, display: 'inline-grid', placeItems: 'center' }}>{n}</span>
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 900, color: 'var(--mc-text-1)' }}>{title}</h2>
      <span style={{ fontSize: 14, color: 'var(--mc-text-4)' }}>{sub}</span>
    </div>
  );
}
const Empty = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)', padding: '4px 0' }}>{children}</div>;
const Loading = ({ what }: { what: string }) => <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)', padding: '4px 0' }}>Reading {what}…</div>;
function Line({ left, right, sub, color, href }: { left: ReactNode; right?: ReactNode; sub?: ReactNode; color?: string; href?: string }) {
  const body = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 10px', padding: '6px 0', borderTop: '1px solid var(--mc-border-1)', alignItems: 'baseline' }}>
      {/* zzz1447 — on a phone the figures go under the name; before, the name was cut to "…" */}
      <div style={{ flex: '1 1 190px', fontSize: 15, fontWeight: 800, color: color || 'var(--mc-text-1)', minWidth: 0, overflowWrap: 'anywhere' }}>{left}</div>
      <div style={{ marginLeft: 'auto', maxWidth: '100%', fontSize: 14.5, fontWeight: 800, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{right}</div>
      {sub ? <div style={{ flex: '1 1 100%', fontSize: 14, color: 'var(--mc-text-3)', marginTop: 1, lineHeight: 1.35 }}>{sub}</div> : null}
    </div>
  );
  return href ? <NavLink href={href} style={{ textDecoration: 'none', display: 'block' }}>{body}</NavLink> : body;
}
// zzz1370 — extended names are left out; the rule is stated and one click shows them
function ExtNote({ n, on, set }: { n: number; on: boolean; set: (v: boolean) => void }) {
  return (
    <span style={{ display: 'block', marginTop: 3 }}>
      Extended names left out: {EXTENDED_RULE}.{' '}
      {n > 0 || on ? (
        <button type="button" onClick={() => set(!on)} style={{ border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '1px 9px', fontSize: 14, fontWeight: 700, cursor: 'pointer', background: on ? 'var(--mc-warn)' : 'transparent', color: on ? '#000' : 'var(--mc-text-2)' }}>
          {on ? 'Hide extended names' : `${n} hidden · show`}
        </button>
      ) : <span>None hidden now.</span>}
    </span>
  );
}
const LIQUID_FUND_RE = /LIQUID|OVERNIGHT|MONEYMARKET|MONEYMKT|^GILT|^LIQ/i;   // same as tradebook isCashFund
const Flag = ({ m }: { m: Mk }) => <span title={m === 'IN' ? 'India' : 'USA'} style={{ fontSize: 13.5 }}>{m === 'IN' ? '🇮🇳' : '🇺🇸'}</span>;

const REGIME_COLOR: Record<string, string> = { BULL: 'var(--mc-bullish)', RECOVERY: 'var(--mc-cyan)', PULLBACK: 'var(--mc-cyan)', CORRECTION: 'var(--mc-warn)', BEAR: 'var(--mc-bearish)' };
const REGIME_PLAIN: Record<string, string> = {
  BULL: 'Uptrend. Buy good setups at normal size.',
  RECOVERY: 'Recovering. Start small and add as it confirms.',
  PULLBACK: 'Pullback in an uptrend. Buy only support entries.',
  CORRECTION: 'Correction. Half size, only the strongest names.',
  BEAR: 'Downtrend. Protect capital; no new buys.',
};
function gradeSummary(g: any) {
  return [g.revised && 'Revised', g.quarter, g.fresh ? [verdictFigures(g),g.reason].filter(Boolean).join(' · ')
    : `sales ${pct(g.revenue_yoy, 0)} · profit ${pct(g.pat_yoy, 0)}`,
    g.tier && g.composite_score != null && `score ${g.composite_score}`].filter(Boolean).join(' · ');
}
const TIER_COLOR: Record<string, string> = { BLOCKBUSTER: '#F59E0B', STRONG: 'var(--mc-bullish)', MIXED: 'var(--mc-warn)', AVOID: 'var(--mc-bearish)' };

// ── the page block ─────────────────────────────────────────────────────────
const MK_KEY = 'mc:home:market:v1';
const toolsOfBase = (r: any, cx?: Map<string, string[]>): string[] => {
  const t = Array.from(new Set<string>((r.hubs || []).filter(Boolean)));
  // zzz1372 — a name in 2+ Concall Intelligence streams counts as one more tool (owner: merge convergence into Multiple tools)
  if (cx && r.market === 'IN' && cx.has(String(r.ticker).toUpperCase())) t.push('Concall streams');
  return t;
};

const SNAP_KEY = 'mc:home:last-visit:v1';
const EXIT_WORDS: Record<ActKind, string> = { SELL_NEW: 'New sell signal', SELL_OPEN: 'Open sell signal', WARN: 'Sell-rule warning', DUE: 'Results due', RESULT: 'New result', REASON: 'Why you own it' };

export default function MorningBrief({ afterBook,research }: { afterBook?: ReactNode; research?:(room:HomeRoom)=>ReactNode } = {}) {
  const [view,setView]=useState(()=>homeLocation(''));
  const {section,room}=view;
  useEffect(()=>{
    const sync=()=>{
      const v=homeLocation(location.hash);
      setView(v);
      if(location.hash.startsWith('#home-'))requestAnimationFrame(()=>{
        const el=document.getElementById(location.hash.slice(1))??document.getElementById('home-sections');
        el?.scrollIntoView({block:'start'});
      });
    };
    sync();
    window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[]);
  // zzz1407 — sources that could not be read: Home never says "nothing urgent" over a gap
  const [gates, setGates] = useState<Record<string, Gate>>({});
  const gate = useCallback((source: string, ok: boolean, detail = '') => setGates((g) => ({ ...g, [source]: { source, ok, detail } })), []);
  const [pxAt, setPxAt] = useState<{ IN: number | null; US: number | null }>({ IN: null, US: null });
  const [usDropped, setUsDropped] = useState<string[]>([]);
  const [fx, setFx] = useState<{ eurUsd: number; usdInr: number; live: boolean; asOf: string | null } | null | undefined>(undefined);
  const [usResults, setUsResults] = useState<any[] | null>(null);
  // holdings whose reason has a newly broken rule. Judged here with the reasons of this browser, so "Seen, I keep it" counts at once.
  const [bookRead,setBookRead]=useState(0);
  const [reasons, setReasons] = useState<ThesisAlert[] | null>(null);
  useEffect(() => {
    let off = false;
    void fetch('/api/v1/portfolio/thesis-check', { cache: 'no-store', signal: AbortSignal.timeout(40_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j: ThesisBook | null) => {
      if (off) return;
      const own = readTheses();
      setReasons(j?.ok ? alertsOf(j.rows.map(({ h, auto }) => ({ h, e: own[thesisKey(h.m, h.t)] ?? auto }))) : []);
      gate('Reasons', !!j?.ok && !j.failed.length, j?.ok ? `why you own it: ${j.failed.join(', ')} not read` : 'why you own each holding could not be checked');
    });
    return () => { off = true; };
  }, [gate,bookRead]);
  const [since0, setSince0] = useState<{ at: string; changes: Change[] } | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [held, setHeld] = useState<Held[] | null>(null);
  const [px, setPx] = useState<Map<string, Px> | null>(null);   // key `${m}:${sym}`
  const [intel, setIntel] = useState<any | null | undefined>(undefined);
  const [regimeFallback, setRegimeFallback] = useState<any | null>(null);
  // zzz1370c — live index day change / VIX / breadth for the market cards (the ranking's copy is from its last build, hours old)
  const [panel, setPanel] = useState<Record<string, any>>({});
  const [exits, setExits] = useState<Array<{ h: Held; r: any }> | null>(null);
  const [grades, setGrades] = useState<any[] | null>(null);
  const [soon, setSoon] = useState<Array<{ sym: string; m: Mk; days: number; name?: string; when?: string; held: boolean }> | null>(null);
  const [beats, setBeats] = useState<Array<{ m: Mk; e: any; held: boolean }> | null>(null);
  // zzz1370 — price vs its averages for the names shown (extended names are hidden), and cash per market
  const [tech, setTech] = useState<Map<string, any>>(new Map());
  const [showExt, setShowExt] = useState(false);
  const [cash, setCash] = useState<{ IN: number | null; US: { usd: number; other: Array<[string, number]>; eur?: { eur: number; rate: number } | null } | null }>({ IN: null, US: null });
  // zzz1364: India / USA / Both for the whole page (default Both, remembered).
  const [mk, setMk] = useState<'BOTH' | 'IN' | 'US'>('BOTH');
  const [tool, setTool] = useState<string>('ALL');
  useEffect(() => {
    const onFilings = () => {
      if (location.hash !== '#recent-earnings') return;
      setMk('IN');
      requestAnimationFrame(() => document.getElementById('recent-earnings')?.scrollIntoView());
    };
    onFilings();
    window.addEventListener('hashchange', onFilings);
    return () => window.removeEventListener('hashchange', onFilings);
  }, []);
  useEffect(() => { try { if(location.hash==='#recent-earnings')return; const v = localStorage.getItem(MK_KEY); if (v === 'IN' || v === 'US' || v === 'BOTH') setMk(v); } catch {} }, []);
  useEffect(() => { const h = (e: Event) => { const v = (e as CustomEvent).detail; if (v === 'IN' || v === 'US' || v === 'BOTH') pickMk(v); }; window.addEventListener('mc:home:market', h); return () => window.removeEventListener('mc:home:market', h); }, []);   // zzz1482: “home india” typed in the search
  const pickMk = (v: 'BOTH' | 'IN' | 'US') => { setMk(v); setTool('ALL'); try { localStorage.setItem(MK_KEY, v); } catch {} };
  const show = (m: Mk) => mk === 'BOTH' || mk === m;

  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  const [completeRead,setCompleteRead]=useState({IN:false,US:false});
  useEffect(()=>{
    const update=()=>setBookRead(n=>n+1);
    const changed=()=>{setHeld(null);setExits(null);update()};
    const stop=pollWhenVisible(update,900_000,{runImmediately:false});
    window.addEventListener('online',update);
    const keys = new Set(['mc_portfolio_holdings','mc_portfolio_cash_positions_v1']);
    const storage = (e: StorageEvent) => { if (!e.key || keys.has(e.key)) changed(); };
    const restored = (e: Event) => {
      if ((e as CustomEvent).detail?.keys?.some((key: string) => keys.has(key))) update();
    };
    window.addEventListener('storage',storage);
    window.addEventListener('mc:vault:restored',restored);
    window.addEventListener('mc:portfolio:updated',changed);
    return ()=>{
      stop();
      window.removeEventListener('online',update);
      window.removeEventListener('storage',storage);
      window.removeEventListener('mc:vault:restored',restored);
      window.removeEventListener('mc:portfolio:updated',changed);
    };
  },[]);
  useEffect(() => {
    let alive = true; let stopPoll: () => void = () => {};

    // ── intelligence (regimes, entries, catalysts) ──
    fetch('/api/v1/intelligence', { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { if (alive) setIntel(j?.last || null); });
    fetch('/api/v1/options-ideas?panel=1', { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { if (alive && Array.isArray(j?.panel)) setPanel(Object.fromEntries(j.panel.map((p: any) => [p.market, p]))); });
    fetch('/api/market/regime', { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { if (alive) setRegimeFallback(j); if (j?.india && j?.usa) window.dispatchEvent(new CustomEvent(REGIME_EVENT, { detail: j })); });
    void fetch('/api/v1/fx', { signal: AbortSignal.timeout(12_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { if (alive) setFx(j && typeof j.eurUsd === 'number' && typeof j.usdInr === 'number' && (j.live || j.asOf) ? { eurUsd: j.eurUsd, usdInr: j.usdInr, live: !!j.live, asOf: j.asOf ?? null } : null); });
    (async () => {
      const [in0,us0] = await Promise.all([readIndia(),readUs()]);
      const india = in0 ?? [], us = us0 ?? [];
      if (!alive) return;
      gate('India book', in0 != null, 'your saved India holdings could not be read');
      setUsDropped(usDroppedNow());
      gate('US book', us0 != null, 'your US holdings could not be read');
      const c = usCashNow();
      if (c) {
        const other = Object.entries(c).filter(([k, v]) => k !== 'USD' && k !== 'BASE' && Number(v)) as Array<[string, number]>;
        // zzz1370b — euro cash (IBKR accounts in EUR) counted in dollars at today's rate; other currencies listed apart
        const eurUsd = other.some(([k]) => k === 'EUR') ? await fetch('/api/v1/fx', { signal: AbortSignal.timeout(8_000) }).then((r) => (r.ok ? r.json() : null)).then((j) => (typeof j?.eurUsd === 'number' ? j.eurUsd : null)).catch(() => null) : null;
        const eur = other.find(([k]) => k === 'EUR')?.[1] ?? 0;
        const usd = (Number(c.USD) || 0) + (eurUsd != null ? eur * eurUsd : 0);
        if(!alive)return;
        setCash((x) => ({ ...x, US: { usd, other: eurUsd != null ? other.filter(([k]) => k !== 'EUR') : other, eur: eurUsd != null && eur ? { eur, rate: eurUsd } : null } }));
      }
      const all = [...india, ...us];
      if (!alive) return;
      setCompleteRead({ IN: false, US: false });
      setHeld(all);
      try {
        const inCash = readIndiaCash(); setCash((c) => ({ ...c, IN: inCash }));
      } catch { /* */ }
      const inSyms = india.map((h) => h.sym);
      const usSyms = us.map((h) => h.sym);
      // ── quotes ──
      // zzz1407 — read again every minute while a market is open (was once per visit: a page left open showed old prices under
      // "market open"). A price that cannot be read keeps its last value; `pxAt` is the last successful read.
      const wasOpen = { IN: true, US: true };   // also the first read; after a close one more read picks up the closing price
      const readPx = async () => {
        const inOpenNow = sessionOpen('IN','regular',new Date()), usOpenNow = sessionOpen('US','regular',new Date());
        const wantIn = inSyms.length > 0 && (wasOpen.IN || inOpenNow), wantUs = usSyms.length > 0 && (wasOpen.US || usOpenNow);
        wasOpen.IN = inOpenNow; wasOpen.US = usOpenNow;
        if (!wantIn && !wantUs) return;
        const [a, b] = await Promise.all([wantIn ? readQuotes('IN', inSyms) : Promise.resolve(new Map<string, Px>()), wantUs ? readQuotes('US', usSyms) : Promise.resolve(new Map<string, Px>())]);
        if (!alive) return;
        const at = Date.now();
        const completeIn=completeQuotes(inSyms,a),completeUs=completeQuotes(usSyms,b);
        if(wantIn)gate('India prices',completeIn,'some India quotes are missing or retained');
        if(wantUs)gate('US prices',completeUs,'some US quotes are missing or retained');
        setCompleteRead(p=>({IN:wantIn?completeIn:p.IN,US:wantUs?completeUs:p.US}));
        setPxAt((o) => ({ IN: a.size && completeIn ? at : o.IN, US: b.size && completeUs ? at : o.US }));
        setPx((old) => { const m = new Map<string, Px>(old || []); for (const [k, v] of a) m.set(`IN:${k}`, v); for (const [k, v] of b) m.set(`US:${k}`, v); return m; });
      };
      void readPx();
      stopPoll = pollWhenVisible(() => { void readPx(); }, 60_000);
      // ── US holdings: latest graded result (was India only) ──
      if (!usSyms.length) setUsResults([]); else void fetch(`/api/v1/portfolio/home-risk?usResults=${encodeURIComponent(usSyms.join(','))}`, { signal: AbortSignal.timeout(40_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((j) => { if (!alive) return; gate('US results', !!j?.ok, 'results of your US holdings could not be read');
          setUsResults(Object.entries<any>(j?.results || {}).filter(([, x]) => x?.d && (dayDiff(x.d, 'US') ?? -99) >= -7).map(([t, x]) => ({ ticker: t, m: 'US', filing_date: x.d, quarter: x.q, tier: x.g, revenue_yoy: x.s, pat_yoy: x.p, composite_score: x.sc }))
            .sort((x, y) => String(y.filing_date).localeCompare(String(x.filing_date)))); });
      // ── holdings that reported in the last week (India grades) ──
      void (inSyms.length ? fetch(`/api/v1/portfolio/earnings-grades?scan=0&tickers=${encodeURIComponent(inSyms.join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null))
        .then((j) => {
          if (!alive) return;
          if (inSyms.length) gate('India results', !!j?.results && !(Number(j?.unread_sessions) > 10), 'results of your India holdings could not be read');
          const rows = Object.values(j?.results || {}).filter((g: any) => g?.filing_date && (dayDiff(g.filing_date) ?? -99) >= -7) as any[];
          rows.sort((x, y) => String(y.filing_date).localeCompare(String(x.filing_date)));
          setGrades(rows);
        });
      // ── reporting in the next 10 days (holdings + quality bench) ──
      void (async () => {
        const from = new Date().toISOString().slice(0, 10);
        const to = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
        const heldIn = new Set(inSyms); const heldUs = new Set(usSyms);
        const benchIn = new Set<string>(); const benchUs = new Set<string>();
        // zzz1456 — the server's own list (same as the Conviction Beats page); this browser's copy only when it does not answer
        const [pIn, pUs] = await Promise.all([fetchPicks('IN'), fetchPicks('US')]);
        if (pIn) for (const x of pIn.rows) benchIn.add(norm(x.t)); else try { const f = { ...FILTER_DEFAULT, ...indiaPresetFilters() }; for (const b of getConvictionList()) { try { if (passesConvictionFilter(b, f)) benchIn.add(norm(b.ticker)); } catch { /* */ } } } catch { /* */ }
        if (pUs) for (const x of pUs.rows) benchUs.add(norm(x.t)); else try { const f = usPresetFilters(); for (const b of getUsConvictionList()) { try { if (passesUsConvictionFilter(b, f)) benchUs.add(norm(b.ticker)); } catch { /* */ } } } catch { /* */ }
        const [ci, cu] = await Promise.all([
          (async () => { for (let k = 0; k < 2; k++) { const r = await fetch(`/api/v1/earnings/calendar?from=${from}&to=${to}`, { cache: 'no-store', signal: AbortSignal.timeout(k ? 30_000 : 15_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null); if (r) return r; } return null; })(),   // a crowded page load can hold the first call back
          (async () => { for (let k = 0; k < 2; k++) { const r = await fetch(`/api/v1/earnings/calendar-us?from=${from}&to=${to}`, { signal: AbortSignal.timeout(k ? 30_000 : 15_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null); if (r) return r; } return null; })(),
        ]);
        if (alive) { if (inSyms.length) gate('India calendar', !!ci?.by_date, 'the India results calendar could not be read'); if (usSyms.length) gate('US calendar', !!cu?.days, 'the US results calendar could not be read'); }
        const out: Array<{ sym: string; m: Mk; days: number; name?: string; when?: string; held: boolean }> = [];
        const seen = new Set<string>();
        for (const [d, items] of Object.entries(ci?.by_date || {})) {
          const days = dayDiff(d); if (days == null || days < 0) continue;
          for (const it of (items as any[]) || []) {
            const t = norm(it?.symbol || it?.ticker); if (!t || seen.has(`IN:${t}`)) continue;
            if (!heldIn.has(t) && !benchIn.has(t)) continue;
            seen.add(`IN:${t}`); out.push({ sym: t, m: 'IN', days, name: it.company !== t ? it.company : undefined, held: heldIn.has(t) });
          }
        }
        for (const day of cu?.days || []) {
          const days = day?.date ? dayDiff(day.date, 'US') : null; if (days == null || days < 0 || day.weekend) continue;
          for (const it of [...(day.expected || []), ...(day.entries || [])]) {
            const t = norm(it?.ticker); if (!t || seen.has(`US:${t}`)) continue;
            if (!heldUs.has(t) && !benchUs.has(t)) continue;
            seen.add(`US:${t}`);
            out.push({ sym: t, m: 'US', days, name: it.company, held: heldUs.has(t), when: it.time === 'after-hours' ? 'after the close' : it.time === 'pre-market' ? 'before the open' : undefined });
          }
        }
        out.sort((a, b) => a.days - b.days || Number(b.held) - Number(a.held));
        if (alive) setSoon(out);
        // ── new STRONG / BLOCKBUSTER results that pass the preset (last 3 trading days ≈ 5 calendar days) ──
        const nb: Array<{ m: Mk; e: any; held: boolean }> = [];
        await benchCurrent();
        try { for (const e of getConvictionList()) { const d = dayDiff(e.filing_date); if (d != null && d >= -5 && benchIn.has(norm(e.ticker)) && (e.tier === 'STRONG' || e.tier === 'BLOCKBUSTER')) nb.push({ m: 'IN', e, held: heldIn.has(norm(e.ticker)) }); } } catch { /* */ }
        try { for (const e of getUsConvictionList()) { const d = dayDiff(e.filing_date, 'US'); if (d != null && d >= -5 && benchUs.has(norm(e.ticker)) && (e.tier === 'STRONG' || e.tier === 'BLOCKBUSTER')) nb.push({ m: 'US', e, held: heldUs.has(norm(e.ticker)) }); } } catch { /* */ }
        nb.sort((a, b) => String(b.e.filing_date).localeCompare(String(a.e.filing_date)) || (b.e.composite_score ?? 0) - (a.e.composite_score ?? 0));
        if (alive) setBeats(nb);
      })();
      // ── exit rule on every holding ──
      void (async () => {
        const found: Array<{ h: Held; r: any }> = [];
        await Promise.all((['IN', 'US'] as Mk[]).map(async (m) => {
          const hs = all.filter((h) => h.market === m);
          for (let i = 0; i < hs.length; i += 60) {
            const part = hs.slice(i, i + 60);
            try {
              const j = await fetch(`/api/v1/exit-rule?market=${m}&tickers=${encodeURIComponent(part.map((h) => h.sym).join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(65_000) }).then((r) => (r.ok ? r.json() : null));
              for (const h of part) { const r = j?.results?.[h.sym]; if (r) found.push({ h, r }); }
            } catch { /* that part unread */ }
          }
        }));
        if (alive) { const seenX = new Set(found.map((x) => `${x.h.market}:${x.h.sym}`)); const lost = all.filter((h) => !seenX.has(`${h.market}:${h.sym}`)).map((h) => h.sym);
          gate('Sell rule', lost.length === 0, `sell rule not checked for ${lost.slice(0, 6).join(', ')}${lost.length > 6 ? ` +${lost.length - 6}` : ''}`); setExits(found); }
      })();
    })();
    return () => { alive = false; stopPoll(); };
  }, [bookRead]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ── book maths, per currency ──
  const book = useMemo(() => {
    if (!held) return null;
    const per: Record<Mk, { value: number; cost: number; costKnown: number; day: number; prevValue: number; n: number; compared:number; priced: number; moves: Array<{ sym: string; chg: number; dayAmt: number; name?: string }> }> = {
      IN: { value: 0, cost: 0, costKnown: 0, day: 0, prevValue: 0, n: 0, compared:0, priced: 0, moves: [] },
      US: { value: 0, cost: 0, costKnown: 0, day: 0, prevValue: 0, n: 0, compared:0, priced: 0, moves: [] },
    };
    for (const h of held) {
      const b = per[h.market]; b.n++;
      const q = px?.get(`${h.market}:${h.sym}`);
      if (!q) continue;
      b.priced++;
      const v = q.price * h.qty;
      b.value += v;
      if (h.cost != null) { b.cost += h.cost * h.qty; b.costKnown += v; }
      const prev = prevOf(q);
      if (prev != null) { b.compared++; b.prevValue += prev * h.qty; b.day += (q.price - prev) * h.qty; }
      if (q.chg != null) b.moves.push({ sym: h.sym, chg: q.chg, dayAmt: prev != null ? (q.price - prev) * h.qty : 0, name: q.name });
    }
    return per;
  }, [held, px]);

  // zzz1407 — every priced holding in euros (the owner's currency), for the EUR bar, the order of actions and the risk read
  const eurPos = useMemo<EurPos[] | null>(() => {
    if (!held || !px || !fx) return null;
    return eurPositions(held, px, fx);
  }, [held, px, fx]);
  const eurOf = useMemo(() => new Map((eurPos || []).map((x) => [`${x.market}:${x.sym}`, x.valueEur])), [eurPos]);
  const cashEur = fx ? { US: cash.US ? cash.US.usd / fx.eurUsd : 0, IN: cash.IN ? cash.IN / (fx.eurUsd * fx.usdInr) : 0 } : { US: 0, IN: 0 };

  const regimes = intel?.regimes || null;
  const regimeOf = (m: Mk) => {
    return currentRegime(regimeFallback?.[m === 'IN' ? 'india' : 'usa'], regimes?.[m], m === 'IN' ? 'Nifty 50' : 'S&P 500');
  };

  const heldSet = useMemo(() => new Set((held || []).map((h) => `${h.market}:${h.sym}`)), [held]);
  const [concallX, setConcallX] = useState<Map<string, string[]>>(new Map());
  // zzz1416 — independent kinds of evidence (one per original source), not the number of tabs that saw the same thing
  const srcOf = useCallback((r: any) => independentSources(r.evidence, r.families, r.market === 'IN' && concallX.has(String(r.ticker).toUpperCase())), [concallX]);
  const decisions = useDecisions(held);
  const toolsOf = useCallback((r: any) => toolsOfBase(r, concallX), [concallX]);
  const rows: any[] = intel?.rows || [];
  const isHeldRow = (r: any) => heldSet.has(`${r.market}:${r.ticker}`);
  useEffect(() => {
    if (!rows.length) return;
    let alive = true;
    for (const m of ['IN', 'US'] as Mk[]) {
      const ts = [...new Set(rows.filter((r) => r.market === m && (r.list === 'READY' || r.list === 'WATCH')).map((r) => String(r.ticker)))].slice(0, 500);
      if (!ts.length) continue;
      fetch(`/api/v1/stock-screener?market=${m}&tickers=${encodeURIComponent(ts.join(','))}`, { signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((j) => { if (!alive || !Array.isArray(j?.rows)) return; setTech((old) => { const n = new Map(old); for (const x of j.rows) n.set(`${m}:${String(x.t).toUpperCase()}`, x); return n; }); });
    }
    return () => { alive = false; };
  }, [rows]);
  const extOf = (r: any): string | null => {
    const t = tech.get(`${r.market}:${String(r.ticker).toUpperCase()}`);
    if (!t) return null;
    return extendedReason({ px: t.px ?? r.px, ema21: t.ema21, sma50: t.sma50, atrP: t.atrP, trigger: r.entry?.trigger });
  };
  const atEntryAll = useMemo(() => rows.filter((r) => show(r.market) && r.list === 'READY' && r.entry && !/wait/i.test(r.entry.kind || '') && (r.entry.riskPct ?? 99) <= 12 && !(r.vetoes || []).length)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0)), [rows, mk, heldSet]);
  const atEntry = useMemo(() => (showExt ? atEntryAll : atEntryAll.filter((r) => isHeldRow(r) || !extOf(r))), [atEntryAll, tech, showExt]);   // eslint-disable-line react-hooks/exhaustive-deps
  const extHiddenEntries = useMemo(() => atEntryAll.filter((r) => !isHeldRow(r) && extOf(r)), [atEntryAll, tech]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Names you do NOT own, at an entry, with the tools that flagged them.
  const newEntries = useMemo(() => atEntry.filter((r) => !isHeldRow(r)), [atEntry]);
  const heldEntries = useMemo(() => atEntry.filter((r) => isHeldRow(r)).slice(0, 8), [atEntry]);
  const toolCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of newEntries) for (const t of toolsOf(r)) c.set(t, (c.get(t) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [newEntries, toolsOf]);
  // zzz1416 — "3+ kinds of evidence" (was: 4+ tools, which counted one price chart several times)
  const multiMin = 3;
  const multiCount = useMemo(() => newEntries.filter((r) => srcOf(r).length >= multiMin).length, [newEntries, srcOf]);
  const entries = useMemo(() => {
    if (tool === 'MULTI') return newEntries.filter((r) => srcOf(r).length >= multiMin)
      .sort((a, b) => srcOf(b).length - srcOf(a).length || (b.score ?? 0) - (a.score ?? 0)).slice(0, 10);
    return newEntries.filter((r) => tool === 'ALL' || toolsOf(r).includes(tool)).slice(0, 10);
  }, [newEntries, tool, toolsOf, srcOf]);
  // zzz1367 — names at an entry AND clean names still waiting for one (no vetoes); never names you own.
  const catPool = useMemo(() => rows.filter((r) => show(r.market) && !isHeldRow(r)
    && (r.list === 'READY' || (r.list === 'WATCH' && !(r.vetoes || []).length))), [rows, mk, heldSet]);   // eslint-disable-line react-hooks/exhaustive-deps
  const catExtHidden = useMemo(() => catPool.filter((r) => extOf(r)).length, [catPool, tech]);   // eslint-disable-line react-hooks/exhaustive-deps
  const catalysts = useMemo(() => pickDiverseCatalysts(showExt ? catPool : catPool.filter((r) => !extOf(r)), 8, 2), [catPool, tech, showExt]);   // eslint-disable-line react-hooks/exhaustive-deps
  // the share's move since the catalyst's day (free daily prices, same source as Transformational Gainers "Since added")
  const since = useSince(catalysts.filter(r => r.cat.ev.date).map(r =>
    `${r.market}:${r.ticker}:${String(r.cat.ev.date).slice(0, 10)}`));
  const intelAgeH = intel?.at && now ? (now.getTime() - Date.parse(intel.at)) / 3_600_000 : null;
  const exitsShown = useMemo(() => (exits || []).filter((x) => show(x.h.market) && heldSet.has(x.h.market+":"+x.h.sym)), [exits, mk, heldSet]);
  const exitAlerts = useMemo(() => exitsShown.filter((x) => ['EXIT', 'TOUCHED', 'COUNTING'].includes(x.r.status))
    .sort((a, b) => ['EXIT', 'TOUCHED', 'COUNTING'].indexOf(a.r.status) - ['EXIT', 'TOUCHED', 'COUNTING'].indexOf(b.r.status)), [exitsShown]);
  // zzz1398 — flat holdings: multi-year breakout / base near the top / sinking in the range (rule + history in lib/dead-money)
  const deadList = useMemo(() => exitsShown.filter((x) => x.r.dead?.tier)
    .sort((a, b) => DM_ORDER[a.r.dead.tier] - DM_ORDER[b.r.dead.tier]), [exitsShown]);
  const deadChecked = useMemo(() => exitsShown.filter((x) => x.r.dead?.checked).length, [exitsShown]);
  const flatMiddle = useMemo(() => exitsShown.filter((x) => x.r.dead?.flat && !x.r.dead?.tier).length, [exitsShown]);
  // zzz1407 — new signals first, then warnings, then old open ones; the bigger holding first inside each
  const sellRows = useMemo(() => orderActions(exitAlerts.map((x) => ({ ...x, act: sellKind(x.r.status, x.r.sessionsSinceExit) ?? ('WARN' as ActKind), eur: eurOf.get(`${x.h.market}:${x.h.sym}`) ?? null }))), [exitAlerts, eurOf]);
  const nearExit = useMemo(() => exitsShown.filter((x) => x.r.status === 'ARMED' && x.r.levelPct != null && x.r.levelPct <= 3).sort((a, b) => a.r.levelPct - b.r.levelPct), [exitsShown]);

  const mineOf = useMyNames(heldSet);
  const newsShow = useCallback((m: Mk) => show(m), [mk]);   // eslint-disable-line react-hooks/exhaustive-deps
  const entryOf = useCallback((t: string): string | null => {
    const r = rows.find((x) => x.market === 'IN' && x.ticker === t && x.list === 'READY' && x.entry && !/wait/i.test(x.entry.kind || ''));
    return r ? `${r.entry.kind}${r.entry.riskPct != null ? `, stop ${Number(r.entry.riskPct).toFixed(1)}% below` : ''}` : null;
  }, [rows]);
  const berlin = now ? now.toLocaleString('en-GB', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const ist = now ? now.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '';
  const ny = now ? now.toLocaleString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }) : '';
  const hour = now ? Number(now.toLocaleString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false })) : 9;
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const inOpen = now ? sessionOpen('IN','regular',now) : false;
  const usOpen = now ? sessionOpen('US','regular',now) : false;
  const mkOrder: Mk[] = usOpen && !inOpen ? ['US', 'IN'] : ['IN', 'US'];   // zzz1485 — the market that trades now comes first

  // Read new filings independently of the book, calendar and price filters.
  const recent = useRecentEarnings(show('IN') && now !== null);
  const filed = useMemo(() => new Map(recent.data?.rows.map(r => [r.ticker, r])), [recent.data]);
  const gradesShown = useMemo(() => {
    const india = (grades || []).filter(g => !filed.has(norm(g.ticker)));
    for (const r of filed.values()) {
      if (heldSet.has('IN:' + r.ticker)) india.push({ ...r, m: 'IN', fresh: true });
    }
    return [...(mk !== 'US' ? india : []), ...(mk !== 'IN' ? usResults || [] : [])]
      .sort((x, y) => String(y.filing_date).localeCompare(String(x.filing_date)));
  }, [grades, usResults, mk, heldSet, filed]);
  const soonShown = useMemo(() => (soon || []).filter(s => (mk === 'BOTH' || mk === s.m)
    && !(s.m === 'IN' && s.days === 0 && recent.data && !filed.get(s.sym)?.revised && filed.get(s.sym)?.filing_date === recent.data.today)), [soon, mk, filed, recent.data]);
  const soonHeld = useMemo(() => soonShown.filter((s) => s.held), [soonShown]);
  const soonBench = soonShown.filter((s) => !s.held);
  const beatsShown = (beats || []).filter(({ m, e }) => {
    const latest = m === 'IN' && filed.get(norm(e.ticker));
    return show(m) && (!latest || (latest.tier === e.tier && latest.filing_date === e.filing_date && latest.conviction !== false));
  });
  // zzz1416 — the three idea cards as one list (each company once); the cards stay one click away
  const [expandedFeeds,setExpandedFeeds] = useState(false);
  const shortlist = useMemo(() => dailyShortlist(intel, {
    scope: mk, now, held: held ? heldSet : null, tech, latest: filed, calls: concallX,
    unavailable: (mk !== 'US' && gates['India book']?.ok === false) ||
      (mk !== 'IN' && (gates['US book']?.ok === false || usDropped.length > 0)),
    partial: mk !== 'US' && (recent.failed || !recent.data?.feedOk),
  }), [intel,mk,now,held,heldSet,tech,filed,concallX,gates,usDropped,recent.failed,recent.data]);
  const [ideasView, setIdeasView] = useState<'one' | 'cards'>('one');
  useEffect(() => { try { if (localStorage.getItem('mc:home:ideas-view:v1') === 'cards') setIdeasView('cards'); } catch { /* */ } }, []);
  const pickIdeas = (v: 'one' | 'cards') => { setIdeasView(v); try { localStorage.setItem('mc:home:ideas-view:v1', v); } catch { /* */ } };
  const ideas = useMemo<Idea[]>(() => {
    const dt = (d: any) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : null);
    const base = (r: any) => ({ m: r.market as Mk, sym: String(r.ticker), company: r.company, score: r.score ?? null, sources: srcOf(r), warn: (r.warnings || [])[0] ?? null });
    const at = (r: any) => (r.list === 'READY' && r.entry && !/wait/i.test(r.entry.kind || '') && (r.entry.riskPct ?? 99) <= 12 && !(r.vetoes || []).length ? { entry: String(r.entry.kind || 'support'), entryRisk: r.entry.riskPct != null ? Number(r.entry.riskPct) : null } : {});
    const cat = catalysts.map((r: any): Idea => { const c = r.cat, k = c.ev.date ? `${r.market}:${r.ticker}:${String(c.ev.date).slice(0, 10)}` : ''; return { ...base(r), ...at(r), line: c.line, tag: CAT_LABEL[c.type as CatType], size: c.size?.text ?? null, when: dt(c.ev.date), since: k ? since[k]?.pct ?? null : null, kinds: ['catalyst'] }; });
    const ent = newEntries.map((r: any): Idea => { const e = (r.evidence || []).find((x: any) => ['EARNINGS', 'GUIDANCE', 'EVENT', 'RADAR'].includes(x.family)); return { ...base(r), ...at(r), line: e?.line ?? null, when: dt(e?.date), kinds: ['entry'] }; });
    const row = new Map(rows.map((r) => [`${r.market}:${r.ticker}`, r]));
    const bt = beatsShown.filter((b) => !b.held).map(({ m, e }): Idea => { const r = row.get(`${m}:${e.ticker}`); return { m, sym: String(e.ticker), company: e.company, score: r?.score ?? null, sources: r ? srcOf(r) : ['COMPANY'], ...(r ? at(r) : {}), line: `${e.quarter || ''} sales ${pct(e.sales_yoy_pct, 0)}, profit ${pct(e.net_profit_yoy_pct, 0)}`, tag: e.tier, when: dt(e.filing_date), warn: (e.caveat_tags || [])[0] ?? null, kinds: ['beat'] }; });
    // an extended name stays out here too, whichever list it came from
    return mergeIdeas([...cat, ...ent, ...bt].filter((x) => { const r = row.get(`${x.m}:${x.sym}`); return showExt || !r || !extOf(r); }));
  }, [catalysts, newEntries, beats, mk, since, srcOf, rows, tech, showExt, filed]);   // eslint-disable-line react-hooks/exhaustive-deps

  // zzz1381 — the "N things need you today" count is THIS list (owner: clicking the count must show exactly those N things)
  // zzz1407 — new signals first, then by euros at stake; a sell signal older than 3 sessions is listed apart with the cost of waiting
  const allActions = useMemo(() => {
    const out: Array<{ act: ActKind; eur: number | null; key: string; kind: string; m: Mk; sym: string; head: string; right: string; color: string; sub: string; href: string }> = [];
    for (const { h, r } of exitAlerts) {
      const act = sellKind(r.status, r.sessionsSinceExit); if (!act) continue;
      const x = exitHomeLine(r as any, (v) => money(h.market, v));
      const live = px?.get(`${h.market}:${h.sym}`)?.price ?? r.close;
      const w = r.status === 'EXIT' ? costOfWaiting(h.qty, r.exit?.price, live) : null;
      out.push({ act, eur: eurOf.get(`${h.market}:${h.sym}`) ?? null, key: `x-${h.market}:${h.sym}`, kind: EXIT_WORDS[act], m: h.market, sym: h.sym, head: act === 'SELL_OPEN' ? `${r.sessionsSinceExit} sessions ago` : x.head, right: x.right,
        color: r.status === 'EXIT' ? 'var(--mc-bearish)' : 'var(--mc-warn)',
        sub: `${x.sub}${w && Math.abs(w.pct) >= 0.5 ? ` · holding on since the signal: ${w.amount < 0 ? 'cost' : 'gained'} ${money(h.market, Math.abs(w.amount))} (${pct(w.pct)})` : ''}`, href: `/command-center?symbol=${encodeURIComponent(h.sym)}&market=${h.market}` });
    }
    for (const a of (reasons || []).filter((x) => show(x.m) && heldSet.has(x.m+':'+x.t))) out.push({ act: 'REASON', eur: eurOf.get(`${a.m}:${a.t}`) ?? a.eur, key: `w-${a.m}:${a.t}`, kind: EXIT_WORDS.REASON, m: a.m, sym: a.t, head: a.n, right: a.state === 'broken' ? 'reason broken' : 'one rule broken',
      color: a.state === 'broken' ? 'var(--mc-bearish)' : 'var(--mc-warn)', sub: `${a.lines.join(' · ')}${a.own ? '' : ' · automatic reason, not your words'}`, href: `/journal?view=thesis&open=${encodeURIComponent(thesisKey(a.m, a.t))}` });
    for (const g of gradesShown as any[]) {
      const m: Mk = g.m === 'US' ? 'US' : 'IN';
      const d = dayDiff(g.filing_date, m) ?? -9;
      if (d < -3) continue;
      out.push({ act: 'RESULT', eur: eurOf.get(`${m}:${norm(g.ticker)}`) ?? null, key: `g-${m}:${g.ticker}`, kind: g.revised ? 'Revised result' : EXIT_WORDS.RESULT, m, sym: g.ticker, head: `${g.revised ? 'revised' : 'reported'} ${whenText(d)}`, right: g.tier || 'Awaiting grade',
        color: TIER_COLOR[g.tier] || 'var(--mc-text-2)', sub: `${gradeSummary(g)} — read the result and check your thesis`,
        href: g.fresh ? verdictHref(g) : `${m === 'US' ? '/us-earnings-opportunities' : '/earnings-opportunities'}?d=${g.filing_date}` });
    }
    for (const s0 of soonHeld) {
      if (s0.days > 2) continue;
      out.push({ act: 'DUE', eur: eurOf.get(`${s0.m}:${s0.sym}`) ?? null, key: `s-${s0.m}:${s0.sym}`, kind: EXIT_WORDS.DUE, m: s0.m, sym: s0.sym, head: `${s0.m === 'IN' ? 'files results' : 'reports'} ${whenText(s0.days)}${s0.when ? ` ${s0.when}` : ''}`,
        right: 'you own this', color: 'var(--mc-cyan)', sub: `${s0.name || ''} — decide before the result whether to hold through it`.replace(/^ — /, ''),
        href: s0.m === 'US' ? '/us-earnings-opportunities' : '/earnings-hub?tab=calendar' });
    }
    return orderActions(out);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitAlerts, gradesShown, soonHeld, eurOf, px, reasons, mk, heldSet]);
  // zzz1474 — the daily action list decides; the event list above only stands in when the server could not work it out
  const plan = useActionList();
  const planRows = useMemo(() => (plan.list ? splitRows(inScope(plan.list.rows, mk), plan.decided) : null), [plan.list, plan.decided, mk]);
  const asAction = (r: import('@/lib/action-list').ActionRow) => ({ act: (r.act === 'SELL' ? (r.old ? 'SELL_OPEN' : 'SELL_NEW') : 'WARN') as ActKind, eur: r.eur || null, key: r.id, kind: ACT_WORD[r.act], m: r.m as Mk, sym: r.t, head: r.todo, right: '', color: 'var(--mc-text-1)', sub: sentence(r.why), href: r.href });
  const actionItems = useMemo(() => (planRows ? planRows.today.map(asAction) : plan.state==='loading' ? [] : allActions.filter(x=>!x.act.startsWith('SELL') && isToday(x))), [allActions, planRows,plan.state]);
  const openSells = useMemo(() => (planRows ? planRows.old.map(asAction) : []), [planRows]);
  const gaps = useMemo(() => gateProblems(Object.values(gates)).filter((g) => mk === 'BOTH' || !/^(US|India)/.test(g.source) || g.source.startsWith(mk === 'IN' ? 'India' : 'US')), [gates, mk]);
  const actionCount = actionItems.length;
  const [actionRequest, requestActions] = useState(0);
  const openActions=()=>requestActions(n=>n+1);
  const retryBook=()=>{
    plan.again();
    setHeld(null);setExits(null);setGrades(null);setSoon(null);setReasons(null);setUsResults(null);
    setBookRead(n=>n+1);
  };
  const [exitsAll, setExitsAll] = useState(false);
  const [sellTab, setSellTab] = useState<'rule' | 'dead'>('rule');
  useEffect(() => { try { if (localStorage.getItem('mc:home:sell-tab:v1') === 'dead') setSellTab('dead'); } catch { /* ignore */ } }, []);
  const pickSellTab = (t: 'rule' | 'dead') => { setSellTab(t); try { localStorage.setItem('mc:home:sell-tab:v1', t); } catch { /* ignore */ } };
  const actionsReady = plan.state !== 'loading' && held != null && exits != null && grades != null && soon != null && usResults != null && reasons != null;
  // A verified plan can open while slower, unrelated Home feeds finish.
  const listReady=!!plan.list||actionsReady;
  const bookGap=gaps.some(g=>g.source==='India book'||g.source==='US book');
  const heldCount=(held??[]).filter(h=>show(h.market)).length;
  const incomplete=gaps.length>0||plan.state==='failed'||!!plan.list?.stale||!!plan.list?.failed.length;
  // zzz1379 — the installed Mac / phone app shows this number on its Dock / home-screen icon
  useEffect(() => { if (listReady) setDockBadge(actionCount); }, [listReady, actionCount]);
  // zzz1428 — one small record of this page (offline page, past days, glance, ⌘K answers, briefing PDF). Written only once everything
  // was asked for; a source that failed is named in it, never left out silently.
  const [risk, setRisk] = useState<HomeRisk | null>(null);
  const [actionsAt, setActionsAt] = useState<string | null>(null);
  useEffect(() => { if (actionsReady) setActionsAt(plan.list?.at ?? new Date().toISOString()); }, [actionsReady,plan.list?.at,bookRead]);
  const homeState = useMemo<HomeState | null>(() => {
    if (!actionsReady || !eurPos?.length || !fx || !held || !px || !actionsAt) return null;
    const t = bookTotals(eurPos, cashEur.IN + cashEur.US), at = new Date(Math.max(pxAt.IN ?? 0, pxAt.US ?? 0, Date.parse(actionsAt)));
    const plus = (m: Mk, n: number) => new Date(Date.parse(`${marketDate(m, at)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    return { v: 1, at: at.toISOString(), day: kasselDay(at), scope: mk, pricesAt: pxAt, fxAsOf: fx.asOf, actionsAt, total: t.total, shares: t.value, cash: cashEur.IN + cashEur.US, dayEur: t.day, dayPct: t.dayPct, gainEur: t.gain,
      badDayEur: risk?.scope === mk ? risk.badDayEur : null, bets: risk?.scope === mk ? risk.bets : null, riskTop: risk?.scope === mk ? risk.top : [],
      positions: eurPos.map((x) => { const q = px.get(`${x.market}:${x.sym}`); return { sym: x.sym, m: x.market, eur: x.valueEur, day: x.dayEur, px: q?.price ?? null, chg: q?.chg ?? null }; }),
      actions: actionItems.map((a) => ({ m: a.m, sym: a.sym, kind: a.kind, text: [a.head, a.right, a.sub].filter(Boolean).join(' · '), eur: a.eur, href: a.href })),
      openSells: openSells.map((x) => x.sym), next: soonHeld.map((x) => ({ m: x.m, sym: x.sym, date: plus(x.m, x.days), name: x.name, when: x.when })),
      unpriced: held.filter((h) => !px.get(`${h.market}:${h.sym}`)).map((h) => h.sym).concat(usDropped), gaps: gaps.map((g) => g.detail) };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionsReady, actionsAt, eurPos, cash, fx, held, px, pxAt, mk, risk, actionItems, openSells, soonHeld, gaps, usDropped]);
  const [copyAt, setCopyAt] = useState<string | null>(null);
  useEffect(() => {
    if (!homeState) return;
    const t = setTimeout(() => { void saveCopy(homeState).then((ok) => setCopyAt(ok ? homeState.at : null)).catch(() => setCopyAt(null)); }, 4000);
    return () => clearTimeout(t);
  }, [homeState]);
  // "/?show=actions" and "/?show=risk": Dock menu, notices and the glance window open the right part
  const wantShow = useSearchParams()?.get('show') ?? null;
  useEffect(() => { if (wantShow === 'actions') requestActions(n=>n+1); if(wantShow==='risk')setView(homeLocation('#home-book')); }, [wantShow]);
  // zzz1407 — "since your last visit": compared with the state saved at least 4 hours ago, so a reload does not wipe the diff
  const snapDone = useRef(false);
  useEffect(() => {
    if (snapDone.current || !exits || !(regimeFallback || regimes) || gates['Sell rule']?.ok !== true || gates['US book']?.ok !== true) return;
    snapDone.current = true;
    const cur: Snap = { at: new Date().toISOString(), valueEur: null, status: Object.fromEntries(exits.map(({ h, r }) => [`${h.market}:${h.sym}`, String(r.status)])),
      regime: Object.fromEntries((['IN', 'US'] as Mk[]).map((m) => [m, String(regimeOf(m)?.kind || '')]).filter(([, k]) => k)) };
    try {
      const saved = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null') as { base: Snap | null; last: Snap } | null;
      const roll = saved?.last && Date.now() - Date.parse(saved.last.at) > 4 * 3_600_000;
      const base = roll ? saved!.last : saved?.base ?? null;
      if (base) setSince0({ at: base.at, changes: diffSnap(base, cur) });
      localStorage.setItem(SNAP_KEY, JSON.stringify({ base, last: cur }));
    } catch { /* this visit only */ }
  }, [exits, regimeFallback, regimes, gates]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div data-testid="morning-brief" style={{ minWidth:0, gridTemplateColumns:'minmax(0,1fr)', display: 'grid', gap: 14, marginBottom: 18, fontFamily: 'Inter, "Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif', lineHeight: 1.45 }}>
      {/* ── header + market ── */}
      <section style={{ ...card, gridTemplateColumns:'minmax(0,1fr)', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 14px' }}>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 900, color: 'var(--mc-text-1)' }}>{hello}, Rishi</h1>
          <span style={{ fontSize: 14.5, color: 'var(--mc-text-3)' }}>{berlin} Kassel · {ist} India · {ny} New York</span>
          <span role="group" aria-label="Market" style={{ marginLeft: 'auto', maxWidth: '100%', display: 'inline-flex', border: '1px solid var(--mc-border-2)', borderRadius: 999, overflow: 'hidden' }}>
            {([['BOTH', '🌐 Both'], ['IN', '🇮🇳 India'], ['US', '🇺🇸 USA']] as const).map(([v, label]) => (
              <button key={v} type="button" data-testid={`home-mk-${v}`} onClick={() => pickMk(v)} aria-pressed={mk===v}
                style={{ border: 0, padding: '6px clamp(4px,1vw,12px)', fontSize: 14, minHeight: 36, fontWeight: 800, cursor: 'pointer',
                  background: mk === v ? 'var(--mc-cyan)' : 'transparent', color: mk === v ? '#000' : 'var(--mc-text-2)' }}>{label}</button>
            ))}
          </span>
        </div>
        {gaps.length ? <div role="alert" data-testid="home-gaps" style={{ fontSize: 14, color: 'var(--mc-warn)', border: '1px solid var(--mc-warn)', borderRadius: 10, padding: '6px 10px' }}>⚠ Not everything could be checked: {gaps.map((g) => g.detail).join(' · ')}. <button type="button" onClick={retryBook} style={{ border: 0, background: 'transparent', color: 'var(--mc-cyan)', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>Try again</button></div> : null}
        <TodayActions scope={mk} read={{...plan,again:retryBook}} items={actionItems} older={openSells.length}
          ready={listReady} incomplete={incomplete} request={actionRequest}>
        {!plan.list && plan.state==='failed' && actionCount ? (
          <div data-testid="home-actions-list" style={{ border: '1px solid var(--mc-warn)', borderRadius: 12, padding: '6px 12px 8px', background: 'var(--mc-bg-2, transparent)' }}>
            <div style={{ fontSize: 13, color: 'var(--mc-text-3)', margin: '4px 0 2px' }}>
              Review these updates while the action list reloads. Confirm holdings before acting.
            </div>
            {actionItems.map((a, i) => (
              <Line key={a.key} href={a.href} color={a.color}
                left={<><span style={{ color: 'var(--mc-text-3)', fontWeight: 700 }}>{i + 1}.</span> <Flag m={a.m} /> {a.sym} · <span style={{ color: a.color }}>{a.kind}</span> {a.act === 'SELL_NEW' ? null : <> — {a.head.replace(/^warning — /, '')}</>}</>}
                right={<span style={{ color: a.color }}>{a.eur != null ? <span style={{ color: 'var(--mc-text-3)', fontWeight: 700, marginRight: 8 }}>{eur(a.eur)}</span> : null}{a.right}</span>}
                sub={a.sub} />
            ))}
          </div>
        ) : null}
        </TodayActions>
        <InvestorOverview scope={mk} actions={actionItems} ready={listReady}
          incomplete={incomplete}
          ideas={shortlist.picks.map(({row,sources,risk}) => ({
            m:row.market,sym:row.ticker,score:row.score,sources,warn:risk,kinds:['catalyst']
          }))} ideaAt={shortlist.status === 'ready' ? shortlist.at : undefined} soon={soonHeld} book={book} now={now} priceAt={pxAt} complete={completeRead}
          onActions={openActions}/>
        <nav aria-label="Home sections" id="home-sections" className={focus.nav} style={{scrollMarginTop:100}}>
          {sections.map(([key,label])=><a key={key} href={'#home-'+key} aria-current={section===key?'page':undefined}>{label}</a>)}
        </nav>
        {section==='today'&&<>
        <DailyShortlist result={shortlist} />
        <details className={focus.rooms} onToggle={e=>setExpandedFeeds(e.currentTarget.open)}>
          <summary style={{cursor:'pointer',fontSize:15,fontWeight:700}}>More signals · results, moving averages, IPO VWAP and strong closes</summary>
          {expandedFeeds && <>
        {show('IN') && <RecentEarnings feed={recent} held={heldSet} watched={ticker => mineOf(ticker) === 'watch'} />}
        <EmaReclaims scope={mk} owned={(m,t)=>heldSet.has(`${m}:${norm(t)}`)}/>
        <HomeIpoReclaims scope={mk} />
        {show('IN')&&<div className={focus.links}>
          <NavLink className={focus.link} href="/command-center?market=IN&screen=hidden:crash">Hidden Strength<span>→</span></NavLink>
          <NavLink className={focus.link} href="/command-center?market=IN&screen=hidden:rising">Rising 50 EMA<span>→</span></NavLink>
          <NavLink className={focus.link} href="/command-center?market=IN&screen=hidden:guidance">Upgrades with little price reaction<span>→</span></NavLink>
        </div>}
        <StrongCloses show={show} owned={(m, t) => heldSet.has(`${m}:${norm(t)}`)} />
          </>}
        </details>
        <SinceLast changes={since0?.changes ?? null} at={since0?.at ?? null} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 10 }}>
          {mkOrder.filter(show).map((m) => {
            const r0 = regimeOf(m);
            const lp = panel[m];
            const lf = regimeFallback?.[m === 'IN' ? 'india' : 'usa'];
            const r = r0 ? { ...r0,
              indexChg: lp?.index?.chg1d ?? r0.indexChg,
              drawdownPct: lf?.drawdownPct ?? r0.drawdownPct,
              above200: lp?.breadth?.above200 ?? r0.above200,
              vix: lp?.vix?.last ?? r0.vix, vixBand: lp?.vix?.band ?? r0.vixBand } : null;
            const open = m === 'IN' ? inOpen : usOpen;
            const c = REGIME_COLOR[r?.kind] || 'var(--mc-text-4)';
            return (
              <div key={m} style={{ border: `1px solid color-mix(in srgb, ${c} 45%, var(--mc-border-2))`, borderRadius: 10, padding: '8px 10px', background: `color-mix(in srgb, ${c} 7%, transparent)` }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <Flag m={m} />
                  <b style={{ fontSize: 15.5, color: 'var(--mc-text-1)' }}>{r?.indexName || (m === 'IN' ? 'Nifty 50' : 'S&P 500')}</b>
                  <span style={{ fontSize: 14.5, fontWeight: 900, color: c }}>{r?.kind || '…'}</span>
                  <span style={{ fontSize: 13.5, color: open ? 'var(--mc-bullish)' : 'var(--mc-text-4)', fontWeight: 700 }}>{open ? '● market open' : '○ market closed'}</span>
                  {r?.indexChg != null ? <span style={{ marginLeft: 'auto', fontSize: 14.5, fontWeight: 800, color: tone(r.indexChg) }}>{pct(r.indexChg, 2)} {open ? 'today' : 'last session'}</span> : null}
                </div>
                <div style={{ fontSize: 14.5, color: 'var(--mc-text-2)', marginTop: 4 }}>{REGIME_PLAIN[r?.kind] || 'Reading the market…'}</div>
                {breadthNote(r?.kind, r?.above200) ? <div style={{ fontSize: 14, color: 'var(--mc-warn)', marginTop: 2 }}>{breadthNote(r?.kind, r?.above200)}</div> : null}
                {r ? (
                  <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 3 }}>
                    {r.drawdownPct != null ? `${Math.abs(r.drawdownPct).toFixed(1)}% under its high` : ''}
                    {r.above200 != null ? ` · ${r.above200}% of stocks above their 200-day` : ''}
                    {r.vix != null ? ` · VIX ${Number(r.vix).toFixed(1)}${r.vixBand ? ` (${r.vixBand})` : ''}` : ''}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        </>}
      </section>

      {/* ── book ── */}
      <div className={focus.section} hidden={section!=='book'}>
      <Card id="home-book"  title="Your book today" link={mk==='US'?'/us-portfolio-book':'/portfolio'} linkLabel="Portfolio →" note={book && px ? undefined : 'reading prices…'}>
        {fx !== undefined && px ? <BookRisk scope={mk} onRisk={setRisk} openRisk={wantShow === 'risk'} whole={eurPos} positions={eurPos ? eurPos.filter((x) => show(x.market)) : held?.length ? [{ sym: '', market: 'IN', valueLocal: 0, valueEur: 1, dayEur: null, costEur: null }] : null} fx={fx ?? null}
          cashEur={(show('IN') ? cashEur.IN : 0) + (show('US') ? cashEur.US : 0)} usCashEur={show('US') && fx && cash.US ? (cash.US.usd - (cash.US.eur ? cash.US.eur.eur * cash.US.eur.rate : 0)) / fx.eurUsd : 0}
          pricesAt={(['IN', 'US'] as Mk[]).filter((m) => show(m) && pxAt[m]).map((m) => `${m === 'IN' ? 'India' : 'USA'} prices read ${new Date(pxAt[m]!).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })}`).join(' · ')}
          stale={!!now && ((inOpen && show('IN') && !!pxAt.IN && now.getTime() - pxAt.IN > 5 * 60_000) || (usOpen && show('US') && !!pxAt.US && now.getTime() - pxAt.US > 5 * 60_000))}
          unpriced={(held || []).filter((h) => show(h.market) && !px.get(`${h.market}:${h.sym}`)).map((h) => h.sym).concat(show('US') ? usDropped : [])} euro={decisions?.euro ?? null} usEuro={decisions?.us?.euro ?? null} /> : null}
        {held && held.length === 0 ? <Empty>{bookGap?'Holdings unavailable. Check the connection before making a decision.':'No holdings found in this browser or the US book.'}</Empty> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 12 }}>
            {mkOrder.filter(show).map((m) => {
              const b = book?.[m];
              if (!b || b.n === 0) return null;
              const dayPct = b.prevValue > 0 ? (b.day / b.prevValue) * 100 : null;
              const gain = b.cost > 0 ? b.costKnown - b.cost : null;
              const gainPct = b.cost > 0 && gain != null ? (gain / b.cost) * 100 : null;
              const up = [...b.moves].sort((x, y) => y.chg - x.chg).slice(0, 3).filter((x) => x.chg > 0);
              const down = [...b.moves].sort((x, y) => x.chg - y.chg).slice(0, 3).filter((x) => x.chg < 0);
              const open = m === 'IN' ? inOpen : usOpen;
              return (
                <div key={m} style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <Flag m={m} /><b style={{ fontSize: 14.5, color: 'var(--mc-text-2)' }}>{m === 'IN' ? 'India' : 'USA'} · {b.n} holdings</b>
                    {b.priced < b.n ? <span style={{ fontSize: 13.5, color: 'var(--mc-text-4)' }}>{b.priced} priced</span> : null}
                    {(() => { const c = (held || []).filter((h) => h.market === m && px?.get(`${m}:${h.sym}`)?.close).length; return c ? <span style={{ fontSize: 13.5, color: 'var(--mc-text-4)' }} title="Live quote not available: the last close from our own daily data">{c} at last close</span> : null; })()}
                  </div>
                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', margin: '4px 0 6px' }}>
                    <div><div style={{ fontSize: 13, color: 'var(--mc-text-4)', fontWeight: 700 }}>VALUE</div><div style={{ fontSize: 24, fontWeight: 900, color: 'var(--mc-text-1)' }}>{px ? money(m, b.value, true) : '…'}</div></div>
                    <div><div style={{ fontSize: 13, color: 'var(--mc-text-4)', fontWeight: 700 }}>{open ? 'TODAY' : 'LAST SESSION'}</div><div style={{ fontSize: 24, fontWeight: 900, color: tone(b.day) }}>{px ? `${money(m, b.day, true)} ` : '…'}<span style={{ fontSize: 15.5 }}>{px ? pct(dayPct, 2) : ''}</span></div></div>
                    <div><div style={{ fontSize: 13, color: 'var(--mc-text-4)', fontWeight: 700 }}>GAIN ON COST</div><div style={{ fontSize: 24, fontWeight: 900, color: tone(gain) }}>{px ? `${money(m, gain, true)} ` : '…'}<span style={{ fontSize: 15.5 }}>{px ? pct(gainPct, 1) : ''}</span></div></div>
                  </div>
                  {(() => {
                    // zzz1370 — cash and its share of the whole book (holdings + cash); unpriced holdings named
                    // zzz1370c — India: liquid / overnight funds held (LIQUIDCASE …) are parked cash, already inside the value
                    const liquid = (held || []).filter((h) => h.market === m && LIQUID_FUND_RE.test(h.sym)).map((h) => ({ sym: h.sym, v: (px?.get(`${m}:${h.sym}`)?.price || 0) * h.qty })).filter((x) => x.v > 0);
                    const liquidV = liquid.reduce((a, x) => a + x.v, 0);
                    const entered = m === 'IN' ? cash.IN : cash.US ? cash.US.usd : null;
                    const c = entered != null || liquidV > 0 ? (entered || 0) + liquidV : null;
                    const other = m === 'US' ? (cash.US?.other || []).filter(([, a]) => Math.abs(a) >= 1) : [];
                    const unpriced = px ? (held || []).filter((h) => h.market === m && !px.get(`${m}:${h.sym}`)).map((h) => h.sym) : [];
                    const bookTotal = b.value + (entered || 0);
                    const cashPct = c != null && px && bookTotal > 0 ? (c / bookTotal) * 100 : null;
                    return (
                      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'baseline', margin: '0 0 8px', fontSize: 15, color: 'var(--mc-text-3)' }}>
                        {c != null ? (
                          <span>💵 Cash <b style={{ color: 'var(--mc-text-1)', fontSize: 17 }}>{money(m, c, true)}</b>
                            {cashPct != null ? <> · <b style={{ color: 'var(--mc-text-1)' }}>{cashPct.toFixed(1)}%</b> of book{px ? <> · total {money(m, bookTotal, true)}</> : null}</> : null}
                            {liquidV > 0 ? <span title="Liquid / overnight funds you hold count as cash (already inside the holdings value)"> · incl. {liquid.map((x) => `${x.sym} ${money(m, x.v, true)}`).join(', ')}{entered ? ` + ${money(m, entered, true)} entered` : ''}</span> : null}
                            {m === 'US' ? <span title="From your last IBKR statement import (Ending Cash per currency) on US Book"> · from IBKR import</span> : null}
                            {m === 'US' && cash.US?.eur ? <span title="Euro cash in the account, counted in dollars at today's rate"> · incl. EUR {cash.US.eur.eur.toLocaleString('en-US', { maximumFractionDigits: 0 })} at {cash.US.eur.rate.toFixed(3)}</span> : null}
                            {other.length ? <span title="Other currencies in the US account, not added to the USD figure"> · also {other.map(([k, a]) => `${k} ${a.toLocaleString('en-US', { maximumFractionDigits: 0 })}`).join(', ')}</span> : null}
                          </span>
                        ) : (
                          <span>💵 Cash: not known — {m === 'IN' ? <>your Zerodha tradebook has trades only, no fund balance</> : <>import an IBKR statement with the Cash Report on <NavLink href="/us-portfolio-book" style={{ color: 'var(--mc-cyan)', textDecoration: 'none' }}>US Book →</NavLink></>}</span>
                        )}
                        {m === 'IN' ? <CashEntry onSaved={(v) => setCash((x) => ({ ...x, IN: v }))} /> : null}
                        {unpriced.length ? <span title="No live quote and no last close in our data">⚠ No price: <b style={{ color: 'var(--mc-warn)' }}>{unpriced.join(', ')}</b> (not in the value)</span> : null}
                      </div>
                    );
                  })()}
                  {px ? (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 14 }}>
                      {[...up, ...down].map((x) => (
                        <NavLink key={x.sym} href={`/command-center?symbol=${x.sym}&market=${m}`} title={x.name || x.sym} style={{ textDecoration: 'none', border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '2px 8px', color: tone(x.chg), fontWeight: 800 }}>
                          {x.sym} {pct(x.chg)}
                        </NavLink>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {section==='book'&&afterBook}
      {/* zzz1379 — Home sections: one heading each, cards flow in columns (no blank gaps under short cards) */}
      <SectionHead id="home-act" n={1} title="Act on your book" sub="sell rules and results on what you own" />
      <Masonry>
          <div style={brick}>
          <Card title="🚨 Sell rule on your holdings" link="/exit-rules" linkLabel="Exit rule →"
            note={sellTab === 'rule'
              ? 'Rule: 3 closes under the line set a sell level; a close under that level is the sell. The line is the 200-day — or the 50-day for a stock that ran 20%+ above its 200-day.'
              : 'Flat = within ±20% of the price 3 years ago and never more than 2.2× high ÷ low. Being flat is not a sell: what counts is where it sits in that range. Near the top = a base that can become a multi-year breakout; sinking at the bottom under a falling 40-week average = re-check the reason you own it.'}>
            <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              {([['rule', `Sell rule${exits ? ` (${exitAlerts.length})` : ''}`], ['dead', `💤 Flat holdings${exits ? ` (${deadList.length})` : ''}`]] as const).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={sellTab === k} onClick={() => pickSellTab(k)}
                  style={{ border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '4px 14px', fontSize: 14, fontWeight: 800, cursor: 'pointer',
                    background: sellTab === k ? 'var(--mc-cyan)' : 'transparent', color: sellTab === k ? '#001018' : 'var(--mc-text-2)' }}>{label}</button>
              ))}
            </div>
            {sellTab === 'dead' ? (
              exits == null ? <Loading what="every holding's 5-year chart" /> : deadList.length === 0 ? <Empty>None of the {deadChecked} holdings with 3+ years of prices is in a multi-year base, breaking out of one, or sinking in one.{flatMiddle ? ` ${flatMiddle} are flat in the middle of their range — no signal either way.` : ''}</Empty> : (
                <div>
                  {deadList.map(({ h, r }) => { const x = deadMoneyLine(r.dead, (v) => money(h.market, v), h.market); if (!x) return null;
                    const t = r.dead.tier; const col = t === 'BREAKOUT' ? 'var(--mc-bullish)' : t === 'BASE' ? 'var(--mc-cyan)' : 'var(--mc-warn)'; return (
                    <Line key={`d-${h.market}:${h.sym}`} href={`/command-center?symbol=${encodeURIComponent(h.sym)}&market=${h.market}`} color={col}
                      left={<><Flag m={h.market} /> {h.sym} · {x.head}</>}
                      right={<span style={{ color: col }}>{t === 'BREAKOUT' ? '🚀 breakout' : t === 'BASE' ? 'base' : 'sinking'}</span>}
                      sub={<>{x.sub}<span style={{ display: 'block', fontSize: 13, color: 'var(--mc-text-4)', marginTop: 1 }}>{x.hist}</span></>} />
                  ); })}
                  <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 8, lineHeight: 1.45 }}>
                    {flatMiddle ? `${flatMiddle} more holding${flatMiddle === 1 ? ' is' : 's are'} flat in the middle of the range — no signal either way. ` : ''}Tested on 1,700 Indian stocks since 1996 and 1,434 US stocks, each compared with the typical stock on the same date. Flat alone was not a reason to sell; breaking out of a 3-year base was the best of these groups in India.
                  </div>
                </div>
              )
            ) : exits == null ? <Loading what="every holding's chart" /> : exitAlerts.length === 0 && nearExit.length === 0 ? <Empty>{bookGap||!heldCount||heldCount!==exitsShown.length||gates['Sell rule']?.ok!==true
                ?(heldCount||bookGap?'Sell checks incomplete · '+exitsShown.length+' holdings checked.':'No holdings in the selected market.')
                :heldCount+' holdings checked · no sell signal and none within 3% of its sell level.'}</Empty> : (
              <div>
                {(exitsAll ? sellRows : sellRows.slice(0, 6)).map(({ h, r }) => { const x = exitHomeLine(r as any, (v) => money(h.market, v)); const old = sellKind(r.status, r.sessionsSinceExit) === 'SELL_OPEN';
                  const w = r.status === 'EXIT' ? costOfWaiting(h.qty, r.exit?.price, px?.get(`${h.market}:${h.sym}`)?.price ?? r.close) : null; const v = eurOf.get(`${h.market}:${h.sym}`); const wr = r.status === 'EXIT' ? waitingRisk(v, decisions?.sell?.[h.market]) : null; return (
                  <Line key={`${h.market}:${h.sym}`} href="/exit-rules" color={x.severity === 'sell' ? 'var(--mc-bearish)' : 'var(--mc-warn)'}
                    left={<><Flag m={h.market} /> {h.sym} · {x.head}{r.status === 'EXIT' ? <span style={{ color: 'var(--mc-text-3)', fontWeight: 700 }}> · {old ? `${r.sessionsSinceExit} sessions ago` : 'new'}</span> : null}</>}
                    right={<span style={{ color: tone(x.rightPct) }}>{v != null ? <span style={{ color: 'var(--mc-text-3)', fontWeight: 700, marginRight: 8 }}>{eur(v)}</span> : null}{x.right}</span>}
                    sub={<>{x.sub}{w && Math.abs(w.pct) >= 0.5 ? <span style={{ color: w.amount < 0 ? 'var(--mc-bearish)' : 'var(--mc-bullish)' }}> · holding on since the signal {w.amount < 0 ? 'cost' : 'gained'} {money(h.market, Math.abs(w.amount))} ({pct(w.pct)})</span> : null}{wr ? <span title="This holding's value times the move of every liquid company in the 20 sessions after the same signal, last two years" style={{ display: 'block' }}>Holding 20 more sessions after this signal: middle case {eur(wr.mid, true)}, 9 in 10 between {eur(wr.lo, true)} and {eur(wr.hi, true)}</span> : null}{x.whyNotable ? <span style={{ display: 'block', fontSize: 13, color: 'var(--mc-text-4)', marginTop: 1 }}>{x.why}</span> : null}</>} />
                ); })}
                {exitAlerts.length > 6 ? (
                  <button type="button" onClick={() => setExitsAll((v) => !v)} style={{ margin: '6px 0', background: 'transparent', border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '3px 12px', color: 'var(--mc-cyan)', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>
                    {exitsAll ? 'Show fewer' : `Show all ${exitAlerts.length}`}
                  </button>
                ) : null}
                {nearExit.slice(0, 5).map(({ h, r }) => (
                  <Line key={`n-${h.market}:${h.sym}`} href="/exit-rules"
                    left={<><Flag m={h.market} /> {h.sym} · close to its sell level</>}
                    right={<span style={{ color: 'var(--mc-warn)' }}>{pct(r.levelPct)} away</span>}
                    sub={`A daily close under ${money(h.market, r.level)} is the sell.`} />
                ))}
              </div>
            )}
          </Card>
          </div>
          <div style={brick}>
          <Card title="📅 Results: your holdings" link="/earnings-opportunities" linkLabel="Earnings Ops →" note="companies you own">
            {grades == null || soon == null ? <Loading what="results and the calendar" /> : (
              <div>
                {gradesShown.map((g: any) => {
                  const gm: Mk = g.m === 'US' ? 'US' : 'IN';
                  const d = dayDiff(g.filing_date, gm) ?? 0;
                  return (
                    <Line key={`g-${gm}:${g.ticker}`} href={g.fresh ? verdictHref(g) : `${gm === 'US' ? '/us-earnings-opportunities' : '/earnings-opportunities'}?d=${g.filing_date}`}
                      left={<><Flag m={gm} /> {g.ticker} {g.revised ? 'revised' : 'reported'} {whenText(d)}</>}
                      right={<span style={{ color: TIER_COLOR[g.tier] || 'var(--mc-text-2)' }}>{g.tier || 'Awaiting grade'}</span>}
                      sub={gradeSummary(g)} />
                  );
                })}
                {soonHeld.slice(0, 8).map((s) => (
                  <Line key={`s-${s.m}:${s.sym}`} href={s.m === 'US' ? '/us-earnings-opportunities' : '/earnings-hub?tab=calendar'}
                    left={<><Flag m={s.m} /> {s.sym} {s.m === 'IN' ? 'files results' : 'reports'} {whenText(s.days)}{s.when ? ` ${s.when}` : ''}</>}
                    right={<span style={{ fontSize: 13.5, color: 'var(--mc-cyan)' }}>you own this</span>}
                    sub={s.name} />
                ))}
                {gradesShown.length === 0 && soonHeld.length === 0 ? gaps.some((g) => /results|calendar/i.test(g.source)) ? <Empty>Could not check everything: {gaps.filter((g) => /results|calendar/i.test(g.source)).map((g) => g.detail).join(', ')}.</Empty> : <Empty>None of your holdings reported in the last week, and none are due in the next 10 days.</Empty> : null}
                {soonBench.length ? (
                  <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--mc-border-2)' }}>
                    <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--mc-text-3)', marginBottom: 4 }}>Conviction Beats bench — you do not own these</div>
                    {soonBench.slice(0, 6).map((s) => (
                      <Line key={`sb-${s.m}:${s.sym}`} href={s.m === 'US' ? '/us-conviction-beats' : '/watchlists?tab=conviction'}
                        left={<><Flag m={s.m} /> {s.sym} {s.m === 'IN' ? 'files results' : 'reports'} {whenText(s.days)}{s.when ? ` ${s.when}` : ''}</>}
                        right={<span style={{ fontSize: 13.5, color: 'var(--mc-text-3)' }}>bench · not owned</span>}
                        sub={s.name} />
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </Card>
          </div>
      </Masonry>
      </div>
      {section==='ideas'&&<div className={focus.section}>
      <SectionHead id="home-ideas" n={2} title="New opportunities" sub="names you do not own" />
      <div role="tablist" aria-label="Ideas view" style={{ display: 'flex', gap: 6 }}>
        {([['one', `One list${intel === undefined ? '' : ` (${ideas.length})`}`], ['cards', 'Separate cards']] as const).map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={ideasView === k} onClick={() => pickIdeas(k)} style={{ border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '4px 14px', fontSize: 14, fontWeight: 800, cursor: 'pointer', background: ideasView === k ? 'var(--mc-cyan)' : 'transparent', color: ideasView === k ? '#001018' : 'var(--mc-text-2)' }}>{t}</button>)}
      </div>
      {ideasView === 'one' ? (
        <Card title="💡 Ideas, best supported first" link="/ideas" linkLabel="Daily Ideas →" note={<>Catalysts, names at an entry and new beats, each company once. At an entry first, then independent kinds of evidence, then score.{intelAgeH != null && intelAgeH >= 1 ? ` Ranked ${Math.round(intelAgeH)} h ago.` : ''}<ExtNote n={Math.max(catExtHidden, extHiddenEntries.length)} on={showExt} set={setShowExt} /></>}>
          {intel === undefined ? <Loading what="today's ranking" /> : ideas.length === 0 ? <Empty>No idea to show right now.</Empty> : <IdeasList ideas={ideas} positions={eurPos} />}
          {heldEntries.length ? <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 8 }}>Your holdings also at an entry: {heldEntries.map((r) => r.ticker).join(', ')}</div> : null}
        </Card>
      ) : null}
      <Masonry>
          {ideasView === 'cards' ? <div style={brick}>
          <Card title="⚡ Top catalysts" link="/ideas" linkLabel="Daily Ideas →"
            note={<>{`names you do not own · sized against sales or market value · results at most 2${intel?.at ? ` · ranked ${new Date(intel.at).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}${intelAgeH != null && intelAgeH >= 1 ? ` (${Math.round(intelAgeH)} h ago)` : ''}` : ''}`}<ExtNote n={catExtHidden} on={showExt} set={setShowExt} /></>}>
            {intel === undefined ? <Loading what="today's ranking" /> : catalysts.length === 0 ? <Empty>No ranking stored yet.</Empty> : catalysts.map((r) => {
              const c = r.cat;
              const sk = c.ev.date ? `${r.market}:${r.ticker}:${String(c.ev.date).slice(0, 10)}` : '';
              const mv = sk ? since[sk] : undefined;
              const age = c.ageDays == null ? '' : c.ageDays === 0 ? 'today' : c.ageDays === 1 ? 'yesterday' : `${c.ageDays} d ago`;
              const dateTxt = c.ev.date ? `${new Date(String(c.ev.date).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })} · ${age}` : 'date not known';
              const at = r.list === 'READY' && r.entry;
              const chip = (txt: ReactNode, col: string, title?: string) => <span title={title} style={{ fontSize: 12.5, fontWeight: 800, border: `1px solid ${col}`, color: col, borderRadius: 6, padding: '0 6px', whiteSpace: 'nowrap' }}>{txt}</span>;
              return (
                <NavLink key={`c-${r.key}`} href={`/command-center?symbol=${r.ticker}&market=${r.market}`} style={{ textDecoration: 'none', display: 'block' }}>
                  <div style={{ padding: '8px 0', borderTop: '1px solid var(--mc-border-1)' }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 15, fontWeight: 900, color: 'var(--mc-text-1)' }}><Flag m={r.market} /> {r.ticker}</span>
                      <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--mc-text-3)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }}>{r.company || ''}</span>
                      <span style={{ marginLeft: 'auto', display: 'flex', gap: 5, alignItems: 'baseline' }}>
                        {chip(CAT_LABEL[c.type as CatType], c.type === 'RESULTS' ? 'var(--mc-text-3)' : 'var(--mc-cyan)')}
                        {c.size ? chip(c.size.text, c.size.factor >= 1.1 ? 'var(--mc-bullish)' : c.size.factor < 0.7 ? 'var(--mc-text-4)' : 'var(--mc-text-2)', 'How big the catalyst is next to the company') : null}
                      </span>
                    </div>
                    <div style={{ fontSize: 14, color: 'var(--mc-text-2)', marginTop: 3, lineHeight: 1.4 }}>{c.line}</div>
                    <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 2, lineHeight: 1.4 }}><b style={{ color: 'var(--mc-text-2)' }}>Why it matters:</b> {c.why}</div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 3, fontVariantNumeric: 'tabular-nums' }}>
                      <span title="When the catalyst was filed / reported">📅 {dateTxt}</span>
                      <span title="Share price move from the close on the catalyst day to the latest close">
                        {mv === undefined ? 'price since: …' : mv == null || mv.pct == null ? 'price since: —'
                          : <>price since: <b style={{ color: mv.pct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{mv.pct >= 0 ? '+' : ''}{mv.pct.toFixed(1)}%</b>{mv.pct >= 25 ? ' (much already priced in)' : ''}</>}
                      </span>
                      <span>{at ? <b style={{ color: 'var(--mc-bullish)' }}>At an entry: {String(r.entry.kind || 'support')}{r.entry.riskPct != null ? `, stop ${Number(r.entry.riskPct).toFixed(1)}% below` : ''}</b> : <span style={{ color: 'var(--mc-warn)' }}>No entry yet — wait for a pullback / base</span>}</span>
                      <span title={srcOf(r).map((s) => SOURCE_WORD[s]).join(', ')}>{srcOf(r).length} kind{srcOf(r).length === 1 ? '' : 's'} of evidence{c.others.length ? ` · also ${c.others.slice(0, 3).map((t: CatType) => CAT_LABEL[t].toLowerCase()).join(', ')}` : ''}</span>
                      <span style={{ marginLeft: 'auto' }}>score {r.score}</span>
                    </div>
                  </div>
                </NavLink>
              );
            })}
          </Card>
          </div> : null}
          {ideasView === 'cards' ? <div style={brick}>
          <Card title="🎯 New names at an entry" link="/cheat-entry" linkLabel="Entry Desk →" note={<>names you do not own, resting on support, stop within 12% — tagged with the tools that flagged them<ExtNote n={extHiddenEntries.length} on={showExt} set={setShowExt} /></>}>
            {intel === undefined ? <Loading what="today's ranking" /> : newEntries.length === 0 ? <Empty>No name you do not own is sitting at a clean entry right now.</Empty> : (
              <div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
                  {[['MULTI', multiCount] as [string, number], ['ALL', newEntries.length] as [string, number], ...toolCounts.slice(0, 10)].map(([t, n]) => (
                    <button key={t} type="button" onClick={() => setTool(t)}
                      style={{ border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '2px 9px', fontSize: 13, fontWeight: 800, cursor: 'pointer',
                        background: tool === t ? 'var(--mc-cyan)' : 'transparent', color: tool === t ? '#000' : 'var(--mc-text-2)' }}>
                      {t === 'MULTI' ? `★ ${multiMin}+ kinds of evidence` : t === 'ALL' ? 'All tools' : t} {n}
                    </button>
                  ))}
                </div>
                {entries.map((r) => (
                  <Line key={`e-${r.key || r.market + r.ticker}`} href={`/command-center?symbol=${r.ticker}&market=${r.market}`}
                    left={<><Flag m={r.market} /> {r.ticker} <span style={{ fontWeight: 600, color: 'var(--mc-text-3)' }}>{r.company && r.company !== r.ticker ? r.company : ''}</span></>}
                    right={<span>{srcOf(r).length >= multiMin ? <span title={srcOf(r).map((s) => SOURCE_WORD[s]).join(', ')} style={{ color: 'var(--mc-cyan)', marginRight: 6 }}>{srcOf(r).length} kinds</span> : null}score {r.score}</span>}
                    sub={<>
                      <span>{r.entry.kind} · stop {money(r.market, r.entry.stop)} ({Number(r.entry.riskPct).toFixed(1)}% risk){r.rs != null ? ` · RS ${r.rs}` : ''}{r.stage ? ` · stage ${r.stage}` : ''}{(r.warnings || [])[0] ? ` · ⚠ ${r.warnings[0]}` : ''}</span>
                      <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
                        {toolsOf(r).slice(0, tool === 'MULTI' ? 10 : 6).map((t) => (
                          <span key={t} style={{ fontSize: 12.5, fontWeight: 700, border: '1px solid var(--mc-border-2)', borderRadius: 6, padding: '0 6px', color: t === tool ? 'var(--mc-cyan)' : 'var(--mc-text-3)' }}>{t}</span>
                        ))}
                      </span>
                    </>} />
                ))}
                {heldEntries.length ? (
                  <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 8 }}>
                    Your holdings also at an entry (to add to): {heldEntries.map((r) => `${r.ticker}`).join(', ')}
                  </div>
                ) : null}
              </div>
            )}
          </Card>
          </div> : null}
          {ideasView === 'cards' ? <div style={brick}>
          <Card title="🏆 New conviction beats" link="/watchlists?tab=conviction" linkLabel="Conviction Beats →" note="STRONG / BLOCKBUSTER in the last few days, passing your Quality Preset">
            {beats == null ? <Loading what="the bench" /> : beatsShown.length === 0 ? <Empty>No new STRONG or BLOCKBUSTER result passed your preset in the last few days.</Empty> : beatsShown.slice(0, 8).map(({ m, e, held: isHeld }) => (
              <Line key={`b-${m}:${e.ticker}`} href={m === 'US' ? '/us-conviction-beats' : '/watchlists?tab=conviction'}
                left={<><Flag m={m} /> {e.ticker} <span style={{ fontWeight: 600, color: 'var(--mc-text-3)' }}>{e.company && e.company !== e.ticker ? e.company : ''}</span></>}
                right={<span style={{ color: TIER_COLOR[e.tier] }}>{e.tier}</span>}
                sub={`${e.quarter || ''} filed ${whenText(dayDiff(e.filing_date) ?? 0)} · sales ${pct(e.sales_yoy_pct, 0)} · profit ${pct(e.net_profit_yoy_pct, 0)}${e.eps_yoy_pct != null ? ` · EPS ${pct(e.eps_yoy_pct, 0)}` : ''}${(e.caveat_tags || []).length ? ` · ⚠ ${(e.caveat_tags as string[]).slice(0, 2).join(', ')}` : ''}${isHeld ? ' · you hold this' : ''}`} />
            ))}
          </Card>
          </div> : null}
          <div style={brick}>
          <ConcallStreamsCard showIn={show('IN')} mineOf={mineOf} entryOf={entryOf} onCross={setConcallX} />
          </div>
      </Masonry>
      </div>}
      {section==='change'&&<div className={focus.section}>
      <SectionHead id="home-change" n={3} title="Businesses changing" sub="long-runway situations, transformational gainers, concall transformations" />
      <Masonry>
          <div style={brick}><LongRunwayCard show={newsShow} mineOf={mineOf} /></div>
          <div style={brick}><TgBestCard show={newsShow} mineOf={mineOf} /></div>
          <div style={brick}><TransformCard showIn={show('IN')} mineOf={mineOf} entryOf={entryOf} /></div>
      </Masonry>
      </div>}
      {section==='news'&&<div className={focus.section}>
      <SectionHead id="home-news" n={4} title="News on your names" sub="owned, bench and watchlist first" />
      <NewsCard show={newsShow} mineOf={mineOf} />
      </div>}
      {section==='check'&&<div className={focus.section}>
      <SectionHead id="home-check" n={5} title="Check yourself" sub="do the signals work, and what do your own trades show" />
      <DayNote now={now} />
      <HomeTools state={homeState} copyAt={copyAt} />
      <PastDays now={homeState} />
      <Scorecard d={decisions} show={newsShow} />
      <Masonry>
          {show('IN') ? <div style={brick}><Mirror d={decisions} /></div> : null}
          {show('US') ? <div style={brick}><Mirror d={decisions} market="US" /></div> : null}
          <div style={brick}><Links d={decisions} show={newsShow} /></div>
      </Masonry>
      </div>}
      {section==='research'&&<section aria-label="More research" className={focus.extra}>
        <div className={focus.rooms}>
          <h2>More research</h2>
          <nav className={focus.nav} aria-label="Research views">
            {rooms.map(([code,label])=><a key={code} href={'#home-research-'+code} aria-current={code===room?'page':undefined}>{label}</a>)}
          </nav>
          <p>{rooms.find(([code])=>code===room)?.[2]} · India and US</p>
        </div>
        {research?.(room)}
      </section>}
    </div>
  );
}

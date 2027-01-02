'use client';
import {AdrBadge} from '@/components/AdrBadge';
import { DecisionStrip } from '@/components/research/DecisionStrip';
import { useResearchRefresh } from '@/components/research/useResearchRefresh';
import { companyFocus, focusRows } from '@/lib/research-decisions';
import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import { EventReaction } from '@/components/transformational/EventReaction';
import { useAskScope } from '@/components/useAskScope';
// ═══════════════════════════════════════════════════════════════════════════
// TRANSFORMATIONAL GAINERS (zzz1166). The events from AI Daily Gainers (India + USA) that can change a company's future
// earnings — orders, capacity, approvals, new business, strategic deals, raised guidance, earnings inflections — kept for
// 60 days, grouped by theme, with the themes and companies that are NEW this week and a multibagger-chance read (rules,
// plus an AI second opinion on request). Filled automatically from the daily research; no AI runs on page load.
// ═══════════════════════════════════════════════════════════════════════════
import { useBusinessSelection, Coverage } from '@/components/BusinessSelection';
import { eventHistory, evidenceLabel, selectCompanies, trendListing } from '@/lib/change-investigation';
import CompanyChangesPanel from '@/components/transformational/CompanyChangesPanel';
import { materiality, sinceSummary, validDay, type CompanyChanges } from '@/lib/transformational/company-changes';
import { reviewGet } from '@/lib/review-fetch';
import Materiality from '@/components/transformational/Materiality';
import { developments, verifiedReport } from '@/lib/transformational/investigation';
import { chartVenues, openChartList } from '@/lib/command-center/chart-list';
import { PhoneFold } from '@/components/PhoneFold';   // zzz1438
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BoardTrack } from '@/lib/transformational/track';
import { useEntryStatus, useForensic } from '@/lib/use-debt-equity';
import { ForensicChip, ForensicPanel } from '@/components/ForensicBadge';   // zzz1419
import { ENTRY_RANK, type EntryState } from '@/lib/entry-status';
import type { SinceAdded } from '@/lib/transformational/since-added';
import NavLink from '@/components/NavLink';
import { R, tint } from '@/components/special-situations/radar-tokens';
import { MbChip, MB_COLOR } from '@/components/transformational/MbChip';
import { TurnaroundBadge } from '@/components/turnaround/TurnaroundBadge';   // zzz1227
import { turnaroundFromTg, type Turnaround } from '@/lib/turnaround/core';
import type { TgVerify } from '@/lib/transformational/verify';   // zzz1233
import { readDecisions, subscribeDecisions, type Decision } from '@/lib/decisions';   // zzz1283
import { cbMarkReader, setCbMark, markOfDecision } from '@/lib/cb-decisions';
import { tgRejectState } from '@/lib/transformational/marks';
import { PgelChip, PgelPanel, PgelExplainer } from '@/components/transformational/PgelChip';   // zzz1310b
import { CupidChip, CupidPanel, CupidExplainer, HistTag as HistTagP, type HistPoint } from '@/components/transformational/CupidChip';   // zzz1341
import { CupidScanPanel } from '@/components/transformational/CupidScanPanel';   // zzz1341
import { CUPID_MIN_FILTER, type NextCupid } from '@/lib/transformational/next-cupid';
import { PGEL_MIN_FILTER, type NextPgel } from '@/lib/transformational/next-pgel';
import { isStrong, usFails, isSmallMid } from '@/lib/transformational/board-filters';
import { tgKey, tgKeeps, whyTg, type TgAux, type TgFilters } from '@/lib/transformational/why';   // zzz1415
import WhyMissing from '@/components/WhyMissing';
import { MB_NAME, MB_WORD, ONE_PAGE_CASE, OTHER_THEME, aiIsCurrent, chanceOf, marginDeltaOf, tgKindWord, type MbLabel, type TgBoard, type TgItem, type TgStrength } from '@/lib/transformational/core';

type Mkt = 'ALL' | 'IN' | 'US';
const STRENGTH_COLOR: Record<TgStrength, string> = { TRANSFORMATIONAL: R.green, INFLECTION: R.cyan, NOTABLE: R.amber };
const STRENGTH_WORD: Record<TgStrength, string> = { TRANSFORMATIONAL: 'Transformational', INFLECTION: 'Inflection', NOTABLE: 'Notable' };
const FILTER_KEY = 'mc:transformational:filters:v2';
const EN_COLOR: Record<EntryState, string> = { ENTRY: R.green, BETWEEN: R.cyan, EXTENDED: R.amber, NO: R.red, UNKNOWN: R.faint };

const fmtCap = (x: TgItem) => (x.marketCap == null ? 'size n/a' : x.market === 'IN' ? `₹${Math.round(x.marketCap).toLocaleString('en-IN')} Cr` : x.marketCap >= 1000 ? `$${(x.marketCap / 1000).toFixed(1)}B` : `$${Math.round(x.marketCap)}M`);
// zzz1350 (owner, 8 Dec: "strong events only, both markets") — the default board: Transformational rows or High multibagger potential
// zzz1352 — owner's US quality filters (lib/transformational/core usQualityGate); a row with only MISSING data stays, marked
// zzz1375 — the three rules moved to lib/transformational/board-filters (Home's "best" card uses the same ones); unchanged
const pct = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);

interface Group { key: string; market: 'IN' | 'US'; ticker: string; company: string; items: TgItem[]; best: TgItem }

export default function TransformationalGainersPage() {
  const scope = useBusinessSelection();
  const venues=useMemo(()=>chartVenues(scope??undefined),[scope]);
  const version = useRef(0);
  const controller=useRef<AbortController|null>(null);
  const [materialOnly,setMaterialOnly]=useState(false);
  const [limit,setLimit]=useState(40);
  const [raw, setData] = useState<(TgBoard & { generatedAt?:string; changes?:Record<string,CompanyChanges>; track?: BoardTrack | null; rejected?: Array<TgItem & { verify?: TgVerify | null }>; verifiedCount?: number; pgel?: Record<string, NextPgel>; cupid?: Record<string, NextCupid>; patternHist?: Record<string, { p: HistPoint[]; c: HistPoint[] }> }) | null>(null);
  const data = useMemo(() => {
    if (!raw || !scope) return raw;
    const items = selectCompanies(raw.items,scope);
    return {...raw, items, needsCheck:selectCompanies(raw.needsCheck || [],scope),
      rejected:selectCompanies(raw.rejected || [],scope),track:null};
  }, [scope,raw]);
  const [verBusy, setVerBusy] = useState<string | null>(null);   // zzz1233
  const [showRej, setShowRej] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});   // zzz1283 — rejects (shared with Conviction Beats)
  const [showMineRej, setShowMineRej] = useState(false);
  const [watchOnly, setWatchOnly] = useState(false);   // zzz1284 — only companies marked Watchlist
  useEffect(() => { const load = () => setDecisions(readDecisions()); load(); return subscribeDecisions(load); }, []);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [err, setErr] = useState<string | null>(null);
  const [mkt, setMkt] = useState<Mkt>(scope?.market ?? 'ALL');
  const [localDays, setLocalDays] = useState(60);
  const days = scope?.days ?? localDays;
  const setDays = (next:number|((n:number)=>number)) => {
    const value = typeof next === 'number' ? next : next(days);
    if (!scope) return setLocalDays(value);
    const url = new URL(window.location.href);
    url.searchParams.set('eventDays',String(value));
    window.history.pushState(null,'',url.href);
  };
  const [theme, setTheme] = useState<string | null>(null);
  const [mbMin, setMbMin] = useState<MbLabel | null>(null);
  const [strength, setStrength] = useState<TgStrength | null>(null);
  const [smallMid, setSmallMid] = useState(true);
  const [strongOnly, setStrongOnly] = useState(true);
  const [usQuality, setUsQuality] = useState(true);
  const [onlyNew, setOnlyNew] = useState(false);
  const [chainMin, setChainMin] = useState<number | null>(null);   // zzz1190 — evidence chain: stages met at least
  const [turnOnly, setTurnOnly] = useState(false);   // zzz1227 — Turnaround → Compounder only
  const [pgelOnly, setPgelOnly] = useState(false);   // zzz1310b — Next PGEL ≥ 60 only
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'materiality' | 'source' | 'entry' | 'newest' | 'chance' | 'move' | 'since' | 'pgel' | 'cupid'>(scope ? 'source' : 'materiality');
  const [entryOnly, setEntryOnly] = useState(false);
  const [noDanger, setNoDanger] = useState(false);   // zzz1419
  const [cupidOnly, setCupidOnly] = useState(false);   // zzz1341 — Next Cupid ≥ 65 only
  const [sortDesc, setSortDesc] = useState(true);   // zzz1282 — Move / Since added: highest first, click again for lowest first
  const pickSort = (k: 'move' | 'since' | 'chance' | 'pgel' | 'cupid') => { if (sort === k) setSortDesc((d) => !d); else { setSort(k); setSortDesc(true); } };
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);

  useEffect(() => {
    if (scope) return;
    try { const s = JSON.parse(localStorage.getItem(FILTER_KEY) || 'null'); if (s) { setMkt(s.mkt || 'ALL'); setSmallMid(s.smallMid !== false); setStrongOnly(s.strongOnly !== false); setUsQuality(s.usQuality !== false); setSort(s.v === 3 && ['materiality','entry', 'newest', 'chance', 'move', 'since', 'pgel', 'cupid'].includes(s.sort) ? s.sort : ['newest', 'move', 'since', 'pgel'].includes(s.sort) ? s.sort : 'entry'); } } catch { /* defaults */ }
  }, []);
  useEffect(() => { if (scope) return; try { localStorage.setItem(FILTER_KEY, JSON.stringify({ v: 3, mkt, smallMid, strongOnly, usQuality, sort })); } catch { /* optional */ } }, [mkt, smallMid, strongOnly, usQuality, sort]);

  const [lastError,setLastError]=useState(false);
  const [updating,setUpdating]=useState(false);
  const load = useCallback(async (background=false) => {
    const request = ++version.current;
    controller.current?.abort();
    const active=new AbortController();
    controller.current=active;
    if (!background) {setState('loading'); setErr(null);}
    setUpdating(true);
    try {
      const r = await reviewGet(`/api/v1/transformational?days=${days}`,active.signal,'no-store',{timeoutMs:30000});
      const j = await r.json();
      if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      if (request !== version.current) return;
      if(!validDay(j.to)||!validDay(j.from)||j.from>j.to||
         ![j.newCompanies,j.themes,j.items,j.needsCheck].every(Array.isArray)||
         !j.themes.every((t:any)=>typeof t?.theme==='string'&&Array.isArray(t.tickers))||
         !j.items.every((x:TgItem)=>x?.facts&&x.mb&&x.returns&&typeof x.ticker==='string'&&typeof x.company==='string'&&
           typeof x.headline==='string'&&Array.isArray(x.signals)&&validDay(x.sessionDate)&&['IN','US'].includes(x.market)&&
           [x.facts.revenueYoY,x.facts.patYoY,x.facts.marginNow,x.facts.marginPrior,x.movePct,x.marketCap].every(v=>v==null||Number.isFinite(v)))) {
        throw new Error('Data unavailable. The company feed is incomplete.');
      }
      setData(j); setSince({}); setState('ok'); setLastError(false); setErr(null);
    } catch (e: any) { if (request !== version.current) return; setErr(String(e?.message || e)); setState('error'); }
  }, [days]);
  useEffect(() => { load(); return ()=>{++version.current;controller.current?.abort()}; }, [load]);

  useResearchRefresh('changes:'+days,()=>void load(state==='ok'),lastError,updating,15*60_000);
  // zzz1167 — no browser backfill: 30 research views built back to back held the whole server for minutes (every page slow).
  // The daily job fills the board from the stored sessions, spaced out (lib/app-scheduler transformational-archive).
  const filling: string | null = null;

  const newSet = useMemo(() => new Set(data?.newCompanies || []), [data]);
  // zzz1227 — the Turnaround → Compounder read for every event (additive; nothing else on the board changes)
  const taById = useMemo(() => { const m = new Map<string, Turnaround>(); for (const x of data?.items || []) { try { const t = turnaroundFromTg(x as any); if (t) m.set(x.id, t); } catch { /* skip */ } } return m; }, [data]);
  // zzz1415 — the filters live in lib/transformational/why: the list and "Why is a name missing?" use the same rules
  const F: TgFilters = useMemo(() => ({ mkt, theme, strength, mbMin, smallMid, strongOnly, usQuality, onlyNew, chainMin, turnOnly, pgelMin: pgelOnly ? PGEL_MIN_FILTER : null, cupidMin: cupidOnly ? CUPID_MIN_FILTER : null, q }),
    [mkt, theme, strength, mbMin, smallMid, strongOnly, usQuality, onlyNew, chainMin, turnOnly, pgelOnly, cupidOnly, q]);
  const aux: TgAux = useMemo(() => {
    const sc = (r: { na?: unknown; score?: number } | undefined) => (r && !r.na && typeof r.score === 'number' ? r.score : null);
    return { isNew: (k) => newSet.has(k), isTurnaround: (id) => taById.has(id), pgel: (k) => sc(data?.pgel?.[k] as any), cupid: (k) => sc(data?.cupid?.[k] as any) };
  }, [data, newSet, taById]);
  const indiaGate = useTrendGate('IN','business-change');
  const usGate = useTrendGate('US','business-change');
  const passesTrend = useCallback((x:{market:string,ticker:string})=>
    (x.market==='IN'||x.market==='US')&&(x.market==='IN' ? indiaGate.pass : usGate.pass)(trendListing(x.ticker,venues,indiaGate.stage?.enabled)), [indiaGate.pass, usGate.pass,venues,indiaGate.stage?.enabled]);
  const trendAndMarket = useCallback((x:TgItem)=> (mkt==='ALL'||mkt===x.market)&&passesTrend(x),[passesTrend,mkt]);
  const pendingRows = useMemo(()=>(data?.needsCheck??[]).filter(trendAndMarket),[data,trendAndMarket]);
  const rejectedRows = useMemo(()=>(data?.rejected??[]).filter(trendAndMarket),[data,trendAndMarket]);
  const filtered = useMemo(() => (data?.items || []).filter((x) => passesTrend(x) && tgKeeps(x, F, aux)), [data, F, aux, passesTrend]);

  // Keep later adverse updates visible even if a strength or theme filter hid the update.
  const histories=useMemo(()=>{
    const raw=new Map<string,TgItem[]>();
    for(const x of data?.items ?? []) {
      const k=x.market+':'+x.ticker;
      const group=raw.get(k) ?? [];
      group.push(x);
      raw.set(k,group);
    }
    return new Map([...raw].map(([key,items])=>[key,developments(items)]));
  },[data]);

  const signals=useMemo(()=>new Map([...histories].map(([key,events])=>[key,materiality(events,data?.changes?.[key],data?.to??'')])),[data,histories]);
  const materialCount=useCallback((g:Group)=>signals.get(g.key)?.length??0,[signals]);

  const groups0 = useMemo(() => {
    const m = new Map<string, Group>();
    for (const x of filtered) {
      const k = `${x.market}:${x.ticker}`;
      const g = m.get(k) || { key: k, market: x.market, ticker: x.ticker, company: x.company, items: [], best: x };
      g.items.push(x);
      if (chanceOf(x).score > chanceOf(g.best).score) g.best = x;
      m.set(k, g);
    }
    const arr = [...m.values()];
    for (const g of arr) g.items.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
    // zzz1310b — Next PGEL / zzz1341 Next Cupid: highest first (companies without a read last)
    if (sort === 'pgel' || sort === 'cupid') {
      const pv = (g: Group) => { const r: any = sort === 'cupid' ? data?.cupid?.[g.key] : data?.pgel?.[g.key]; return r?.na ? -1 : r?.score ?? -1; };
      // zzz1317 — click the header again for lowest first; companies without a read stay last either way
      return arr.sort((a, b) => {
        const x = pv(a), y = pv(b);
        if (x < 0 || y < 0) return y - x;
        return (sortDesc ? y - x : x - y) || chanceOf(b.best).score - chanceOf(a.best).score;
      });
    }
    return sort === 'chance'
      // zzz1169 — one ranking: the rules read blended with the AI read when there is one (an AI-read 8% no longer ranks above
      // an unread HIGH). zzz1317: header click flips it.
      ? arr.sort((a, b) => (sortDesc ? 1 : -1) * (chanceOf(b.best).score - chanceOf(a.best).score) || b.items[0].sessionDate.localeCompare(a.items[0].sessionDate))
      : arr.sort((a, b) => b.items[0].sessionDate.localeCompare(a.items[0].sessionDate) || chanceOf(b.best).score - chanceOf(a.best).score);
  }, [filtered, sort, sortDesc, data]);

  // zzz1280 — "Since added": the share's move from the close of the first session the company appeared on the board to the
  // latest close (free daily prices, no AI). Tracks how the board's picks actually did.
  const addedOn = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of data?.items || []) { const k = `${x.market}:${x.ticker}`; const d = m.get(k); if (!d || x.sessionDate < d) m.set(k, x.sessionDate); }
    return m;
  }, [data]);
  const [since, setSince] = useState<Record<string, SinceAdded | null>>({});
  // Skip markets and companies the active filters exclude. A display sort cannot launch more reads.
  const sinceKeys=useMemo(()=>[...new Set(filtered.map(x=>tgKey(x)))].map(k=>k+':'+addedOn.get(k)),[filtered,addedOn]);
  useEffect(() => {
    const keys=sinceKeys.filter(k=>!(k in since));
    if (!keys.length) return;
    const active=new AbortController();
    const {signal}=active;
    void (async () => {
      let pending:Record<string,SinceAdded|null>={}, last=0;
      for (let i=0;i<keys.length && !signal.aborted;i+=150) {
        const batch=keys.slice(i,i+150);
        for(const key of batch)pending[key]=null;
        try {
          const r=await fetch('/api/v1/transformational/since',{method:'POST',headers:{'content-type':'application/json'},
            body:JSON.stringify({keys:batch}),signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
          if(r.ok){
            const j=await r.json();
            for(const key of batch){
              const move=j?.moves?.[key];
              if(Number.isFinite(move?.pct)&&Number.isInteger(move.sessions)&&move.sessions>=0)pending[key]=move;
            }
          }
        } catch { /* Leave unavailable prices unknown. */ }
        if(!signal.aborted && (i+150>=keys.length || Date.now()-last>600)){
          const updates=pending;
          setSince(cur=>({...cur,...updates}));
          pending={};last=Date.now();
        }
      }
    })();
    return ()=>active.abort();
  // This effect owns the cache. Depend on membership only, otherwise each received batch restarts the request.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sinceKeys]);
  const sinceOf=useCallback((g:Group)=>since[g.key+':'+addedOn.get(g.key)],[since,addedOn]);
  // zzz1282 — sort by the day's move or by the move since the company was added (unknown values always last)
  const rejOf = useCallback((g: Group) => {
    const d = cbMarkReader(decisions, g.market)(g.ticker).decision;
    return { state: tgRejectState(d?.status, d?.date, g.items[0].sessionDate), date: d?.date?.slice(0, 10) || '', mark: markOfDecision(d) };
  }, [decisions]);
  // zzz1414b — where each company's price is against its averages (stock screener, last build)
  const enIN = useEntryStatus(useMemo(() => groups0.filter((g) => g.market === 'IN').map((g) => g.ticker), [groups0]), 'IN');
  const enUS = useEntryStatus(useMemo(() => groups0.filter((g) => g.market === 'US').map((g) => g.ticker), [groups0]), 'US');
  const entryOf = useCallback((g: Group) => (g.market === 'IN' ? enIN : enUS).of(g.ticker), [enIN, enUS]);
  // zzz1419 — does it look like companies that went bankrupt a year later (lib/forensic-risk)
  const frIN = useForensic(useMemo(() => groups0.filter((g) => g.market === 'IN').map((g) => g.ticker), [groups0]), 'IN');
  const frUS = useForensic(useMemo(() => groups0.filter((g) => g.market === 'US').map((g) => g.ticker), [groups0]), 'US');
  const frOf = useCallback((g: Group) => (g.market === 'IN' ? frIN : frUS)(g.ticker), [frIN, frUS]);
  const groupsSorted = useMemo(() => {
    // at an entry first, then between lines, extended, no uptrend, no data; the newest event first within each (groups0 order)
    if (sort === 'materiality') return [...groups0].sort((a,b)=>materialCount(b)-materialCount(a)||b.items[0].sessionDate.localeCompare(a.items[0].sessionDate));
    if (sort === 'source' && scope) return selectCompanies(groups0, scope);
    if (sort === 'entry') return [...groups0].sort((a, b) => ENTRY_RANK[entryOf(a)?.state ?? 'UNKNOWN'] - ENTRY_RANK[entryOf(b)?.state ?? 'UNKNOWN']);
    if (sort !== 'move' && sort !== 'since') return groups0;
    const val = (g: Group): number | null => {
      if (sort === 'move') return g.best.movePct ?? null;
      const sa = since[`${g.key}:${addedOn.get(g.key) || g.items[g.items.length - 1].sessionDate}`];
      return sa && sa.sessions > 0 ? sa.pct : null;
    };
    return [...groups0].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return sortDesc ? y - x : x - y;
    });
  }, [scope, groups0, sort, sortDesc, since, addedOn, entryOf, materialCount]);
  // zzz1283 — rejected companies leave the list, counts and tiles unless "Show rejected" is on
  const rejHidden = useMemo(() => groupsSorted.filter((g) => rejOf(g).state === 'hidden').length, [groupsSorted, rejOf]);
  const watchCount = useMemo(() => groupsSorted.filter((g) => rejOf(g).mark === 'watchlist').length, [groupsSorted, rejOf]);
  const groupsAll = useMemo(() => watchOnly ? groupsSorted.filter((g) => rejOf(g).mark === 'watchlist')
    : showMineRej ? groupsSorted : groupsSorted.filter((g) => rejOf(g).state !== 'hidden'), [groupsSorted, rejOf, showMineRej, watchOnly]);
  const entryCount = useMemo(() => groupsAll.filter((g) => entryOf(g)?.state === 'ENTRY').length, [groupsAll, entryOf]);
  const dangerCount = useMemo(() => groupsAll.filter((g) => frOf(g)?.band === 'DANGER').length, [groupsAll, frOf]);
  const groups = useMemo(() => groupsAll.filter((g) => (!materialOnly || materialCount(g)>0) && (!entryOnly || entryOf(g)?.state === 'ENTRY') && (!noDanger || frOf(g)?.band !== 'DANGER')), [groupsAll, entryOnly, entryOf, noDanger, frOf, materialOnly, materialCount]);
  const sinceStats=useMemo(()=>sinceSummary(groups.map(sinceOf)),[groups,sinceOf]);
  useEffect(()=>setLimit(40),[F,sort,materialOnly,noDanger,entryOnly,watchOnly,days]);
  useAskScope(mkt==='US'?'US':'IN', groups.map(g=>({t:g.ticker})),undefined,
    mkt !== 'ALL' && state==='ok' && data ? {label:'Companies · '+(scope?.label ?? theme ?? 'Transformational Gainers')+' · '+days+'d',asOf:data.to}:null);
  const whyCheck = (text: string) => whyTg(text, {
    items: data?.items || [], needsCheck: data?.needsCheck || [], rejected: data?.rejected || [], days, filters: F, aux,
    company: (key) => {
      const g = groupsSorted.find((x) => x.key === key);
      if (!g) {
        const item = data?.items.find(x=>tgKey(x)===key);
        if (!item || passesTrend(item)) return [];
        const gate = item.market==='IN'?indiaGate:usGate;
        if(gate.stage?.enabled&&!gate.stage.pass(item.ticker,item.market,venues.get(item.ticker)??undefined))
          return [{label:'Stage 2 only',ok:false,detail:gate.stage.state(item.ticker,item.market,venues.get(item.ticker)??undefined)==='unknown'?'Stage unavailable':'Outside Stage 2'}];
        const trend = gate.state(item.ticker);
        return [{label:'Above 200 EMA',ok:false,detail:trend==='unknown'?'Price or EMA unverified':'Price at or below 200 EMA'}];
      }
      const r = rejOf(g), e = entryOf(g);
      return [
        ...(materialOnly ? [{label:'Material changes only',ok:materialCount(g)>0}]:[]),
        ...(watchOnly ? [{ label: 'Watchlist only', ok: r.mark === 'watchlist' }] : showMineRej ? [] : [{ label: 'Not rejected by you', ok: r.state !== 'hidden', detail: r.state === 'hidden' ? `rejected ${r.date}` : undefined }]),
        ...(entryOnly ? [{ label: 'At an entry', ok: e?.state === 'ENTRY', detail: e ? `${e.label}: ${e.note}` : 'price position still loading' }] : []),
        ...(noDanger ? [{ label: 'Forensic score not in the danger zone', ok: frOf(g)?.band !== 'DANGER', detail: frOf(g)?.score == null ? 'not scored, so it stays' : `${frOf(g)!.score}/100` }] : []),
      ];
    },
    shown: (key) => groups.some((g) => g.key === key),
  });
  const watchGroup = (g: Group, on: boolean) => setCbMark(g.ticker, g.market, on ? 'watchlist' : null, { company: g.company });
  const rejectGroup = (g: Group, on: boolean) => setCbMark(g.ticker, g.market, on ? 'rejected' : null, { company: g.company });

  const eligibleEvents=useMemo(()=>(data?.items??[]).filter(trendAndMarket),[data,trendAndMarket]);
  const checkedReports=useMemo(()=>eligibleEvents.filter(verifiedReport).length,[eligibleEvents]);
  const themes = useMemo(() => {
    const byTheme=new Map<string,TgItem[]>();
    for(const x of eligibleEvents){
      const matches=byTheme.get(x.theme);
      if(matches)matches.push(x);
      else byTheme.set(x.theme,[x]);
    }
    return (data?.themes??[]).flatMap(t=>{
      const matches=byTheme.get(t.theme);
      if(!matches)return [];
      const names=new Map(matches.map(x=>[tgKey(x),x.ticker]));
      const dates=matches.map(x=>x.sessionDate).sort();
      return [{...t,companies:names.size,events:matches.length,tickers:[...names.values()],firstSeen:dates[0],lastSeen:dates[dates.length-1]}];
    });
  }, [data,eligibleEvents]);

  const askAi = useCallback(async (ids: string[] | null, label: string) => {
    setAiBusy(label); setAiNote(null);
    try {
      const r = await fetch('/api/v1/transformational/ai', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(ids ? { ids } : { auto: true, market: mkt === 'ALL' ? undefined : mkt, sinceDays: days }) });
      const j = await r.json();
      if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      const got = new Map<string, any>((j.results || []).map((x: any) => [x.id, x.ai]));
      setData((d) => (d ? { ...d, items: d.items.map((x) => (got.has(x.id) ? { ...x, ai: got.get(x.id) } : x)) } : d));
      setAiNote(j.note || (j.read ? `AI read ${j.read} event${j.read === 1 ? '' : 's'}${j.failed?.length ? ` · ${j.failed.length} not answered (AI busy or out of credit)` : ''}.` : 'Nothing new for the AI to read — every event shown already has an AI read.'));
    } catch (e: any) { setAiNote(`AI read failed: ${String(e?.message || e)}`); }
    setAiBusy(null);
  }, [mkt, days]);

  const chip = (on: boolean, c: string = R.cyan): React.CSSProperties => ({ cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, border: `1px solid ${on ? c : R.border}`, color: on ? c : R.dim, background: on ? tint(c, 12) : 'transparent' });

  const kpi = useMemo(() => {
    const cos = groups.length;
    const trans = groups.filter((g) => g.items.some((x) => x.strength === 'TRANSFORMATIONAL')).length;
    const high = groups.filter((g) => chanceOf(g.best).label === 'HIGH').length;
    const fresh = groups.filter((g) => newSet.has(g.key)).length;
    const newThemes = themes.filter((t) => t.isNew).length;
    const aiCos = groups.filter((g) => g.items.some((x) => aiIsCurrent(x.ai))).length;   // zzz1278 — current-prompt reads only
    return { cos, trans, high, fresh, themes: themes.length, newThemes, aiCos };
  }, [groups, newSet, themes]);
  // zzz1229: companies on the board (current filters) with a Turnaround → Compounder read
  const taCount = useMemo(() => groups.filter((g) => g.items.some((x) => taById.has(x.id))).length, [groups, taById]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const focus=useMemo(()=>focusRows(groups.map((g,index)=>{
    const history=histories.get(g.key);
    const latest=history?.[history.length-1]?.report??g.items[0]??g.best;
    const caution=history?.find(e=>e.issue)?.issue;
    return {...companyFocus(latest,signals.get(g.key)??[],frOf(g)?.band==='DANGER',caution),
      onClick:()=>{
        setLimit(n=>Math.max(n,index+1));
        setOpenKey(g.key);
        requestAnimationFrame(()=>document.getElementById('tg-'+g.key)?.scrollIntoView({block:'start'}));
      }};
  })),[groups,histories,signals,frOf]);
  const [showCheck, setShowCheck] = useState(false);
  const shortHistory = data ? new Date(Date.parse(`${data.to}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10) : '';
  const collecting = !!(data?.historyFrom && data.historyFrom > data.from);
  const maxThemeCos = Math.max(1, ...themes.map((t) => t.companies));
  const clearFilters = () => {
    setTheme(null); setStrength(null); setNoDanger(false); setSmallMid(false); setUsQuality(false);
    setMbMin(null); setStrongOnly(false); setOnlyNew(false); setChainMin(null); setTurnOnly(false);
    setMaterialOnly(false); setPgelOnly(false); setCupidOnly(false); setEntryOnly(false); setWatchOnly(false); setQ('');
  };
  const sectionTitle: React.CSSProperties = { fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: R.faint, margin: '0 0 6px' };

  return (
    <div className="tg-page" style={{ padding: '14px 20px 28px', color: R.text, width: '100%', boxSizing: 'border-box' }}>
      <style>{`
        .tg-grid{display:grid;grid-template-columns:270px minmax(0,1fr);gap:16px;align-items:start}
        .tg-side{position:sticky;top:8px;display:flex;flex-direction:column;gap:12px}
        .tg-kpis{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:8px;margin:10px 0 14px}
        .tg-table{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}
        .tg-table th{position:sticky;top:0;background:var(--mc-bg-1);text-align:left;font-size:11px;letter-spacing:.5px;text-transform:uppercase;color:var(--mc-text-3);padding:8px 10px;border-bottom:2px solid var(--mc-bg-4);white-space:nowrap}
        .tg-table td{padding:9px 10px;border-bottom:1px solid var(--mc-bg-4);vertical-align:top}
        .tg-row{cursor:pointer}
        .tg-table td[colspan]>*{max-width:min(100%,calc(100vw - 90px));overflow-wrap:anywhere;position:sticky;left:8px}
        .tg-row:hover td{background:color-mix(in srgb, var(--mc-cyan) 6%, transparent)}
        .tg-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
        @media (max-width:1100px){.tg-grid{grid-template-columns:1fr}.tg-side{position:static}.tg-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}}
        @media (max-width:640px){.tg-hide-sm{display:none}.tg-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
      `}</style>

      {/* header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 900, margin: 0, letterSpacing: 0.2 }}>🧬 Transformational Gainers</h1>
          <div style={{ fontSize: 13, color: R.dim, marginTop: 2 }}>Events from AI Daily Gainers that can change future earnings · {scope?.market ?? 'India + USA'} · rolling {days} days</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {!scope && <button type="button" disabled={!!aiBusy} onClick={() => askAi(null, 'auto')} style={{ ...chip(true, R.violet), padding: '7px 14px', fontSize: 13, opacity: aiBusy ? 0.6 : 1 }}
            title="The AI reads the strongest events that have no AI read yet (up to 12 at a time, 60 a day; each event is read once).">
            {aiBusy === 'auto' ? '🤖 Reading…' : '🤖 AI multibagger read · top events'}
          </button>}
          <NavLink href="/ai-gainers" style={{ fontSize: 13, color: R.cyan, fontWeight: 700 }}>AI Daily Gainers →</NavLink>
        </div>
      </div>
      {state==='ok'&&data&&<>
        {lastError&&<p role="alert">Refresh failed. Showing the previous company board through {data.to}. Retrying automatically.</p>}
        <DecisionStrip title="Changes to investigate"
          scope={groups.length+' companies · '+groups.filter(g=>materialCount(g)>0).length+' with material changes · through '+data.to}
          cards={focus} empty="No matching events. Review the filters or widen the period."/>
      </>}
      <PgelExplainer />
      <CupidExplainer />
      {!scope && <CupidScanPanel market={mkt} />}
      {aiNote && <div style={{ fontSize: 12, color: R.dim, marginTop: 6 }}>{aiNote}</div>}
      {data && !scope && (() => {   // zzz1188 — when today's gainers arrive here
        const latest = (m: string) => (data.items || []).filter((x: any) => x.market === m).map((x: any) => x.sessionDate).sort().pop() || '—';
        return <div style={{ fontSize: 12, color: R.dim, marginTop: 6 }}>Latest session on the board: 🇮🇳 {latest('IN')} · 🇺🇸 {latest('US')}. Today's gainers arrive after their AI research: India after the 16:20 IST sweep (board updated ≈17:55, 19:15 and 22:55 IST), the US after the 17:30 ET sweep — or at once when you run the AI sweep on AI Daily Gainers.</div>;
      })()}
      {collecting && data && <div style={{ fontSize: 12, color: R.amber, marginTop: 6, fontWeight: 700 }}>⏳ Collecting history: available since {data.historyFrom} — the {days}-day window fills one session a day (complete about {new Date(Date.parse(`${data.historyFrom}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)}).</div>}
      {filling && <div style={{ fontSize: 12, color: R.cyan, marginTop: 6 }}>{filling}</div>}

      {/* zzz1171 — India / USA tabs at the top (also in the side panel), with company counts */}
      {data && state==='ok' && (['IN','US'] as const).filter(m=>mkt==='ALL'||m===mkt).map(m=>
        <div key={m} style={{fontSize:12}}><b>{m==='IN'?'India':'USA'}</b>
          <TrendControl gate={m==='IN'?indiaGate:usGate} symbols={[...data.items,...data.needsCheck,...(data.rejected??[])].filter(x=>x.market===m).map(x=>x.ticker)}/>
        </div>)}
      {data && scope && state==='ok' && <Coverage available={data.items.map(x=>x.ticker)} visible={groups.map(g=>g.ticker)}
        missing="without accepted events in this window" hidden="hidden by trend filters, other filters or marks" />}
      {data && scope && state==='ok' && <div style={{fontSize:13,lineHeight:1.6}}>
        {data.from} to {data.to} · {checkedReports} reports with a filing check · {pendingRows.length} pending · {rejectedRows.length} rejected or unverifiable.
        {data.items.length>0 && <button type="button" style={chip(false)} onClick={clearFilters}>Clear event filters</button>}
      </div>}
      {data && !scope && (
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          {(['ALL', 'IN', 'US'] as Mkt[]).map((m) => {
            // zzz1349 — the counts follow "Small & mid only" (owner: no large caps), like the list below them
            const n = new Set((data.items || []).filter((x) => passesTrend(x) && (m === 'ALL' || x.market === m) && (!smallMid || isSmallMid(x) || x.marketCap == null) && (!strongOnly || isStrong(x)) && (!usQuality || !usFails(x))).map((x) => `${x.market}:${x.ticker}`)).size;
            const on = mkt === m;
            return (
              <button key={m} type="button" onClick={() => setMkt(m)}
                style={{ cursor: 'pointer', fontSize: 14, fontWeight: 800, padding: '8px 16px', borderRadius: 8, border: `1px solid ${on ? R.cyan : R.border}`, color: on ? R.cyan : R.text, background: on ? tint(R.cyan, 12) : R.bg }}>
                {m === 'ALL' ? '🌐 India + USA' : m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'} <span style={{ color: R.faint, fontWeight: 700 }}>{n}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* KPI strip */}
      {state === 'ok' && data && <div className="tg-kpis">
        {[
          { k: 'Companies', v: kpi.cos, c: R.text, sub: `${groups.reduce((sum,g)=>sum+g.items.length,0)} reports · click: clear filters`, on: false,
            click: () => { clearFilters(); setMkt(scope?.market ?? 'ALL'); } },
          { k: 'Transformational', v: kpi.trans, c: R.green, sub: 'lasting change to earnings', on: strength === 'TRANSFORMATIONAL', click: () => setStrength((v) => (v === 'TRANSFORMATIONAL' ? null : 'TRANSFORMATIONAL')) },
          { k: `High ${MB_NAME.toLowerCase()}`, v: kpi.high, c: R.green, sub: `rules + AI · AI reviewed ${kpi.aiCos} of ${kpi.cos}`, on: mbMin === 'HIGH', click: () => setMbMin((v) => (v === 'HIGH' ? null : 'HIGH')) },
          { k: 'New this week', v: kpi.fresh, c: R.violet, sub: data?.historyFrom && data.historyFrom > shortHistory ? `history only since ${data.historyFrom} — 'new' settles after 2 weeks` : 'first seen in 7 days', on: onlyNew, click: () => setOnlyNew((v) => !v) },
          { k: '🔄 Turnarounds', v: taCount, c: R.violet, sub: 'new owner · licence · roll-out · debt repair · revival', on: turnOnly, click: () => setTurnOnly((v) => !v) },
          { k: '👁 Watchlist', v: watchCount, c: R.cyan, sub: 'companies you marked Watch · click: show only them', on: watchOnly, click: () => setWatchOnly((v) => !v) },
          { k: 'Themes', v: kpi.themes, c: R.cyan, sub: theme ? `showing: ${theme === OTHER_THEME ? 'Other' : theme} · click: all` : `${kpi.newThemes} new this week · pick one on the left`, on: !!theme, click: () => setTheme(null) },
          { k: 'Window', v: `${days}d`, c: R.text, sub: `${data ? `${data.from} → ${data.to}` : ''} · click: change`, on: days !== 60, click: () => setDays((d) => ({ 60: 30, 30: 14, 14: 7, 7: 60 } as Record<number, number>)[d] || 60) },
        ].map((t) => (
          <button type="button" key={t.k} onClick={t.click} style={{ cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'inherit', border: `1px solid ${t.on ? t.c : R.border}`, boxShadow: t.on ? `0 0 0 1px ${t.c}` : 'none', borderRadius: 10, padding: '10px 12px', background: t.on ? tint(t.c === R.text ? R.cyan : t.c, 8) : R.bg }}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: R.faint }}>{t.k}{t.on ? ' ✓' : ''}</div>
            <div style={{ fontSize: 24, fontWeight: 900, color: t.c, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{t.v}</div>
            <div style={{ fontSize: 11, color: R.dim }}>{t.sub}</div>
          </button>
        ))}
      </div>}

      {state === 'loading' && <div role="status" style={{ color: R.dim, fontSize: 13 }}>Loading company changes…{[1,2,3].map(i=><div key={i} style={{height:44,background:R.bg2,borderRadius:6,marginTop:8}}/>)}</div>}
      {state === 'error' && <div role="alert" style={{ color: R.red, fontSize: 13 }}>Could not load: {err} <button type="button" style={chip(false)} onClick={()=>void load()}>Retry</button></div>}

      {state === 'ok' && data && (
        <div className="tg-grid">
          {/* side: filters + themes */}
          <aside className="tg-side">
      <PhoneFold label="Filters, sort and themes" note={`${groups.length} companies`}>
            <div style={{ border: `1px solid ${R.border}`, borderRadius: 10, padding: 12, background: R.bg, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search company, ticker, theme…" style={{ fontSize: 13, padding: '7px 10px', borderRadius: 8, border: `1px solid ${R.border}`, background: R.bg2, color: R.text, width: '100%', boxSizing: 'border-box' }} />
              <div><div style={sectionTitle}>Market</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['ALL', 'IN', 'US'] as Mkt[]).map((m) => <button key={m} type="button" disabled={!!scope} style={chip(mkt === m)} onClick={() => setMkt(m)}>{m === 'ALL' ? 'All' : m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>)}
              </div></div>
              <div><div style={sectionTitle}>Period</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[60, 30, 14, 7].map((d) => <button key={d} type="button" style={chip(days === d)} onClick={() => setDays(d)}>{d}d</button>)}
              </div></div>
              <div><div style={sectionTitle}>Show</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" style={chip(smallMid, R.green)} onClick={() => setSmallMid((v) => !v)} title="India under ₹25,000 Cr, USA under $10B">Small & mid only</button>
                <button type="button" style={chip(strongOnly, R.green)} onClick={() => setStrongOnly((v) => !v)} title="Only Transformational events or High multibagger potential (both markets). Click to see every event.">💪 Strong only</button>
                <button type="button" style={chip(usQuality, R.green)} onClick={() => setUsQuality((v) => !v)} title="USA: $300M–$10B, price ≥ $5, ≥ $5M traded a day, NYSE / Nasdaq only, sales growth ≥ 15% or profitable, no pre-revenue biotech. Rows whose data is missing stay, marked.">🇺🇸 US quality</button>
                <button type="button" style={chip(entryOnly, R.green)} onClick={() => setEntryOnly((v) => !v)} title="Only companies in an uptrend whose price is just above its 21-day EMA, 50-day or 200-day average and not extended">🎯 At an entry · {entryCount}</button>
                <button type="button" data-testid="tg-no-danger" style={chip(noDanger, R.red)} onClick={() => setNoDanger((v) => !v)} title="Leaves out companies with a forensic score of 40 or less: they look like companies that later went bankrupt. Companies without a score stay.">🛡 Hide danger · {dangerCount}</button>
                <button type="button" style={chip(onlyNew, R.violet)} onClick={() => setOnlyNew((v) => !v)}>🆕 New this week</button>
                <button type="button" style={chip(turnOnly, R.violet)} onClick={() => setTurnOnly((v) => !v)}
                  title="Turnaround → Compounder: a new owner, a new brand licence, a format roll-out, a funding repair or loss → profit — with the six-stage clock, survival / dilution / governance gates and the next proof">🔄 Turnarounds · {taById.size}</button>
                <button type="button" style={chip(pgelOnly, R.green)} onClick={() => setPgelOnly((v) => !v)}
                  title="Only companies whose Next PGEL score (the 10-test PG Electroplast framework) is 60 or more">🧬 Next PGEL ≥ {PGEL_MIN_FILTER} · {Object.values(data?.pgel || {}).filter((p) => !p.na && p.score >= PGEL_MIN_FILTER).length}</button>
                <button type="button" style={chip(cupidOnly, R.green)} onClick={() => setCupidOnly((v) => !v)}
                  title="Only companies whose Next Cupid score (12 traits from Cupid's 36x run) is 65 or more">🧪 Next Cupid ≥ {CUPID_MIN_FILTER} · {Object.values(data?.cupid || {}).filter((p) => !p.na && p.score >= CUPID_MIN_FILTER).length}</button>
              </div></div>
              <div><div style={sectionTitle}>Strength</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['TRANSFORMATIONAL', 'INFLECTION', 'NOTABLE'] as TgStrength[]).map((x) => <button key={x} type="button" style={chip(strength === x, STRENGTH_COLOR[x])} onClick={() => setStrength((v) => (v === x ? null : x))}>{STRENGTH_WORD[x]}</button>)}
              </div></div>
              <div><div style={sectionTitle}>{MB_NAME} at least</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['HIGH', 'MEDIUM', 'LOW'] as MbLabel[]).map((x) => <button key={x} type="button" style={chip(mbMin === x, MB_COLOR[x])} onClick={() => setMbMin((v) => (v === x ? null : x))}>{MB_WORD[x]}</button>)}
              </div></div>
              <div><div style={sectionTitle} title="Your research chain: advantage (a named, filed event) → material (big enough for earnings) → timing (the change starts now) → per share (no dilution, cash backs profit, debt) → price room (P/E, 3-month run). Milestones and invalidation are yours to write.">Evidence chain</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[5, 4, 3].map((n) => <button key={n} type="button" style={chip(chainMin === n, n === 5 ? R.green : n === 4 ? R.cyan : R.amber)} onClick={() => setChainMin((v) => (v === n ? null : n))} title={n === 5 ? 'all 5 stages met' : n === 4 ? `at least ${n} met, none failing` : `at least ${n} met, at most one failing`}>{n === 5 ? 'All 5 ✓' : `${n}+ ✓`}</button>)}
              </div><div style={{ fontSize: 11, color: R.faint, marginTop: 4 }}>{data?.items ? `${eligibleEvents.filter((x) => (x.chain?.met ?? 0) >= 4 && (x.chain?.missing ?? 1) === 0).length} events with 4+ met and none failing` : ''}</div></div>
              <div><div style={sectionTitle}>Sort</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" aria-pressed={sort==='materiality'} style={chip(sort==='materiality')} onClick={()=>setSort('materiality')}>Materiality</button>
                {scope && <button type="button" style={chip(sort === 'source')} onClick={()=>setSort('source')}>Original order</button>}
                <button type="button" style={chip(sort === 'entry')} onClick={() => setSort('entry')} title="Price near support first, then the newest event">🎯 Entry first</button>
                <button type="button" style={chip(sort === 'newest')} onClick={() => setSort('newest')}>Newest</button>
                <button type="button" style={chip(sort === 'chance')} onClick={() => pickSort('chance')} title="Overall multibagger score (rules + AI), highest first; click again to flip">{MB_NAME} {sort === 'chance' ? (sortDesc ? '↓' : '↑') : ''}</button>
                <button type="button" style={chip(sort === 'move')} onClick={() => pickSort('move')} title="The day's move; click again to flip">Move {sort === 'move' ? (sortDesc ? '↓' : '↑') : ''}</button>
                <button type="button" style={chip(sort === 'since')} onClick={() => pickSort('since')} title="Move since the company was added to this board; click again to flip">Since added {sort === 'since' ? (sortDesc ? '↓' : '↑') : ''}</button>
                <button type="button" style={chip(sort === 'pgel')} onClick={() => pickSort('pgel')} title="Next PGEL score, highest first; click again to flip">🧬 Next PGEL {sort === 'pgel' ? (sortDesc ? '↓' : '↑') : ''}</button>
                <button type="button" style={chip(sort === 'cupid')} onClick={() => pickSort('cupid')} title="Next Cupid score, highest first; click again to flip">🧪 Next Cupid {sort === 'cupid' ? (sortDesc ? '↓' : '↑') : ''}</button>
              </div></div>
              <div><div style={sectionTitle} title="Same Watchlist / Rejected marks as Conviction Beats and the Decision Logbook. A rejected company comes back by itself when it has a new event after the day you rejected it.">Your marks</div><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" style={chip(watchOnly, R.cyan)} onClick={() => setWatchOnly((v) => !v)}>👁 Watchlist only ({watchCount})</button>
                <button type="button" style={chip(showMineRej, R.red)} onClick={() => setShowMineRej((v) => !v)}>{showMineRej ? 'Hide rejected' : `Show rejected (${rejHidden})`}</button>
              </div></div>
            </div>
            <div style={{ border: `1px solid ${R.border}`, borderRadius: 10, padding: 12, background: R.bg }}>
              <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between' }}><span>Themes</span>{theme && <button type="button" onClick={() => setTheme(null)} style={{ fontSize: 11, color: R.cyan, background: 'none', border: 'none', cursor: 'pointer' }}>clear ✕</button>}</div>
              {themes.length === 0 && <div style={{ fontSize: 12, color: R.dim }}>No themes yet.</div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {themes.map((t) => {
                  const c = t.isNew ? R.violet : t.structural ? R.green : R.cyan;
                  return (
                    <button key={t.theme} type="button" onClick={() => setTheme((v) => (v === t.theme ? null : t.theme))}
                      title={`${t.companies} companies, ${t.events} events · first ${t.firstSeen} · latest ${t.lastSeen} · ${t.tickers.slice(0, 12).join(', ')}`}
                      style={{ textAlign: 'left', cursor: 'pointer', border: `1px solid ${theme === t.theme ? c : 'transparent'}`, background: theme === t.theme ? tint(c, 10) : 'transparent', borderRadius: 6, padding: '4px 6px', color: R.text }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 12, fontWeight: 700 }}>
                        <span>{t.isNew ? '🆕 ' : ''}{t.structural ? '★ ' : ''}{t.theme === OTHER_THEME ? 'Other' : t.theme}</span>
                        <span style={{ color: R.faint, fontVariantNumeric: 'tabular-nums' }}>{t.companies}</span>
                      </div>
                      <div style={{ height: 4, borderRadius: 2, background: tint(c, 18), marginTop: 3 }}><div style={{ height: 4, borderRadius: 2, width: `${Math.round((t.companies / maxThemeCos) * 100)}%`, background: c }} /></div>
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 11, color: R.faint, marginTop: 8 }}>★ structural theme · 🆕 first seen this week</div>
            </div>
      </PhoneFold>
          </aside>

          {/* results */}
          <section style={{ minWidth: 0 }}>
            <div style={{marginBottom:10,fontSize:13,lineHeight:1.55}}>
              <label><input type="checkbox" checked={materialOnly} onChange={e=>setMaterialOnly(e.target.checked)}/> Material changes only</label>
              <div style={{color:R.dim}}>AI Daily Gainers · {data.from} to {data.to} · updated {data.generatedAt??'time unavailable'}</div>
              <details><summary style={{cursor:'pointer'}}>How materiality works</summary>
                Rank by distinct signals per company, then newest event. Check both gains and setbacks across the full company history.
                Each of these counts once within 90 days of the board date — sales ±25%, earnings ±40% or a swing to loss,
                margin ±2 pp, orders ≥10% of estimated annual sales, commissioned capacity, revisions or setbacks and credit changes.
                An ownership change of at least 1 pp also counts if the latest quarter ended within 180 days.
                Market moves, forecasts and unquantified bids earn no points. Read the dated sources before relying on a signal.
              </details>
            </div>
            <WhyMissing testId="tg-why" check={whyCheck} scope={JSON.stringify([F,days,materialOnly,indiaGate.enabled,usGate.enabled,indiaGate.stage?.enabled,indiaGate.stage?.loading,usGate.stage?.loading,indiaGate.data?.at,usGate.data?.at,watchOnly, entryOnly, noDanger, showMineRej, groups.map((g) => g.key).join()])} style={{ marginBottom: 10 }} />
            {groups.length === 0 ? (
              <div style={{ fontSize: 13, color: R.dim, padding: 16, border: `1px dashed ${R.border}`, borderRadius: 10 }}>
                No events match these filters.{scope && data.items.length === 0 ? " No accepted reports for these companies in this window." : data.items.length === 0 ? ' The board fills from each day’s gainers research and grows by one session a day until it holds 60 days.' : <button type="button" style={{ marginLeft: 10, border: '1px solid var(--mc-border-2)', borderRadius: 8, background: 'transparent', color: 'var(--mc-text-1)', fontWeight: 700, fontSize: 13, padding: '4px 10px', cursor: 'pointer' }} onClick={clearFilters}>Remove the filters</button>}
              </div>
            ) : (
              <div style={{ border: `1px solid ${R.border}`, borderRadius: 10, overflow: 'hidden', background: R.bg }}>
                {sinceStats && (
                  <div title="For the companies in the list below (current filters): the share's move from the close of the first session each company appeared on this board to the latest close. Free daily prices; no AI." style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'baseline', padding: '8px 12px', borderBottom: `1px solid ${R.border}`, fontSize: 12.5, color: R.dim, fontVariantNumeric: 'tabular-nums' }}>
                    <b style={{ color: R.text }}>📈 Since added (this list)</b>
                    <span>{sinceStats.n} of {groups.length} tracked · Yahoo / NSE closes</span>
                    <span>average <b style={{ color: sinceStats.avg >= 0 ? R.green : R.red }}>{sinceStats.avg >= 0 ? '+' : ''}{sinceStats.avg}%</b></span>
                    <span>median <b style={{ color: sinceStats.median >= 0 ? R.green : R.red }}>{sinceStats.median >= 0 ? '+' : ''}{sinceStats.median}%</b></span>
                    <span><b style={{ color: R.text }}>{sinceStats.up}</b> of {sinceStats.n} up ({Math.round((sinceStats.up / sinceStats.n) * 100)}%)</span>
                    <span>best {sinceStats.best >= 0 ? '+' : ''}{sinceStats.best}% · worst {sinceStats.worst}%</span>
                  </div>
                )}
                {(data?.track?.markets || []).filter((t) => (mkt === 'ALL' || t.market === mkt) && t.n >= 30).map((t) => (
                  <div key={t.market} data-testid="tg-track" title={`Every company on the 60-day board that has been there for 10+ sessions, not only the ones shown. Move from the close of its first day on the board, minus the ${t.index} over the same days. Today's rules applied to stored events; one short market phase; past moves say nothing certain about the next ones.`}
                    style={{ padding: '9px 12px', borderBottom: `1px solid ${R.border}`, fontSize: 12.5, lineHeight: 1.5, color: R.dim, background: R.bg2 }}>
                    <b style={{ color: R.text }}>{t.market === 'IN' ? '🇮🇳' : '🇺🇸'} Does this board work?</b>{' '}
                    {t.n} companies, about {t.sessions} sessions: typical move against the {t.index}{t.costPct ? ` after ${t.costPct}% trading costs` : ''} <b style={{ color: (t.excess ?? 0) >= 0 ? R.green : R.red }}>{(t.excess ?? 0) >= 0 ? '+' : ''}{t.excess} points</b>, {t.beat}% beat it.{' '}
                    By score: {t.bands.map((b) => `${b.band[0]}${b.band.slice(1).toLowerCase()} ${b.excess == null ? '—' : `${b.excess >= 0 ? '+' : ''}${b.excess}`} (${b.n})`).join(' · ')}.{' '}
                    <b style={{ color: R.text }}>{t.verdict}</b>
                  </div>
                ))}
                <div style={{ overflowX: 'auto' }}>
                  <table className="tg-table">
                    <thead><tr>
                      <th>Company</th><th style={{ cursor: 'pointer' }} onClick={() => setSort('entry')} title="Where the price is against its 21-day EMA, 50-day and 200-day averages at the last screener prices. Click: entries first.">Entry {sort === 'entry' ? '↓' : '⇅'}</th><th style={{ cursor: 'pointer' }} onClick={() => pickSort('cupid')} title="Next Cupid score (12 traits from Cupid's 36x run; ⚡ = demand and capacity converging) — re-scored after each result; click to sort, again to flip">Next Cupid {sort === 'cupid' ? (sortDesc ? '↓' : '↑') : '⇅'}</th><th style={{ cursor: 'pointer' }} onClick={() => pickSort('pgel')} title="Next PGEL score (10 tests from the PG Electroplast journey) — click to sort, again to flip">Next PGEL {sort === 'pgel' ? (sortDesc ? '↓' : '↑') : '⇅'}</th><th className="tg-hide-sm">Theme</th><th>What changed</th><th className="tg-hide-sm">Growth (latest quarter)</th><th style={{ cursor: 'pointer' }} onClick={() => pickSort('chance')} title="Overall multibagger score (rules + AI) — click to sort, again to flip">{MB_NAME} {sort === 'chance' ? (sortDesc ? '↓' : '↑') : '⇅'}</th><th className="tg-hide-sm" style={{ cursor: 'pointer' }} onClick={() => pickSort('move')} title="Sort by the day's move (click again to flip)">Move {sort === 'move' ? (sortDesc ? '↓' : '↑') : '⇅'}</th><th className="tg-hide-sm" style={{ cursor: 'pointer' }} onClick={() => pickSort('since')} title="Share move from the close of the first session the company appeared on this board to the latest close — click to sort (again to flip)">Since added {sort === 'since' ? (sortDesc ? '↓' : '↑') : '⇅'}</th><th className="tg-hide-sm">Session</th>
                    </tr></thead>
                    <tbody>
                      {groups.slice(0,limit).map((g) => {
                        const x = g.best; const f = x.facts; const open = openKey === g.key;
                        const rj = rejOf(g);
                        const history=histories.get(g.key) ?? [];
                        const firstIssue=history.find(e=>e.issue);
                        const dm = marginDeltaOf(f);   // zzz1276 — null on a tiny / loss-making base
                        return (
                          <Fragment key={g.key}>
                            <tr id={'tg-'+g.key} className="tg-row" onClick={() => setOpenKey(open ? null : g.key)} style={{ boxShadow: `inset 3px 0 0 ${STRENGTH_COLOR[x.strength]}`, opacity: rj.state === 'hidden' ? 0.45 : 1 }}>
                              <td style={{ minWidth: 170 }}>
                                <div style={{ fontWeight: 900, fontSize: 14 }}><button type="button" aria-expanded={open} aria-label={'Review '+g.ticker} style={{background:'none',color:'inherit',font:'inherit',border:0,cursor:'pointer',padding:0}}>{open?'▾':'▸'} {g.ticker}</button> <AdrBadge label ticker={g.ticker} market={g.market} exchange={venues.get(g.ticker)}/> {newSet.has(g.key) && <span style={{ fontSize: 10, fontWeight: 800, color: R.violet, border: `1px solid ${R.violet}`, borderRadius: 999, padding: '0 5px', marginLeft: 4 }}>NEW</span>}</div>
                                <div style={{ fontSize: 12, color: R.dim }}>{g.market === 'IN' ? '🇮🇳' : '🇺🇸'} {g.company}</div>
                                <div style={{ fontSize: 11, color: R.faint }}>{fmtCap(x)}</div>
                                <div style={{fontSize:12,color:materialCount(g)?R.cyan:R.dim,whiteSpace:'normal'}}>{materialCount(g)?materialCount(g)+' material · '+signals.get(g.key)?.[0]:'Materiality unresolved'}</div>
                                {firstIssue && <strong style={{fontSize:12,color:R.amber}}>Review {firstIssue.issue?.toLowerCase()} · {firstIssue.report.eventDate ?? 'undated'}</strong>}
                                <div data-testid="tg-forensic" style={{ fontSize: 11, color: R.dim, marginTop: 3 }}>{((f) => (f ? <ForensicChip f={f} label="🛡 Forensic" /> : '🛡 …'))(frOf(g))}</div>
                                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                                  {rj.state === 'hidden' && <span style={{ fontSize: 10, fontWeight: 800, color: R.red }}>✕ Rejected {rj.date}</span>}
                                  {rj.state === 'resurfaced' && <span style={{ fontSize: 10, fontWeight: 800, color: R.amber }} title="You rejected it; it has a new event on the board since then">✕ Rejected {rj.date} · new event since</span>}
                                  {rj.mark === 'watchlist' && <span style={{ fontSize: 10, fontWeight: 800, color: R.cyan }}>👁 Watching</span>}
                                  {rj.mark === 'bought' && <span style={{ fontSize: 10, fontWeight: 800, color: R.green }}>● Bought</span>}
                                  {!rj.state && <button type="button" onClick={(e) => { e.stopPropagation(); watchGroup(g, rj.mark !== 'watchlist'); }} title={rj.mark === 'watchlist' ? 'Remove from your watchlist (also on Conviction Beats / Decision Logbook)' : 'Watch: mark this company Watchlist (same mark as Conviction Beats / Decision Logbook)'} style={{ fontSize: 10, fontWeight: 800, color: R.cyan, background: 'none', border: `1px solid ${R.cyan}`, borderRadius: 999, padding: '0 7px', cursor: 'pointer' }}>{rj.mark === 'watchlist' ? 'Unwatch' : '👁 Watch'}</button>}
                                  <button type="button" onClick={(e) => { e.stopPropagation(); rejectGroup(g, !rj.state); }} title={rj.state ? 'Undo the reject (also clears it on Conviction Beats and the Decision Logbook)' : 'Reject: hide this company here (and mark it Rejected on Conviction Beats / Decision Logbook). It comes back if a new event is filed.'} style={{ fontSize: 10, fontWeight: 800, color: rj.state ? R.cyan : R.red, background: 'none', border: `1px solid ${rj.state ? R.cyan : R.red}`, borderRadius: 999, padding: '0 7px', cursor: 'pointer' }}>{rj.state ? 'Undo' : '✕ Reject'}</button>
                                </div>
                              </td>
                              <td style={{ minWidth: 96, fontSize: 12 }}>
                                {(() => { const e = entryOf(g); if (!e) return <span style={{ color: R.faint }}>…</span>;
                                  return <span title={`${e.note}${e.stage != null ? ` · weekly Stage ${e.stage}` : ''}`}><b style={{ color: EN_COLOR[e.state] }}>{e.label}</b><div style={{ fontSize: 11, color: R.faint }}>{e.state === 'EXTENDED' ? 'wait for a pullback' : e.stage != null && !e.label.startsWith('Stage') ? `Stage ${e.stage}` : ''}</div></span>; })()}
                              </td>
                              <td style={{ minWidth: 92 }}><CupidChip c={data.cupid?.[g.key]} hist={data.patternHist?.[g.key]?.c} onOpen={() => setOpenKey(open ? null : g.key)} /></td>
                              <td style={{ minWidth: 92 }}><PgelChip p={data.pgel?.[g.key]} onOpen={() => setOpenKey(open ? null : g.key)} /><HistTagP h={data.patternHist?.[g.key]?.p} /></td>
                              <td className="tg-hide-sm" style={{ minWidth: 140 }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: R.cyan }}>{x.theme === OTHER_THEME ? 'Other' : x.theme}</span>
                                <div style={{ fontSize: 11, fontWeight: 800, color: STRENGTH_COLOR[x.strength], marginTop: 3 }}>{STRENGTH_WORD[x.strength]}</div>
                              </td>
                              <td style={{ minWidth: 260 }}>
                                <div style={{ fontSize: 11, fontWeight: 800, color: R.faint, textTransform: 'uppercase', letterSpacing: 0.4 }}>{tgKindWord(x.kind)}{g.items.length > 1 ? ` · ${eventHistory(g.items).length} distinct records · ${g.items.length} reports` : ''}</div>
                                <div className="tg-clamp" style={{ fontWeight: 700, lineHeight: 1.4 }}>{x.headline}</div>
                                <div className="tg-clamp" style={{ fontSize: 12, color: R.dim, marginTop: 2 }}>{x.signals.slice(0, 3).join(' · ')}</div>
                                {x.orderToRevenuePct != null && <div style={{ fontSize: 12, fontWeight: 700, color: x.orderToRevenuePct >= 25 ? R.green : R.dim, marginTop: 2 }}>Order ≈ {x.orderToRevenuePct}% of a year’s revenue · {x.durationYears ? 'multi-year contract' : 'verify term'} · sales timing unresolved</div>}
                                {x.chain && <ChainChips chain={x.chain} />}
                                {x.market === 'US' && x.usGate && (x.usGate.missing.length > 0 || x.usGate.fails.length > 0) && (
                                  <div style={{ fontSize: 11, marginTop: 4, color: x.usGate.fails.length ? R.red : R.amber }} title="US quality filters">
                                    {x.usGate.fails.length ? `US quality: fails ${x.usGate.fails.join(', ')}` : `US quality: no data for ${x.usGate.missing.join(', ')} (not checked)`}
                                  </div>
                                )}
                                {taById.has(x.id) && <div style={{ marginTop: 4 }} onClick={(e) => e.stopPropagation()}><TurnaroundBadge ta={taById.get(x.id)!} compact /></div>}
                              </td>
                              <td className="tg-hide-sm" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontSize: 12 }}>
                                <div>Sales <b style={{ color: (f.revenueYoY ?? 0) >= 25 ? R.green : R.text }}>{pct(f.revenueYoY)}</b></div>
                                <div>Profit <b style={{ color: (f.patYoY ?? 0) >= 40 ? R.green : R.text }}>{pct(f.patYoY)}</b></div>
                                {dm != null && <div>Margin <b style={{ color: dm >= 3 ? R.green : R.text }}>{`${dm >= 0 ? '+' : ''}${dm.toFixed(1)}pt`}</b></div>}
                                {x.factsNote && <div style={{ fontSize: 11, color: R.amber }}>{x.factsNote}</div>}
                                <div style={{ fontSize: 11, color: R.faint }}>{x.factsSource === 'screener' ? `stock screener${x.factsPeriod ? ` · ${x.factsPeriod}` : ''} · profit = EPS growth` : x.factsSource === 'filing' ? 'from the results filing' : 'no results figures yet'}</div>
                              </td>
                              <td style={{ minWidth: 190 }} onClick={(e) => e.stopPropagation()}><MbChip mb={x.mb} ai={x.ai} compact /></td>
                              <td className="tg-hide-sm" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontSize: 12 }}>
                                <div style={{ color: (x.movePct ?? 0) >= 0 ? R.green : R.red, fontWeight: 800 }}>{pct(x.movePct)} <span style={{ color: R.faint, fontWeight: 400 }}>{x.moveWindow}</span></div>
                                <div style={{ color: R.faint }}>3M {pct(x.returns.m3)}</div>
                              </td>
                              <td className="tg-hide-sm" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontSize: 12 }}>
                                {(() => { const sa = sinceOf(g); const on = addedOn.get(g.key) || g.items[g.items.length - 1].sessionDate;
                                  if (sa === undefined) return <span style={{ color: R.faint }}>…</span>;
                                  if (!sa) return <span style={{ color: R.faint }} title="No daily price for the added session">—</span>;
                                  return (<span title={`Close ${sa.base} on ${sa.baseDate} → ${sa.last} on ${sa.lastDate} (${sa.sessions} sessions)`}>
                                    <b style={{ color: sa.sessions === 0 ? R.faint : sa.pct >= 0 ? R.green : R.red }}>{sa.sessions === 0 ? 'today' : `${sa.pct >= 0 ? '+' : ''}${sa.pct}%`}</b>
                                    <div style={{ color: R.faint, fontSize: 11 }}>from {on}</div></span>); })()}
                              </td>
                              <td className="tg-hide-sm" style={{ whiteSpace: 'nowrap', fontSize: 12, color: R.dim }}>{g.items[0].sessionDate}<div style={{ color: R.faint }}>{open ? '▲ less' : '▼ more'}</div></td>
                            </tr>
                            {open && (
                              <tr><td colSpan={11} style={{ background: R.bg2, padding: '10px 14px' }}>
                                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, marginBottom: 6 }}>
                                  <NavLink href={`/charts?m=${g.market}&t=${encodeURIComponent(g.ticker)}`} style={{ color: R.cyan, fontWeight: 700 }}>Open chart →</NavLink>
                                  <NavLink href={`/ai-gainers?market=${g.market}`} style={{ color: R.cyan, fontWeight: 700 }}>AI Daily Gainers →</NavLink>
                                  {x.themeWhy && <span style={{ color: R.faint }}>Theme from {x.themeWhy}</span>}
                                </div>
                                <CompanyChangesPanel history={history} extra={data.changes?.[g.key]} signals={signals.get(g.key)??[]} asOf={data.generatedAt??data.to}/>
                                {((f) => f && <ForensicPanel f={f} style={{ marginBottom: 8 }} />)(frOf(g))}
                                <details style={{ fontSize: 12.5, marginBottom: 6 }}>
                                  <summary style={{ cursor: 'pointer', color: R.cyan, fontWeight: 700 }}>📄 One-page investment case — answer before buying</summary>
                                  <ol style={{ margin: '4px 0 0', paddingLeft: 20, lineHeight: 1.55 }}>{ONE_PAGE_CASE.map((q) => <li key={q}>{q}</li>)}</ol>
                                  <div style={{ color: R.faint, marginTop: 2 }}>Record the trigger, expected earnings effect, valuation range, position size and what would invalidate the case — so the decision can be checked honestly later.</div>
                                </details>
                                <CupidPanel c={data.cupid?.[g.key]} hist={data.patternHist?.[g.key]?.c} />
                                <PgelPanel p={data.pgel?.[g.key]} />
                                <nav style={{display:'flex',gap:15,flexWrap:'wrap',margin:'8px 0'}}>
                                  <button type="button" style={chip(false)} onClick={()=>openChartList(g.market,scope?.symbols ?? [g.ticker],g.ticker,scope?.label ?? g.ticker+' · '+days+'d events','/business-change?view=proof&eventDays='+days,scope?.exchanges)}>Check Proof for {g.ticker}{scope && scope.symbols.length>1 ? " with selection" : ""} →</button>
                                  <NavLink href={`/concall-intel?tab=library&market=${g.market}&ticker=${encodeURIComponent(g.ticker)}`} style={{color:R.cyan}}>Company Library →</NavLink>
                                  <NavLink href={`/bets?market=${g.market}&symbol=${encodeURIComponent(g.ticker)}`} style={{color:R.cyan}}>Review Bets →</NavLink>
                                </nav>
                                <b>Evidence timeline · earliest first</b>
                                <div style={{fontSize:12,color:R.dim}}>All accepted reports for this issuer in the window, including updates hidden by filters. Matching dated reports grouped. Separate projects can overlap. The session move alone cannot establish cause.</div>
                                {history.map(({items,key,report:it,previous,issue,review}) => {
                                  return (
                                  <div key={key} style={{ padding: '8px 0', borderTop: `1px dashed ${R.border}` }}>
                                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 12, color: R.faint }}>
                                      <b style={{ color: R.text }}>{tgKindWord(it.kind)}</b>
                                      <b>{issue ? 'Check '+issue.toLowerCase() : evidenceLabel(it)}</b>
                                      {verifiedReport(it) && <span>Filing checked · event supported</span>}
                                      {previous && <b>Same reference as {previous} · {issue ? 'check amended terms' : 'compare terms before counting another award'}</b>}
                                      {!it.eventDate && <span>Publication date unavailable</span>}
                                      <span>session {it.sessionDate}{it.eventDate ? ` · report ${it.eventDate}` : ''}</span>
                                      <span style={{ color: it.evidence === 'official' ? R.green : R.amber }}>{it.evidence === 'official' ? '✓ company filing' : '⚠ press only — verify'}</span>
                                      {it.durationYears && it.kind!=='ORDERS' && <span>multi-year · sales timing unresolved</span>}
                                      {it.materiality && <span>materiality {String(it.materiality).toLowerCase()}</span>}
                                      {items.length>1 && <span>{items.length-1} repeat report(s) · no additional confirmation assumed</span>}
                                      {items.filter(x=>x!==it).map(x=><span key={x.id}>{x.sessionDate} {x.evidence} {x.sourceUrl && /^https?:\/\//.test(x.sourceUrl) && <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer">source ↗</a>}</span>)}
                                      {it.sourceUrl && /^https?:\/\//.test(it.sourceUrl) && <a href={it.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: R.cyan }}>source ↗</a>}
                                      {!aiIsCurrent(it.ai) && <button type="button" disabled={!!aiBusy} onClick={() => askAi([it.id], it.id)} style={{ ...chip(false, R.violet), padding: '1px 8px', fontSize: 11 }}>{aiBusy === it.id ? '🤖 reading…' : '🤖 Ask AI'}</button>}
                                    </div>
                                    <div style={{ fontSize: 14, fontWeight: 700, marginTop: 3, lineHeight: 1.4 }}>{it.headline}</div>
                                    {it.whatChanged && it.whatChanged !== it.headline && <div style={{ fontSize: 13, color: R.dim, marginTop: 2, lineHeight: 1.45 }}>{it.whatChanged}</div>}
                                    {it.signals.length > 0 && <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 5 }}>
                                      {it.signals.map((sg) => <span key={sg} style={{ fontSize: 11, padding: '1px 7px', borderRadius: 999, background: tint(R.green, 8), border: `1px solid ${R.border}` }}>{sg}</span>)}
                                    </div>}
                                    {it.quote && <div style={{ fontSize: 12, color: R.faint, marginTop: 5, fontStyle: 'italic', lineHeight: 1.45 }}>“{it.quote}”</div>}
                                    <Materiality item={it} review={review}/>
                                    <EventReaction key={it.id+it.sourceUrl} item={it}/>
                                    <div style={{ marginTop: 6 }}><MbChip mb={it.mb} ai={it.ai} /></div>
                                    {(it.research || []).length > 0 && (
                                      <div style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.5 }}>
                                        <b style={{ color: R.amber }}>🔎 Research before concluding:</b>
                                        <ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{(it.research || []).map((q) => <li key={q}>{q}</li>)}</ul>
                                      </div>
                                    )}
                                  </div>
                                ); })}
                              </td></tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {groups.length>limit&&<button type="button" style={chip(false)} onClick={()=>setLimit(n=>n+40)}>Show {Math.min(40,groups.length-limit)} more · {limit} of {groups.length}</button>}
              </div>
            )}
            {pendingRows.length > 0 && (
              <div style={{ marginTop: 12, border: `1px solid ${R.border}`, borderRadius: 10, background: R.bg, padding: '10px 12px' }}>
                <button type="button" onClick={() => setShowCheck((v) => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: R.amber, fontWeight: 800, fontSize: 13, padding: 0 }}>
                  {showCheck ? '▲' : '▼'} Waiting for verification ({pendingRows.length}) — the shown text does not back the label yet; each is checked against the company's filing and accepted or rejected
                </button>
                {/* zzz1233 — settle them now: criteria first, then the filing + AI check (≤ 80 a day) */}
                <button type="button" disabled={!!verBusy} onClick={async () => {
                  setVerBusy('Checking each against its filing…');
                  try {
                    const r = await fetch('/api/v1/transformational/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(280_000) });
                    const j = await r.json();
                    setVerBusy(j?.ok ? `Done: ${j.accepted} accepted, ${j.rejected} rejected, ${j.unverifiable} not verifiable${j.pending ? `, ${j.pending} left` : ''}${j.note ? ` — ${j.note}` : ''}` : `Failed: ${j?.error || r.status}`);
                    await load();
                  } catch (e: any) { setVerBusy(`Failed: ${String(e?.message || e).slice(0, 80)}`); }
                }} style={{ marginLeft: 10, fontSize: 11.5, fontWeight: 800, padding: '3px 10px', borderRadius: 6, border: `1px solid ${R.cyan}`, color: R.cyan, background: 'transparent', cursor: verBusy ? 'wait' : 'pointer' }}>✓ Verify now</button>
                {verBusy && <span style={{ marginLeft: 8, fontSize: 11.5, color: R.dim }}>{verBusy}</span>}
                {showCheck && <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {pendingRows.map((x) => (
                    <div key={x.id} style={{ fontSize: 12, borderTop: `1px dashed ${R.border}`, paddingTop: 6 }}>
                      <b>{x.ticker}</b> <AdrBadge label ticker={x.ticker} market={x.market} exchange={venues.get(x.ticker)}/> <span style={{ color: R.dim }}>{x.market === 'IN' ? '🇮🇳' : '🇺🇸'} {x.company} · labelled {tgKindWord(x.kind)} · {x.sessionDate}</span>
                      <div style={{ color: R.amber }}>⚠ {x.needsCheck}</div>
                      <div style={{ color: R.dim }} className="tg-clamp">{x.headline}</div>
                      {x.sourceUrl && /^https?:\/\//.test(x.sourceUrl) && <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: R.cyan }}>open the filing ↗</a>}
                    </div>
                  ))}
                </div>}
              </div>
            )}
            {(rejectedRows.length) > 0 && (
              <div style={{ marginTop: 12, border: `1px solid ${R.border}`, borderRadius: 10, background: R.bg, padding: '10px 12px' }}>
                <button type="button" onClick={() => setShowRej((v) => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: R.dim, fontWeight: 800, fontSize: 13, padding: 0 }}>
                  {showRej ? '▲' : '▼'} Checked and not accepted ({rejectedRows.length}) — rejected under the criteria, or the filing could not be read{checkedReports ? ` · ${checkedReports} reports with a filing check before list filters` : ''}
                </button>
                {showRej && <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {rejectedRows.map((x) => (
                    <div key={x.id} style={{ fontSize: 12, borderTop: `1px dashed ${R.border}`, paddingTop: 6 }}>
                      <b>{x.ticker}</b> <AdrBadge label ticker={x.ticker} market={x.market} exchange={venues.get(x.ticker)}/> <span style={{ color: R.dim }}>{x.market === 'IN' ? '🇮🇳' : '🇺🇸'} {x.company} · labelled {tgKindWord(x.kind)} · {x.sessionDate}</span>
                      <div style={{ color: x.verify?.verdict === 'NOT_VERIFIABLE' ? R.amber : R.red }}>{x.verify?.verdict === 'NOT_VERIFIABLE' ? '◌ Not verifiable' : '✗ Rejected'} ({x.verify?.by === 'ai' ? 'filing + AI check' : 'criteria'}): {x.verify?.reason}</div>
                      <div style={{ color: R.dim }} className="tg-clamp">{x.headline}</div>
                      {x.sourceUrl && /^https?:\/\//.test(x.sourceUrl) && <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: R.cyan }}>open the filing ↗</a>}
                    </div>
                  ))}
                </div>}
              </div>
            )}
            <p style={{ fontSize: 11, color: R.faint, marginTop: 10 }}>Company data only. Not investment advice. Price is context, never the reason an event is listed. {MB_NAME} is a research priority from the filed facts — not a tested probability.</p>
          </section>
        </div>
      )}
    </div>
  );
}

// zzz1190 — the owner's evidence chain, one chip per stage (✓ met · ? not known · ✗ failing); hover for why
function ChainChips({ chain }: { chain: NonNullable<TgItem['chain']> }) {
  const col = { met: R.green, unknown: R.faint, missing: R.red } as const;
  const sym = { met: '✓', unknown: '?', missing: '✗' } as const;
  const lead = chain.met === 5 ? R.green : chain.met >= 4 && chain.missing === 0 ? R.cyan : chain.missing >= 2 ? R.red : R.amber;
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center', marginTop: 5 }}>
      <span style={{ fontSize: 11, fontWeight: 900, color: lead, border: `1px solid ${lead}`, borderRadius: 6, padding: '1px 6px' }} title="Your evidence chain: stages met of 5. Milestones and invalidation are yours to write.">Chain {chain.met}/5</span>
      {chain.stages.map((s) => <span key={s.id} title={`${s.name}: ${s.why}`} style={{ fontSize: 10.5, fontWeight: 700, color: col[s.state], border: `1px solid ${tint(col[s.state], 40)}`, borderRadius: 999, padding: '0 6px', whiteSpace: 'nowrap' }}>{sym[s.state]} {s.name}</span>)}
    </div>
  );
}

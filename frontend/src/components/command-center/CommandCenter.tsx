'use client';
import { PeerCheck } from '@/components/rotation/PeerCheck';
import {useStageTwo,StageTwoControl} from '@/components/StageTwoFilter';
import {usePriceLevels,LevelControl,LevelMatch,levelLabel} from '@/components/SnapshotTrendFilter';
import {useTrendGate,TrendControl} from '@/components/conviction/Transformations';
import { bookDay, nextDay, readHandoff, saveHoldingReview } from '@/lib/holding-review';
import { chartVenues, chartPick, copyChartTicker, readChartList, type ChartList } from '@/lib/command-center/chart-list';
import { useAskScope } from '@/components/useAskScope';
import DecisionLine from './DecisionLine';
import {visibleUpdates} from '@/lib/visible-updates';
import {reviewGet} from '@/lib/review-fetch';
import ReviewBoundary from '@/components/ReviewBoundary';

// zzz1320 — Command Center: screener (left) · synced charts (centre) · watchlist (right) on one screen, like the owner's TradingView
// layout but on our own data. Click a screener or watchlist row (or ↑ / ↓ in the list) → every chart switches to that symbol, each
// keeping its own timeframe (daily + weekly, or daily + intraday …). The layout is saved in 'mc:command-center:v1' and synced to the
// owner's database, so the same screen opens on another device.
import ScreenProof from '@/components/ScreenProof';
import ScreenFinder from './ScreenFinder';
import { EARLY_TITLE, EARLY_ID } from '@/lib/command-center/early-view';
import { EarlyChangePanel, useEarlyChange } from './EarlyChange';
import { HiddenStrengthPanel, useHiddenStrength } from './HiddenStrength';
import { HIDDEN_RULES, hiddenId, hiddenKey, hiddenKeys } from '@/lib/command-center/hidden-view';
import { focusOf } from '@/lib/review-tools';
import ReviewDesk from './ReviewDesk';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {useKept} from '@/lib/use-kept';
import CallLink from '../results/CallLink';
import {aboveBothEMA,quarterlySales,salesPass,salesText} from '@/lib/command-center/sales-growth';
import {hiddenSort,views,type View,validView,tablePrice,change as pct,compareValues,quoteState} from '@/lib/command-center/result-table';
import {VolumeCell,PatternCell,TableGuide,ReturnCell,resultStyle} from './ResultCells';
import NavLink from '@/components/NavLink';
import WhyMissing from '@/components/WhyMissing';   // zzz1415
import { absentAnswer, chooseAnswer, decide, findCompany, type WhyAnswer, type WhyStep } from '@/lib/why-missing';
import { ccSteps, stretchStep, underStep, switchSteps } from '@/lib/command-center/why-cc';
import { explainRow } from '@/lib/screener/research';
import { ChartCell, MULTICHART_CSS } from '@/components/charts/MultiChart';
import {ScanContext} from './ScanContext';
import WatchlistPanel, { AddToWatchlist, useWatchlistStore } from '@/components/charts/WatchlistPanel';
import { itemKey, activeList, addItem, findItem, updateList } from '@/lib/chart-watchlist';
import { reviewId, REVIEW_COLORS, REVIEW_FLAGS, reviewMatches, flagForKey, shortcutAllowed, type ReviewFilter } from '@/lib/command-center/review';
import { AI_SETUPS_ID, AI_SOURCE_NAMES, indexAiSetups } from '@/lib/command-center/ai-setups';
import { normalizeDecisionSymbol } from '@/lib/decisions';
import { useAiSetups } from './useAiSetups';
import { useResearchShortlists } from './useResearchShortlists';
import CommodityList from '@/components/charts/CommodityList';
import { commoditySpec, commoditySymbol, fmtDollarVolume } from '@/lib/commodities';
import { IBD_LEADERS_ID, IBD_LEADERS_NAME, IBD_METHODOLOGY, IBD_OFFICIAL, ibdMarketRules, rankIbdLeaders, type IbdWeekly } from '@/lib/command-center/ibd-leaders';
import { TREND_SCREENS, emptyTrendText, trendEvidenceKeys, trendInputs, trendScreenFor, trendScreenId, trendSortDir, trendSortKey } from '@/lib/screener/fresh-trends';
import { IBD_REFERENCE } from '@/lib/command-center/ibd-reference';
import { SHORTLISTS, SHORTLIST_LIMIT, datedShortlistEntries, evidenceDate, rankTechnicalShortlist } from '@/lib/command-center/research-shortlists';
import { ccDatedSignals } from '@/lib/command-center/dated-setups';
import { useReview } from './useReview';
import StockDecisionNote from './StockDecisionNote';
import type {DecisionStatus} from '@/lib/decisions';
import { pollWhenVisible } from '@/lib/client-fetch';
import { useWorkspaceLight, workspaceThemeClass } from '@/lib/workspace-theme';
import WorkspaceThemeToggle from '@/components/WorkspaceThemeToggle';
import { cellUrl, type GridCell } from '@/lib/multichart';
import { prefetchCharts } from '@/lib/chart-load-cache';
import type { ScreenRow } from '@/lib/screener/types';
import { rsRanks } from '@/lib/screener/rs-rank';
import {readTechListLocal,loadTechListServer,type TechList} from '@/lib/screener/tech-lists';
import {normTicker} from '@/lib/screener/pine-handoff';
import { NEW_SETUPS_ID, setupsInWindow, type SetupEntry } from '@/lib/command-center/new-setups';
// zzz1402 — 'My portfolio' screen (India portfolio / US Portfolio Book)
const PORTFOLIO_ID = 'my-portfolio';
import { useCompanyFullscreen } from './useCompanyFullscreen';
import { ChartFigures } from './ChartFigures';
import { matchReportedCash, type IndiaChartInputs } from '@/lib/company-lab/chart-india';
import { chartFundamentals, dayChangeStat, type ChartFilingFigures } from '@/lib/command-center/chart-fundamentals';
import { keyStats } from '@/lib/command-center/key-stats';
import { CompanyBrief } from './CompanyBrief';
import { industryKey, rankIndustries, snapshotBreadth } from '@/lib/command-center/market-context';
import MarketContext from './MarketContext';
import {ipoCrossScan} from '@/lib/screener/ipo-cross';
import {IPO_LABEL, IPO_SCREEN, IpoCrossPanel, IpoCrossCells, IpoCrossEvidence, ipoCrossRows} from './IpoCross';
import ScoreHistory from './ScoreHistory';
import ResearchPanel from './ResearchPanel';
import ResultsTable from './ResultsTable';   // zzz1335
import ContractionStrip from './ContractionStrip';   // zzz1337
import { useVcpLive } from '@/lib/command-center/vcp-live';
import { useLines, withLines } from '@/lib/command-center/lines-live';
import VolumeQualityStrip, {type VolumeScoreReport} from './VolumeQualityStrip';
import type {VolumeSymbol} from '@/lib/command-center/volume-evidence-loader';
import {useTableVolume} from '@/lib/command-center/table-volume';
import {VOLUME_SCORE_VERSION} from '@/lib/command-center/volume-quality';
import {lastCompletedSession,prevTradingDay,marketDate,addDays} from '@/lib/exchange-calendar';
import { businessScore } from '@/lib/command-center/business-score';
import {currentSupportClose,RS_LENSES,SUPPORT_LENSES,isResearchLens,researchSnapshot,runResearchLens,lensMatches,tickerKey,supportEvidence,rsWhy} from '@/lib/command-center/research-lenses';
import type {RsScan} from '@/lib/rs-scanner/core';
import { CONVERGENCE_ID, collectEvidence, rankConvergence } from '@/lib/command-center/convergence';
import { useSearchParams } from 'next/navigation';
import { buyScore, BUY_COLOR, partsText, type BuyScore } from '@/lib/command-center/buy-score';
import { readForensic } from '@/lib/forensic-risk';   // zzz1419
import { ForensicChip, ForensicPanel } from '@/components/ForensicBadge';
import { cpCell, cpSort, CP_COLOR } from '@/lib/cash-conversion';   // zzz1476
import TradePlanRow from './TradePlanRow';
import { matchOtherPresets, otherPresets, OTHER_SCREENERS_ID, OTHER_SCREENERS_LABEL, REJECT_SCANNER_ID } from '@/lib/screener/other-presets';
import { MULTIYEAR_BASE_ID, MYB_PROOF, MYB_STAGE_TEXT, mybCell, mybTip, type MybStage } from '@/lib/screener/multiyear-base';
import { MA_SCREEN_ID } from '@/lib/screener/ma-screen';
import { cellText } from '@/lib/screener/column-views';
import { isIpoWinner } from '@/lib/screener/ipo-winner-route';
import { BUILT_IN_SCREENS, SCREENS_KEY, cleanScreens, runScreen, fieldOf, filterKeys, fmtValue, fmtMoney, type Screen } from '@/lib/screener/filters';
import {
  CC_KEY, DEFAULT_SUPPORT, CC_SCREENS, SHORT_SCREENS, STRETCH_TEXT, firstPassing, gapTo, has200, trendGate, LIQ_TEXT, liquid, CAP_BAND, cleanLayout, inCapBand, marketOpen, poolForLive, runCc, sessionDone, withLive, rvolBar,
  type CcCtx, type CcLayout, type CcMarket, type CcScreen, type CcTf, type LiveQuote,
} from '@/lib/command-center/screens';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** zzz1501 — the two screens whose own figures stand right after the symbol, with short headings (the full name is the tip) */
const LEAD_SCREENS: readonly string[] = [MULTIYEAR_BASE_ID, MA_SCREEN_ID];
const LEAD_LABEL: Record<string, string> = { mybS: 'Base score', mybSt: 'Stage', mybTf: 'Charts', mybY: 'Years', mybC: 'Ceiling', mybG: 'From ceiling', mybDp: 'Depth', mybN: 'Tests', mybBv: 'Breakout vol', rvS: 'Rel. vol', maG20: 'vs 20-day', maG200: 'vs 200-day', rsiM: 'RSI month', yrP: 'This year', rsR: 'RS' };
const TF_LABEL: Record<CcTf, string> = { D: 'Daily', W: 'Weekly', M: 'Monthly', '60m': '1 hour', '15m': '15 min', '5m': '5 min' };
const LIVE_MAX = 300;
const OTHER_PAGE_SIZE = 200;

function readLayout(): CcLayout { try { return cleanLayout(JSON.parse(localStorage.getItem(CC_KEY) || 'null')); } catch { return cleanLayout(null); } }
function readSavedScreens(): Screen[] { try { return cleanScreens(JSON.parse(localStorage.getItem(SCREENS_KEY) || 'null')); } catch { return []; } }

/** what a row shows in the screen's own column */
function metricOf(s: CcScreen | null, r: ScreenRow): { label: string; text: string } {
  const a = r as any;
  switch (s?.id) {
    case 'ipo-leaders': return { label: '1 month', text: pct(r.perf1M) };
    case 'rs-stage2': return { label: '6 months', text: pct(r.perf6M) };
    case 'volume-surge': return { label: 'Rel. vol', text: fin(a.rvol) ? `${a.rvol.toFixed(1)}×` : '—' };
    case 'tight': return { label: 'To pivot', text: fin(a.wt3P) && a.wt3P>0 && fin(r.px) ? pct((r.px / a.wt3P - 1) * 100) : '—' };
    case 'pocket-pivot': return { label: 'Pivot', text: fin(a.ppD) ? (a.ppD === 0 ? 'today' : `${a.ppD}d ago`) : '—' };
    case 'stage2-early': return { label: 'Weeks', text: fin(a.twWk) ? String(a.twWk) : '—' };
    case 'vcp': return { label: 'Base', text: fin(a.ctrT) && fin(a.ctrW) ? `${a.ctrW} wk · ${a.ctrT} contr. · ${Math.round(a.ctrD1 ?? 0)}%→${Math.round(a.ctrDL ?? 0)}%` : '—' };   // zzz1337
    case 'golden-cross': {   // zzz1336 — when, and how far the 50-day now sits above the 200-day (a hair-thin cross can flip back)
      const gap = fin(r.sma50) && fin(r.sma200) && r.sma200 > 0 ? (r.sma50 / r.sma200 - 1) * 100 : null;
      return { label: 'Crossed · gap', text: fin(a.gcD) ? `${a.gcD === 0 ? 'today' : `${a.gcD}d ago`}${gap != null ? ` · +${gap.toFixed(1)}%` : ''}${gap != null && gap < 0.5 ? ' thin' : ''}` : '—' };
    }
    default: return { label: '6 months', text: pct(r.perf6M) };
  }
}

/** zzz1507 — the mark beside a symbol: no 200-day line yet, or (portfolios only) below it / stretched */
function trendMark(r: ScreenRow) {
  const why = trendGate(r), g = gapTo(r, 200);
  const x = !has200(r) ? { text: 'no 200d yet', tip: 'Too few sessions for a 200-day line, so it cannot be below it', c: '#8a8f98' }
    : why === 'under' ? { text: 'below 200d', tip: `${Math.abs(g ?? 0).toFixed(1)}% below its 200-day EMA`, c: '#DC2626' }
    : why === 'stretched' ? { text: 'stretched', tip: `${STRETCH_TEXT}: ${(gapTo(r, 50) ?? 0).toFixed(0)}% and ${(g ?? 0).toFixed(0)}%`, c: '#D97706' } : null;
  return x && <span title={x.tip} style={{ marginLeft: 5, padding: '0 4px', border: `1px solid ${x.c}`, borderRadius: 3, color: x.c, fontSize: 10, whiteSpace: 'nowrap' }}>{x.text}</span>;
}

export default function CommandCenter() {
  const params=useSearchParams();
  const id=params?.get('chartList');
  const [loaded,setLoaded] = useState<{id:string;list:ChartList|null}>();
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    if (!id) return;
    let active=true;
    void readChartList(id).then(list=>{if(active)setLoaded({id,list});});
    return ()=>{active=false;};
  },[id,retry]);
  if (id==null && params?.get('view')==='calls') {
    const market=params.get('market')?.toUpperCase();
    const ticker=params.get('ticker')?.trim().toUpperCase();
    const venue=params.get('exchange')?.toUpperCase();
    if ((market!=='IN' && market!=='US') || !ticker || !/^[A-Z0-9][A-Z0-9.&_-]{0,19}$/.test(ticker) ||
        ['market','ticker','view','exchange'].some(k=>params.getAll(k).length>1) ||
        (venue!==undefined && !(market==='IN'&&venue==='NSE')) || params.has('x') ||
        /\.(BO|NS)$/.test(ticker) || (market==='IN' && /^\d+$/.test(ticker))) {
      return <p role="alert">Call review needs one NSE or US ticker and its market. <a href="/command-center">Open saved layout</a></p>;
    }
    return <Workspace key={'call:'+market+':'+ticker} directCall source={{
      market,symbols:[ticker],selected:ticker,label:'Call review',from:'/command-center',scroll:0,at:0,
    }}/>;
  }
  if (id == null) return <Workspace/>;
  if (id && loaded?.id!==id) return <p role="status">Opening selected companies…</p>;
  if (!id || !loaded?.list) return <p role="alert">This selection is unavailable or has expired.
    <button type="button" onClick={()=>{setLoaded(undefined);setRetry(n=>n+1);}}>Retry</button>
    <button type="button" onClick={()=>history.back()}>Return to refresh the list</button>
    <a href="/command-center">Open saved layout</a>
  </p>;
  return <Workspace key={id} source={loaded.list}/>;
}

function useSavedLayout(temporary=false) {
  const [L, setL] = useState<CcLayout>(() => (typeof window === 'undefined' ? cleanLayout(null) : readLayout()));
  // zzz1421 — a layout that arrived from another tab is shown, never written back: two open tabs answered each other's writes, so an
  // older timeframe could overwrite the newer one and the charts started loading again and again
  const remoteRef = useRef<CcLayout | null>(null);
  useEffect(() => {
    if (remoteRef.current === L) return;
    if (temporary) return;
    try { const j = JSON.stringify(L); if (localStorage.getItem(CC_KEY) !== j) localStorage.setItem(CC_KEY, j); } catch { /* this visit only */ }
  }, [L,temporary]);
  // another tab / device (vault sync) changed the layout
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === CC_KEY && e.newValue) { try { const next = cleanLayout(JSON.parse(e.newValue)); remoteRef.current = next; setL((x) => { if (JSON.stringify(x) === JSON.stringify(next)) return x; return next; }); } catch { /* ignore */ } } };
    window.addEventListener('storage', on); return () => window.removeEventListener('storage', on);
  }, []);
  return [L,setL] as const;
}

function Workspace({source,directCall=false}:{source?:ChartList;directCall?:boolean}) {
  const [light, toggleLight] = useWorkspaceLight();
  const [savedLayout,setL] = useSavedLayout(directCall);
  const [selection,setSelection] = useState(source);
  // A visit may temporarily change market and list, never the owner's synced default.
  const L = selection ? {...savedLayout,market:selection.market,screen:PORTFOLIO_ID} : savedLayout;
  const save = useCallback((p: Partial<CcLayout>) => {
    if (p.market || p.screen) setSelection(undefined);
    setL((x) => cleanLayout({ ...x, ...p }));
  }, [setL]);
  const m = L.market;
  const ipoScreen = L.screen === IPO_SCREEN;
  const early=m==='IN'&&L.screen===EARLY_ID;
  // The right-hand watchlist can contain both markets, even on a single-market screen.
  const stage=useStageTwo('ALL','command-center');
  const stagePass=stage.enabled?stage.pass:undefined;
  const changes=useEarlyChange(early,stagePass);
  const hidden = m==='IN' ? hiddenKey(L.screen) : null;
  const sharedGate = useTrendGate(m);
  const supportLens = SUPPORT_LENSES.some(s=>s.id===L.screen);
  const support = L.support ?? DEFAULT_SUPPORT;
  // Only support screens persist these controls for the owner email. A
  // temporary change on another tab must not change the scheduled brief.
  const saveSupport = (patch:Partial<typeof support>) => setL(x=>cleanLayout({
    ...x, support:{...(x.support ?? DEFAULT_SUPPORT),...patch},
  }));
  const trendState = sharedGate.state;
  const supportPass = useCallback((t:string)=>!support.above200 || trendState(t)==='above',[support.above200,trendState]);
  const gate = supportLens ? {...sharedGate,enabled:support.above200,pass:supportPass,
    toggle:()=>saveSupport({above200:!support.above200})} : sharedGate;
  const venues=useMemo(()=>chartVenues(selection),[selection]);
  const pickListing=useCallback((ticker:string)=>chartPick(m,ticker,venues),[m,venues]);
  const isBse=useCallback((ticker:string)=>pickListing(ticker).x==='BSE',[pickListing]);
  const commoditiesMode = L.screen === 'commodities';
  const [future, setFuture] = useState(() => {
    try { return commoditySymbol(localStorage.getItem('mc:command-center:future') ?? '') ?? 'GC=F'; } catch { return 'GC=F'; }
  });
  const pickFuture = useCallback((ticker: string) => {
    const next = commoditySymbol(ticker);
    if (!next) return;
    setFuture(next);
    try { localStorage.setItem('mc:command-center:future', next); } catch { /* selection works for this visit */ }
  }, []);
  const trendScreen = trendScreenFor(L.screen.replace(/^ss:/, ''), m);
  const [mybStage, setMybStage] = useState<0 | MybStage>(0);   // zzz1501 — 0 = every stage
  const stageOf = trendScreen === MULTIYEAR_BASE_ID ? mybStage : 0;
  const ibdLeaders = L.screen === IBD_LEADERS_ID;
  const [referenceOpen, setIbdReference] = useState(false);
  const ibdReference = m === 'US' && referenceOpen;
  const ibdRules = ibdMarketRules(m);
  const [techOnly,setTechOnly]=useState(false);
  const [techList,setTechList]=useState<(TechList&{market:CcMarket})|null>(null);
  useEffect(()=>{
    if (source) return;
    const q=new URLSearchParams(window.location.search),requested=q.get('screen');
    const screen=isIpoWinner(requested) ? IPO_SCREEN : requested;
    const market=screen===EARLY_ID||hiddenKey(screen) ? 'IN' : q.get('market') ?? (screen===IPO_SCREEN && requested!==IPO_SCREEN ? 'IN' : null);
    const trend = screen?.startsWith('ss:') && (market === 'US' || market === 'IN') ? trendScreenFor(screen.slice(3), market) : undefined;
    const deepLinkScreen = screen && (screen===EARLY_ID || hiddenKey(screen) || SUPPORT_LENSES.some(s=>s.id===screen) || trend || CC_SCREENS.some(s=>s.id===screen) || [IPO_SCREEN, PORTFOLIO_ID, NEW_SETUPS_ID, CONVERGENCE_ID, AI_SETUPS_ID, OTHER_SCREENERS_ID, IBD_LEADERS_ID, 'commodities', ...SHORTLISTS.map(s => s.id)].includes(screen));
    if (deepLinkScreen) setSort(null);
    if (screen === IPO_SCREEN && !q.get('symbol')) setSym(null);
    if ((screen===EARLY_ID||hiddenKey(screen)) && !q.get('symbol')) setSym(null);
    if (screen === 'commodities') {
      save({ market: 'US', screen });
      pickFuture(q.get('symbol') ?? q.get('t') ?? '');
    } else if (screen === IBD_LEADERS_ID) save({ market: market === 'IN' ? 'IN' : 'US', screen });
    else if (market === 'US' || market === 'IN' || deepLinkScreen)
      save({ ...(market === 'US' || market === 'IN' ? { market } : {}), ...(deepLinkScreen ? { screen } : {}) });
    if(q.get('scope')==='technicals')setTechOnly(true);
  },[save,pickFuture,source]);
  const technicalShortlist = L.screen === 'technicals-best';
  useEffect(()=>{
    if(!techOnly && !technicalShortlist)return;
    const ctrl=new AbortController();const local=readTechListLocal(m);
    if(local.length)setTechList({market:m,tickers:local,source:'tab'});
    else void loadTechListServer(m,ctrl.signal).then(r=>{if(!ctrl.signal.aborted)setTechList({...r,market:m})});
    return()=>ctrl.abort();
  },[m,techOnly,technicalShortlist]);
  const techKeys=useMemo(()=>new Set(techList?.market===m?techList.tickers.map(normTicker):[]),[techList,m]);
  // zzz1321 — the page fills the window below the menus exactly (the volume / RSI panes were cut off under the fold)
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [fitH, setFitH] = useState<number | null>(null);
  // zzz1476 — the company list over the whole screen. It fills the window at once and asks the browser for its own full screen too
  // (the iPhone has none, so filling the window must be enough). Esc or the button leaves both.
  const [listFull, setListFull] = useState(false);
  const askedFull = useRef(false);   // only leave a browser full screen this button started
  const openListFull = () => {
    setListFull(true);
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.()?.then(() => { askedFull.current = true; }).catch(() => { /* refused: the window is filled anyway */ });
  };
  const closeListFull = () => {
    setListFull(false);
    if (askedFull.current && document.fullscreenElement) void document.exitFullscreen().catch(() => { /* already left */ });
    askedFull.current = false;
  };
  useEffect(() => {
    if (!listFull) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) closeListFull(); };
    const change = () => { if (!document.fullscreenElement && askedFull.current) { askedFull.current = false; setListFull(false); } };
    window.addEventListener('keydown', key); document.addEventListener('fullscreenchange', change);
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', change); };
  }, [listFull]);
  useEffect(() => () => { if (askedFull.current && document.fullscreenElement) void document.exitFullscreen().catch(() => { /* already left */ }); }, []);
  useEffect(() => {
    const fit = () => { const el = rootRef.current; if (!el) return; const top = el.getBoundingClientRect().top + window.scrollY; setFitH(window.innerWidth <= 1100 ? null : Math.max(560, window.innerHeight - top - 6)); };
    fit(); const t = setTimeout(fit, 400);
    window.addEventListener('resize', fit); return () => { clearTimeout(t); window.removeEventListener('resize', fit); };
  }, []);

  // ── snapshot ──
  const [snap, setSnap] = useState<{ m: CcMarket; rows: ScreenRow[]; builtAt: string | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [snapshotRetry,setSnapshotRetry]=useState(0);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  useEffect(() => {
    let last:string|null=null;
    const url='/api/v1/stock-screener?market='+m;
    setErr(null);
    return visibleUpdates(async signal=>{
      try {
        if(last){
          // A complete snapshot can be several MB. Check its publication
          // time before replacing the table under the investor's cursor.
          const probe=await reviewGet(url+'&view=stamp',signal,'no-store');
          if(!probe.ok)throw Error('Update check failed');
          const meta=await probe.json();
          if(meta?.market===m&&meta.ok&&meta.builtAt===last){if(!signal.aborted)setErr(null);return true;}
        }
        if(signal.aborted)return false;
        setSnapshotLoading(true);
        const r=await reviewGet(url+'&view=rows',signal,'no-cache');
        if(!r.ok)throw Error('HTTP '+r.status);
        if(!(r.headers.get('content-type')||'').includes('application/json'))throw Error('Unexpected response type.');
        const j=await r.json();
        if(!j?.ok||j.market!==m||!Array.isArray(j.rows)||!j.rows.every((r:{t?:string;px?:number})=>typeof r?.t==='string'&&r.t.trim()&&(r.px==null||Number.isFinite(r.px))))throw Error('Invalid screener snapshot.');
        if(!j.rows.length)throw Error('Waiting for the market snapshot.');
        if(signal.aborted)return false;
        if(last&&Date.parse(j.builtAt)<Date.parse(last))throw Error('Older snapshot ignored.');
        last=j.builtAt??null;
        setSnap({m,rows:j.rows,builtAt:last});setErr(null);
        return true;
      }catch(e){
        if(!signal.aborted)setErr(e instanceof Error?e.message:'Screener unavailable.');
        return false;
      }finally{if(!signal.aborted)setSnapshotLoading(false);}
    },180_000);
  }, [m,snapshotRetry]);
  const rows = snap && snap.m === m ? snap.rows : null;
  const [requestedSym, setSym] = useState<{ t: string; m: CcMarket; x?: 'NSE' | 'BSE' } | null>(source ? pickListing(source.selected) : null);
  const [volumeReports,setVolumeReports]=useState<Record<string,VolumeScoreReport|null>>({});
  const volumeKey=(market:CcMarket,ticker:string,exchange?:string)=>market+':'+ticker+':'+(exchange??'');
  const onVolumeReport=useCallback((symbol:VolumeSymbol,report:VolumeScoreReport|null)=>{
    const key=volumeKey(symbol.m,symbol.t,symbol.x);
    setVolumeReports(old=>old[key]===report?old:{...old,[key]:report});
  },[]);
  const volumeCut=lastCompletedSession(m,new Date());
  // A single, completed-session snapshot drives the counts, displayed rows,
  // chart navigation and copied symbols. Never run these through live filters.
  const strength=useHiddenStrength(hidden,volumeCut,stagePass);
  const hiddenTickers=useMemo(()=>new Set(strength.matches.map(x=>x.row.t)),[strength.matches]);
  // Only compute this screen when open. A session rollover invalidates yesterday's matches.
  const ipoToday = ipoScreen ? marketDate(m,new Date()) : null;
  const ipoScan = useMemo(() => {
    if (!ipoScreen || !rows) return null;
    const audit = new Map<string,string>();
    return {...ipoCrossScan(rows,m,new Date(),audit),audit};
  },[ipoScreen,rows,m,volumeCut,ipoToday]);
  const ipoHits = useMemo(() => new Map(ipoScan?.matched.map(h => [h.t,h])),[ipoScan]);
  // The saved chart, a deep link and a previously valid ticker may all be
  // outside today's results. Never present one as the current IPO candidate.
  const sym = early ? (requestedSym?.m==='IN' && changes.matches.some(x=>x.t===requestedSym.t) && isBse(requestedSym.t)===(requestedSym.x==='BSE') ? requestedSym : null)
    : hidden ? (requestedSym?.m==='IN' && requestedSym.x!=='BSE' && hiddenTickers.has(requestedSym.t) ? requestedSym : null)
    : !ipoScreen || (requestedSym?.m === m && requestedSym.x !== 'BSE' && ipoHits.has(requestedSym.t)) ? requestedSym : null;
  const selectedIpo = ipoScreen && sym?.m === m && sym.x !== 'BSE' ? ipoHits.get(sym.t) : null;
  const volumeDates=new Set([volumeCut]);let volumeDay=volumeCut;for(let i=0;i<3;i++){volumeDay=prevTradingDay(m,volumeDay);volumeDates.add(volumeDay)}
  const snapshotVolumeOf = (r: ScreenRow) => {
    if (r.volumeQualityV !== VOLUME_SCORE_VERSION || !fin(r.volumeQuality) || r.volumeQuality < 0 || r.volumeQuality > 100
      || !r.volumeQualityAt || !volumeDates.has(r.volumeQualityAt)) return null;
    return { score: r.volumeQuality, asOf: r.volumeQualityAt, delayed: r.volumeQualityAt !== volumeCut, source: 'Technical only · screener snapshot' };
  };
  const ranks = useMemo(() => rsRanks(rows), [rows]);
  const groups = useMemo(() => rankIndustries(rows ?? []), [rows]);
  const breadth = useMemo(() => snapshotBreadth(rows ?? []), [rows]);
  const [topGroups, setTopGroups] = useState(false);
  const [ipoReview,setIpoReview] = useState<ReviewFilter>('all');
  const [savedReviewFilter, setSavedReviewFilter] = useState<ReviewFilter>(L.screen===PORTFOLIO_ID?'all':'active');
  const reviewFilter=ipoScreen ? ipoReview : savedReviewFilter;
  const setReviewFilter=ipoScreen ? setIpoReview : setSavedReviewFilter;
  const [notesOpen, setNotesOpen] = useState(false);
  // zzz1434 — 24 screen buttons and nine filters left room for seven companies: both fold to one line and open on a click
  const [screensOpen, setScreensOpen] = useState(false), [filtersOpen, setFiltersOpen] = useState(false), [optsOpen, setOptsOpen] = useState(false);
  const chartsRef = useRef<HTMLElement | null>(null);
  useEffect(()=>{
    if(!directCall)return;
    const frame=requestAnimationFrame(()=>chartsRef.current?.querySelector('#mc-cc-calls')?.scrollIntoView({block:'nearest'}));
    return ()=>cancelAnimationFrame(frame);
  },[directCall]);
  // zzz1435 — "/command-center?symbol=X&market=IN" opens X. About twenty links (Home, notices, the glance window) used it, and the page ignored it and showed the first name of the list.
  const linkQuery = useSearchParams(), linked = linkQuery?.get('symbol')?.trim().toUpperCase() ?? '', linkedM = linkQuery?.get('market') ?? null, linkedScreen = linkQuery?.get('screen') ?? null;
  useEffect(() => {
    if (source || !linked || linkedScreen === 'commodities' || !/^[A-Z0-9][A-Z0-9.&_-]{0,24}$/.test(linked)) return;
    const mm: CcMarket = linkedScreen===EARLY_ID||hiddenKey(linkedScreen) ? 'IN' : linkedM === 'US' ? 'US' : linkedM === 'IN' ? 'IN' : m;
    // A standalone chart link must open its stock even if the last visit was
    // to a restricted list. Explicit screen links use the screen chosen above.
    const standalone = !linkedScreen && (commoditiesMode || ipoScreen || early || !!hidden);
    save({ market: mm, ...(standalone ? { screen: 'rs-stage2' } : {}) });
    setSym(linkedScreen===EARLY_ID?chartPick('IN',linked,new Map()):{ t: linked, m: mm });
    if (window.innerWidth <= 1100) setTimeout(() => chartsRef.current?.scrollIntoView({ block: 'start' }), 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, linkedM, linkedScreen]);
  useEffect(() => { setScreensOpen(false); }, [L.screen]);
  // Chart-first layout: do not restore an expanded panel from a previous visit.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [callOverride,setCallOverride] = useState<boolean|null>(directCall?true:null);
  const callOpen = callOverride ?? detailsOpen;
  const review = useReview(m);
  const reviewMap = review.reviews;
  const rsOf = (r: ScreenRow): number | null => { const a = r as any; return fin(a.rsR) ? a.rsR : ranks.get(String(r.t).toUpperCase()) ?? null; };

  // ── screen choice ──
  const saved = useMemo(() => (typeof window === 'undefined' ? [] : readSavedScreens()), []);
  const convergence = L.screen === CONVERGENCE_ID;
  const researchLens=isResearchLens(L.screen);
  const rsLens=L.screen.startsWith('rs:')&&researchLens;
  const [historyRs,setHistoryRs]=useState<RsScan|null>(null);
  const localResearch=useMemo(()=>researchSnapshot(rows??[],m,snap?.m===m?snap.builtAt:null),[rows,m,snap?.builtAt,snap?.m]);
  useEffect(()=>{
    if(!rows||(!convergence&&!researchLens)||localResearch.scan.past.source==='bars')return;
    const ctrl=new AbortController();
    fetch('/api/v1/rs-scanner?market='+m,{signal:ctrl.signal}).then(r=>r.ok?r.json():null).then(j=>{if(!ctrl.signal.aborted&&j?.ok&&j.builtAt===localResearch.scan.builtAt)setHistoryRs(j)}).catch(()=>{});
    return()=>ctrl.abort();
  },[rows,m,convergence,researchLens,localResearch]);
  const research=useMemo(()=>historyRs?.market===m&&historyRs.builtAt===localResearch.scan.builtAt?researchSnapshot(rows??[],m,localResearch.scan.builtAt,historyRs):localResearch,[historyRs,localResearch,rows,m]);
  const newSetups = L.screen === NEW_SETUPS_ID;
  type NewSetupRead = { market: CcMarket; ibdWeekly?: IbdWeekly; baseline: string | null; checkedAt: string | null; entries: SetupEntry[]; sources: { id: string; name: string }[] };
  const [setupHistory, setSetupHistory] = useState<NewSetupRead | null>(null);
  const [setupError, setSetupError] = useState(false);
  const [setupSource, setSetupSource] = useState('');
  useEffect(() => {
    if (!newSetups && !ibdLeaders) return;
    const ctrl = new AbortController();
    const load = () => {
      void fetch(`/api/v1/command-center/new-setups?market=${m}`, { signal: ctrl.signal }).then(async r => {
        if (!r.ok) throw Error('New setups unavailable');
        const j = await r.json();
        if (!ctrl.signal.aborted) { setSetupHistory(j); setSetupError(false); }
      }).catch(() => { if (!ctrl.signal.aborted) setSetupError(true); });
    };
    const stop = pollWhenVisible(load, 60_000, { runImmediately: true });
    return () => { ctrl.abort(); stop(); };
  }, [m, newSetups, ibdLeaders]);
  const aiSetups = L.screen === AI_SETUPS_ID;
  const aiRead = useAiSetups(m, aiSetups || newSetups, review.heldSymbols, newSetups);
  const [aiSource, setAiSource] = useState('');
  const aiSources = useMemo(() => Object.keys(AI_SOURCE_NAMES).filter(id =>
    (m === 'IN' || id !== 'PROOF') && (id !== 'SD' || review.heldSymbols)
  ), [m, review.heldSymbols]);
  const aiByTicker = useMemo(() => indexAiSetups(aiRead?.hits ?? [], aiSources.includes(aiSource) ? aiSource : ''), [aiRead, aiSources, aiSource]);
  const otherSetups = L.screen === OTHER_SCREENERS_ID;
  const otherOptions = useMemo(() => otherPresets(m), [m]);
  const [pickedOtherSource, setOtherSource] = useState('');
  const [otherSearch, setOtherSearch] = useState('');
  const [otherPage, setOtherPage] = useState(0);
  const otherSource = otherOptions.some(s => s.id === pickedOtherSource) ? pickedOtherSource : '';
  const reviewUniverse = (otherSetups && otherSource === REJECT_SCANNER_ID) || (m === 'IN' && L.screen === `ss:${REJECT_SCANNER_ID}`);
  const shortlist = SHORTLISTS.find(s => s.id === L.screen);
  // zzz1402 — 'My portfolio': India = the India portfolio, USA = the US Portfolio Book; follows the book automatically (useReview re-reads it).
  const portfolio = L.screen === PORTFOLIO_ID;
  const heldList = useMemo(() => selection?.symbols ?? (review.heldSymbols ? review.heldSymbols.split(',') : []), [review.heldSymbols,selection]);
  const researchLists = useResearchShortlists(m, shortlist?.id ?? '', newSetups);
  const technicalHits = useMemo(() => technicalShortlist && rows ? rankTechnicalShortlist(rows, techKeys, new Date(snap?.builtAt ?? Date.now())) : [], [rows, technicalShortlist, techKeys, snap?.builtAt]);
  const researchLoading = newSetups && (!researchLists?.['conviction-beats'] || !researchLists?.['special-situations'] || !researchLists?.['transformational-gainers'] || (m === 'IN' && !researchLists?.['transformation-radar']));
  const shortlistResult = shortlist && shortlist.id !== 'technicals-best' ? researchLists?.[shortlist.id] : undefined;
  // zzz1456 — Conviction Beats = the page's own list: every name that meets the preset, extended and fading ones only when asked for.
  const cbList = shortlist?.id === 'conviction-beats';
  const [cbLate, setCbLate] = useState(false);
  const cbLateCount = cbList ? (shortlistResult?.hits ?? []).filter(h => h.late && review.record(h.ticker).status !== 'REJECTED').length : 0;
  const shortlistHits = useMemo(() => technicalShortlist ? technicalHits : cbList && !cbLate ? shortlistResult?.hits.filter(h => !h.late) : shortlistResult?.hits, [technicalShortlist, technicalHits, cbList, cbLate, shortlistResult]);
  const noMarketFilters = early || !!hidden || ipoScreen || !!trendScreen || reviewUniverse || newSetups || !!shortlist || ibdLeaders || portfolio;
  const ccScreen = CC_SCREENS.find((s) => s.id === L.screen) || null;
  const ssScreen: Screen | null = ccScreen || convergence || researchLens ? null
    : [...saved, ...BUILT_IN_SCREENS].find((s) => `ss:${s.id}` === L.screen && s.market === m) || null;
  const trendCoverage = useMemo(() => {
    if (!trendScreen || !ssScreen || !rows) return null;
    const keys = [...new Set(ssScreen.filters.filter(rule => !rule.off).flatMap(filterKeys))];
    return rows.filter(r => keys.every(key => fin(r[key]))).length;
  }, [trendScreen, ssScreen, rows]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setNowTick(Date.now()), 60_000); return () => clearInterval(h); }, []);
  const [useLevels,setUseLevels]=useKept('mc:cc:above-ema-or-ipo:v1',false);
  const allowLevels=!early&&!hidden&&!supportLens&&!ipoScreen&&!commoditiesMode&&!SHORT_SCREENS.has(L.screen);
  const levels=usePriceLevels(allowLevels&&useLevels,m);
  const levelPass=useCallback((t:string)=>levels.pass(m,t),[levels,m]);
  const ctx: CcCtx = useMemo(() => { const now = new Date(nowTick); return { market: m, now, pricePass:ccScreen&&levels.active?levelPass:undefined, sessionDone: sessionDone(m, now), smallMid: L.smallMid, liquidOnly: L.liquidOnly }; }, [m, nowTick, L.smallMid, L.liquidOnly,ccScreen,levelPass,levels.active]);
  const open = marketOpen(m, ctx.now);
  const setupsToday = marketDate(m, ctx.now);
  const newRead = setupHistory?.market === m ? setupHistory : null;
  const marketRowsByTicker = useMemo(() => new Map(rows?.map(r => [normalizeDecisionSymbol(r.t), r])), [rows]);
  const ibdComparison = useMemo(() => ibdLeaders && rows ? rankIbdLeaders(rows, new Date(nowTick), m) : null, [ibdLeaders, rows, nowTick, m]);
  const ibdWeekly = ibdLeaders && m === newRead?.market ? newRead.ibdWeekly : undefined;
  const ibdList = ibdWeekly?.leaders ?? ibdComparison?.leaders;
  const ibdRanks = useMemo(() => new Map(ibdList?.map(row => [row.ticker, row])), [ibdList]);
  const ibdReferenceByTicker = useMemo(() => new Map(IBD_REFERENCE.map(row => [row.ticker, row])), []);
  const ibdOverlap = ibdList?.filter(row => ibdReferenceByTicker.has(row.ticker)).length ?? 0;
  const ibdCoverage = ibdReference && ibdLeaders ? IBD_REFERENCE.filter(row => marketRowsByTicker.has(row.ticker)).length : 0;
  const ibdProxyCount = ibdList?.filter(row => row.proxy).length ?? 0;
  const sourceNames = useMemo(() => {
    const names = new Map(newRead?.sources.map(s => [s.id, s.name]));
    if (newSetups) {
      names.set(IBD_LEADERS_ID, IBD_LEADERS_NAME);
      for (const screen of CC_SCREENS) names.set(screen.id, screen.name);
      for (const screen of SHORTLISTS) if (screen.id !== 'technicals-best' && (m === 'IN' || screen.id !== 'transformation-radar')) names.set(screen.id, screen.name);
      for (const id of m === 'IN' ? ['PUTS', 'PROOF'] : ['PUTS']) names.set('ai:' + id, AI_SOURCE_NAMES[id]);
    }
    return names;
  }, [newRead, m, newSetups]);
  const recentByTicker = useMemo(() => {
    const groups = new Map<string, SetupEntry[]>();
    if (!newSetups) return groups;
    const source = sourceNames.has(setupSource) ? setupSource : '';
    const evidence = SHORTLISTS.flatMap(s => s.id === 'technicals-best' ? []
      : datedShortlistEntries(s.id, researchLists?.[s.id]?.hits ?? [], setupsToday));
    for (const id of ['PUTS', 'PROOF']) {
      evidence.push(...datedShortlistEntries('ai:' + id, (aiRead?.hits ?? []).filter(h => h.source === id).map(h => ({ ticker: h.ticker, date: evidenceDate(m, h.date) })), setupsToday));
    }
    const datedPrice = ccDatedSignals(rows ?? [], { ...ctx, pricePass:undefined, smallMid: false, liquidOnly: false }, setupsToday);
    for (const entry of setupsInWindow([...(newRead?.entries ?? []), ...evidence, ...datedPrice], setupsToday)) {
      if (source && entry.source !== source) continue;
      const ticker = normalizeDecisionSymbol(entry.ticker);
      if (!ticker) continue;
      const found = groups.get(ticker) ?? [];
      const existing = found.findIndex(e => e.source === entry.source);
      if (existing < 0) found.push(entry);
      else if (found[existing].date < entry.date) found[existing] = entry;
      groups.set(ticker, found);
    }
    for (const list of groups.values()) list.sort((a, b) => b.date.localeCompare(a.date));
    return groups;
  }, [newRead, setupSource, setupsToday, sourceNames, newSetups, researchLists, aiRead, m, rows, ctx]);
  const infoByTicker = useMemo(() => {
    const by = new Map<string, string>();
    if (!newSetups) return by;
    for (const source of Object.values(researchLists ?? {})) {
      for (const hit of source.hits) if (hit.name) by.set(normalizeDecisionSymbol(hit.ticker), hit.name);
    }
    return by;
  }, [newSetups, researchLists]);
  const otherByTicker = useMemo(() => otherSetups && rows && !reviewUniverse
    ? matchOtherPresets(rows, otherOptions, otherSource, ctx.now)
    : new Map<string, Screen[]>(), [otherSetups, rows, reviewUniverse, otherOptions, otherSource, ctx.now]);
  const sourceDetails = useMemo(() => new Map(shortlistHits?.map(h => [normalizeDecisionSymbol(h.ticker), h.detail])), [shortlistHits]);
  const evidence = useMemo(()=> convergence && rows ? collectEvidence(rows,ctx,saved,snap?.builtAt??null,research) : null,[convergence,rows,ctx,saved,snap?.builtAt,research]);
  const candidates = useMemo(()=> evidence && rows ? rankConvergence(rows,ctx,evidence) : [],[rows,ctx,evidence]);

  // ── live prices for live screens while the market is open ──
  const [live, setLive] = useState<{ key: string; q: Record<string, LiveQuote>; at: string } | null>(null);
  // zzz1324 — live prices for EVERY screen (the snapshot's "today" is the last build's session): a live screen fetches its whole pool
  // (today's move decides), any other screen the names it lists (+ the chosen stock). Polled each minute while the market is open.
  const snapResult = useMemo(() => {
    if (!rows || commoditiesMode) return [];
    if (ipoScreen) return ipoScan ? ipoCrossRows(rows,ipoScan) : [];
    if (reviewUniverse) return rows;
    if (selection) return selection.symbols.map(t => {
      if (isBse(t)) return {t,n:t,exch:['BSE']} as ScreenRow;
      const row = marketRowsByTicker.get(normalizeDecisionSymbol(t));
      return row ? {...row,t} : {t,n:t} as ScreenRow;
    });
    if (portfolio) return heldList.map(t => marketRowsByTicker.get(normalizeDecisionSymbol(t)) ?? { t, n: t } as ScreenRow);
    if (ibdLeaders) return (ibdReference ? IBD_REFERENCE : ibdList ?? []).map(({ ticker }) =>
      marketRowsByTicker.get(ticker) ?? { t: ticker, n: '' } as ScreenRow);
    if (shortlist) return (cbList || levels.active ? shortlistHits ?? [] : firstPassing(shortlistHits ?? [], SHORTLIST_LIMIT, h => marketRowsByTicker.get(normalizeDecisionSymbol(h.ticker)))).map(h => marketRowsByTicker.get(normalizeDecisionSymbol(h.ticker))
      ?? { t: h.ticker, n: h.name ?? h.ticker } as ScreenRow);
    if (otherSetups) return rows.filter(r => otherByTicker.has(r.t) && (!L.smallMid || inCapBand(r, m)) && (!L.liquidOnly || liquid(r, m)))
      .sort((a, b) => otherByTicker.get(b.t)!.length - otherByTicker.get(a.t)!.length || a.t.localeCompare(b.t));
    if (aiSetups) return rows.filter(r => aiByTicker.has(normalizeDecisionSymbol(r.t)) && (!L.smallMid || inCapBand(r, m)) && (!L.liquidOnly || liquid(r, m)))
      .sort((a, b) => aiByTicker.get(normalizeDecisionSymbol(b.t))!.length - aiByTicker.get(normalizeDecisionSymbol(a.t))!.length || a.t.localeCompare(b.t));
    if (newSetups) return [...recentByTicker.entries()]
      .sort(([a, x], [b, y]) => y[0].date.localeCompare(x[0].date) || a.localeCompare(b))
      .map(([ticker]) => marketRowsByTicker.get(ticker) ?? { t: ticker, n: infoByTicker.get(ticker) ?? ticker } as ScreenRow);
    if (convergence) return candidates.map(c=>c.row);
    if (researchLens) {
      const matches = runResearchLens(rows,L.screen,ctx,research);
      return supportLens && !open ? matches.filter(r=>currentSupportClose(r,volumeCut)) : matches;
    }
    if (ccScreen) return ccScreen.live && open ? poolForLive(rows, ccScreen, ctx).sort((a, b) => ((b as any).rsR ?? 0) - ((a as any).rsR ?? 0)) : runCc(rows, ccScreen, ctx);
    if (ssScreen) {
      const matches = runScreen(rows, ssScreen.filters, ctx.now);
      if (trendScreen) {
        const key = trendSortKey(trendScreen);
        const dir = trendSortDir(trendScreen);
        return matches.sort((a, b) => ((a[key] ?? 0) - (b[key] ?? 0)) * dir || a.t.localeCompare(b.t));
      }
      return matches.filter((x) => (!L.smallMid || inCapBand(x, m)) && (!L.liquidOnly || liquid(x, m)));
    }
    return [];
  }, [levels.active,supportLens,volumeCut,isBse,ipoScreen,ipoScan,rows, ccScreen, ssScreen, open, ctx, m, L.smallMid, L.liquidOnly, convergence, candidates,researchLens,L.screen,research,newSetups,recentByTicker,aiSetups,aiByTicker,otherSetups,otherByTicker,reviewUniverse,shortlist,cbList,shortlistHits,marketRowsByTicker,infoByTicker,ibdLeaders,ibdReference,ibdList,commoditiesMode,portfolio,heldList,trendScreen,selection]);
  const poolKey = useMemo(() => {
    const t = snapResult.filter(r=>!isBse(r.t)).filter(r => !ibdLeaders || !ibdReference || marketRowsByTicker.has(normalizeDecisionSymbol(r.t))).slice(0, LIVE_MAX - 1).map((r) => r.t);
    if (sym && sym.m === m && sym.x!=='BSE' && !commoditySpec(sym.t) && !t.includes(sym.t)) t.push(sym.t);
    return t.join(',');
  }, [snapResult, sym, m, ibdLeaders, ibdReference, marketRowsByTicker,isBse]);
  useEffect(() => {
    if (!poolKey) return;
    let stop = false, inFlight=false;
    const controller=new AbortController();
    const s = poolKey.split(',').map((t) => `${m}:${t}`).join(',');
    const load = async () => {
      if(stop||inFlight)return;
      inFlight=true;
      try{
        const r=await fetch(`/api/v1/chart-quotes?s=${encodeURIComponent(s)}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});
        const j=r.ok?await r.json():null;
        if(!stop && j?.quotes && typeof j.quotes==='object' && !Array.isArray(j.quotes) && Object.values(j.quotes as Record<string,LiveQuote>).every(q=>q&&fin(q.last)&&q.last>0&&(q.chgPct==null||fin(q.chgPct))))setLive({key:`${m}|${poolKey}`,q:j.quotes,at:j.asOf});
      }catch{ /* retain the last quotes and timestamp */ }
      finally{inFlight=false}
    };
    const off = pollWhenVisible(load, () => (marketOpen(m, new Date()) ? 60_000 : 600_000), { runImmediately: true });
    return () => { stop = true; controller.abort(); off(); };
  }, [poolKey, m]);
  const liveNow = live && live.key === `${m}|${poolKey}` ? live : null;
  const freshQuotes=useMemo(()=>{
    const fresh: Record<string,LiveQuote>={};
    if(open&&liveNow)for(const [k,q] of Object.entries(liveNow.q)){
      const mt=(q as LiveQuote & {marketTime?:number}).marketTime;
      if(fin(mt)&&mt<=ctx.now.getTime()+60000&&ctx.now.getTime()-mt<=20*60000)fresh[k]=q;
    }
    return fresh;
  },[ctx.now,open,liveNow]);
  const ranked=useMemo(()=>convergence&&evidence&&rows&&Object.keys(freshQuotes).length?rankConvergence(rows,ctx,evidence,freshQuotes):candidates,[convergence,evidence,rows,ctx,freshQuotes,candidates]);
  const convergenceOf=useMemo(()=>new Map(ranked.map(c=>[c.row.t,c])),[ranked]);

  const listed = useMemo(() => {
    if (!rows) return [];
    if(ipoScreen||newSetups||aiSetups||otherSetups||shortlist||ibdLeaders||portfolio)return liveNow ? withLive(snapResult, liveNow.q, m) : snapResult;
    if(convergence)return ranked.map(c=>c.row);
    if(researchLens){const r=withLive(snapResult,freshQuotes,m);return r.filter(x=>lensMatches(x,L.screen,ctx,research.byTicker.get(tickerKey(x.t))));}
    if (ccScreen) {
      if (!ccScreen.live || !open) return liveNow ? withLive(snapResult, liveNow.q, m) : snapResult;
      return runCc(liveNow ? withLive(snapResult, liveNow.q, m) : rows, ccScreen, ctx);
    }
    if (ssScreen) {
      return liveNow ? withLive(snapResult, liveNow.q, m) : snapResult;
    }
    return [];
  }, [ipoScreen,rows, ccScreen, open, snapResult, liveNow, ctx, m, ssScreen, convergence, ranked,researchLens,L.screen,research,freshQuotes,newSetups,aiSetups,otherSetups,shortlist,ibdLeaders,portfolio]);
  // Stretch protection remains separate from the optional EMA list filter.
  // Never apply either to the selected chart, or substitute NSE prices for BSE.
  const lineNeed = useMemo(() => listed.filter(r=>!isBse(r.t)).filter(r => !marketRowsByTicker.has(normalizeDecisionSymbol(r.t))).map(r => r.t), [listed, marketRowsByTicker,isBse]);
  const lines = useLines(lineNeed, m);
  const shortScreen = SHORT_SCREENS.has(L.screen);
  const showTrend=!ipoScreen&&!commoditiesMode&&!shortScreen&&!early;
  const trendSymbols=useMemo(()=>listed.filter(r=>!isBse(r.t)).map(r=>r.t),[listed,isBse]);
  const gated = useMemo(() => {
    const keep: ScreenRow[] = [];
    let under = 0, stretched = 0, waiting = 0;
    for (const r0 of listed) {
      const absent = !marketRowsByTicker.has(normalizeDecisionSymbol(r0.t));
      const r = absent ? withLines(r0, lines.get(r0.t)) : r0;
      if (portfolio || ipoScreen) { keep.push(r); continue; }
      if (absent && !lines.has(r0.t)) { waiting++; continue; }
      const why = trendGate(r);
      if (!levels.active && gate.enabled && why === 'under' && !shortScreen) under++; else if (why === 'stretched') stretched++; else keep.push(r);
    }
    return { keep, under, stretched, waiting };
  }, [ipoScreen,listed, lines, marketRowsByTicker, portfolio, shortScreen,gate.enabled,levels.active]);
  const [localEma,setKeptEma]=useKept('mc:cc:both-ema:v1',false);
  const [localSales,setKeptSales]=useKept('mc:cc:quarter-sales-20:v1',false);
  const [ipoSales,setIpoSales]=useState(false);
  const keptEma=supportLens?support.bothEMA:localEma, keptSales=supportLens?support.salesOnly:localSales;
  const emaOnly=!ipoScreen && !portfolio && keptEma && !levels.active, salesOnly=ipoScreen ? ipoSales : !portfolio && keptSales;
  const setEmaOnly=supportLens?(enabled:boolean)=>saveSupport({bothEMA:enabled}):setKeptEma;
  const setSalesOnly=ipoScreen ? setIpoSales : supportLens?(enabled:boolean)=>saveSupport({salesOnly:enabled}):setKeptSales;
  const salesOf=useCallback((row:ScreenRow)=>marketRowsByTicker.get(normalizeDecisionSymbol(row.t))?.revQYoY ?? row.revQYoY,[marketRowsByTicker]);
  const sales=useMemo(()=>salesOnly?quarterlySales(gated.keep,salesOf):null,[salesOnly,gated.keep,salesOf]);
  const salesRows=sales?.matches??gated.keep;
  const quickRows=useMemo(()=>emaOnly?salesRows.filter(aboveBothEMA):salesRows,[emaOnly,salesRows]);
  const trendPass=levels.active?levelPass:gate.pass;
  const preStage=useMemo(()=>showTrend?quickRows.filter(r=>isBse(r.t)?!levels.active:trendPass(r.t)):quickRows,[showTrend,quickRows,isBse,trendPass,levels.active]);
  const result=useMemo(()=>stagePass?preStage.filter(r=>stagePass(r.t,m,pickListing(r.t).x)):preStage,
    [preStage,stagePass,m,pickListing]);
  const leftOut = [gated.under && `${gated.under.toLocaleString()} below the 200-day EMA`, gated.stretched && `${gated.stretched.toLocaleString()} stretched`].filter(Boolean).join(' · ');

  // ── active symbol + charts ──
  const [cells, setCells] = useState<GridCell[]>(() => [0, 1, 2, 3].map((i) => ({ t: 'SPY', m: 'US' as const, tf: L.tfs[i] as GridCell['tf'], vwap: true })));
  // first symbol: the screen's top row
  useEffect(() => {
    if (!sym) return;
    setCells((cs) => cs.map((c, i) => (L.sync || i === 0 ? { ...c, t: sym.t, m: sym.m, ...(sym.x ? { x: sym.x } : { x: undefined }) } : c)));
  }, [sym, L.sync]);
  useEffect(() => { setCells((cs) => cs.map((c, i) => ({ ...c, tf: L.tfs[i] as GridCell['tf'] }))); }, [L.tfs]);
  const onCell = (i: number, c: GridCell) => {
    if (commoditiesMode && (L.sync || i === 0)) {
      if (c.tf !== L.tfs[i]) {
        const tfs = [...L.tfs]; tfs[i] = c.tf as CcTf; save({ tfs });
      }
      pickFuture(c.t);
      return;
    }
    if (c.tf !== cells[i].tf) { const tfs = [...L.tfs]; tfs[i] = c.tf as CcTf; save({ tfs }); }
    if (c.t !== cells[i].t || c.m !== cells[i].m || c.x !== cells[i].x) { if (L.sync || i===0) setSym({ t: c.t, m: c.m, ...(c.x ? { x: c.x } : {}) }); else setCells((cs) => cs.map((x, k) => (k === i ? c : x))); }
    else setCells((cs) => cs.map((x, k) => (k === i ? { ...x, vwap: c.vwap } : x)));
  };

  const missingVolume = (trendScreen || ibdLeaders) ? result.filter(r =>
    marketRowsByTicker.has(normalizeDecisionSymbol(r.t)) && !snapshotVolumeOf(r)).map(r => r.t).slice(0, 80) : [];
  const volumePending = new Set(missingVolume);
  const tableVolume = useTableVolume(missingVolume.map(ticker => ({
    ticker,
    bse: m === 'IN' && !!marketRowsByTicker.get(normalizeDecisionSymbol(ticker))?.exch?.includes('BSE'),
  })), m, volumeCut);
  const volumeOf = (r: ScreenRow) => {
    const snapshot = snapshotVolumeOf(r);
    const chart = tableVolume[r.t];
    const selected = volumeReports[volumeKey(m, r.t)];
    const liveReport = selected?.score != null && selected.asOf && volumeDates.has(selected.asOf) ? selected : null;
    const report = liveReport && (!chart?.asOf || liveReport.asOf! >= chart.asOf) ? liveReport : chart;
    if (report?.score == null || !report.asOf || !volumeDates.has(report.asOf) || (snapshot && snapshot.asOf > report.asOf)) return snapshot;
    return { score: report.score, asOf: report.asOf, delayed: report.asOf !== volumeCut, venue: report === chart ? chart?.venue : undefined,
      source: report.parts.some(p => p.name === 'Post-results demand' && p.points !== null) ? 'Technical + results' : 'Technical only · daily chart' };
  };

  // zzz1326 — buy score per listed company (and the chosen stock)
  const buyOf = useMemo(() => {
    const map = new Map<string, BuyScore>();
    for (const r of result) {
      if (!isBse(r.t) && marketRowsByTicker.has(normalizeDecisionSymbol(r.t))) map.set(r.t, buyScore(r, rsOf(r)));
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, ranks, marketRowsByTicker]);
  const [minBuy, setMinBuy] = useState(0);
  const [bothStrong,setBothStrong]=useState(false);
  const [noDanger, setNoDanger] = useState(false);   // zzz1419 — leave out companies whose forensic score is in the danger zone
  const businessOf=useMemo(()=>new Map(result.map(r=>[r.t,businessScore(r)])),[result]);
  // zzz1337b — VCP score: from the screener build, else worked out now from the chart for up to 80 rows on screen
  const vcpNeed = useMemo(() => reviewUniverse ? [] : result.filter(r=>!isBse(r.t)).filter((r) => !fin((r as any).ctrS) || (r as any).ctrV == null).map((r) => r.t), [result, reviewUniverse,isBse]);
  const vcpPending=useMemo(()=>new Set(vcpNeed.slice(0,200)),[vcpNeed]);
  const vcpLive = useVcpLive(vcpNeed, m, 200);
  const ctrOf = (r: ScreenRow): { s: number; T: number | null; W: number | null; D1: number | null; DL: number | null; Tp: number | null; Pv: number | null; Vd: number | null; Bo: number | null; live: boolean } | null => {
    const a = r as any;
    if (fin(a.ctrS) && (a.ctrV != null || !fin(vcpLive.get(r.t)?.score))) return { s: a.ctrS, T: a.ctrT ?? null, W: a.ctrW ?? null, D1: a.ctrD1 ?? null, DL: a.ctrDL ?? null, Tp: a.ctrTp ?? null, Pv: a.ctrPv ?? null, Vd: a.ctrVd ?? null, Bo: a.ctrBo ?? null, live: false };
    const v = vcpLive.get(r.t);
    return v && fin(v.score) ? { s: v.score, T: v.count, W: v.weeks, D1: v.firstDepth, DL: v.lastDepth, Tp: v.toPivot, Pv: v.pivot, Vd: v.volDry, Bo: v.brokeOutAgo ?? null, live: true } : null;
  };
  // zzz1324 — click a column header to sort (again = flip); "#" goes back to the screen's own order
  const [view,setView]=useKept<View>('mc:cc:table:v2','All',validView);
  const timing=view!=='Quality', quality=view!=='Momentum';
  const historyCols=view==='Momentum'||view==='All',funds=view==='Quality'||view==='All';
  const [lookup,setLookup]=useState({key:'',text:''});
  const lookupKey=m+':'+L.screen;
  const rowQuery=lookup.key===lookupKey&&!otherSetups?lookup.text:'';
  const [sort, setSort] = useState<{ k: string; d: 1 | -1 } | null>(()=>ipoScreen||portfolio||researchLens||newSetups||aiSetups||otherSetups||shortlist||ibdLeaders||trendScreen?null:({ k: convergence?'convergence':'buy', d: -1 }));
  const ibdCard = (ticker: string) => ibdRanks.get(ticker) ?? ibdComparison?.byTicker.get(ticker);
  const sortVal = (r: ScreenRow, k: string): number | string | null => (
    k==='crossDay'?ipoHits.get(r.t)?.day??null :
    k==='crossVwap'?ipoHits.get(r.t)?.lastVwap??null :
    k==='crossDistance'?ipoHits.get(r.t)?.pct??null :
    k==='salesYoY'?salesOf(r):k === 'fsc' ? r.fsc ?? null : k === 'cpY' || k === 'cp3' ? cpSort(r[k]) : k === 'ibdComposite' ? ibdCard(normalizeDecisionSymbol(r.t))?.composite ?? null : k === 'ibdRefRs' ? ibdReferenceByTicker.get(normalizeDecisionSymbol(r.t))?.rs ?? null : k === 'ctrS' ? ctrOf(r)?.s ?? null : k === 'volumeQuality' ? volumeOf(r)?.score ?? null : k === 'convergence' ? convergenceOf.get(r.t)?.score ?? null : k === 'business' ? businessOf.get(r.t)?.score ?? null : k === 'group' ? groups.get(industryKey(r))?.rank ?? null : k === 't' ? r.t : k === 'rs' ? rsOf(r) : k === 'buy' ? (buyOf.get(r.t)?.score ?? null) : ((r as any)[k] ?? null));
  const sorted = useMemo(() => {
    if(early)return changes.matches.map(row=>({
      ...(isBse(row.t)?{exch:['BSE']}:marketRowsByTicker.get(normalizeDecisionSymbol(row.t))),
      t:row.t,n:row.n,mc:row.mc,
    } as ScreenRow));
    if(hidden)return strength.matches.map(({row})=>{
      const stock=marketRowsByTicker.get(normalizeDecisionSymbol(row.t));
      return {...stock,t:row.t,n:row.n,px:row.px,chg:row.chg} as ScreenRow;
    });
    const query=(otherSetups?otherSearch:rowQuery).trim().toLowerCase();
    const base = result.filter(r =>
      (!query || [r.t,r.n,r.ind,r.sec].join(' ').toLowerCase().includes(query)) &&
      (!stageOf || r.mybSt === stageOf) &&
      reviewMatches(reviewFilter, isBse(r.t)?null:review.record(r.t).status, reviewMap[reviewId(m,r.t,pickListing(r.t).x)]?.flag) &&
      (noMarketFilters || (
        (!techOnly || techKeys.has(normTicker(r.t))) &&
        (!minBuy || (buyOf.get(r.t)?.score ?? 0) >= minBuy) &&
        (!topGroups || (groups.get(industryKey(r))?.rank ?? Infinity) <= 20) &&
        (!noDanger || readForensic(r, m)?.band !== 'DANGER') &&
        (!bothStrong || ((buyOf.get(r.t)?.score ?? 0) >= 75 && (businessOf.get(r.t)?.score ?? 0) >= 80))
      ))
    );
    if (!sort || (sort.k==='convergence'&&!convergence)) return base;
    const { k, d } = sort;
    return base.map(row=>({row,value:sortVal(row,k)}))
      .sort((a,b)=>compareValues(a.value,b.value,d)).map(x=>x.row);




    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [early,changes.matches,hidden,strength.matches,marketRowsByTicker,ipoHits,salesOf,rowQuery, vcpLive, result, sort, ranks, buyOf, minBuy, groups, topGroups, reviewFilter, reviewMap, review.decisions, m, bothStrong, noDanger, businessOf, convergenceOf, convergence, techOnly, techKeys, volumeReports, tableVolume, volumeCut, otherSetups, otherSearch, noMarketFilters, ibdRanks, ibdComparison, ibdReferenceByTicker, stageOf]);
  const selectable = useCallback((row: ScreenRow) => !ibdLeaders || !ibdReference || marketRowsByTicker.has(normalizeDecisionSymbol(row.t)),[ibdLeaders,ibdReference,marketRowsByTicker]);
  useEffect(() => {
    const row = sorted.find(r => !ibdLeaders || !ibdReference || marketRowsByTicker.has(normalizeDecisionSymbol(r.t)));
    if (sym && (ipoScreen || (stagePass && sym.m===m && !stagePass(sym.t,m,sym.x) && !stage.loading && !stage.failed && !commoditiesMode && !directCall)) && !sorted.some(r=>r.t===sym.t)) {
      setSym(row ? pickListing(row.t) : null);
    } else if (!sym && row) setSym(pickListing(row.t));
  }, [sym, sorted, m, ibdLeaders, ibdReference, marketRowsByTicker, ipoScreen, pickListing,stagePass,stage.loading,stage.failed,commoditiesMode,directCall]);
  // The open screen owns its list, including its source, search and late-filing controls.
  // Never run a second, less filtered scan while its inputs are loading.
  const scanPending=!!(stage.loading||(early&&!changes.data&&!changes.error)||levels.loading||(showTrend&&gate.enabled&&!gate.data)||
    (shortlist&&(technicalShortlist?techList?.market!==m:!shortlistResult))||
    (portfolio&&!review.bookAt&&!review.bookError)||(hidden&&!strength.data&&!strength.error)||
    (aiSetups&&!aiRead)||(newSetups&&(researchLoading||!aiRead||(!newRead&&!setupError))));
  const scanIssue=stage.failed?'Stage 2 data unavailable':early&&(changes.error||changes.data?.notes.length)?'Early change coverage is incomplete':ipoScreen&&ipoScan&&ipoScan.checked<ipoScan.total?'IPO history verified for '+ipoScan.checked+' of '+ipoScan.total:
    hidden&&(strength.error||strength.stale)?'Hidden Strength may be out of date':
    technicalShortlist&&techList?.error?'Technicals unavailable':
    shortlistResult?.error?'Latest shortlist unavailable':
    portfolio&&review.bookError?'Portfolio refresh unavailable':
    ibdLeaders&&!ibdWeekly?'Weekly ranking unavailable':
    newSetups&&(setupError||Object.values(researchLists??{}).some(s=>s.error))?'Some dated sources are unavailable':
    (newSetups||aiSetups)&&aiRead?.unavailable.length?'Some AI sources are unavailable':undefined;
  // A Watch lead must never become a signal through the combined list.
  const scanRows=useMemo(()=>{
    if(!early)return sorted;
    const signals=new Set(changes.matches.filter(r=>r.status==='signal').map(r=>r.t));
    return sorted.filter(r=>signals.has(r.t));
  },[early,changes.matches,sorted]);
  const scanContext=useMemo(()=>({layout:L,rows,waiting:!rows&&!err,builtAt:snap?.m===m?snap.builtAt:null,above200:sharedGate.enabled,
    bothEMA:localEma,salesOnly:localSales,useLevels,live:freshQuotes,refresh:()=>setSnapshotRetry(n=>n+1),
    active:rows&&!selection&&!err&&!commoditiesMode&&!(ibdLeaders&&ibdReference)?{id:L.screen,rows:scanRows,error:scanIssue,pending:scanPending}:undefined}),
    [L,rows,err,snap,m,sharedGate.enabled,localEma,localSales,useLevels,freshQuotes,selection,commoditiesMode,ibdLeaders,ibdReference,scanRows,scanIssue,scanPending]);
  const whyScope = useMemo(() => JSON.stringify([stage.enabled,emaOnly,salesOnly,L.screen, L.smallMid, L.liquidOnly, otherSource, aiSource, reviewFilter, minBuy, techOnly, topGroups, bothStrong, noDanger, otherSearch, sorted.map(r => r.t).sort().join()]),
    [stage.enabled,emaOnly,salesOnly,L.screen, L.smallMid, L.liquidOnly, otherSource, aiSource, reviewFilter, minBuy, techOnly, topGroups, bothStrong, noDanger, otherSearch, sorted]);
  // zzz1415 — why one company is not on the screen now, from the same rows, switches and filters the list uses
  const whyCheck = (text: string): WhyAnswer => {
    // lists such as the portfolio also show companies the snapshot does not have
    const f = findCompany([...(rows ?? []), ...gated.keep.filter(r => !marketRowsByTicker.has(normalizeDecisionSymbol(r.t)))], text, r => ({ t: r.t, n: r.n }));
    if (f.kind === 'many') return chooseAnswer(text, f.rows.map(r => ({ t: r.t, n: r.n })));
    if (f.kind === 'none') return absentAnswer(text, `No company in our ${m === 'IN' ? 'India' : 'USA'} data matches this. Check the ticker or the market.`);
    const r0 = f.row, key = normalizeDecisionSymbol(r0.t);
    // the list picks by live prices only on a live screen while the market is open; the buy score always reads the row as shown
    const shown = liveNow ? withLive([r0], liveNow.q, m)[0] : r0, byLive = !!ccScreen?.live && open;
    const r = byLive ? shown : r0;
    const line = withLines(shown, lines.get(r0.t));
    const has = (list: readonly ScreenRow[]) => list.some(x => normalizeDecisionSymbol(x.t) === key);
    const steps: WhyStep[] = ipoScreen ? [
      {label:'Reclaimed IPO VWAP in the last 30 days and still above',ok:ipoHits.has(r0.t),
       detail:ipoHits.get(r0.t)?.day ?? 'No confirmed upward cross in the available history.'},
    ] : ccScreen ? ccSteps(r, ccScreen, ctx)
      : ssScreen ? [...explainRow(r0, ssScreen.filters, m, ctx.now).map(c => ({ label: c.label, ok: c.pass, detail: c.detail })), ...(trendScreen ? [] : switchSteps(r0, ctx))]
      : [{ label: 'Picked by this list', ok: has(listed), detail: has(listed) ? undefined : 'this list comes from its own source, not from rules on this page' }, ...(otherSetups && !reviewUniverse || aiSetups ? switchSteps(r0, ctx) : [])];
    if (!portfolio && !ipoScreen) steps.push(...(levels.active || ccScreen || shortScreen || !gate.enabled ? [] : [underStep(line)]), stretchStep(line));
    if(levels.active)steps.push({label:levelLabel,ok:!isBse(r0.t)&&levelPass(r0.t),detail:levels.read(m,r0.t)?.detail||'No verified match on the last completed close'});
    else if(showTrend&&gate.enabled&&!isBse(r0.t))steps.push({label:'Above daily EMA 200',ok:gate.pass(r0.t),detail:gate.state(r0.t)==='unknown'?'EMA unavailable':'Latest daily snapshot'});
    if(stagePass)steps.push({label:'Weekly Stage 2',ok:stagePass(r0.t,m,pickListing(r0.t).x),
      detail:stage.state(r0.t,m,pickListing(r0.t).x)==='unknown'?'Weekly stage unavailable':'Weekly stage from the screener snapshot'});
    if(emaOnly) steps.push({label:'Above both 50/200 EMA',ok:aboveBothEMA(line),detail:'Price must exceed both daily EMAs. Both values are required.'});
    if(salesOnly){
      const value=salesOf(r0);
      steps.push({label:'Quarterly sales YoY > 20%',ok:salesPass(value),detail:fin(value)?value+'%':'Quarterly sales growth unavailable'});
    }
    if (ccScreen?.live) steps.push({ label: 'Price used', ok: null, detail: byLive && liveNow?.q[`${m}:${r0.t}`] ? 'live' : `last screener build${byLive ? '; the list itself uses live prices' : ''}` });
    const st = review.record(r0.t).status, flag = reviewMap[reviewId(m, r0.t)]?.flag;
    if (!reviewMatches(reviewFilter, st, flag)) steps.push({ label: 'Your review filter', ok: false, detail: st === 'REJECTED' ? 'you rejected this company' : 'another review status is chosen' });
    if (!noMarketFilters) {
      const buy = buyScore(shown, rsOf(shown)).score ?? 0;
      if (techOnly) steps.push({ label: 'On the Technicals list', ok: techKeys.has(normTicker(r0.t)) });
      if (minBuy) steps.push({ label: `Buy score ${minBuy} or more`, ok: buy >= minBuy, detail: String(buy) });
      if (topGroups) { const rank = groups.get(industryKey(r0))?.rank; steps.push({ label: 'In a top 20 industry group', ok: (rank ?? Infinity) <= 20, detail: rank == null ? 'group rank not known' : `rank ${rank}` }); }
      if (noDanger) { const fr = readForensic(shown, m); steps.push({ label: 'Forensic score not in the danger zone', ok: fr?.band !== 'DANGER', detail: fr?.score == null ? 'not scored, so it stays' : `${fr.score}/100` }); }
      if (bothStrong) { const biz = businessScore(shown).score ?? 0; steps.push({ label: 'Both strong: buy 75 or more and business 80 or more', ok: buy >= 75 && biz >= 80, detail: `buy ${buy}, business ${biz}` }); }
    }
    if (otherSetups && otherSearch.trim()) steps.push({ label: `Search text "${otherSearch.trim()}"`, ok: `${r0.t} ${r0.n ?? ''}`.toLowerCase().includes(otherSearch.trim().toLowerCase()) });
    return decide(r0.t, r0.n, steps, { listed: has(sorted), unclear: byLive ? 'The list uses live prices, this check may use the last screener build.' : undefined });
  };
  const paged = ipoScreen || otherSetups || reviewUniverse || newSetups || sorted.length > 400;
  const pageCount = Math.max(1, Math.ceil(sorted.length / OTHER_PAGE_SIZE));
  const page = Math.min(otherPage, pageCount - 1);
  const firstRow = paged ? page * OTHER_PAGE_SIZE : 0;
  useEffect(() => { setOtherPage(0); if(listRef.current) listRef.current.scrollTop=0; }, [stage.enabled,emaOnly,salesOnly,stageOf,rowQuery, m, L.screen, otherSource, otherSearch, reviewFilter, sort]);
  const th = (k: string, label: string, num = true, tip = 'Sort (click again to flip)') => (
    <th className={k==='t'?'rt-name':num ? 'n' : ''} aria-sort={sort?.k === k ? (sort.d === 1 ? 'ascending' : 'descending') : 'none'} style={{ cursor: 'pointer', userSelect: 'none' }}
      title={tip} onClick={() => setSort((p) => (p?.k === k ? { k, d: p.d === 1 ? -1 : 1 } : { k, d: k === 't' || k === 'group' ? 1 : -1 }))}>
      <button type="button" className="rt-h">{label}{sort?.k === k ? (sort.d === 1 ? ' ▲' : ' ▼') : ''}</button>
    </th>);

  // ── keyboard: ↑ / ↓ through the screen's rows ──
  const listRef = useRef<HTMLDivElement | null>(null);
  const idx = sym && (sym.x==='BSE')===isBse(sym.t) ? sorted.findIndex((r) => r.t === sym.t && sym.m === m) : -1;
  const positioned = useRef(false);
  useEffect(()=>{
    if (positioned.current || !selection || idx<0) return;
    const targetPage = paged ? Math.floor(idx/OTHER_PAGE_SIZE) : 0;
    if (page!==targetPage) {setOtherPage(targetPage);return;}
    const target = listRef.current?.querySelector<HTMLElement>('[data-i="'+idx+'"]');
    if (!target) return;
    positioned.current=true;
    target.scrollIntoView({block:'nearest'});
    if (window.innerWidth<=1100) chartsRef.current?.scrollIntoView({block:'start'});
  },[selection,idx,page,paged]);
  const step = (d: 1 | -1) => {
    if (!sorted.length) return;
    let n = idx < 0 ? (d > 0 ? 0 : sorted.length - 1) : idx + d;
    while (n >= 0 && n < sorted.length && !selectable(sorted[n])) n += d;
    if (n < 0 || n >= sorted.length) return;
    if (paged) setOtherPage(Math.floor(n / OTHER_PAGE_SIZE));
    setSym(pickListing(sorted[n].t));
    requestAnimationFrame(()=>{
      const list=listRef.current, row=list?.querySelector<HTMLElement>('[data-i="'+n+'"]');
      if(!list||!row)return;
      const rect=row.getBoundingClientRect(), box=list.getBoundingClientRect();
      const top=list.querySelector('thead th')?.getBoundingClientRect().bottom??box.top;
      if(rect.top<top)list.scrollTop+=rect.top-top;
      else if(rect.bottom>box.bottom)list.scrollTop+=rect.bottom-box.bottom;
    });
  };

  // ── watchlist ──
  const [wl, wlUpdate, wlError] = useWatchlistStore();
  const [shortcutMessage, setShortcutMessage] = useState('');
  const watchKeys = useMemo(() => new Set(wl?.lists.flatMap(l=>l.sections.filter(s=>!s.book).flatMap(s=>s.items.map(itemKey))) ?? []),[wl]);
  const selectedReview = sym ? reviewId(sym.m,sym.t,sym.x) : '';
  const selectedRecord=sym&&sym.m===m&&sym.x!=='BSE'?review.record(sym.t,sym.x):null;
  const handleReviewKey = (e: React.KeyboardEvent) => {
    if (!sym || e.ctrlKey || e.metaKey || e.altKey || e.repeat || !shortcutAllowed(e.target)) return;
    const flag = flagForKey(e.key);
    if (flag !== null) {e.preventDefault();review.save(selectedReview,{flag:flag||undefined});return;}
    if (e.key.toLowerCase()==='n') {e.preventDefault();setDetailsOpen(true);setNotesOpen(true);return;}
    if (e.key.toLowerCase()==='w') {
      e.preventDefault();
      if (!wl) {setShortcutMessage('Watchlist is not loaded');return;}
      const list=activeList(wl),section=list.sections.find(s=>!s.book);
      if (!section) {setShortcutMessage('Choose a watchlist with a manual section');return;}
      const item={m:sym.m,t:sym.t,...(sym.x?{x:sym.x}:{})};
      if (findItem(list,itemKey(item))) {setShortcutMessage('Already in '+list.name);return;}
      const next=addItem(list,section.id,item);
      if(next===list){setShortcutMessage('Could not add symbol');return;}
      wlUpdate(s=>updateList(s,list.id,l=>addItem(l,section.id,item)));
      setShortcutMessage('Added to '+list.name);
    }
  };

  // ── resizing the side panels ──
  const drag = (side: 'l' | 'r') => (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = side === 'l' ? ((e.currentTarget as HTMLElement).previousElementSibling as HTMLElement | null)?.offsetWidth || L.leftW : L.rightW;
    const move = (ev: PointerEvent) => { const dx = ev.clientX - x0; save(side === 'l' ? { leftW: w0 + dx } : { rightW: w0 - dx }); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  // from the full-screen list to the chart of the chosen company
  const showChart = () => {
    closeListFull();
    if (window.innerWidth <= 1100) setTimeout(() => chartsRef.current?.scrollIntoView({ block: 'start' }), 60);
  };

  const copyList = () => {
    const txt = sorted.filter(selectable).map(r=>copyChartTicker(pickListing(r.t))).join(',');
    if(!txt)return;
    if (!navigator.clipboard?.writeText) { window.prompt('Copy these symbols',txt); return; }
    void navigator.clipboard.writeText(txt).then(()=>{ setCopied(true); setTimeout(()=>setCopied(false),1500); },()=>{window.prompt('Copy these symbols',txt);});
  };
  const [copied, setCopied] = useState(false);
  const [desk,setDesk] = useState<number|null>(null);

  const screenOptions = useMemo(() => {
    const mine = saved.filter((s) => s.market === m);
    const bi = BUILT_IN_SCREENS.filter((s) => s.market === m);
    return { mine, bi };
  }, [saved, m]);
  const metric = (r: ScreenRow) => metricOf(ccScreen, r);
  const leadScreen = !!trendScreen && LEAD_SCREENS.includes(trendScreen);
  const trendColumns = trendScreen ? trendEvidenceKeys(trendScreen).filter(key => !key.endsWith('Session') && !['jcPriorMargin', 'jcFiling', 'jcMarginGrowth', 'jcMarginStep', 'etEma30', 'etEma40'].includes(key)) : [];
  const showMetric = !trendScreen && !portfolio && !ibdLeaders && !shortlist && !otherSetups && !aiSetups && !newSetups && !convergence && !researchLens && !['1 month'].includes(metricOf(ccScreen, ({} as ScreenRow)).label);
  const symRow = useMemo(() => (sym && rows && sym.m === m && sym.x!=='BSE' ? marketRowsByTicker.get(normalizeDecisionSymbol(sym.t)) ?? null : null), [sym, rows, marketRowsByTicker, m]);
  const liveRow = sym?.x==='BSE' ? null : convergence ? (sym?.m===m ? convergenceOf.get(sym.t)?.row??symRow : null) : symRow && researchLens ? withLive([symRow],freshQuotes,m)[0] : symRow && liveNow ? withLive([symRow], liveNow.q, m)[0] : symRow;
  // zzz1327 — blanks in the Business row are filled from the company's own filings (Company Lab read of the chosen stock)
  const [lab, setLab] = useState<Record<string, any>>({});
  const labKey = selectedReview;
  const labMarket = commoditiesMode || sym?.x==='BSE' ? undefined : sym?.m;
  const labTicker = commoditiesMode ? undefined : sym?.t;
  const labCached = lab[labKey];
  useEffect(() => {
    if (!detailsOpen || !labMarket || !labTicker || commoditySpec(labTicker) || labCached !== undefined) return;
    const ctl = new AbortController();
    fetch(`/api/v1/company-lab?market=${labMarket}&tickers=${encodeURIComponent(labTicker)}&strict=1`, { signal: ctl.signal })
      .then(r => { if (!r.ok) throw Error(`HTTP ${r.status}`); return r.json(); })
      .then(j => {
        // Company Lab can suggest close spellings or move a name to another market.
        // Never attach that alternate issuer's figures to the selected chart.
        const card = j?.cards?.[0];
        if (!ctl.signal.aborted) setLab(x => ({ ...x, [labKey]: card?.ok && card.market === labMarket && card.ticker === labTicker ? card : false }));
      })
      .catch(() => { if (!ctl.signal.aborted) setLab(x => ({ ...x, [labKey]: false })); });
    return () => ctl.abort();
  }, [detailsOpen, labKey, labMarket, labTicker, labCached]);
  const [chartFilings, setChartFilings] = useState<Record<string, ChartFilingFigures | false>>({});
  const [checkedCash,setCheckedCash]=useState<Record<string,IndiaChartInputs>>({});
  const initialFiling=labCached || chartFilings[labKey];
  const chartBase=chartFilings[labKey];
  const checked=checkedCash[labKey]||(chartBase?chartBase.indiaChart:undefined);
  const filingCached=useMemo(()=>initialFiling?.indiaChart?.checkCash&&checked?
    {...initialFiling,indiaChart:matchReportedCash(initialFiling.indiaChart,checked)}:initialFiling,[initialFiling,checked]);
  const checkRule=useCallback(async(signal:AbortSignal)=>{
    if(!labTicker||labMarket!=='IN')return;
    const url='/api/v1/command-center/chart-fundamentals?market=IN&cashLine=1&ticker='+encodeURIComponent(labTicker);
    const res=await fetch(url,{signal,cache:'no-store'});
    if(!res.ok)throw Error('Cash flow lookup failed');
    const reply=await res.json();
    if(signal.aborted)return;
    if(!reply.ok||reply.ticker!==labTicker||reply.market!==labMarket)throw Error('Wrong issuer');
    if(reply.figures?.indiaChart?.fcf)setCheckedCash(prev=>({...prev,[labKey]:reply.figures.indiaChart}));
  },[labTicker,labMarket,labKey]);
  useEffect(() => {
    if (!labMarket || !labTicker || commoditySpec(labTicker) || filingCached !== undefined) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      const url = `/api/v1/command-center/chart-fundamentals?market=${labMarket}&ticker=${encodeURIComponent(labTicker)}`;
      void fetch(url, { signal: ctl.signal }).then(async r => {
        if (!r.ok) throw Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (!ctl.signal.aborted) setChartFilings(x => ({ ...x, [labKey]: j.ok && j.market===labMarket && j.ticker===labTicker ? j.figures ?? false : false }));
      }).catch(() => { if (!ctl.signal.aborted) setChartFilings(x => ({ ...x, [labKey]: false })); });
    }, 350);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [labKey, labMarket, labTicker, filingCached]);
  const stats0 = detailsOpen && liveRow ? keyStats(liveRow, m, rsOf(liveRow), ctx.now, filingCached) : null;
  const stats = stats0 ? fillFromLab(stats0, lab[labKey]) : null;
  const labLoading = !!sym && lab[labKey] === undefined;
  const fundamentals = useMemo(() => chartFundamentals(symRow, filingCached, labMarket ?? m, ctx.now), [symRow, filingCached, labMarket, m, ctx.now]);
  const dayChange = dayChangeStat(symRow, sym && sym.m === m && sym.x!=='BSE' ? liveNow?.q[`${m}:${sym.t}`] : null, m, ctx.now);
  const rejectSelected = () => {
    if (!sym || !selectedRecord) return;
    const wasRejected = selectedRecord?.status === 'REJECTED';
    if (!review.saveRecord(sym.t, sym.x, { status: wasRejected ? 'NEUTRAL' : 'REJECTED' })) return;
    if (!wasRejected && reviewFilter !== 'all' && reviewFilter !== 'rejected') {
      const next = sorted[idx + 1] ?? (idx > 0 ? sorted[idx - 1] : undefined);
      setSym(next ? pickListing(next.t) : null);
    }
  };
  const selectedConvergence = sym?.m===m ? convergenceOf.get(sym.t) : undefined;
  const selectedSupport=supportLens&&liveRow&&lensMatches(liveRow,L.screen,ctx)?supportEvidence(liveRow,L.screen):null;
  const commodityChart = commoditiesMode || !!commoditySpec(sym?.t ?? '');
  const companyScreen = useCompanyFullscreen(chartsRef, !!sym && !commodityChart && !listFull);
  const symBuy = liveRow && (!convergence || selectedConvergence) ? (buyOf.get(liveRow.t) || buyScore(liveRow, rsOf(liveRow))) : null;
  const checkpoint = reviewMap[selectedReview]?.check;
  const today = bookDay(sym?.m??m);
  const [bookMessage,setBookMessage]=useState('');
  const [pendingBook]=useState(()=>{
    try{return source&&!directCall?readHandoff(sessionStorage,source):null}catch{return null}
  });
  const heldReview = pendingBook && selection && sym && sym.x!=='BSE' && sym.m===selection.market && sym.t===selection.selected
    ? pendingBook : null;
  const bookLink = sym?.m==='US'?'/us-portfolio-book':'/portfolio';
  const shownCells = ((ipoScreen && !selectedIpo)||(early&&!sym) ? [] : cells).slice(0, L.charts).map((stored, i): GridCell => {
    const c = commoditiesMode && (L.sync || i === 0) ? { ...stored, t: future, m: 'US' as const, x: undefined }
      : sym && (L.sync || i===0 || (ipoScreen && (stored.m!==m || stored.x==="BSE" || !ipoHits.has(stored.t)))) ? {...stored,t:sym.t,m:sym.m,x:sym.x} : stored;
    return commoditySpec(c.t) && c.tf !== 'D' && c.tf !== 'W' && c.tf !== 'M' ? { ...c, tf: 'D' } : c;
  });
  // zzz1395 — TradingView-fast list stepping: the next two rows (and the one before) are loaded in the background for every
  // open chart's timeframe once the current charts have their answers, so ↓ / Next shows candles from memory
  useEffect(() => {
    if (idx < 0 || !sorted.length) return;
    const rows = [sorted[idx + 1], sorted[idx + 2], sorted[idx - 1]].filter(Boolean);
    const urls: string[] = [];
    for (const r of rows) for (const c of shownCells) if (c.tf === 'D' || c.tf === 'W' || c.tf === 'M') urls.push(cellUrl({tf:c.tf,...pickListing(r.t)}));
    if (urls.length) prefetchCharts([...new Set(urls)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, sorted, m, shownCells.map((c) => c.tf).join()]);
  const filtersOn = noMarketFilters ? 0 : [techOnly, bothStrong, noDanger, topGroups, minBuy > 0, reviewFilter !== 'active'].filter(Boolean).length;
  const resetIpoFilters = () => {
    setSym(null);setSort(null);setOtherPage(0);setIpoReview('all');setIpoSales(false);
    setLookup({key:lookupKey,text:''});
  };
  const pickScreen = (id: string) => { if(id===IPO_SCREEN)resetIpoFilters(); save({ screen: id }); setSym(null); setSort(id === CONVERGENCE_ID ? { k: 'convergence', d: -1 } : CC_SCREENS.some((x) => x.id === id) ? { k: 'buy', d: -1 } : null); if (id === PORTFOLIO_ID) setSavedReviewFilter('all'); };
  const screenName = selection ? selection.label : early ? EARLY_TITLE : hidden ? 'Hidden Strength · '+HIDDEN_RULES[hidden].title : ipoScreen ? IPO_LABEL : newSetups ? 'New Stocks · 7 days' : ccScreen ? `${ccScreen.num} ${ccScreen.name}` : convergence ? '12 Prime Setups' : aiSetups ? '13 AI Screeners' : otherSetups ? OTHER_SCREENERS_LABEL : portfolio ? (m === 'IN' ? 'My India Portfolio' : 'My US Portfolio')
    : shortlist ? `${shortlist.num} ${shortlist.name}` : trendScreen ? TREND_SCREENS.find((x) => x.id === trendScreen)?.name ?? 'Trend' : ibdLeaders ? IBD_LEADERS_NAME : commoditiesMode ? 'Commodities'
    : [...RS_LENSES, ...SUPPORT_LENSES].find((x) => x.id === L.screen)?.label ?? ssScreen?.name ?? 'Choose a screen';
  const researchRows=useMemo(()=>sorted.filter(r=>selectable(r)&&!isBse(r.t)),[sorted,isBse,selectable]);
  const bseCount=sorted.filter(r=>isBse(r.t)).length;
  useAskScope(m, researchRows, sym?.m === m && sym.x!=='BSE' ? sym.t : undefined,
    {label:bseCount?screenName+' · '+bseCount+' BSE listings excluded':screenName,asOf:snap?.m===m?snap.builtAt??undefined:undefined});
  // zzz1479: a list width chosen on a wide screen must leave room for the chart on a narrower one (it was squeezed to about 190 px)
  const cols = `max(300px, min(${L.leftW}px, 100% - ${486 + (L.showList ? L.rightW + 6 : 0)}px)) 6px minmax(0,1fr)${L.showList ? ` 6px ${L.rightW}px` : ''}`;
  const reviewRows = useMemo(()=>commoditiesMode ? [] : researchRows.map(r=>{
              const risk=readForensic(r,m), vol=volumeOf(r);
              return {t:r.t,px:r.px,chg:r.chg,ema50:r.ema50,ema200:r.ema200,month:r.perf1M,cash:r.cp3,roce:r.roceTTM??r.roceFY,pe:r.pe,debt:r.de,sales:r.revQYoY,eps:r.epsQYoY,name:String(r.n??r.t),industry:String(r.ind||r.sec||'—'),rs:rsOf(r),
                buy:buyOf.get(r.t)?.score??null,business:businessOf.get(r.t)?.score??null,
                volume:vol?.score??null,volumeDate:vol?.asOf??'',danger:risk?.band==='DANGER',forensic:risk?.score??null};
            }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commoditiesMode, researchRows, m, ranks, buyOf, businessOf, tableVolume, volumeReports, volumeCut, ibdLeaders, ibdReference, marketRowsByTicker]);
  const buckets = ['Risk','Aligned','Demand','Incomplete'];
  const totals=useMemo(()=>{
    const counts=[0,0,0,0];
    for(const row of reviewRows){const i=['Risk','Aligned','Demand','Incomplete'].indexOf(focusOf(row));if(i>=0)counts[i]++}
    return counts;
  },[reviewRows]);
  const priceAt = liveNow ? `quotes as of ${new Date(liveNow.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : snap?.builtAt ? `screener built ${new Date(snap.builtAt).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';

  return (
    <div ref={rootRef} className={`mc-mchart mc-cc ${workspaceThemeClass(light, true)}`} style={fitH ? { height: fitH } : undefined}>
      <style>{MULTICHART_CSS}{CC_CSS}{resultStyle}</style>
      <div className={`mc-cc-top${optsOpen ? ' opts' : ''}`}>
        <NavLink href="/" className="mc-mlink" title="Home (the Command Center hides the site menus)">← Home</NavLink>
        <NavLink href="/charts" className="mc-mlink">Charts</NavLink>
        <NavLink href={'/market-leadership?market='+(m==='US'?'us':'india')} className="mc-mlink">Market risk</NavLink>
        <NavLink href={'/multibagger?tab=technicals-'+(m==='US'?'usa':'ind')} className="mc-mlink">Technicals</NavLink>
        <NavLink href={'/bets?market='+m} className="mc-mlink">Bets</NavLink>
        <h1>🛰 Command Center</h1>
        <span className="mc-mseg" role="group" aria-label="Market">
          {(['US', 'IN'] as const).map((x) => <button key={x} type="button" aria-pressed={m === x} onClick={() => { save({ market: x, ...(trendScreen ? { screen: 'ss:' + trendScreenId(trendScreen, x) } : x === 'IN' && commoditiesMode ? { screen: 'rs-stage2' } : {}) }); setSym(null); }}>{x === 'US' ? 'USA' : 'India'}</button>)}
        </span>
        <button type="button" className="mc-cc-btn mc-cc-optbtn" aria-expanded={optsOpen} onClick={() => setOptsOpen((v) => !v)}>Options {optsOpen ? '▴' : '▾'}</button>
        <label className="mc-mchk" title={`Only companies worth ${CAP_BAND[m].text}`}><input type="checkbox" disabled={noMarketFilters} checked={!noMarketFilters && L.smallMid} onChange={(e) => save({ smallMid: e.target.checked })} /> Small &amp; mid caps ({CAP_BAND[m].text})</label>
        <label className="mc-mchk" title={`Only names traded ${LIQ_TEXT[m]} (20-session average)`}><input type="checkbox" disabled={noMarketFilters} checked={!noMarketFilters && L.liquidOnly} onChange={(e) => save({ liquidOnly: e.target.checked })} /> Liquid only ({LIQ_TEXT[m]})</label>
        <span className="mc-mseg" role="group" aria-label="How many charts">
          {([1, 2, 4] as const).map((n) => <button key={n} type="button" aria-pressed={L.charts === n} onClick={() => save({ charts: n })}>{n} chart{n > 1 ? 's' : ''}</button>)}
        </span>
        <label className="mc-mchk" title="Picking a symbol changes every chart (each keeps its own timeframe)"><input type="checkbox" checked={L.sync} onChange={(e) => save({ sync: e.target.checked })} /> Symbol sync</label>
        <label className="mc-mchk"><input type="checkbox" checked={L.showList} onChange={(e) => save({ showList: e.target.checked })} /> Watchlist</label>
        <span style={{ flex: 1 }} />
        <span className="dim" style={{ fontSize: 12 }}>{open ? `${m === 'US' ? 'US' : 'India'} market open` : 'market closed'}{priceAt ? ` · ${priceAt}` : ''}</span>
        {sym && !commoditiesMode && <AddToWatchlist store={wl} update={wlUpdate} market={sym.m} ticker={sym.t} exchange={sym.x} />}
        <WorkspaceThemeToggle light={light} onToggle={toggleLight} />
        <MarketContext key={m} market={m} breadth={breadth} builtAt={snap?.m===m?snap.builtAt:null}
          held={review.heldSymbols} bookAt={review.bookAt} bookError={review.bookError}
          rows={marketRowsByTicker} reviews={review.reviews} />
      </div>

      <div className="mc-cc-body" style={{ gridTemplateColumns: cols }}>
        {/* ── screener ── */}
        <section className={`mc-cc-pane${listFull ? ' full' : ''}`} aria-label="Screener">
          <ScreenFinder key={m} current={L.screen} title={screenName} market={m} open={screensOpen} show={setScreensOpen}
            quick={[NEW_SETUPS_ID,IPO_SCREEN,'rs-stage2','strong-close',CONVERGENCE_ID,PORTFOLIO_ID]}
            choices={[
              {id:IPO_SCREEN,name:IPO_LABEL,group:'Discovery',hint:'IPO winners · Reclaimed IPO VWAP in the last 30 calendar days and still above',run:()=>pickScreen(IPO_SCREEN)},
              {id:NEW_SETUPS_ID,name:'New Stocks · 7 days',group:'Discovery',run:()=>pickScreen(NEW_SETUPS_ID)},
              {id:CONVERGENCE_ID,num:'12',name:'Prime Setups · All Screens',group:'Discovery',hint:'Cross-screen confirmation, entry risk and business quality',run:()=>pickScreen(CONVERGENCE_ID)},
              ...(m==='IN'?[{id:EARLY_ID,name:EARLY_TITLE,group:'Discovery',hint:'Small and micro caps · new promoters, management, equity infusion, products, capacity, turnaround, credit and order wins',run:()=>pickScreen(EARLY_ID)}]:[]),
              ...(m==='IN'?hiddenKeys.map(k=>({id:hiddenId(k),name:HIDDEN_RULES[k].title,group:'Hidden Strength',hint:HIDDEN_RULES[k].rule,run:()=>pickScreen(hiddenId(k))})):[]),
              ...CC_SCREENS.map(s=>({id:s.id,num:String(s.num),name:s.name,live:!!s.live,hint:s.plain,
                group:[1,2,3,11].includes(Number(s.num))?'Leaders & momentum':[5,6,9].includes(Number(s.num))?'Stage & trend':'Breakouts & bases',
                run:()=>pickScreen(s.id)})),
              {id:IBD_LEADERS_ID,num:'20',name:IBD_LEADERS_NAME,group:'Leaders & momentum',run:()=>pickScreen(IBD_LEADERS_ID)},
              {id:PORTFOLIO_ID,name:m==='IN'?'My India Portfolio':'My US Portfolio',group:'My research',run:()=>pickScreen(PORTFOLIO_ID)},
              ...SHORTLISTS.map(s=>({id:s.id,num:String(s.num),name:s.id==='technicals-best'?(m==='IN'?'India Technicals':'USA Technicals'):s.name,group:'My research',run:()=>pickScreen(s.id)})),
              ...TREND_SCREENS.map(screen=>({id:'ss:'+trendScreenId(screen.id,m),name:screen.name,group:'Trend studies',run:()=>pickScreen('ss:'+trendScreenId(screen.id,m))})),
              {id:AI_SETUPS_ID,num:'13',name:'AI Screeners',group:'More tools',run:()=>pickScreen(AI_SETUPS_ID)},
              {id:OTHER_SCREENERS_ID,name:OTHER_SCREENERS_LABEL,group:'More tools',run:()=>pickScreen(OTHER_SCREENERS_ID)},
              {id:'commodities',name:'Commodities',hint:'Switches to the US workspace',group:'More tools',run:()=>{save({screen:'commodities',market:'US'});setSort(null);setSym(null)}},
              ...RS_LENSES.map(s=>({id:s.id,name:s.label,group:'Relative strength',run:()=>pickScreen(s.id)})),
              ...SUPPORT_LENSES.map(s=>({id:s.id,name:s.label,group:'Support entries',run:()=>pickScreen(s.id)})),
              ...[...screenOptions.mine,...screenOptions.bi].map(s=>({id:'ss:'+s.id,name:s.name,group:screenOptions.mine.some(x=>x.id===s.id)?'My saved screens':'Stock screener',run:()=>{
                save({screen:'ss:'+s.id});setSym(null);if(s.id===REJECT_SCANNER_ID)setSavedReviewFilter('all');setSort({k:'buy',d:-1});
              }}))
            ]}/>
          {!commoditiesMode&&<div style={{flex:'none',padding:'3px 8px',display:'flex',flexWrap:'wrap',alignItems:'center',gap:6}}>
            <StageTwoControl gate={stage}/>
            {stage.enabled&&supportLens&&<span className="dim">Screen only · daily report unchanged</span>}
          </div>}
          {early ? <EarlyChangePanel scan={changes} list={listRef} selected={sym?.t??null}
            pick={t=>setSym(pickListing(t))} chart={showChart} full={listFull} toggle={listFull?closeListFull:openListFull}
            copy={copyList} copied={copied}/>
          : hidden ? <HiddenStrengthPanel key={hidden} active={hidden} scan={strength} list={listRef}
            linked={hiddenKey(linkedScreen)===hidden?linked:''} selected={sym?.t??null}
            onPick={t=>setSym(pickListing(t))} onChart={showChart} onSwitch={k=>{if(k!==hidden)pickScreen(hiddenId(k));}}
            full={listFull} toggleFull={listFull?closeListFull:openListFull} copy={copyList} copied={copied}/>
          : commoditiesMode ? <CommodityList selected={future} onPick={pickFuture} /> : <>
          <div className="mc-cc-plain">
            {ipoScreen ? ipoScan && <IpoCrossPanel audit={ipoScan.audit} market={m} scan={ipoScan} visible={sorted.length}
              refresh={()=>setSnapshotRetry(n=>n+1)} busy={snapshotLoading}
              showAll={()=>{resetIpoFilters();if(stage.enabled)stage.toggle()}} /> : ibdLeaders ? <>
              {m === 'US' && <div className="mc-mseg" role="group" aria-label="IBD-style view">
                <button type="button" aria-pressed={!ibdReference} onClick={() => { setIbdReference(false); setSort(null); setSym(null); }}>Portal ranking</button>
                <button type="button" aria-pressed={ibdReference} onClick={() => { setIbdReference(true); setSort(null); setSym(null); }}>Reference screenshot</button>
              </div>}
              <div>{ibdReference ? `Undated reference · ${ibdCoverage}/50 tickers in the US snapshot · ${ibdOverlap} overlap with portal selections`
                : ibdWeekly ? `Weekly selection · close ${ibdWeekly.session} · ${ibdList?.length ?? 0}/50 qualified`
                : ibdComparison?.session ? `Preview · close ${ibdComparison.session} · ${ibdList?.length ?? 0}/50 qualified` : 'Waiting for completed market data.'}</div>
              {!ibdWeekly && !ibdReference && !!ibdComparison?.live && <small>Prices are the last completed close. RS was read during trading, so ranks can shift a little until the close.</small>}
              {!!ibdProxyCount && !ibdReference && <small>{ibdProxyCount} use a 50-day proxy until 10-week data is available.</small>}
              <details><summary>Selection rules</summary>
                <div>{ibdRules.listing} with quarterly filing data. Close ≥ {ibdRules.priceText}, ≥ {ibdRules.volumeText} average daily traded, above the 10-week average, and portal RS and composite both 90+. Weekly selections use the final completed session of the week.</div>
                <div>Portal composite uses RS (50%), EPS growth (25%), sales growth, operating margin and ROE (15%), accumulation (5%), and industry strength (5%). IBD’s exact ratings and selection are proprietary.</div>
              </details>
              {m === 'US' && <><NavLink href={IBD_METHODOLOGY} className="mc-mlink">Published methodology</NavLink>{' · '}<NavLink href={IBD_OFFICIAL} className="mc-mlink">Official IBD list</NavLink></>}
            </> : directCall&&selection ? <>
              <b>Call review · {selection.selected}</b> · Temporary view. <a className="mc-mlink" href="/command-center">Open saved layout</a>
            </> : selection ? <>
              {bseCount>0 && <div>{bseCount} BSE listings · chart only. Screener scores, Review and Ask exclude these rows.</div>}
              <b>{selection.symbols.length} selected · {new Date(selection.at).toLocaleString()}</b> · Original order. Quotes refresh separately.
              <div><a href={selection.from} className="mc-mlink" onClick={e=>{
                if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&document.referrer===new URL(selection.from,location.origin).href){e.preventDefault();history.back();}
              }}>← Return to {selection.label}</a></div>
            </> : portfolio ? <>
              <b>{m === 'IN' ? 'India portfolio' : 'US Portfolio Book'} · {review.bookError||(!review.bookAt?'Reading holdings…':heldList.length+' holding'+(heldList.length===1?'':'s'))}</b> — read from your book and refreshed automatically when it changes; no copying into a watchlist needed. The EMA checkbox filters this list only. Your holdings and risk alerts are unchanged.
              <div><NavLink href={m === 'IN' ? '/portfolio' : '/us-portfolio-book'} className="mc-mlink">Open {m === 'IN' ? 'Portfolio' : 'US Portfolio Book'}</NavLink></div>
            </> : shortlist ? <>
              {cbList && <><b>Quality preset on · {m === 'IN' ? 'India' : 'USA'}</b> · the same list as the Conviction Beats page, best first. It renews itself{shortlistResult?.at ? `, last at ${new Date(shortlistResult.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}.
                {cbLateCount > 0 && <div><button type="button" className="mc-cc-btn" aria-pressed={cbLate} onClick={() => setCbLate(v => !v)}>{cbLate ? `Hide ${cbLateCount} extended or fading` : `Show ${cbLateCount} extended or fading`}</button></div>}</>}
              {technicalShortlist && 'Best entries from the market’s Technicals list · technical score 60+ near a valid pivot.'}
              {shortlist.id === 'special-situations' && 'Confirmed, higher-priority events with a verified stock ticker.'}
              {shortlist.id === 'transformation-radar' && (m === 'IN' ? 'India filings · confirmed changes first, followed by evidenced Watch names.' : 'The Transformation Radar covers India filings.')}
              {shortlist.id === 'transformational-gainers' && 'Strong events from the Transformational Gainers board, in its existing rank order.'}
              {shortlist.id === 'special-situations' && shortlistResult?.at && ` The events are being checked again; this is the last good list, ${new Date(shortlistResult.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`}
              {shortlistResult?.error && (cbList ? ' The live list did not answer; this is the copy kept in this browser.' : ' Source refresh unavailable.')}
              {technicalShortlist && techList?.market === m && techList.error && ' Technicals list unavailable.'}
              <div><NavLink href={m === 'US' && shortlist.id === 'conviction-beats' ? '/us-conviction-beats'
                : m === 'US' && technicalShortlist ? '/multibagger?tab=technicals-usa' : shortlist.href} className="mc-mlink">Open {shortlist.name}</NavLink></div>
            </> : otherSetups ? <>
              <div><label>Source <select className="mc-min" aria-label="Other Screener source" value={otherSource} onChange={e => {
                const source = e.target.value;
                if (source===IPO_SCREEN) { pickScreen(IPO_SCREEN); return; }
                setOtherSource(source); setSym(null);
                if (source === REJECT_SCANNER_ID) setSavedReviewFilter('all');
              }}>
                <option value="">All named setups</option>
                <option value={IPO_SCREEN}>{IPO_LABEL} ↗</option>
                {otherOptions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label></div>
              {reviewUniverse ? 'Every company in the market snapshot that passes the two rules below. Use the review filter to narrow the list.' : 'One row per stock. Use Source to open an individual setup.'}
              <div><input className="mc-min" aria-label="Find a company in Other Screeners" placeholder="Find ticker or company" value={otherSearch} onChange={e => setOtherSearch(e.target.value)} /></div>
            </> : aiSetups ? <>
              <b>AI Screeners</b> · One row per stock. Use Source to open an individual AI screen.
              {!aiRead && ' Loading screens…'}
              {aiRead?.unavailable.length ? ` Waiting on ${aiRead.unavailable.join(', ')}.` : ''}
              <div><label>Source <select className="mc-min" aria-label="AI Screener source" value={aiSources.includes(aiSource) ? aiSource : ''} onChange={e => setAiSource(e.target.value)}>
                <option value="">All AI screens</option>
                {aiSources.map(id => <option key={id} value={id}>{AI_SOURCE_NAMES[id] ?? id}</option>)}
              </select></label> · <NavLink href={`/screeners?view=ai&market=${m}`} className="mc-mlink">Open AI Screeners</NavLink></div>
            </> : newSetups ? <>
              <b>{addDays(setupsToday, -6)} through {setupsToday}</b> · market calendar.
              {setupError ? ' New setup history could not be refreshed.' : !newRead ? ' Loading setup history…' : !newRead.baseline
                ? ' The next screener build will establish the starting list.' : ` Screen history starts ${newRead.baseline}. Earlier dates appear when supported by a dated signal or filing.`}
              {researchLoading ? ' Loading dated sources…' : Object.values(researchLists ?? {}).some(s => s.error) ? ' Some dated sources could not be refreshed.' : ''}
              <div><label>Source <select className="mc-min" aria-label="New Stocks source" value={sourceNames.has(setupSource) ? setupSource : ''} onChange={e => setSetupSource(e.target.value)}>
                <option value="">All tracked screens</option>
                {[...sourceNames].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label></div>
            </> : convergence ? <>All-screen convergence · {evidence?.scanned??0} nonempty screens checked. Liquid, RS ≥70, Buy ≥60, ≥2 distinct positive families, above SMA50 within 3 ATR and max(7%, 2×ADR), capped at 12%. Weekly Stage 2 required except young IPOs with no 200-day history. Snapshot membership; fresh quotes recheck entry risk for up to {LIVE_MAX-1} snapshot candidates.</> : researchLens ? <>{rsLens?RS_LENSES.find(s=>s.id===L.screen)?.hint: <>Support uses simple moving averages (−3% to +5%). The daily email follows your saved size, liquidity, EMA and sales filters for both support screens. Only current closes qualify. Rejected stocks stay hidden. <NavLink className="mc-mlink" href="/alerts-center?view=auto">Email preview ↗</NavLink></>}{rsLens?' · '+research.scan.past.note:''}</> : ccScreen ? <>{ccScreen.plain}{ccScreen.id==='ipo-leaders' && <> This screen tracks IPO momentum. <button className="mc-cc-btn" type="button" onClick={()=>pickScreen(IPO_SCREEN)}>View {IPO_LABEL}</button></>}<ScreenProof market={m} id={`cc:${ccScreen.id}`} /></> : ssScreen ? <>{trendScreen === MULTIYEAR_BASE_ID ? <>
              <div>Under the same ceiling for 3 years or longer, read separately on daily, weekly and monthly charts. Highest score first; all three charts agreeing counts most.</div>
              <div className="mc-mseg" role="group" aria-label="Stage of the base" style={{ margin: '4px 0' }}>
                {([0, 3, 2, 1] as const).map(s => <button key={s} type="button" aria-pressed={mybStage === s} onClick={() => { setMybStage(s); setSym(null); }}>{s ? MYB_STAGE_TEXT[s] : 'All'} {result.filter(r => !s || r.mybSt === s).length}</button>)}
              </div>
              <details><summary>Rules, score and test result</summary><div>{ssScreen.note}</div><div>{MYB_PROOF[m]}</div></details>
            </> : ssScreen.note || 'Stock Screener rules.'}{trendScreen && <> <NavLink href={`/stock-screener?screen=${ssScreen.id}`} className="mc-mlink">Open Stock Screener ↗</NavLink></>}</> : 'Pick a screen.'}
            {ccScreen?.id === 'volume-surge' && <> Bar now: {rvolBar(ctx.sessionDone).toFixed(2)}×{open ? ' (mid-session)' : ''}.</>}
            {ccScreen?.live && open && !liveNow && <> Reading live prices…</>}
            {convergence && evidence && <details style={{marginTop:4}}><summary style={{cursor:'pointer'}}>Screen analytics · {evidence.hits.size} unique matches → {ranked.length} Prime candidates</summary><div style={{maxHeight:240,overflow:'auto'}}><table className="mc-cc-tbl"><thead><tr><th>Screen</th><th>Family</th><th className="n">Matches</th><th className="n">Prime</th></tr></thead><tbody>{evidence.coverage.map(s=><tr key={s.id}><td>{s.name}</td><td>{s.family??'Context'}</td><td className="n">{s.matched}</td><td className="n">{ranked.filter(c=>c.hits.some(h=>h.id===s.id)).length}</td></tr>)}</tbody></table><small>Snapshot counts, not unique votes. Empty screens excluded. Prime counts are before optional table filters; names can occur in multiple screens.</small></div></details>}
          </div>
          {ipoScreen && ipoScan && [rowQuery.trim().toUpperCase() || (linkedM===m ? linked : '')].map(t=>{
            const status=ipoScan.audit.get(t);
            const day=ipoScan.excludedDates.get(t);
            return t && status && !ipoHits.has(t) ? <div key={t} role="status" aria-label="Excluded IPO stock"><b>{t} excluded</b> · {status}{day && ' · Earlier reclaim '+day+' predates '+ipoScan.from}</div> : null;
          })}
          {!directCall && !ipoScreen && !commoditiesMode && researchRows.length>0 && <PeerCheck scope="screen" items={researchRows.map(r=>({m,t:r.t}))}
            onPick={({t})=>{
              const i=sorted.findIndex(r=>r.t===t);
              if(i<0)return;
              if(paged)setOtherPage(Math.floor(i/OTHER_PAGE_SIZE));
              setSym(pickListing(t));showChart();
            }}/>}
          {reviewRows.length>0 && <DecisionLine rows={reviewRows} selected={sym?.m===m?sym.t:undefined} onPick={t=>{
            const n=sorted.findIndex(r=>r.t===t);
            if(n<0)return;
            if(paged)setOtherPage(Math.floor(n/OTHER_PAGE_SIZE));
            setSym(pickListing(t));
            if(sym?.t===t||window.innerWidth>1100)showChart();
            requestAnimationFrame(()=>listRef.current?.querySelector<HTMLElement>('[data-i="'+n+'"]')?.scrollIntoView({block:'nearest'}));
          }}/>}
          {reviewRows.length>0 && <div className="cc-pulse" aria-label="Review filtered companies">
            {buckets.map((name,i)=><button type="button" key={name} aria-haspopup="dialog" title={'Review '+name.toLowerCase()+' companies'} onClick={()=>setDesk(i+1)}>
              <span>{name}</span> <b>{totals[i]}</b>
              <i style={{width:100*totals[i]/reviewRows.length+'%',background:['#df684e','#14957e','#5084d8','#a69673'][i]}}/>
            </button>)}
          </div>}
          {desk!==null && <ReviewDesk initial={desk} market={m} stamp={priceAt} close={()=>setDesk(null)}
            pick={t=>{setDesk(null);setSym(pickListing(t));showChart()}} rows={reviewRows}/>}
          <div className="mc-cc-count">
            <label className="mc-mchk" style={{cursor:'pointer',fontWeight:650}} title="Latest reported quarter vs the same quarter last year. Exactly 20% and unknown growth are excluded. Support screens share this setting with the daily email.">
              <input type="checkbox" disabled={portfolio} checked={salesOnly} onChange={e=>{
                const enabled=e.target.checked;
                setSalesOnly(enabled);
                if(enabled&&sym&&!sorted.some(r=>r.t===sym.t&&salesPass(salesOf(r))))setSym(null);
                if(!enabled&&sort?.k==='salesYoY')setSort(null);
              }}/> Sales YoY &gt; 20% · quarterly
            </label>
            {!levels.active && !ipoScreen && <label className="mc-mchk" style={{cursor:'pointer',fontWeight:650}} title="Price must be strictly above both the 50-day and 200-day exponential moving averages. Both EMAs are required.">
              <input type="checkbox" disabled={portfolio} checked={emaOnly} onChange={e=>{
                const enabled=e.target.checked;
                setEmaOnly(enabled);
                if(enabled&&sym&&!sorted.some(r=>r.t===sym.t&&aboveBothEMA(r)))setSym(null);
              }}/> Above both 50/200 EMA
            </label>}
            <span role="status" style={{whiteSpace:'nowrap'}} title={rows ? [rows.length.toLocaleString()+' in market',!portfolio&&leftOut,trendCoverage!=null&&trendCoverage+' with complete inputs'].filter(Boolean).join(' · ') : undefined}>
              <b>{rows ? sorted.length.toLocaleString() : '…'}</b> {sorted.length === 1 ? 'company' : 'companies'}
            </span>
            {gated.waiting > 0 && <span className="dim" role="status">· checking {gated.waiting} more</span>}
            {trendScreen && rows && sorted.length > 0 && trendInputs(rows, trendScreen)?.ok === false && <span role="status" style={{ color: '#D97706' }}>· {emptyTrendText(rows, trendScreen)}</span>}
            {!ipoScreen && <button type="button" className="mc-cc-btn" disabled={snapshotLoading}
              onClick={() => setSnapshotRetry(n => n + 1)}>{snapshotLoading ? 'Checking data…' : 'Refresh data'}</button>}
            <span style={{ flex: 1 }} />
            {!commoditiesMode && <button type="button" className="mc-cc-btn" style={{background:'#125963',color:'white',borderColor:'#125963'}} aria-haspopup="dialog" onClick={()=>setDesk(0)} disabled={!reviewRows.length}>Review</button>}
            <button type="button" className="mc-cc-btn" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}>Filters{filtersOn ? ` (${filtersOn} on)` : ''} {filtersOpen ? '▴' : '▾'}</button>
            <button type="button" className="mc-cc-btn" onClick={() => window.dispatchEvent(new Event('mc:ask-open'))}>✦ Ask AI</button>
            {result.length > 0 && <button type="button" className="mc-cc-btn" onClick={copyList} title={m === 'IN' ? 'Copies NSE:A,NSE:B… (TradingView format)' : 'Copies A,B,… (TradingView format)'}>{copied ? '✓ Copied' : 'Copy list'}</button>}
            {listFull && sym && sym.m === m && <button type="button" className="mc-cc-btn" onClick={showChart} title="Leaves full screen and shows this company's chart. A double click on a row does the same.">Chart of {sym.t}</button>}
            <button type="button" className="mc-cc-btn" aria-pressed={listFull} onClick={listFull ? closeListFull : openListFull} title={listFull ? 'Back to the list beside the charts (Esc)' : 'Show this list over the whole screen, with every column'}>{listFull ? '✕ Exit full screen' : '⛶ Full screen'}</button>
          </div>
          <div className="mc-cc-count" hidden={!filtersOpen}>
            <label className="mc-mchk" title="Restrict results to the existing Technicals list; rankings remain market-wide"><input type="checkbox" disabled={noMarketFilters} checked={!noMarketFilters && techOnly} onChange={e=>setTechOnly(e.target.checked)} /> Technicals list</label>
            {techOnly&&!noMarketFilters&&<span className="dim" role="status">{techList?.market!==m?'Reading Technicals…':techList.tickers.length?techKeys.size+' symbols · '+techList.source:techList.error||'No Technicals symbols found'}</span>}
            <select className="mc-min" aria-label="Review status filter" value={reviewFilter} onChange={e => setReviewFilter(e.target.value as ReviewFilter)}>
              <option value="active">Hide rejected</option><option value="all">All review statuses</option>
              {REVIEW_FLAGS.map(f => <option key={f.flag} value={f.flag}>{f.label} flag</option>)}
              <option value="flagged">Any flag</option><option value="unflagged">Unflagged</option><option value="rejected">Rejected only</option>
            </select>
            <label className="mc-mchk" title="Buy ≥75 and business ≥80 with all five checks known"><input type="checkbox" disabled={noMarketFilters} checked={!noMarketFilters && bothStrong} onChange={e=>setBothStrong(e.target.checked)} /> Both strong</label>
            <label className="mc-mchk" title="Leaves out companies with a forensic score of 40 or less: they look like companies that later went bankrupt. Companies without a score stay."><input type="checkbox" disabled={noMarketFilters} checked={!noMarketFilters && noDanger} onChange={e => setNoDanger(e.target.checked)} /> 🛡 Hide danger</label>
            <label className="mc-mchk" title="Top 20 industries by median 3/6-month price momentum, minimum five known members; distinct from RS percentile group rank"><input type="checkbox" disabled={noMarketFilters} checked={!noMarketFilters && topGroups} onChange={(e) => setTopGroups(e.target.checked)} /> Top 20 groups</label>
            <select className="mc-min" disabled={noMarketFilters} value={noMarketFilters ? 0 : minBuy} onChange={(e) => setMinBuy(Number(e.target.value))} title="Only names with at least this buy score" aria-label="Minimum buy score">
              <option value={0}>Any buy score</option><option value={45}>Buy ≥ 45</option><option value={60}>Buy ≥ 60 (B)</option><option value={75}>Buy ≥ 75 (A)</option>
            </select>
            <ScoreHistory market={m}/>
          </div>
          {filtersOpen && rows && !commoditiesMode && <WhyMissing key={m} testId="cc-why" check={whyCheck} scope={whyScope} style={{ padding: '4px 10px', maxHeight: '45%', overflow: 'auto', flex: '0 0 auto' }} />}
          {err && <div className="mc-cc-err" role="status">Could not read the screener: {err} · Retrying automatically. <button type="button" className="mc-cc-btn" onClick={()=>setSnapshotRetry(x=>x+1)}>Retry</button>{rows&&<span> · Retained snapshot</span>}</div>}
          <div className="rt-tools">
            <div className="rt-views" role="group" aria-label="Table columns">
              {views.map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>{
                if(v===view)return;
                setView(v);
                if(listRef.current)listRef.current.scrollLeft=0;
                if(sort&&hiddenSort(v,sort.k))setSort(null);
              }}>{v}</button>)}
            </div>
            {!otherSetups&&<input type="search" aria-label="Find symbol, company or industry" placeholder="Find company…" value={rowQuery} onChange={e=>setLookup({key:lookupKey,text:e.target.value})}/>}
            <TableGuide/>
          </div>
          {showTrend&&<div style={{maxHeight:'24vh',overflow:'auto',flexShrink:0}}>
            {allowLevels&&<LevelControl levels={levels} toggle={()=>setUseLevels(v=>!v)}/>}
            {levels.active&&sym&&sym.m===m&&!levelPass(sym.t)&&<small>{sym.t} remains selected outside this filter.</small>}
            {!levels.active&&<><TrendControl gate={gate} symbols={trendSymbols}/>
            {gate.enabled&&bseCount>0&&<small>BSE chart-only listings are outside the EMA filter.</small>}
            {gate.enabled&&sym&&sym.m===m&&sym.x!=='BSE'&&!gate.pass(sym.t)&&<small>{sym.t} remains selected outside the EMA filter.</small>}</>}
          </div>}
          <div className="mc-cc-list" ref={listRef} tabIndex={0} role="listbox" aria-label="Screen results"
            onKeyDown={(e) => { if(!shortcutAllowed(e.target))return; handleReviewKey(e); if (e.defaultPrevented) return; if (e.key === 'ArrowDown') { e.preventDefault(); step(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); } }}>
            {!rows && !err && <div className="dim" style={{ padding: 12 }}>Loading the screener…</div>}
            {rows && sorted.length === 0 && (!ipoScreen || !!ipoScan?.matched.length) && <div className="dim" style={{ padding: 12 }}> {stage.enabled&&!result.length&&preStage.length>0?(stage.loading?'Checking weekly stage…':stage.failed?'Weekly stage unavailable. Clear Stage 2 to see all matches.':'No verified Stage 2 matches. Clear Stage 2 to see the rest.') : levels.active&&!result.length?(levels.loading?'Checking closing prices…':levels.failed.length?'Price levels unavailable. Retry or clear this option.':'No verified matches. Clear the price filter or try a different screen.'):showTrend&&gate.enabled&&quickRows.length>0&&!result.length?'No verified matches above EMA 200. Clear the checkbox to see this list.':(salesOnly||emaOnly)&&gated.keep.length>0&&(!result.length||(stageOf!==0&&!result.some(r=>r.mybSt===stageOf)))?<>No companies pass the selected filters {stageOf?'in this stage':'on this screen'}. <button type="button" className="mc-cc-btn" onClick={()=>{setEmaOnly(false);setSalesOnly(false);if(sort?.k==='salesYoY')setSort(null)}}>Clear quick filters</button></>:rowQuery.trim()?<>No matching companies. <button className="mc-cc-btn" onClick={()=>setLookup({key:lookupKey,text:''})}>Clear search</button></>:!result.length && gated.waiting > 0 ? `Checking the 200-day line of ${gated.waiting} companies…` : !result.length && leftOut ? `The screen found ${(gated.under + gated.stretched).toLocaleString()} companies, but this page leaves them all out: ${leftOut}. Stretched means ${STRETCH_TEXT}.` : ipoScreen ? 'No active reclaims match these filters.' : trendScreen ? emptyTrendText(rows, trendScreen) ?? 'No company passes every rule today.' : ibdLeaders ? 'No names match this view.' : newSetups ? (!newRead || researchLoading ? 'Reading the seven-day window…' : 'No dated or newly observed setups match this view.') : shortlist ? (!shortlistHits && !(m === 'US' && shortlist.id === 'transformation-radar') ? 'Loading shortlist…' : shortlistResult?.why ?? 'No stocks meet this shortlist.') : aiSetups ? (aiRead ? 'No AI screen matches this view.' : 'Loading AI screen matches…') : 'Nothing passes right now.'}{ccScreen?.live && !open ? ' This screen uses today\'s move — it fills during the session.' : ''}</div>}
            {sorted.length > 0 && (
              <table className={ipoScreen ? "mc-cc-tbl ipo-list" : "mc-cc-tbl"}>
                <thead><tr><th style={{ cursor: 'pointer' }} title="Screen order" onClick={() => setSort(null)}><button type="button" className="rt-h" aria-label="Restore screen order">#</button></th>{th('t', 'Symbol', false)}
                  {ipoScreen&&<>{th('crossDay','Reclaim date')}{th('crossVwap','IPO VWAP')}{th('crossDistance','vs VWAP')}</>}{salesOnly&&th('salesYoY','Sales YoY',true,'Latest quarter vs the same quarter last year')}{leadScreen && trendColumns.map(key => <Fragment key={key}>{th(key, LEAD_LABEL[key] ?? fieldOf(key)?.label ?? key, true, `${fieldOf(key)?.label ?? key}. Click to sort, again to flip.`)}</Fragment>)}{newSetups && <th>Latest setup</th>}{convergence&&<>{th('convergence','Prime')}<th className="n">Signals</th><th className="n">vs 50D</th></>}{researchLens&&<>{rsLens?<><th className="n">RS 1W Δ</th><th className="n">RS 4W Δ</th><th className="n">RS group</th></>:<><th className="n">Support</th><th className="n">Risk %</th></>}</>}
                  {th('buy','Buy score')}{th('px','Price')}{th('chg','Today')}
                  {timing&&<>{th('volumeQuality','Volume',true,'Volume score out of 100')}{th('ctrS','VCP',true,'Contraction score out of 100')}</>}
                  {quality&&<>{th('business','Business')}{th('fsc','Forensic')}</>}
                  {funds&&<>{th('cpY','CFO/PAT',true,'Cash from operations ÷ net profit, latest full year. 1.00 = all of the profit arrived as cash. Click to sort, again to flip.')}{th('cp3','CFO/PAT 3Y',true,'The same over three years together: steadier than one year. Click to sort, again to flip.')}</>}
                  {(historyCols||funds)&&th('adv$',m==='US'?'Avg $ vol':'Avg ₹ vol',true,'Average daily traded value over 20 sessions')}
                  {historyCols&&<>{th('perf1W','1W')}{th('perf1M','1M')}{th('perf3M','3M')}</>}
                  {showMetric && (ccScreen?.sortKey ? th(String(ccScreen.sortKey), metric(result[0]).label) : <th className="n">{metric(result[0]).label}</th>)}{!leadScreen && th('rs', ibdLeaders ? 'Portal RS' : 'RS')}
                  {historyCols&&th('group','Industry #',true,'Industry momentum rank, 1 is strongest')}
                  {(historyCols||funds)&&th('mc','Market cap')}
                  {!leadScreen && trendColumns.map(key => <Fragment key={key}>{th(key, fieldOf(key)?.label ?? key)}</Fragment>)}{ibdLeaders && (ibdReference ? th('ibdRefRs', 'Ref RS') : th('ibdComposite', 'Composite'))}</tr></thead>
                <tbody>
                  {sorted.slice(firstRow, paged ? firstRow + OTHER_PAGE_SIZE : 400).map((r, offset) => {
                    const i = firstRow + offset;
                    const on = sym?.t === r.t && sym.m === m && (sym.x==='BSE')===isBse(r.t);
                    if (isBse(r.t)) {
                      const flag=reviewMap[reviewId(m,r.t,'BSE')]?.flag;
                      return <tr key={r.t} data-i={i} role="option" aria-selected={on} className={on?'on':''}
                        onClick={()=>{setSym(pickListing(r.t));if(window.innerWidth<=1100&&!listFull)showChart();else listRef.current?.focus();}}
                        onDoubleClick={()=>{if(listFull)showChart();}}>
                        <td>{i+1}</td><td className="rt-name">{flag && <span style={{color:REVIEW_COLORS[flag-1]}}>⚑ </span>}<b>{r.t}</b><div className="nm">BSE</div></td>
                        <td colSpan={3} className="dim">BSE chart only</td>
                      </tr>;
                    }
                    const a = r as any;
                    const key = normalizeDecisionSymbol(r.t);
                    const model = ibdLeaders ? ibdCard(key) : undefined;
                    const reference = ibdLeaders && ibdReference ? ibdReferenceByTicker.get(key) : undefined;
                    const sourceDetail = reference ? [reference.industry, ibdRanks.has(key) ? 'In portal top 50' : model?.reason || 'Ticker unavailable'].join(' · ')
                      : ibdLeaders ? r.ind || r.sec : shortlist ? sourceDetails.get(key) : aiSetups && aiSources.includes(aiSource) ? aiByTicker.get(key)?.[0]?.detail : undefined;
                    return (
                      <tr key={r.t} data-i={i} role="option" aria-selected={on} className={on ? 'on' : ''} aria-disabled={!selectable(r) || undefined} onClick={() => { if (selectable(r)) { setSym(pickListing(r.t)); if (window.innerWidth <= 1100 && !listFull) chartsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); else listRef.current?.focus(); } }} onDoubleClick={() => { if (listFull && selectable(r)) showChart(); }}>
                        <td className="dim">{reference?.rank ?? (ibdLeaders ? model?.rank : null) ?? i + 1}</td>
                        <td className="rt-name" title={[r.t,r.n,sourceDetail].filter(Boolean).join(' · ')}>{reviewMap[reviewId(m,r.t)]?.flag ? <span title={'Flag '+reviewMap[reviewId(m,r.t)]?.flag} style={{color:REVIEW_COLORS[reviewMap[reviewId(m,r.t)].flag!-1],marginRight:4}}>⚑</span> : null}<b>{r.t}</b>{shortScreen || ipoScreen ? null : trendMark(r)}
                          <div className="nm">{r.n}{sourceDetail?' · '+sourceDetail:''}</div>
                          <div className="rt-tags">
                            {levels.active&&<LevelMatch levels={levels} m={m} t={r.t}/>}
                            {review.isHeld(r.t)&&<small data-held="true">HELD</small>}
                            {review.isBench(r.t)&&<small title="Conviction Beats">CB</small>}
                            {watchKeys.has(itemKey({m,t:r.t}))&&<small title="Watchlist">WL</small>}
                            {review.record(r.t).status&&<small>{review.record(r.t).status}</small>}
                            {review.record(r.t).note&&<small>NOTE</small>}
                          </div>
                        </td>
                        {ipoScreen && ipoHits.has(r.t) && <IpoCrossCells market={m} hit={ipoHits.get(r.t)!}/>}
                        {salesOnly&&<td className="n up" title="Quarterly sales growth year over year">{salesText(salesOf(r))}</td>}
                        {leadScreen && trendColumns.map(key => <td key={key} className="n" title={key === 'mybS' ? mybTip(r.mybP) : undefined} style={key === 'mybS' ? { fontWeight: 700 } : undefined}>{mybCell(r, key) ?? cellText(r[key], fieldOf(key)?.unit ?? 'num', m, key)}</td>)}
                        {newSetups && <td>{(recentByTicker.get(normalizeDecisionSymbol(r.t)) ?? []).slice(0, 1).map(h => (
                          <div key={h.source} title={h.date + ' · ' + (h.basis === 'evidence' ? 'Dated evidence' : 'First observed')}>{h.date.slice(5)} · {sourceNames.get(h.source) ?? h.source}</div>
                        ))}</td>}
                        {convergence&&<><td className="n" title="45% technical + 25% independent family confirmation + 15% business + 10% entry + 5% industry">{convergenceOf.get(r.t)?.score??'—'}</td><td className="n" title={convergenceOf.get(r.t)?.hits.map(h=>h.name+' ('+(h.family??'context only')+')').join('\n')}>{convergenceOf.get(r.t)?.families.length??0}/{convergenceOf.get(r.t)?.hits.length??0}</td><td className="n" title={convergenceOf.get(r.t)?.quoted?'Fresh quote; snapshot indicators':'Snapshot price; not live-verified'}>{pct(convergenceOf.get(r.t)?.window.pct)}{convergenceOf.get(r.t)?.quoted?' ●':''}</td></>}
                        {researchLens&&(()=>{const rs=research.byTicker.get(tickerKey(r.t)),s=supportEvidence(r,L.screen);return rsLens?<><td className="n">{rs?.rs1w??'—'}</td><td className="n" title={rs?rsWhy(rs).join('; '):''}>{rs?.rs4w??'—'}</td><td className="n" title="Median relative strength rank of the industry, from RS Scanner">{rs?.grpRank??'—'}</td></>:<><td className="n">{s?.stopMa??'—'} {pct(s?.pivotD)}</td><td className="n">{s?.riskPct?.toFixed(1)??'—'}</td></>})()}
                        <td className="n">{(() => { const b = buyOf.get(r.t); return b ? <span className="mc-cc-buy" style={{ background: BUY_COLOR[b.grade] }} title={`${b.verdict}\n${b.pattern ? b.pattern + '\n' : ''}${partsText(b.parts)}${b.cap ? '\n' + b.cap : ''}\n+ ${b.plus.join('; ') || '—'}\n− ${b.minus.join('; ') || '—'}`}>{b.score}</span> : '—'; })()}</td>
                        <td className="n"><b>{tablePrice(r.px,m)}</b>
                          <small className="rt-quote dim">{quoteState(!!a._live,!!freshQuotes[m+':'+r.t],open)}</small>
                        </td>
                        <ReturnCell value={r.chg} snapshot={!!a._live&&!fin(liveNow?.q[m+':'+r.t]?.chgPct)}/>
                        {timing&&<>
                        <td className="n">{(()=>{const v=volumeOf(r);return v?<VolumeCell score={v.score} date={v.asOf} delayed={v.delayed} source={v.source} venue={'venue' in v?v.venue:undefined}/>:<span className="dim" title={tableVolume[r.t]?.warnings[0] ?? (volumePending.has(r.t) && !(r.t in tableVolume) ? 'Reading completed daily chart bars' : 'No recent verified volume score. Select this stock to check its chart evidence.')}>{volumePending.has(r.t) && !(r.t in tableVolume) ? 'Loading…' : 'N/A'}</span>})()}</td>
                        <td className="n">{(()=>{const c=ctrOf(r);if(!c){const lv=vcpLive.get(r.t);const pending=!vcpLive.has(r.t)&&vcpPending.has(r.t);if(!lv&&!pending)return <span className="dim" title="No verified chart score">N/A</span>;const why=lv?.verdict||'No base to read (a new high in the last 3 weeks, or too little history)';return <span className="dim" title={pending?'Working out from the daily chart…':why}>{pending?'…':/no base in the last 3 months|new high/i.test(why)?'running, no base':'no base'}</span>;}const fp=fin(c.T)&&c.T>=2&&fin(c.W)&&fin(c.D1)&&fin(c.DL)?`${c.W}-week base · ${c.T} contractions · deepest ${Math.round(c.D1??0)}% → last ${Math.round(c.DL??0)}%`:'no shrinking pullbacks';const tip=`Contraction (VCP) Score ${c.s}/100 · ${fp}${fin(c.Tp)&&fin(c.Pv)?` · ${c.Tp>0?c.Tp+'% above':Math.abs(c.Tp)+'% below'} the pivot ${c.Pv}`:''}${fin(c.Vd)?` · volume ${c.Vd}× the pre-base level`:''}${fin(c.Bo)?` · at new highs: broke out of this base ${c.Bo===0?'today':c.Bo+' sessions ago'}`:''}${c.live?' · worked out now from the chart':''} · A 80+ (3+ contractions) · B 65+ · C 50+ · under 50 = not a VCP`;return <PatternCell score={c.s} count={c.T} age={c.Bo} tip={tip}/>})()}</td>
                        </>}
                        {quality&&<>
                        <td className="n" title={(businessOf.get(r.t)?.checks??[]).map(c=>c.name+': '+(c.pass===null?'unknown':c.pass?'pass':'fail')).join('\n')}>{businessOf.get(r.t)?.score??'—'}</td>
                        <td className="n"> {a.fscN==='old'?<span className="rt-old" title={readForensic(r,m).note}>Stale</span>:<ForensicChip f={readForensic(r, m)} words={false} />}</td>
                        </>}
                        {funds&&<>{(['year', 'three'] as const).map((span) => { const c = cpCell(r, span); return <td key={span} className={`n${c.tone === 'none' ? ' dim' : ''}`} title={c.tip} style={{ color: CP_COLOR[c.tone] }}>{c.text}</td>; })}</>}
                        {(historyCols||funds)&&<><td className="n" title="Average daily traded value over 20 sessions">{m === 'US' ? fmtDollarVolume(fin(r['adv$']) ? r['adv$'] * 1e6 : null) : fmtMoney(r['adv$'], m)}</td></>}
                        {historyCols&&[r.perf1W,r.perf1M,r.perf3M].map((v,k)=><ReturnCell key={k} value={v}/>)}
                        {showMetric && <td className="n">{metric(r).text}</td>}
                        {!leadScreen && <td className="n" title={fin(a.rsR) ? 'RS rating' : 'RS rank in this market (3 / 6 / 12 months)'}>{rsOf(r) ?? <span className="dim" title="Too little price history for an RS rank">new</span>}</td>}
                        {historyCols&&<><td className="n" title={groups.get(industryKey(r))?.name ?? 'Industry rank unavailable'}>{groups.get(industryKey(r))?.rank ?? '—'}</td></>}
                        {(historyCols||funds)&&<><td className="n dim">{fmtMoney(r.mc, m)}</td></>}
                        {!leadScreen && trendColumns.map(key => <td key={key} className="n">{fmtValue(r[key], fieldOf(key)?.unit ?? 'num', m)}</td>)}
                        {ibdLeaders && <td className="n" title={reference ? 'RS from the supplied screenshot' : model?.proxy ? '50-day trend proxy' : 'Market Cockpit composite percentile'}>{reference?.rs ?? model?.composite ?? '—'}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

          </div>
          {paged && pageCount > 1 && <div className="mc-cc-count" aria-label="Results pages">
            <button type="button" className="mc-cc-btn" disabled={page === 0} onClick={() => { setOtherPage(page - 1); if (listRef.current) listRef.current.scrollTop = 0; }}>Previous page</button>
            <span>Page {page + 1} of {pageCount}</span>
            <button type="button" className="mc-cc-btn" disabled={page + 1 === pageCount} onClick={() => { setOtherPage(page + 1); if (listRef.current) listRef.current.scrollTop = 0; }}>Next page</button>
          </div>}
          <div className="mc-cc-foot dim">{m === 'IN' ? 'Buy score: in our past test higher grades did a little better in India. ' : 'Buy score: in our past test high grades did not do better in the USA, so use it as a checklist. '}Volume Score uses completed daily bars; selected stocks may include results evidence; amber date = delayed · ↑ ↓ moves through the list · 1–5 flag, 0 clear, W watchlist, N note · <NavLink href={ssScreen ? `/stock-screener` : '/stock-screener'} className="mc-mlink">Stock Screener ↗</NavLink></div>
          </>}
        </section>
        <div className="mc-cc-split" role="separator" aria-orientation="vertical" aria-label="Resize screener" onPointerDown={drag('l')} />

        {/* ── charts ── */}
        <section className="mc-cc-charts" aria-label={companyScreen.expanded ? 'Company detail' : 'Charts'} ref={chartsRef}
          data-company-full={companyScreen.expanded || undefined}
          role={companyScreen.expanded ? 'dialog' : undefined} aria-modal={companyScreen.expanded || undefined}>
          {companyScreen.expanded && <div className="mc-cc-company-head">
            <b>{sym?.t}</b>
            <button type="button" className="mc-cc-btn" onClick={()=>chartsRef.current?.scrollTo({top:0})}>Overview</button>
            <button type="button" className="mc-cc-btn" onClick={()=>chartsRef.current?.querySelector('.mc-mgrid')?.scrollIntoView({block:'start'})}>Chart</button>
            <button type="button" ref={companyScreen.done} className="mc-cc-btn" onClick={companyScreen.exit} title="Return to the list and company (Esc)">Exit full screen</button>
          </div>}
          <button type="button" className="mc-cc-btn mc-cc-back" onClick={() => rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>↑ Back to the list</button>
          {commodityChart && <div className="mc-cc-plain dim">Buy, Volume and VCP scores are worked out for listed stocks only — futures are not scored.</div>}
          {sym && !commodityChart && <div className="mc-cc-nav">
            <button type="button" className="mc-cc-btn mc-cc-company-expand" ref={companyScreen.trigger}
              onClick={companyScreen.enter} title="Fill the window with this company, call review, results and charts"
              aria-haspopup="dialog"><span aria-hidden="true">⛶ </span>Full screen company</button>
            {/* zzz1405 — Buy score always visible beside Volume / VCP (it sat only in the folded stock details) */}
            <span title={symBuy ? `${symBuy.verdict}${symBuy.cap ? ' · ' + symBuy.cap : ''}\n${partsText(symBuy.parts)}` : 'Not in the current screener snapshot, so the Buy score cannot be worked out'}
              style={{display:'inline-flex',alignItems:'center',gap:5,whiteSpace:'nowrap',fontSize:12,lineHeight:1.3,padding:'4px 8px',border:'1px solid var(--mc-border-2,#94a3b8)',borderRadius:5}}>
              <b>Buy score</b>{symBuy ? <span className="mc-cc-buy" style={{ background: BUY_COLOR[symBuy.grade] }}>{symBuy.score}</span> : <span className="dim">— not in snapshot</span>}
            </span>
            <VolumeQualityStrip key={sym.m+":"+sym.t+":"+(sym.x||"")} symbol={sym} onReport={onVolumeReport}/>
            <span data-testid="cc-forensic" style={{display:'inline-flex',alignItems:'center',fontSize:12,lineHeight:1.3,padding:'4px 8px',border:'1px solid var(--mc-border-2,#94a3b8)',borderRadius:5}}><ForensicChip f={readForensic(liveRow, sym.m)} label="Forensic" /></span>
            <ContractionStrip key={'ctr:'+sym.m+":"+sym.t+":"+(sym.x||"")} symbol={{t:sym.t,m:sym.m,x:sym.x}}/>
            <button type="button" className="mc-cc-btn" onClick={() => step(-1)} disabled={idx <= 0}>‹ Prev</button>
            <span><b>{sym.t}</b>{symRow?.n ? <span className="dim"> {symRow.n}</span> : null} <span className="dim">· {idx >= 0 ? `${idx + 1} of ${sorted.length}` : 'Outside shortlist'}</span></span>
            <button type="button" className="mc-cc-btn" onClick={() => step(1)} disabled={!sorted.length || idx >= sorted.length - 1}>Next ›</button>
            {sym.x!=='BSE'&&<button type="button" className="mc-cc-btn" aria-expanded={callOpen} aria-controls="mc-cc-calls"
              onClick={()=>setCallOverride(!callOpen)}>{callOpen?'▾ Hide call review':'▸ Call review'}</button>}
            <button type="button" className="mc-cc-btn" onClick={rejectSelected} disabled={!selectedRecord}>
              {selectedRecord?.status === 'REJECTED' ? 'Restore stock' : 'Reject stock'}
            </button>
            <span role="group" aria-label="Stock flags" className="mc-mseg">
              {REVIEW_FLAGS.map(f => <button key={f.flag} type="button" aria-label={`${f.label} flag`} aria-pressed={reviewMap[selectedReview]?.flag === f.flag}
                style={{ color: REVIEW_COLORS[f.flag - 1] }} onClick={() => review.save(selectedReview, { flag: reviewMap[selectedReview]?.flag === f.flag ? undefined : f.flag })}>⚑ {f.label}</button>)}
            </span>
            {review.error && <span role="status">{review.error}</span>}
            {sym.m!==m && <span role="status">Switch market to update this decision.</span>}
            {sym.x==='BSE' ? <span role="status">BSE chart · NSE records and decisions excluded</span> : <a className="mc-mlink" href={'/concall-intel?tab=library&market='+sym.m+'&ticker='+encodeURIComponent(sym.t)}>Library</a>}
            <span className="dim" style={{ fontSize: 12 }}>{shownCells.map((c) => TF_LABEL[c.tf as CcTf] || c.tf).join(' · ')}</span>
            {heldReview&&<span><b>{heldReview.category}</b> · <a href={bookLink} className="mc-mlink">Back to Portfolio Book</a></span>}
            <button type="button" className="mc-cc-btn mc-cc-detail-toggle" aria-expanded={detailsOpen} aria-controls="mc-cc-stock-details" onClick={()=>{setCallOverride(null);setDetailsOpen(v=>!v)}}>{detailsOpen ? '▾ Hide stock details' : '▸ Show stock details'}
              {checkpoint && <> · {checkpoint.next<=today?'Check due':'Check'} {checkpoint.next}{symBuy && checkpoint.score!==symBuy.score && <> · Score {checkpoint.score} → {symBuy.score}</>}</>}
              {symBuy?.minus[0] && <> · Risk: {symBuy.minus[0]}</>}
              {symBuy?.plan?.earningsInDays != null && <> · Results estimate {symBuy.plan.earningsInDays<=0?'due now':'in '+symBuy.plan.earningsInDays+'d'}</>}</button>
          </div>}
          {selectedIpo && <IpoCrossEvidence key={m+selectedIpo.t} market={m} hit={selectedIpo}/>}
          {ipoScreen && sym?.m===m && !selectedIpo && ipoScan && <div role="status">Selected stock has no active reclaim in this window.</div>}
          {sym && !commodityChart && sym.x!=='BSE' && <div id="mc-cc-calls" hidden={!callOpen}>
            {callOpen&&<ReviewBoundary label="Call review" key={'call:'+selectedReview}>
              <CallLink market={sym.m} ticker={sym.t} embedded defaultOpen/>
            </ReviewBoundary>}
          </div>}
          {sym && !commodityChart && sym.x!=='BSE' && <ChartFigures key={selectedReview} ticker={sym.t} market={sym.m} snapshotRow={symRow} cashBasis={labMarket==='IN'?filingCached?.indiaChart?.basis:undefined} onRetryFilings={filingCached===false?()=>setChartFilings(prev=>{const next={...prev};delete next[labKey];return next}):undefined} onCheckRule={!listFull&&labMarket==='IN'&&filingCached?.indiaChart?.checkCash?checkRule:undefined} stats={[dayChange, ...fundamentals]} loading={filingCached === undefined} />}
          {sym && !commodityChart && sym.x!=='BSE' && <ReviewBoundary label="Brief" key={"brief:"+selectedReview}><CompanyBrief market={sym.m} ticker={sym.t} /></ReviewBoundary>}
          <div id="mc-cc-stock-details" hidden={!detailsOpen || !sym || commodityChart} className="mc-cc-details">
          {detailsOpen && sym && !commodityChart && <>
          {sym && <div className="mc-cc-plan" aria-label="Stock review">
            <button type="button" className="mc-cc-btn" onClick={()=>setNotesOpen(v=>!v)} disabled={!selectedRecord}>{notesOpen?'Hide note':'Stock note'}</button>
            {[1,2,3,4,5].map((n)=><button type="button" key={n} className="mc-cc-btn" aria-label={'Flag '+n} aria-pressed={reviewMap[selectedReview]?.flag===n} style={{color:REVIEW_COLORS[n-1]}} onClick={()=>review.save(selectedReview,{flag:n as 1|2|3|4|5})}>⚑ {n}</button>)}
            <button type="button" className="mc-cc-btn" onClick={()=>review.save(selectedReview,{flag:undefined})}>Clear flag</button>
            <label className="mc-mchk">Journal <select aria-label="Investment decision" disabled={!selectedRecord} value={selectedRecord?.status??''} onChange={e=>{if(e.target.value)review.saveRecord(sym.t,sym.x,{status:e.target.value as DecisionStatus})}}><option value="" disabled>Unmarked</option>{(['BUY','WATCH','NEUTRAL','REJECTED'] as const).map(s=><option key={s}>{s}</option>)}</select></label>
            {heldReview&&<span><a className="mc-mlink" href={bookLink}>Portfolio Book</a> · {heldReview.why}</span>}
            {(symBuy||heldReview) && <form key={selectedReview} style={{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap'}} onSubmit={e=>{
              e.preventDefault();
              const next=String(new FormData(e.currentTarget).get('next'));
              if(heldReview){
                let saved=false;
                try{
                  if(Date.now()-heldReview.at<=1800000)saved=saveHoldingReview(localStorage,heldReview,heldReview.prior,next);
                }catch{/* Blocked storage */}
                setBookMessage(saved?'Holding reviewed · next check '+next:'Holding review not saved. Reopen the current item from Portfolio Book.');
                if(!saved)return;
              }
              if(symBuy&&next>=today) review.save(selectedReview,{check:{at:new Date().toISOString(),next,score:symBuy.score,risk:symBuy.minus[0]??''}});
            }}>
              <label>Next check <input type="date" name="next" min={heldReview?nextDay(today):today} defaultValue={heldReview?nextDay(today):checkpoint?.next??''} required/></label>
              <button type="submit" className="mc-cc-btn">Mark reviewed</button>
              {heldReview&&bookMessage&&<span role="status">{bookMessage}</span>}
              {checkpoint && symBuy && <span role="status">Reviewed {new Date(checkpoint.at).toLocaleDateString()} · Buy score {checkpoint.score} → {symBuy.score} · Previous risk {checkpoint.risk||'unavailable'}</span>}
            </form>}
            {selectedRecord?.legacyOnly&&<span className="dim">Legacy browser record</span>}
            <NavLink href="/journal?tab=decisions" className="mc-mlink">Decision Logbook</NavLink>
            {(review.error||wlError||shortcutMessage)&&<span className="dim" role="status">{review.error||wlError||shortcutMessage}</span>}
          </div>}
          {sym && notesOpen && selectedRecord && <StockDecisionNote key={"notes:"+selectedReview} ticker={sym.t} note={selectedRecord.note} legacyNote={selectedRecord.legacyNote} needsImport={selectedRecord.needsImport} onSave={note=>review.saveRecord(sym.t,sym.x,{note})}/>}
          {convergence && sym && !selectedConvergence && <div className="mc-cc-plain" role="status" style={{color:'#D97706'}}>This selection is outside the current Prime Setups shortlist. Trade plan hidden; reselect a qualifying candidate.</div>}
          {selectedConvergence && <div className="mc-cc-plain"><b>Prime {selectedConvergence.score}/100</b> · {selectedConvergence.families.join(' · ')} · {selectedConvergence.window.atrDistance.toFixed(1)} ATR above SMA50 · {selectedConvergence.quoted?'Fresh quote':'Snapshot only'}{selectedConvergence.ipo?' · IPO: limited history':''} · Business {selectedConvergence.business??'unknown'}<details><summary>{selectedConvergence.hits.length} matching screens — inspect evidence</summary>{selectedConvergence.hits.map(h=><div key={h.id}>{h.name} — {h.family??'context only'}</div>)}</details></div>}
          {symBuy && <div className="mc-cc-buyrow">
            <span className="mc-cc-buy big" style={{ background: BUY_COLOR[symBuy.grade] }}>{symBuy.score}</span>
            <span><b>{symBuy.verdict}</b>{symBuy.pattern ? <span className="dim"> · {symBuy.pattern}</span> : null}{symBuy.cap ? <span style={{ color: '#D97706' }}> · {symBuy.cap}</span> : null}
              <span className="dim"> · {partsText(symBuy.parts)}</span>
              <br /><span style={{ color: '#089981' }}>+ {symBuy.plus.slice(0, 5).join(' · ') || '—'}</span>
              {symBuy.minus.length ? <span style={{ color: '#F23645' }}>{'  '}− {symBuy.minus.slice(0, 4).join(' · ')}</span> : null}</span>
          </div>}
          {sym && liveRow && <ForensicPanel f={readForensic(liveRow, sym.m)} style={{ padding: '4px 10px' }} />}
          {selectedSupport&&liveRow&&<div className="mc-cc-plain"><b>Support research:</b> {selectedSupport.stopMa} · {pct(selectedSupport.pivotD)} from the average · indicative risk {selectedSupport.riskPct?.toFixed(1)??'—'}%. Confirm support before entry; no automatic buy plan.</div>}
          {supportLens&&!selectedSupport&&<div className="mc-cc-plain">Selected stock no longer meets this support lens.</div>}
          {!early&&!hidden&&!supportLens&&symBuy && <div className="mc-cc-plain" title={symBuy.entryCheck.reason}><b>Entry:</b> {symBuy.entryCheck.reason}{symBuy.entryCheck.distancePct!==null?' · '+pct(symBuy.entryCheck.distancePct)+' vs pivot':''}</div>}
          {!early&&!hidden&&!aiSetups&&!reviewUniverse&&!shortlist&&!ibdLeaders&&!supportLens&&selectedRecord?.status!=='REJECTED'&&symBuy?.plan && liveRow && (symBuy.grade==='A'||symBuy.grade==='B') && <TradePlanRow key={[m,liveRow.t,symBuy.plan.entry,symBuy.plan.stop].join(':')} source={priceAt} plan={symBuy.plan} m={m} t={liveRow.t} />}
          {sym && <ResearchPanel key={"research:"+selectedReview} symbol={sym} estimatedDays={symBuy?.plan?.earningsInDays} />}
          {stats && <div className="mc-cc-statwrap">
            <div className="mc-cc-stats" aria-label="Price and trend"><span className="mc-cc-stlab">Price</span>
              {stats.filter((x) => !x.g).map((x) => <span key={x.k} className={`mc-cc-stat ${x.tone || ''}`} title={x.tip}><i>{x.k}</i><b>{x.v}</b></span>)}
            </div>
            <div className="mc-cc-stats" aria-label="Fundamentals"><span className="mc-cc-stlab" title={labLoading ? 'Reading the filings to fill the blanks…' : undefined}>Business{labLoading ? ' …' : ''}</span>
              {stats.filter((x) => x.g === 'fund').map((x) => <span key={x.k} className={`mc-cc-stat ${x.tone || ''}${x.v === '—' ? ' na' : ''}`} title={x.tip}><i>{x.k}</i><b>{x.v}</b></span>)}
            </div>
          </div>}
          </>}
          </div>
          {sym && !commodityChart && sym.x!=='BSE' && <ReviewBoundary label="Results" key={"results"+sym.m+sym.t}><ResultsTable key={sym.m + ':' + sym.t} symbol={{ t: sym.t, m: sym.m }} /></ReviewBoundary>}
          <div className="mc-mgrid" data-n={L.charts}>
            {shownCells.map((c, i) => <ReviewBoundary label="Chart" key={i+":"+reviewId(c.m,c.t,c.x)}><ChartCell key={commoditySpec(c.t) ? `${i}:${c.t}` : i} index={i} cell={c} light={light} pro onChange={(nc) => onCell(i, nc)} /></ReviewBoundary>)}
          </div>
        </section>

        {L.showList && <>
          <div className="mc-cc-split" role="separator" aria-orientation="vertical" aria-label="Resize watchlist" onPointerDown={drag('r')} />
          <section className="mc-cc-pane mc-charts-panel" aria-label="Watchlist">
            <ScanContext.Provider value={scanContext}>
              <WatchlistPanel stage={commoditiesMode?undefined:stage} store={wl} update={wlUpdate} currentKey={sym ? itemKey({ m: sym.m, t: sym.t, x: sym.x }) : ''}
                onPick={(mm,t,x)=>{
                  // Never relabel a stock from another source as an IPO or hidden-strength match.
                  if(commoditiesMode||((ipoScreen||hidden||early)&&(mm!==m||(early?isBse(t)!==(x==='BSE'):x==='BSE')||!sorted.some(r=>r.t===t)))){
                    window.open('/charts?'+new URLSearchParams({m:mm,t,...(x?{x}:{})}),'_blank','noopener');
                    return;
                  }
                  setSym({t,m:mm,...(x==='BSE'||x==='NSE'?{x}:{})});
                }}/>
            </ScanContext.Provider>
          </section>
        </>}
      </div>
    </div>
  );
}

const CC_CSS = `
.mc-cc { grid-template-rows: auto minmax(0,1fr); height: calc(100vh - 150px); min-height: 560px; overflow: hidden; padding: 10px clamp(8px, 1vw, 16px) 10px; gap: 8px; }
.mc-cc-top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mc-cc-top h1 { font-size: 18px; margin: 0; color: var(--mc-text-0); font-weight: 750; }
.mc-cc-body { display: grid; min-height: 0; gap: 0; }
.mc-cc-pane { display: flex; flex-direction: column; gap: 6px; min-height: 0; min-width: 0; border: 1px solid var(--mc-border-2); border-radius: 10px; padding: 8px; background: var(--mc-bg-0); overflow: hidden; }
.mc-cc-pane.full { position: fixed; inset: 0; z-index: 9000; border: 0; border-radius: 0; padding: 10px 14px; overflow: hidden; }
.mc-cc-pane.full .mc-cc-list { flex: 1 1 0; height: auto; overscroll-behavior: contain; }
.mc-cc-pane.full .mc-cc-tbl { font-size: 13.5px; }
.mc-cc-pane.full .mc-cc-tbl th { font-size: 12.5px; }
.mc-cc-pane.full .mc-cc-tbl .nm { max-width: 260px; font-size: 12px; }
.mc-cc-pane.full .mc-cc-tbl th:nth-child(2), .mc-cc-pane.full .mc-cc-tbl td:nth-child(2) { position: sticky; left: 0; background: var(--mc-bg-0); }   /* the name stays in view when scrolling sideways */
.mc-cc-pane.full .mc-cc-tbl th:nth-child(2) { z-index: 2; }
.mc-cc-pane.full .mc-cc-tbl tr.on td:nth-child(2) { background: color-mix(in srgb, var(--mc-accent) 16%, var(--mc-bg-0)); }
@media (max-width: 700px) { .mc-cc-pane.full .mc-cc-tbl .nm { max-width: 120px; } .mc-cc-pane.full .mc-cc-plain, .mc-cc-pane.full .mc-cc-foot { display: none; } }
.mc-cc-split { cursor: col-resize; touch-action: none; }
.mc-cc-split:hover { background: color-mix(in srgb, var(--mc-accent) 25%, transparent); border-radius: 3px; }
.mc-cc-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.mc-cc-chips > button { border: 1px solid var(--mc-border-2); background: var(--mc-bg-0); color: var(--mc-text-1); border-radius: 999px; font-size: 12px; padding: 3px 9px; cursor: pointer; }
.mc-cc-chips > button b { color: var(--mc-text-3); font-weight: 700; margin-right: 2px; }
.mc-cc-chips > button[aria-pressed="true"] { background: var(--mc-accent); border-color: var(--mc-accent); color: #fff; }
.mc-cc-chips > button[aria-pressed="true"] b { color: #fff; }
.mc-cc [hidden] { display: none !important; }
.mc-cc-pick { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mc-cc-now { font-size: 14px; padding: 5px 12px; border-color: var(--mc-accent); }
.mc-cc-optbtn, .mc-cc-back { display: none; }
.mc-cc-plain { font-size: 12.5px; color: var(--mc-text-2); line-height: 1.35; }
.mc-cc-count { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; }
.mc-cc-count > span, .mc-cc-count > label, .mc-cc-count > button { white-space: nowrap; }
.mc-cc-btn { border: 1px solid var(--mc-border-2); background: var(--mc-bg-0); color: var(--mc-text-0); border-radius: 6px; font-size: 12px; padding: 2px 9px; cursor: pointer; }
.mc-cc-btn:disabled { opacity: .45; cursor: default; }
.mc-cc-err { color: #c0392b; font-size: 12.5px; }
.cc-pulse{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px 6px;flex:none}
.cc-pulse button{font:11px system-ui;cursor:pointer;background:var(--mc-bg-1);color:inherit;border:1px solid var(--mc-border-3);border-radius:6px;position:relative;padding:4px 1px 6px;overflow:hidden}
.cc-pulse button:hover,.cc-pulse button:focus-visible{border-color:#14957e}
.cc-pulse b{font-size:14px;font-variant-numeric:tabular-nums}.cc-pulse i{position:absolute;bottom:0;left:0;height:3px}
.mc-cc-list { flex: 1; overflow: auto; min-height: 0; outline: none; border-top: 1px solid var(--mc-border-3); }
.mc-cc-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; font-variant-numeric: tabular-nums; }
.mc-cc-tbl th { position: sticky; top: 0; background: var(--mc-bg-1, var(--mc-bg-0)); text-align: left; font-weight: 650; color: var(--mc-text-3); font-size: 11.5px; padding: 5px 6px; border-bottom: 1px solid var(--mc-border-2); z-index: 1; }
.mc-cc-tbl td { padding: 4px 6px; border-bottom: 1px solid var(--mc-border-3); vertical-align: top; }
.mc-cc-tbl .n { text-align: right; white-space: nowrap; }
.mc-cc-tbl .nm { font-size: 11px; color: var(--mc-text-3); max-width: 120px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mc-cc-tbl tr { cursor: pointer; }
.mc-cc-tbl tbody tr:hover { background: color-mix(in srgb, var(--mc-accent) 7%, transparent); }
.mc-cc-tbl tr.on { background: color-mix(in srgb, var(--mc-accent) 16%, transparent); }
.mc-cc-tbl .up { color: #089981; } .mc-cc-tbl .dn { color: #F23645; }
.mc-cc-live { color: #089981; font-size: 9px; margin-left: 3px; vertical-align: super; }
.mc-cc-foot { font-size: 11.5px; }
.mc-cc .dim { color: var(--mc-text-3); }
/* zzz1325 — a column of flex boxes: the chart grid always takes the rest of the height, whether or not the nav / key-numbers rows exist
   (a symbol with no screener row — an index, a watchlist name outside the screen — had left the chart 0 px tall in grid row 1) */
.mc-cc-charts { display: flex; flex-direction: column; gap: 6px; min-height: 0; min-width: 0; overflow: hidden; }
.mc-cc-charts > .mc-mgrid { flex: 1 1 0; }
.mc-cc-charts .mc-mgrid[data-n="1"], .mc-cc-charts .mc-mgrid[data-n="2"] { grid-template-rows: minmax(0,1fr); }
.mc-cc-charts .mc-mgrid[data-n="4"] { grid-template-rows: minmax(0,1fr) minmax(0,1fr); }
.mc-cc-charts .mc-mcell { grid-template-rows: auto auto auto minmax(0,1fr); }
.mc-cc-charts .mc-mcell-chart { min-height: 0; }
.mc-cc-chart-fund { padding: 3px 8px; align-items: center; flex-shrink: 0; min-width: 0; }
.mc-cc-statwrap { display: grid; gap: 4px; }
.mc-cc-buy { display: inline-block; min-width: 26px; text-align: center; color: #fff; font-weight: 750; border-radius: 6px; padding: 1px 5px; font-size: 12px; }
.mc-cc-buy.big { font-size: 20px; min-width: 46px; padding: 4px 8px; border-radius: 9px; }
.mc-cc-plan { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; font-size: 12px; }
.mc-cc-plan .dim { color: var(--mc-text-3); }
.mc-cc-buyrow { display: flex; gap: 10px; align-items: center; font-size: 12.5px; line-height: 1.4; }
.mc-cc-stats { display: flex; flex-wrap: wrap; gap: 4px; align-items: stretch; }
.mc-cc-stlab { writing-mode: vertical-rl; transform: rotate(180deg); font-size: 9.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--mc-text-3); text-align: center; padding: 0 1px; }
.mc-cc-stat.na b { color: var(--mc-text-3); font-weight: 500; }
.mc-cc-stat { display: inline-flex; flex-direction: column; border: 1px solid var(--mc-border-3); border-radius: 7px; padding: 2px 7px; min-width: 58px; background: var(--mc-bg-0); }
.mc-cc-stat i { font-style: normal; font-size: 10.5px; color: var(--mc-text-3); text-transform: uppercase; letter-spacing: .03em; }
.mc-cc-stat b { font-size: 13px; color: var(--mc-text-0); font-variant-numeric: tabular-nums; white-space: nowrap; }
.mc-cc-stat.good b { color: #089981; } .mc-cc-stat.bad b { color: #F23645; } .mc-cc-stat.warn b { color: #D97706; }
.mc-cc-charts { overflow-y: auto; }
.mc-cc-charts > #mc-cc-calls { flex: none; min-width: 0; }
.mc-cc-charts .mc-mgrid { flex: 1 0 auto; min-height: min(620px, 76vh); }
.mc-cc-chart-fund .mc-cc-stat { flex-direction: row; align-items: baseline; gap: 5px; border: 0; padding: 0 8px 0 0; min-width: 0; }
.mc-cc-chart-fund .mc-cc-label { color:var(--mc-text-3); font-style:normal; text-transform: none; font-size: 12px; letter-spacing: 0; }
.mc-cc-chart-fund .mc-cc-cash-pair { display: inline-flex; align-items: baseline; flex-wrap: wrap; max-width: 100%; gap: 4px; background: transparent; padding: 0; color: var(--mc-info); border: 0; cursor: pointer; font: inherit; }
.mc-cc-chart-fund .mc-cc-cash-pair:is(:hover,:focus-visible,[aria-expanded=true]) { text-decoration:none; background:var(--mc-bg-2); border-radius:4px; }
.mc-cc-chart-fund .mc-cc-gap { color:var(--mc-text-3); font-size:11px; font-variant-numeric:tabular-nums; }
.mc-cc-chart-fund .mc-cc-cash-pair .mc-cc-stat { flex-wrap: wrap; padding-right: 0; }
.mc-cc-cash-pair .mc-cc-stat:first-child { margin-right: 6px; }
.mc-cc-cash-pair .mc-cc-stat b { white-space: normal; overflow-wrap: anywhere; }
.mc-cc-cash-detail { flex: 1 0 100%; min-width: 0; border-top: 1px solid var(--mc-border-3); padding: 6px 0; font-size: 13px; line-height: 1.5; color: var(--mc-text-1); overflow-wrap: anywhere; }
.mc-cc-cash-detail table { width: min(100%, 450px); border-collapse: collapse; margin: 6px 0; font-variant-numeric: tabular-nums; table-layout: fixed; }
.mc-cc-cash-detail th, .mc-cc-cash-detail td { text-align: right; white-space: normal; padding: 3px 4px; }
.mc-cc-cash-detail th:first-child { text-align: left; width: 40%; }
.mc-cc-cash-detail tbody th { font-weight: normal; }
.mc-cc-cash-detail tfoot { border-top: 1px solid var(--mc-border-3); font-weight: 600; }
@media (max-width: 640px) {
  .mc-cc-chart-fund .mc-cc-cash-pair { min-height: 36px; align-items: center; }
  .mc-cc-chart-fund .mc-cc-cash-pair:not(.mc-cc-quality) { flex-basis: 100%; }
}
.mc-cc-charts .mc-mcell { min-height: 0; }
.mc-cc-nav { display: flex; align-items: center; gap: 10px; font-size: 13px; flex-wrap: wrap; flex-shrink: 0; }
.mc-cc-nav .mc-cc-detail-toggle { margin-left: auto; white-space: normal; max-width: 100%; overflow-wrap: anywhere; }
.mc-cc-details:not([hidden]) { display: flex; flex-direction: column; gap: 6px; flex: 0 1 auto; max-height: 48%; min-height: 0; overflow: auto; padding: 2px 0; }
.mc-cc-details[hidden] { display: none; }
@media (max-width: 1100px) {
  .mc-cc { height: auto; min-height: 0; overflow: visible; grid-template-rows: auto auto; }
  .mc-cc-body { grid-template-columns: minmax(0,1fr) !important; gap: 10px; }
  .mc-cc-split { display: none; }
  .mc-cc-pane { overflow: visible; }
  .mc-cc-list { flex: none; height: min(56vh, 520px); }
  .mc-cc-charts { overflow: visible; }
  .mc-cc-charts > * { order: 3; flex: none; }   /* the chart comes right under the name; figures, brief and results follow it */
  .mc-cc-charts > .mc-cc-back { align-self: flex-start; }
  .mc-cc-charts > .mc-cc-back, .mc-cc-charts > .mc-cc-nav, .mc-cc-charts > #mc-cc-calls { order: 1; }
  .mc-cc-charts > .mc-mgrid { order: 2; }
  .mc-cc-charts .mc-mgrid { height: auto; min-height: 0; }
  .mc-cc-charts .mc-mcell { height: 78vh; min-height: 560px; }
  .mc-cc-back { display: inline-block; }
  .mc-cc-details:not([hidden]) { max-height: 60vh; }
}
.mc-cc-charts[data-company-full] {
  position: fixed; inset: 0; z-index: 1000; box-sizing: border-box;
  background: var(--mc-bg-0, #fff); overflow: auto; overscroll-behavior: contain;
  padding: 0 max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  scroll-padding-top: calc(60px + env(safe-area-inset-top));
}
.mc-cc-charts[data-company-full] > * { flex-shrink: 0; min-width: 0; }
.mc-cc-charts[data-company-full] .mc-cc-details:not([hidden]) { flex: none; max-height: none; overflow: visible; }
.mc-cc-charts[data-company-full] .mc-cc-company-expand, .mc-cc-charts[data-company-full] .mc-cc-back { display: none; }
.mc-cc-charts[data-company-full] .mc-cc-nav { overflow-wrap: anywhere; }
.mc-cc-charts[data-company-full] .mc-cc-company-head {
  position: sticky; top: 0; order: -1; z-index: 12; display: flex; align-items: center;
  font-size: 13px; gap: 6px; padding: max(7px, env(safe-area-inset-top)) 0 7px;
  background: var(--mc-bg-0, #fff); border-bottom: 1px solid var(--mc-border-2);
}
.mc-cc-company-head b { margin-right: auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mc-cc-company-head button { flex-shrink: 0; min-height: 34px; }
.mc-cc-company-head button:last-child, .mc-cc-company-expand { color: var(--mc-accent); }
@media (min-width: 901px) {
  .mc-cc-charts[data-company-full] .mc-mgrid { min-height: max(560px, calc(100dvh - 92px)); flex: 1 0 auto; }
  .mc-cc-charts[data-company-full] .mc-mgrid[data-n="4"] { min-height: max(840px, calc(100dvh - 92px)); }
}
@media (max-width: 900px) {
  .mc-cc-charts[data-company-full] .mc-mgrid { grid-template-rows: none; grid-auto-rows: auto; }
  .mc-cc-company-head .mc-cc-btn { padding: 4px 6px; font-size: 12px; }
}

@media (max-width: 700px) {
  .mc-cc-optbtn { display: inline-block; }
  .mc-cc-top:not(.opts) > .mc-mlink, .mc-cc-top:not(.opts) > .mc-mchk, .mc-cc-top:not(.opts) > .mc-mseg:not([aria-label="Market"]) { display: none; }
  .mc-cc-top:not(.opts) > button:has(+ .mc-dashboard) { display: none; }
  .mc-cc-chips.quick { flex-wrap: nowrap; overflow-x: auto; max-width: 100%; }
  .mc-cc-chips.quick > button { white-space: nowrap; }
}
`;

// zzz1326 — trade plan line under the buy score: buy point, stop, risk, size at 1% account risk, results warning, alerts + links
// zzz1327 — fill "—" fundamentals from the Company Lab card (company filings); filled cells say where the figure came from
function fillFromLab(stats: ReturnType<typeof keyStats>, card: any): ReturnType<typeof keyStats> {
  if (!card) return stats;
  const q = card.quarter || {}, ex = card.extras || {};
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const p0 = (v: number) => `${v.toFixed(0)}%`;
  const fills: Record<string, { v: string; tip: string } | null> = {
    'Gross margin': n(q.gm?.now) != null ? { v: p0(q.gm.now), tip: `Gross margin, quarter ${q.gm.label}` } : null,
    'OPM': n(q.om?.now) != null ? { v: p0(q.om.now), tip: `Operating margin, quarter ${q.om.label}` } : null,
    'P/E': n(ex.pe) != null ? { v: ex.pe.toFixed(0), tip: 'Price ÷ last 4 quarters\' earnings' } : null,
    'P/S': n(ex.ps) != null ? { v: ex.ps.toFixed(1), tip: 'Price ÷ last 4 quarters\' sales' } : null,
  };
  return stats.map((x) => {
    if (x.g !== 'fund' || x.v !== '—' || ['FCF margin','Rule of 40','ROE','ROCE','Debt / equity'].includes(x.k)) return x;
    const f = fills[x.k];
    if (f) return { ...x, v: f.v, tip: `${f.tip} — from the company's filings`, tone: undefined };
    const why = 'not in the filings we read';
    return { ...x, tip: `${x.tip?.replace(/ — not in our data for this company$/, '') || x.k} — ${why}` };
  });
}

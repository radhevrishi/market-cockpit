'use client';
import {AdrBadge} from '@/components/AdrBadge';
import BookRisk from '@/components/decision-risk/BookRisk';
import {useTrendGate,TrendControl} from '@/components/conviction/Transformations';

import { useAskScope } from '@/components/useAskScope';
import BrokerSnapshotPanel from './BrokerSnapshotPanel';
import {appendPortfolioRecovery} from '@/lib/portfolio-recovery';
import {dropSeriesTwins} from '@/lib/holding-twins';
import type {BrokerConfirmation,previewBrokerSnapshot} from '@/lib/broker-snapshot';
import dynamic from 'next/dynamic';
import React, { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchJson } from '@/lib/client-fetch';
import { useSearchParams } from 'next/navigation';
import { Plus, Trash2, TrendingUp, TrendingDown, RefreshCw, Download, Upload, ArrowUpDown, Edit3 } from 'lucide-react';
import toast from 'react-hot-toast';
import { normalizeTicker } from '@/lib/tickers';
import { CHAT_ID, BOT_SECRET } from '@/lib/config';
// PATCH 0300 — Shared freshness chip for the quote refresh state.
import { PanelFreshness } from '@/components/PanelFreshness';
import TickerExportToolbar from '@/components/TickerExportToolbar';
import { isPricedRow, bookTotals, unpricedNote, neutralSignalLabel, positionDayPnl } from '@/lib/book-totals';
import { openPassport } from '@/lib/engines';
import { PortfolioAnalytics, capBadge } from './PortfolioAnalytics';
import { PortfolioRegimeExposure } from './PortfolioRegimeExposure';
import { PortfolioBenchmarks } from './PortfolioBenchmarks';
import { openReturns, type ComparisonData } from '@/lib/portfolio-performance';
import { gradeKey,validTier } from '@/lib/portfolio-grade-read';
import { PortfolioPriorities } from './PortfolioPriorities';
import { PortfolioSummary } from './PortfolioSummary';
import { CAP_COLORS } from './constants';
import { cardRow, HoldingCards, NeedsALook, sizeFor, TONE, useHoldingsHealth, usePhone } from './HoldingsHealth';
import { isCashFund } from '@/lib/tradebook/core';
import { holdingKey, lineText, readOf, stageText } from '@/lib/portfolio-health';
import { getStoredHoldings, setStoredHoldings, isConfirmedLocalCopy, fetchPortfolioQuotes, normCapBucket, fmt, fmtPct } from './helpers';
import { AddHoldingForm, EditableCell, EditHoldingRow } from './holding-forms';
import { type PortfolioHolding, type StockQuote, type Signal, type SortField, type SortOrder, type PortfolioRow } from './types';

const TradebookTab = dynamic(() => import('@/components/tradebook/TradebookTab'), { loading: () => <p role="status">Loading Tradebook…</p> });
const FundamentalsAnalyzerPage = dynamic(() => import('../fundamentals/page'), { loading: () => <p role="status">Loading portfolio fundamentals…</p> });
const PortfolioEarningsTab = dynamic(() => import('../watchlists/PortfolioEarningsTab'), { loading: () => <p role="status">Loading portfolio earnings…</p> });

const PORTFOLIO_VIEWS = ['holdings', 'analytics', 'regime', 'fundamentals', 'earnings', 'tradebook'] as const;
type PortfolioView = typeof PORTFOLIO_VIEWS[number];
const NO_QUOTES: StockQuote[] = [];
const NO_SIGNALS = new Map<string, Signal>();

export default function PortfolioPage() {
  const searchParams = useSearchParams();
  const [holdings, setHoldings] = useState<PortfolioHolding[]>([]);
  const revisionRef=useRef<number|null>(null);
  const writeQueue=useRef<Promise<boolean>>(Promise.resolve(true));
  const writeSequence=useRef(0);
  const brokerLock=useRef(false);
  const holdingSaveLock = useRef(false);
  const [savingHolding, setSavingHolding] = useState(false);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const restoreHoldingFocus = useRef<(() => void) | null>(null);
  const [showBroker,setShowBroker]=useState(false);
  const [initialZerodha,setInitialZerodha]=useState<'ready'|'failed'|null>(null);
  useEffect(()=>{
    const url=new URL(window.location.href);
    const result=url.searchParams.get('zerodha');
    if(result==='ready'||result==='failed'){
      setInitialZerodha(result);setShowBroker(true);
      url.searchParams.delete('zerodha');
      window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
    }
  },[]);
  const [syncIssue,setSyncIssue]=useState('');
  const [recovery,setRecovery]=useState<PortfolioHolding[]|null>(null);
  const [hasRecoveryHistory,setHasRecoveryHistory]=useState(false);
  const [reviewServerCopy,setReviewServerCopy]=useState(false);
  const [recoveryNotPersisted,setRecoveryNotPersisted]=useState(false);
  const recoveryKey='mc:portfolio:recovery:v1:'+CHAT_ID;
  const retainLocal=useCallback((draft:PortfolioHolding[])=>{
    setRecovery(draft.map(h=>({...h})));
    try {
      appendPortfolioRecovery(localStorage,recoveryKey,draft);
      setHasRecoveryHistory(true);
    } catch (e) {
      // Sticky warning: an earlier draft may not have reached browser storage.
      setRecoveryNotPersisted(true);
      throw e;
    }
  },[recoveryKey]);
  const preserveFailedDraft=useCallback((draft:PortfolioHolding[],message:string)=>{
    setReviewServerCopy(false);
    try {
      retainLocal(draft);
      setSyncIssue(message+' Recovery copy saved on this device.');
      toast.error('Server save not confirmed — local recovery available.');
    } catch {
      setSyncIssue(message+' Browser recovery storage failed. Export retained local copy before leaving or reloading.');
      toast.error('Server save not confirmed; recovery storage failed.');
    }
  },[retainLocal]);
  /** The symbol whose row is open for editing, if any. (zzz756) */
  const [editSymbol, setEditSymbol] = useState<string | null>(null);
  const [portfolioLoaded, setPortfolioLoaded] = useState(false);
  const loading = !portfolioLoaded;
  const [showAdd, setShowAdd] = useState(false);
  useLayoutEffect(() => {
    if (savingHolding || !restoreHoldingFocus.current) return;
    const restore = restoreHoldingFocus.current;
    restoreHoldingFocus.current = null;
    restore();
  }, [savingHolding, showAdd, editSymbol]);
  const [sortField, setSortField] = useState<SortField>('weight');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const viewTab = PORTFOLIO_VIEWS.find(tab => tab === searchParams?.get('tab')) ?? 'holdings';
  function setViewTab(view: PortfolioView) {
    const url = new URL(window.location.href);
    if (view === 'holdings') url.searchParams.delete('tab');
    else url.searchParams.set('tab', view);
    window.history.pushState(null, '', url);
  }
  const [capFilter, setCapFilter] = useState<'all' | 'large' | 'mid' | 'small' | 'micro'>('all'); // PATCH 1100
  const [capMap, setCapMap] = useState<Record<string, string>>({}); // PATCH 1101 — ticker -> cap (Large/Mid/Small/Micro)

  // Init: load from API, fallback to localStorage
  useEffect(() => {
    const init = async () => {
      try{setHasRecoveryHistory(!!localStorage.getItem(recoveryKey))}catch{}
      // PATCH 0716 — 8s timeout + safe JSON parse + shape guards.
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 8_000);
        let res: Response;
        try { res = await fetch(`/api/portfolio?chatId=${CHAT_ID}`, { signal: ctl.signal }); }
        finally { clearTimeout(timer); }
        if (res.ok) {
          let data: any = {};
          try { data = await res.json(); } catch { data = {}; }
          if (Array.isArray(data?.holdings) && Number.isSafeInteger(data.version) && data.version>=0 && typeof data.exists==='boolean') {
            const local=getStoredHoldings();
            const remote=data.holdings as PortfolioHolding[];
            revisionRef.current=data.version;
            if(!data.exists){
              setHoldings(local);
              if(local.length)setSyncIssue('No server portfolio exists yet. Your local holdings are retained; an explicit edit can save them.');
              return;
            }
            // Never auto-upload a stale local portfolio or resurrect deleted holdings.
            if(localStorage.getItem('mc_portfolio_holdings')!==null&&JSON.stringify(dropSeriesTwins(local))!==JSON.stringify(remote)&&!isConfirmedLocalCopy(data.version)){
              try{retainLocal(local)}
              catch{revisionRef.current=null;setHoldings(local);setSyncIssue('Local recovery could not be saved. Local copy retained; server writes blocked. Export your holdings before reloading.');return}
              setSyncIssue('The server portfolio differs from this device. The earlier local copy is retained for review; no automatic merge was performed.');
              setReviewServerCopy(true);
            }
            setHoldings(remote);
            setStoredHoldings(remote,data.version);
            return;
          }
        }
      } catch (e) { console.error('Portfolio API fetch failed:', e); }
      revisionRef.current=null;
      setHoldings(getStoredHoldings());
      setSyncIssue('Server portfolio unavailable; displaying the local copy. Edits remain local until the server can be reloaded.');
    };
    void init().finally(() => setPortfolioLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow server-side broker synchronization while the page is visible.
  // Never auto-replace an unconfirmed local draft or race a queued edit.
  useEffect(()=>{
    if(loading||syncIssue||showBroker||editSymbol||showAdd||savingHolding)return;
    let cancelled=false,busy=false;
    const refresh=async()=>{
      if(cancelled||busy||brokerLock.current||document.visibilityState!=='visible')return;
      busy=true;
      const seq=writeSequence.current,version=revisionRef.current;
      try{
        if(version===null||!(await writeQueue.current)||seq!==writeSequence.current||version!==revisionRef.current)return;
        const r=await fetch('/api/portfolio?chatId='+encodeURIComponent(CHAT_ID),{cache:'no-store',signal:AbortSignal.timeout(8000)});
        if(!r.ok)return;
        const d=await r.json().catch(()=>null);
        if(cancelled||brokerLock.current||seq!==writeSequence.current||version!==revisionRef.current||!d?.exists||!Array.isArray(d.holdings)||!Number.isSafeInteger(d.version)||d.version<=version)return;
        if(!isConfirmedLocalCopy(d.version)&&JSON.stringify(getStoredHoldings())!==JSON.stringify(d.holdings)){
          setSyncIssue('A newer server portfolio is available. Review or export the local copy before reloading.');
          return;
        }
        revisionRef.current=d.version;
        setHoldings(d.holdings);setStoredHoldings(d.holdings,d.version);
      }catch{/* preserve the last confirmed portfolio */}
      finally{busy=false;}
    };
    const timer=setInterval(()=>void refresh(),60_000);
    return()=>{cancelled=true;clearInterval(timer)};
  },[loading,syncIssue,showBroker,editSymbol,showAdd,savingHolding]);

  const [tierFilter, setTierFilter] = useState<'' | 'BLOCKBUSTER' | 'STRONG' | 'MIXED' | 'AVOID' | 'NONE'>('');
  const [tradebookPortfolioOpen, setTradebookPortfolioOpen] = useState(false);
  const showHoldingContext = viewTab==='holdings'||viewTab==='analytics'||viewTab==='regime';
  const quoteSymbols = useMemo(() => [...new Set(holdings.map(h => h.symbol.trim().toUpperCase()).filter(Boolean))].sort(), [holdings]);
  const wantsQuotes = showHoldingContext || tradebookPortfolioOpen || showAdd;
  // Analytics and the holdings filter must use the same dated grades.
  // Never reuse a watchlist cache, or treat a provisional scan as a grade.
  const gradesQuery=useQuery({
    queryKey:['portfolio','india-grades',quoteSymbols],
    enabled:portfolioLoaded && quoteSymbols.length>0&&(viewTab==='analytics'||tradebookPortfolioOpen||(viewTab==='holdings'&&!!tierFilter)),
    staleTime:300_000,refetchInterval:15*60_000,retry:1,
    queryFn:async({signal})=>{
      const grades:Record<string,{tier:string;composite_score?:number|null;quarter?:string|null}|null>={};
      let partial=false;
      for(let i=0;i<quoteSymbols.length;i+=150){
        const list=quoteSymbols.slice(i,i+150);
        const csv=encodeURIComponent(list.map(gradeKey).join(','));
        const r=await fetch('/api/v1/portfolio/earnings-grades?tickers='+csv+'&scan=0',{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
        if(!r.ok)throw Error('Grade check unavailable');
        const j=await r.json();
        if(!j?.results)throw Error('Grade data missing');
        if(j.unread_sessions?.length)partial=true;
        for(const t of list){
          const g=j.results[gradeKey(t)];
          grades[t]=g&&validTier(g.tier)&&g.ticker===gradeKey(t)?g:null;
        }
      }
      return {grades,partial,ts:Date.now()};
    }
  });
  const tickerToTier=useMemo(()=>Object.fromEntries(Object.entries(gradesQuery.data?.grades??{}).map(([k,g])=>[k,g?.tier||'NONE'])),[gradesQuery.data]);
  const gradeStatus=gradesQuery.isError?'Grade refresh failed. Retrying while open.':gradesQuery.data?.partial?'Some filing dates were unavailable.':gradesQuery.isFetching?'Reading graded filings…':'';
  const prices = useQuery({
    queryKey: ['portfolio', 'india-quotes', wantsQuotes ? quoteSymbols : []],
    queryFn: ({ signal }) => fetchPortfolioQuotes(quoteSymbols, signal),
    enabled: wantsQuotes && portfolioLoaded && quoteSymbols.length > 0,
    staleTime: 45_000,
    refetchInterval: 60_000,
    retry: 1,
  });
  const comparison = useQuery<ComparisonData>({
    queryKey: ['portfolio', 'open-comparisons', tradebookPortfolioOpen],
    enabled: wantsQuotes && portfolioLoaded && quoteSymbols.length > 0,
    staleTime: 300_000, refetchInterval: 15 * 60_000,
    retry: 1,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/portfolio/comparisons', {
        cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      });
      if (!response.ok) throw new Error('Comparison unavailable');
      const data = await response.json() as ComparisonData;
      if (!Array.isArray(data?.positions) || !Array.isArray(data.daily) || !Number.isFinite(Date.parse(data.checked)) ||
          data.positions.some(p => !Array.isArray(p?.lots) || p.lots.some(l => !Array.isArray(l?.indices)))) {
        throw new Error('Invalid comparison data');
      }
      return data;
    },
  });
  const lotReturns = useMemo(() => openReturns(comparison.data, holdings), [comparison.data, holdings]);
  const quotes = prices.data ?? NO_QUOTES;
  const isRefreshing = prices.isFetching;
  const lastRefresh = prices.dataUpdatedAt ? new Date(prices.dataUpdatedAt) : null;
  const fetchError = prices.isError ? (prices.error.name === 'QuotesShapeError' ? 'The price feed returned an unreadable response.' : 'Current prices could not be refreshed.') : null;
  const fetchData = () => {
    void prices.refetch({ cancelRefetch: false });
    if (holdings.length) void comparison.refetch({ cancelRefetch: false });
  };

  const enrichmentEnabled = wantsQuotes && portfolioLoaded && quoteSymbols.length > 0 && prices.isFetched;
  const { data: intelligence = NO_SIGNALS } = useQuery({
    queryKey: ['portfolio', 'signals', wantsQuotes],
    queryFn: async ({ signal }) => {
      const { data, error } = await fetchJson<{ signals?: Signal[] }>('/api/market/intelligence?days=90', { signal, timeoutMs: 15_000 });
      if (error) throw new Error('Market signals unavailable');
      const signals = new Map<string, Signal>();
      for (const item of data?.signals || []) if (!signals.has(item.symbol)) signals.set(item.symbol, item);
      return signals;
    },
    enabled: enrichmentEnabled, staleTime: 15 * 60_000, refetchInterval: 15 * 60_000, retry: false,
  });
  // Sync holdings to API
  // ── A WRITE THAT DID NOT LAND MUST NOT TOAST "ADDED".          (zzz756)
  //
  // THE BUG: "I can't add new positions." The add handler worked — it set
  // state, wrote localStorage, POSTed, and showed a green toast. The POST
  // was fire-and-forget with a console.error on failure, and the server
  // store has been unavailable for long stretches (the Upstash quota
  // exhaustion of Day-6 is the documented case). So the row appeared,
  // the toast said success, and on the next page load `init()` read the
  // server list, found it non-empty, and called BOTH setHoldings AND
  // setStoredHoldings with it — overwriting the local copy that actually
  // had the new position. The holding vanished with no error anywhere.
  //
  // Now: localStorage is written first and is authoritative, the POST is
  // awaited, and a failure is SAID OUT LOUD. The position is still saved
  // on this device — that is true and worth knowing — but the user is
  // told it has not reached the server.
  const syncToAPI = useCallback(async (h: PortfolioHolding[], expectedVersion?: number): Promise<boolean> => {
    if (expectedVersion !== undefined && (holdingSaveLock.current || brokerLock.current || expectedVersion !== revisionRef.current)) return false;
    const sequence=++writeSequence.current;
    const draft=h.map(x=>({...x}));
    setReviewServerCopy(false);
    if (expectedVersion === undefined) setStoredHoldings(draft);
    if(brokerLock.current){
      revisionRef.current=null;
      preserveFailedDraft(draft,'An import was in progress. Reload before saving again.');
      return false;
    }
    const run=async():Promise<boolean>=>{
      const baseVersion=revisionRef.current;
      if (expectedVersion !== undefined && (expectedVersion !== baseVersion || sequence !== writeSequence.current || brokerLock.current)) return false;
      if(baseVersion===null){
        preserveFailedDraft(draft,'Server revision unavailable. Reload the server portfolio before another save.');
        return false;
      }
      try {
        const ctl=new AbortController();
        const timer=setTimeout(()=>ctl.abort(),10_000);
        let r:Response;
        try{
          r=await fetch('/api/portfolio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chatId:CHAT_ID,secret:BOT_SECRET,action:'set',baseVersion,holdings:draft}),signal:ctl.signal});
        }finally{clearTimeout(timer)}
        const data=await r.json().catch(()=>null);
        if(!r.ok||data?.ok!==true||!Number.isSafeInteger(data.version)||data.version<baseVersion||!Array.isArray(data.holdings))throw Error(r.status===409?'Portfolio changed on another device':`Server did not confirm the save (HTTP ${r.status})`);
        revisionRef.current=data.version;
        if(sequence===writeSequence.current){
          setHoldings(data.holdings);
          setStoredHoldings(data.holdings,data.version);
          setSyncIssue('');
        }
        return true;
      }catch(e:any){
        // A timeout may have committed; never retry a replacement against a guessed revision.
        revisionRef.current=null;
        preserveFailedDraft(draft,'Local edit not confirmed by the server. Reload to review the latest server portfolio.');
        return false;
      }
    };
    const pending=writeQueue.current.then(run,run);
    writeQueue.current=pending;
    return pending;
  }, [preserveFailedDraft]);

  const brokerRequest=async(action:'broker-preview'|'broker-confirm',csv:string,account:string,confirmation?:BrokerConfirmation)=>{
    if (holdingSaveLock.current || brokerLock.current) throw Error('Wait for the current portfolio save or import to finish.');
    brokerLock.current=true;
    const seq=writeSequence.current;
    try{
      const prior=await writeQueue.current;
      const baseVersion=revisionRef.current;
      if(!prior||baseVersion===null||syncIssue||seq!==writeSequence.current)throw Error('Resolve local/server synchronization first.');
      if(confirmation&&confirmation.revision!==baseVersion)throw Error('Portfolio changed after preview; preview again.');
      const r=await fetch('/api/portfolio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chatId:CHAT_ID,secret:BOT_SECRET,action,baseVersion,csv,account,singleAccount:true,confirmation}),signal:AbortSignal.timeout(15_000)});
      const data=await r.json().catch(()=>null);
      if(!r.ok||data?.ok!==true)throw Error(typeof data?.error==='string'?data.error:'Server did not confirm snapshot request.');
      if(seq!==writeSequence.current)throw Error('Local portfolio changed during snapshot request.');
      if(action==='broker-preview'){
        if(!data.preview||data.preview.revision!==baseVersion||!Array.isArray(data.preview.holdings))throw Error('Invalid snapshot preview.');
        return data;
      }
      if(!Number.isSafeInteger(data.version)||data.version<baseVersion||!Array.isArray(data.holdings))throw Error('Invalid snapshot save acknowledgement.');
      revisionRef.current=data.version;
      setHoldings(data.holdings);setStoredHoldings(data.holdings,data.version);setSyncIssue('');
      toast.success(data.applied?'Broker holdings snapshot saved.':'Duplicate snapshot — no changes made.');
      return data;
    }catch(e){
      if(action==='broker-confirm'){revisionRef.current=null;setSyncIssue('Snapshot save not confirmed. Reload the server portfolio before another save.')}
      throw e;
    }finally{brokerLock.current=false}
  };

  // Build portfolio rows with P&L and intelligence
  const rows = useMemo((): PortfolioRow[] => {
    const lookup = new Map<string, StockQuote>();
    for (const q of quotes) {
      const key = q.ticker.toUpperCase();
      if (!lookup.has(key) || q.price > 0) lookup.set(key, q);
    }
    const localScores = new Map<string, { score: number; grade?: string }>();
    try {
      const cached = JSON.parse(window.localStorage.getItem('mb_excel_scored_v2') || '[]');
      if (Array.isArray(cached)) for (const r of cached) {
        const score = r?.composite ?? r?.score;
        if (typeof r?.symbol === 'string' && Number.isFinite(score)) localScores.set(r.symbol.toUpperCase(), { score, grade: r.grade });
      }
    } catch { /* Missing or damaged optional local ranking */ }
    // First pass: compute currentValue for each holding
    const rawRows = holdings.map(h => {
      // PATCH 0690 — case-insensitive ticker lookup. h.symbol stored as
      // typed by user (sometimes lowercase / with prefix); quotes API
      // always returns upper-case bare symbols. Normalize both sides.
      const normalized = normalizeTicker(h.symbol);
      const upperSym = String(h.symbol || '').toUpperCase();
      const upperNorm = String(normalized || '').toUpperCase();
      // zzz296 — also try base ticker (strip NSE trading-segment suffix)
      const upperNoSuffix = upperSym.replace(/-(BE|BZ|BL|EQ|SM|T)$/i, '');
      const matches = [upperSym, upperNorm, upperNoSuffix].map(key => lookup.get(key));
      const quote = matches.find(q => q && q.price > 0) ?? matches.find(Boolean);
      const rawPrice = Number(quote?.price ?? 0);
      const cmp = isPricedRow({ cmp: rawPrice }) ? rawPrice : 0;
      const change = quote?.change || 0;
      const changePercent = quote?.changePercent || 0;
      const investedValue = h.entryPrice * h.quantity;
      const currentValue = cmp * h.quantity;
      const pnl = cmp > 0 ? currentValue - investedValue : 0;
      const pnlPercent = investedValue > 0 ? (pnl / investedValue) * 100 : 0;
      const dayPnl = positionDayPnl(h.quantity, cmp, change, changePercent);
      const signal = intelligence.get(h.symbol) || intelligence.get(normalized);
      const found = localScores.get(upperSym) ?? localScores.get(upperNorm);
      const grade = found?.grade;
      const fallbackDecision = grade === 'A+' || grade === 'A' ? 'BUY'
          : grade === 'B+' || grade === 'B' ? 'WATCH'
          : grade === 'C+' || grade === 'C' ? 'NEUTRAL'
          : grade === 'D' ? 'AVOID' : undefined;
      return { symbol: h.symbol, company: quote?.company || h.symbol, sector: quote?.sector || '—',
        entryPrice: h.entryPrice, quantity: h.quantity, cmp, change, changePercent,
        investedValue, currentValue, pnl, pnlPercent, dayPnl, dayKnown: quote?.dayKnown === true, notes: h.notes, weight: 0,
        quoteTime: quote?.quoteTime, priceSource: quote?.priceSource, staleEOD: quote?.staleEOD,
        xirr: lotReturns.returns.get(h.symbol) ?? null,
        score: Number.isFinite(signal?.weightedScore) ? signal?.weightedScore : found?.score,
        decision: signal?.action ?? fallbackDecision,
        cap: quote?.indexGroup || capMap[upperSym] || capMap[upperNorm] || '', marketCap: quote?.marketCap || 0 }; // PATCH 1100/1101
    });
    // Second pass: weight by current value (proper risk weighting).
    // zzz378 — denominator = priced holdings only; an unpriced holding valued at cost
    // was diluting every real weight and could trip false over/under-weight flags.
    const totalCurrent = rawRows.reduce((s, r) => s + ((r.cmp || 0) > 0 ? r.currentValue : 0), 0);
    return rawRows.map(r => ({ ...r, weight: (totalCurrent > 0 && (r.cmp || 0) > 0) ? (r.currentValue / totalCurrent) * 100 : 0 }));
  }, [holdings, quotes, intelligence, capMap, lotReturns]);

  // Sorted rows
  const sortedRows = useMemo(() => {
    const sorted = [...rows];
    const requiresPrice = ['cmp', 'currentValue', 'weight', 'changePercent', 'pnlPercent'].includes(sortField);
    const unavailable = (r: PortfolioRow) => requiresPrice && (!isPricedRow(r) || (sortField === 'changePercent' && !r.dayKnown));
    sorted.sort((a, b) => {
      if (unavailable(a) !== unavailable(b)) return unavailable(a) ? 1 : -1;
      const aVal = a[sortField];
      const bVal = b[sortField];
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortOrder === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      // zzz378 — coerce nullish numerics and push them to the END regardless of
      // direction (undefined − number = NaN → undefined ordering, e.g. SCORE column
      // on a partially-scored book).
      const av = (typeof aVal === 'number' && Number.isFinite(aVal)) ? aVal : (sortOrder === 'asc' ? Infinity : -Infinity);
      const bv = (typeof bVal === 'number' && Number.isFinite(bVal)) ? bVal : (sortOrder === 'asc' ? Infinity : -Infinity);
      return sortOrder === 'asc' ? av - bv : bv - av;
    });
    return sorted;
  }, [rows, sortField, sortOrder]);

  // zzz1437 — size from market value, weekly stage and the sell rule for every holding (the same figures as Home and the screener).
  const health = useHoldingsHealth(useMemo(() => holdings.map((h) => holdingKey(h.symbol)), [holdings]), viewTab==='holdings'||viewTab==='analytics');
  const phone = usePhone(), scored = sortedRows.some((r) => r.score !== undefined);
  const sizedRows = useMemo(() => sortedRows.map((r) => ({ ...r, cap: sizeFor(r, health) })), [sortedRows, health]);
  // PATCH 1100 — cap normalization + cap-filtered view for the holdings table.
  // The trend filter only changes the holdings list. Full-book totals, edits
  // and risk checks use the complete ledger.
  const gate=useTrendGate('IN','portfolio');
  const holdingsSymbols=useMemo(()=>sortedRows.filter(r=>!isCashFund(r.symbol)).map(r=>holdingKey(r.symbol)),[sortedRows]);
  const displayRows = useMemo(() => {
    let out = capFilter === 'all' ? sortedRows : sortedRows.filter(r => normCapBucket(sizeFor(r, health)) === capFilter);
    if (tierFilter) {
      out = out.filter(r => (tickerToTier[String(r.symbol).toUpperCase()] || 'NONE') === tierFilter);
    }
    return out.filter(r=>r.symbol===editSymbol||isCashFund(r.symbol)||gate.pass(holdingKey(r.symbol)));
  }, [sortedRows, capFilter, tierFilter, tickerToTier, health,editSymbol,gate.pass]);

  const [limit, setLimit] = useState(100);
  useEffect(() => setLimit(100), [sortField, sortOrder, capFilter, tierFilter, gate.enabled, gate.stage.enabled]);
  // Limit DOM work only. Retain the full filtered export and keep an
  // open editor attached to its holding across quote refreshes and sorting.
  const visibleRows = displayRows.slice(0, Math.max(limit, editSymbol
    ? displayRows.findIndex(r => r.symbol === editSymbol) + 1 : 0));
  const benchmarks = !loading && holdings.length > 0 && <PortfolioBenchmarks rows={rows} pricesLoading={prices.isLoading}
    summary={lotReturns} data={comparison.data} loading={comparison.isLoading} error={comparison.isError}
    retry={() => void comparison.refetch()} />;
  useAskScope('IN',displayRows.map(r=>({t:holdingKey(r.symbol)})),undefined,
    !loading && viewTab==='holdings' ? {label:['Portfolio Book',gate.enabled?'Above EMA 200':null,gate.stage.enabled?'Stage 2':null,capFilter!=='all'?capFilter:null,tierFilter].filter(Boolean).join(' · '),asOf:lastRefresh?.toISOString()} : null);

  // The bulk quote already carries classification for most holdings.
  useEffect(() => {
    if (!wantsQuotes || !prices.isFetched || !quoteSymbols.length) return;
    const classified = new Set(quotes.filter(q => q.indexGroup).map(q => q.ticker.toUpperCase()));
    if (quoteSymbols.every(t => classified.has(t) || classified.has(normalizeTicker(t).toUpperCase()))) return;

    const cacheKey = 'mc:cap-map:v1';
    // The full quotes request already includes indexGroup. Reuse its
    // projection instead of refetching the same market for unmapped names.
    if (classified.size >= 500) {
      const map = Object.fromEntries(quotes.filter(q => q.indexGroup).map(q => [q.ticker.toUpperCase(), q.indexGroup!]));
      setCapMap(map);
      try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), map })); } catch { /* optional */ }
      return;
    }
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
      if (cached?.map && Date.now() - cached.ts < 6 * 3600_000 && Object.keys(cached.map).length >= 500) {
        setCapMap(cached.map);
        return;
      }
    } catch { /* a storage failure should not stop the quote */ }

    const ctrl = new AbortController();
    const load = async () => {
      const { data } = await fetchJson<{ stocks?: { ticker: string; indexGroup: string }[] }>(
        '/api/market/quotes?market=india&fields=ticker,indexGroup', { signal: ctrl.signal, ttlMs: 0, timeoutMs: 12_000 },
      );
      if (ctrl.signal.aborted) return;
      const caps = (Array.isArray(data?.stocks) ? data.stocks : []).filter(v => v?.ticker && v.indexGroup);
      if (caps.length >= 500) {
        const map = Object.fromEntries(caps.map(q => [q.ticker.toUpperCase(), q.indexGroup]));
        setCapMap(map);
        try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), map })); } catch { /* optional cache */ }
      }
    };
    // A subsequent quote poll retries naturally if the market is still cold.
    void load();
    return () => ctrl.abort();
  }, [wantsQuotes, prices.isFetched, quoteSymbols, quotes]);

  // AUDIT_100 #28 — bulk CSV import. Pastes / drops a broker-export CSV with
  // columns symbol,price,quantity[,notes]. Header row is optional (auto-detect).
  // Existing holdings are averaged in; new symbols appended. Pure client-side
  // parser, no new API surface.
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const handleImportCsv = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (holdingSaveLock.current || brokerLock.current) {
        toast.error('Wait for the current portfolio save or import to finish.');
        return;
      }
      try {
        const text = String(reader.result || '');
        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (lines.length === 0) { toast.error('Empty file'); return; }
        // Detect header
        const first = lines[0].toLowerCase();
        if(/exchange|average_price|as_of/.test(first)){toast.error('This looks like a holdings snapshot. Use Broker snapshot, not additive trade import.');return}
        const hasHeader = /symbol|ticker|qty|quantity|price/.test(first);
        const dataLines = hasHeader ? lines.slice(1) : lines;
        const parsed: PortfolioHolding[] = [];
        const skipped: string[] = [];
        for (const line of dataLines) {
          const parts = line.split(/[,\t;]/).map(p => p.trim().replace(/^"|"$/g, ''));
          if (parts.length < 3) { skipped.push(line); continue; }
          const sym = parts[0].toUpperCase().replace(/^(NSE|BSE|BOM|MCX):/, '');
          const px = Number(parts[1]);
          const qty = Number(parts[2]);
          const notes = parts[3] || '';
          if (!/^[A-Z0-9&-]+$/.test(sym) || !isFinite(px) || px <= 0 || !isFinite(qty) || qty <= 0) {
            skipped.push(line); continue;
          }
          parsed.push({ symbol: sym, entryPrice: px, quantity: qty, weight: 0, addedAt: new Date().toISOString(), notes: notes || undefined });
        }
        if (parsed.length === 0) { toast.error(`No valid rows. Expected: symbol,price,quantity[,notes]`); return; }
        // Merge with existing holdings (average in)
        const byId = new Map(holdings.map(h => [h.symbol, h]));
        for (const h of parsed) {
          const ex = byId.get(h.symbol);
          if (ex) {
            const totalQty = ex.quantity + h.quantity;
            const avgPrice = ((ex.entryPrice * ex.quantity) + (h.entryPrice * h.quantity)) / totalQty;
            byId.set(h.symbol, { ...ex, entryPrice: avgPrice, quantity: totalQty });
          } else {
            byId.set(h.symbol, h);
          }
        }
        const merged = Array.from(byId.values());
        setHoldings(merged);
        void syncToAPI(merged).then(ok=>{if(ok)toast.success(`Imported ${parsed.length} rows${skipped.length ? ` (${skipped.length} skipped)` : ''}`)});
        setTimeout(fetchData, 500);
      } catch (err) {
        console.error('CSV import failed', err);
        toast.error('CSV import failed — check format');
      }
    };
    reader.readAsText(file);
  }, [holdings]);

  async function saveHoldingChanges(updated: PortfolioHolding[]) {
    if (holdingSaveLock.current || brokerLock.current || !portfolioLoaded) return false;
    if (!Number.isFinite(updated.reduce((sum, h) => sum + h.entryPrice * h.quantity, 0))) {
      toast.error('Use smaller values for the price or quantity.');
      return false;
    }
    holdingSaveLock.current = true;
    setSavingHolding(true);
    try {
      return await syncToAPI(updated);
    } finally {
      holdingSaveLock.current = false;
      setSavingHolding(false);
    }
  }

  function closeAdd() {
    restoreHoldingFocus.current = () => addTrigger.current?.focus();
    setShowAdd(false);
  }

  function closeEdit(symbol: string) {
    restoreHoldingFocus.current = () => document.getElementById(`edit-holding-${symbol}`)?.focus();
    setEditSymbol(null);
  }

  const handleAdd = async (holding: PortfolioHolding) => {
    const existing = holdings.find(h => h.symbol === holding.symbol);
    const quantity = (existing?.quantity ?? 0) + holding.quantity;
    if (!Number.isFinite(quantity) || quantity <= 0) return false;
    const entryPrice = existing
      ? existing.entryPrice * (existing.quantity / quantity) + holding.entryPrice * (holding.quantity / quantity)
      : holding.entryPrice;
    const updated = existing
      ? holdings.map(h => h.symbol === holding.symbol ? { ...h, entryPrice, quantity } : h)
      : [...holdings, holding];
    if (!(await saveHoldingChanges(updated))) return false;
    toast.success(existing ? `${holding.symbol} averaged in` : `${holding.symbol} added to portfolio`);
    closeAdd();
    return true;
  };

  const handleRemove = (symbol: string) => {
    if (holdingSaveLock.current || brokerLock.current) return;
    if (!confirm(`Remove ${symbol} from portfolio? This cannot be undone.`)) return;
    const updated = holdings.filter(h => h.symbol !== symbol);
    setHoldings(updated);
    void syncToAPI(updated).then(ok => { if (ok) toast.success(`${symbol} removed from portfolio`); });
  };

  const handleSaveRow = async (symbol: string, patch: { entryPrice: number; quantity: number; notes: string }) => {
    const updated = holdings.map(h => h.symbol === symbol ? { ...h, ...patch, notes: patch.notes.trim() || undefined } : h);
    if (!(await saveHoldingChanges(updated))) return false;
    toast.success(`${symbol} updated`);
    closeEdit(symbol);
    return true;
  };

  const handleUpdateField = async (symbol: string, field: 'entryPrice' | 'quantity', value: number) => {
    const updated = holdings.map(h => h.symbol === symbol ? { ...h, [field]: value } : h);
    if (!(await saveHoldingChanges(updated))) return false;
    toast.success(`${symbol} ${field === 'entryPrice' ? 'entry price' : 'quantity'} updated`);
    return true;
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortOrder(o => o === 'asc' ? 'desc' : 'asc');
    else { setSortField(field); setSortOrder('desc'); }
  };

  const handleExportXLSX = async () => {
    if (sortedRows.length === 0) return;
    const XLSX = await import('xlsx');

    const data = sortedRows.map((r, i) => ({
      '#': i + 1,
      'Symbol': r.symbol,
      'Company': r.company,
      'Sector': r.sector,
      'Entry Price': r.entryPrice,
      'Qty': r.quantity,
      'Weight %': isPricedRow(r) ? parseFloat(r.weight.toFixed(1)) : '',
      'CMP': r.cmp > 0 ? r.cmp : '',   // zzz883: no quote = blank, never 0
      // zzz898: no price = blank cells, never 0
      'Day Change %': isPricedRow(r) && Number.isFinite(r.changePercent) && r.dayKnown ? parseFloat(r.changePercent.toFixed(2)) : '' as any,
      'Invested': Math.round(r.investedValue),
      'Current Value': isPricedRow(r) ? Math.round(r.currentValue) : '' as any,
      'P&L': isPricedRow(r) ? Math.round(r.pnl) : '' as any,
      'P&L %': isPricedRow(r) ? parseFloat(r.pnlPercent.toFixed(2)) : '' as any,
      'Open XIRR %': r.xirr == null ? '' : parseFloat(r.xirr.toFixed(2)),
      'XIRR valued': r.xirr == null ? '' : comparison.data?.date ?? '',
      'Score': r.score !== undefined ? parseFloat(r.score.toFixed(0)) : '',
      'Weekly stage': stageText(readOf(health.reads, r.symbol)).text,
      'Sell rule line': lineText(readOf(health.reads, r.symbol)?.exit).text,
      // zzz883: the book never tells you to buy or sell — the column is the evidence signal, in neutral words
      'Signal': neutralSignalLabel(r.decision),
    }));

    // Add summary row
    // zzz898 — totals cover priced holdings only; unpriced ones are counted, not valued at cost
    const bt = bookTotals(sortedRows);
    data.push({
      '#': 0, 'Symbol': '', 'Company': bt.unpricedCount > 0 ? `TOTAL (priced only — ${unpricedNote(bt.unpricedCount)})` : 'TOTAL', 'Sector': '',
      'Entry Price': '' as any, 'Qty': '' as any, 'Weight %': bt.pricedCount ? 100 : '',
      'CMP': '', 'Day Change %': '' as any,
      'Invested': Math.round(bt.pricedInvested),
      'Current Value': bt.pricedCount > 0 ? Math.round(bt.current) : '' as any,
      'P&L': bt.pnl !== null ? Math.round(bt.pnl) : '' as any,
      'P&L %': bt.pnlPct !== null ? parseFloat(bt.pnlPct.toFixed(2)) : '' as any,
      'Open XIRR %': '', 'XIRR valued': '', 'Score': '', 'Weekly stage': '', 'Sell rule line': '', 'Signal': '',
    });

    const ws = XLSX.utils.json_to_sheet(data);
    // Column widths
    ws['!cols'] = [
      { wch: 4 }, { wch: 14 }, { wch: 28 }, { wch: 16 },
      { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 12 },
      { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 10 },
      { wch: 8 }, { wch: 12 }, { wch: 12 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Portfolio');
    XLSX.writeFile(wb, `portfolio_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success('Exported portfolio to XLSX');
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown style={{ width: '10px', height: '10px', opacity: 0.4 }} />;
    return sortOrder === 'asc' ? <TrendingUp style={{ width: '10px', height: '10px' }} /> : <TrendingDown style={{ width: '10px', height: '10px' }} />;
  };

  return (
    <div style={{ padding: 'clamp(12px, 3vw, 24px)', maxWidth: '1760px', margin: '0 auto' }}>
      {showBroker&&<BrokerSnapshotPanel initialZerodha={initialZerodha} baseVersion={loading||syncIssue?null:revisionRef.current} holdings={holdings} onClose={()=>{setShowBroker(false);setInitialZerodha(null)}} onPreview={async(csv,account)=>(await brokerRequest('broker-preview',csv,account)).preview as ReturnType<typeof previewBrokerSnapshot>} onApply={async(csv,account,confirmation)=>{await brokerRequest('broker-confirm',csv,account,confirmation);return true}}/>}
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="mc-stack-mobile" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: '24px', fontWeight: '700', color: 'var(--mc-text-0)', margin: 0 }}>Portfolio</h1>
            {/* PATCH 0300 — Quote freshness chip from existing lastRefresh state. */}
            {wantsQuotes && <PanelFreshness
              dataUpdatedAt={lastRefresh ? lastRefresh.getTime() : 0}
              isFetching={isRefreshing}
              staleAfterMs={5 * 60_000}
              label="quotes"
            />}
            {/* zzz999 — every holding's chart patterns and distance to the 21 / 50 / 200-day averages (Pine Screener) */}
            <a href="/pine-screener?view=portfolio&market=IN" title="Every holding: chart patterns (daily / weekly / monthly) and how far the close is from the 21, 50 and 200-day averages"
              style={{ fontSize: 13, fontWeight: 600, color: 'var(--mc-accent)', textDecoration: 'underline', textUnderlineOffset: 2 }}>Chart check</a>
          </div>
          <p style={{ fontSize: '12px', color: 'var(--mc-text-3)', margin: '4px 0 0' }}>Active holdings · Capital deployed · P&L tracking</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', maxWidth: '100%' }}>
          <button ref={addTrigger} type="button" aria-expanded={showAdd} disabled={!portfolioLoaded || savingHolding} onClick={() => showAdd ? closeAdd() : setShowAdd(true)} style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            backgroundColor: 'var(--mc-accent-dark)', border: 'none', borderRadius: '10px',
            padding: '10px 16px', color: 'white', cursor: 'pointer', fontSize: '13px', fontWeight: '600',
          }}>
            <Plus style={{ width: '14px', height: '14px' }} /> Add Holding
          </button>
          {/* AUDIT_100 #28 — bulk CSV import. Pastes a broker-export CSV. */}
          <button
            disabled={savingHolding} onClick={() => importInputRef.current?.click()}
            title="Additive trade import only: symbol,price,quantity[,notes]"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', borderRadius: '10px',
              padding: '10px 14px', color: 'var(--mc-text-3)', cursor: 'pointer',
              fontSize: '13px', fontWeight: '600',
            }}
          >
            <Upload style={{ width: '14px', height: '14px' }} /> Import trades
          </button>
          <button type="button" disabled={loading||!!syncIssue||savingHolding} onClick={()=>setShowBroker(true)} title="Connect Zerodha or preview a broker holdings statement" style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px', backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', borderRadius: '10px',
              padding: '10px 14px', color: 'var(--mc-text-3)', cursor: 'pointer', fontSize: '13px', fontWeight: '600' }}>Connect Zerodha / Broker snapshot</button>
          <input
            ref={importInputRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportCsv(f);
              if (importInputRef.current) importInputRef.current.value = '';
            }}
          />
          {wantsQuotes && <button onClick={fetchData} disabled={isRefreshing} style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', borderRadius: '10px',
            padding: '10px 14px', color: 'var(--mc-text-3)', cursor: isRefreshing ? 'not-allowed' : 'pointer',
            fontSize: '13px', fontWeight: '600', opacity: isRefreshing ? 0.6 : 1,
          }}>
            <RefreshCw style={{ width: '14px', height: '14px' }} /> Refresh
          </button>}
          {wantsQuotes && <button onClick={handleExportXLSX} disabled={sortedRows.length === 0} style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', borderRadius: '10px',
            padding: '10px 14px', color: 'var(--mc-text-3)', cursor: sortedRows.length === 0 ? 'not-allowed' : 'pointer',
            fontSize: '13px', fontWeight: '600', opacity: sortedRows.length === 0 ? 0.4 : 1,
          }}>
            <Download style={{ width: '14px', height: '14px' }} /> Export
          </button>}
        </div>
      </div>

      {/* ── Add Form ────────────────────────────────────────────────── */}
      {showAdd && <AddHoldingForm onAdd={handleAdd} onCancel={closeAdd} quotes={quotes} />}

      {/* PATCH 1100 — view tabs + market-cap filter */}
      {!loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', margin: '8px 0 14px' }}>
          <div role="group" aria-label="Portfolio views" style={{ display: 'flex', flexWrap: 'wrap', maxWidth: '100%', gap: 4, background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-2)', borderRadius: 10, padding: 4 }}>
            {PORTFOLIO_VIEWS.map(t => (
              <button type="button" key={t} aria-pressed={viewTab === t} onClick={() => setViewTab(t)} style={{
                padding: '7px 16px', border: 'none', borderRadius: 7, cursor: 'pointer', fontSize: 12.5, fontWeight: 800, letterSpacing: '0.3px',
                background: viewTab === t ? '#1D4ED8' : 'transparent', color: viewTab === t ? '#fff' : 'var(--mc-text-3)',
              }}>{t === 'holdings' ? '\ud83d\udc0b Holdings' : t === 'analytics' ? '\ud83d\udcca Analytics' : t === 'regime' ? '\ud83c\udf00 Regime' : t === 'fundamentals' ? 'Fundamentals' : t === 'tradebook' ? '\ud83d\udcd2 Tradebook' : '\ud83d\udcc8 Earnings'}</button>
            ))}
          
          </div>
              {viewTab === 'holdings' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, color: 'var(--mc-text-4)', fontWeight: 800, letterSpacing: '0.5px' }}>SIZE</span>
              {([['all', 'All'], ['large', 'Large'], ['mid', 'Mid'], ['small', 'Small'], ['micro', 'Micro']] as const).map(([k, lbl]) => {
                const cnt = k === 'all' ? sortedRows.length : sortedRows.filter(r => normCapBucket(sizeFor(r, health)) === k).length;
                const active = capFilter === k;
                const col = CAP_COLORS[k] || '#8BA3C1';
                return (
                  <button type="button" key={k} aria-pressed={active} onClick={() => setCapFilter(k)} style={{
                    padding: '5px 11px', borderRadius: 7, cursor: 'pointer', fontSize: 11.5, fontWeight: 700,
                    border: `1px solid ${active ? col : 'var(--mc-border-2)'}`, background: active ? `${col}22` : 'transparent', color: active ? col : 'var(--mc-text-3)',
                  }}>{lbl} <span style={{ opacity: 0.7, fontFamily: 'ui-monospace, monospace', fontSize: 10 }}>{cnt}</span></button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {viewTab==='holdings'&&tierFilter&&<div style={{marginBottom:8}}>
        <button type="button" onClick={()=>setTierFilter('')}>Clear earnings filter · {tierFilter} ×</button> {gradeStatus}
      </div>}
      {!loading && portfolioLoaded && (viewTab==='holdings'||viewTab==='analytics') &&
        <PortfolioPriorities rows={sortedRows} health={health} failed={prices.isError}/>}
      {showHoldingContext && portfolioLoaded && <>
        {!loading && holdings.length>0 && <BookRisk key={viewTab} rows={sizedRows} expanded={viewTab==='analytics'}/>}
        {!loading && viewTab === 'holdings' && <NeedsALook rows={sortedRows} health={health} />}
        <details style={{marginBottom:12}}>
          <summary style={{cursor:'pointer',fontSize:13,fontWeight:700,padding:'8px 0'}}>Book totals, cash and benchmarks</summary>
          <PortfolioSummary rows={sortedRows} />
          {benchmarks}
          <button type="button" onClick={()=>setViewTab('tradebook')} style={{border:0,background:'transparent',color:'var(--mc-cyan)',cursor:'pointer'}}>Yearly returns and realised gains ↗</button>
        </details>
      </>}

      {/* PATCH 1100 — Analytics view */}
      {!loading && holdings.length > 0 && viewTab === 'fundamentals' && <FundamentalsAnalyzerPage scope="portfolio" />}
      {!loading && holdings.length > 0 && viewTab === 'earnings' && <PortfolioEarningsTab tickers={holdings.map(h => h.symbol)} />}
      {/* zzz1231 — upload Zerodha tradebooks: XIRR, returns vs Nifty Smallcap 100, holdings applied automatically, dividends, P&L */}
      {!loading && viewTab === 'tradebook' && (
        <TradebookTab onPortfolioAnalyticsActive={setTradebookPortfolioOpen} holdings={holdings} portfolioVersion={loading || syncIssue ? null : revisionRef.current} onApply={async (next, expectedVersion) => {
          if (loading || syncIssue) return null;
          return await syncToAPI(next as PortfolioHolding[], expectedVersion) ? revisionRef.current : null;
        }}
          portfolioAnalytics={holdings.length > 0 ? (<>{/* zzz1249 — the portfolio's own analytics, also inside the tradebook */}
            {benchmarks}
            <BookRisk rows={sizedRows}/>
            <PortfolioAnalytics grades={gradesQuery.data} gradeStatus={gradeStatus} rows={sizedRows} onSelectCap={(c) => { setCapFilter(c as any); setViewTab('holdings'); }} onSelectTier={(t) => { setTierFilter(t as any); setViewTab('holdings'); }} selectedTier={tierFilter} />
            <div style={{ marginTop: 16 }}><PortfolioRegimeExposure rows={sizedRows} /></div></>) : undefined} />
      )}
        {!loading && holdings.length > 0 && viewTab === 'analytics' && (
        <PortfolioAnalytics grades={gradesQuery.data} gradeStatus={gradeStatus} rows={sizedRows}
          onSelectCap={(c) => { setCapFilter(c as any); setViewTab('holdings'); }}
          onSelectTier={(t) => { setTierFilter(t as any); setViewTab('holdings'); }}
          selectedTier={tierFilter}
        />
      )}

      {/* PATCH 1103 — Regime exposure view */}
      {!loading && holdings.length > 0 && viewTab === 'regime' && (
        <PortfolioRegimeExposure rows={sizedRows} />
      )}

      {(syncIssue||hasRecoveryHistory||recovery)&&<div role="status" style={{padding:12,border:'1px solid var(--mc-border-2)',borderRadius:8,marginBottom:12}}>
        {syncIssue||'Previous local recovery copies are available.'}
        {recoveryNotPersisted&&<div role="alert">Browser recovery storage failed during this session. Export the retained local copy before leaving this page.</div>}
        {syncIssue&&<button type="button" onClick={()=>{if(!recoveryNotPersisted||window.confirm('Recovery storage failed. Reload only after exporting the retained local copy. Continue?'))window.location.reload()}}>Reload server portfolio</button>}
        {reviewServerCopy&&!recoveryNotPersisted&&<button type="button" onClick={()=>{if(revisionRef.current!==null){setReviewServerCopy(false);setSyncIssue('')}}}>Use reviewed server copy</button>}
        {hasRecoveryHistory&&<button type="button" onClick={()=>{try{const raw=localStorage.getItem(recoveryKey);if(!raw)throw Error('No recovery history');const blob=new Blob([raw],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='portfolio-recovery-history.json';a.click();URL.revokeObjectURL(url)}catch{toast.error('Recovery history is unavailable.')}}}>Export recovery history</button>}
        {recovery&&<button type="button" onClick={()=>{const blob=new Blob([JSON.stringify(recovery,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='portfolio-local-recovery.json';a.click();URL.revokeObjectURL(url)}}>Export retained local copy</button>}
      </div>}
      {/* ── Fetch error banner ──────────────────────────────────────── */}
      {wantsQuotes && fetchError && !loading && (
        <div style={{ backgroundColor: '#1A1212', border: '1px solid #7F1D1D', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: '#FCA5A5' }}>⚠ {fetchError}</span>
          <button onClick={fetchData} style={{ padding: '5px 12px', borderRadius: '5px', border: '1px solid #7F1D1D', backgroundColor: '#7F1D1D30', color: '#FCA5A5', cursor: 'pointer', fontSize: '11px', fontWeight: '700', flexShrink: 0 }}>
            ↻ Retry
          </button>
        </div>
      )}

      {/* ── Loading ─────────────────────────────────────────────────── */}
      {loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} style={{ height: '44px', backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', borderRadius: '10px', animation: 'pulse 2s cubic-bezier(0.4,0,0.6,1) infinite', display: 'flex', alignItems: 'center', padding: '0 16px', gap: '12px' }}>
              <div style={{ width: '60px', height: '14px', backgroundColor: 'var(--mc-border-2)', borderRadius: '4px' }} />
              <div style={{ flex: 1, height: '10px', backgroundColor: 'var(--mc-border-2)', borderRadius: '4px' }} />
              <div style={{ width: '50px', height: '14px', backgroundColor: 'var(--mc-border-2)', borderRadius: '4px' }} />
              <div style={{ width: '50px', height: '14px', backgroundColor: 'var(--mc-border-2)', borderRadius: '4px' }} />
            </div>
          ))}
        </div>
      )}

      {/* ── Table ───────────────────────────────────────────────────── */}
      {!loading && holdings.length > 0 && viewTab === 'holdings' && (
        <>
          <div style={{ marginBottom: '12px' }}>
            <p style={{ fontSize: '12px', color: 'var(--mc-text-3)', margin: 0 }}>
              {displayRows.length}{displayRows.length!==sortedRows.length ? ` of ${sortedRows.length}` : ''}{displayRows.length === 1 && capFilter === 'all' ? ' holding' : ' holdings'} · Last refreshed: {lastRefresh ? lastRefresh.toLocaleTimeString() : '—'}
            </p>
          </div>
          <TrendControl gate={gate} symbols={holdingsSymbols}/>
          {(gate.enabled||gate.stage.enabled)&&<p style={{fontSize:12,color:'var(--mc-text-3)'}}>Only the equity list is filtered. Cash funds and active edits stay visible. Totals and risk checks cover every holding. Clear all list filters to see every position.</p>}
          {phone ? <HoldingCards rows={visibleRows.map((r) => cardRow(r, health))} editing={editSymbol} onEdit={(k) => setEditSymbol(editSymbol === k ? null : k)} onRemove={handleRemove} busy={savingHolding}
            form={(k) => { const x = displayRows.find((r) => r.symbol === k); return x ? <EditHoldingRow row={x} colSpan={1} onSave={(patch) => handleSaveRow(x.symbol, patch)} onCancel={() => closeEdit(x.symbol)} /> : null; }} /> :
          <div style={{ overflowX: 'auto', border: '1px solid var(--mc-border-2)', borderRadius: '12px' }}>
            <table className="mc-sticky-first" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--mc-border-2)', backgroundColor: 'var(--mc-bg-1)' }}>
                  {[
                    { key: 'symbol' as SortField, label: 'SYMBOL', align: 'left' },
                    { key: 'company' as SortField, label: 'COMPANY', align: 'left' },
                    { key: 'sector' as SortField, label: 'SECTOR', align: 'left' },
                    { key: 'symbol' as SortField, label: 'SIZE', align: 'left', noSort: true },
                    { key: 'cmp' as SortField, label: 'CMP (₹)', align: 'right' },
                    { key: 'entryPrice' as SortField, label: 'AVG COST (₹)', align: 'right' },
                    { key: 'quantity' as SortField, label: 'QTY', align: 'right' },
                    { key: 'weight' as SortField, label: 'WEIGHT%', align: 'right' },
                    { key: 'investedValue' as SortField, label: 'INVESTED', align: 'right' },
                    { key: 'currentValue' as SortField, label: 'CURRENT', align: 'right' },
                    { key: 'pnlPercent' as SortField, label: 'P&L', align: 'right' },
                    { key: 'xirr' as SortField, label: 'OPEN XIRR', align: 'right' },
                    ...(scored ? [{ key: 'score' as SortField, label: 'SCORE', align: 'right' }] : []),
                    { key: 'symbol' as SortField, label: 'WEEKLY STAGE', align: 'left', noSort: true },
                    { key: 'symbol' as SortField, label: 'SELL RULE LINE', align: 'left', noSort: true },
                    { key: 'changePercent' as SortField, label: 'DAY P&L', align: 'right' },
                    { key: 'symbol' as SortField, label: 'EDIT', align: 'right', noSort: true },
                  ].map((col: { key: SortField; label: string; align: string; noSort?: boolean }, i) => (
                    // AUDIT_100 #8 — stable composite key on table headers.
                    <th key={`${col.key}|${col.label}|${i}`} scope="col"
                      tabIndex={col.noSort ? undefined : 0}
                      aria-sort={col.noSort ? undefined : sortField !== col.key ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending'}
                      onKeyDown={e => {
                        if (!col.noSort && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          handleSort(col.key);
                        }
                      }}
                      onClick={() => !col.noSort && handleSort(col.key)} style={{
                      padding: '10px 12px', textAlign: col.align as any, fontSize: '10px', fontWeight: '700',
                      color: 'var(--mc-text-3)', letterSpacing: '0.5px', cursor: col.noSort ? 'default' : 'pointer', whiteSpace: 'nowrap',
                      ...(col.label === 'EDIT' ? { position: 'sticky' as const, right: 0, zIndex: 2, backgroundColor: 'var(--mc-bg-1)' } : {}),
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: col.align === 'right' ? 'flex-end' : 'flex-start', gap: '4px' }}>
                        {col.label} {!col.noSort && <SortIcon field={col.key} />}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r, idx) => {
                  const read = readOf(health.reads, r.symbol), st = stageText(read), ln = isCashFund(r.symbol) ? { text: 'Cash fund', tone: 'none' as const } : lineText(read?.exit);
                  const pnlColor = r.pnl >= 0 ? '#10B981' : '#EF4444';
                  // BUG-03 fix: null/undefined changePercent should be neutral grey, not green/red
                  const hasQuote = r.cmp > 0 && r.dayKnown === true;
                  const dayColor = hasQuote ? (r.changePercent >= 0 ? '#10B981' : '#EF4444') : '#64748B';
                  /*
                   * PATCH 0965 BUG #1 — per-row STALE indicator.
                   * Quotes are fetched in one bulk request per refresh cycle,
                   * so per-row freshness is derived from the page-level
                   * lastRefresh stamp. If the row HAS a price but the last
                   * successful refresh was > 5 min ago, we annotate the
                   * CMP cell with a small "STALE" badge. Rows without a
                   * quote keep their existing "N/A" treatment.
                   */
                  const isStale = r.staleEOD || (r.cmp > 0 && lastRefresh && (Date.now() - lastRefresh.getTime()) > 5 * 60_000);
                  const row = (
                    <tr key={r.symbol} data-ticker={r.symbol} data-market="IN" style={{ borderBottom: idx < displayRows.length - 1 ? '1px solid var(--mc-bg-2)' : 'none', backgroundColor: idx % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.01)' }}>
                      <td onClick={() => openPassport(r.symbol)} title="Open Stock Passport" style={{ padding: '10px 12px', color: 'var(--mc-info)', fontWeight: '700', cursor: 'pointer' }}>{r.symbol}{!isCashFund(r.symbol)&&<div><AdrBadge ticker={holdingKey(r.symbol)} market="IN"/></div>}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--mc-text-0)', maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.company}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--mc-text-3)', fontSize: '11px', maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.sector}</td>
                      <td title={read?.mc ? `Market value ₹${Math.round(read.mc).toLocaleString('en-IN')} Cr` : 'Market value not known; label from the exchange list'} style={{ padding: '10px 12px' }}>{capBadge(sizeFor(r, health))}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--mc-text-0)', fontVariantNumeric: 'tabular-nums' }}>
                        {r.cmp > 0 ? (
                          <span title={[r.priceSource || 'India quote feed', r.quoteTime || 'Timestamp unavailable'].join(' · ')}>
                            ₹{r.cmp.toFixed(2)}
                            {/* PATCH 0965 BUG #1 — per-row STALE badge when last refresh > 5min ago. */}
                            {isStale && (
                              <span
                                title={r.staleEOD ? 'Last available close' : 'Last refresh over five minutes ago'}
                                style={{ marginLeft: 6, display: 'inline-block', padding: '1px 5px', borderRadius: 3, fontSize: 9, fontWeight: 700, backgroundColor: 'rgba(251,191,36,0.15)', color: 'var(--mc-warn)', letterSpacing: 0.4 }}
                              >STALE</span>
                            )}
                          </span>
                        ) : (
                          <span title="not available — no live price for this holding" style={{ display: 'inline-block', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: '600', backgroundColor: 'rgba(251,191,36,0.1)', color: 'var(--mc-warn)' }}>
                            —
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--mc-text-3)', fontVariantNumeric: 'tabular-nums' }}>
                        <EditableCell symbol={r.symbol} fieldLabel="Entry price" value={r.entryPrice} onSave={v => handleUpdateField(r.symbol, 'entryPrice', v)} />
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--mc-text-3)', fontVariantNumeric: 'tabular-nums' }}>
                        <EditableCell symbol={r.symbol} fieldLabel="Quantity" value={r.quantity} onSave={v => handleUpdateField(r.symbol, 'quantity', v)} type="qty" />
                      </td>
                      {/* PATCH 0455 TIER1-D — Rebalancing overlay. Read
                          Multibagger USA suggestedMaxPositionPct from LS;
                          if current weight > 2× recommended, flag the cell
                          red. Use 2x as 'overweight' threshold. */}
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {(() => {
                          const mv = read?.mc;
                          const recommendedMax = !mv || mv <= 0 ? undefined : mv < 500 ? 1 : mv < 2000 ? 2.5 : mv < 10000 ? 5 : mv < 50000 ? 8 : 15;
                          // zzz898: no price = no weight (left out of totals), never 0%
                          if (!isPricedRow(r)) return <span title="not available — no live price" style={{ color: 'var(--mc-text-4)' }}>—</span>;
                          if (recommendedMax === undefined) {
                            return <span style={{ color: 'var(--mc-text-3)' }}>{r.weight.toFixed(1)}%</span>;
                          }
                          const overweight = r.weight > recommendedMax * 2;
                          const warn = r.weight > recommendedMax && !overweight;
                          const color = overweight ? '#EF4444' : warn ? '#F59E0B' : '#10B981';
                          return (
                            <div title={`Recommended max ${recommendedMax}% (size limit by market value). You're at ${r.weight.toFixed(1)}%.`}
                              style={{ color }}>
                              {r.weight.toFixed(1)}%
                              <div style={{ fontSize: 9, color: 'var(--mc-text-4)', fontWeight: 600 }}>
                                {overweight ? `⚠ ${(r.weight / recommendedMax).toFixed(1)}× max` : warn ? `⚠ over ${recommendedMax}%` : `✓ ≤ ${recommendedMax}%`}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--mc-text-3)', fontVariantNumeric: 'tabular-nums' }}>
                        {fmt(r.investedValue)}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--mc-text-0)', fontVariantNumeric: 'tabular-nums' }}>
                        {r.cmp > 0 ? fmt(r.currentValue) : <span title="not available — no live price">—</span>}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        {r.cmp > 0 ? (
                          <div>
                            <span style={{ color: pnlColor, fontWeight: '600', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                              {r.pnl >= 0 ? '+' : '-'}{fmt(Math.abs(r.pnl))}
                            </span>
                            <div style={{ fontSize: '10px', color: pnlColor, fontVariantNumeric: 'tabular-nums' }}>
                              {fmtPct(r.pnlPercent)}
                            </div>
                          </div>
                        ) : <span title="not available — no live price">—</span>}
                      </td>
                      <td title={r.xirr == null ? 'Requires matching tradebook purchases held for at least 30 days' : 'Open FIFO lots through ' + comparison.data?.date}
                        style={{padding: '8px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums'}}>
                        {r.xirr == null ? '—' : fmtPct(r.xirr)}
                      </td>
                      {/* Score */}
                      {scored && <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        {r.score !== undefined ? (
                          <span style={{
                            display: 'inline-block', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: '600',
                            backgroundColor: r.score >= 70 ? 'rgba(16,185,129,0.1)' : r.score >= 40 ? 'rgba(251,191,36,0.1)' : 'rgba(100,116,139,0.1)',
                            color: r.score >= 70 ? 'var(--mc-bullish)' : r.score >= 40 ? 'var(--mc-warn)' : 'var(--mc-text-4)',
                            fontVariantNumeric: 'tabular-nums',
                          }}>
                            {r.score.toFixed(0)}
                          </span>
                        ) : '—'}
                      </td>}
                      <td title="Weekly stage from the stock screener, last completed week" style={{ padding: '10px 12px', whiteSpace: 'nowrap', color: TONE[st.tone] }}>{st.text}</td>
                      <td title="How far the last completed close is from the average your sell rule watches" style={{ padding: '10px 12px', whiteSpace: 'nowrap', color: TONE[ln.tone] }}>{ln.text}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        <span style={{
                          display: 'inline-block', padding: '3px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: '600',
                          backgroundColor: hasQuote
                            ? (r.changePercent >= 0 ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)')
                            : 'rgba(100,116,139,0.1)',
                          color: dayColor, fontVariantNumeric: 'tabular-nums',
                        }}
                        title={!hasQuote ? 'Day move unavailable' : undefined}>
                          {hasQuote ? fmtPct(r.changePercent) : '—'}
                        </span>
                        {hasQuote && <div style={{color: dayColor}}>{r.dayPnl < 0 ? '−' : '+'}{fmt(Math.abs(r.dayPnl))}</div>}
                      </td>
                      <td data-testid={`edit-cell-${r.symbol}`} style={{ padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap', position: 'sticky', right: 0, zIndex: 1, backgroundColor: 'var(--mc-bg-0, var(--mc-bg-1))', boxShadow: '-6px 0 8px -6px rgba(0,0,0,0.25)' }}>
                        {/* zzz838: a visible, labelled Edit button on EVERY holding (was a dim icon-only button that sat off-screen on a wide table). Sticky at the right edge so it is always reachable. */}
                        <button type="button" id={`edit-holding-${r.symbol}`} data-testid={`edit-btn-${r.symbol}`} disabled={savingHolding} aria-expanded={editSymbol === r.symbol} onClick={() => setEditSymbol(editSymbol === r.symbol ? null : r.symbol)}
                          title={`Edit ${r.symbol} — entry price, quantity, notes`}
                          aria-label={`Edit ${r.symbol}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: editSymbol === r.symbol ? 'rgba(34,211,238,0.15)' : 'transparent', border: '1px solid var(--mc-info)', color: 'var(--mc-info)', cursor: 'pointer', padding: '3px 9px', borderRadius: 6, fontSize: 11, fontWeight: 800, marginRight: 6 }}>
                          <Edit3 style={{ width: '12px', height: '12px' }} />Edit
                        </button>
                        <button type="button" data-testid={`remove-btn-${r.symbol}`} disabled={savingHolding} onClick={() => handleRemove(r.symbol)} title="Remove from portfolio" aria-label={`Remove ${r.symbol}`}
                          style={{ background: 'none', border: '1px solid var(--mc-border-2)', color: 'var(--mc-text-3)', cursor: 'pointer', padding: '3px 6px', borderRadius: 6 }}>
                          <Trash2 style={{ width: '13px', height: '13px' }} />
                        </button>
                      </td>
                    </tr>
                  );
                  return editSymbol === r.symbol
                    ? (<React.Fragment key={r.symbol}>{row}<EditHoldingRow row={r} colSpan={scored ? 17 : 16} onSave={(patch) => handleSaveRow(r.symbol, patch)} onCancel={() => closeEdit(r.symbol)} /></React.Fragment>)
                    : row;
                })}
              </tbody>
            </table>
          </div>}
          {visibleRows.length < displayRows.length && <div style={{margin: '12px 0'}}>
            Showing {visibleRows.length} of {displayRows.length} · <button type="button" onClick={() => setLimit(n => n + 100)}>Show next {Math.min(100, displayRows.length - visibleRows.length)}</button>
          </div>}
          <details style={{ marginTop: 10 }}><summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--mc-text-3)' }}>Copy or download the tickers</summary>
            <div style={{ marginTop: 8 }}><TickerExportToolbar tickers={displayRows.map((r) => r.symbol)} /></div></details>
        </>
      )}

      {/* ── Empty State ─────────────────────────────────────────────── */}
      {!loading && holdings.length === 0 && (
        <div style={{ textAlign: 'center', padding: '60px 20px' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>💼</div>
          <h2 style={{ fontSize: '18px', fontWeight: '700', color: 'var(--mc-text-0)', margin: '0 0 8px' }}>Your portfolio is empty</h2>
          <p style={{ fontSize: '14px', color: 'var(--mc-text-3)', margin: '0 0 24px' }}>Add your holdings with entry price and quantity to track P&L in real-time.</p>
          <button onClick={() => setShowAdd(true)} style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            backgroundColor: 'var(--mc-bullish)', border: 'none', borderRadius: '10px',
            padding: '12px 24px', color: 'white', cursor: 'pointer', fontSize: '14px', fontWeight: '600',
          }}>
            <Plus style={{ width: '16px', height: '16px' }} /> Add Your First Holding
          </button>
        </div>
      )}

      {/* ── Sync Info ───────────────────────────────────────────────── */}
      {holdings.length > 0 && (
        <div style={{ marginTop: '24px', padding: '16px', backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', borderRadius: '10px', textAlign: 'center' }}>
          <p style={{ fontSize: '12px', color: 'var(--mc-text-3)', margin: 0 }}>
            💼 Portfolio synced to your account · Entry price & quantity are editable inline (click to edit)
          </p>
        </div>
      )}

      <style>{`@keyframes pulse { 0%, 100% { opacity: 0.5; } 50% { opacity: 1; } }`}</style>
    </div>
  );
}

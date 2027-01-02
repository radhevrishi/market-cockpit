'use client';

import { useKept } from '@/lib/use-kept';
import WatchCleanup from '@/components/autopilot/WatchCleanup';
import ResultsBoard from '@/components/results/ResultsBoard';
import { syncBench } from '@/lib/bench-sync';
import { PriceRead } from './PriceRead';
import { pollWhenVisible } from '@/lib/client-fetch';
import { fetchBenchShared } from '@/lib/bench-client';
import { resolveFyYear } from '@/lib/calendar-dates';   // zzz897 — two-digit FY → nearest century (was `yy < 50 ? 20yy : 19yy`, wrong from 2050)
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation'; // PATCH 0914 — read ?tab=conviction
import { RefreshCw, Award } from 'lucide-react';
import toast from 'react-hot-toast';
import TickerSearch, { type TickerSuggestion } from '@/components/TickerSearch';
import { canonicalTicker } from '@/lib/ticker-normalize'; // PATCH 0721
import { quoteNumbers } from '@/lib/watchlist-export';
import { CHAT_ID } from '@/lib/config';
import { findInList, buildMembershipIndex, membershipsFor, isBulkQuery } from '@/lib/watchlist-find'; // zzz972
import { CHART_WATCHLISTS_KEY, type WlItem } from '@/lib/chart-watchlist'; // zzz972 — read-only: which chart lists hold a company
import { getConvictionTickers, getConvictionList, removeConviction, syncFromEarningsOps, getBenchSince, setBenchSince, clearConvictionBeats, replaceConvictionFields, readConvictionBeats, type ConvictionEntry } from '@/lib/conviction-beats';
// zzz811 — the Conviction Beats filter lives in one module, shared with Portfolio Catalysts.
import { mergeCbEntries, serverBenchToCbEntries } from '@/lib/conviction-filter-india';
// zzz827 — words not numbers, EO growth text, the hidden-names report, the stale-tier re-sync, the PC snapshot.
import { cbServerReconcile } from '@/lib/india-cb-view';
// zzz823 — the SAME selection Portfolio Catalysts makes (book overlap + bench), and the saved-holdings book.

// zzz811 — resolveSector / NSE_SECTOR_MAP moved to lib/conviction-filter-india.ts.
import FundamentalsAnalyzerPage from '../fundamentals/page';
import PortfolioEarningsTab from './PortfolioEarningsTab'; // zzz283
import DecayWatch from '@/components/DecayWatch'; // zzz525 — 🪪 passport from bench rows // zzz514
// PATCH 0557 — BUG-AUDIT-2: backend-degraded banner.
import DegradedBanner from '@/components/DegradedBanner';
import { ConvictionBeatsPanel } from './ConvictionBeatsPanel';
import { ConvictionAnalytics } from '@/components/conviction-analytics/ConvictionAnalytics';
import { EIEliteTab } from './EIEliteTab';
import { SummaryBar, WatchlistTable, EmptyState, WatchlistExportControl, SaveStatusStrip } from './components';
import { buildWatchlistExport, type ExportScope } from '@/lib/watchlist-export';
import { writeReviewQueue } from '@/lib/screener/workflow';
import { STANDALONE_WATCHLIST_ID, chartReviewUrl, watchlistReviewItems } from '@/lib/watchlist-chart-handoff';
import { setStoredTickers, getStoredTickers, fetchStockQuotes, fetchIndividualQuotes, fetchQualifiedQuotes } from './helpers';
import { type StockQuote, type SortField, type SortOrder, type WatchlistItem } from './types';
import { useWorkspaceLight, workspaceThemeClass } from '@/lib/workspace-theme';
import WorkspaceThemeToggle from '@/components/WorkspaceThemeToggle';
import { WLP_CSS } from './watchlists-css';
// zzz1044c — save logic for this list (F08 empty list is the truth, F09 checked flag saves, F10 one write at a time).
import { decideInitialWatchlist, WatchlistMutationQueue, FlagSync, flagView, EMPTY_LIST_SNAPSHOT, type ListSyncSnapshot, type FlagState, type WatchlistReadResult } from '@/lib/watchlist-sync';
import { postWatchlistList, postWatchlistFlag, describeListOp } from './watchlist-save';
// zzz1045d — list source + compare with chart lists, quote time vs last refreshed, no-quote names, changes since review
import { standaloneSource } from '@/lib/watchlist-compare';
import { indexAverages, pctFrom, screenerKey, type AvgRow } from '@/lib/watchlist-averages';
import { quoteTimeOf, quoteTimeSummary, unresolvedSymbols, tradedValue, acknowledgePrices, reviewedMoves, REVIEW_KEY, loadReview, saveReview, DEFAULT_REVIEW_THRESHOLD, type ReviewSnapshot } from '@/lib/watchlist-review';
import { ComparePanel } from './ComparePanel';
import { checkListSymbol, parseListSymbol, resolveListQuote } from '@/lib/instrument-id';
import { alreadyOnList, resolveManualWatchlistAdd, watchlistSymbol } from './manual-add';
import { fmtClock } from './components';
import nextDynamic from 'next/dynamic';
import { chartListOptions } from '@/lib/alerts/chart-lists';
// zzz1054 — "Create alert on My Watchlist" (dialog loaded only when opened)
const ScanWatchlist = nextDynamic(() => import('@/components/charts/ScanWatchlist'), { ssr: false, loading: () => <p role="status">Loading screens…</p> });
const CreateAlertDialog = nextDynamic(() => import('@/components/alerts/CreateAlertDialog'), { ssr: false });

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function WatchlistsPage() {
  const [wlLight, toggleWlLight] = useWorkspaceLight(true);   // zzz954: shared white / dark choice (white by default)
  // zzz1044c (F10) — the list lives in one save queue: what you see = last saved list + changes still saving.
  const [listSync, setListSync] = useState<ListSyncSnapshot>(EMPTY_LIST_SNAPSHOT);
  const [listQueue] = useState(() => new WatchlistMutationQueue({
    send: postWatchlistList,
    onChange: (snap) => { setListSync(snap); setStoredTickers(snap.tickers); },
    onFailed: (ops, error) => toast.error(`${ops.map(describeListOp).join(', ')} — not saved (${error}), undone`),
  }));
  const tickers = listSync.tickers;
  // zzz1045d — where the list on screen was read from (server, or this browser's copy when the read failed) and when
  const [listOrigin, setListOrigin] = useState<{ readFrom: 'server' | 'browser-copy' | null; reason: string | null; readAt: number | null }>({ readFrom: null, reason: null, readAt: null });
  const [compareOpen, setCompareOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);   // zzz1054
  const [review, setReview] = useState<ReviewSnapshot | null>(null);
  const [historyOpen,setHistoryOpen] = useState(false);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [reviewPct, setReviewPct] = useState<number>(DEFAULT_REVIEW_THRESHOLD);
  useEffect(() => {   // browser storage is read after mount (no SSR mismatch)
    const t = setTimeout(() => { const r = loadReview(); if (r) setReview(r); }, 0);
    const reconcile = (e:StorageEvent) => {if (e.key===REVIEW_KEY || e.key===null) setReview(loadReview());};
    window.addEventListener('storage',reconcile);
    return () => {clearTimeout(t); window.removeEventListener('storage',reconcile);};
  }, []);
  const [quotes, setQuotes] = useState<StockQuote[]>([]);
  const quoteRequest = useRef(0);
  const [quotePending, setLoading] = useState(true);
  const loading = !listOrigin.readFrom || (tickers.length > 0 && quotePending);
  const [addIssue, setAddIssue] = useState('');
  const [findQuery, setFindQuery] = useState(''); // zzz972 — the search box also narrows the rows already in the list
  const [sortField, setSortField] = useKept<SortField>('mc:kept:watchlists:sortField', 'ticker');
  const [sortOrder, setSortOrder] = useKept<SortOrder>('mc:kept:watchlists:sortOrder', 'asc');
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [refreshing, setIsRefreshing] = useState(false);
  const isRefreshing = refreshing && tickers.length > 0;
  // zzz1044c (F09) — flags: next value worked out outside React's updater, the server's answer checked.
  const [flagState, setFlagState] = useState<FlagState>({});
  const [flagSync] = useState(() => new FlagSync({
    send: postWatchlistFlag,
    onChange: setFlagState,
    onFailed: (t) => toast.error(`${t} flag not saved — click ⚠ to retry`),
  }));

  // PATCH 0186 — Tab switcher: 'main' (existing user watchlist) vs 'conviction'
  // (auto-populated from Earnings Ops BLOCKBUSTER + STRONG cards).
  // PATCH 0914 — Honor ?tab=conviction in the URL so the Home Quick Access
  // chip "🏆 Conviction Beats" lands on the bench tab directly instead of
  // dropping users on the Main watchlist tab. User feedback: "even when
  // selecting conviction betas short cut its going to watchlist only why".
  const searchParams = useSearchParams();
  const router = useRouter();
  const requestedTab=searchParams?.get('tab');
  const activeTab = requestedTab==='conviction'||requestedTab==='cb-analytics'||requestedTab==='ei-elite'||
    requestedTab==='portfolio-earnings'||requestedTab==='fundamentals'?requestedTab:'main';
  const scans = activeTab === 'main' && searchParams?.get('source') === 'scans';
  const personal = activeTab === 'main' && !scans;
  function setActiveTab(tab:typeof activeTab) {
    if (activeTab!==tab) router.push('/watchlists?tab='+tab,{scroll:false});
  }
  const [benchIssue,setBenchIssue]=useState(false);
  const [quoteIssue,setQuoteIssue]=useState(false);
  const [benchTick,setBenchTick]=useState(0);
  const [avgTick,setAvgTick]=useState(0);
  // PATCH 0874 — Init to empty array instead of reading LS in lazy-init.
  // The lazy-init reads localStorage which is unavailable during SSR,
  // returning [] on the server but the user's actual list on the client →
  // hydration mismatch on the conviction count and chip rail. The
  // existing useEffect below already hydrates from LS on mount.
  const [convictionEntries, setConvictionEntries] = useState<ConvictionEntry[]>([]);
  // zzz426 — hold the SERVER bench in state and merge it at render time so the
  // tab ALWAYS shows every server-confirmed BLOCKBUSTER/STRONG (e.g. RUBICON),
  // regardless of local scan history, prune bin, or sync quirks. The cron-
  // maintained 60-day server bench is authoritative for membership.
  const [serverBench, setServerBench] = useState<ConvictionEntry[]>([]);
  const [benchSince, setBenchSinceState] = useState<string | null>(null);   // zzz867
  const [rebuilding, setRebuilding] = useState(false);
  useEffect(() => {
    const r = () => setBenchSinceState(getBenchSince());
    r(); window.addEventListener('conviction-beats:updated', r); window.addEventListener('storage', r);
    return () => { window.removeEventListener('conviction-beats:updated', r); window.removeEventListener('storage', r); };
  }, []);
  const sinceOk = useCallback((e: any) => !benchSince || String(e?.filing_date || '') >= benchSince, [benchSince]);
  const isoDaysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
  useEffect(() => {
    let cancelled = false;
    let reading=false;
    const update=async () => {
      if(reading||cancelled)return;
      reading=true;
      try {
        const j: any = await fetchBenchShared();   // zzz1343 — one shared read
        if (cancelled) return;
        if (!Array.isArray(j?.entries)) { setBenchIssue(true);return; }
        setBenchIssue(j.stale===true);
        const ents: any[] = j.entries;
        if (cancelled) return;
        // zzz811 — same mapping Portfolio Catalysts uses (lib/conviction-filter-india).
        const mapped: ConvictionEntry[] = serverBenchToCbEntries(ents);
        if (!cancelled) setServerBench(mapped);
        // zzz879 — grey (never delete) this browser's names the server no longer lists; only when the server sent a real list
        if (!cancelled && !j.stale && mapped.length >= 20) {
          try {
            const local = Object.entries(readConvictionBeats()).filter(([k]) => !k.includes('@')).map(([, v]) => v);
            const patches = cbServerReconcile(local, mapped.map((m) => m.ticker));
            if (patches.length) replaceConvictionFields(patches);
          } catch {}
        }
      } catch { if(!cancelled)setBenchIssue(true); }
      finally { reading=false; }
    };
    void update();
    const stop=pollWhenVisible(()=>void update(),300_000);
    const resume=()=>{if(!document.hidden)void update();};
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    return () => { cancelled = true; stop(); document.removeEventListener('visibilitychange',resume); window.removeEventListener('online',resume); };
  }, [activeTab,benchTick]);
  // Re-read on mount + listen for cross-tab updates
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const refresh = () => setConvictionEntries(getConvictionList());
    const timer = setTimeout(refresh, 0);
    window.addEventListener('conviction-beats:updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('conviction-beats:updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  // zzz305 — Auto-populate CB bench from recent server graded data.
  // Bug: syncFromEarningsOps only fired when user visited /earnings-opportunities
  // for a specific date. New BLOCKBUSTER/STRONG entries for dates the user
  // never visited never landed. Fix: on /watchlists mount + every 10min,
  // pull last 14 days of graded data and sync any BB/ST. Dedupe logic in
  // syncFromEarningsOps handles same-filing upserts safely.
  const scanRef = useRef<null | (() => Promise<void>)>(null);
  const scannedDaysRef = useRef<Set<string>>(new Set());   // zzz883: past days already read in this visit
  useEffect(() => {
    let cancelled = false;
    const scan = async () => {
      const today = new Date();
      const dates: string[] = [];
      const sinceDay = getBenchSince();   // zzz867: no point reading days before the bench start date
      const span = sinceDay ? Math.min(45, Math.max(1, Math.ceil((today.getTime() - Date.parse(sinceDay + 'T00:00:00Z')) / 86400_000) + 1)) : 45;
      for (let i = 0; i < span; i++) {  // zzz421 — was 14; scan the full season so older BLOCKBUSTER/STRONG (RUBICON etc.) auto-populate
        const d = new Date(today.getTime() - i * 86400_000);
        dates.push(d.toISOString().slice(0, 10));
      }
      const entries: Array<any> = [];
      // zzz883 speed: a finished day never changes, so each past day is read once per visit (was every 10 minutes, one by one);
      // the last 2 days are re-read; reads go 6 at a time; nothing runs while the tab is hidden. The server bench (/api/v1/bench,
      // merged below) stays the complete record.
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const recent = new Set(dates.slice(0, 2));
      const todo = dates.filter((d) => recent.has(d) || !scannedDaysRef.current.has(d));
      const payloads: Array<{ dstr: string; j: any }> = [];
      for (let i = 0; i < todo.length; i += 6) {
        if (cancelled) return;
        const got = await Promise.all(todo.slice(i, i + 6).map(async (dstr) => {
          try { const r = await fetch('/api/v1/earnings/graded?date=' + dstr); if (!r.ok) return null; return { dstr, j: await r.json() }; } catch { return null; }
        }));
        for (const g of got) if (g) { payloads.push(g); scannedDaysRef.current.add(g.dstr); }
      }
      for (const { j } of payloads) {
        if (cancelled) return;
        try {
          for (const tier of ['BLOCKBUSTER', 'STRONG'] as const) {
            for (const c of (j?.by_tier?.[tier] || [])) {
              let qParsed: 'Q1' | 'Q2' | 'Q3' | 'Q4' | undefined;
              let fyParsed: number | undefined;
              if (typeof c.quarter === 'string') {
                const qm = c.quarter.match(/Q([1-4])/i);
                if (qm) qParsed = ('Q' + qm[1]) as any;
                const fm = c.quarter.match(/FY\s?(\d{2})/i);
                if (fm) { const yy = parseInt(fm[1], 10); fyParsed = resolveFyYear(yy); }
              }
              entries.push({
                ticker: c.ticker, company: c.company, tier,
                composite_score: c.composite_score,
                sales_yoy_pct: c.sales_yoy_pct, net_profit_yoy_pct: c.net_profit_yoy_pct, eps_yoy_pct: c.eps_yoy_pct,
                filing_date: c.filing_date, sector: c.sector, market_cap_bucket: c.market_cap_bucket,
                market_cap_cr: (c as any).market_cap_cr ?? null,
                source_url: c.filing_url,
                ...(qParsed ? { quarter: qParsed } : {}),
                ...(fyParsed ? { fiscal_year: fyParsed } : {}),
                d1_pct: typeof (c as any).d1_pct === 'number' ? (c as any).d1_pct : null,
                gap_pct: typeof (c as any).gap_pct === 'number' ? (c as any).gap_pct : null,
                pead_score: typeof (c as any).pead_score === 'number' ? (c as any).pead_score : null,
                is_elite: (c as any).is_elite === true,
                multibagger_setup: (c as any).multibagger_setup === true,
                opm_pct: typeof (c as any).opm_pct === 'number' ? (c as any).opm_pct : null,
                opm_prev_pct: typeof (c as any).opm_prev_pct === 'number' ? (c as any).opm_prev_pct : null,
                pe: typeof (c as any).pe === 'number' ? (c as any).pe : null,
                cfo_to_pat_ratio: typeof (c as any).cfo_to_pat_ratio === 'number' ? (c as any).cfo_to_pat_ratio : null, // zzz304
                // QUALITY × INFLECTION — the second axis. Carried through this
                // mapper too, otherwise a bench row refreshed by THIS scan would
                // lose the quadrant the graded route just computed for it.
                quality_score: typeof (c as any).quality_score === 'number' ? (c as any).quality_score : null,
                inflection_score: typeof (c as any).inflection_score === 'number' ? (c as any).inflection_score : null,
                quadrant: typeof (c as any).quadrant === 'string' ? (c as any).quadrant : null,
              });
            }
          }
        } catch {}
      }
      if (cancelled || entries.length === 0) return;
      try { syncFromEarningsOps(entries); } catch {}
    };
    scanRef.current = scan;   // zzz1455: only the "Rebuild" button walks the days now; the list itself follows the server (lib/bench-sync)
    void syncBench('IN', true);
    return () => { cancelled = true; scanRef.current = null; };
  }, []);

  // zzz1410 — one merged list for the tab, its analytics and the decay watch; the names before the start date are kept apart so the tab can say what it hides
  const cbMerged = useMemo(() => mergeCbEntries(convictionEntries, serverBench), [convictionEntries, serverBench]);
  const cbShown = useMemo(() => cbMerged.filter(sinceOk), [cbMerged, sinceOk]);
  const cbOlder = useMemo(() => (benchSince ? cbMerged.filter((e) => !sinceOk(e) && !String(e.ticker || '').includes('@')) : []), [cbMerged, sinceOk, benchSince]);
  const convictionCount = (() => {
    const set = new Set<string>();
    for (const e of convictionEntries) { if (!sinceOk(e)) continue; const t = String(e.ticker || '').toUpperCase(); if (t) set.add(t); }
    for (const e of serverBench) { if (!sinceOk(e)) continue; const t = String(e.ticker || '').toUpperCase(); if (t) set.add(t); }
    return set.size;
  })();  // zzz426 — count includes server-bench members

  // Flag cycle: ⚪ → 🟢 → 🟠 → 🔴 → ⚪
  // zzz1044c (F09) — was: next flag written to a variable inside a setState updater (React does not promise it ran
  // before the request was built), response.ok ignored, errors swallowed. Now FlagSync works the next flag out from
  // the visible one, saves one at a time per company, and on failure puts the last saved flag back and marks the row.
  const handleToggleFlag = useCallback((ticker: string) => { flagSync.click(ticker); }, [flagSync]);
  const handleRetryFlag = useCallback((ticker: string) => { flagSync.retry(ticker); }, [flagSync]);

  // Initialize tickers from API first, fallback to localStorage
  // zzz1044c (F08) — a successful empty list is the truth (a deliberate clear stays cleared). This browser's copy is
  // used only when the read failed (network / HTTP error / unreadable / wrong shape) or the server has no record.
  useEffect(() => {
    const initTickers = async () => {
      let read: WatchlistReadResult;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 25_000); // PATCH 1037
      try {
        const res = await fetch(`/api/watchlist?chatId=${CHAT_ID}`, { signal: ctl.signal, cache: 'no-store' });
        let body: unknown = undefined; let parseFailed = false;
        try { body = await res.json(); } catch { parseFailed = true; }
        read = { kind: 'response', ok: res.ok, status: res.status, body, parseFailed };
      } catch (error) {
        read = { kind: 'error', error };
      } finally { clearTimeout(timer); }
      const decision = decideInitialWatchlist(read);
      if (decision.use === 'remote') {
        listQueue.reset(decision.tickers);
        flagSync.loadServer(decision.flags);
        setListOrigin({ readFrom: 'server', reason: null, readAt: Date.now() });
        return;
      }
      if (decision.reason !== 'no-record') console.warn(`[Watchlist] shared list not read (${decision.reason}) — showing this browser's copy`);
      listQueue.reset(getStoredTickers());
      setListOrigin({ readFrom: 'browser-copy', reason: decision.reason, readAt: Date.now() });
    };

    initTickers();
  }, [listQueue, flagSync]);

  // Fetch quotes — bulk first, then individual for missing tickers
  const fetchData = useCallback(async () => {
    const request = ++quoteRequest.current;
    setIsRefreshing(true);
    try {
      // AUDIT_100 #3 — fetch BOTH markets in parallel so US holdings
      // (NVDA / TSM / RKLB etc.) get live quotes alongside Indian names.
      const [india, us] = await Promise.all([
        fetchStockQuotes('india'),
        fetchStockQuotes('us'),
      ]);
      if (request !== quoteRequest.current) return;
      const bulkQuotes = [...india, ...us];

      // Step 2: Find tickers NOT in bulk response
      const bulkTickers = new Set(bulkQuotes.map(q => `${q.market || 'IN'}:${q.ticker}`));
      // zzz1076 (B01) — a "US:X" name is never sent to the NSE single-quote fallback; a bare name is missing only when
      // neither market has it
      const missingNse = new Set<string>();
      const qualified = new Set<string>();
      for (const ticker of tickers) {
        const i = parseListSymbol(ticker);
        if (i.x === 'BSE') qualified.add(`IN:BSE:${i.t}`);
        else if (i.m === 'US') {
          if (!bulkTickers.has(`US:${i.t}`)) qualified.add(`US:${i.t}`);
        } else if (!bulkTickers.has(`IN:${i.t}`) && (i.m === 'IN' || !bulkTickers.has(`US:${i.t}`))) {
          missingNse.add(i.t);
        }
      }
      // Show the first available prices without waiting for the slowest
      // exchange. On subsequent polls keep the previous supplemental rows
      // until their replacements arrive.
      if (bulkQuotes.length && (missingNse.size || qualified.size)) {
        setQuotes(current => current.length ? current : bulkQuotes);
        setLoading(false);
      }
      const [nse, other] = await Promise.all([fetchIndividualQuotes([...missingNse]), fetchQualifiedQuotes([...qualified])]);
      if (request !== quoteRequest.current) return;
      const combined=[...bulkQuotes,...nse,...other];
      setQuotes(combined);
      setQuoteIssue(!combined.length&&tickers.length>0);
      if(combined.length)setLastRefresh(new Date());
      setLoading(false);
    } catch (error) {
      if (request !== quoteRequest.current) return;
      setQuoteIssue(true);
      setQuotes([]);
      console.error('Error fetching quotes:', error);
      toast.error('Failed to fetch stock quotes');
      setLoading(false);
    } finally {
      if (request === quoteRequest.current) setIsRefreshing(false);
    }
  }, [tickers]);

  // The other tabs use their own sources. Do not fetch both entire markets
  // or launch single-symbol fallbacks while someone reads a call.
  useEffect(() => {
    if(!personal||!tickers.length)return;
    const requestId = quoteRequest;
    const stop=pollWhenVisible(()=>void fetchData(),60_000,{runImmediately:true,jitterMs:0});
    const online=()=>{if(!document.hidden)void fetchData();};
    window.addEventListener('online',online);
    return ()=>{++requestId.current;stop();window.removeEventListener('online',online);};
  }, [personal,tickers,fetchData]);


  // Build watchlist items — show ALL tickers, even without live quotes
  // PATCH 0690 — case-insensitive ticker lookup. Watchlist stored values
  // may be 'reliance' / 'NSE:RELIANCE' / 'RELIANCE'; the quotes API always
  // returns upper-case bare symbols. Normalize both sides before .find().
  // PATCH 0691 — Company column now resolves quote.company → quote.name →
  // ticker fallback; sector reads quote.sector with em-dash fallback. The
  // quotes API was updated in P0690 to return both `company` and `name`,
  // so older shapes still work via the chained fallback.
  const normalize = canonicalTicker; // PATCH 0721 — also strips .NS/.BO suffix now (was prefix-only)
  /*
   * PATCH 0965 BUG #7 — Volume + 52W High columns always rendered "—".
   *
   * Root cause: `fetchStockQuotes` (and `fetchIndividualQuotes`) correctly
   * pull `volume`, `week52High`, `week52Low`, `marketCap`, `peRatio`,
   * `avgVolume` from `/api/market/quotes` and tack them onto each
   * StockQuote. However the per-row `watchlistItems` mapping below only
   * forwarded a subset of fields (ticker, company, sector, price, change,
   * changePercent, dayHigh, dayLow, flag), DROPPING every optional
   * column. The WatchlistTable optional-column renderer then read
   * `(item as any)[c.id]` → undefined → '—' for all 70 stocks regardless
   * of how many times the user toggled the chooser. Fix: forward every
   * field the WatchlistItem type already declares.
   */
  // zzz1045 — the daily 50 / 200-day averages of the listed names (stock screener snapshot, a few KB per market)
  const [avgs, setAvgs] = useState<Record<string, AvgRow>>({});
  const avgKey = tickers.map(screenerKey).sort().join(',');
  useEffect(() => {
    if (!avgKey || !personal) return;
    let cancel=false, reading=false;
    const ctrl = new AbortController();
    const update=async ()=>{
      if(cancel||reading)return;
      reading=true;
      try{
        const list=Array.from(new Set(avgKey.split(',')));
        const next:Record<string,AvgRow>={};
        for(let i=0;i<list.length&&!cancel;i+=200){
          const group=list.slice(i,i+200).join(',');
          await Promise.all((['IN','US'] as const).map(async m=>{
            try{
              const response=await fetch(`/api/v1/stock-screener?market=${m}&tickers=${encodeURIComponent(group)}&view=averages`,{signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(15_000)])});
              const j=response.ok?await response.json():null;
              if(Array.isArray(j?.rows))for(const [k,v] of Object.entries(indexAverages(j.rows))) next[`${m}:${k}`]=v;
            }catch{/* leave missing averages blank */}
          }));
        }
        if(!cancel)setAvgs(next);
      }finally{reading=false;}
    };
    const stop=pollWhenVisible(()=>void update(),10*60_000,{runImmediately:true,jitterMs:0});
    return ()=>{cancel=true;stop();ctrl.abort();};
  }, [personal,avgKey,avgTick]);
  const watchlistItems = useMemo(() => {
    return tickers.map(ticker => {
      // zzz1076 (B01) — by instrument: "US:HAL" takes only the USA quote, "NSE:HAL" only the India one; a bare name quoted
      // in BOTH markets shows the India quote (as before) and is marked "market unclear"
      const res = resolveListQuote(ticker, quotes, normalize);
      const quote = res.quote;
      return {
        ticker,
        marketAmbiguous: res.ambiguous,
        exchange: quote?.exchange,
        company: quote?.company || (quote as any)?.name || ticker, // PATCH 0691
        sector: quote?.sector || '—', // PATCH 0691
        // zzz1000 (CW-01) — unknown numbers stay null ('—' on screen, blank in the export); a real 0% change stays 0
        ...quoteNumbers(quote),
        market: res.ambiguous ? quote?.market : (res.market ?? quote?.market),
        flag: flagView(flagState, ticker).flag || null,
        flagStatus: flagView(flagState, ticker).status,   // zzz1044c (F09) — saving / not saved
        flagFailed: flagView(flagState, ticker).failedFlag,
        // PATCH 0965 BUG #7 — forward optional columns from the quote so
        // the chooser actually surfaces them. Use `?? null` so a missing
        // value falls through to the "—" renderer rather than crashing.
        volume: (quote as any)?.volume ?? null,
        marketCap: (quote as any)?.marketCap ?? null,
        week52High: (quote as any)?.week52High ?? null,
        week52Low: (quote as any)?.week52Low ?? null,
        peRatio: (quote as any)?.peRatio ?? null,
        avgVolume: (quote as any)?.avgVolume ?? null,
        // zzz1045d — when the price is from; traded value = price × volume of the same quote
        quoteTime: quote?.quoteTime ?? null,
        priceSource: quote?.priceSource ?? null,
        staleEOD: quote?.staleEOD ?? null,
        tradedValue: tradedValue(quoteNumbers(quote).price, (quote as any)?.volume ?? null),
        ...(() => {
          const a = parseListSymbol(ticker).x === 'BSE' ? undefined : avgs[`${quote?.market === 'US' ? 'US' : 'IN'}:${screenerKey(ticker)}`];
          const p = quoteNumbers(quote).price;
          return { pct50: pctFrom(p, a?.sma50), pct200: pctFrom(p, a?.sma200) };
        })(),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickers, quotes, flagState, avgs]);

  // zzz1045d — "changes since last review": rows that moved by at least reviewPct % since "Mark reviewed"
  const quotedByTicker = useMemo(()=>new Map(watchlistItems.map(q=>[q.ticker,q])),[watchlistItems]);
  const reviewDiff = useMemo(() => reviewedMoves(watchlistItems, review, reviewPct), [watchlistItems, review, reviewPct]);
  const reviewedItems = useMemo(() => watchlistItems.map((it): WatchlistItem => {
    const c = reviewDiff.changed[it.ticker];
    return c ? { ...it, reviewPct: c.pct } : it;
  }), [watchlistItems, reviewDiff]);
  const reviewCount = Object.keys(reviewDiff.changed).length;
  const markReviewed = (ticker?:string) => {
    const latest=loadReview();
    const previous=latest && latest.at> (review?.at ?? 0) ? latest : review;
    const snap=acknowledgePrices(ticker ? watchlistItems.filter(i=>i.ticker===ticker) : watchlistItems,previous,Date.now());
    if (!snap) {toast.error('No new comparable prices. Check the market and quote times.');return;}
    setReview(snap);
    if (!ticker) setReviewOnly(false);
    const count=Object.values(snap.history??{}).filter(v=>v[0].at===snap.at).length;
    if (saveReview(snap)) toast.success('Reviewed '+count+' price'+(count===1?'':'s'));
    else toast.error('Reviewed for this visit only — this browser did not let the page save it');
  };
  const unresolved = useMemo(() => (quotes.length ? unresolvedSymbols(watchlistItems) : []), [quotes.length, watchlistItems]);
  const quoteSummary = useMemo(() => quoteTimeSummary(watchlistItems.map((i) => quoteTimeOf({ price: i.price, quoteTime: i.quoteTime, priceSource: i.priceSource, staleEOD: i.staleEOD }, fmtClock)), fmtClock), [watchlistItems]);
  // zzz1076 (B01) — the market a name was priced in; undefined when it is not known or quoted in both markets (never guessed)
  const marketOf = useCallback((t: string) => { const i = watchlistItems.find((x) => x.ticker === t); return i && !(i as any).marketAmbiguous ? i.market : undefined; }, [watchlistItems]);
  const sourceLine = standaloneSource({ ...listOrigin, savedAt: listSync.savedAt ?? null }, fmtClock);

  // Sort items
  const sortedItems = useMemo(() => {
    const sorted = [...reviewedItems];
    sorted.sort((a, b) => {
      let aVal: any = (a as any)[sortField];
      let bVal: any = (b as any)[sortField];

      // zzz378 — string branch keyed on aVal only could call bVal.toLowerCase() on a
      // non-string; and null/NaN numerics compared with </> ordered blank-metric rows
      // arbitrarily. Guard both: strings compared case-insensitively, nullish sunk to end.
      if (typeof aVal === 'string' || typeof bVal === 'string') {
        const as = (aVal ?? '').toString().toLowerCase();
        const bs = (bVal ?? '').toString().toLowerCase();
        if (as < bs) return sortOrder === 'asc' ? -1 : 1;
        if (as > bs) return sortOrder === 'asc' ? 1 : -1;
        return 0;
      }
      const an = (typeof aVal === 'number' && Number.isFinite(aVal)) ? aVal : (sortOrder === 'asc' ? Infinity : -Infinity);
      const bn = (typeof bVal === 'number' && Number.isFinite(bVal)) ? bVal : (sortOrder === 'asc' ? Infinity : -Infinity);
      if (an < bn) return sortOrder === 'asc' ? -1 : 1;
      if (an > bn) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

    return sorted;
  }, [reviewedItems, sortField, sortOrder]);

  const searchSuggestions = useMemo((): TickerSuggestion[] => quotes.map(q => ({
    ticker: q.ticker,
    company: q.company || q.ticker,
    sector: q.sector || '—',
    price: q.price ?? 0,
    changePercent: q.changePercent ?? 0,
    market: q.market ?? 'IN',
    exchange: q.exchange ?? (q.market === 'US' ? undefined : 'NSE'),
  })), [quotes]);

  const symbolForSuggestion = (suggestion: TickerSuggestion) => watchlistSymbol({
    ticker: suggestion.ticker,
    exchange: suggestion.exchange ?? (suggestion.market === 'US' ? 'US' : 'NSE'),
    market: suggestion.market === 'US' ? 'us' : 'india',
  });

  async function handleSearchSelect(raw: string, suggestion: TickerSuggestion | undefined, signal: AbortSignal) {
    setAddIssue('');
    if (!listOrigin.readFrom) {
      setAddIssue('The watchlist is still loading. Try again in a moment.');
      return false;
    }
    const result = suggestion
      ? { ok: true as const, symbols: [symbolForSuggestion(suggestion)] }
      : await resolveManualWatchlistAdd(raw, searchSuggestions.map(item => ({
        ticker: item.ticker,
        market: item.market === 'US' ? 'us' as const : 'india' as const,
        exchange: item.exchange ?? (item.market === 'US' ? 'US' : 'NSE'),
      })), signal);
    if (!result.ok) {
      setAddIssue(result.message);
      return false;
    }
    const current = listQueue.snapshot().tickers;
    const additions = result.symbols.map(checkListSymbol).filter(symbol => symbol.ok)
      .map(symbol => symbol.value).filter(symbol => !alreadyOnList(symbol, current));
    if (!additions.length) {
      setAddIssue('Those tickers are already on this watchlist.');
      return false;
    }
    signal.throwIfAborted();
    listQueue.enqueue('add', additions);
    return true;
  }

  // zzz972 — rows matching the search box (ticker or company); empty box = all rows.
  const findActive = findQuery.trim().length > 0 && !isBulkQuery(findQuery);
  const visibleItems = useMemo(() => {
    const found = findInList(sortedItems, findQuery);
    return reviewOnly ? found.filter((i) => i.reviewPct != null) : found;   // zzz1045d
  }, [sortedItems, findQuery, reviewOnly]);

  // zzz972 — which lists already hold a suggested company. Read-only, re-read from this browser while typing.
  const membershipIndex = useMemo(() => {
    const readJson = (key: string): unknown => {
      try { const r = window.localStorage.getItem(key); return r ? JSON.parse(r) : null; } catch { return null; }
    };
    if (typeof window === 'undefined' || !findActive) return buildMembershipIndex({});
    let conviction: string[] = [];
    try { conviction = [...getConvictionTickers(), ...convictionEntries.map((e) => String(e.ticker || '')), ...serverBench.map((e) => String(e.ticker || ''))]; } catch { conviction = []; }
    return buildMembershipIndex({
      watchlist: tickers,
      chartStore: readJson(CHART_WATCHLISTS_KEY),
      portfolio: readJson('mc_portfolio_holdings'),
      conviction,
    });
  }, [findActive, tickers, serverBench, convictionEntries]);   // built when a search starts; lists rarely change mid-typing
  const membershipFor = useCallback((t: string) => membershipsFor(membershipIndex, t), [membershipIndex]);

  // Handle remove ticker — with rollback on failure
  // zzz1044c (F10) — queued; a failed save puts back only this company, later changes stay.
  const handleRemoveTicker = useCallback((ticker: string) => {
    listQueue.enqueue('remove', [ticker]);
    toast.success(`${ticker} removed from watchlist`);
  }, [listQueue]);

  // Handle sort
  const handleSort = useCallback((field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  }, [sortField, sortOrder, setSortField, setSortOrder]);

  // zzz1000 (CW-04) — Export says which rows it writes: the filtered rows on screen, or the whole list. With a search on,
  // the default is the filtered rows; the whole list stays one explicit click away. A second sheet records the scope.
  const handleExportXLSX = useCallback(async (scope: ExportScope) => {
    const out = buildWatchlistExport(sortedItems, visibleItems, scope, { search: findActive ? findQuery : '', sortField, sortOrder, quotesAt: lastRefresh });
    if (out.count === 0) {
      toast.error('No rows to export');
      return;
    }
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(out.rows);   // null → empty cell (unknown is not zero)
    ws['!cols'] = [
      { wch: 4 }, { wch: 14 }, { wch: 28 }, { wch: 16 },
      { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Watchlist');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Field', 'Value'], ...out.info]), 'Export info');
    XLSX.writeFile(wb, `watchlist_${scope === 'filtered' ? 'filtered_' : ''}${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success(scope === 'filtered' ? `Exported ${out.count} of ${out.total} rows (filtered)` : `Exported all ${out.total} rows`);
  }, [sortedItems, visibleItems, findActive, findQuery, sortField, sortOrder, lastRefresh]);

  // zzz1000 (improvement 2) — open the rows on screen (search applied, table order) as a chart review queue
  const openInCharts = useCallback(() => {
    const items = watchlistReviewItems(visibleItems);
    if (!items.length) { toast.error('No rows to open'); return; }
    writeReviewQueue(findActive ? `My Watchlist · matching “${findQuery.trim()}”` : 'My Watchlist', items, '/watchlists', { source: 'watchlist', listId: STANDALONE_WATCHLIST_ID });
    router.push(chartReviewUrl(items[0]));
  }, [visibleItems, findActive, findQuery, router]);

  const canSaveScan = listOrigin.readFrom === 'server' || listOrigin.reason === 'no-record';
  const scanSymbol = (it: WlItem) => (it.m === 'US' ? 'US:' : it.x === 'BSE' ? 'BSE:' : 'NSE:') + it.t;
  function addScanned(it: WlItem) {
    const checked = checkListSymbol(scanSymbol(it));
    if (!checked.ok) { toast.error('This listing cannot be saved to My Watchlist.'); return; }
    if (!canSaveScan || alreadyOnList(checked.value, listQueue.snapshot().tickers)) return;
    listQueue.enqueue('add', [checked.value]);
  }
  function browseScans(first: WlItem, rows: WlItem[], selection: string[]) {
    const instruments = watchlistReviewItems(rows.map(it => ({ ticker: scanSymbol(it), market: it.m })));
    const [target] = watchlistReviewItems([{ ticker: scanSymbol(first), market: first.m }]);
    if (!target || !instruments.length) { toast.error('No rows to open'); return; }
    const back = '/watchlists?source=scans&screen=' + encodeURIComponent(selection.join(','));
    // The existing chart queue accepts 5,000 instruments. Even on broader
    // scans, the chart the user clicked must be inside the loaded window.
    const index = instruments.findIndex(it => it.symbol===target.symbol && it.exchange===target.exchange);
    const start = index < 5000 ? 0 : Math.min(index, instruments.length - 5000);
    if (!writeReviewQueue('Command Center screens', instruments.slice(start,start+5000), back, { source:'screener' })) {
      toast.error('Chart browsing needs session storage. Allow it and try again.');
      return;
    }
    if (instruments.length > 5000) toast('Charts opens 5,000 stocks at a time. Narrow the screen to review a smaller set.');
    router.push(chartReviewUrl(target));
  }

  // zzz1013 — one tab list, one accent: the active tab is ink with an accent underline (each tab used its own colour before)
  const tabs: Array<{ id: typeof activeTab; label: string; icon?: React.ReactNode; count?: number; hot?: boolean }> = [
    { id: 'main', label: scans ? 'Watchlist' : 'My Watchlist', count: scans ? undefined : tickers.length },
    { id: 'fundamentals', label: 'Fundamentals' },
    { id: 'conviction', label: 'Conviction Beats', icon: <Award style={{ width: 13, height: 13 }} />, count: convictionCount, hot: convictionCount > 0 },
    { id: 'cb-analytics', label: '📊 Conviction Analytics' },   // zzz1192
    { id: 'ei-elite', label: 'EI Elite' },
    { id: 'portfolio-earnings', label: 'Portfolio Earnings' },
  ];
  return (
    <div className={`wlp wlp-pad ${workspaceThemeClass(wlLight, true)}`} style={{ padding: '22px 24px', background: 'var(--mc-bg-0)', minHeight: '100%' }}>
    <style>{WLP_CSS}</style>
    <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
      {/* PATCH 0557 — backend-degraded banner. */}
      <DegradedBanner />
      {alertOpen && <CreateAlertDialog onClose={() => setAlertOpen(false)} initialTarget={{ kind: activeTab === 'conviction' ? 'cb-in' : 'watchlist' }} chartLists={chartListOptions()} />}
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <div className="wlp-head">
        <div>
          {activeTab !== 'conviction' && activeTab !== 'cb-analytics' && (<>
            <h1 className="wlp-title">Watchlist</h1>
            <p className="wlp-lede">Tracking universe, observation only, no P&amp;L</p>
            {personal && (
              <p className="wlp-src" data-testid="watchlist-source" data-source={sourceLine.kind} title={sourceLine.detail}>
                <b>My Watchlist</b> · {sourceLine.label}
              </p>
            )}
          </>)}
        </div>
        <div className="wlp-actions">
          <WorkspaceThemeToggle light={wlLight} onToggle={toggleWlLight} className="wlp-btn" />
          {!scans && <button type="button" className="wlp-btn" data-testid="watchlists-create-alert" onClick={() => setAlertOpen(true)} title="Price alert on My Watchlist (or another list / one ticker)">🔔 Create alert</button>}
          {personal && <button type="button" className="wlp-btn" onClick={() => {void fetchData();setAvgTick(t=>t+1);}} disabled={isRefreshing} title="Refresh data">
            <RefreshCw className={isRefreshing ? 'wlp-spin' : undefined} style={{ width: '14px', height: '14px' }} />
            Refresh
          </button>}
          {personal && (
            <WatchlistExportControl filterActive={findActive || reviewOnly} filteredCount={visibleItems.length} totalCount={sortedItems.length} onExport={handleExportXLSX} />
          )}
        </div>
      </div>

      {/* ── Tab switcher (PATCH 0186) ──────────────────────────────────────── */}
      <div className="wlp-tabs" role="tablist" aria-label="Watchlist views">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={activeTab === t.id} className="wlp-tab" onClick={() => setActiveTab(t.id)}>
            {t.icon}{t.label}
            {t.count != null && <span className={`wlp-count${t.hot && activeTab !== t.id ? ' hot' : ''}`}>{t.count}</span>}
          </button>
        ))}
      </div>

      {benchIssue && (activeTab==='conviction'||activeTab==='cb-analytics')&&<div role="alert">Could not update the earnings list. Previous names may be out of date. <button className="wlp-btn" type="button" onClick={()=>setBenchTick(t=>t+1)}>Retry list</button></div>}
      {personal && <div style={{display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom:14}}>
        <button type="button" className="wlp-btn accent" data-testid="watchlist-screens" onClick={() => router.push('/watchlists?source=scans',{scroll:false})}>★ Command Center screens</button>
        <span className="wlp-lede">Browse favourites separately or combine matches.</span>
      </div>}
      {/* Saved-list writes stay visible across personal and scanner views. */}
      {activeTab === 'main' && <SaveStatusStrip pending={listSync.pending} failed={listSync.failed} onRetry={(id) => listQueue.retry(id)} onDismiss={(id) => listQueue.dismiss(id)} />}
      {personal&&<PriceRead items={visibleItems} loading={loading||isRefreshing} failed={quoteIssue}/>}
      {personal && <WatchCleanup tickers={tickers} />}
      {scans ? <>
        <ScanWatchlist wide initial={searchParams?.get('screen') || undefined}
          onClose={() => router.push('/watchlists',{ scroll:false })} onPick={browseScans}
          onAdd={addScanned} canAdd={canSaveScan}
          isSaved={item => alreadyOnList(scanSymbol(item), listSync.confirmed)}
          isSaving={item => listSync.pending.some(op => op.kind==='add' && op.tickers.includes(scanSymbol(item)))} />
        {listOrigin.readFrom === 'browser-copy' && !canSaveScan && <p role="status">Saving is paused until My Watchlist reconnects. You can still browse these screens.</p>}
      </> : activeTab === 'cb-analytics' ? <ConvictionAnalytics market="IN" entries={cbShown} /> : activeTab === 'portfolio-earnings' ? <PortfolioEarningsTab watchlist tickers={tickers} /> : activeTab === 'ei-elite' ? <EIEliteTab /> : activeTab === 'fundamentals' ? <FundamentalsAnalyzerPage scope="watchlist" /> : activeTab === 'conviction' ? (
        <>
        <ResultsBoard market="IN" mode="conviction" cards={() => (<>
        <ConvictionBeatsPanel
          olderEntries={cbOlder}
          entries={cbShown /* zzz426 merge server bench — zzz811: shared with Portfolio Catalysts */}
          onRemove={(t) => { removeConviction(t); setConvictionEntries(getConvictionList()); }}
          /* PATCH zzz99 — bulk Clear All for Conviction Beats. Iterates the
             current list and removes each ticker via the same per-entry API
             so the storage layer, the 'conviction-beats:updated' event, and
             any cross-tab listeners all fire exactly as they do on × clicks.
             Snapshot ticker list first because removeConviction mutates the
             source the snapshot is derived from. */
          benchSince={benchSince}
          seasonBusy={rebuilding}
          onClearAll={() => {
            // zzz867: wipe the local bench AND set the start date to today, so the 45-day self-scan and the 60-day server bench cannot put old names back
            try { clearConvictionBeats(); } catch {}
            try { if (typeof window !== 'undefined') { window.localStorage.removeItem('mc:conviction-beats'); window.localStorage.removeItem('conviction-beats'); } } catch {}
            setBenchSince(isoDaysAgo(0));
            setConvictionEntries(getConvictionList());
          }}
          onRebuild={async (days: number) => {
            // zzz867: start a new earnings season: wipe, set the start date to N days ago, then read just those days again
            setRebuilding(true);
            try {
              try { clearConvictionBeats(); } catch {}
              setBenchSince(isoDaysAgo(days));
              setConvictionEntries(getConvictionList());
              await scanRef.current?.();
            } finally { setConvictionEntries(getConvictionList()); setRebuilding(false); }
          }}
          onShowAll={() => { setBenchSince(null); scanRef.current?.(); }}
        />
        <DecayWatch entries={cbShown} since={benchSince} />{/* zzz1455c: with the detailed cards; the new list has its own "Fading" group */}
        </>)} />
        </>
      ) : (
      <>
      {/* ── Add Ticker Search ──────────────────────────────────────────────── */}
      <div style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
          <TickerSearch
            onSelect={handleSearchSelect}
            quotes={searchSuggestions}
            isAdded={item => alreadyOnList(symbolForSuggestion(item), tickers)}
            inputLabel="Find or add watchlist stocks"
            invalid={!!addIssue}
            describedBy={addIssue ? 'watchlist-add-issue' : undefined}
            placeholder="Find in list or add: company name or ticker... (or paste bulk: INFY, TCS, RELIANCE)"
            allowBulk={true}
            clearOnSelect={true}
            onQueryChange={query => { setFindQuery(query); setAddIssue(''); }}
            dropdownLabel="Add to list"
            membershipFor={membershipFor}
          />
        </div>
      </div>

      {addIssue && <p id="watchlist-add-issue" role="alert" style={{ color: 'var(--mc-bearish)', fontSize: 13 }}>{addIssue}</p>}


      {/* ── Summary ───────────────────────────────────────────────────────── */}
      {tickers.length > 0 && <SummaryBar items={sortedItems} />}

      {/* zzz1045d — compare with the chart lists (preview; copies only on click) */}
      {compareOpen && (
        <ComparePanel tickers={tickers} marketOf={marketOf} onClose={() => setCompareOpen(false)}
          onAddToStandalone={(add) => {
            const have = new Set(listQueue.snapshot().tickers);
            const toAdd = add.filter((t) => !have.has(t));
            if (toAdd.length) { listQueue.enqueue('add', toAdd); setTimeout(() => fetchData(), 500); }
          }} />
      )}

      {/* ── Loading State ─────────────────────────────────────────────────── */}
      {loading && tickers.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} aria-busy="true" aria-label="Loading quotes">
          {[1, 2, 3, 4, 5].map(i => <div key={i} className="wlp-skel" />)}
        </div>
      )}

      {/* ── Table ─────────────────────────────────────────────────────────── */}
      {!loading && tickers.length > 0 && (
        <div>
          <div className="wlp-meta">
            <p style={{ margin: 0 }}>
              {findActive
                ? <><strong style={{ color: 'var(--mc-text-1)' }}>In this list ({visibleItems.length})</strong> matching “{findQuery.trim()}” · {sortedItems.length} stocks in all</>
                : <>{sortedItems.length} stocks</>}
              {' '}· <span title="When this page last read the quotes">Last refreshed: {lastRefresh ? lastRefresh.toLocaleTimeString() : '—'}</span>
              {' '}· <span title="When the quote source says the prices are from (can be older than the refresh)">{quoteSummary}</span>
            </p>
            <button type="button" className="wlp-btn" onClick={() => setCompareOpen((v) => !v)} aria-expanded={compareOpen}
              title="See which names are only here, only in a chart list, or in both. Nothing is copied until you click.">
              Compare with chart lists…
            </button>
            <button type="button" onClick={openInCharts} disabled={visibleItems.length === 0}
              title={`Open ${findActive ? `the ${visibleItems.length} matching rows` : `all ${visibleItems.length} rows`} on Charts, in this table's order; ↑ / ↓ on the chart step through them`}
              className="wlp-btn accent">
              Open {findActive ? `${visibleItems.length} shown` : 'this list'} in Charts ↗
            </button>
          </div>
          {/* zzz1045d — changes since last review */}
          <div className="wlp-review" role="group" aria-label="Changes since last review">
            <button type="button" className="wlp-btn" onClick={()=>markReviewed()} title="Review all available unambiguous prices, including filtered rows">Mark all reviewed</button>
            {review ? <span>Latest review {fmtClock(review.at)}</span> : <span>Not reviewed yet</span>}
            <label>
              <input type="checkbox" checked={reviewOnly} disabled={!review} onChange={(e) => setReviewOnly(e.target.checked)} />
              Only rows that moved ≥
            </label>
            <input type="number" min={0.5} max={100} step={0.5} value={reviewPct} aria-label="Move in percent since the review"
              onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) setReviewPct(v); }} />
            <span>% since review{review ? ` (${reviewCount})` : ''}</span>
            {review && reviewDiff.notReviewed.length > 0 && <span title={reviewDiff.notReviewed.join(', ')}>· {reviewDiff.notReviewed.length} without a comparable baseline</span>}
          </div>
          <details onToggle={e=>setHistoryOpen(e.currentTarget.open)} style={{marginBottom:12,fontSize:13,color:'var(--mc-text-2)'}}>
            <summary style={{cursor:'pointer'}}>Review individual prices and history · {visibleItems.length} shown</summary>
            <p>Prices as supplied. Check splits before interpreting moves. The latest five reviews per symbol stay in this browser. Ambiguous markets, missing quotes and older readings cannot trigger a change. Older saved prices without a market need a fresh review.</p>
            <div style={{maxHeight:320,overflowY:'auto'}}>
              {historyOpen && visibleItems.map(item=>{
                const q=quotedByTicker.get(item.ticker)!;
                const change=reviewDiff.changed[item.ticker], history=review?.history?.[item.ticker]??[];
                const unit=q.market==='IN'?'₹':q.market==='US'?'$':'';
                const time=quoteTimeOf(q,fmtClock);
                const valid=!!q.market && !q.marketAmbiguous && time.kind!=='none';
                const chart=watchlistReviewItems([q])[0];
                return <div key={q.ticker} style={{padding:'6px 0',borderTop:'1px solid var(--mc-border-2)',overflowWrap:'anywhere'}}>
                  <b>{q.ticker}</b> · {q.marketAmbiguous?'Specify market':q.market || 'Unknown market'} · {q.exchange}
                  {change && <strong> · {unit}{change.from} → {unit}{change.to} ({change.pct.toFixed(2)}%)</strong>}
                  {!change && <> · {q.price==null?'—':unit+q.price}</>}
                  {' · '}{q.priceSource || 'Source unavailable'} · {time.label}{q.staleEOD?' · closing quote':''}
                  <button type="button" className="wlp-btn" disabled={!valid} onClick={()=>markReviewed(q.ticker)}>Acknowledge {q.ticker}</button>
                  {valid && chart && <a href={chartReviewUrl(q.exchange==='BSE'?{...chart,exchange:'BSE'}:chart).split('&review=')[0]}>Chart</a>}
                  {history.length>0 && <details><summary>Reviewed {fmtClock(history[0].at)} · {history.length} saved prices</summary>
                    {history.map((h,i)=><div key={i}>{h.key} · {h.price} · {h.source} · quote {h.time==null?h.close?'last close':'time unavailable':fmtClock(h.time)} · reviewed {fmtClock(h.at)}</div>)}
                  </details>}
                </div>;
              })}
            </div>
          </details>
          {/* zzz1045d — names with no quote: listed for a manual check (old or demerged symbol?); never remapped */}
          {unresolved.length > 0 && (
            <p className="wlp-unres" role="note" data-testid="watchlist-unresolved">
              No quote for {unresolved.length} symbol{unresolved.length === 1 ? '' : 's'}: <b>{unresolved.join(', ')}</b>. Check each one by hand (an old or demerged symbol?). They are kept as typed and never swapped for another symbol.
            </p>
          )}
          {findActive && !reviewOnly && visibleItems.length === 0 && (
            <p style={{ fontSize: '13px', color: 'var(--mc-text-3)', margin: '0 0 12px' }}>
              Not in this list. Pick it from “Add to list” to add it.
            </p>
          )}
          {reviewOnly && visibleItems.length === 0 && (
            <p style={{ fontSize: '13px', color: 'var(--mc-text-3)', margin: '0 0 12px' }}>No comparable visible row moved {reviewPct}% or more since review.</p>
          )}
          {(visibleItems.length > 0 || !(findActive || reviewOnly)) && <WatchlistTable
            items={visibleItems}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onRemove={handleRemoveTicker}
            onToggleFlag={handleToggleFlag}
            onRetryFlag={handleRetryFlag}
          />}
        </div>
      )}

      {/* ── Empty State ───────────────────────────────────────────────────── */}
      {!loading && tickers.length === 0 && <EmptyState />}

      {/* ── Telegram Sync Info ────────────────────────────────────────────── */}
      {tickers.length > 0 && (
        <div className="wlp-note">
          Your watchlist syncs with <span style={{ fontWeight: 650, color: 'var(--mc-text-1)' }}>@mc_watchlist_pulse_bot</span> on Telegram.
        </div>
      )}
      </>
      )}

    </div>
    </div>
  );
}

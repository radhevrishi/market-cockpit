'use client';

// ═══════════════════════════════════════════════════════════════════════════
// US CONVICTION BEATS — the accumulating bench of US names that graded
// BLOCKBUSTER or STRONG. The US sibling of the Conviction Beats tab on
// /watchlists.
//
// It fills itself two ways:
//   1. Every visit to /us-earnings-opportunities syncs that payload onto the
//      bench (and demotes anything that re-graded MIXED/AVOID).
//   2. A background sweep on this page walks the last N sessions of
//      /api/v1/earnings/graded-us so the bench builds up even if the
//      Opportunities page is never opened — and RE-PRICES entries older than
//      the sweep window through the explicit-ticker mode, so a name benched
//      90 days ago (exactly the one whose drift you want) is never stale.
//
// The bench lives in its OWN localStorage namespace, separate from India —
// ticker symbols are not globally unique, and a shared store would have the
// two markets silently overwriting each other. See lib/conviction-beats-us.ts.
// ═══════════════════════════════════════════════════════════════════════════

import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import ResultsBoard from '@/components/results/ResultsBoard';
import { MomentumChip } from '@/components/ai-screeners/AiColumnParts';
import { passesMomentum, useAiColumns } from '@/lib/use-ai-columns';
import { PhoneMore } from '@/components/PhoneMore';
import { PhoneFold } from '@/components/PhoneFold';   // zzz1438
import { useDebtEquityEntries, DebtEquityContext, type DeIndex } from '@/lib/use-debt-equity';   // zzz1068 · zzz1077
import { useCbFounderMoat } from '@/lib/use-cb-founder-moat';   // zzz1231
import CbExtrasStrip from '@/components/conviction/CbExtrasStrip';   // zzz1231
import { STAGE2_PICKS, writeStage2, stageOf } from '@/lib/cb-stage2';   // zzz1207
import { deCell, TONE_COLOR, DE_MAX_OPTIONS } from '@/lib/cb-metric-view';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { windowSessions } from '@/lib/us-merge';
import { getCachedDay, putCachedDay, clearDayCache } from '@/lib/us-day-cache';
import toast from 'react-hot-toast';
import { Award, RefreshCw, X, Undo2, ExternalLink, Star, Copy } from 'lucide-react';
import {
  getUsConvictionList, removeUsConviction, clearUsConviction, syncUsConviction,
  restoreUsConvictionBin, readUsConvictionBin, hydrateUsConviction, usBenchPersistError, mergeServerUsBench, usCbSavedFilters, US_CB_OPTOUT_KEY, US_CB_FILTERS_KEY,
  usFilingAgeDays, isUsBenchAged, US_BENCH_AGED_DAYS, US_CB_ALL_SIZE_FLAG_KEY, usCbMigrateAllSize, US_PRESET_CAP, computeUsNewWindow, usVerdict, usRule40, usRoce,
  passesUsConvictionFilter, usPresetFilters, isUsPresetActive, usCbCriteriaCheck,
  US_FILTER_DEFAULT, US_PRESET,
  // zzz828 — words not scores, same-period cash ratio, engine re-sync, hidden-names audit
  usVerdictWord, usScoreWord, usPeadWord, usRsWord, usCashRatio, usNowTierText, usCbHiddenReport,
  resyncUsBenchToEngine, usEngineResyncQueue,
  type UsConvictionEntry, type UsConvFilters,
} from '@/lib/conviction-beats-us';
import { fmtUsd, fmtPct } from '@/lib/us-earnings-core';
// ONE card, shared with /us-earnings-opportunities. See the header of
// src/components/us-earnings-card.tsx for why it is not two.
import {
  UsEarningsCard, Chip, QuarterBasisBadge, rule40Title, QUADRANT_META, quadrantTitle,
  setAllAiSummaries, useAiSummaryQueue,
  type Rule40Like,
} from '@/components/us-earnings-card';
import { CardBadgesToggle } from '@/components/card-badges';
import { classifyGradedRow, ABFG_META, type AbfgPattern } from '@/lib/earnings/pattern-abfg';
import { buildTvExport } from '@/lib/us-tradingview';
import { knownExchanges, resolveExchanges } from '@/lib/us-exchange-client';
import { buildFunnel, BUCKET_META, bucketFor, type BucketId } from '@/lib/us-process';
import { classifyTheme } from '@/lib/theme-classify';
import { useThemeVerdicts, confluenceFor, type ConfluenceKind } from '@/lib/theme-confluence';
import { DeskHeader, deskNumerals } from '@/components/desk-chrome';
import { ConvictionAnalyticsPanel } from '@/components/conviction-analytics/ConvictionAnalytics';
import { usEasternDate } from '@/lib/us-earnings-dates';
import { decodeHTMLEntities } from '@/lib/html-decode';
import { US_ENGINE_VERSION } from '@/lib/us-engine-version';
import { CbMarkControl, CbMarkBadge, CbMarkFilterRow, CbRejectedToggle, CB_REJECTED_DIM, useDecisionsMap } from '@/components/CbMarkControl';
import { applyCbMarks, cbMarkReader, type CbMarkFilter } from '@/lib/cb-decisions';

const OPT_OUT_KEY = US_CB_OPTOUT_KEY; // zzz811 — shared with US Portfolio Catalysts
const SWEEP_KEY = 'mc:us-cb:lastsweep:v1';
const FILTERS_KEY = US_CB_FILTERS_KEY; // zzz811 — shared with US Portfolio Catalysts
const WINDOW_KEY = 'mc:us-cb:window:v1';
/** How far back a rebuild reaches, in TRADING sessions. The bench is built from
 *  8-K/10-Q filings, and a month of calendar time is about 21 sessions. */
const WINDOWS: Array<[label: string, sessions: number]> = [
  ['1 month', 21], ['2 months', 42], ['3 months', 63],
];
const VIEW_KEY = 'mc:us-cb:view:v1';
const VERDICT_COLOR: Record<string, string> = {
  'STRONG BUY': '#10B981', BUY: '#34D399', WATCH: '#FACC15', AVOID: '#EF4444',
};
const VERDICTS = ['STRONG BUY', 'BUY', 'WATCH', 'AVOID'];

type SortKey = 'fresh' | 'score' | 'pead' | 'sales' | 'eps' | 'drift' | 'mcap' | 'pe' | 'addv' | 'age' | 'align';

function etToday(): string {
  return usEasternDate();   // America/New_York — right in EST as well as EDT
}

/** Identity for the open/closed state of one card. The BENCH KEY, not the
 *  ticker: an archived quarter is stored under `TICKER@Q3-2026` and shares its
 *  ticker with the live entry, so a ticker key opened and closed both. */
function cardKey(e: UsConvictionEntry): string {
  return e.bench_key || `${e.ticker}|${e.period_end || e.filing_date}`;
}

/** Drift state — the sell half of the PEAD workflow. A top-tier name fading
 *  more than 12% since its print is no longer behaving like a beat. */
function driftState(e: UsConvictionEntry): 'DRIFTING' | 'FADING' | 'HOLDING' | 'RUNNING' | null {
  const m = e.move_pct;
  if (m == null) return null;
  if (m <= -12) return 'DRIFTING';
  if (m <= -5) return 'FADING';
  if (m >= 8) return 'RUNNING';
  return 'HOLDING';
}

/** zzz1455 — the page opens on the ranked season list; the detailed cards (day view, all filters, tools) open from its button. */
export default function UsConvictionBeatsPage() {
  return <ResultsBoard market="US" mode="conviction" page cards={() => <UsConvictionBeatsCards />} />;
}

function UsConvictionBeatsCards() {
  const [entriesRaw, setEntries] = useState<UsConvictionEntry[]>([]);
  // zzz1068 — debt ÷ equity from the stock-screener snapshot on every entry (card chip, D/E filter, table, CSV)
  const entriesDe = useDebtEquityEntries(entriesRaw, 'US');
  // zzz1231 — founder-led + moat (AI read) for the names the Quality Preset keeps
  const presetKept = useMemo(() => entriesDe.filter((e) => passesUsConvictionFilter(e, usPresetFilters())), [entriesDe]);
  const fullBench = useCbFounderMoat(entriesDe, presetKept, 'US');
  // Keep the entire filing history for ingestion and search. Gate only display,
  // analytics, filter counts and exports, folding archived quarters into a ticker.
  const gate = useTrendGate('US','conviction');
  const trendPass = gate.pass;
  const benchSymbols = useMemo(() => [...new Set(entriesRaw.map(e => e.ticker.split('@')[0].toUpperCase()))], [entriesRaw]);
  const entries = useMemo(() => fullBench.filter(e => trendPass(e.ticker.split('@')[0])), [fullBench, trendPass]);
  const lookupVersion = useRef(0);
  // zzz1077 — the same figures for the card's DEBT / EQUITY tile (the shared US card reads them from this context)
  const deIdx = useMemo<DeIndex>(() => {
    const o: DeIndex = {};
    for (const e of entries as any[]) if (typeof e.de_ratio === 'number') o[String(e.ticker || '').toUpperCase()] = { de: e.de_ratio, basis: e.de_basis || '' };
    return o;
  }, [entries]);
  // zzz703 — A/B/F/G pattern filter; independent of tier.
  const [patternOnly, setPatternOnly] = useState<AbfgPattern | null>(null);
  const [savedFilters, setFilters] = useState<UsConvFilters>(() => {
    // zzz811 — the initializer (saved set + the zzz662 legacy-preset
    // migration) lives in lib/conviction-beats-us (usCbSavedFilters) so US
    // Portfolio Catalysts reads the owner's criteria exactly as this page does.
    try {
      const saved = usCbSavedFilters(localStorage.getItem(FILTERS_KEY));
      if (saved) return saved;
    } catch {}
    return US_FILTER_DEFAULT;
  });
  const filters=useMemo(()=>gate.stage.enabled?{...savedFilters,stage2:null}:savedFilters,[gate.stage.enabled,savedFilters]);
  const [benchWindow, setBenchWindow] = useState<number>(() => {
    try { const n = Number(localStorage.getItem(WINDOW_KEY)); return WINDOWS.some(([, v]) => v === n) ? n : 42; } catch { return 42; }
  });
  useEffect(() => { try { localStorage.setItem(WINDOW_KEY, String(benchWindow)); } catch {} }, [benchWindow]);
  const [sweeping, setSweeping] = useState(false);
  const [sweepMsg, setSweepMsg] = useState<string | null>(null);
  const [binCount, setBinCount] = useState(0);
  const [sort, setSort] = useState<SortKey>(() => {
    try { return (JSON.parse(localStorage.getItem(VIEW_KEY) || '{}').sort as SortKey) || 'fresh'; } catch { return 'fresh'; }
  });
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>(() => {
    try { return JSON.parse(localStorage.getItem(VIEW_KEY) || '{}').dir || 'desc'; } catch { return 'desc'; }
  });
  const [view, setView] = useState<'cards' | 'table'>(() => {
    try { return JSON.parse(localStorage.getItem(VIEW_KEY) || '{}').view || 'cards'; } catch { return 'cards'; }
  });
  const [showAdv, setShowAdv] = useState(false);
  const [analyticsOn, setAnalyticsOn] = useState(false);   // zzz1192 — Conviction Analytics tab
  // Which cards have their detail panel open, keyed by BENCH KEY rather than by
  // ticker: an archived quarter lives under `TICKER@Q3-2026` and shares its
  // ticker with the live entry, so keying by ticker opened both at once.
  const [openCards, setOpenCards] = useState<Set<string>>(() => new Set());
  const [copied, setCopied] = useState(false);

  useEffect(() => { try { localStorage.setItem(FILTERS_KEY, JSON.stringify(savedFilters)); } catch {} }, [savedFilters]);
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, JSON.stringify({ sort, dir: sortDir, view })); } catch {} }, [sort, sortDir, view]);

  const [persistError, setPersistError] = useState<string | null>(null);
  // ── WHY A NAME IS NOT ON THE BENCH  (zzz619) ───────────────────────────
  //
  // The search box could only find what was already here. Type a ticker that
  // is not on the bench and the page went blank with no explanation — and the
  // explanation is usually the most useful thing on the screen: NTSK is not
  // here because it graded MIXED, and this bench only holds BLOCKBUSTER and
  // STRONG. "Not found" and "found, and here is why it did not qualify" are
  // completely different answers.
  const [lookup, setLookup] = useState<{ state: 'idle' | 'busy' | 'done' | 'error'; row?: any; msg?: string }>({ state: 'idle' });
  const searchTicker = filters.q.trim().toUpperCase();
  const match = searchTicker && entriesRaw.find(e => e.ticker.split('@')[0].toUpperCase() === searchTicker || e.company?.toUpperCase() === searchTicker);
  const onBench = match ? match.ticker.split('@')[0].toUpperCase() : '';
  const lookupTicker = useCallback(async (t: string) => {
    const tk = t.trim().toUpperCase();
    if (!tk) return;
    const request = ++lookupVersion.current;
    setLookup({ state: 'busy' });
    try {
      // zzz828: every read ends — a lookup that hangs says "not available".
      const res = await fetch(`/api/v1/earnings/graded-us?tickers=${encodeURIComponent(tk)}`, { cache: 'no-store', signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      if (request !== lookupVersion.current) return;
      if (!j?.by_tier) throw new Error('No graded response yet. Retry shortly.');
      const rows: any[] = [];
      for (const tier of ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID']) rows.push(...(j?.by_tier?.[tier] || []));
      if (rows.length) { setLookup({ state: 'done', row: rows[0] }); return; }
      const pend = (j?.pending || []).find((p: any) => String(p.ticker).toUpperCase() === tk);
      setLookup({
        state: 'error',
        msg: pend
          ? `${tk} filed on ${pend.filed} but could not be graded — ${pend.reason === 'xbrl-not-posted' ? 'its XBRL is not posted on EDGAR yet' : pend.reason}.`
          : `No recent earnings filing was found on EDGAR for ${tk}.`,
      });
    } catch (e: any) {
      if (request !== lookupVersion.current) return;
      const timedOut = /timeout|abort/i.test(String(e?.name || '') + String(e?.message || ''));
      setLookup({ state: 'error', msg: timedOut ? `${tk}: not available — EDGAR did not answer within 90 seconds. Try again later.` : `Could not grade ${tk} (${String(e?.message || e)}).` });
    }
  }, []);
  const reload = useCallback(() => {
    setEntries(getUsConvictionList());
    setBinCount(readUsConvictionBin().length);
    setPersistError(usBenchPersistError);
  }, []);

  // The bench lives in IndexedDB (localStorage cannot hold three hundred
  // graded records — see the note in conviction-beats-us.ts). Hydration is one
  // async read; until it lands the page shows whatever the localStorage mirror
  // still holds, so it is never blank, only briefly short. Everything that
  // writes to the bench waits for this, so a sweep can never start from an
  // empty map and "rebuild" a book that was merely not loaded yet.
  const hydratedRef = useRef(false);
  useEffect(() => {
    let alive = true;
    // zzz665 — hydrate LOCAL first, then fold in the server bench that
    // refresh-us-bench keeps warm. Order matters: merging before hydration
    // would let the server copy write into an empty map and look like it had
    // rebuilt a book that was merely not loaded yet. The merge is additive and
    // skips anything in the recycle bin, so a name removed by hand stays
    // removed — see mergeServerUsBench in lib/conviction-beats-us.ts.
    void hydrateUsConviction()
      .catch(() => { /* memory-only bench; the merge below still helps */ })
      .then(() => mergeServerUsBench())
      .then((r) => {
        if (r && r.merged > 0) {
          toast.success(`${r.merged} name${r.merged === 1 ? '' : 's'} added from the server bench`);
        }
      })
      .catch(() => { /* the server bench is a bonus, never load-bearing */ })
      .finally(() => { hydratedRef.current = true; if (alive) reload(); });
    return () => { alive = false; };
  }, [reload]);

  // ═══ STALE TIERS: RE-GRADE UNDER THE CURRENT ENGINE  (zzz828) ═══════════
  // A record carries the engine version that graded it. When the engine
  // changes, the stale part of the bench is re-graded from its latest filing
  // (graded-us explicit mode, price-free grade), bounded: at most
  // US_ENGINE_RESYNC_CAP names per visit, 25 per request, one request at a
  // time, each with a deadline, two tries per name per engine version. A name
  // whose SAME filing now grades MIXED / AVOID stays on the bench, labelled
  // "now MIXED under current rules" — never silently removed.
  const [engineMsg, setEngineMsg] = useState<string | null>(null);
  const engineRunRef = useRef(false);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      if (engineRunRef.current) return;
      if (!hydratedRef.current) { try { await hydrateUsConviction(); } catch { /* memory-only */ } hydratedRef.current = true; }
      const queue = usEngineResyncQueue(getUsConvictionList());
      if (!queue.length) return;
      engineRunRef.current = true;
      setEngineMsg(`Re-grading ${queue.length} name${queue.length === 1 ? '' : 's'} graded by an older engine under the current rules (engine ${US_ENGINE_VERSION}, price-free)…`);
      const r = await resyncUsBenchToEngine(async (tickers) => {
        try {
          const res = await fetch(`/api/v1/earnings/graded-us?tickers=${encodeURIComponent(tickers.join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(120_000) });
          if (!res.ok) return null;
          const p = await res.json();
          const rows: any[] = [];
          for (const tier of ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID']) for (const c of (p?.by_tier?.[tier] || [])) rows.push({ ...c, source_url: c.filing_url });
          return rows;
        } catch { return null; }
      }, (done, total) => { if (alive) setEngineMsg(`Re-grading under the current rules: ${done} of ${total}…`); });
      if (!alive) return;
      reload();
      setEngineMsg(`Re-graded ${r.regraded} of ${r.asked} under the current engine${r.nowMixed.length ? ` · ${r.nowMixed.length} now below STRONG (kept, labelled): ${r.nowMixed.slice(0, 12).join(', ')}${r.nowMixed.length > 12 ? '…' : ''}` : ''}${r.unanswered ? ` · ${r.unanswered} not re-graded this time (no answer from EDGAR — tried again next visit, twice at most)` : ''}.`);
    }, 4_000);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    reload();
    const h = () => reload();
    window.addEventListener('conviction-beats-us:updated', h);
    return () => window.removeEventListener('conviction-beats-us:updated', h);
  }, [reload]);

  // Auto-apply the Quality Preset on first visit, unless the user opted out.
  useEffect(() => {
    try { if (localStorage.getItem(OPT_OUT_KEY) === '1') return; } catch { return; }
    setFilters((prev) => (
      prev.sales == null && prev.eps == null && prev.pead == null
        && prev.opmDelta == null && prev.cfoPatMin == null && prev.mktCapMin == null && prev.verdicts == null
        // ── THE PRESET CARRIES ITS OWN CAP  (zzz612) ──────────────────
        //
        // The Quality Preset exists to surface names worth owning, and the
        // owner's universe is small and mid caps — a preset that leaves the
        // cap filter on "All" opens on a list led by Caterpillar, Nucor and
        // Arista, which is the opposite of what turning it on was for. So
        // the preset now selects Small+Mid with it, exactly as if it were
        // one more of the preset's conditions.
        ? { ...usPresetFilters(), cap: US_PRESET_CAP } : prev   /* zzz1068 — any size */
    ));
  }, []);

  // zzz879 — the default cap band is now "Under $30B" (Rishi, 5 Oct 2026: 69 of
  // the 168 bench names were $10B or bigger, and Small+Mid also hid the $10–30B
  // names he does want). Runs once; a band picked by hand afterwards is kept.
  // zzz1068 — the owner (17 Oct 2026): the preset accepts ANY SIZE. Runs once: a band still on
  // the automatic Under $30B / Small+Mid default goes back to All; a hand-picked band is kept.
  useEffect(() => {
    const K = US_CB_ALL_SIZE_FLAG_KEY;
    try { if (localStorage.getItem(K) === '1') return; } catch { return; }
    try { localStorage.setItem(K, '1'); } catch { /* repeats harmlessly */ }
    setFilters((prev) => usCbMigrateAllSize(prev));
  }, []);
  useEffect(() => { try { const q = new URLSearchParams(window.location.search).get('q'); if (q) setFilters((p) => ({ ...p, q: q.trim() })); } catch { /* no window */ } }, []);   // zzz1435 — ?q= from Company Lab

  // ── THE NEW DEFAULT HAS TO REACH AN EXISTING READER  (zzz612) ──────────
  //
  // The effect above only fires on a bench with no saved filters at all, so
  // anyone already using the Quality Preset would keep seeing "All caps" and
  // the change would look like it had not shipped. This runs once, and only
  // for the exact state that predates the change — preset on, cap untouched.
  // A flag records that it ran, so a reader who deliberately goes back to
  // "All" is never quietly narrowed again on their next visit.
  // zzz1068 — the zzz811 Small+Mid move is retired (the preset now accepts any size).

  // ── WHICH SESSIONS THIS BENCH IS ACTUALLY BUILT FROM ────────────────────
  //
  // The bench held ten names while the Opportunities tab, over a shorter
  // window, graded seventeen — and the ten missing ones all filed on 26 and 27
  // August, the two heaviest days of the wave. Those sessions timed out. The
  // bench said nothing about it: it simply had fewer names, which reads as "the
  // engine found nothing" rather than "two days were never scanned".
  //
  // So every sweep records which sessions landed and which did not, the bench
  // states its own coverage in one line, and the missing ones are retried on
  // the next visit without being asked. A book that is quietly incomplete is
  // worse than one that says so.
  const COVERAGE_KEY = 'mc-us-cb-coverage-v1';
  type Coverage = { failed: string[]; grading?: string[]; swept: number; total: number; at: string };
  const readCoverage = (): Coverage | null => {
    try { return JSON.parse(localStorage.getItem(COVERAGE_KEY) || 'null'); } catch { return null; }
  };
  const writeCoverage = (c: Coverage) => {
    try { localStorage.setItem(COVERAGE_KEY, JSON.stringify(c)); } catch {}
  };
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  useEffect(() => { setCoverage(readCoverage()); }, []);

  // ═══ THE BACKGROUND FILLER  (zzz607) ═════════════════════════════════════
  //
  // A cold session is graded on the server one at a time — that serialisation
  // is not a limitation to route around, it is the only reason heavy days
  // survive at all; three at once exhausted the container's memory and killed
  // all three. What it does mean is that a long window whose older half has
  // never been graded cannot possibly finish while the user watches a button.
  //
  // So the sweep stops waiting and this takes over. It keeps asking for the
  // sessions still in the server's queue, folds each one into the bench the
  // moment it lands, and says how many are left. The user gets their page back
  // immediately, the bench fills itself, and — crucially — a session that is
  // merely SLOW is never again recorded as a session that FAILED.
  const backfillRef = useRef(false);
  const [backfillMsg, setBackfillMsg] = useState<string | null>(null);
  const startBackfill = useCallback((daysToFill: string[]) => {
    if (backfillRef.current || !daysToFill.length) return;
    backfillRef.current = true;
    const left = daysToFill.slice();
    const deadline = Date.now() + 90 * 60_000;      // give up after an hour and a half
    void (async () => {
      try {
        while (left.length && Date.now() < deadline) {
          setBackfillMsg(`${left.length} session${left.length > 1 ? 's' : ''} still being graded on the server (one at a time, so each one finishes) — the bench fills in here as they land. Nothing is waiting on you.`);
          const d = left[0];
          let got: any = null;
          try {
            const res = await fetch(`/api/v1/earnings/graded-us?date=${d}&days=1&cache_only=1`, { cache: 'no-store' });
            if (res.ok) { const j = await res.json(); if (j?.by_tier) got = j; }
          } catch { /* transient — ask again on the next lap */ }
          if (got) {
            void putCachedDay(d, got);
            const batch: any[] = [];
            for (const t of ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID']) {
              for (const c of (got?.by_tier?.[t] || [])) batch.push({ ...c, source_url: c.filing_url });
            }
            if (batch.length) syncUsConviction(batch);
            left.shift();
            reload();
            // The ledger follows reality: this session is no longer missing.
            const cur = readCoverage();
            if (cur) {
              const cov: Coverage = { ...cur, grading: left.slice(), swept: Math.min(cur.total, cur.swept + 1), at: new Date().toISOString() };
              writeCoverage(cov); setCoverage(cov);
            }
            continue;                                // try the next one straight away
          }
          await new Promise((r) => setTimeout(r, 20_000));
        }
        setBackfillMsg(left.length
          ? `${left.length} session${left.length > 1 ? 's are' : ' is'} still queued on the server after an hour and a half — press Reload bench when you next open this page and they will be picked up.`
          : null);
      } finally { backfillRef.current = false; }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Walk recent sessions of graded-us, then re-price bench names older than
   *  the swept window via explicit-ticker mode (batches of 25). */
  const sweep = useCallback(async (sessions = 30, manual = false, opts: { hard?: boolean; wipe?: boolean; onlyDays?: string[] } = {}) => {
    if (sweeping) return;
    // NEVER SWEEP BEFORE THE BENCH HAS LOADED. A sweep that starts against an
    // empty map would add every graded name as new and, on a wipe rebuild,
    // replace a full book with whatever one pass happened to collect.
    if (!hydratedRef.current) { try { await hydrateUsConviction(); } catch { /* memory-only */ } hydratedRef.current = true; }
    setSweeping(true);
    setSweepMsg(null);
    // Stamped at the START: a sweep that fails half-way used to leave the stamp
    // unset, so the 6-hour auto-sweep fired again on every visit — "it's
    // sweeping all the time".
    try { localStorage.setItem(SWEEP_KEY, new Date().toISOString()); } catch {}
    // "Clear + reload" NEVER EMPTIES THE BENCH UNTIL THE REBUILD IS COMPLETE.
    //
    // It did, and the result was a bench of 315 names replaced by a bench of
    // eleven for as long as the rebuild took — which, on a cold day cache, is
    // several minutes of watching your own book disappear. Worse, a rebuild
    // that fails half way (six sessions timed out on the run that prompted
    // this) leaves the bench permanently short, and the only way back is the
    // recycle bin.
    //
    // Clearing after the FIRST successful session was the first attempt and it
    // is still wrong: a 42-session rebuild then shows a two-name bench for as
    // long as the sweep runs, which looks exactly like the data loss it was
    // meant to avoid.
    //
    // So a wipe-rebuild collects every row it grades WITHOUT touching the
    // bench, and swaps at the end: clear, then write the whole collected set in
    // one go. The old bench is on screen and intact for the entire rebuild, the
    // change is atomic, and a sweep that is abandoned half way changes nothing
    // at all.
    const wipe = !!opts.wipe;
    const collected: any[] = [];
    // A HARD reload re-reads every session from EDGAR instead of the day cache.
    // The ordinary reload is the one to use: a completed session cannot change,
    // so the cache is the same data without the wait.
    if (opts.hard) await clearDayCache();
    let changes = 0;
    try {
      const today = etToday();
      // ONE SESSION AT A TIME, THROUGH THE SAME DAY CACHE THE OPPORTUNITIES
      // PAGE FILLS. The old loop asked the server for three 10-day sweeps with
      // no timeout and no progress: a chunk that hung pinned "Sweeping…" for
      // ever, a chunk that failed was skipped in silence, and every session the
      // user had just watched load on the other tab was swept again from
      // EDGAR. Now each completed session is read from IndexedDB when it is
      // there, fetched once and stored when it is not, and the button counts
      // up as it goes. Three sessions in flight, like the other tab.
      // A GAP-FILLING PASS SWEEPS ONLY THE SESSIONS THAT ARE MISSING.
      // Re-walking forty-two days to recover two is why nobody pressed the
      // button; two days take seconds.
      const days = opts.onlyDays?.length ? opts.onlyDays.slice() : windowSessions(today, sessions);
      let done = 0; let failed = 0;
      // The retry pass is a DIFFERENT pass, and saying "12/42" while it runs
      // made a successful recovery look like the sweep had restarted. `total`
      // is whatever the current pass is working through, and `phase` names it.
      let total = days.length;
      let phase: 'sweep' | 'retry' = 'sweep';
      const failedDays: string[] = [];
      // Sessions the server has accepted but not finished grading. Different
      // from a failure in every way that matters: nothing went wrong, and they
      // arrive on their own if we keep asking.
      const queued: string[] = [];
      // ── ASK, DON'T COMPUTE  (zzz606) ──────────────────────────────────────
      //
      // This sweep used to request the full grading endpoint — no `cache_only`
      // — with a four-minute browser timeout, three sessions at a time. Every
      // part of that was wrong for a heavy session:
      //
      //   · three simultaneous full grades in one Node process is the memory
      //     pressure that was killing the server, so all three died and the
      //     sweep reported "3 failed" on exactly the days that carry the most
      //     bench-eligible names;
      //   · a session that needs five minutes behind SEC's gate cannot finish
      //     inside a four-minute timeout, so the heaviest days could not be
      //     swept at all, however many times the button was pressed — which is
      //     precisely "it takes only a few even when there are lots of
      //     companies";
      //   · and the abandoned request left the server grading anyway, so the
      //     retry pass started the same work over from nothing.
      //
      // `cache_only=1` answers in about a second, always: the session if it is
      // cached, otherwise a note that the server has queued it. Cached days —
      // which, now that the window stays warm, is nearly all of them — land
      // instantly; a cold one is polled while the server grades it ONE at a
      // time, and the counter keeps moving the whole while.
      const askDay = async (d: string, budgetMs: number): Promise<any | null> => {
        const started = Date.now();
        for (;;) {
          const res = await fetch(`/api/v1/earnings/graded-us?date=${d}&days=1&cache_only=1`, { cache: 'no-store' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const j = await res.json();
          // `by_tier` is the only honest test for a graded session: this
          // payload's `pending` field is `true` while grading and an ARRAY of
          // filers-without-XBRL when finished, so a truthiness check throws
          // away every busy day. That bug cost a day on the other page.
          if (j?.by_tier) return j;
          if (Date.now() - started > budgetMs) return null;   // still grading — the retry pass picks it up
          await new Promise((r) => setTimeout(r, 6_000));
        }
      };
      const one = async (d: string) => {
        try {
          let p: any = await getCachedDay(d, d >= today);
          // A day graded by an OLDER engine is not good enough for the bench:
          // the tier it carries is the verdict of rules that have since been
          // fixed. The opportunities page already refuses these; this one was
          // quietly seeding the bench from them.
          if (p?._stale_engine) p = null;
          if (!p) {
            // The retry is the slow lane: one session at a time against a
            // server whose queue has drained, so it can afford a longer clock.
            p = await askDay(d, phase === 'retry' ? 420_000 : 150_000);
            // ── QUEUED IS NOT FAILED  (zzz607) ────────────────────────────
            //
            // A session the server has not graded yet is not an error and
            // reporting it as "could not be scanned" is both alarming and
            // false — it WILL land, the server is simply working through the
            // cold days one at a time behind SEC's rate limit, which is the
            // only way they survive at all.
            //
            // The old code threw here, so the day went into the failed list,
            // was retried once, failed again for the same unavoidable reason,
            // and was then written into the coverage ledger as permanently
            // missing. On a three-month window — which reaches back past
            // anything the pre-warm has touched — that is most of the window,
            // and it is why the bench came back with ten names on it.
            //
            // So a queued day is remembered separately and filled in by a
            // background pass that keeps asking after the sweep has finished.
            // The bench grows by itself and nothing is lost.
            if (!p) { queued.push(d); tick(d); return; }
            void putCachedDay(d, p);
          }
          const batch: any[] = [];
          for (const t of ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID']) {
            for (const c of (p?.by_tier?.[t] || [])) batch.push({ ...c, source_url: c.filing_url });
          }
          if (wipe) collected.push(...batch);
          else if (batch.length) changes += syncUsConviction(batch);
        } catch { failed++; failedDays.push(d); }
        tick(d);
      };
      const tick = (_d: string) => {
        done++;
        const head = phase === 'retry'
          ? `Retrying ${done}/${total} session${total === 1 ? '' : 's'} that timed out`
          : `${wipe ? 'Rebuilding' : 'Sweeping'} ${done}/${total} sessions${failed ? ` · ${failed} failed, retrying at the end` : ''}${queued.length ? ` · ${queued.length} queued on the server` : ''}`;
        setSweepMsg(wipe
          ? `${head} — ${collected.length} names collected, the bench below is untouched until this finishes`
          : `${head} — ${getUsConvictionList().length} on the bench`);
        if (!wipe) reload();
      };
      let next = 0;
      await Promise.all([0, 1, 2].map(async () => { while (next < days.length) await one(days[next++]); }));
      // ONE RETRY FOR THE SESSIONS THAT TIMED OUT.
      //
      // A heavy session behind SEC's rate limit can exceed the client timeout
      // while the server is still working; the next attempt usually lands
      // because the server has warmed its caches for those filers. Six failures
      // silently dropped meant six sessions of results simply missing from the
      // bench with nothing saying so.
      //
      // ONE AT A TIME, not two. The failures are timeouts, and a timeout on a
      // heavy session is contention: three sweeps sharing one SEC politeness
      // gate. Retrying two-up recreates the condition that caused them, which
      // is why "6 failed" kept surviving the retry. Serial, with a longer
      // clock, is the pass that actually lands.
      if (failedDays.length) {
        const retry = failedDays.slice();
        failedDays.length = 0;
        failed = 0;
        done = 0;
        phase = 'retry';
        total = retry.length;
        for (const d of retry) await one(d);
      }
      // THE SWAP. Everything graded, nothing lost: the old bench goes and the
      // rebuilt one lands in the same tick. Only now, and only if the rebuild
      // actually produced something — an empty result means EDGAR gave us
      // nothing, and replacing a book with nothing is never the right answer.
      if (wipe) {
        if (collected.length) { clearUsConviction(); changes += syncUsConviction(collected); reload(); }
        else setSweepMsg('Rebuild produced no graded rows — the bench was left exactly as it was.');
      }
      // Re-price the older part of the bench. Explicit mode grades each name
      // off its latest 8-K, so price / move / P/E / market cap refresh even for
      // names whose filing date fell outside the sessions above.
      const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - sessions * 1.5 * 86400000).toISOString().slice(0, 10);
      const stale = getUsConvictionList().filter((e) => !e.ticker.includes('@') && e.filing_date < cutoff).map((e) => e.ticker);
      for (let i = 0; i < stale.length && i < 150; i += 25) {
        const slice = stale.slice(i, i + 25);
        let res: Response;
        try { res = await fetch(`/api/v1/earnings/graded-us?tickers=${encodeURIComponent(slice.join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(120_000) }); } catch { continue; }
        if (!res.ok) continue;
        const p = await res.json();
        const batch: any[] = [];
        for (const t of ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID']) {
          for (const c of (p?.by_tier?.[t] || [])) batch.push({ ...c, source_url: c.filing_url });
        }
        if (batch.length) changes += syncUsConviction(batch);
      }
      try { localStorage.setItem(SWEEP_KEY, new Date().toISOString()); } catch {}
      // The ledger, written whether the sweep was clean or not.
      const prev = readCoverage();
      const missing = failedDays.length + queued.length;
      const cov: Coverage = opts.onlyDays?.length && prev
        // A gap-filling pass only changes the gaps: the sessions it recovered
        // leave the failed list, and the window total is the one already on
        // record — this pass never swept the whole window.
        ? {
            failed: failedDays.slice(),
            grading: queued.slice(),
            swept: Math.min(prev.total, prev.swept + (days.length - missing)),
            total: prev.total,
            at: new Date().toISOString(),
          }
        : {
            failed: failedDays.slice(),
            grading: queued.slice(),
            swept: days.length - missing,
            total: days.length,
            at: new Date().toISOString(),
          };
      writeCoverage(cov); setCoverage(cov);
      setSweepMsg((changes > 0
        ? `Bench updated — ${changes} change${changes > 1 ? 's' : ''} (last ${sessions} sessions swept${stale.length ? `, ${Math.min(stale.length, 150)} older names re-priced` : ''}).`
        : 'Bench already up to date.') + (failed ? ` ${failed} session${failed > 1 ? 's' : ''} still could not be scanned after a retry — press Reload bench to try them again.` : ''));
      // Hand the queued sessions to the background filler and let go of the
      // button: the sweep is over, the bench keeps growing.
      if (queued.length) startBackfill(queued.slice());
    } catch (e: any) {
      setSweepMsg(`Sweep failed: ${String(e?.message || e)}`);
    } finally {
      setSweeping(false);
      reload();
      if (!manual) setTimeout(() => setSweepMsg(null), 8000);
    }
  }, [sweeping, reload]);
  const sweepWindow = useCallback((opts: { hard?: boolean; wipe?: boolean } = {}) => sweep(benchWindow, true, opts), [sweep, benchWindow]);
  /** Sweep ONLY the sessions the ledger says were never scanned. */
  const fillGaps = useCallback(() => {
    const c = readCoverage();
    // Both kinds of gap: the ones that errored and the ones the server had not
    // reached yet. Leaving the queued ones out means the button says it filled
    // the gaps and the bench is still short.
    const gaps = [...(c?.failed || []), ...(c?.grading || [])];
    if (gaps.length) void sweep(benchWindow, true, { onlyDays: gaps });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sweep, benchWindow]);
  // The gaps close themselves on the next visit — once per load, and only when
  // the ledger actually records a gap, so an intact bench never sweeps.
  const gapRunRef = useRef(false);
  useEffect(() => {
    if (gapRunRef.current) return;
    const c = readCoverage();
    // A session left QUEUED when the page was last closed does not need another
    // sweep — the server has it and it is warm by now. Asking the background
    // filler for it costs one read; re-sweeping costs a full pass.
    if (c?.grading?.length) { gapRunRef.current = true; startBackfill(c.grading.slice()); return; }
    if (!c?.failed?.length) return;
    gapRunRef.current = true;
    const t = setTimeout(() => { if (!sweeping) void sweep(benchWindow, false, { onlyDays: c.failed.slice() }); }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverage]);

  // Sweep once every 6 hours on load, so an unattended bench keeps growing.
  useEffect(() => {
    let last = 0;
    try { last = Date.parse(localStorage.getItem(SWEEP_KEY) || '') || 0; } catch {}
    if (Date.now() - last > 6 * 3600_000) {
      const t = setTimeout(() => sweep(benchWindow), 1200);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const newWindow = useMemo(() => computeUsNewWindow(fullBench), [fullBench]);

  const sectors = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) if (e.sector) m.set(e.sector, (m.get(e.sector) || 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [entries]);

  // ═══ THE FUNNEL  (zzz630) ════════════════════════════════════════════════
  //
  // The process is a staircase — 264 → clean → durable → hunting ground →
  // bottleneck → management — and the bench only ever showed the top step. A
  // ranked list cannot tell you WHERE the field collapsed, and that is the
  // information: if two hundred names die at "clean earnings", the window was
  // full of one-offs, and that is worth knowing before reading any single card.
  const [bucketFilter, setBucketFilter] = useState<BucketId | null>(null);
  const [funnelStop, setFunnelStop] = useState<string | null>(null);
  // THE BOTTLENECK STEP NEEDS A THEME, OR IT MATCHES ALMOST NOTHING. Without
  // this resolver the step could only see the handful of hand-curated US proxy
  // tickers, and the staircase collapsed 159 → 1 — which looks like a verdict
  // and is really just a missing argument. The same classifier the rotation
  // board uses places each name in a theme, and the chain map does the rest.
  const themeOf = useCallback((ticker: string) => {
    const e = entries.find((x) => x.ticker === ticker);
    return e ? classifyTheme(e.sector, (e as any).industry, 'us', e.ticker) : null;
  }, [entries]);
  const funnel = useMemo(() => buildFunnel(entries, { themeOf }), [entries, themeOf]);

  // ═══ CONFLUENCE — WHAT THE TAPE SAYS ABOUT EACH FILING  (zzz651) ═════════
  // The rotation board's verdict for the theme each name sits in, joined here
  // so the reader stops doing it by hand across two tabs. See
  // lib/theme-confluence.ts for why the intersection is the only combination
  // that is a position.
  const { byId: themeVerdicts, loading: tvLoading0 } = useThemeVerdicts('us');
  // zzz828: the theme read ends — after 30 s the strip renders without it
  // ("not available") instead of waiting for ever.
  const [tvTimedOut, setTvTimedOut] = useState(false);
  useEffect(() => {
    if (!tvLoading0) return;
    const t = setTimeout(() => setTvTimedOut(true), 30_000);
    return () => clearTimeout(t);
  }, [tvLoading0]);
  const tvLoading = tvLoading0 && !tvTimedOut;
  const [confFilter, setConfFilter] = useState<ConfluenceKind | null>(null);
  const confOf = useCallback((e: UsConvictionEntry) => {
    const b = funnel.bucketOf.get(`${e.ticker}|${e.filing_date}`);
    const hunting = !!b && (b.bucket === 'A' || b.bucket === 'B' || b.bucket === 'C');
    return confluenceFor(classifyTheme(e.sector, (e as any).industry, 'us', e.ticker), hunting, themeVerdicts);
  }, [funnel, themeVerdicts]);
  // ═══ HOW MANY NAMES THE TREND GATE COULD NOT VERIFY  (zzz661) ═══════════
  // The 50-day leg has no fallback for an entry benched before the figure was
  // captured, so those names pass it. A filter that cannot see part of its own
  // universe has to say so — otherwise the count at the top is a claim it has
  // not earned. Each sweep re-prices older entries, so this falls to zero by
  // itself and the line disappears with it.
  const maUnverified = useMemo(() => {
    if (!filters.aboveMa50 && !filters.aboveMa200) return 0;
    return entries.filter((e) => usCbCriteriaCheck(e, filters, newWindow).state !== 'fail'
      && (e as any).pct_vs_ma50 == null).length;
  }, [entries, filters, newWindow]);

  // zzz1410 — one entry per company (its newest filing): two quarters of FIGS took two of the eight places
  const newestByTicker = useMemo(() => {
    const m = new Map<string, UsConvictionEntry>();
    for (const e of entries) { const c = m.get(e.ticker); if (!c || String(e.filing_date || '') > String(c.filing_date || '')) m.set(e.ticker, e); }
    return [...m.values()];
  }, [entries]);
  const confCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of newestByTicker) { const k = confOf(e).kind; c[k] = (c[k] || 0) + 1; }
    return c;
  }, [newestByTicker, confOf]);
  /** The aligned names, best engine score first — the strip at the top. */
  const aligned = useMemo(() => newestByTicker
    .filter((e) => confOf(e).kind === 'aligned')
    .sort((a, b) => (b.composite_score ?? 0) - (a.composite_score ?? 0)), [newestByTicker, confOf]);

  // ═══ ALIGNMENT CONCENTRATES, AND THAT IS THE TRAP  (zzz663) ══════════════
  //
  // A theme is rated as one thing, so when the board turns a theme green EVERY
  // qualifying name inside it becomes "aligned" at the same moment. The strip
  // then reads as eight independent confirmations when it is often one theme
  // wearing eight tickers — and the top of the list, being sorted by score, is
  // where that clusters hardest. Buying the top eight can be buying one bet on
  // one commodity with the diversification entirely imaginary.
  //
  // This is the same fact the rotation board's crowding panel makes about the
  // whole book, applied to the shortlist a reader actually acts on. It is
  // stated as a count, not enforced as a filter: the concentration may be
  // exactly what he wants, but it should never be a surprise.
  const alignedConcentration = useMemo(() => {
    const byTheme = new Map<string, { name: string; emoji: string; n: number }>();
    for (const e of aligned) {
      const t = confOf(e).theme;
      if (!t) continue;
      const cur = byTheme.get(t.id) || { name: t.name, emoji: t.emoji, n: 0 };
      cur.n++; byTheme.set(t.id, cur);
    }
    const ranked = [...byTheme.values()].sort((a, b) => b.n - a.n);
    const top = ranked[0] || null;
    // The first eight are what the strip shows and what a reader is most
    // likely to act on, so that is the slice the warning is measured over.
    const firstEight = aligned.slice(0, 8);
    const eightByTheme = new Map<string, number>();
    for (const e of firstEight) {
      const t = confOf(e).theme; if (!t) continue;
      eightByTheme.set(t.id, (eightByTheme.get(t.id) || 0) + 1);
    }
    const worstOfEight = [...eightByTheme.entries()].sort((a, b) => b[1] - a[1])[0];
    const heaviest = worstOfEight ? aligned.find((e) => confOf(e).theme?.id === worstOfEight[0]) : null;
    return {
      themes: ranked.length,
      top,
      inTopEight: worstOfEight ? worstOfEight[1] : 0,
      heaviestTheme: heaviest ? confOf(heaviest).theme : null,
    };
  }, [aligned, confOf]);
  const bucketCounts = useMemo(() => {
    const c: Record<string, number> = {};
    funnel.bucketOf.forEach((v) => { c[v.bucket] = (c[v.bucket] || 0) + 1; });
    return c;
  }, [funnel]);

  // zzz823: pass / fail / NOT CHECKED — the shared check US Portfolio
  // Catalysts uses. A name missing the figure a criterion needs is shown and
  // counted as "not checked", never silently dropped as failing.
  const usCheckOf = useMemo(() => {
    const m = new Map<UsConvictionEntry, ReturnType<typeof usCbCriteriaCheck>>();
    for (const e of entries) m.set(e, usCbCriteriaCheck(e, filters, newWindow));
    return m;
  }, [entries, filters, newWindow]);
  const usNotChecked = useMemo(() => entries.filter((e) => usCheckOf.get(e)?.state === 'unknown'), [entries, usCheckOf]);
  // zzz1041 — Bought · Watchlist · Rejected marks (decision logbook, US key "US:TICKER").
  const decisionsMap = useDecisionsMap();
  const markReader = useMemo(() => cbMarkReader(decisionsMap, 'US'), [decisionsMap]);
  const [markFilter, setMarkFilter] = useState<CbMarkFilter>('all');
  const [showRejected, setShowRejected] = useState(false);
  const [emOnly, setEmOnly] = useState(false);   // zzz1445 — Earnings Momentum screen as a filter
  const aiCols = useAiColumns('US', emOnly);
  const filteredPre = useMemo(() => {
    let rows = entries.filter((e) => usCheckOf.get(e)?.state !== 'fail');
    // The funnel and the bucket chips are filters like any other — clicking a
    // stage shows exactly what survived it, which is the only way to check the
    // staircase rather than take its word for it.
    if (emOnly) rows = rows.filter((e) => passesMomentum(aiCols.of(e.ticker.split('@')[0])));
    if (bucketFilter) rows = rows.filter((e) => funnel.bucketOf.get(`${e.ticker}|${e.filing_date}`)?.bucket === bucketFilter);
    if (confFilter) rows = rows.filter((e) => confOf(e).kind === confFilter);
    if (funnelStop) {
      const st = funnel.stages.find((x) => x.key === funnelStop);
      if (st) { const keep = new Set(st.survivors); rows = rows.filter((e) => keep.has(`${e.ticker}|${e.filing_date}`)); }
    }
    const num = (v: number | null | undefined, missing = -1e12) => (v == null || !Number.isFinite(v) ? missing : v);
    const key: Record<SortKey, (e: UsConvictionEntry) => number | string> = {
      fresh: (e) => e.filing_date,
      score: (e) => num(e.composite_score),
      pead: (e) => num(e.pead_score),
      sales: (e) => num(e.sales_yoy_pct),
      eps: (e) => num(e.eps_yoy_pct),
      drift: (e) => num(e.move_pct),
      mcap: (e) => num(e.market_cap_musd),
      pe: (e) => (e.pe != null && e.pe > 0 ? e.pe : 1e12),
      addv: (e) => num(e.addv_musd),
      age: (e) => -(usFilingAgeDays(e.filing_date) ?? 1e9),
      // zzz653 — RANK THE WHOLE BENCH BY ALIGNMENT. The strip at the top shows
      // the best eight; this sorts all two hundred and seventy-four by it, with
      // the engine score breaking ties inside each band, so "show me everything
      // where the filing and the tape agree, best first" is one click.
      align: (e) => {
        const k = confOf(e).kind;
        const band = k === 'aligned' ? 4 : k === 'orphan' ? 3 : k === 'neutral' ? 2 : k === 'unknown' ? 1 : 0;
        return band * 1000 + Math.min(999, e.composite_score ?? 0);
      },
    };
    const k = key[sort];
    const dir = sortDir === 'desc' ? -1 : 1;
    // zzz703 — pattern filter, applied before the sort so the count the
    // toolbar prints and the list the user sees are the same set.
    if (patternOnly) rows = rows.filter((r: any) => classifyGradedRow(r)?.pattern === patternOnly);
    // zzz1040 — owner: "always show NEW by default at top": results filed inside the NEW window come first, then the chosen sort
    const nw = newWindow?.days ?? 10;
    const isNew = (e: any) => { const d = usFilingAgeDays(e.filing_date); return d !== null && d >= 0 && d <= nw; };
    return rows.slice().sort((a, b) => {
      const na = isNew(a) ? 0 : 1, nb = isNew(b) ? 0 : 1;
      if (na !== nb) return na - nb;
      const va = k(a), vb = k(b);
      const c = typeof va === 'string' ? String(va).localeCompare(String(vb)) : (va as number) - (vb as number);
      if (c !== 0) return c * dir;
      return (b.composite_score ?? 0) - (a.composite_score ?? 0);
    });
  }, [entries, filters, sort, sortDir, newWindow, bucketFilter, funnelStop, funnel, confFilter, confOf, patternOnly, usCheckOf, emOnly, aiCols.state]);
  // zzz1041 — the mark layer on top of every other filter. The preset counts as
  // ON whenever its gates are live (the chip's own "ON · customised" rule):
  // Rejected names are then hidden (or shown greyed on "show") and never exported.
  const presetForMarks = isUsPresetActive(filters) || (['sales', 'eps', 'pead', 'opmDelta', 'cfoPatMin', 'mktCapMin'] as const).some((k) => (filters as any)[k] != null);
  const markRes = useMemo(() => applyCbMarks(filteredPre, {
    markOf: (e) => markReader(e.ticker).mark, presetOn: presetForMarks, showRejected, filter: markFilter,
  }), [filteredPre, markReader, presetForMarks, showRejected, markFilter]);
  const filtered = markRes.visible;
  /** What the exports carry: the list shown, minus Rejected while the preset is on. */
  const exportRows = markRes.exportRows;

  // ═══ WHY NAMES ARE HIDDEN  (zzz828) ════════════════════════════════════
  // Per criterion, how many names it hides, each with its failing figure
  // against the threshold; names not checked for want of a figure listed on
  // their own. Names are unique tickers (an archived quarter folds into its
  // ticker) — the same count US Portfolio Catalysts shows.
  const [showHidden, setShowHidden] = useState(false);
  const hiddenReport = useMemo(() => usCbHiddenReport(entries, filters, newWindow), [entries, filters, newWindow]);
  const filteredNames = useMemo(() => new Set(filtered.map((e) => e.ticker.split('@')[0].toUpperCase())).size, [filtered]);

  // ═══ NAMES THE SIZE FILTER IS HIDING  (zzz623) ══════════════════════════
  //
  // The Quality Preset defaults to Small+Mid, which is the right default: the
  // bench on "All" opens on Caterpillar and Nucor, and the reader is here for
  // the names nobody has written up yet. But a default that silently removes
  // a BLOCKBUSTER is a default that looks like a BUG — nVent (NVT) graded 89,
  // BLOCKBUSTER, and simply was not on the page, because it is a $23B company
  // and the cap chip said Small+Mid. Nothing on the screen said so.
  //
  // So the page now says so, in one line, with the fix one click away. The
  // filter is unchanged; only its silence is.
  const hiddenBySize = useMemo(() => {
    if (!filters.cap || filters.cap === 'all') return [] as UsConvictionEntry[];
    const anyCap = { ...filters, cap: 'all' };
    const shown = new Set(filteredPre.map((e) => `${e.ticker}|${e.filing_date}`));
    return entries
      .filter((e) => (e.tier === 'BLOCKBUSTER' || e.tier === 'STRONG')
        && usCbCriteriaCheck(e, anyCap as UsConvFilters, newWindow).state !== 'fail'
        && !shown.has(`${e.ticker}|${e.filing_date}`))
      .sort((a, b) => (b.composite_score ?? 0) - (a.composite_score ?? 0));
  }, [entries, filters, filteredPre, newWindow]);

  /** How many names a single filter change would leave — the "(N)" on chips. */
  const countWith = useCallback((patch: Partial<UsConvFilters>) => {
    const f = { ...filters, ...patch };
    let n = 0;
    // zzz828: counted exactly as the list shows — a name not checked for want
    // of a figure is shown, so it is counted.
    for (const e of entries) if (usCbCriteriaCheck(e, f, newWindow).state !== 'fail') n++;
    return n;
  }, [entries, filters, newWindow]);

  /**
   * How many bench names pass ONE gate on its own.
   *
   * Not `countWith`, which layers a value on top of every filter already set —
   * that answers "how many survive everything including this", and the reader
   * opening this panel is asking the opposite question: which single gate is
   * responsible for the bench being short. So this starts from the defaults
   * and turns on nothing but the gate in question.
   */
  const countGateAlone = useCallback((key: string, v: number | null) => {
    if (v == null) return entries.length;
    const f: any = { ...US_FILTER_DEFAULT, cap: 'all', q: '' };
    f[key] = v;
    let n = 0;
    for (const e of entries) if (usCbCriteriaCheck(e, f, newWindow).state !== 'fail') n++;
    return n;
  }, [entries, newWindow]);

  const presetOn = isUsPresetActive(filters);
  // ── THE PRESET, OPENED UP  (zzz614) ────────────────────────────────────
  //
  // The chip printed six thresholds and offered exactly one action: all of
  // them, or none of them. But the thresholds are the whole argument — "PEAD
  // ≥60" is a judgement, not a law — and a reader who wants EPS ≥15 instead of
  // 25 had to abandon the preset and rebuild it by hand in the detail filters.
  //
  // So the numbers are editable in place. Hidden by default, because the chip
  // is a one-click gate first and a control panel second, and shown only when
  // asked for. `presetLive` is the test that matters once they can be edited:
  // the preset is ON whenever its gates are set at all, CUSTOMISED when the
  // values are no longer the defaults. Reading a changed threshold as "off"
  // would have been the worst of both — the filter still cutting names while
  // the chip claimed it was not.
  const PRESET_KEYS = ['sales', 'eps', 'pead', 'opmDelta', 'cfoPatMin', 'mktCapMin', 'deMax', 'r40Min'] as const;
  const presetLive = PRESET_KEYS.some((k) => (filters as any)[k] != null);
  const presetCustom = presetLive && !presetOn;
  const [showPreset, setShowPreset] = useState(false);
  const PRESET_FIELDS: Array<{ k: typeof PRESET_KEYS[number]; label: string; unit: string; step: number; hint: string }> = [
    { k: 'sales', label: 'Sales YoY', unit: '%', step: 5, hint: 'Minimum revenue growth against the year-ago quarter.' },
    { k: 'eps', label: 'EPS YoY', unit: '%', step: 5, hint: 'Minimum earnings-per-share growth against the year-ago quarter.' },
    { k: 'pead', label: 'PEAD', unit: '', step: 5, hint: 'Minimum post-earnings-drift score (0-100).' },
    { k: 'opmDelta', label: 'OPM Δ', unit: 'pp', step: 1, hint: 'Minimum change in operating margin, in percentage points, against the year-ago quarter.' },
    { k: 'cfoPatMin', label: 'CFO/NI', unit: '×', step: 0.1, hint: 'Minimum cash conversion. Skipped for banks, insurers and REITs, where the ratio does not mean the same thing.' },
    { k: 'mktCapMin', label: 'Market cap', unit: '$M', step: 100, hint: 'Minimum market capitalisation in US$ millions.' },
    { k: 'deMax', label: 'Debt / equity', unit: '×', step: 0.1, hint: 'Maximum debt ÷ equity. Banks, insurers, REITs and an unknown figure pass.' },
    { k: 'r40Min', label: 'Rule of 40', unit: '', step: 5, hint: 'Quarterly revenue growth YoY + free-cash-flow margin. An unknown figure passes.' },
  ];
  const togglePreset = () => {
    setFilters((prev) => {
      if (isUsPresetActive(prev)) {
        try { localStorage.setItem(OPT_OUT_KEY, '1'); } catch {}
        return { ...US_FILTER_DEFAULT, cap: prev.cap, q: prev.q };
      }
      try { localStorage.removeItem(OPT_OUT_KEY); } catch {}
      // Turning the preset ON narrows to small+mid with it; turning it off
      // leaves the cap where the reader put it, so an explicit choice is
      // never overwritten in the direction that hides names.
      return { ...usPresetFilters(), cap: US_PRESET_CAP, q: prev.q };   // zzz1068 — any size
    });
  };

  const tierCounts = useMemo(() => ({
    BLOCKBUSTER: entries.filter((e) => e.tier === 'BLOCKBUSTER').length,
    STRONG: entries.filter((e) => e.tier === 'STRONG').length,
    drifting: entries.filter((e) => driftState(e) === 'DRIFTING').length,
  }), [entries]);

  // ── expand / collapse ──────────────────────────────────────────────────
  const toggleCard = useCallback((k: string) => {
    setOpenCards((prev) => {
      const n = new Set(prev);
      if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });
  }, []);
  // Expand-all works on the rows that pass the filters — the same set the
  // TradingView copy exports, so what you open is what you copy.
  const visibleKeys = useMemo(() => filtered.map(cardKey), [filtered]);
  const allOpen = visibleKeys.length > 0 && visibleKeys.every((k) => openCards.has(k));
  const [allAiOpen, setAllAiOpen] = useState(false);
  const aiLeft = useAiSummaryQueue();
  const toggleAll = () => {
    setOpenCards((prev) => {
      const n = new Set(prev);
      for (const k of visibleKeys) { if (allOpen) n.delete(k); else n.add(k); }
      return n;
    });
  };

  const setSortKey = (k: SortKey) => {
    if (sort === k) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else { setSort(k); setSortDir(k === 'pe' || k === 'age' ? 'asc' : 'desc'); }
  };

  const exportCsv = () => {
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    // zzz828: no 0–100 scores and no BUY/SELL words in the file either —
    // quality / inflection / engine rank / drift / RS as words, the verdict
    // as its neutral label, the cash ratio on one period (basis stated).
    const head = ['Ticker', 'Company', 'Tier', 'Now under current rules', 'Quadrant', 'Quality', 'Inflection', 'Quality read', 'Engine rank', 'Quarter', 'Filed', 'Rev YoY %', 'NI YoY %', 'EPS YoY %',
      'OPM %', 'OPM prev %', 'CFO/NI', 'CFO/NI period', 'Rule of 40', 'R40 basis', 'ROCE %', 'Post-results drift', 'Relative strength', 'Stage', '% from 52w high', 'ADDV $M', 'Mkt cap $M', 'Price', 'P/E', 'Debt / equity',
      'D1 %', 'Since %', 'Sector', 'Caveats', 'SEC'];
    const body = exportRows.map((e) => { const cr = usCashRatio(e); return [e.ticker, decodeHTMLEntities(e.company), e.tier, e.now_tier ?? '',
      e.quadrant ?? '', e.quality_score != null ? usScoreWord(e.quality_score) : '', e.inflection_score != null ? usScoreWord(e.inflection_score) : '',
      usVerdictWord(usVerdict(e).verdictLabel), usScoreWord(e.composite_score), e.quarter, e.filing_date,
      e.sales_yoy_pct?.toFixed(1), e.net_profit_yoy_pct?.toFixed(1), e.eps_yoy_pct?.toFixed(1),
      e.opm_pct?.toFixed(2), e.opm_prev_pct?.toFixed(2), cr.ratio?.toFixed(2) ?? (cr.lossMaking ? 'loss' : ''), cr.basis === 'ttm' ? 'last twelve months' : cr.basis === 'quarter' ? 'this quarter' : cr.why,
      usRule40(e)?.score, usRule40(e)?.basis, usRoce(e)?.pct,
      e.pead_score != null ? usPeadWord(e.pead_score) : '', e.rs_rating != null ? usRsWord(e.rs_rating) : '', e.stage,
      e.pct_from_52w_high?.toFixed(1), e.addv_musd?.toFixed(1), e.market_cap_musd?.toFixed(0), e.price?.toFixed(2), e.pe,
      e.is_financial ? 'n/a (financial)' : (typeof (e as any).de_ratio === 'number' ? ((e as any).de_ratio >= 99 ? 'negative equity' : (e as any).de_ratio.toFixed(2)) : ''),
      e.d1_pct?.toFixed(2), e.move_pct?.toFixed(2), e.sector, (e.caveat_tags || []).join(' | '), e.source_url].map(esc).join(','); });
    download(`us-conviction-beats-${etToday()}.csv`, [head.map(esc).join(','), ...body].join('\n'));
  };
  /**
   * COPY → TRADINGVIEW, grouped by tier.
   *
   *   ###ELITE,NASDAQ:NVDA,NASDAQ:AVGO,###BLOCKBUSTER,NYSE:KEYS,…
   *
   * Same semantics as the India tabs: descending quality order, and a name in a
   * higher group is deduped out of every lower one. Only the rows that pass the
   * filters currently applied are copied — the export is what is on screen.
   *
   * The exchange prefix is RESOLVED, never guessed: the venue comes from the
   * bench row when the payload carried one, otherwise from SEC's
   * `company_tickers_exchange.json` through /api/v1/us/exchange (cached in this
   * browser for a week). A name whose venue genuinely cannot be established is
   * still exported, as a bare ticker — a form TradingView accepts — rather than
   * being dropped or given a guessed prefix that TradingView would silently
   * discard. See lib/us-tradingview.ts.
   */
  const exportTv = useCallback(async (mode: 'copy' | 'download') => {
    if (!exportRows.length) { toast.error('Nothing passes the current filters'); return; }
    const tickers = exportRows.map((e) => e.ticker);
    // Paint from whatever is already cached, then top up over the network. A
    // failed fetch degrades to bare tickers, never to a wrong prefix.
    let venues: Record<string, string | null> = knownExchanges(tickers);
    try { venues = { ...venues, ...(await resolveExchanges(tickers)) }; } catch { /* cached half still exports */ }
    const venueFor = (e: UsConvictionEntry): string | null =>
      e.exchange ?? venues[e.ticker.toUpperCase().split('@')[0]] ?? null;
    const rowsOf = (list: UsConvictionEntry[]) => list.map((e) => ({ ticker: e.ticker, exchange: venueFor(e) }));

    // ── zzz671 — THE JUST-REPORTED COHORT LEADS THE EXPORT ────────────────
    //
    // The sections were ELITE / BLOCKBUSTER / STRONG, which sorts by how good a
    // quarter was and says nothing about WHEN. A name that reported last night
    // and one that reported in July arrive in the same block, so the list that
    // lands in TradingView cannot be read in the order the work happens —
    // fresh prints first, the standing book behind them.
    //
    // `buildTvExport` already dedupes every symbol into the FIRST section that
    // claims it, which is what makes this a reordering rather than a
    // duplication: a name that reported four days ago appears under ###NEW 10D
    // and is removed from its tier section below.
    //
    // The window matches the NEW chip on the page — `computeUsNewWindow`
    // widens past ten days when nothing reported in ten, so between earnings
    // seasons this stays useful instead of being an empty heading.
    const _newDays = newWindow?.days ?? 10;
    const _isFresh = (e: UsConvictionEntry) => {
      const d = usFilingAgeDays(e.filing_date);
      return d != null && d <= _newDays;
    };
    const _fresh = exportRows.filter(_isFresh);
    const out = buildTvExport([
      { label: `NEW ${_newDays}D`, rows: rowsOf(_fresh) },
      { label: 'ELITE', rows: rowsOf(exportRows.filter((e) => e.is_elite)) },
      { label: 'BLOCKBUSTER', rows: rowsOf(exportRows.filter((e) => e.tier === 'BLOCKBUSTER')) },
      { label: 'STRONG', rows: rowsOf(exportRows.filter((e) => e.tier === 'STRONG')) },
    ]);
    if (!out.count) { toast.error('Nothing to copy'); return; }
    const tail = out.unresolved.length
      ? ` · ${out.unresolved.length} without a venue prefix (SEC lists no exchange for ${out.unresolved.slice(0, 3).join(', ')}${out.unresolved.length > 3 ? '…' : ''})`
      : '';
    const summary = out.groups.map((g) => `${g.label} ${g.count}`).join(' · ');
    // ── SAY WHAT WAS LEFT OUT  (zzz612) ───────────────────────────────────
    //
    // The export is always the FILTERED set — what is on screen, nothing more.
    // That is the right behaviour and it was silent about it, so a list copied
    // with the Quality Preset on looks identical to one copied with filters
    // off, and a name that is on the bench but filtered out appears to have
    // vanished (or, if TradingView still holds an older paste, to have
    // appeared from nowhere). Stating the count against the whole bench makes
    // the two impossible to confuse.
    const held = fullBench.length - exportRows.length;
    const rej = filtered.length - exportRows.length + markRes.rejectedHidden.length;
    const scope = held > 0
      ? ` · ${exportRows.length} of ${fullBench.length} on the bench — ${held} excluded by the current filters${rej > 0 ? ` (incl. ${rej} you marked Rejected)` : ''}`
      : ` · the whole bench (${fullBench.length})`;

    if (mode === 'download') {
      download(`us-conviction-beats-${etToday()}-tradingview.txt`, out.text, 'text/plain');
      toast.success(`${out.count} tickers · ${summary}${scope}${tail}`);
      return;
    }
    try {
      await navigator.clipboard.writeText(out.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      toast.success(`Copied ${out.count} tickers in ${out.groups.length} section${out.groups.length === 1 ? '' : 's'} for TradingView · ${summary}${scope}${tail}`);
    } catch {
      // Clipboard permission denied (or an insecure origin). Fall back to the
      // file so the export still reaches the user.
      download(`us-conviction-beats-${etToday()}-tradingview.txt`, out.text, 'text/plain');
      toast.error('Clipboard blocked — downloaded the list as a file instead');
    }
  }, [exportRows, filtered.length, markRes.rejectedHidden.length, newWindow, fullBench.length]);

  return (
    <DebtEquityContext.Provider value={deIdx}>
    <div style={{ padding: 20, maxWidth: 1500, margin: '0 auto', ...deskNumerals }}>
      {/* ═══ STATE FIRST, DOCUMENTATION SECOND  (zzz653) ═══════════════════
          A paragraph explaining what a bench is sat where the numbers should
          be, and two hundred and fifty pixels of preamble stood between
          opening this page and seeing a single name. The explanation is not
          deleted — it is one click away, and it remembers whether you wanted
          it open. What takes its place is the state of the book, which is what
          a desk actually opens with. */}
      {!analyticsOn && <TrendControl gate={gate} symbols={benchSymbols} />}
      <div role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {([[false, '🏅 Bench'], [true, '📊 Conviction Analytics']] as const).map(([v, l]) => (
          <button key={l} type="button" role="tab" aria-selected={analyticsOn === v} onClick={() => setAnalyticsOn(v)}
            style={{ cursor: 'pointer', fontSize: 13, fontWeight: 800, padding: '6px 14px', borderRadius: 8, border: `1px solid ${analyticsOn === v ? 'var(--mc-accent, #2453c4)' : 'var(--mc-border-1, #dde2e8)'}`, background: analyticsOn === v ? 'rgba(36,83,196,0.08)' : 'transparent', color: analyticsOn === v ? 'var(--mc-accent, #2453c4)' : 'var(--mc-text-2)' }}>{l}</button>
        ))}
      </div>
      {analyticsOn ? <ConvictionAnalyticsPanel market="US" entries={fullBench} gate={gate} /> : (<>
      <DeskHeader
        icon="🏅" title="US Conviction Beats"
        tagline="NYSE · NASDAQ"
        storageKey="us-conviction"
        stats={[
          { value: entries.length, label: gate.stage.enabled ? 'after trend filters' : gate.enabled ? 'after EMA filter' : 'on the bench', hint: 'Bench filings before the other criteria. Archived quarters count separately.' },
          { value: confCounts.aligned || 0, label: 'aligned', color: (confCounts.aligned || 0) > 0 ? '#22C55E' : undefined,
            onClick: () => setConfFilter(confFilter === 'aligned' ? null : 'aligned'),
            hint: 'A qualifying quarter inside a theme the rotation board rates BUY or EARLY BUY — the filing and the tape pointing the same way. Click to filter.' },
          { value: confCounts.against || 0, label: 'tape against', color: (confCounts.against || 0) > 0 ? '#EF4444' : undefined,
            onClick: () => setConfFilter(confFilter === 'against' ? null : 'against'),
            hint: 'The quarter qualifies and the theme is rated TRIM or AVOID — real prints nobody is paying for right now. Click to filter.' },
          { value: filtered.length, label: 'passing filters', hint: 'What survives every chip and threshold currently set.' },
          ...(usNotChecked.length > 0 ? [{
            value: usNotChecked.length, label: 'not checked (figure missing)', color: '#94A3B8',
            hint: `Shown, not failed: a criterion's figure is missing for these names, and unknown is not a fail — ${usNotChecked.slice(0, 40).map((e) => `${e.ticker}: ${(usCheckOf.get(e)?.missing || []).join(', ')} missing`).join(' · ')}`,
          }] : []),
          ...(maUnverified > 0 ? [{
            value: maUnverified, label: 'trend unverified', color: '#F59E0B',
            hint: `${maUnverified} of the names passing the filters were benched before the 50-day distance was captured, so the trend gate could not test them and let them through rather than dropping them. Each sweep re-prices older entries, so this falls to zero on its own.`,
          }] : []),
          ...(tierCounts.drifting > 0 ? [{
            value: tierCounts.drifting, label: 'drifting', color: '#EF4444',
            hint: 'Top-tier names down more than 12% since their print.',
          }] : []),
        ]}
        right={
          <Link href="/us-earnings-opportunities" prefetch style={{ fontSize: 'var(--mc-text-xs)', fontWeight: 700, padding: '3px 10px', borderRadius: 999, border: '1px solid #F59E0B', color: '#F59E0B', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Star className="w-3 h-3" /> US Earnings Opportunities →
          </Link>
        }
        about={<>
          The bench of US names that graded BLOCKBUSTER or STRONG. It accumulates on its own from every graded window,
          demotes a name automatically when a later quarter drops out of the top tiers, and re-prices older entries on
          each sweep. Stored in this browser — nothing is sent anywhere. Educational, not investment advice.
          <br /><br />
          <b>Aligned</b> and <b>tape against</b> come from joining this bench to the rotation board: a name is aligned when its own
          filing put it in a hunting bucket AND the board rates its theme a buy. Neither page can say that alone, and the
          disagreement is worth more than the agreement — a real print into a falling theme is the setup that grinds sideways
          for a year.
        </>}
      />

      {/* ── BENCH CONTROLS ─────────────────────────────────────────────────
          Its own bar, above the filters, because the two actions that rebuild
          this page used to live at the tail of a wrapping status strip full of
          zeroes — findable only if you already knew they were there. Reload,
          how far back to reload, and clear are one row now. */}
      <PhoneFold label="Reload and window">
      <div style={{
        display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12,
        padding: '10px 12px', borderRadius: 'var(--mc-radius)',
        backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-bg-4)',
      }}>
        <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.3, color: 'var(--mc-text-3)' }}>BENCH</span>
        <button onClick={() => sweepWindow()} disabled={sweeping}
          title="Re-grade every session in the window and re-price the older names. Sessions already scanned are read from the local cache, so this is fast after the first run."
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px',
            borderRadius: 999, border: '1px solid var(--mc-cyan)',
            background: sweeping ? 'var(--mc-bg-3)' : 'var(--mc-cyan)',
            color: sweeping ? 'var(--mc-text-2)' : '#04121A', fontWeight: 800,
            fontSize: 'var(--mc-text-xs)', cursor: sweeping ? 'default' : 'pointer',
          }}>
          <RefreshCw className="w-3 h-3" style={{ animation: sweeping ? 'spin 1s linear infinite' : undefined }} />
          {sweeping ? 'Reloading…' : 'Reload bench'}
        </button>
        <span style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-3)' }}>back</span>
        {WINDOWS.map(([label, n]) => (
          <button key={n} onClick={() => setBenchWindow(n)} disabled={sweeping}
            title={`${n} trading sessions`}
            style={chip(benchWindow === n)}>{label}</button>
        ))}
        <span style={{ flex: 1 }} />
        <button onClick={() => {
          if (confirm(`Clear the bench and rebuild it from the last ${WINDOWS.find(([, n]) => n === benchWindow)?.[0] ?? benchWindow + ' sessions'}?\n\nCleared entries move to the recycle bin and can be restored.`)) {
            void sweepWindow({ wipe: true });
          }
        }} disabled={sweeping} style={chip(false, '#F59E0B')}
          title="Empty the bench, then rebuild it from scratch over the window — the one button for 'start again'">
          ♻ Clear + reload
        </button>
        <button onClick={() => {
          if (confirm('Clear the entire US bench? Entries move to the recycle bin and can be restored.')) { clearUsConviction(); reload(); }
        }} disabled={sweeping} style={chip(false, '#EF4444')}>Clear all</button>
        {binCount > 0 && (
          <button onClick={() => { restoreUsConvictionBin(); reload(); }} style={chip(false)}>
            <Undo2 className="w-3 h-3" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Restore {binCount}
          </button>
        )}
        <button onClick={() => { if (confirm('Re-download every session from SEC EDGAR, ignoring the local cache? This takes several minutes.')) void sweepWindow({ hard: true }); }}
          disabled={sweeping} style={chip(false)}
          title="Ignore the cached sessions and re-read them all from EDGAR. Only needed if you think a cached session is wrong.">
          ⟳ Hard re-scan
        </button>
      </div>
      </PhoneFold>

      {/* ── quality preset + quick toggles ── */}
      <PhoneFold label="Filters and quality preset" note={`${filtered.length} of ${entries.length} shown`}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <button onClick={togglePreset}
          title={`Sales YoY ≥${US_PRESET.sales}% · EPS YoY ≥${US_PRESET.eps}% · PEAD ≥${US_PRESET.pead} · OPM Δ ≥${US_PRESET.opmDelta}pp · CFO/NI ≥${US_PRESET.cfoPatMin} — operating cash and net income over the SAME period, the last twelve months where the filing gives four quarters, else this quarter; a missing ratio is shown as not checked, a loss fails (skipped for banks, insurers and REITs) · Market cap ≥ $${US_PRESET.mktCapMinMusd}M · debt ÷ equity ≤ ${US_PRESET.deMax} (banks, insurers, REITs and unknown pass) · Rule of 40 ≥ ${US_PRESET.r40Min} (quarterly revenue growth YoY + free-cash-flow margin; unknown passes) · not low float or low turnover (float at least 30% and worth at least $150M, at least $3M traded a day, at least 0.1% of the float trading a day; unknown passes) · price above BOTH its 50-day and 200-day averages · Quality read ${US_PRESET.verdicts.map((v) => usVerdictWord(v)).join(' / ')}. No promoter-pledge gate — that concept does not exist in US markets. The 200-day leg falls back to the Weinstein stage for entries benched before the figure was captured (stages 2 and 3 are above it); the 50-day leg has no fallback, so an entry carrying neither passes it and is counted as unverified rather than silently dropped.`}
          style={{ fontSize: 'var(--mc-text-xs)', fontWeight: 800, padding: '7px 12px', borderRadius: 999, cursor: 'pointer', border: '1px solid #F59E0B', color: '#F59E0B', backgroundColor: presetOn ? 'color-mix(in srgb, #F59E0B 14%, transparent)' : 'var(--mc-bg-2)' }}>
          ⚡ QUALITY PRESET · Sales≥{filters.sales ?? US_PRESET.sales} · EPS≥{filters.eps ?? US_PRESET.eps} · PEAD≥{filters.pead ?? US_PRESET.pead} · OPM Δ≥{filters.opmDelta ?? US_PRESET.opmDelta} · CFO/NI≥{filters.cfoPatMin ?? US_PRESET.cfoPatMin} · MktCap≥${filters.mktCapMin ?? US_PRESET.mktCapMinMusd}M · D/E≤{filters.deMax ?? US_PRESET.deMax} · R40≥{filters.r40Min ?? US_PRESET.r40Min} · &gt;50DMA · &gt;200DMA{' '}
          {presetOn ? '✓ ON' : presetCustom ? '✓ ON · customised' : '· OFF — click to enable'}
        </button>
        {/* zzz1207 — Stage 2 yes / no (weekly Stage Analysis), part of the preset and remembered */}
        {gate.stage.enabled ? (savedFilters.stage2 && <small>Weekly Stage 2 overrides the saved stage choice while checked.</small>) : <span data-testid="us-cb-stage2" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}
          title="Weekly Stage Analysis (the Stage Analysis page's own rules, completed weeks only). A company with no stage yet passes neither Yes nor No.">
          <span style={{ fontSize: 10.5, color: 'var(--mc-text-3)', fontWeight: 700 }}>Stage 2:</span>
          {STAGE2_PICKS.map((o) => {
            const on = (filters.stage2 ?? 'any') === o.v;
            const n = entries.filter((e) => passesUsConvictionFilter(e, { ...filters, stage2: o.v === 'any' ? null : o.v })).length;
            return (
              <button key={o.v} title={o.title} onClick={() => { writeStage2('US', o.v); setFilters((prev) => ({ ...prev, stage2: o.v === 'any' ? null : o.v })); }}
                style={{ ...chip(on, '#10B981'), borderRadius: 999 }}>{o.label} {n}</button>
            );
          })}
          {(() => { const unk = entries.filter((e) => stageOf(e).st == null).length; return unk ? <span style={{ fontSize: 10.5, color: 'var(--mc-text-4)' }}>· stage unknown {unk}</span> : null; })()}
        </span>}
        <MomentumChip on={emOnly} ai={aiCols} n={filteredPre.length} onClick={() => setEmOnly((v) => !v)} />
        {/* Deliberately a SEPARATE control. Folding "show the numbers" into the
            same click as "turn it on" means a reader cannot look without also
            changing what they are looking at. */}
        <button onClick={() => setShowPreset((v) => !v)}
          title={showPreset ? 'Hide the preset thresholds' : 'Show and edit the preset thresholds'}
          style={{ ...chip(showPreset, '#F59E0B'), borderRadius: 999 }}>
          {showPreset ? '▾ hide thresholds' : '▸ show thresholds'}
        </button>
        {/* The thresholds, editable in place. Every change is live — the count
            beside each field is how many names that gate alone would leave, so
            the reader can see which number is doing the cutting BEFORE they
            change it, rather than discovering it afterwards from an empty
            list. Blank means the gate is off, which is a real and useful
            state: the preset minus its cash-conversion test is a sensible
            thing to want. */}
        {showPreset && (
          <div style={{
            width: '100%', marginTop: 2, padding: '11px 13px', borderRadius: 'var(--mc-radius)',
            border: '1px solid color-mix(in srgb, #F59E0B 35%, transparent)',
            backgroundColor: 'color-mix(in srgb, #F59E0B 6%, transparent)',
          }}>
            <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', marginBottom: 9, lineHeight: 1.55 }}>
              These six gates are the preset. They are a judgement, not a law — change any of them and the bench re-filters at once.
              Clear a box to switch that gate off entirely. The count beside each is how many of your <b style={{ color: 'var(--mc-text-1)' }}>{entries.length}</b> bench
              names pass <i>that gate alone</i>, so you can see which one is doing the cutting.
              {presetCustom && <> <b style={{ color: '#F59E0B' }}>Currently customised</b> — the chip stays on because the gates are still live.</>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(168px,1fr))', gap: 9 }}>
              {PRESET_FIELDS.map(({ k, label, unit, step, hint }) => {
                const v = (filters as any)[k] as number | null;
                const alone = countGateAlone(k, v);
                return (
                  <label key={k} title={hint} style={{ display: 'block', fontSize: 'var(--mc-text-xs)' }}>
                    <div style={{ color: 'var(--mc-text-3)', fontWeight: 700, marginBottom: 3 }}>
                      {label} {k === 'deMax' ? '≤' : '≥'}{unit === '$M' ? ' $' : ' '}<span style={{ color: 'var(--mc-text-1)' }}>{v ?? '—'}</span>{unit !== '$M' ? unit : 'M'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="number" step={step} value={v ?? ''} placeholder="off"
                        onChange={(ev) => {
                          const raw = ev.target.value;
                          const num = raw === '' ? null : Number(raw);
                          setFilters((prev) => ({ ...prev, [k]: raw === '' ? null : (Number.isFinite(num as number) ? num : (prev as any)[k]) }));
                          // Editing a threshold is a deliberate act: it must not
                          // be undone by the auto-apply on the next visit.
                          try { localStorage.removeItem(OPT_OUT_KEY); } catch { /* ignore */ }
                        }}
                        style={{
                          width: '100%', padding: '5px 7px', borderRadius: 6, fontSize: 'var(--mc-text-xs)',
                          border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-1)', color: 'var(--mc-text-0)',
                        }} />
                      <span title={`${alone} of ${entries.length} bench names pass this gate on its own`}
                        style={{ fontSize: 10, color: alone === 0 ? 'var(--mc-bearish,#EF4444)' : 'var(--mc-text-4)', fontFamily: 'ui-monospace,monospace', whiteSpace: 'nowrap' }}>
                        {alone}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button onClick={() => setFilters((prev) => ({ ...prev, ...usPresetFilters(), cap: prev.cap, q: prev.q }))}
                style={chip(false, '#F59E0B')}>↺ Reset to preset defaults</button>
              <button onClick={() => setFilters((prev) => {
                const next: any = { ...prev };
                for (const k of PRESET_KEYS) next[k] = null;
                next.verdicts = null;
                try { localStorage.setItem(OPT_OUT_KEY, '1'); } catch { /* ignore */ }
                return next;
              })} style={chip(false)}>Clear preset criteria</button>
              <span style={{ fontSize: 10.5, color: 'var(--mc-text-4)' }}>
                Quality-read gate: {US_PRESET.verdicts.map((v) => usVerdictWord(v)).join(' / ')}{filters.verdicts ? '' : ' — currently off'}. No promoter-pledge gate — that concept does not exist in US markets.
              </span>
            </div>
          </div>
        )}
        <button onClick={() => setFilters((p) => ({ ...p, newOnly: !p.newOnly }))} style={chip(filters.newOnly, '#10B981')}>
          NEW · {newWindow.days}d{newWindow.widened ? ' (widened from 10d)' : ''} ({newWindow.count})
        </button>
        <button onClick={() => setFilters((p) => ({ ...p, elite: !p.elite }))} style={chip(filters.elite, '#F59E0B')}>⭐ ELITE ({countWith({ elite: true })})</button>
        <button onClick={() => setFilters((p) => ({ ...p, multibagger: !p.multibagger }))} style={chip(filters.multibagger, '#8B5CF6')}>💎 MULTIBAGGER ({countWith({ multibagger: true })})</button>
        <button onClick={() => setFilters((p) => ({ ...p, rule40: !p.rule40 }))} style={chip(filters.rule40, '#10B981')}
          title="Revenue growth % + free-cash-flow margin %, both trailing twelve months, at or above 40. A name whose filing does not support the arithmetic is cut, never assumed to pass.">
          ⚡ RULE OF 40 ({countWith({ rule40: true })})
        </button>
        <button onClick={() => setFilters((p) => ({ ...p, roce20: !p.roce20 }))} style={chip(filters.roce20, '#10B981')}
          title="Trailing-twelve-month operating income ÷ (total assets − current liabilities), at or above 20%. Not computed for a filer with no classified balance sheet — a bank's current liabilities are its deposits.">
          🏭 ROCE ≥20% ({countWith({ roce20: true })})
        </button>
        {/* THE SECOND AXIS, as two chips and not four — the same decision as the
            Opportunities tab, for the same reason. REJECT is a thing you filter
            OUT rather than in, and QUALITY asks almost exactly what the two
            chips to the left of it already ask. */}
        <button onClick={() => setFilters((p) => ({ ...p, turnaround: !p.turnaround }))}
          style={chip(filters.turnaround, QUADRANT_META['TURNAROUND ACCELERATOR'].color)}
          title={QUADRANT_META['TURNAROUND ACCELERATOR'].tagline}>
          {QUADRANT_META['TURNAROUND ACCELERATOR'].icon} TURNAROUND ACCELERATOR ({countWith({ turnaround: true })})
        </button>
        <button onClick={() => setFilters((p) => ({ ...p, compounder: !p.compounder }))}
          style={chip(filters.compounder, QUADRANT_META.COMPOUNDER.color)}
          title={QUADRANT_META.COMPOUNDER.tagline}>
          {QUADRANT_META.COMPOUNDER.icon} COMPOUNDER ({countWith({ compounder: true })})
        </button>
        <button onClick={() => setShowAdv((v) => !v)} style={chip(showAdv)}>{showAdv ? '▴ Hide detail filters' : '▾ Detail filters'}</button>
      </div>

      {/* ── detail filters (every gate the engine enforces, with live counts) ── */}
      {showAdv && (
        <div style={{ padding: 12, borderRadius: 'var(--mc-radius)', backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <ChipRow label="Revenue YoY ≥" value={filters.sales} opts={[10, 15, 20, 30, 50]} fmt={(v) => `${v}%`} onSet={(v) => setFilters((p) => ({ ...p, sales: v }))} count={(v) => countWith({ sales: v })} />
          <ChipRow label="Net income YoY ≥" value={filters.pat} opts={[10, 25, 50, 100]} fmt={(v) => `${v}%`} onSet={(v) => setFilters((p) => ({ ...p, pat: v }))} count={(v) => countWith({ pat: v })} />
          <ChipRow label="EPS YoY ≥" value={filters.eps} opts={[15, 25, 40, 75]} fmt={(v) => `${v}%`} onSet={(v) => setFilters((p) => ({ ...p, eps: v }))} count={(v) => countWith({ eps: v })} />
          <ChipRow label="OPM Δ ≥" value={filters.opmDelta} opts={[-2, 0, 1, 3, 5]} fmt={(v) => `${v >= 0 ? '+' : ''}${v}pp`} onSet={(v) => setFilters((p) => ({ ...p, opmDelta: v }))} count={(v) => countWith({ opmDelta: v })} />
          <ChipRow label="OPM ≥" value={filters.opmMin} opts={[0, 5, 10, 15, 20, 30]} fmt={(v) => `${v}%`} onSet={(v) => setFilters((p) => ({ ...p, opmMin: v }))} count={(v) => countWith({ opmMin: v })} />
          <ChipRow label="CFO/NI ≥" value={filters.cfoPatMin} opts={[0.5, 0.7, 0.8, 1, 1.2]} fmt={(v) => `${v}×`} onSet={(v) => setFilters((p) => ({ ...p, cfoPatMin: v }))} count={(v) => countWith({ cfoPatMin: v })} />
          <ChipRow label="Post-results drift at least" value={filters.pead} opts={[40, 60, 70, 80]} fmt={(v) => (v >= 80 ? 'very strong' : v >= 70 ? 'strong' : v >= 60 ? 'firm' : 'some')} onSet={(v) => setFilters((p) => ({ ...p, pead: v }))} count={(v) => countWith({ pead: v })} />
          <ChipRow label="Engine rank at least" value={filters.score} opts={[60, 70, 78, 85]} fmt={(v) => (v >= 85 ? 'top' : v >= 78 ? 'very strong' : v >= 70 ? 'strong' : 'fair')} onSet={(v) => setFilters((p) => ({ ...p, score: v }))} count={(v) => countWith({ score: v })} />
          <ChipRow label="Mkt cap ≥" value={filters.mktCapMin} opts={[300, 1000, 2000, 5000, 10000]} fmt={(v) => (v >= 1000 ? `$${v / 1000}B` : `$${v}M`)} onSet={(v) => setFilters((p) => ({ ...p, mktCapMin: v }))} count={(v) => countWith({ mktCapMin: v })} />
          <ChipRow label="P/E ≤" value={filters.peMax} opts={[15, 20, 30, 40]} fmt={(v) => `${v}×`} onSet={(v) => setFilters((p) => ({ ...p, peMax: v }))} count={(v) => countWith({ peMax: v })} />
          {/* zzz1068 — D/E MAX. Banks / insurers / REITs and an unknown D/E pass (not a fail). */}
          <ChipRow label="D/E MAX" value={filters.deMax ?? null} opts={DE_MAX_OPTIONS.map((o) => o.v)} fmt={(v) => `≤${v}`} onSet={(v) => setFilters((p) => ({ ...p, deMax: v }))} count={(v) => countWith({ deMax: v })} />
          {/* zzz1238 — Rule of 40 floor (quarterly revenue growth YoY + FCF margin; unknown passes). 40 is in the preset. */}
          <ChipRow label="Rule of 40 ≥" value={filters.r40Min ?? null} opts={[20, 40, 60]} fmt={(v) => `${v}`} onSet={(v) => setFilters((p) => ({ ...p, r40Min: v }))} count={(v) => countWith({ r40Min: v })} />
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={rowLabel}>Quality read</span>
            {VERDICTS.map((v) => {
              const on = (filters.verdicts || []).includes(v);
              return (
                <button key={v} onClick={() => setFilters((p) => {
                  const cur = p.verdicts || [];
                  const next = on ? cur.filter((x) => x !== v) : [...cur, v];
                  return { ...p, verdicts: next.length ? next : null };
                })} style={chip(on, VERDICT_COLOR[v])}>{usVerdictWord(v)} ({countWith({ verdicts: [v] })})</button>
              );
            })}
            <button onClick={() => setFilters((p) => ({ ...p, verdicts: null }))} style={chip(!filters.verdicts)}>Any</button>
          </div>
          {sectors.length > 0 && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={rowLabel}>Sector</span>
              <button onClick={() => setFilters((p) => ({ ...p, sector: null }))} style={chip(!filters.sector)}>All</button>
              {sectors.slice(0, 14).map(([s, n]) => (
                <button key={s} onClick={() => setFilters((p) => ({ ...p, sector: p.sector === s ? null : s }))} style={chip(filters.sector === s, '#22D3EE')}>{s} ({n})</button>
              ))}
            </div>
          )}
        </div>
      )}
      </PhoneFold>

      {/* ═══ CONFLUENCE — THE ANSWER, BEFORE THE EVIDENCE  (zzz651) ════════
          The bench has always opened with a hundred-row table and left the
          reader to find the four names that matter. An institutional desk
          leads with the call and keeps the evidence underneath it, because
          the person reading has ninety seconds, not ninety minutes.

          What makes this a call and not a summary: every name here cleared
          BOTH independent tests — its own filing changed the earning power,
          AND the rotation board rates its neighbourhood a buy. Neither tab
          could say this alone. The two disagreements are one click away and
          deliberately not hidden: a screen that shows only its agreements is
          a screen that flatters you. */}
      <PhoneFold label="Theme agreement and process" note="which names agree">
      {tvTimedOut && tvLoading0 && (
        <div data-testid="us-cb-theme-timeout" style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-3)', marginBottom: 8 }}>
          Theme reading (aligned / tape against): not available — the rotation board did not answer within 30 seconds. Every other part of the page is unaffected.
        </div>
      )}
      {entries.length > 0 && !tvLoading && (
        <div style={{
          padding: 13, borderRadius: 'var(--mc-radius)', marginBottom: 12,
          backgroundColor: 'var(--mc-bg-1)',
          border: `1px solid ${aligned.length ? 'rgba(34,197,94,0.35)' : 'var(--mc-bg-4)'}`,
          borderLeft: `3px solid ${aligned.length ? '#22C55E' : 'var(--mc-bg-4)'}`,
        }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 9, flexWrap: 'wrap', marginBottom: 7 }}>
            <span style={{ fontSize: 12.5, fontWeight: 900, color: 'var(--mc-text-0)', letterSpacing: 0.3 }}>
              🎯 CONFLUENCE — the filing and the tape agreeing
            </span>
            <span style={{ fontSize: 10.5, color: 'var(--mc-text-3)' }}>
              a qualifying quarter, inside a theme the rotation board rates BUY or EARLY BUY
            </span>
          </div>

          {aligned.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--mc-text-2)', lineHeight: 1.6 }}>
              <b style={{ color: '#F59E0B' }}>Nothing is aligned in this window.</b> Every qualifying
              print is sitting in a theme the board does not currently rate a buy. That is a real
              finding and not a gap — it usually means the market has rotated away from wherever the
              good quarters happen to be landing, and the honest response is to wait rather than to
              relax one of the two tests.
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {aligned.slice(0, 8).map((e) => {
                const c = confOf(e);
                return (
                  <button key={`${e.ticker}|${e.filing_date}`}
                    onClick={() => { setConfFilter('aligned'); setOpenCards((p) => { const n = new Set(p); n.add(cardKey(e)); return n; }); }}
                    title={c.line}
                    style={{
                      textAlign: 'left', cursor: 'pointer', borderRadius: 8, padding: '7px 10px',
                      background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.32)',
                      minWidth: 150,
                    }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 900, color: 'var(--mc-text-0)', fontFamily: 'ui-monospace,monospace' }}>{e.ticker}</span>
                    </div>
                    <div style={{ fontSize: 9.5, color: 'var(--mc-text-2)', marginTop: 2 }}>
                      {c.theme?.emoji} {c.theme?.name} · <b style={{ color: c.theme?.verdictColor }}>{c.theme?.verdict}</b>
                    </div>
                  </button>
                );
              })}
              {aligned.length > 8 && (
                <button onClick={() => setConfFilter('aligned')} style={{ cursor: 'pointer', borderRadius: 8, padding: '7px 10px', background: 'transparent', border: '1px dashed var(--mc-bg-4)', color: 'var(--mc-text-3)', fontSize: 10.5, fontWeight: 800 }}>
                  +{aligned.length - 8} more →
                </button>
              )}
            </div>
          )}

          {/* HOW MANY BETS IS THIS SHORTLIST REALLY MAKING  (zzz663) */}
          {aligned.length > 0 && alignedConcentration.inTopEight >= 3 && alignedConcentration.heaviestTheme && (
            <div style={{ marginTop: 8, fontSize: 11, color: 'var(--mc-caution,#F59E0B)', lineHeight: 1.6 }}>
              <b>⧉ {alignedConcentration.inTopEight} of the eight above are {alignedConcentration.heaviestTheme.emoji} {alignedConcentration.heaviestTheme.name}.</b>{' '}
              <span style={{ color: 'var(--mc-text-2)' }}>
                A theme is rated as one thing, so every qualifying name inside it turns green on the same day — this strip can read as eight
                confirmations when it is one theme wearing {alignedConcentration.inTopEight} tickers. The {aligned.length} aligned names spread across{' '}
                {alignedConcentration.themes} theme{alignedConcentration.themes === 1 ? '' : 's'} in total, so the diversification is further down the list, not at the top of it.
              </span>
            </div>
          )}

          {/* The two disagreements, as first-class chips rather than an
              afterthought — each one is a distinct and expensive mistake. */}
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 9, paddingTop: 8, borderTop: '1px solid var(--mc-bg-4)' }}>
            {([
              ['aligned', `${confCounts.aligned || 0} aligned`, '#22C55E', 'A qualifying quarter inside a theme rated BUY or EARLY BUY. The only combination that is a position rather than an argument.'],
              ['against', `${confCounts.against || 0} tape against`, '#EF4444', 'The quarter qualifies and the theme is rated TRIM or AVOID. A real print into a falling theme is the setup that grinds sideways for a year — it needs a reason the company escapes its own sector.'],
              ['orphan', `${confCounts.orphan || 0} theme only`, '#F59E0B', 'The theme is rated a buy but this company\u2019s own filing did not qualify it as a place to hunt. A bet on the theme carrying a business that has not itself changed — a trade, not a holding.'],
              ['neutral', `${confCounts.neutral || 0} neither`, '#94A3B8', 'Neither the filing nor the tape is arguing strongly.'],
              ['unknown', `${confCounts.unknown || 0} no theme`, '#64748B', 'Not matched to a tracked rotation theme — judge on the filing alone.'],
            ] as const).map(([k, label, col, hint]) => (
              <button key={k} title={hint} onClick={() => setConfFilter(confFilter === k ? null : (k as ConfluenceKind))}
                style={{
                  fontSize: 10.5, fontWeight: 800, padding: '4px 10px', borderRadius: 6, cursor: 'pointer',
                  border: `1px solid ${confFilter === k ? col : 'var(--mc-bg-4)'}`,
                  background: confFilter === k ? `${col}22` : 'transparent',
                  color: confFilter === k ? col : 'var(--mc-text-2)',
                }}>{label}</button>
            ))}
            {confFilter && (
              <button onClick={() => setConfFilter(null)} style={{ fontSize: 10.5, fontWeight: 800, padding: '4px 10px', borderRadius: 6, cursor: 'pointer', border: '1px solid var(--mc-bg-4)', background: 'transparent', color: 'var(--mc-text-3)' }}>clear</button>
            )}
          </div>
        </div>
      )}

      {/* ═══ THE PROCESS · THE FUNNEL AND THE FIVE BUCKETS  (zzz630) ═══════
          "Earnings strength ≠ future multibagger" cannot be carried by one
          tier: BLOCKBUSTER is handed to a structural compounder and to a
          commodity business at the top of its cycle alike. The staircase below
          is where the field actually collapses, and each step is clickable so
          the claim can be checked rather than believed. */}
      {entries.length > 0 && (
        <div style={{ padding: 12, borderRadius: 'var(--mc-radius)', backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: 0.5, color: 'var(--mc-text-2)' }}>🧭 THE PROCESS — where the field collapses</span>
            {(bucketFilter || funnelStop) && (
              <button onClick={() => { setBucketFilter(null); setFunnelStop(null); }}
                style={{ fontSize: 10.5, fontWeight: 800, padding: '3px 9px', borderRadius: 6, cursor: 'pointer', border: '1px solid var(--mc-bg-4)', background: 'transparent', color: 'var(--mc-text-3)' }}>
                clear process filter
              </button>
            )}
          </div>
          {/* the staircase */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 9 }}>
            {funnel.stages.map((st, i) => {
              const on = funnelStop === st.key;
              const pct = funnel.stages[0].survivors.length ? (st.survivors.length / funnel.stages[0].survivors.length) : 0;
              return (
                <button key={st.key} onClick={() => setFunnelStop(on ? null : st.key)} title={`${st.test}${st.dropped ? `\n\n${st.dropped} dropped at this step.` : ''}`}
                  style={{
                    flex: '1 1 130px', minWidth: 118, textAlign: 'left', cursor: 'pointer',
                    padding: '7px 9px', borderRadius: 8,
                    border: `1px solid ${on ? 'var(--mc-cyan)' : 'var(--mc-bg-4)'}`,
                    background: on ? 'color-mix(in srgb, var(--mc-cyan) 12%, transparent)' : 'var(--mc-bg-2)',
                  }}>
                  <div style={{ fontSize: 9, color: 'var(--mc-text-3)', letterSpacing: 0.3 }}>{i === 0 ? 'START' : `STEP ${i}`}</div>
                  <div style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--mc-text-0)', lineHeight: 1.3, margin: '1px 0 3px' }}>{st.label}</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                    <span style={{ fontSize: 16, fontWeight: 900, fontFamily: 'ui-monospace,monospace', color: on ? 'var(--mc-cyan)' : 'var(--mc-text-0)' }}>{st.survivors.length}</span>
                    {st.dropped > 0 && <span style={{ fontSize: 9.5, color: '#F87171' }}>−{st.dropped}</span>}
                  </div>
                  <div style={{ height: 3, borderRadius: 2, background: 'var(--mc-bg-4)', marginTop: 4 }}>
                    <div style={{ height: '100%', width: `${Math.round(pct * 100)}%`, borderRadius: 2, background: on ? 'var(--mc-cyan)' : 'var(--mc-text-3)' }} />
                  </div>
                </button>
              );
            })}
          </div>
          {/* the five buckets — click to see one */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 10, color: 'var(--mc-text-3)', fontWeight: 800 }}>Which kind of quarter:</span>
            {(['A', 'B', 'C', 'D', 'E', 'F', '?'] as BucketId[]).map((b) => {
              const meta = BUCKET_META[b];
              const n = bucketCounts[b] || 0;
              if (!n) return null;
              const on = bucketFilter === b;
              return (
                <button key={b} onClick={() => setBucketFilter(on ? null : b)} title={meta.blurb}
                  style={{
                    fontSize: 10, fontWeight: 800, padding: '3px 9px', borderRadius: 6, cursor: 'pointer',
                    border: `1px solid ${on ? meta.color : `${meta.color}55`}`,
                    background: on ? `${meta.color}26` : 'transparent', color: meta.color,
                  }}>
                  {b !== 'F' && b !== '?' ? `${b} · ` : ''}{meta.short} ({n})
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: 9.5, color: 'var(--mc-text-3)', marginTop: 7, lineHeight: 1.55 }}>
            {funnelStop
              ? funnel.stages.find((x) => x.key === funnelStop)?.test
              : 'Each step is a filter with a stated test; the number is what survived it. Click a step or a bucket to see exactly those names — the staircase is checkable, not decorative. Every classification is on the card, with the reasons that produced it and what argued against it.'}
          </div>
        </div>
      )}

      {/* Top-tier names the size filter is holding back, named rather than
          silently dropped — and one click from being shown. */}
      {hiddenBySize.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '9px 12px', marginBottom: 10, borderRadius: 'var(--mc-radius)', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.35)' }}>
          <span style={{ fontSize: 11.5, color: 'var(--mc-text-1)' }}>
            <b style={{ color: '#F59E0B' }}>{hiddenBySize.length} BLOCKBUSTER / STRONG name{hiddenBySize.length > 1 ? 's are' : ' is'} hidden by the size filter</b> — they pass every other gate you have set and are only out because the cap chip is on <b>{String(filters.cap).toUpperCase()}</b>:{' '}
            <span style={{ fontFamily: 'ui-monospace,monospace', color: 'var(--mc-text-0)' }}>{hiddenBySize.slice(0, 14).map((e) => e.ticker).join(' · ')}{hiddenBySize.length > 14 ? ` · +${hiddenBySize.length - 14} more` : ''}</span>
          </span>
          <button onClick={() => setFilters((p) => ({ ...p, cap: 'all' }))}
            style={{ fontSize: 11, fontWeight: 800, padding: '5px 11px', borderRadius: 7, cursor: 'pointer', border: '1px solid rgba(245,158,11,0.6)', background: 'transparent', color: '#F59E0B', whiteSpace: 'nowrap' }}>
            Show all sizes
          </button>
        </div>
      )}
      </PhoneFold>

      {/* ── filters row ── */}
      <PhoneFold label="Search, size, sort and export">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, borderRadius: 'var(--mc-radius)', backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)', marginBottom: 14 }}>
        <input value={filters.q}
          onChange={(e) => { lookupVersion.current++; setFilters((p) => ({ ...p, q: e.target.value })); setLookup({ state: 'idle' }); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && filters.q.trim() && !onBench && lookup.state !== 'busy') void lookupTicker(filters.q); }}
          placeholder="Search ticker or company… (Enter to grade one that isn't here)"
          style={{ fontSize: 'var(--mc-text-xs)', padding: '6px 10px', borderRadius: 999, minWidth: 200, border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-2)', color: 'var(--mc-text-0)' }} />
        <span style={rowLabel}>Cap</span>
        {[['all', 'All'], ['u30', 'Under $30B'], ['smid', 'Small+Mid'], ['small', 'Small'], ['mid', 'Mid'], ['large', 'Large'], ['mega', 'Mega']].map(([v, l]) => (
          <button key={v} onClick={() => setFilters((p) => ({ ...p, cap: v }))} style={chip(filters.cap === v)}>{l} ({countWith({ cap: v })})</button>
        ))}
        <span style={rowLabel}>Tier</span>
        {['BLOCKBUSTER', 'STRONG'].map((t) => {
          const on = (filters.tiers || []).includes(t);
          return (
            <button key={t} onClick={() => setFilters((p) => {
              const cur = p.tiers || [];
              const next = on ? cur.filter((x) => x !== t) : [...cur, t];
              return { ...p, tiers: next.length ? next : null };
            })} style={chip(on, t === 'BLOCKBUSTER' ? '#F59E0B' : '#10B981')}>{t} ({countWith({ tiers: [t] })})</button>
          );
        })}
        <span style={rowLabel}>Sort</span>
        {([['align', '🎯 Aligned'], ['fresh', 'Freshest'], ['score', 'Engine rank'], ['pead', 'PEAD'], ['sales', 'Revenue'], ['eps', 'EPS'], ['drift', 'Since print'], ['mcap', 'Mkt cap'], ['pe', 'P/E'], ['addv', '$ Volume']] as Array<[SortKey, string]>).map(([v, l]) => (
          <button key={v} onClick={() => setSortKey(v)} style={chip(sort === v)}>{l}{sort === v ? (sortDir === 'desc' ? ' ▼' : ' ▲') : ''}</button>
        ))}
        <span style={{ flex: 1 }} />
        <button onClick={() => setView((v) => (v === 'cards' ? 'table' : 'cards'))} style={chip(false)}>{view === 'cards' ? '▦ Table' : '▤ Cards'}</button>
        {/* zzz696 — same switch, same stored preference as the other tabs. */}
        <CardBadgesToggle />
                {/* zzz703 — A/B/F/G, ordered by the spec's ranking. */}
                {(['A', 'G', 'B', 'F'] as AbfgPattern[]).map((k) => {
                  const m = ABFG_META[k];
                  const on = patternOnly === k;
                  return (
                    <button key={k} onClick={() => setPatternOnly(on ? null : k)}
                      title={`${m.name} — ${m.bet}`}
                      style={{
                        fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 20, cursor: 'pointer',
                        border: `1px solid ${m.color}${on ? '' : '50'}`,
                        backgroundColor: on ? m.color : `${m.color}15`,
                        color: on ? 'var(--mc-bg-0)' : m.color, whiteSpace: 'nowrap',
                      }}>{m.icon} {k}</button>
                  );
                })}
        {view === 'cards' && filtered.length > 0 && (
          <button onClick={toggleAll} style={chip(allOpen)} aria-expanded={allOpen}
            title="Open the full write-up — guidance, results, margins, balance sheet — on every card that passes the filters">
            {allOpen ? '⊟ Collapse all' : `⊞ Expand all ${filtered.length}`}
          </button>
        )}
        {/* The same control the Opportunities tab has: every summary on the
            bench at once, written from each company's own press release and
            cached with the filing, worked through a few at a time. */}
        {view === 'cards' && filtered.length > 0 && (
          <button
            onClick={() => { const next = !allAiOpen; setAllAiOpen(next); setAllAiSummaries(next); }}
            style={chip(allAiOpen)} aria-expanded={allAiOpen}
            title="Open the AI summary on every bench card — each written from that company's own press release, nothing else">
            {aiLeft > 0
              ? `✨ Reading releases… ${aiLeft} left`
              : allAiOpen ? '✨ Hide AI summaries' : `✨ AI summary all ${filtered.length}`}
          </button>
        )}
        <button onClick={exportCsv} style={chip(false)}>📊 CSV</button>
        <button onClick={() => exportTv('copy')} style={chip(copied, '#10B981')}
          title="Copy the filtered bench for TradingView, grouped ###ELITE / ###BLOCKBUSTER / ###STRONG with the real exchange prefix on every symbol">
          <Copy className="w-3 h-3" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
          {copied ? '✓ Copied' : 'Copy → TradingView'}
        </button>
        <button onClick={() => exportTv('download')} style={chip(false)}
          title="The same grouped list as a .txt file">📈 .txt</button>
        <button onClick={() => { setFilters({ ...US_FILTER_DEFAULT, cap: 'all' }); try { localStorage.setItem(OPT_OUT_KEY, '1'); } catch {} }} style={chip(false)}>Clear filters</button>
      </div>
      </PhoneFold>

      {/* ── status strip ── */}
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14, padding: '10px 14px', borderRadius: 'var(--mc-radius)', backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-bg-4)', fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)' }}>
        <span><b style={{ color: 'var(--mc-text-0)' }}>{entries.length}</b> {gate.stage.enabled ? 'filings after trend filters' : gate.enabled ? 'filings after EMA filter' : 'on the bench'}</span>
        <span><b style={{ color: '#F59E0B' }}>{tierCounts.BLOCKBUSTER}</b> blockbuster</span>
        <span><b style={{ color: '#10B981' }}>{tierCounts.STRONG}</b> strong</span>
        <span><b style={{ color: 'var(--mc-text-0)' }}>{filtered.length}</b> passing filters</span>
        {markFilter === 'all' && (markRes.rejectedHidden.length > 0 || (showRejected && presetForMarks && markRes.rejectedTotal > 0)) && (
          <CbRejectedToggle count={showRejected ? markRes.rejectedTotal : markRes.rejectedHidden.length} showing={showRejected} onToggle={() => setShowRejected((v) => !v)} />
        )}
        <span data-testid="us-cb-names" title="Unique names — an archived quarter of a name already shown is not a second name. US Portfolio Catalysts' 🏆 Conviction Beats view shows these same names."><b style={{ color: 'var(--mc-text-0)' }}>{filteredNames}</b> names</span>
        <span style={{ flex: 1 }} />
        <span style={{ color: 'var(--mc-text-3)' }}>
          {sweeping ? 'reloading…' : `window ${WINDOWS.find(([, n]) => n === benchWindow)?.[0] ?? `${benchWindow} sessions`}`}
        </span>
      </div>
      {/* zzz1041 — YOUR MARK chips (AND with every other filter) */}
      <div style={{ marginBottom: 12 }}>
        <CbMarkFilterRow value={markFilter} onChange={setMarkFilter} counts={markRes.counts} presetOn={presetForMarks} />
      </div>
      {/* ── THE ANSWER WHEN A SEARCH FINDS NOTHING ───────────────────── */}
      {onBench && filtered.length === 0 && (
        <div role="status" style={panel()}>
          <b>{onBench}</b> is on the bench. {!trendPass(onBench)
            ? gate.stage.enabled&&!gate.stage.pass(onBench)?'No confirmed weekly Stage 2.':(gate.state(onBench) === 'below' ? 'Price is at or below the 200 EMA.' : 'The 200 EMA cannot be verified yet.')
            : 'Other filters or review marks hide its filings.'}
        </div>
      )}
      {!onBench && filters.q.trim() && filtered.length === 0 && lookup.state === 'idle' && (
        <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', marginBottom: 12, padding: '9px 12px', borderRadius: 'var(--mc-radius)', border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-1)', lineHeight: 1.6 }}>
          <b style={{ color: 'var(--mc-text-0)' }}>{filters.q.trim().toUpperCase()}</b> has no visible matches. Check the filters, or look up an exact ticker to see its most recent filing.{' '}
          <button onClick={() => void lookupTicker(filters.q)}
            style={{ fontSize: 11, fontWeight: 800, padding: '5px 11px', borderRadius: 7, marginLeft: 2, cursor: 'pointer', border: '1px solid var(--mc-cyan)', background: 'transparent', color: 'var(--mc-cyan)' }}>
            grade it from its latest filing
          </button>
        </div>
      )}
      {engineMsg && (
        <div data-testid="us-cb-engine-msg" style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', marginBottom: 10, padding: '7px 12px', borderRadius: 'var(--mc-radius)', border: '1px dashed var(--mc-bg-4)' }}>{engineMsg}</div>
      )}
      {(hiddenReport.hidden.length > 0 || hiddenReport.notChecked.length > 0) && (
        <div data-testid="us-cb-hidden-panel" style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 'var(--mc-radius)', border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-1)', fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', lineHeight: 1.55 }}>
          <button onClick={() => setShowHidden((v) => !v)} style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--mc-text-0)', fontWeight: 800, fontSize: 'var(--mc-text-xs)' }}>
            {showHidden ? '▾' : '▸'} Why {hiddenReport.hidden.length} name{hiddenReport.hidden.length === 1 ? ' is' : 's are'} hidden
            {hiddenReport.notChecked.length ? ` · ${hiddenReport.notChecked.length} shown but not checked (a figure is missing)` : ''}
            {` · ${hiddenReport.shown} of ${hiddenReport.total} names shown`}
          </button>
          {showHidden && (
            <div style={{ marginTop: 6 }}>
              <div style={{ color: 'var(--mc-text-3)', marginBottom: 4 }}>Each hidden name misses at least one of your criteria on figures that are there. A missing figure is never a miss — those names are shown and listed separately below. A name can appear under more than one criterion.</div>
              {hiddenReport.byCriterion.map((c) => (
                <details key={c.key} style={{ marginBottom: 3 }}>
                  <summary style={{ cursor: 'pointer' }}><b style={{ color: 'var(--mc-text-0)' }}>{c.label}</b> — hides {c.count}</summary>
                  <div style={{ paddingLeft: 14, color: 'var(--mc-text-3)' }}>
                    {c.names.map((n) => <div key={n.ticker}><b style={{ color: 'var(--mc-text-1)' }}>{n.ticker}</b> — {n.text}</div>)}
                  </div>
                </details>
              ))}
              {hiddenReport.hidden.length > 0 && (
                <details style={{ marginTop: 4 }}>
                  <summary style={{ cursor: 'pointer' }}><b style={{ color: 'var(--mc-text-0)' }}>By name</b> ({hiddenReport.hidden.length})</summary>
                  <div style={{ paddingLeft: 14, color: 'var(--mc-text-3)' }}>
                    {hiddenReport.hidden.map((n) => <div key={n.ticker}><b style={{ color: 'var(--mc-text-1)' }}>{n.ticker}</b>{n.company && n.company !== n.ticker ? ` (${n.company})` : ''} — {n.reasons.join('; ')}</div>)}
                  </div>
                </details>
              )}
              {hiddenReport.notChecked.length > 0 && (
                <details style={{ marginTop: 4 }}>
                  <summary style={{ cursor: 'pointer' }}><b style={{ color: 'var(--mc-text-0)' }}>Not checked — shown, not failed</b> ({hiddenReport.notChecked.length})</summary>
                  <div style={{ paddingLeft: 14, color: 'var(--mc-text-3)' }}>
                    {hiddenReport.notChecked.map((n) => <div key={n.ticker}><b style={{ color: 'var(--mc-text-1)' }}>{n.ticker}</b> — {n.missing.join(', ')} missing</div>)}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      )}
      {lookup.state === 'busy' && (
        <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-3)', marginBottom: 12 }}>Reading its latest filing from EDGAR…</div>
      )}
      {lookup.state === 'error' && (
        <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-caution,#F59E0B)', marginBottom: 12, padding: '9px 12px', borderRadius: 'var(--mc-radius)', border: '1px solid rgba(245,158,11,0.35)' }}>
          {lookup.msg}
        </div>
      )}
      {lookup.state === 'done' && lookup.row && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', marginBottom: 7, lineHeight: 1.6 }}>
            <b style={{ color: 'var(--mc-text-0)' }}>{lookup.row.ticker}</b>{lookup.row.company ? ` (${decodeHTMLEntities(String(lookup.row.company))})` : ''} graded{' '}
            <b style={{ color: lookup.row.tier === 'BLOCKBUSTER' ? '#F59E0B' : lookup.row.tier === 'STRONG' ? '#10B981' : 'var(--mc-text-2)' }}>{lookup.row.tier}</b>{' '}
            on its {lookup.row.quarter} filing of {lookup.row.filing_date}.
            {(lookup.row.tier === 'MIXED' || lookup.row.tier === 'AVOID')
              ? ' That is why it is not on the bench — only BLOCKBUSTER and STRONG are kept. The full card is below so you can see the numbers behind that call.'
              : ' It qualifies; if it is not on the bench above, the session it filed in is outside your current window — widen the window or press Reload bench.'}
            <button onClick={() => setLookup({ state: 'idle' })}
              style={{ fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 7, marginLeft: 8, cursor: 'pointer', border: '1px solid var(--mc-bg-4)', background: 'transparent', color: 'var(--mc-text-2)' }}>dismiss</button>
          </div>
          <div style={{ maxWidth: 460 }}>
            <UsEarningsCard r={{ ...lookup.row, company: decodeHTMLEntities(String(lookup.row.company || lookup.row.ticker)) }} open onToggle={() => setLookup({ state: 'idle' })} panelId="cb-lookup-card" />
          </div>
        </div>
      )}

      {/* ── WHAT THIS BENCH IS BUILT FROM ──────────────────────────────
          A book that is short because two sessions never scanned must say so.
          Without this line the only visible fact is a small number of names,
          which reads as "nothing qualified" — and the two days missing from
          the run that prompted this carried a dozen names that did. */}
      {/* A SESSION STILL BEING GRADED AND A SESSION THAT FAILED ARE DIFFERENT
          FACTS, and lumping them together is what made a working sweep read as
          a broken one: "13 could not be scanned" on thirteen days that were
          simply still in the server's queue, and which arrived a few minutes
          later. Amber and a button belong to the first kind only. */}
      {coverage && (() => {
        const grading = coverage.grading || [];
        const dead = coverage.failed || [];
        if (!dead.length && !grading.length) {
          return <div style={{ fontSize: 'var(--mc-text-xs)', marginBottom: 12, color: 'var(--mc-text-3)' }}>Built from all <b>{coverage.total}</b> sessions in the window — nothing was skipped.</div>;
        }
        return (
          <div style={{ fontSize: 'var(--mc-text-xs)', marginBottom: 12, color: dead.length ? 'var(--mc-caution, #F59E0B)' : 'var(--mc-text-3)' }}>
            Built from <b>{coverage.swept} of {coverage.total}</b> sessions.
            {grading.length > 0 && (
              <> <b style={{ color: 'var(--mc-text-1)' }}>{grading.length}</b> {grading.length > 1 ? 'are' : 'is'} still being graded
                on the server ({grading.slice(0, 5).join(', ')}{grading.length > 5 ? ` +${grading.length - 5}` : ''}) — the server takes
                cold sessions one at a time, which is the only way the heavy ones finish at all. They fold into the bench by themselves.</>
            )}
            {dead.length > 0 && (
              <> <b>{dead.length}</b> could not be scanned ({dead.slice(0, 5).join(', ')}{dead.length > 5 ? ` +${dead.length - 5}` : ''}),
                so names that reported on {dead.length > 1 ? 'those days' : 'that day'} are missing.
                {sweeping ? ' Filling the gaps now…' : (
                  <button onClick={fillGaps} style={{ ...chip(false), marginLeft: 8 }}>scan the missing sessions</button>
                )}</>
            )}
          </div>
        );
      })()}
      {sweepMsg && <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', marginBottom: 12 }}>{sweepMsg}</div>}
      {backfillMsg && <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-3)', marginBottom: 12 }}>⏳ {backfillMsg}</div>}
      {/* A BENCH THAT CANNOT BE SAVED MUST SAY SO. The whole reason names went
          missing for a day was a storage failure that was caught and thrown
          away, so the page looked healthy while losing most of the book. */}
      {persistError && (
        <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-caution, #F59E0B)', marginBottom: 12, padding: '8px 12px', border: '1px solid rgba(245,158,11,0.35)', borderRadius: 'var(--mc-radius)' }}>
          ⚠ {persistError}
        </div>
      )}

      {fullBench.length > 0 && !entries.length && (
        <div role="status" style={panel()}>No filings currently clear the 200 EMA filter. Turn it off above to inspect all {fullBench.length} filings.</div>
      )}
      {fullBench.length === 0 && (
        <div style={panel()}>
          <div style={{ fontWeight: 700, color: 'var(--mc-text-0)', marginBottom: 6 }}>The bench is empty</div>
          <div style={{ color: 'var(--mc-text-2)', fontSize: 'var(--mc-text-sm)' }}>
            It fills itself from graded US results, or you can rebuild it now.
          </div>
          {/* THE ACTION THE EMPTY STATE DESCRIBES HAS TO BE IN THE EMPTY STATE.
              This used to say "hit Rebuild + re-price above" — and above is a
              status strip that, on a bench with nothing in it, is a row of
              zeroes the eye skips, with the button last in a wrapping flex row.
              Right after "Clear all" the auto-sweep also greys that button out,
              so the one instruction on screen pointed at a control that was
              both hard to find and disabled. */}
          <button onClick={() => sweepWindow()} disabled={sweeping}
            style={{
              marginTop: 12, padding: '9px 16px', borderRadius: 'var(--mc-radius)',
              border: '1px solid var(--mc-cyan)', background: 'var(--mc-cyan)',
              color: '#04121A', fontWeight: 800, fontSize: 'var(--mc-text-sm)',
              cursor: sweeping ? 'default' : 'pointer', opacity: sweeping ? 0.6 : 1,
            }}>
            <RefreshCw className="w-3 h-3" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6, animation: sweeping ? 'spin 1s linear infinite' : undefined }} />
            {sweeping ? 'Rebuilding…' : `Rebuild the bench (last ${WINDOWS.find(([, n]) => n === benchWindow)?.[0] ?? `${benchWindow} sessions`})`}
          </button>
          <div style={{ marginTop: 10, color: 'var(--mc-text-3)', fontSize: 'var(--mc-text-xs)' }}>
            Or open <Link href="/us-earnings-opportunities" prefetch style={{ color: 'var(--mc-cyan)' }}>US Earnings Opportunities</Link> — every graded window syncs here automatically.
          </div>
        </div>
      )}
      {entries.length > 0 && filtered.length === 0 && (
        <div style={panel()}>
          <div style={{ fontWeight: 700, color: 'var(--mc-text-0)', marginBottom: 6 }}>Nothing passes the current filters</div>
          <div style={{ color: 'var(--mc-text-2)', fontSize: 'var(--mc-text-sm)' }}>
            {presetOn ? 'The Quality Preset is strict by design — open the detail filters to see which gate is doing the cutting (each chip shows how many names it would leave), or turn the preset off.' : 'Loosen a filter or clear them all.'}
          </div>
        </div>
      )}

      {view === 'cards' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(380px, 100%), 1fr))', gap: 12 }}>
          <PhoneMore items={filtered} first={5}>{(part) => part.map((e) => {
            const k = cardKey(e);
            return (
              <BenchCard key={k} e={e} conf={confOf(e)} mark={markReader(e.ticker)}
                open={openCards.has(k)} onToggle={() => toggleCard(k)}
                onRemove={() => { removeUsConviction(e.bench_key || e.ticker); reload(); }} />
            );
          })}</PhoneMore>
        </div>
      ) : (
        <BenchTable rows={filtered} sort={sort} dir={sortDir} onSort={setSortKey} onRemove={(t) => { removeUsConviction(t); reload(); }} markOf={markReader} />
      )}
      </>)}

      <style>{'@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}'}</style>
    </div>
    </DebtEquityContext.Provider>
  );
}

// ─── helpers ───────────────────────────────────────────────────────────────
const rowLabel: React.CSSProperties = { color: 'var(--mc-text-3)', fontSize: 'var(--mc-text-xs)', fontWeight: 700, minWidth: 96 };

function chip(active: boolean, color = 'var(--mc-cyan)'): React.CSSProperties {
  return {
    fontSize: 'var(--mc-text-xs)', fontWeight: 700, padding: '6px 10px', borderRadius: 999, cursor: 'pointer', whiteSpace: 'nowrap',
    border: `1px solid ${active ? color : 'var(--mc-bg-4)'}`, color: active ? color : 'var(--mc-text-2)',
    backgroundColor: active ? `color-mix(in srgb, ${color} 12%, transparent)` : 'var(--mc-bg-2)',
  };
}
function panel(): React.CSSProperties {
  return { padding: 20, borderRadius: 'var(--mc-radius)', backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)' };
}
function download(name: string, text: string, mime = 'text/csv') {
  try {
    const blob = new Blob([text], { type: `${mime};charset=utf-8;` });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  } catch { /* download blocked */ }
}

function ChipRow<T extends number>({ label, value, opts, fmt, onSet, count }: {
  label: string; value: T | null; opts: T[]; fmt: (v: T) => string; onSet: (v: T | null) => void; count: (v: T | null) => number;
}) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <span style={rowLabel}>{label}</span>
      <button onClick={() => onSet(null)} style={chip(value == null)}>Any ({count(null)})</button>
      {opts.map((v) => (
        <button key={String(v)} onClick={() => onSet(value === v ? null : v)} style={chip(value === v)}>{fmt(v)} ({count(v)})</button>
      ))}
    </div>
  );
}

/**
 * THE BENCH CARD.
 *
 * It IS the Opportunities card — same five metric tiles, same secondary tiles,
 * same R40 / ROCE / SETUP chips, same expand panel with the guidance, the
 * four-period results and margin tables, the balance-sheet context and the
 * post-earnings setup scorecard. What the bench adds is the three things only
 * it knows: its own verdict, how the name has drifted since the print, and the
 * button that takes it off the bench. Those go in through the card's slots
 * rather than into a second card of our own, which is how the two tabs used to
 * end up showing the same company two different ways.
 *
 * The row handed to the card is the bench entry with three normalisations:
 *   • `filing_url` — the bench stores the same link under `source_url`.
 *   • `rule40` / `roce` — the stored figures, or the same computation over the
 *     stored series for an entry benched before the payload carried them. Null
 *     stays null: a name whose filing does not support either shows no chip.
 *   • the two tag arrays, which the card reads `.length` off.
 * Nothing else is touched, and nothing is invented.
 */
function BenchCard({ e, open, onToggle, onRemove, conf, mark }: {
  e: UsConvictionEntry; open: boolean; onToggle: () => void; onRemove: () => void;
  /** zzz1041 — the owner's Bought · Watchlist · Rejected mark for this ticker. */
  mark?: ReturnType<ReturnType<typeof cbMarkReader>>;
  /** zzz651 — what the rotation board says about this name's neighbourhood.
   *  Passed down rather than recomputed so the card and the strip at the top
   *  of the page can never disagree. */
  conf?: ReturnType<typeof confluenceFor>;
}) {
  const v = usVerdict(e);
  const age = usFilingAgeDays(e.filing_date);
  const aged = isUsBenchAged(e);
  const ds = driftState(e);
  const driftColor = ds === 'DRIFTING' ? '#EF4444' : ds === 'FADING' ? '#F59E0B' : ds === 'RUNNING' ? '#10B981' : 'var(--mc-text-3)';

  const row = useMemo(() => ({
    ...e,
    filing_url: e.source_url ?? null,
    rule40: usRule40(e),
    roce: usRoce(e),
    caveat_tags: Array.isArray(e.caveat_tags) ? e.caveat_tags : [],
    methodology_tags: Array.isArray(e.methodology_tags) ? e.methodology_tags : [],
  }), [e]);

  return (
    // zzz879 — older than 60 days: greyed out, still on the bench.
    <div style={mark?.mark === 'rejected' ? CB_REJECTED_DIM : aged ? { opacity: 0.45, filter: 'grayscale(0.7)' } : undefined}
      title={aged ? `Filed ${age} days ago — older than ${US_BENCH_AGED_DAYS} days, greyed out. Still on the bench for its history.` : undefined}>
    <UsEarningsCard
      r={row as any}
      open={open}
      onToggle={onToggle}
      panelId={`us-cb-panel-${String(e.bench_key || e.ticker).replace(/[^A-Za-z0-9_-]/g, '-')}`}
      topRight={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {mark && <CbMarkBadge mark={mark.mark} />}
          <button onClick={onRemove} title="Remove from bench"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--mc-text-4)', padding: 2, lineHeight: 0 }}>
            <X className="w-3 h-3" />
          </button>
        </span>
      }
      footer={
        <>
          {/* zzz1231 — gross profit growth · Rule of 40 · ROCE trend · liquidity · founder / moat (preset names) */}
          <CbExtrasStrip e={e} market="US" showAi={!!(e as any).cbfmWant || !!(e as any).cbfm} />
          {mark && (
            <div style={{ marginTop: 6 }}>
              <CbMarkControl ticker={e.ticker} market="US" mark={mark.mark} decision={mark.decision}
                company={decodeHTMLEntities(e.company)} price={e.price ?? null} score={e.composite_score ?? null} grade={e.tier} />
            </div>
          )}
        </>
      }
      extraChips={
        <>
          {/* AN EARLIER QUARTER IS NOT A DUPLICATE CARD.
              When a benched name reports again, the outgoing quarter is kept
              under `TICKER@Q2-2026` so its beat history survives — and it then
              renders as a second, identical-looking card for the same ticker.
              Nothing on it said which quarter it was, so the bench read as
              though it had listed the same company twice. It is history, and
              it now says so before anything else on the card. */}
          {typeof e.bench_key === 'string' && e.bench_key.includes('@') && (
            <Chip text={`ARCHIVED · ${e.quarter || 'earlier quarter'}`} color="#8B5CF6" />
          )}
          <Chip text={e.tier} color={e.tier === 'BLOCKBUSTER' ? '#F59E0B' : '#10B981'} />
          {/* THE TAPE, ON THE CARD  (zzz651). A BLOCKBUSTER chip and a
              "TAPE AGAINST" chip side by side is the single most useful pair
              of words on this page: the quarter is real AND nobody is paying
              for quarters like it. Only the two states that carry an
              instruction are shown — a neutral theme earns no chip, because a
              chip on every card is a chip nobody reads. */}
          {conf && (conf.kind === 'aligned' || conf.kind === 'against') && (
            <span title={conf.line}><Chip text={conf.badge} color={conf.color} /></span>
          )}
          {/* The bench's own earnings-quality verdict, with the reasons behind
              it on the tooltip — the card is a scanning surface and a second
              line of prose under every one of them is what made the old bench
              card twice as tall as it needed to be. */}
          <span title={v.reasons.length ? v.reasons.join(' · ') : undefined}>
            <Chip text={usVerdictWord(v.verdictLabel)} color={VERDICT_COLOR[v.verdictLabel]} />
          </span>
          {e.now_tier && (
            <span title="The same filing, re-graded under the current engine, falls below STRONG. Kept on the bench and labelled rather than removed."><Chip text={`NOW ${e.now_tier} under current rules`} color="#F59E0B" /></span>
          )}
          {ds && ds !== 'HOLDING' && (
            <Chip text={`${ds === 'DRIFTING' ? '⚠ ' : ''}${ds} ${fmtPct(e.move_pct, 0)}`} color={driftColor} />
          )}
          {/* zzz1077 — D/E is now a full DEBT / EQUITY tile on the card (shared US card), not a small chip */}
          {age != null && <Chip text={aged ? `OLD · ${age}d` : `·${age}d`} color={aged ? '#94A3B8' : undefined} />}
          {/* Tradeability. Two numbers, because a small cap that cannot be
              bought in size is not an opportunity however good the print was:
              under $2M traded a day a position of any size moves the price. */}
          {e.addv_musd != null && (
            <span title="20-day median dollar volume">
              <Chip text={`$Vol $${e.addv_musd.toFixed(1)}M/d`} color={e.addv_musd < 2 ? '#EF4444' : undefined} />
            </span>
          )}
          {e.pct_from_52w_high != null && (
            <span title="Distance from the 52-week high">
              <Chip text={`52w ${fmtPct(e.pct_from_52w_high, 0)}`} color={e.pct_from_52w_high >= -15 ? undefined : '#F59E0B'} />
            </span>
          )}
        </>
      }
      /* NO subFooter. The collapsed card ENDS AT THE NARRATIVE — everything
         else (the filing links, the filed date, the full guidance, the results
         and margin tables, the balance sheet) is in the expand panel, which is
         the same panel the Opportunities tab shows. */
    />
    </div>
  );
}

function BenchTable({ rows, sort, dir, onSort, onRemove, markOf }: { rows: UsConvictionEntry[]; sort: SortKey; dir: 'asc' | 'desc'; onSort: (k: SortKey) => void; onRemove: (t: string) => void;
  /** zzz1041 — the owner's mark per ticker (its own column; Rejected rows greyed). */
  markOf?: ReturnType<typeof cbMarkReader> }) {
  const th = (label: string, k?: SortKey, left = false): React.CSSProperties & { children?: any } => ({
    textAlign: left ? 'left' : 'right', padding: '8px 10px', fontSize: 10, fontWeight: 800, whiteSpace: 'nowrap',
    color: k && sort === k ? 'var(--mc-cyan)' : 'var(--mc-text-3)', borderBottom: '1px solid var(--mc-bg-4)',
    cursor: k ? 'pointer' : 'default', position: 'sticky', top: 0, backgroundColor: 'var(--mc-bg-1)', zIndex: 1,
  });
  const td: React.CSSProperties = { textAlign: 'right', padding: '7px 10px', fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-1)', whiteSpace: 'nowrap' };
  const H = ({ label, k, left }: { label: string; k?: SortKey; left?: boolean }) => (
    <th style={th(label, k, left)} onClick={() => k && onSort(k)}>{label}{k && sort === k ? (dir === 'desc' ? ' ▼' : ' ▲') : ''}</th>
  );
  return (
    <div style={{ overflow: 'auto', maxHeight: '75vh', borderRadius: 'var(--mc-radius)', border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-1)' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1480 }}>
        <thead>
          <tr>
            <H label="Ticker" left /><H label="Company" left /><H label="Tier" left />
            <th style={th('Quadrant', undefined, true)}
              title="Quality × Inflection — what the business IS against what it is BECOMING. Blank on an entry benched before the second axis existed.">Quadrant</th>
            <th style={th('Q · I')} title="Quality · Inflection, in words.">Q · I</th>
            <H label="Quality read" left />
            <H label="Rev YoY" k="sales" /><H label="EPS YoY" k="eps" /><th style={th('OPM Δ')}>OPM Δ</th><th style={th('CFO/NI')}>CFO/NI</th>
            <th style={th('R40')} title="Revenue growth % + FCF margin %, trailing twelve months. Blank where the filing does not support it.">R40</th>
            <th style={th('ROCE')} title="TTM operating income ÷ (total assets − current liabilities). Blank for a filer with no classified balance sheet.">ROCE</th>
            <H label="PEAD" k="pead" /><th style={th('RS')}>RS</th><th style={th('Stg')}>Stg</th>
            <H label="$Vol/d" k="addv" /><H label="Mkt cap" k="mcap" /><H label="P/E" k="pe" /><th style={th('D/E')} title="Debt ÷ equity, from the stock-screener snapshot (latest quarter, else fiscal year). Green ≤ 0.5, amber 0.5–1, red above 1.">D/E</th><th style={th('D1')}>D1</th>
            <H label="Since" k="drift" /><H label="Filed" k="fresh" left />{markOf && <th style={th('Your mark', undefined, true)}>Your mark</th>}<th style={th('')} />
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const v = usVerdict(e);
            const cr = usCashRatio(e);
            const opmD = (e.opm_pct != null && e.opm_prev_pct != null) ? e.opm_pct - e.opm_prev_pct : null;
            const tierColor = e.tier === 'BLOCKBUSTER' ? '#F59E0B' : '#10B981';
            const ds = driftState(e);
            const r40 = usRule40(e);
            const roce = usRoce(e);
            const qm = e.quadrant ? QUADRANT_META[e.quadrant] : null;
            return (
              <tr key={`${e.ticker}-${e.filing_date}`} style={{ borderBottom: '1px solid var(--mc-bg-3)', ...(isUsBenchAged(e) ? { opacity: 0.45 } : {}), ...(markOf?.(e.ticker).mark === 'rejected' ? CB_REJECTED_DIM : {}) }} title={isUsBenchAged(e) ? `Filed more than ${US_BENCH_AGED_DAYS} days ago — greyed out` : undefined}>
                <td style={{ ...td, textAlign: 'left', fontWeight: 800, color: 'var(--mc-text-0)' }}>
                  {e.source_url ? <a href={e.source_url} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>{e.ticker}</a> : e.ticker}
                </td>
                <td style={{ ...td, textAlign: 'left', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }} title={e.company}>{e.company}</td>
                <td style={{ ...td, textAlign: 'left', color: tierColor, fontWeight: 800 }} title={usNowTierText(e) || undefined}>{e.tier}{e.now_tier ? <span style={{ color: '#F59E0B' }}> → now {e.now_tier}</span> : null}</td>
                {/* A blank cell is the honest rendering of "this entry carries
                    no quadrant"; a dash or a zero would both read as a
                    measurement that was actually taken. */}
                <td style={{ ...td, textAlign: 'left', fontWeight: 800, color: qm ? qm.color : undefined }}
                  title={e.quadrant ? quadrantTitle(e.quadrant, e.quality_score ?? null, e.inflection_score ?? null) : undefined}>
                  {qm ? `${qm.icon} ${e.quadrant}` : ''}
                </td>
                <td style={{ ...td, fontVariantNumeric: 'tabular-nums', color: 'var(--mc-text-2)' }}>
                  {e.quality_score != null || e.inflection_score != null
                    ? `${e.quality_score != null ? usScoreWord(e.quality_score) : '—'} · ${e.inflection_score != null ? usScoreWord(e.inflection_score) : '—'}` : ''}
                </td>
                <td style={{ ...td, textAlign: 'left', color: VERDICT_COLOR[v.verdictLabel], fontWeight: 800 }}>{usVerdictWord(v.verdictLabel)}</td>
                <td style={td}>{fmtPct(e.sales_yoy_pct)}</td>
                <td style={td}>{fmtPct(e.eps_yoy_pct)}</td>
                <td style={td}>{opmD != null ? `${opmD >= 0 ? '+' : ''}${opmD.toFixed(1)}pp` : '—'}</td>
                <td style={td} title={cr.why}>{e.is_financial ? 'n/a' : cr.ratio != null ? `${cr.ratio.toFixed(2)}${cr.basis === 'ttm' ? ' (12m)' : ' (qtr)'}` : cr.lossMaking ? 'loss' : '—'}</td>
                {/* A blank cell is the honest rendering of "the filing does not
                    support this figure"; a zero or a dash would both read as a
                    measurement that was actually taken. */}
                {/* The quarter/TTM basis is shown with the same superscript badge
                    and the same words as the card's R40 chip (see
                    us-earnings-card.tsx) — the "·q" suffix this used to print
                    read as a typo on both surfaces. */}
                <td style={{ ...td, color: r40 == null ? undefined : r40.passes ? '#10B981' : undefined, fontWeight: r40?.passes ? 800 : undefined }}
                  title={r40 == null ? undefined : rule40Title(r40 as Rule40Like)}>
                  {r40?.score ?? ''}{r40 && r40.basis === 'quarter' ? <QuarterBasisBadge /> : null}
                </td>
                <td style={{ ...td, color: roce == null ? undefined : roce.pct != null && roce.pct >= 20 ? '#10B981' : undefined }}
                  title={roce == null ? undefined : `TTM EBIT $${roce.ebit_ttm_musd}M ÷ capital employed $${roce.capital_employed_musd}M`}>
                  {roce?.pct != null ? `${roce.pct.toFixed(0)}%` : ''}
                </td>
                {/* zzz804 — no visible 0–100 scores: PEAD as a word, the engine
                    composite not shown at all (it still ranks the "Engine rank"
                    sort). */}
                <td style={td}>{e.pead_score == null ? '—' : e.pead_score >= 70 ? 'strong' : e.pead_score >= 50 ? 'moderate' : 'weak'}</td>
                <td style={td}>{e.rs_rating != null ? usRsWord(e.rs_rating) : '—'}</td>
                <td style={{ ...td, color: e.stage === 4 ? '#EF4444' : e.stage === 2 ? '#10B981' : undefined }}>{e.stage ?? '—'}</td>
                <td style={{ ...td, color: (e.addv_musd ?? 0) < 2 ? '#EF4444' : undefined }}>{e.addv_musd != null ? `$${e.addv_musd.toFixed(1)}M` : '—'}</td>
                <td style={td}>{fmtUsd(e.market_cap_musd)}</td>
                <td style={td}>{e.pe ?? '—'}</td>
                {(() => { const dc = deCell((e as any).de_ratio, (e as any).de_basis, !!e.is_financial); return <td style={{ ...td, color: TONE_COLOR[dc.tone], fontWeight: 700 }} title={dc.title}>{dc.text}</td>; })()}
                <td style={{ ...td, color: (e.d1_pct ?? 0) >= 0 ? '#10B981' : '#EF4444' }}>{fmtPct(e.d1_pct, 1)}</td>
                <td style={{ ...td, color: ds === 'DRIFTING' ? '#EF4444' : ds === 'FADING' ? '#F59E0B' : (e.move_pct ?? 0) >= 0 ? '#10B981' : 'var(--mc-text-2)', fontWeight: ds === 'DRIFTING' ? 800 : undefined }}>{fmtPct(e.move_pct, 1)}</td>
                <td style={{ ...td, textAlign: 'left', color: 'var(--mc-text-3)' }}>{e.filing_date}</td>
                {markOf && (() => { const m = markOf(e.ticker); return (
                  <td style={{ ...td, textAlign: 'left', padding: '4px 10px' }}>
                    <CbMarkControl ticker={e.ticker} market="US" mark={m.mark} decision={m.decision} company={decodeHTMLEntities(e.company)} price={e.price ?? null} score={e.composite_score ?? null} grade={e.tier} variant="row" />
                  </td>); })()}
                <td style={td}><button onClick={() => onRemove(e.ticker)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--mc-text-4)' }}><X className="w-3 h-3" /></button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/v1/earnings/graded-us?date=YYYY-MM-DD&days=N
//
// The US mirror of /api/v1/earnings/graded. Same payload contract, same tier
// vocabulary, same shared decideTier — fed entirely by FREE data:
//   SEC EDGAR full-text search  →  who filed an earnings 8-K (Item 2.02)
//   SEC EDGAR companyfacts XBRL →  revenue / operating income / net income /
//                                  EPS / cash flow, current + year-ago quarter
//   Yahoo chart v8              →  price, reaction, volume, 52w, moving averages
//
// WHY `days` EXISTS (this is the important design note)
// ──────────────────────────────────────────────────────
// A company announces results in an 8-K on day D, but the XBRL numbers only
// reach EDGAR when the 10-Q is filed — sometimes the same day, often days or
// weeks later. So a strict single-day view would only ever grade the subset
// that files both together, and would look broken on every other day. The
// endpoint therefore grades a ROLLING WINDOW ending on `date` (default 5
// sessions), de-duplicated per ticker with the newest filing winning. Filers
// whose XBRL has not landed yet are counted and reported in
// `pending_xbrl_total` rather than silently dropped, so the UI can say exactly
// how many names are still waiting on their numbers.
//
// STALE-QUARTER GUARD — the US analogue of India's PATCH 0182 attribution
// guard. If companyfacts still holds only the PREVIOUS quarter when the 8-K
// lands, grading it would attribute three-month-old numbers to today's filing.
// Any candidate whose newest quarter ends more than MAX_QUARTER_LAG_DAYS
// before the filing date is treated as "XBRL pending", never graded.
// ═══════════════════════════════════════════════════════════════════════════

import { resolveFyYear } from '@/lib/calendar-dates';   // zzz897
import { guidesNextQuarterBelowThisOne } from '@/lib/us-guidance-figures';
import { annualCashFromFacts } from '@/lib/us-annual-cash';   // zzz1068
import { NextResponse } from 'next/server';
import { kvGet, kvSet } from '@/lib/kv';
import { applyGrossMargin } from '@/lib/us-gross-margin';   // zzz1205
import { sessionIndexOf, priorSessions, dropShownEarlier, US_SESSION_INDEX_KEY, US_SESSION_INDEX_TTL_S } from '@/lib/us-session-dedupe';
import { gzipSync, gunzipSync } from 'zlib';

// ── THE SESSION IS STORED COMPRESSED ──────────────────────────────────────
//
// Every session that cached was 270–330 KB. The one that never cached, however
// many times it was graded, was 2026-08-14 at 1.16 MB — 149 companies out of
// 224 filers, the biggest day of the quarter. The write was silently refused
// at the store's record limit and the `catch` swallowed it, so the day was
// recomputed from EDGAR on every single request, for ever. That is the whole
// reason the oldest August sessions could never be warmed.
//
// A graded session is JSON, which gzips by roughly ten to one, so the biggest
// day in the quarter becomes a little over a hundred kilobytes — comfortably
// inside any limit, and cheaper to move as well. Reading tolerates both shapes
// so anything already stored uncompressed keeps working until it expires.
const zipPayload = (p: UsGradedPayload): { z: string } =>
  ({ z: gzipSync(Buffer.from(JSON.stringify(p), 'utf8')).toString('base64') });
function unzipPayload(raw: any): UsGradedPayload | null {
  if (!raw) return null;
  if (typeof raw?.z === 'string') {
    try { return JSON.parse(gunzipSync(Buffer.from(raw.z, 'base64')).toString('utf8')); }
    catch { return null; }
  }
  return raw?.by_tier ? (raw as UsGradedPayload) : null;
}
import {
  earningsFilersOn, earningsFilerExclusions, companyFacts, slimCompanyFacts, cikTickerMap, tickerToCik, submissions, announcementDateFor,
  sharesOutstandingFromFacts, sectorFromSic, isFinancialSic,
  type EdgarFiling,
} from '@/lib/us-edgar';
import { usTechnicals, spyReturn12m, pooled, yahooLastError, yahooEarningsHistory, yahooForwardEstimates, type UsTechnicals, type EpsHistoryRow, type ForwardEstimate } from '@/lib/us-prices';
import { nasdaqEarningsOnDetailed, type ExpectedReporter } from '@/lib/us-nasdaq';
import { guidanceFromFiling, releaseDocument, type Guidance } from '@/lib/us-guidance';
import { bankQuarterFromFacts, bankFromRelease, bankRowFields, equityToAssets } from '@/lib/us-bank-metrics';
import { announcingFiling } from '@/lib/us-earnings-dates';
import { financialsFromReleaseHtml, periodEndFromReleaseHtml, releaseAttributesCashToWorkingCapital } from '@/lib/us-pr-financials';
import { balanceSheetFromReleaseHtml } from '@/lib/us-pr-balance';
import { US_ENGINE_VERSION, US_ENGINE_PREVIOUS_VERSIONS, US_OVERLAY_VERSION } from '@/lib/us-engine-version';
import { regradeDayPayload } from '@/lib/us-regrade';
import { overlayGuideChecks } from '@/lib/us-guide-check';
import { GradeQueue, decideCacheOnly, classifyFilerFetch } from '@/lib/us-rescan';
import { readEstimateSnapshot } from '@/lib/us-estimate-snapshot';
import { oneOffsFromReleaseHtml, absoluteOneOffsFromReleaseHtml, epsExOneOffs, type OneOff, type AbsoluteOneOff } from '@/lib/us-one-offs';
import { adjustedEpsFromReleaseHtml, epsEstimateBasisConflict, vendorSurpriseUsable, type AdjustedEps, type VendorEpsRow } from '@/lib/us-pr-adjusted';
import { type GuidanceFigure } from '@/lib/us-guidance-figures';
import { ownGuideVerdict } from '@/lib/us-guide-verdict';
import { type KeyMetric } from '@/lib/us-key-metrics';
import {
  extractFundamentals, gradeUsRow, assignRsRatings,
  fiscalPeriodFromFacts, usFiscalLabel, nextFiscalYear, fiscalYearEndingAt,
  quarterSeries, balanceContext, assignSetupScores, applySetupGates, rule40From, roceFrom, splitFactorSince,
  US_TIER_ORDER, composeUsNarrative,
  type UsGradedRow, type EarningsTier, type UsBalanceContext,
} from '@/lib/us-earnings-core';
import { priorGuidanceFor, compareToGuide, type GuideVsActual } from '@/lib/us-prior-guidance';
import { quadrantScore } from '@/lib/earnings-grade-shared';
import { repairUsMarketCaps } from '@/lib/us-mcap-repair-server';
import { toCommonTickers, withFinalDay } from '@/lib/us-final-grades-server';
import {
  usEasternDate, edgarFilingDateNow, classifyXbrlFreshness, snapshotFresh, normalizeUsTicker, mergeExclusions, formatExclusions,
  type ExclusionCounts,
} from '@/lib/us-earnings-dates';

export const runtime = 'nodejs';
// A HEAVY SESSION NEEDS LONGER THAN FIVE MINUTES, AND THIS IS NOT SERVERLESS.
//
// Mid-August sessions — 10-Q season at its peak, three hundred filers in one
// day — run past 300 seconds and were killed mid-flight: the request died, the
// payload was never written to the cache, and the day failed again on every
// retry for ever. 2026-08-14 was measured at exactly 300s then "remote end
// closed connection", which is this limit and nothing else.
//
// Railway runs a long-lived Node process, so this ceiling is self-imposed
// rather than a platform cap. The public edge still cuts a browser request at
// its own timeout, but the prewarm job reaches this route over loopback, which
// the edge never sees — so raising it is what lets the heaviest days complete
// once, in the background, and be served from Redis in a second thereafter.
export const maxDuration = 900;
export const dynamic = 'force-dynamic';

/** Hard cap on companyfacts fetches per request (peak season can exceed 400 filers/day). */
const MAX_CANDIDATES = 240;
/** A quarter older than this relative to the filing date means XBRL hasn't caught up. */
const MAX_QUARTER_LAG_DAYS = 110;
const DEFAULT_WINDOW_DAYS = 5;
/** zzz805 — a grade stops pulling new filers after this and publishes what it
 *  has, naming the rest; the route's own ceiling is 900s. */
const RUN_BUDGET_MS = 10 * 60_000;

/** A company that announced in the window but could not be graded yet. Listed
 *  rather than silently dropped — "nothing was lost, the numbers just aren't
 *  on EDGAR yet" is very different information from "no results today". */
interface PendingFiler {
  ticker: string;
  company: string;
  form: string;
  filed: string;
  filing_url: string;
  reason: 'xbrl-not-posted' | 'quarter-stale' | 'no-price' | 'reported-earlier' | 'time-budget';
}

interface UsGradedPayload {
  filing_date: string | null;
  window_days: number;
  window_start: string | null;
  candidates_total: number;
  raw_items_total: number;
  pending_xbrl_total: number;
  no_price_total: number;
  by_tier: Record<EarningsTier, UsGradedRow[]>;
  pending: PendingFiler[];
  /** Names Nasdaq expects to report on `filing_date` that have not filed yet —
   *  the India "scheduled today · results pending" list. Empties as 8-Ks land. */
  scheduled: ExpectedReporter[];
  generated_at: string;
  /** Which build of the grading engine produced this payload. The browser's
   *  day cache refuses a day graded by an older engine, so a deployed fix
   *  reaches every cached window without anyone pressing anything. */
  engine_version?: string;
  sources_polled: number;
  truncated: boolean;
  notes: string[];
  /** EDGAR earnings filers in the window left out before grading, by reason. */
  excluded?: ExclusionCounts;
  /** zzz805 — whether the filer LIST itself was read: 'none-yet' is an empty
   *  day on EDGAR so far (today), never a failed fetch. */
  filers_status?: 'ok' | 'none-yet' | 'partial' | 'failed';
  filers_found?: number;
  source_failed_dates?: string[];
  time_budget_skipped?: number;
}

// ─── server-side cache ─────────────────────────────────────────────────────
// A completed past window never changes → hold it long. Windows that include
// today keep moving as prices tick and late 10-Qs land → 15 minutes, matching
// the India route.
const _cache = new Map<string, { at: number; ttl: number; data: UsGradedPayload }>();
const CACHE_MAX = 60;

// ═══ THE BACKGROUND GRADING QUEUE  (zzz601) ════════════════════════════════
//
// WHY A QUEUE AND NOT A SET OF IN-FLIGHT REQUESTS
//
// The page probes all thirty sessions at once. The warm ones answer in
// milliseconds — that is the "16 of 30 appeared instantly" part — and every
// COLD one used to fire its own background grade on the spot. Fourteen cold
// days therefore started fourteen full EDGAR sweeps inside one Node process,
// simultaneously.
//
// That buys nothing and costs everything. All fourteen queue behind the same
// process-wide 8-requests-a-second gate, so they finish no sooner than if they
// ran one after another — but each one holds several multi-megabyte
// companyfacts documents in memory while it waits its turn, so the container's
// memory ceiling is reached, Railway restarts the process, and every one of
// the fourteen dies at once having written nothing. The next poll finds them
// all still cold and starts fourteen more. Nothing ever lands. That is the
// stall: not slowness, a crash loop of my own making.
//
// So background work is serialised. One session is graded at a time, the rest
// wait in a FIFO, and a day already queued is never queued twice. Total time
// is unchanged — the rate limit already decided that — but every session that
// starts now FINISHES, is written to Redis, and never has to be graded again.
// The queue's position is reported back so the page can say something true
// about what is happening instead of listing fourteen days as "in progress".
// zzz805 — the queue now lives in lib/us-rescan.ts (`GradeQueue`): same
// one-at-a-time rule, but every run records how it ENDED, so a failed grade is
// reported as failed instead of being polled as "grading" for ever, and a
// forced re-grade is queued once rather than on every poll.
let _bgOrigin = '';
/** A background grade gets the route's whole budget plus a margin, then is
 *  abandoned — the queue must never wedge behind one stuck request. */
const BG_RUN_TIMEOUT_MS = 16 * 60_000;
const _queue = new GradeQueue(async (key, force) => {
  const [d, n] = key.split('|');
  // LOOPBACK, NEVER THE PUBLIC EDGE. The edge cuts long requests with a 502,
  // which does not throw, so an edge-bound background grade dies silently at
  // ~300s — exactly the heavy days that most need grading. Nobody is waiting
  // on this response and the route's own ceiling is 900s.
  const port = process.env.PORT;
  const self = port ? `http://127.0.0.1:${port}` : _bgOrigin;
  try {
    const res = await fetch(`${self}/api/v1/earnings/graded-us?date=${d}&days=${n}${force ? '&force=1' : ''}`,
      { cache: 'no-store', headers: { 'x-mc-prewarm': 'background' }, signal: AbortSignal.timeout(BG_RUN_TIMEOUT_MS) });
    let body: any = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok || !body?.by_tier) {
      return { ok: false, error: String(body?.error || `HTTP ${res.status}`) };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'TimeoutError' ? 'the grade ran past its time budget' : String(e?.message || e) };
  }
}, 1);
function bgClaim(key: string): boolean { return _queue.claim(key); }

// ═══ THE SHARED-CACHE READ GATE  (zzz604) ══════════════════════════════════
//
// A warm session is between 30 KB and 1.2 MB of gzipped JSON, and the page asks
// for thirty of them the moment it opens. Fired at Redis all at once they do
// not arrive thirty times faster — they contend for one REST connection, and
// the ones at the back simply time out. Each timeout was then read as "not
// cached", so the server re-graded a day it already had: ten minutes of EDGAR
// to rediscover an answer sitting in Redis.
//
// Six at a time removes the contention entirely. An uncontended read is a few
// hundred milliseconds, so thirty of them clear in about two seconds — far
// inside any client's patience, and every one of them SUCCEEDS. A hard ceiling
// on each read keeps a genuinely stuck connection from holding the gate: it
// fails fast, the caller is told the read failed rather than that the session
// is missing, and it asks again a moment later when the queue has drained.
const KV_READ_MAX = 6;
const KV_READ_TIMEOUT_MS = 12_000;
let _kvReads = 0;
const _kvWaiters: Array<() => void> = [];
async function sharedRead(key: string): Promise<any> {
  if (_kvReads >= KV_READ_MAX) await new Promise<void>((res) => _kvWaiters.push(res));
  _kvReads++;
  try {
    return await Promise.race([
      kvGet<any>(key),
      new Promise((_, rej) => setTimeout(() => rej(new Error('kv read timeout')), KV_READ_TIMEOUT_MS)),
    ]);
  } finally {
    _kvReads--;
    const next = _kvWaiters.shift();
    if (next) next();
  }
}

/** The US Eastern session date — see lib/us-earnings-dates.ts. */
function etToday(): string {
  return usEasternDate();
}
const dayMs = 86_400_000;
const isoAddDays = (iso: string, n: number) =>
  new Date(Date.parse(iso + 'T00:00:00Z') + n * dayMs).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / dayMs);

/**
 * Pair each of the consensus feed's EARLIER quarters with the filer's own GAAP
 * diluted EPS for that same quarter, from XBRL.
 *
 * This is the witness list `epsEstimateBasisConflict` uses to establish which
 * basis a feed publishes for a given company. SentinelOne's feed returns
 * −0.18 / −0.33 / −0.23 as its "actuals" for three prior quarters and the
 * filer's XBRL says −0.18 / −0.33 / −0.23 — that feed is quoting and settling
 * on GAAP, which is why its estimate for the graded quarter is a GAAP estimate
 * and not the adjusted one the card was pairing it with.
 *
 * The vendor keys a row by fiscal-quarter END and a 52/53-week filer's quarter
 * ends drift, so a row is matched to the nearest series quarter within 45 days
 * — the same tolerance the current quarter is matched on — and left unpaired
 * when nothing is that close. An unpaired row is simply not a witness.
 */
function vendorRowsWithGaap(
  rows: EpsHistoryRow[],
  exclude: EpsHistoryRow | null,
  series: { ends: string[]; eps: (number | null)[] } | null,
): VendorEpsRow[] {
  if (!series) return [];
  const out: VendorEpsRow[] = [];
  for (const r of rows) {
    if (r === exclude || !r.quarter) continue;
    let gaap: number | null = null;
    let best = 46;
    for (let i = 0; i < series.ends.length; i++) {
      const d = Math.abs(daysBetween(series.ends[i], r.quarter));
      if (d < best && series.eps[i] != null) { best = d; gaap = series.eps[i]; }
    }
    out.push({ estimate: r.eps_estimate, actual: r.eps_actual, gaapEps: gaap });
  }
  return out;
}

function fmtYoy(cur: number, prev: number): string {
  if (prev <= 0) return 'n/m';
  const p = ((cur - prev) / Math.abs(prev)) * 100;
  return `${p >= 0 ? '+' : ''}${Math.round(p)}%`;
}

/**
 * Attach the street estimate to each guidance figure — matched by WHEN the
 * guided period ends, never by how close the numbers look.
 *
 * Why this is the only safe rule. Yahoo's estimate feed labels its entries
 * "0q / +1q / 0y / +1y", and those labels do not mean the same thing for every
 * filer: for Palo Alto, "0q" is the quarter it just REPORTED, and "0y" and
 * "+1y" both carry an end date of 2027-07-31 while holding $11.4B and $16.2B of
 * revenue — two different fiscal years, one date. A matcher that picks the
 * closest number to the guidance (which is what this did first) quietly chose
 * $16.19B as the consensus for a $14.1–14.2B guide, and a reader has no way to
 * see that it is the wrong year.
 *
 * So the period is computed from the filer's OWN calendar instead: we know the
 * quarter it just reported (its fiscal number and the date it ended), and each
 * guidance figure names the period it guides, so the number of quarters between
 * them is arithmetic. The estimate must sit on that date (±20 days) or no
 * estimate is shown. When two entries land on the same date with materially
 * different values, the feed is contradicting itself and nothing is shown.
 * Nothing here depends on a particular company, a particular year, or Yahoo's
 * labelling staying the way it is today.
 */
/**
 * WHY EVERY FIGURE NOW CARRIES A REASON WHEN IT CARRIES NO ESTIMATE.
 *
 * SentinelOne's Q2 FY27 card showed six guided lines and exactly one street
 * comparison ("Revenue $309.0M–$311.0M (Est. $310M) ≈ in line"). The other five
 * rows were bare, and a bare row is ambiguous in the worst possible direction:
 * a reader cannot tell "the street had nothing for this" from "nobody checked",
 * and next to a green "Guidance raised" chip the silence reads as agreement.
 * It was not — SentinelOne guided FY27 adjusted EPS BELOW the street.
 *
 * So the absence is now a value, not a gap. Nothing is invented: where the feed
 * has no number for a metric, the card says so and shows no verdict.
 */
type EstAbsentReason =
  | 'metric-not-covered'    // the consensus feed carries revenue and EPS only
  | 'basis-mismatch'        // a published EPS consensus may only meet an adjusted guide
  | 'period-unmatched'      // no estimate lands on the guided period's end date
  | 'ambiguous-feed'        // two different numbers for the same date
  | 'implausible';          // the only candidate is not the same quantity (see the 3x gate)

// NOT EXPORTED, DELIBERATELY. A Next.js route module may only export the HTTP
// handlers and the route config; anything else makes the generated route type
// fail to satisfy its constraint, which is one of the errors `tsc` reports for
// this file. Nothing outside this module has ever imported it — the two
// references to it elsewhere are prose in comments — so file-local is what it
// always meant to be.
function withEstimates(
  figs: GuidanceFigure[],
  fwd: ForwardEstimate[],
  reported: { period_end: string | null; fiscal_q: number | null; fiscal_fy: number | null },
): Array<GuidanceFigure & { est?: number | null; est_absent?: EstAbsentReason | null }> {
  const bare = (f: GuidanceFigure, why: EstAbsentReason) => ({ ...f, est: null, est_absent: why });
  // The feed itself carries only the two series below; a guide to operating
  // income, EBITDA, margins or free cash flow has no consensus here to meet,
  // and inventing one would be the worst defect this file could ship.
  const covered = (f: GuidanceFigure) =>
    (f.metric === 'revenue' || f.metric === 'eps') && f.unit !== 'pct' && f.low != null && f.high != null;
  if (!figs.length || !fwd.length) return figs.map((f) => bare(f, covered(f) ? 'period-unmatched' : 'metric-not-covered'));
  const { period_end, fiscal_q, fiscal_fy } = reported;
  if (!period_end || !fiscal_q || !fiscal_fy) {
    return figs.map((f) => bare(f, covered(f) ? 'period-unmatched' : 'metric-not-covered'));
  }

  const QUARTER_DAYS = 91.31;
  /** How many quarters after the reported one does this figure's period end? */
  const quartersAhead = (f: GuidanceFigure): number | null => {
    const m = /^Q([1-4])(?:\s+FY(\d{2}))?$/.exec(f.period_label);
    const y = /^FY(\d{2})$/.exec(f.period_label);
    if (m) {
      const q = Number(m[1]);
      const fy = m[2] ? resolveFyYear(Number(m[2])) : null;   // zzz897
      if (fy == null) return q > fiscal_q ? q - fiscal_q : q - fiscal_q + 4;   // unlabelled: the next one round
      return (fy - fiscal_fy) * 4 + (q - fiscal_q);
    }
    if (y) {
      const fy = resolveFyYear(Number(y[1]));
      // A fiscal year ends with its Q4.
      return (fy - fiscal_fy) * 4 + (4 - fiscal_q);
    }
    if (f.period_label === 'full year') return fiscal_q < 4 ? 4 - fiscal_q : 4;
    return null;
  };

  const endMs = Date.parse(period_end + 'T00:00:00Z');
  return figs.map((f) => {
    if (!covered(f)) return bare(f, 'metric-not-covered');
    // A published EPS consensus is a NON-GAAP number by convention, so it may
    // only sit beside the adjusted line. NetApp guides both ($9.73–10.03
    // adjusted, $7.35–7.65 GAAP); printing the same $10.01 estimate against the
    // GAAP range invents a miss that nobody is forecasting.
    if (f.metric === 'eps' && f.basis !== 'adjusted') return bare(f, 'basis-mismatch');
    const qa = quartersAhead(f);
    if (qa == null || qa < 1 || qa > 8) return bare(f, 'period-unmatched');
    const wantMs = endMs + qa * QUARTER_DAYS * 86_400_000;
    // A QUARTER AND A YEAR CAN END ON THE SAME DAY, AND USUALLY DO.
    //
    // The feed's period token says which of the two an entry is ("+1q" vs
    // "0y"), and a fiscal year always ends on the last day of its fourth
    // quarter — so for any January filer the Q4 estimate and the FY estimate
    // carry the identical end date. Matching on the date alone made those two
    // entries look like the feed contradicting itself, and the whole comparison
    // was refused: SentinelOne's FY27 revenue guide of $1.202–$1.207B found
    // "+1q" ($325.8M) and "0y" ($1.2049B) both sitting on 2027-01-31, 73% apart,
    // and came back with no estimate at all — which is why the card carried a
    // street verdict on the quarter's revenue and on nothing else. A figure that
    // guides a quarter may only meet a quarterly estimate, and a figure that
    // guides a year may only meet an annual one. The ambiguity test below still
    // stands for the case it was written for — Palo Alto's "0y" and "+1y" BOTH
    // ending 2027-07-31 with $11.4B and $16.2B, two years on one date, which no
    // rule can separate and which is therefore still refused.
    const wantKind = f.period === 'year' ? 'y' : 'q';
    const near = fwd.filter((e) => {
      if (!e.end_date) return false;
      if (!String(e.period || '').endsWith(wantKind)) return false;
      const v = f.metric === 'revenue' ? e.revenue : e.eps;
      if (v == null || !Number.isFinite(v)) return false;
      return Math.abs(Date.parse(e.end_date + 'T00:00:00Z') - wantMs) <= 20 * 86_400_000;
    });
    if (near.length !== 1) {
      // Either nothing lands on that date, or the feed offers two different
      // numbers for it — in both cases the honest answer is no estimate.
      if (near.length < 2) return bare(f, 'period-unmatched');
      const vals = near.map((e) => (f.metric === 'revenue' ? e.revenue! : e.eps!));
      const spread = (Math.max(...vals) - Math.min(...vals)) / Math.max(1e-9, Math.abs(Math.max(...vals)));
      if (spread > 0.02) return bare(f, 'ambiguous-feed');
    }
    const v = f.metric === 'revenue' ? near[0].revenue! : near[0].eps!;
    // A last sanity gate: a consensus more than 3x away from the guide is not
    // the same quantity however the dates line up. It is not always a period
    // error: for SentinelOne (ticker S) the feed's per-share series is GAAP —
    // its "actual" for the July 2026 quarter is −$0.27, the release's GAAP EPS,
    // not the $0.08 non-GAAP figure the company guides on — so a −$0.79 FY27
    // estimate arrives against a $0.30–$0.32 adjusted guide. The two numbers
    // are on different bases and no verdict may be drawn between them. The
    // ratio catches every sign flip and every order-of-magnitude mismatch this
    // produces, and refusing is the only correct answer: the real non-GAAP
    // consensus is not in any source this engine holds.
    const mid = ((f.low as number) + (f.high as number)) / 2;
    if (mid !== 0 && (v / mid > 3 || v / mid < 0.33)) return bare(f, 'implausible');
    return { ...f, est: v, est_absent: null };
  });
}

function isWeekend(iso: string): boolean {
  const d = new Date(iso + 'T00:00:00Z').getUTCDay();
  return d === 0 || d === 6;
}

/**
 * The actual figure to measure a guidance item against — from the FILING, on
 * the SAME basis the guide was given on, or nothing at all.
 *
 * The temptation is to reach for whatever number is nearest to hand. That is
 * how a wrong sentence gets printed: Yahoo's "adjusted actual" is not always
 * the filer's own adjusted EPS (for Burlington it returns the GAAP figure),
 * and pairing it with an adjusted guide manufactures a beat that did not
 * happen. So each metric is paired only where the pairing is provable, and the
 * adjusted-EPS pairing additionally requires the street figure to actually
 * DIFFER from the GAAP figure — if they are the same number, the feed is
 * carrying GAAP under an adjusted name and the comparison is refused.
 */
function actualForGuide(
  g: GuideVsActual,
  f: { revenue: number | null; operating_income: number | null; net_income: number | null; eps: number | null },
  extra: { adj_eps: number | null; fcf: number | null; gross_profit: number | null },
): number | null {
  // A FULL-YEAR guide cannot be scored against one quarter. Dell guided
  // $165–169B for FY27 and delivered $46.97B in Q2 — a true statement about
  // the quarter and an absurd one about the guide ("missed by 71.9%"). What a
  // full-year outlook did is captured by `guideChange` — whether the company
  // raised it, cut it or left it alone — and that is the only honest reading
  // until the fourth quarter closes the year.
  if (g.period !== 'quarter') return null;
  const fin = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const rev = fin(f.revenue);
  switch (g.metric) {
    // Revenue is revenue: a filer that reports a non-GAAP revenue line is rare
    // enough that the GAAP top line is the honest comparison either way, and
    // the basis is carried on the row so the reader can see which was guided.
    case 'revenue': return rev;
    case 'operating_income': return g.basis === 'gaap' ? fin(f.operating_income) : null;
    case 'net_income': return g.basis === 'gaap' ? fin(f.net_income) : null;
    case 'free_cash_flow': return fin(extra.fcf);
    case 'eps': {
      if (g.basis === 'gaap') return fin(f.eps);
      const adj = fin(extra.adj_eps), gaap = fin(f.eps);
      if (adj == null) return null;
      // Same number as GAAP → the feed is not carrying an adjusted figure.
      if (gaap != null && Math.abs(adj - gaap) <= 0.011) return null;
      return adj;
    }
    case 'operating_margin': {
      const oi = fin(f.operating_income);
      return (g.basis === 'gaap' && oi != null && rev && rev > 0) ? (oi / rev) * 100 : null;
    }
    case 'gross_margin': {
      const gp = fin(extra.gross_profit);
      return (g.basis === 'gaap' && gp != null && rev && rev > 0) ? (gp / rev) * 100 : null;
    }
    // EBITDA, comparable sales and the revenue subsets are press-release
    // constructs with no GAAP equivalent to check them against. No comparison
    // is better than one built on a proxy.
    default: return null;
  }
}

/**
 * Did the shares split between the two releases?
 *
 * CrowdStrike split 4-for-1 in July 2026. Its previous release guided FY27
 * non-GAAP EPS of $4.88–$4.96 on the old share count; this release guides
 * $1.25–$1.26 on the new one. Both statements are true and the comparison
 * between them is nonsense — the card said "lowered the FY27 adj. EPS guide by
 * 74.5%" about a company that raised it, and "missed its guide by $0.85" about
 * a quarter it beat.
 *
 * The proof does not need a corporate-actions feed. Two consecutive guides for
 * the SAME metric, basis and period that differ by a clean whole-number factor
 * are the same guide expressed on two share counts: no company revises an
 * outlook by exactly 4.000×. So the factor is detected from the filer's own two
 * statements, and every per-share comparison drawn from that prior release is
 * then refused rather than rescaled — a guide restated by us is no longer the
 * company's guide.
 */
/**
 * FISCAL-YEAR LABELS ARE NOT WRITTEN THE SAME TWICE. The same year appears as
 * "FY27", "FY2027", "fiscal 2027", "fiscal year 2027" and "FY '27" across two
 * consecutive releases from one filer, so requiring the two strings to match
 * exactly was silently disabling the split guard — CrowdStrike's card kept
 * saying it "lowered the FY27 adj. EPS guide by 74.5%" about a 4-for-1 split.
 * Reduce every spelling to the last two digits of the year and compare that.
 */
function fyKey(s: string | null | undefined): string {
  const m = String(s || '').toUpperCase().match(/(?:FY|FISCAL(?:\s+YEAR)?)?\s*'?\s*(\d{4}|\d{2})\b/);
  if (!m) return '';
  return 'FY' + (m[1].length === 4 ? m[1].slice(2) : m[1]);
}

function perShareSplitFactor(current: GuidanceFigure[], prior: GuideVsActual[]): number | null {
  const mid = (lo: number | null | undefined, hi: number | null | undefined) =>
    lo != null && hi != null ? (lo + hi) / 2 : (lo ?? hi ?? null);
  for (const c of current) {
    if (c.unit !== 'usd_share') continue;
    const same = prior.filter((x) => x.unit === 'usd_share' && x.metric === c.metric && x.basis === c.basis);
    // Prefer the entry whose fiscal year matches; where neither side spells a
    // year out, one unambiguous candidate for the metric is enough.
    const ck = fyKey(c.period_label);
    const p = same.find((x) => ck !== '' && fyKey(x.guided_for_label) === ck)
      ?? (same.length === 1 ? same[0] : undefined);
    if (!p) continue;
    const nm = mid(c.low, c.high), pm = mid(p.guide_low, p.guide_high);
    if (nm == null || pm == null || !(nm > 0) || !(pm > 0)) continue;
    for (const [a, b] of [[pm, nm], [nm, pm]] as Array<[number, number]>) {
      const r = a / b;
      const k = Math.round(r);
      // 2:1 through 20:1 covers every split a US issuer actually does, forward
      // or reverse; 1% is far tighter than any real guidance revision is round.
      if (k >= 2 && k <= 20 && Math.abs(r / k - 1) <= 0.01) return k;
    }
  }
  return null;
}

/**
 * THE SPLIT GUARD, WITH THE FILER'S OWN RECORD AS THE FIRST WITNESS.
 *
 * Inferring a split from two guidance ranges is a last resort: it only works
 * when both releases guided the same per-share metric for the same period and
 * both were parsed. The filer states the split itself, in XBRL — the
 * conversion-ratio element, and every share count it re-presented afterwards —
 * and `splitFactorSince` reads it. So ask EDGAR first, and only fall back to
 * the ratio between two guides when EDGAR is silent (a filer that tags neither
 * signal, or a split announced but not yet restated).
 *
 * Either way the consequence is the same and deliberate: per-share comparisons
 * drawn from the pre-split release are REFUSED, never rescaled. A guide we
 * restated is no longer the company's guide.
 */
function splitSincePriorRelease(
  facts: any,
  priorFilingDate: string | null | undefined,
  current: GuidanceFigure[],
  prior: GuideVsActual[],
): number | null {
  if (priorFilingDate) {
    const k = splitFactorSince(facts, String(priorFilingDate));
    if (k != null && Number.isFinite(k) && Math.abs(k - 1) > 0.01) return k;
  }
  return perShareSplitFactor(current, prior);
}

/**
 * The benchmark to print beside a tile: what the number was expected to be.
 *
 * An earnings feed writes "Adj Gross Margin: 75.0% (Est. 75%)". That estimate is
 * bought from a consensus vendor, and no free source carries a consensus gross
 * margin, EBITDA or free cash flow — only revenue and EPS, and even those only
 * until the feed rolls to the next quarter (Yahoo still holds NetApp's July
 * quarter and has already dropped NVIDIA's).
 *
 * What IS always available, for every metric a company chose to guide, is the
 * range the company itself put its name to a quarter ago. That is a better
 * benchmark than consensus, not a worse one: it is the number management was
 * measured against. So each tile gets whichever exists — the street's estimate
 * where the feed still points at the reported quarter, the filer's own guide
 * otherwise — and is explicit about which of the two it is showing.
 */
interface TileRef {
  low: number | null; high: number | null; unit: string;
  basis: 'gaap' | 'adjusted' | null;
  source: 'guide' | 'estimate';
  /** in-line when the actual lands inside the range; a point range gets ±0.5%. */
  verdict: 'above' | 'below' | 'in-line' | null;
  actual: number | null;
}
/**
 * Signed, never sized. Every guided metric this is used for — revenue, EPS,
 * EBITDA, margin, free cash flow — is one where HIGHER IS BETTER whatever the
 * sign, so the comparison is a position on the number line and nothing here
 * takes an absolute value except the point-guide tolerance, which is a width.
 * Titan Machinery's −$1.75 to −$1.25 adjusted-EPS range is the case that makes
 * the distinction visible: a −$1.40 actual lands inside it and is IN-LINE, a
 * −$1.10 actual is above it (a smaller loss, so a beat), and a magnitude
 * comparison would have inverted both.
 */
function tileVerdict(low: number | null, high: number | null, actual: number | null): TileRef['verdict'] {
  if (actual == null || low == null && high == null) return null;
  const lo = Math.min(low ?? high!, high ?? low!);
  const hi = Math.max(low ?? high!, high ?? low!);
  if (lo === hi) {
    const tol = Math.abs(lo) * 0.005;
    return actual > hi + tol ? 'above' : actual < lo - tol ? 'below' : 'in-line';
  }
  return actual > hi ? 'above' : actual < lo ? 'below' : 'in-line';
}


/**
 * Build the per-tile benchmarks. Keyed by the metric the tile shows, so the
 * card can look one up without knowing where it came from.
 */
function tileRefs(
  forQuarter: Array<GuideVsActual & { actual: number | null }>,
  streetRevenue: { est: number | null; actual: number | null },
): Record<string, TileRef> {
  const out: Record<string, TileRef> = {};
  for (const g of forQuarter) {
    // One entry per metric; a GAAP guide is the honest benchmark for a GAAP
    // tile and an adjusted guide for an adjusted one, so both are kept under
    // distinct keys rather than one overwriting the other.
    const key = g.basis === 'adjusted' ? `${g.metric}:adjusted` : g.metric;
    if (out[key]) continue;
    out[key] = {
      low: round6(g.guide_low), high: round6(g.guide_high), unit: g.unit,
      basis: g.basis, source: 'guide',
      actual: round6(g.actual), verdict: tileVerdict(g.guide_low, g.guide_high, g.actual),
    };
  }
  // The street's revenue number, but only while the feed still points at the
  // quarter that was reported. It is a point estimate, so the same ±0.5% band
  // a point guide gets applies.
  if (streetRevenue.est != null && streetRevenue.actual != null) {
    out['revenue:street'] = {
      low: round6(streetRevenue.est), high: round6(streetRevenue.est), unit: 'usd',
      basis: null, source: 'estimate',
      actual: round6(streetRevenue.actual),
      verdict: tileVerdict(streetRevenue.est, streetRevenue.est, streetRevenue.actual),
    };
  }
  return out;
}

/**
 * The street's revenue estimate for the quarter just reported — matched by the
 * date the estimate's period ends, never by which slot the feed calls "0q".
 * After a company reports, the feed rolls that slot forward to the NEXT quarter;
 * taking it regardless would print next quarter's consensus beside this
 * quarter's revenue. So it is used only when its end date really is this
 * quarter's, and is simply absent for every filer whose feed has moved on.
 */
/** The midpoint of a guided range — the number management put its name to. */
function figMidOf(f: { low?: number | null; high?: number | null }): number | null {
  const lo = typeof f.low === 'number' ? f.low : null;
  const hi = typeof f.high === 'number' ? f.high : null;
  if (lo != null && hi != null) return (lo + hi) / 2;
  return lo ?? hi;
}

function streetRevenueFor(fwd: ForwardEstimate[], periodEnd: string | null): number | null {
  if (!periodEnd || !fwd.length) return null;
  const hits = fwd.filter((f) => f.end_date && f.revenue != null
    && Math.abs(daysBetween(periodEnd, f.end_date)) <= 20);
  if (hits.length !== 1) return null;              // ambiguous or absent → nothing
  return hits[0].revenue;
}

/** A guidance item plus the verdict, ready for the card. */
function withActual(
  items: GuideVsActual[],
  f: { revenue: number | null; operating_income: number | null; net_income: number | null; eps: number | null },
  extra: { adj_eps: number | null; fcf: number | null; gross_profit: number | null },
  splitBetween = false,
) {
  return items.map((g) => {
    // A per-share guide given before a split cannot be measured against a
    // post-split actual, and restating it would put our arithmetic in the
    // company's mouth. Say nothing instead.
    if (splitBetween && g.unit === 'usd_share') {
      return { ...g, actual: null, compare: null, refused: 'shares split since this guide was given' };
    }
    const actual = actualForGuide(g, f, extra);
    const withA = { ...g, actual };
    return { ...withA, compare: actual == null ? null : compareToGuide(withA, actual) };
  });
}

/**
 * How this quarter's outlook moved against the one given a quarter ago.
 *
 * "Raised FY27 revenue guidance by 1.3%" is a different fact from "beat the
 * quarter", and it is often the one that moves the stock. Both sides come from
 * the filers' own releases — this release's figures against the previous
 * release's figures for the SAME metric, basis and period label — so nothing is
 * inferred and a company that simply repeated itself reads "reiterated".
 */
/** Kill float artefacts before publishing: 2075000000.0000002 is $2.075B. */
const round6 = (v: number | null | undefined): number | null =>
  (typeof v === 'number' && Number.isFinite(v))
    ? (Math.abs(v) >= 1 ? Math.round(v * 1e4) / 1e4 : Math.round(v * 1e6) / 1e6)
    : null;

function guideChange(
  current: GuidanceFigure[],
  priorYear: GuideVsActual[],
  knownSplit?: number | null,
): Array<{
  metric: string; basis: string | null; period_label: string | null;
  prev_low: number | null; prev_high: number | null;
  new_low: number | null; new_high: number | null;
  direction: 'raised' | 'lowered' | 'reiterated' | 'narrowed' | 'widened';
  delta_pct: number | null; unit: string;
  /** zzz854: the prior side is the company's previous RELEASE's guidance (never a reported actual), for its own stated period */
  prev_kind: 'guidance'; prev_period_label: string | null;
}> {
  const out: ReturnType<typeof guideChange> = [];
  const mid = (lo: number | null, hi: number | null) =>
    lo != null && hi != null ? (lo + hi) / 2 : lo ?? hi ?? null;
  // The caller has already asked EDGAR whether the shares split; only fall back
  // to inferring it from the two ranges when it has not.
  const split = (knownSplit != null && Math.abs(knownSplit - 1) > 0.01)
    ? knownSplit : perShareSplitFactor(current, priorYear);
  for (const c of current) {
    if (c.period !== 'year') continue;                 // only the FY guide is comparable across releases
    if (split && c.unit === 'usd_share') continue;     // two share counts, not a revision — see above
    const p = priorYear.find((x) => x.metric === c.metric && x.basis === c.basis
      && fyKey(x.guided_for_label) === fyKey(c.period_label));
    if (!p) continue;
    const nm = mid(c.low, c.high), pm = mid(p.guide_low, p.guide_high);
    if (nm == null || pm == null) continue;
    const span = (lo: number | null, hi: number | null) =>
      lo != null && hi != null ? Math.abs(hi - lo) : null;
    const ns = span(c.low, c.high), ps = span(p.guide_low, p.guide_high);
    // "Unchanged" has to have a tolerance: a filer that rounds $14.06–$14.12 to
    // $14.05–$14.15 has not raised anything.
    const rel = Math.abs(pm) > 1e-9 ? (nm - pm) / Math.abs(pm) : null;
    const same = rel != null ? Math.abs(rel) < 0.002 : nm === pm;
    let direction: 'raised' | 'lowered' | 'reiterated' | 'narrowed' | 'widened';
    // A range that moved out at BOTH ends widened; calling that "lowered"
    // because its midpoint slipped 0.5% (Autodesk: $8.07-8.63 to $7.89-8.72)
    // describes the arithmetic and misses what the company did.
    const widened = c.low != null && c.high != null && p.guide_low != null && p.guide_high != null
      && c.low < p.guide_low && c.high > p.guide_high;
    const narrowed = c.low != null && c.high != null && p.guide_low != null && p.guide_high != null
      && c.low > p.guide_low && c.high < p.guide_high;
    if (widened) direction = 'widened';
    else if (narrowed && same) direction = 'narrowed';
    else if (!same) direction = nm > pm ? 'raised' : 'lowered';
    else if (narrowed) direction = 'narrowed';
    else direction = 'reiterated';
    out.push({
      metric: c.metric, basis: c.basis, period_label: c.period_label,
      prev_low: round6(p.guide_low), prev_high: round6(p.guide_high),
      new_low: round6(c.low), new_high: round6(c.high),
      direction,
      // A percentage change in a percentage guide is meaningless — margins and
      // comps move in points, so the delta stays absolute for them.
      delta_pct: c.unit === 'pct' ? null : rel != null ? rel * 100 : null,
      unit: c.unit,
      prev_kind: 'guidance',
      prev_period_label: fyKey(p.guided_for_label) || null,
    });
  }
  return out;
}

/** zzz805 — the pending reply: queue place AND measured progress for the day. */
function pendingBody(date: string, days: number, key: string) {
  const pr = _queue.getProgress(key);
  const last = _queue.lastRun(key);
  return {
    pending: true,
    filing_date: date,
    window_days: days,
    engine_version: US_ENGINE_VERSION,
    // Honest arithmetic for the progress line: how many sessions are ahead of
    // this one, how many the server is working through, and — for the one in
    // progress — how many of its filers are done.
    queue_place: _queue.place(key) || 1,
    queue_length: _queue.length(),
    progress: pr ? { stage: pr.stage, done: pr.done, total: pr.total, elapsed_s: Math.round((Date.now() - pr.started_at) / 1000) } : null,
    last_error: last && !last.ok ? last.error : null,
  };
}

/** zzz806 — the best stated YoY growth among forward-visibility metrics
 *  (backlog, RPO, cRPO, bookings, ARR, net new ARR). A metric with no stated
 *  change is not a trend and returns nothing. */
function visibilityGrowth(metrics: any[] | null | undefined): { pct: number; label: string } | null {
  const ids = new Set(['backlog', 'rpo', 'crpo', 'arr', 'net_new_arr', 'bookings']);
  let best: { pct: number; label: string } | null = null;
  for (const m of metrics || []) {
    if (!m || !ids.has(String(m.id))) continue;
    const y = typeof m.yoy_pct === 'number' && Number.isFinite(m.yoy_pct) ? m.yoy_pct : null;
    if (y == null) continue;
    if (!best || y > best.pct) best = { pct: y, label: String(m.label || m.id) };
  }
  return best;
}

// ── zzz879 — ONE CARD PER COMPANY PER QUARTER ACROSS SESSIONS ─────────────
// A one-session payload loses every card whose company+quarter an earlier
// session (last 7) already showed — see lib/us-session-dedupe.ts. Applied when
// the payload is SERVED, so the order sessions were graded in does not matter.
// Each session's small index is kept in memory and in KV; a missing index is
// built once from that session's stored payload.
const _sessIdx = new Map<string, { at: number; index: string[] | null }>();
const SESS_IDX_MEM_MS = 6 * 3600_000;
async function sessionIndexFor(date: string): Promise<string[] | null> {
  const m = _sessIdx.get(date);
  if (m && Date.now() - m.at < SESS_IDX_MEM_MS) return m.index;
  let index: string[] | null = null;
  const stored = await sharedRead(US_SESSION_INDEX_KEY(date)).catch(() => undefined);
  if (Array.isArray(stored)) index = stored as string[];
  else {
    const mem = _cache.get(`${date}|1`)?.data;
    const p = mem?.by_tier ? mem : unzipPayload(await sharedRead(`us-graded:${US_ENGINE_VERSION}:${date}|1`).catch(() => null));
    if (p?.by_tier) { index = sessionIndexOf(p); void kvSet(US_SESSION_INDEX_KEY(date), index, US_SESSION_INDEX_TTL_S).catch(() => {}); }
  }
  _sessIdx.set(date, { at: Date.now(), index });
  return index;
}
// zzz963 — every served payload also carries the lowered-outlook check (lib/us-guide-check): a top-tier row whose management
// lowered guidance (filing, slides, call or news) is shown as MIXED. Results are computed by the us-guide-check job.
async function withSessionDedupe(payload: any, date: string, days: number, explicit: string): Promise<any> {
  try { payload = await overlayGuideChecks(payload); if (payload?.by_tier) payload = { ...payload, overlay_v: US_OVERLAY_VERSION }; } catch { /* never let the check break the page */ }
  // zzz1205 — gross-margin move on rows graded before it existed (pure, from the row's own series; never changes the tier)
  // zzz1211 — the gross-margin ceiling also reaches cached days: a row it moves is re-bucketed and its sentence re-written
  try {
    if (payload?.by_tier) {
      let moved = false;
      for (const rows of Object.values(payload.by_tier) as any[][]) for (const r of rows || []) {
        if (r && (!r.gross_margin || r.gm_rule_v !== 1)) { if (applyGrossMargin(r)) moved = true; r.gm_rule_v = 1; }
      }
      if (moved) {
        const all = (Object.values(payload.by_tier) as any[][]).flat();
        const nb: any = { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] };
        for (const r of all) {
          if (r.tier_before_margin_cap && r.narrative_stem) {
            try { r.narrative = composeUsNarrative(r.narrative_stem, r.caveat_tags || [], r.methodology_tags || [], r.tier, r.company || r.ticker, r.quarter, r.market_context || []) + (r.narrative_tail || ''); } catch { /* keep */ }
          }
          (nb[r.tier] || nb.MIXED).push(r);
        }
        payload = { ...payload, by_tier: nb };
      }
    }
  } catch { /* never let the margin rule break the page */ }
  if (!explicit) payload = await withFinalDay(payload);   // zzz1442 — preliminary / note-symbol cards replaced by the full grade
  // zzz1367 — two-share-class companies: market value from the exchange list when the filing's share count is one class or missing
  if (payload?.by_tier) await repairUsMarketCaps((Object.values(payload.by_tier) as any[][]).flat());
  return withSessionDedupeInner(payload, date, days, explicit);
}
async function withSessionDedupeInner(payload: any, date: string, days: number, explicit: string): Promise<any> {
  if (explicit || days !== 1 || !payload?.by_tier) return payload;
  try {
    // this session's own index, for the sessions after it
    if (!_sessIdx.get(date)?.index) {
      const own = sessionIndexOf(payload);
      _sessIdx.set(date, { at: Date.now(), index: own });
      if (date < etToday()) void kvSet(US_SESSION_INDEX_KEY(date), own, US_SESSION_INDEX_TTL_S).catch(() => {});
    }
    const prior = priorSessions(date);
    // 8 at a time: a session without a stored index is rebuilt from its whole payload, and 40 of those at once is a memory spike
    const idx: Array<string[] | null> = [];
    for (let i = 0; i < prior.length; i += 8) idx.push(...await Promise.all(prior.slice(i, i + 8).map((d) => sessionIndexFor(d).catch(() => null))));
    return dropShownEarlier(payload, prior.map((d, i) => ({ date: d, index: idx[i] || [] })));
  } catch {
    return payload;                                   // never let the check break the page
  }
}

export async function GET(req: Request) {
  const t0 = Date.now();
  const { searchParams } = new URL(req.url);
  const force = searchParams.get('force') === '1';
  const explicit = (searchParams.get('tickers') || '').trim();

  const today = etToday();
  let date = (searchParams.get('date') || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = today;
  // Never grade the future — but after 17:30 ET EDGAR already stamps new 8-Ks
  // with the next weekday's date, so that date is allowed (zzz912: the late
  // after-close sweep could never see the evening reporters).
  const maxDate = edgarFilingDateNow();
  if (date > maxDate) date = maxDate;

  let days = parseInt(searchParams.get('days') || '', 10);
  if (!Number.isFinite(days) || days < 1) days = DEFAULT_WINDOW_DAYS;
  days = Math.min(days, 15);

  const cacheKey = explicit ? `T:${explicit}` : `${date}|${days}`;
  // ── THE SHARED CACHE FOR A COMPLETED SESSION ───────────────────────────
  //
  // A completed session is immutable and expensive: the heaviest day of an
  // earnings wave is two hundred filers behind SEC's politeness gate, and it
  // is precisely those days that exceed the client's timeout — so the client
  // gives up, retries, and the server starts the SAME two hundred filers from
  // nothing. That is why the bench kept arriving with the big days missing:
  // 26 and 27 August carried CRM, CRWD, OKTA, ANF, SJM, WSM, VEEV, A and a
  // dozen more, and they were the two days that never landed.
  //
  // `_cache` above only helps while one server instance stays warm. This one
  // is Redis: it survives a restart, it is shared by every instance, and it is
  // written as soon as the work finishes — including when the client that
  // asked for it has already walked away. The retry then costs one read.
  const kvKey = `us-graded:${US_ENGINE_VERSION}:${cacheKey}`;
  const cacheOnlyParam = searchParams.get('cache_only') === '1';
  // zzz807 — the page's own window asks with prio=1 and outranks background
  // sweeps in the grading queue; within a priority, newest day first.
  const prio = Math.max(0, Math.min(9, parseInt(searchParams.get('prio') || '0', 10) || 0));
  // zzz805 — A DAY ALREADY QUEUED OR RUNNING IS A PROGRESS QUESTION. Checked
  // before any cache: during a forced re-grade the previous payload is still in
  // the caches, and serving it would end the re-scan with the old answer.
  if (cacheOnlyParam && !explicit && _queue.known(cacheKey)) {
    if (prio > 0) _queue.enqueue(cacheKey, false, prio);    // raise it, never re-add it
    return NextResponse.json(pendingBody(date, days, cacheKey), { headers: { 'x-mc-cache': 'pending', 'Cache-Control': 'no-store' } });
  }
  // zzz805 — `force` on a cache_only probe means "re-grade this day ONCE": the
  // in-memory copy is dropped and the grade is queued with force (so it also
  // skips the shared cache). The page sends force only on the first request
  // of a re-scan; every later poll is a plain probe and is served the new
  // result the moment it lands. This used to re-queue the day on every poll.
  if (cacheOnlyParam && !explicit && force) {
    _cache.delete(cacheKey);
    _bgOrigin = new URL(req.url).origin;
    _queue.enqueue(cacheKey, true, prio);
    return NextResponse.json(pendingBody(date, days, cacheKey), { headers: { 'x-mc-cache': 'pending', 'Cache-Control': 'no-store' } });
  }
  if (!force) {
    const hit = _cache.get(cacheKey);
    // A window graded while `date` was still running is not reused once that
    // ET day has ended — it misses every filer that came in after it was
    // graded (the after-close reporters), and the page would then cache that
    // partial day as final. Explicit-ticker lookups are not day-bound.
    if (hit && (explicit
      ? Date.now() - hit.at < hit.ttl
      : snapshotFresh(date, hit.at, Date.now(), hit.ttl, hit.ttl))) {
      return NextResponse.json(await withSessionDedupe(hit.data, date, days, explicit), {
        headers: { 'x-mc-cache': 'hit', 'Cache-Control': 'private, max-age=60' },
      });
    }
    if (!explicit && date < today) {
      try {
        const shared = unzipPayload(await sharedRead(kvKey));
        if (shared?.by_tier) {
          _cache.set(cacheKey, { at: Date.now(), ttl: 90 * 24 * 3600_000, data: shared });
          return NextResponse.json(await withSessionDedupe(shared, date, days, explicit), {
            headers: { 'x-mc-cache': 'shared', 'Cache-Control': 'private, max-age=60' },
          });
        }
        // ── zzz807 — A RULES CHANGE IS NOT A DATA CHANGE ────────────────
        // No payload under this engine version: look for the same day under
        // an EARLIER version and regrade it in-process from the figures its
        // rows already carry. Milliseconds, no SEC — the day comes back on
        // this request, already under the new rules, and is stored under the
        // new version so the next reader gets it straight.
        for (const v of US_ENGINE_PREVIOUS_VERSIONS) {
          const prev = unzipPayload(await sharedRead(`us-graded:${v}:${cacheKey}`));
          if (!prev?.by_tier) continue;
          const re = regradeDayPayload(prev);
          if (!re) continue;
          _cache.set(cacheKey, { at: Date.now(), ttl: 90 * 24 * 3600_000, data: re });
          void kvSet(kvKey, zipPayload(re), 30 * 24 * 3600).catch(() => {});
          return NextResponse.json(await withSessionDedupe(re, date, days, explicit), {
            headers: { 'x-mc-cache': 'regraded', 'Cache-Control': 'private, max-age=60' },
          });
        }
      } catch {
        // ── A FAILED READ IS NOT AN ABSENT SESSION  (zzz604) ────────────────
        //
        // This catch used to fall straight through to "grade it", and that is
        // the bug behind "fast to sixteen, then very slow". After a restart the
        // page asks for thirty sessions at once; the first several Redis reads
        // land and paint, and the rest — each pulling a hundred kilobytes or
        // more through the same REST connection — time out. Every one of those
        // timeouts was read as "this session isn't cached", so the server threw
        // away thirty perfectly good cached days and started re-grading them
        // from EDGAR: ten minutes of work to rediscover an answer it already
        // had, while the reader watched the counter stop at sixteen.
        //
        // A read that FAILS and a key that is ABSENT are different facts and
        // must lead to different actions. Absent → grade it. Failed → say so
        // and let the caller ask again in a moment; by then the reads ahead of
        // it have finished and the answer is in memory. Nothing is recomputed.
        if (cacheOnlyParam) {
          return NextResponse.json(
            { pending: true, filing_date: date, window_days: days, engine_version: US_ENGINE_VERSION,
              cache_read_failed: true, queue_place: 0, queue_length: _queue.length() },
            { headers: { 'x-mc-cache': 'read-failed', 'Cache-Control': 'no-store' } },
          );
        }
      }
    }
  }

  // ── "IS IT READY?" — A QUESTION THAT MUST ALWAYS ANSWER AT ONCE ─────────
  //
  // The page sweeps a window four sessions at a time. A session already in
  // Redis answers in a second; a heavy one takes minutes, and while it does it
  // holds one of those four slots, so the whole window crawls behind the few
  // slowest days. Raising the server's own ceiling made that WORSE from the
  // reader's side: the browser now waits longer before giving up.
  //
  // With `cache_only=1` the route never computes on the caller's clock. Either
  // the session is cached and is returned, or the grading is started in the
  // background — over loopback, where no edge timeout can kill it — and the
  // caller is told `pending` immediately. The sweep therefore paints every warm
  // session at once and lets the heavy ones arrive when they are ready, which
  // is the difference between "10 of 30 after several minutes" and a window
  // that is on screen instantly with a few days still filling in.
  const cacheOnly = cacheOnlyParam;
  if (cacheOnly && !explicit) {
    // zzz805 — a day whose last grade FAILED is reported as failed, with when
    // it will be retried, instead of being queued again on every poll.
    const decision = decideCacheOnly({
      known: _queue.known(cacheKey), force: false, cacheHit: false,
      last: _queue.lastRun(cacheKey), now: Date.now(),
    });
    if (decision.kind === 'failed') {
      return NextResponse.json(
        { pending: false, source_failed: true, filing_date: date, window_days: days,
          engine_version: US_ENGINE_VERSION, error: decision.error,
          retry_in_s: Math.round(decision.retryInMs / 1000) },
        { headers: { 'x-mc-cache': 'failed', 'Cache-Control': 'no-store' } },
      );
    }
    _bgOrigin = new URL(req.url).origin;
    _queue.enqueue(cacheKey, false, prio);
    return NextResponse.json(pendingBody(date, days, cacheKey), { headers: { 'x-mc-cache': 'pending', 'Cache-Control': 'no-store' } });
  }

  // A live (non-cache_only) grade of a cold day claims the same slot, so a
  // probe arriving mid-computation reports "pending" without starting a
  // duplicate sweep of the very same two hundred filers.
  const claimedHere = !explicit && bgClaim(cacheKey);

  const notes: string[] = [];
  let truncated = false;
  // zzz805 — how this run ended, for the queue's record; and a hard budget so
  // a run always FINISHES with what it has rather than being killed with
  // nothing (the route's ceiling is 900s).
  let _outcome: { ok: boolean; error?: string | null } | null = null;
  const deadline = t0 + RUN_BUDGET_MS;
  const overBudget = () => Date.now() > deadline;
  let budgetSkipped = 0;
  const prog = (stage: string, done?: number, total?: number) => {
    if (!explicit) _queue.setProgress(cacheKey, { stage, ...(done != null ? { done } : {}), ...(total != null ? { total } : {}) });
  };

  try {
    // ── 1. gather the filer set ──────────────────────────────────────────
    let filings: EdgarFiling[] = [];
    let windowStart: string | null = null;
    let reportedEarlier: EdgarFiling[] = [];
    let excluded: ExclusionCounts = {};
    let filerFetch: ReturnType<typeof classifyFilerFetch> | null = null;

    if (explicit) {
      // Debug / verification path: grade an explicit ticker list off each
      // company's most recent filing. Used to eyeball the engine against a
      // known source without waiting for a filing day.
      const wanted = explicit.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 25);
      const resolved = await pooled(wanted, 6, async (t) => ({ t, cik: await tickerToCik(t) }));
      const unresolved: string[] = [];
      const subs = await pooled(resolved.filter((r) => r?.cik), 5, async (r) => ({ r, s: await submissions(r!.cik!) }));
      for (const r of resolved) if (r && !r.cik) unresolved.push(r.t);
      for (const x of subs) {
        if (!x?.r?.cik) continue;
        // Use the company's most recent earnings 8-K as the event so the
        // reaction window is real, not today's date.
        let filed = date;
        const last202 = x.s?.recent.find((f) => f.form === '8-K' && f.items.includes('2.02'));
        // NOT EVERY FILER ANNOUNCES ON AN 8-K. Taylor Devices reports by
        // filing its 10-K and nothing else: no Item 2.02 exists, and this
        // used to stamp the row with TODAY'S date — a company that reported in
        // August appeared on the bench as having reported this morning, with a
        // reaction window measured from a day on which nothing happened. The
        // periodic filing IS the announcement for such a filer, so its date is
        // the event date and its index page is the document.
        const lastPeriodic = x.s?.recent.find((f) => f.form === '10-Q' || f.form === '10-K');
        const src = last202 || lastPeriodic || null;
        if (src?.filingDate) filed = src.filingDate;
        // zzz1163 — every earnings 8-K on file, so a later non-results Item 2.02 (an operations update, SM 14 Oct) can be swapped
        // for the 8-K that actually announced the quarter whose XBRL is on file (see the freshness step).
        const earnings8k = (x.s?.recent || []).filter((f) => f.form === '8-K' && f.items.includes('2.02')).slice(0, 8)
          .map((f) => ({ filingDate: f.filingDate, accession: f.accession }));
        filings.push(<any>{
          _earnings8k: earnings8k, _periodic: lastPeriodic ? { filingDate: lastPeriodic.filingDate, accession: lastPeriodic.accession, form: lastPeriodic.form } : null,
          cik: String(x.r.cik).padStart(10, '0'), cikNum: x.r.cik!,
          ticker: x.r.t, company: x.s?.name || x.r.t,
          form: last202 ? '8-K' : (lastPeriodic?.form || '10-Q'),
          items: last202?.items || [], accession: src?.accession || '',
          filed, period: null, sic: x.s?.sic || null,
          filing_url: src
            ? `https://www.sec.gov/Archives/edgar/data/${x.r.cik}/${src.accession.replace(/-/g, '')}/${src.accession}-index.htm`
            : `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${x.r.t}&type=8-K`,
        });
      }
      if (unresolved.length) notes.push(`unresolved tickers (no SEC match): ${unresolved.join(', ')}`);
      notes.push('explicit-ticker mode: each name is graded off its most recent earnings 8-K');
    } else {
      const dates: string[] = [];
      for (let i = 0; i < days; i++) {
        const d = isoAddDays(date, -i);
        if (!isWeekend(d)) dates.push(d);               // EDGAR generates nothing on weekends
      }
      windowStart = dates.length ? dates[dates.length - 1] : date;
      prog('finding the earnings filers on EDGAR');
      // `pooled` turns a thrown fetch into `undefined`. That is NOT an empty
      // day, and treating it as one is how a 403 from SEC became "0 filers"
      // — cached for a month when the date was in the past. (zzz805)
      const perDay = await pooled(dates, 3, (d) => earningsFilersOn(d));
      filerFetch = classifyFilerFetch(dates, perDay as any, today);
      if (filerFetch.status === 'failed') {
        throw Object.assign(new Error(`SEC EDGAR filer list could not be fetched for ${filerFetch.failed.join(', ')} — will retry`), { sourceFailed: true });
      }
      if (filerFetch.status === 'partial') {
        notes.push(`SEC EDGAR filer list could not be fetched for ${filerFetch.failed.join(', ')} — those days are missing from this window and will be retried`);
      }
      // Say how many filers each day left out and why (OTC / unlisted, shells)
      // — a thin day must not look complete when it is not.
      excluded = mergeExclusions(...dates.map((d) => earningsFilerExclusions(d)));
      {
        const line = formatExclusions(excluded);
        if (line) notes.push(line);
      }
      const byCik = new Map<number, EdgarFiling>();
      for (const list of perDay) {
        for (const f of (list || [])) {
          const prev = byCik.get(f.cikNum);
          // An 8-K in the window beats a 10-Q in the window for the same company.
          if (!prev) { byCik.set(f.cikNum, f); continue; }
          const prevIs8K = prev.form === '8-K', curIs8K = f.form === '8-K';
          if (curIs8K && !prevIs8K) byCik.set(f.cikNum, f);
          else if (curIs8K === prevIs8K && f.filed > prev.filed) byCik.set(f.cikNum, f);
        }
      }
      filings = Array.from(byCik.values());

      // A 10-Q/10-K is usually NOT the announcement — the press release (8-K
      // Item 2.02) came days or weeks earlier. HD, CSCO and KEYS were showing
      // up 1–3 weeks after the market had traded their prints because their
      // 10-Q landed in the window. Re-date each periodic filer to its real
      // announcement; if that falls before the window, it was reported earlier
      // and is listed as such rather than graded as fresh.
      const periodic = filings.filter((f) => f.form !== '8-K');
      const redated = await pooled(periodic, 5, async (f) => ({ f, a: await announcementDateFor(f.cikNum, f.filed) }));
      const dropEarlier = new Set<number>();
      for (const x of redated) {
        if (!x) continue;
        if (x.a.via === '8-K') {
          if (x.a.date < windowStart!) { dropEarlier.add(x.f.cikNum); x.f.filed = x.a.date; }
          else { x.f.filed = x.a.date; x.f.form = '8-K'; x.f.items = ['2.02']; }
        }
      }
      reportedEarlier = filings.filter((f) => dropEarlier.has(f.cikNum));
      filings = filings.filter((f) => !dropEarlier.has(f.cikNum));
    }

    const rawTotal = filings.length;

    // Resolve any ticker the display name did not carry, then drop unlisted
    // filers (funds, trusts, private filers) — nothing to price or grade.
    const cikMap = await cikTickerMap();
    for (const f of filings) if (!f.ticker) f.ticker = cikMap.get(f.cikNum) || null;
    await toCommonTickers(filings);   // zzz1442 — MBINN (a preferred share) → MBIN
    let listed = filings.filter((f) => !!f.ticker);
    listed.sort((a, b) => (b.filed.localeCompare(a.filed)) || a.company.localeCompare(b.company));
    if (listed.length > MAX_CANDIDATES) {
      listed = listed.slice(0, MAX_CANDIDATES);
      truncated = true;
      notes.push(`filer set truncated to the ${MAX_CANDIDATES} most recent listed filings`);
    }

    // ── 2. prices + technicals (cheap, parallel) ─────────────────────────
    prog('reading prices', 0, listed.length);
    const spy12 = await spyReturn12m();
    const techs = await pooled(listed, 8, (f) => usTechnicals(f.ticker!, f.filed));

    const pending: PendingFiler[] = [];
    const addPending = (f: EdgarFiling, reason: PendingFiler['reason']) => {
      pending.push({
        ticker: f.ticker || '', company: f.company, form: f.form,
        filed: f.filed, filing_url: f.filing_url, reason,
      });
    };
    for (const f of reportedEarlier) addPending(f, 'reported-earlier');

    const withPrice: Array<{ f: EdgarFiling; t: UsTechnicals }> = [];
    let noPrice = 0;
    for (let i = 0; i < listed.length; i++) {
      const t = techs[i];
      if (!t) { noPrice++; addPending(listed[i], 'no-price'); continue; }
      withPrice.push({ f: listed[i], t });
    }

    // ── 3. fundamentals from companyfacts ────────────────────────────────
    prog('reading each filer\u2019s XBRL', 0, listed.length);
    const budgetMiss = new Set<number>();
    const factsSince = (() => { const d = new Date(`${/^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? date : new Date().toISOString().slice(0, 10)}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 66); return d.toISOString().slice(0, 10); })();
    const facts = await pooled(withPrice, 5, async (x, i) => {
      // zzz805 — past the run budget, stop pulling new filers; they are
      // listed as not graded (time budget) instead of the run dying at 900s.
      if (overBudget()) { budgetMiss.add(i); _queue.tick(cacheKey); return null; }
      // zzz1270: kept for the whole build, so only the last 5.5 years of each file are held (see slimCompanyFacts)
      try { return slimCompanyFacts(await companyFacts(x.f.cikNum), factsSince); } finally { if (!explicit) _queue.tick(cacheKey); }
    });

    interface Prepared {
      f: EdgarFiling; t: UsTechnicals; shares: number | null; facts: any;
      fundamentals: ReturnType<typeof extractFundamentals>;
    }
    const prepared: Prepared[] = [];
    const awaitingXbrl: Array<{ f: EdgarFiling; t: UsTechnicals; facts: any }> = [];   // candidates for a PRELIM grade
    let pendingXbrl = 0;
    for (let i = 0; i < withPrice.length; i++) {
      const fx = facts[i];
      const { f, t } = withPrice[i];
      if (budgetMiss.has(i)) { budgetSkipped++; addPending(f, 'time-budget'); continue; }
      if (!fx) { pendingXbrl++; addPending(f, 'xbrl-not-posted'); awaitingXbrl.push({ f, t, facts: null }); continue; }
      // For a 10-Q/10-K the reported period IS the fiscal period; for an 8-K,
      // `period_ending` is the event date, so let the extractor take the newest.
      const asOf = /^10-/.test(f.form) && f.period ? f.period : null;
      const fund = extractFundamentals(fx, asOf);
      if (!fund.q_end) { pendingXbrl++; addPending(f, 'xbrl-not-posted'); awaitingXbrl.push({ f, t, facts: fx }); continue; }
      // Stale-quarter guard — see header note. The 8-K is real but the XBRL on
      // file is last quarter's: a PRELIM candidate too.
      // Already-public guard. If the quarter's figures reached EDGAR more than
      // 7 days BEFORE the filing we are crediting, this filing is not the
      // announcement OF THAT QUARTER. AIN's 1 Sep 8-K carried an Item 2.02
      // header for a strategic-review update 63 days after its quarter end;
      // its Q2 numbers had been on EDGAR since the 4 Aug 10-Q. But when a whole
      // fiscal quarter has elapsed since the XBRL quarter end, a NEWER quarter
      // has closed and the 8-K is its announcement with the numbers not posted
      // yet — a fast reporter (a bank on 14 Jul holds 31 Mar in XBRL, 105 days)
      // was being dropped as "reported earlier". See classifyXbrlFreshness.
      const fresh = classifyXbrlFreshness({
        filed: f.filed, qEnd: fund.q_end, qFiled: fund.q_filed,
        // zzz1163 — the explicit (re-grade) path used to skip this check, so a later non-results 8-K was credited with LAST
        // quarter's XBRL and labelled the next quarter (SM, VG: Q2 figures shown as "Q3 FY26"; MAN's real Q3 print graded on Q2).
        maxLagDays: MAX_QUARTER_LAG_DAYS, checkAlreadyPublic: true,
      });
      if (fresh === 'quarter-stale') {
        pendingXbrl++; addPending(f, 'quarter-stale'); awaitingXbrl.push({ f, t, facts: fx }); continue;
      }
      if (fresh === 'reported-earlier') {
        const sw = explicit ? announcingFiling(f as any, fund.q_end, fund.q_filed) : null;
        if (!sw) { addPending(f, 'reported-earlier'); continue; }
        // the quarter on file was announced by an earlier filing: grade it under THAT date
        Object.assign(f, sw);
      }
      prepared.push({ f, t, facts: fx, shares: sharesOutstandingFromFacts(fx, fund.q_end), fundamentals: fund });
    }

    // ── 4. cohort RS, consensus, then grade ──────────────────────────────
    assignRsRatings(prepared.map((p) => p.t), spy12);
    // Surprise must be like-for-like: Nasdaq's ADJUSTED actual vs ADJUSTED
    // consensus. Comparing the filing's GAAP EPS to a street estimate made
    // Toro look like a 38% miss on a quarter it beat on the basis analysts
    // actually use. The GAAP figure stays in the YoY tile; the surprise chip
    // is street vs street.
    // The consensus captured before each print, read alongside everything else
    // so it costs no extra round trip. Absent for any quarter that reported
    // before the capture existed — which reads as "no estimate", correctly.
    const snapshots = await pooled(prepared, 8, (p) =>
      readEstimateSnapshot(p.f.ticker || '', p.fundamentals.q_end).catch(() => null));

    const [surprises, guidances, forwards, prAdj] = await Promise.all([
      pooled(prepared, 6, (p) => yahooEarningsHistory(p.f.ticker!)),
      // Guidance lives in the 8-K's press-release exhibit; a 10-Q-only filer
      // has no release to read.
      pooled(prepared, 4, (p) => (p.f.form === '8-K' && p.f.accession)
        ? guidanceFromFiling(p.f.cikNum, p.f.accession, p.f.filing_url)
        : Promise.resolve<Guidance>({ label: null, score: 0, snippets: [], source_url: null, fiscal_label: null, fiscal_q: null, fiscal_fy: null, figures: [], metrics: [], absent_reason: null, absent_doc_url: null, absent_doc_label: null })),
      // The street's number for the period being guided — the "(Est. $5.54B)"
      // an earnings feed prints beside a raised outlook.
      pooled(prepared, 6, (p) => yahooForwardEstimates(p.f.ticker!)),
      // THE FILER'S OWN ADJUSTED EPS, read from the release it published.
      //
      // The consensus feed's "actual" is not reliably the company's adjusted
      // figure. For Gap it returns the GAAP $1.38 against an adjusted estimate,
      // manufacturing a +181% beat where the truth is $0.52 and about +6%; for
      // SentinelOne it returns GAAP \u2212$0.27 where the company reported
      // +$0.08, inverting the sign of the verdict and the caveat tag it drives;
      // and for six filers it returned a modelled number that appears nowhere
      // in any filing at all. A number narrated as "the company's adjusted EPS"
      // has to come from the company.
      pooled(prepared, 4, async (p): Promise<{ read: boolean; adj: AdjustedEps | null; oneOffs: OneOff[]; absOneOffs: AbsoluteOneOff[]; formerName: string | null; wc?: boolean }> => {
        // A NAME NOBODY RECOGNISES IS READ AS A BUG.
        //
        // Ticker P is Everpure, Inc. on NYSE — which is Pure Storage, renamed
        // in January 2026 and still filing under the `pstg` XBRL prefix. The
        // card was right and looked wrong. SEC publishes the former name, so
        // the card can say it. Cached with the filer's submissions, which this
        // route already reads for other filers.
        const formerName = await submissions(p.f.cikNum).then((s) => s?.formerName ?? null).catch(() => null);
        if (p.f.form !== '8-K' || !p.f.accession) return { read: false, adj: null, oneOffs: [], absOneOffs: [], formerName };
        try {
          const doc = await releaseDocument(p.f.cikNum, p.f.accession, p.f.filing_url);
          if (!doc.html) return { read: false, adj: null, oneOffs: [], absOneOffs: [], formerName };
          return {
            read: true,
            formerName,
            // zzz804 — the release's own words on a working-capital cash drain.
            wc: releaseAttributesCashToWorkingCapital(doc.html),
            adj: adjustedEpsFromReleaseHtml(doc.html, {
              gaapEps: p.fundamentals.eps ?? null,
              periodEndISO: p.fundamentals.q_end ?? null,
            }),
            // The one-offs the release itself quantifies INSIDE its adjusted
            // figure (Burlington's "$0.60 benefit related to tariff refunds").
            oneOffs: oneOffsFromReleaseHtml(doc.html),
            // And the ones it quantifies only in dollars (Kohl's "$150 million
            // of tariff refunds received in the quarter"), which carry no
            // per-share figure and so can never be subtracted — only weighed.
            absOneOffs: absoluteOneOffsFromReleaseHtml(doc.html, p.fundamentals.q_end ?? null),
          };
        } catch { return { read: false, adj: null, oneOffs: [], absOneOffs: [], formerName }; }
      }),
    ]);

    // The prior release's guidance is bound to the reported quarter by the
    // FILER'S OWN fiscal label, which is why this runs after the guidance
    // fetch rather than beside it. NetApp's July quarter is "Q1 FY27" to
    // NetApp and to every figure in both releases, and "fy 2026 Q1" to SEC's
    // fy/fp fields — binding on the SEC label silently matched nothing, and
    // NetApp's card showed no own-guide comparison at all despite both
    // releases carrying one. The press-release headline is the authority; the
    // XBRL fields are the fallback.
    const priors = await pooled(prepared.map((p, i) => ({ p, i })), 4, async ({ p, i }) => {
      if (p.f.form !== '8-K' || !p.f.accession || !p.fundamentals.q_end) return null;
      const g0 = guidances[i];
      const fq0 = fiscalPeriodFromFacts(p.facts, p.fundamentals.q_end);
      const q = g0?.fiscal_q ?? fq0.q ?? null;
      const fy = g0?.fiscal_fy ?? fq0.fy ?? null;
      try {
        return await priorGuidanceFor({
          cikNum: p.f.cikNum, currentAccession: p.f.accession, currentFilingDate: p.f.filed,
          reportedPeriodEnd: p.fundamentals.q_end,
          reportedFiscalQ: q, reportedFiscalFy: fy,
        });
      } catch { return null; }
    });

    const graded: UsGradedRow[] = [];
    for (let pi = 0; pi < prepared.length; pi++) {
      const p = prepared[pi];
      const sRows: EpsHistoryRow[] = surprises[pi] || [];
      const g = guidances[pi] || { label: null, score: 0, snippets: [], source_url: null, fiscal_label: null, fiscal_q: null, fiscal_fy: null, figures: [], metrics: [] };
      // Yahoo keys the row by fiscal-quarter END; take the row whose quarter is
      // within 45 days of the quarter we graded (52/53-week calendars shift it).
      const sLatest = sRows.find((r) => r.quarter && p.fundamentals.q_end && Math.abs(daysBetween(r.quarter, p.fundamentals.q_end)) <= 45 && r.eps_actual != null) || null;
      // The year-ago row from the same consensus history — the adjusted basis
      // needs both ends to produce a growth rate.
      const sYearAgo = (sLatest && sLatest.quarter)
        ? (sRows.find((r) => r.quarter && r.eps_actual != null
            && Math.abs(daysBetween(sLatest.quarter!, r.quarter) - 365) <= 30) || null)
        : null;
      // Resolve the adjusted basis ONCE: the filing first, the vendor only as a
      // labelled fallback, and never a vendor number that simply repeats the
      // GAAP figure — that is the feed carrying GAAP under an adjusted name,
      // and pairing it with an adjusted estimate invents a beat.
      const prRead = prAdj[pi] || { read: false, adj: null, oneOffs: [], absOneOffs: [], formerName: null };
      const pa = prRead.adj;
      const oneOffs: OneOff[] = prRead.oneOffs || [];
      const absOneOffs: AbsoluteOneOff[] = (prRead as any).absOneOffs || [];
      const vendorAdj = sLatest?.eps_actual ?? null;
      const gaapNow = p.fundamentals.eps ?? null;
      const vendorLooksGaap = vendorAdj != null && gaapNow != null && Math.abs(vendorAdj - gaapNow) <= 0.011;
      // WE READ THE RELEASE AND IT STATES NO ADJUSTED EPS. That is an answer,
      // not a gap: ChargePoint, Petco, nCino, Phreesia and Gold.com publish
      // adjusted EBITDA or non-GAAP operating income and no per-share measure
      // at all, yet the vendor shipped 0.2568, 4.9651, 0.8199 — figures that
      // appear in no filing, which the card then narrated as the company's own.
      // Once the release has been read, the vendor cannot overrule it.
      const vendorUsable = !vendorLooksGaap && !prRead.read;
      const adjNow = pa ? pa.value : (vendorUsable ? vendorAdj : null);
      const adjPrev = pa ? (pa.prior ?? null) : (vendorUsable ? (sYearAgo?.eps_actual ?? null) : null);
      const adjProvenance: 'filing' | 'vendor' | null = pa ? 'filing' : (adjNow != null ? 'vendor' : null);
      // ── THE OTHER HALF OF THE SAME RULE ────────────────────────────────
      // `vendorLooksGaap` above refuses a vendor ACTUAL that is really the GAAP
      // figure. Nothing refused a vendor ESTIMATE that is really the GAAP
      // consensus, and that asymmetry is what put "adj. EPS $0.08 vs est
      // $-0.23 … beat by $0.31" on SentinelOne's card: the actual was resolved
      // correctly from the release (+$0.08 non-GAAP) and then measured against
      // a feed whose estimate for that quarter, and whose actual, and whose
      // three prior quarters, are all the GAAP line (−$0.27). The real adjusted
      // street number was about $0.07 — a penny beat. See
      // `epsEstimateBasisConflict` for how the two bases are told apart on
      // evidence rather than on how far apart the numbers happen to be.
      //
      // The verdict is computed HERE, before `gradeUsRow`, because the beat
      // does not only decorate the card: it feeds `consensus_beat_pct`, which
      // feeds `decideTier`'s beat-and-raise STRONG path. A fabricated beat that
      // is suppressed on the card but still promotes the tier is not suppressed.
      const gaapSeries = quarterSeries(p.facts, p.fundamentals.q_end);
      const estBasis = epsEstimateBasisConflict({
        estimate: sLatest?.eps_estimate ?? null,
        actual: adjNow,
        gaapEps: gaapNow,
        vendorActual: vendorAdj,
        history: vendorRowsWithGaap(sRows, sLatest, gaapSeries),
      });
      // The estimate is still SHOWN when the bases conflict — a reader is
      // entitled to know a consensus exists — but nothing may be computed from
      // it, here or anywhere downstream.
      const estUsable = !estBasis.conflict;
      const estForSurprise = estUsable ? (sLatest?.eps_estimate ?? null) : null;
      // THE BEAT IS MEASURED ON THE CORE NUMBER. Where the release states that
      // its adjusted EPS includes a quantified one-off, the street is compared
      // with the figure ex that item: Burlington's $2.96 carries $0.60 of
      // tariff refunds, and $2.36 against $2.19 is the beat the quarter earned.
      // The headline figure is still shown; it is no longer what the grade
      // reads. Nothing here is computed when the release quantifies nothing.
      const exOne = epsExOneOffs(adjNow, oneOffs, gaapNow);
      const adjForBeat = exOne ? exOne.eps : adjNow;
      // The prior year on the SAME ex-item basis, when the company stated it in
      // the same sentence. Burlington: "$2.37 per share, vs. … $1.72 per share
      // for the second quarter of Fiscal 2025" — +38%, which is the growth rate
      // the company and every feed printed. Against the headline prior ($1.59)
      // the same $2.37 reads +49%, a rate nobody published, because it measures
      // an ex-refund quarter against a with-everything base.
      const adjPrevForGrowth = (exOne && exOne.prev != null) ? exOne.prev : adjPrev;
      const fq = fiscalPeriodFromFacts(p.facts, p.fundamentals.q_end);
      const fyEnding = fiscalYearEndingAt(p.facts, p.fundamentals.q_end);
      // ── THE FORWARD GUIDE IS PART OF THE GRADE, NOT A CHIP BESIDE IT ─────
      //
      // Burlington raised its full-year outlook — by passing through the beat
      // it had just reported — and guided the NEXT quarter's adjusted EPS to
      // $1.60–$1.70 against $1.80 in the year-ago quarter and a street number
      // above the range. The card carried both facts and graded only the first,
      // so a print whose own guidance says the growth stops read STRONG with a
      // green "outlook raised" chip. The quarter is the past; the guide is the
      // part of the filing that is about the future, and it is management's own
      // number, not a forecast of ours.
      //
      // Two measurements, both from figures already on the card:
      //   • vs the street — only where a consensus for that exact period exists
      //   • implied growth — the guide midpoint against what this same filer
      //     reported in the quarter the guide will be compared to
      const guideFigs = withEstimates(g.figures || [], forwards[pi] || [], {
        period_end: p.fundamentals.q_end,
        fiscal_q: g.fiscal_q ?? fq.q ?? null,
        fiscal_fy: g.fiscal_fy ?? fq.fy ?? null,
      });
      const nextQEps = guideFigs.find((f: any) => f && f.metric === 'eps' && f.period === 'quarter'
        && f.unit === 'usd_share' && figMidOf(f) != null);
      const guideMid = nextQEps ? figMidOf(nextQEps) : null;
      // EVERY GUIDED LINE THE STREET HAS A NUMBER FOR, NOT JUST NEXT QUARTER'S
      // EPS. A filer can guide next quarter in line and the full year below, or
      // hold EPS and cut revenue; reading one line meant the card showed
      // "Guide below street: revenue" while the grade saw nothing at all. The
      // WORST line is the one that counts — a guide is only as good as the
      // number in it that disappointed.
      const guideVsStreet = (() => {
        const gaps = guideFigs
          .map((f: any) => {
            const mid = figMidOf(f);
            const est = f?.est;
            if (mid == null || est == null || est === 0) return null;
            // Percentage guides ("+9% to +11%") are not comparable to a dollar
            // consensus; the estimate attached to them is a level.
            if (f.unit === 'pct') return null;
            return ((mid - est) / Math.abs(est)) * 100;
          })
          .filter((x): x is number => x != null && Number.isFinite(x));
        return gaps.length ? Math.min(...gaps) : null;
      })();
      // The year-ago base for the quarter being guided: one year before the
      // quarter AFTER the one just reported, matched on the filer's own period
      // ends so a 52/53-week calendar cannot shift it onto the wrong quarter.
      const guideImpliedGrowth = (() => {
        if (guideMid == null || !gaapSeries || !p.fundamentals.q_end) return null;
        const target = new Date(Date.parse(p.fundamentals.q_end + 'T00:00:00Z') - 274 * 86400000)
          .toISOString().slice(0, 10);
        let best = -1, bestD = 1e9;
        for (let k = 0; k < gaapSeries.ends.length; k++) {
          const d = Math.abs(daysBetween(gaapSeries.ends[k], target));
          if (d < bestD) { bestD = d; best = k; }
        }
        if (best < 0 || bestD > 25) return null;
        const base = gaapSeries.eps[best];
        if (base == null || base <= 0) return null;
        return (guideMid / base - 1) * 100;
      })();
      // ── THE GUIDE MEASURED AGAINST THE QUARTER THAT WAS JUST REPORTED ────
      //
      // Braze beat on revenue, beat on adjusted EPS, raised the full year — and
      // fell 25.8% on the day, because it guided the NEXT quarter's adjusted
      // operating income to $16.0–17.0m against the $22.0m it had just
      // delivered, on higher revenue. The card read STRONG with a green "guide
      // in line with street" chip, because the estimate feed carries no Q3
      // number for this filer at all (its quarterly entries jump from the
      // reported quarter straight to Q4), so every street test was skipped and
      // the FY lines — which WERE in line — were the only thing the chip saw.
      //
      // No consensus is needed to see what happened. Management published the
      // next quarter's revenue and its next quarter's adjusted operating
      // income, and the margin those two imply is 7.2% against the 9.7% just
      // reported. That is two of management's own numbers divided by each
      // other, the same arithmetic as the IMPLIED band, and it is available on
      // every filer that guides both lines — for ever, with no vendor.
      //
      // A margin is used rather than the income level because a level is
      // seasonal and a margin is far less so: a retailer guiding Q4 above Q3
      // and a software filer guiding Q3 below Q2 are both judged on the same
      // question — is the business management describes next quarter more or
      // less profitable than the one it just delivered.
      const guideNextMarginDelta = (() => {
        const q = (metric: string) => guideFigs.find((f: any) =>
          f.metric === metric && f.period === 'quarter' && f.unit !== 'pct'
          && (metric === 'revenue' || f.basis === 'adjusted'));
        const rev = q('revenue'), oi = q('operating_income');
        const revMid = rev ? figMidOf(rev) : null;
        const oiMid = oi ? figMidOf(oi) : null;
        if (revMid == null || oiMid == null || !(revMid > 0)) return null;
        const guided = (oiMid / revMid) * 100;
        // The reported adjusted operating margin, as the release states it.
        const km: any[] = ((g as any)?.metrics || []) as any[];
        const rep = km.find((k) => k?.id === 'operating_margin_adj' && k?.value != null);
        const reported = rep ? Number(rep.value) : null;
        if (reported == null || !Number.isFinite(reported)) return null;
        return Math.round((guided - reported) * 10) / 10;   // percentage points
      })();
      const row = gradeUsRow({
        ticker: p.f.ticker!,
        company: p.f.company,
        sector: sectorFromSic(p.f.sic, p.f.company, { facts: p.facts }),
        filing_date: p.f.filed,
        form: p.f.form,
        items: p.f.items,
        filing_url: p.f.filing_url,
        fundamentals: p.fundamentals,
        price: {
          price: p.t.price, d1_pct: p.t.d1_pct, gap_pct: p.t.gap_pct,
          move_pct: p.t.move_pct, pct_from_52w_high: p.t.pct_from_52w_high,
          stage: p.t.stage, rs_rating: p.t.rs_rating,
          addv_musd: p.t.addv_musd, vol_ratio_20d: p.t.vol_ratio_20d,
        },
        shares_outstanding: p.shares,
        adj_eps: adjNow,
        adj_eps_prev: adjPrevForGrowth,
        // The beat has to reach the GRADE, not just the chip beside it. It used
        // to be computed after gradeUsRow returned, which is why BJ's Wholesale
        // — a 17% beat with a raised guide — was graded as though neither had
        // happened. Same arithmetic as the display path below, and it refuses a
        // percentage off a base under a dime for the same reason.
        consensus_beat_pct: (adjForBeat != null && estForSurprise != null && estForSurprise >= 0.10)
          ? ((adjForBeat - estForSurprise) / estForSurprise) * 100
          : null,
        // The cents beat reads `estForSurprise`, NOT the raw vendor estimate —
        // an estimate refused for a basis conflict must be refused here too, or
        // the fabricated beat the guard just removed walks straight back into
        // the grade through the cents door.
        consensus_beat_abs: (adjForBeat != null && estForSurprise != null)
          ? adjForBeat - estForSurprise : null,
        // zzz804 — the revenue beat reaches the grade too (same estimate the
        // signal row prints: the live feed bound to this period, else the
        // snapshot captured before the print).
        revenue_beat_pct: (() => {
          const est = streetRevenueFor(forwards[pi] || [], p.fundamentals.q_end) ?? (snapshots[pi]?.revenue ?? null);
          const act = p.fundamentals.revenue;
          return (est != null && est > 0 && act != null) ? ((act - est) / est) * 100 : null;
        })(),
        cash_explained_by_working_capital: !!(prRead as any).wc,
        visibility_growth_pct: visibilityGrowth(g.metrics)?.pct ?? null,
        visibility_label: visibilityGrowth(g.metrics)?.label ?? null,
        is_financial: isFinancialSic(p.f.sic),
        // A full-year raise that passes a beat through, alongside a next-quarter
        // guide below the street, is not a raise for grading purposes.
        positive_guidance: g.label === 'RAISED' && !(guideVsStreet != null && guideVsStreet <= -3),
        guide_next_vs_street_pct: guideVsStreet,
        guide_next_implied_growth_pct: guideImpliedGrowth,
        guide_next_margin_delta_pp: guideNextMarginDelta,
        one_offs: oneOffs,
        abs_one_offs: absOneOffs,
        adj_eps_ex_oneoff: exOne ? exOne.eps : null,
        one_off_total_per_share: exOne ? exOne.total : null,
        close_30d: p.t.close_30d,
        // The filer's own words first (press-release headline), then SEC's
        // fy/fp — they disagree often enough to matter (NetApp's July quarter
        // is Q1 FY27 to NetApp and "fy 2026 Q1" to the API).
        // Press-release label first, then SEC's fy/fp, then — for a filer whose
        // only disclosure is the 10-K — Q4 of the fiscal year that just ended.
        // The quarter is the FILER'S word wherever it said one; the fiscal
        // YEAR falls back to SEC's fy, which is dependable (it is SEC's fiscal
        // PERIOD that disagrees with filers). Dick's "Reports Second Quarter
        // Results" was being labelled Q4 purely because the year sat in a
        // different sentence.
        fiscal_label: g.fiscal_label
          || ((g.fiscal_q && (fq.fy ?? fyEnding) != null)
              ? `Q${g.fiscal_q} FY${String(fq.fy ?? fyEnding).slice(2)}` : null)
          || usFiscalLabel(fq)
          || (fyEnding != null ? `Q4 FY${String(fyEnding).slice(2)}` : null)
          // A QUARTER WITH NO ESTABLISHED YEAR IS LABELLED WITHOUT ONE.
          //
          // When the filer named its quarter but nothing — not the release, not
          // SEC's fy — establishes the fiscal YEAR, the label used to fall
          // through to a CALENDAR quarter ("Q2 CY26"), which for a filer whose
          // year does not run with the calendar states a quarter number the
          // filer itself would dispute. The ordinal is the filer's own word and
          // is printed on its own; the period end date is on the card beside
          // it, so nothing is hidden and nothing is invented.
          || ((g.fiscal_q ?? fq.q) ? `Q${g.fiscal_q ?? fq.q}` : null),
        fiscal_year_own: g.fiscal_fy ?? fq.fy ?? fyEnding,
      });
      if (!row) { pendingXbrl++; addPending(p.f, 'xbrl-not-posted'); continue; }
      // A PROVIDED label with no figures and no numeric snippet is a false
      // positive off narrative wording ("we remain focused on capturing the
      // right projects") — Argan and Daktronics both carried it while their
      // releases give no outlook at all. Say nothing rather than imply one.
      const emptyProvided = g.label === 'PROVIDED' && (g.figures?.length ?? 0) === 0
        && !(g.snippets || []).some((sn) => /\$\s?\d|\d+(?:\.\d+)?\s?%/.test(sn));
      (row as any).guidance = emptyProvided ? null : g.label;
      (row as any).guidance_score = emptyProvided ? 0 : g.score;
      (row as any).guidance_snippets = g.snippets;
      (row as any).guidance_url = g.source_url;
      // WHY there is no outlook, when there is none. A company that publishes
      // its guidance in an image-only shareholder letter and a company that
      // gave no guidance at all used to look identical on the card — a blank.
      // See `GuidanceAbsentReason` in lib/us-guidance.ts.
      if (emptyProvided || !g.label) {
        (row as any).guidance_absent_reason = g.absent_reason ?? (emptyProvided ? 'none-given' : null);
        (row as any).guidance_absent_doc_url = g.absent_doc_url;
        (row as any).guidance_absent_doc_label = g.absent_doc_label;
      }
      {
        const annual=(forwards[pi] || []).find(x=>x.period==='+1y');
        const est=streetRevenueFor(forwards[pi] || [], p.fundamentals.q_end) ?? snapshots[pi]?.revenue, actual=p.fundamentals.revenue;
        if(annual?.end_date)(row as any).callAnnual={day:new Date().toISOString().slice(0,10),end:annual.end_date,eps:annual.eps,revenue:annual.revenue};
        if(est!=null&&est>0&&actual!=null)(row as any).callRevenueBeat=(actual/est-1)*100;
      }
      (row as any).guidance_figures = withEstimates(g.figures, forwards[pi] || [], {
        period_end: p.fundamentals.q_end,
        fiscal_q: g.fiscal_q ?? fq.q ?? null,
        fiscal_fy: g.fiscal_fy ?? fq.fy ?? null,
      });
      // A company-reported free-cash-flow figure that EXCEEDS the same quarter's
      // operating cash flow cannot be that quarter's free cash flow — free cash
      // flow is CFO less capex, so it is bounded above by CFO. Analog Devices'
      // card carried $4.94B beside a CFO of $1.6B: the release's figure is a
      // trailing-twelve-month or year-to-date number, and printing it under a
      // quarterly label is simply wrong. Drop it and let our own CFO − capex
      // stand.
      (row as any).key_metrics = (g.metrics || []).filter((m: KeyMetric) => {
        if (m.id !== 'free_cash_flow') return true;
        const cfo = p.fundamentals.cfo;
        if (cfo == null || !Number.isFinite(m.value)) return true;
        // Free cash flow is operating cash flow less capital expenditure, so it
        // is bounded above by operating cash flow — whatever the sign of the
        // latter. GitLab's release states an ADJUSTED free cash flow of $9.8m
        // against a quarter whose operating cash flow was negative; that is a
        // non-GAAP construction, not this quarter's free cash flow, and putting
        // it under a "FREE CASH FLOW" tile makes the company look cash-positive
        // when it was not.
        if (m.value > cfo + Math.abs(cfo) * 0.05) return false;
        // A RELEASE FIGURE THAT DISAGREES WITH OUR OWN IS MEASURING SOMETHING
        // ELSE. Advance Auto Parts states "Free cash flow $120" in its release
        // — for the TWENTY-EIGHT WEEKS ended 18 July 2026, reconciled in the
        // release from $252m of operating cash less $132m of capex. This
        // quarter's free cash flow, from the same filing's XBRL, is $195m. The
        // tile carried the $120m under a quarterly heading and labelled it "as
        // reported", which is how a year-to-date number ends up being read as
        // three months. Neither figure is wrong; they are different periods,
        // and only one of them belongs on a card about this quarter. Where the
        // two disagree by more than a rounding margin, the release figure is
        // not this quarter's and is dropped — our own CFO − capex, both read
        // from the filing for this period, stands.
        const ourFcf = p.fundamentals.cfo != null && p.fundamentals.capex != null
          ? p.fundamentals.cfo - p.fundamentals.capex : null;
        if (ourFcf != null && Math.abs(ourFcf) > 1e6
            && Math.abs(m.value - ourFcf) > Math.abs(ourFcf) * 0.15) return false;
        return true;
      }).map((m: KeyMetric) => {
        // zzz804 — say WHICH period the release's FCF is: agreeing with our own
        // quarter CFO − capex makes it the quarter; otherwise it is shown with
        // its period unconfirmed and never compared to the quarter's profit.
        if (m.id !== 'free_cash_flow') return m;
        const ourFcf = p.fundamentals.cfo != null && p.fundamentals.capex != null
          ? p.fundamentals.cfo - Math.abs(p.fundamentals.capex) : null;
        return { ...m, period: ourFcf != null ? 'quarter' : 'unconfirmed' } as any;
      });
      if (g.label === 'RAISED' && !row.methodology_tags.includes('guidance raised')) row.methodology_tags.push('guidance raised');
      if ((g.label === 'LOWERED' || g.label === 'WITHDRAWN') && !row.caveat_tags.includes('guidance cut')) row.caveat_tags.push('guidance cut');

      // ── the expand panel's data: history, balance sheet, own-guide ────────
      // All three are additive and independently optional — a filer with a
      // short history, no tagged debt or no prior outlook simply carries fewer
      // of them, and the card renders what is there.
      // Already built above for the EPS-basis witnesses — same grid, same
      // quarter selection, so it is reused rather than rebuilt.
      const ser = gaapSeries;
      if (ser) (row as any).series = ser;
      // THE FILING'S OWN DOCUMENT TABLE — the press release, the slide deck,
      // the shareholder letter, and a transcript where the filer attached one.
      // Published so the card can hand the reader the primary sources rather
      // than describing them: everything this grade was read from, one click
      // away, with EDGAR's own description of each file.
      (row as any).filing_docs = {
        cik: p.f.cikNum, accession: p.f.accession, index_url: p.f.filing_url,
      };
      // The former name, when SEC records a rename in the last two years.
      const fname = (prRead as any).formerName as string | null;
      if (fname && fname.toLowerCase() !== String(row.company || '').toLowerCase()) {
        (row as any).former_name = fname;
      }
      const ctx = balanceContext(p.facts, p.fundamentals.q_end);
      if (ctx) (row as any).context = ctx;
      // The owner's Rule of 40 (revenue growth % + FCF margin %) and ROCE, both
      // on a trailing-twelve-month basis so neither is decided by one quarter's
      // working-capital timing.
      (row as any).rule40 = rule40From(ser, row.sales_yoy_pct, row.revenue_curr_musd, row.fcf_curr_musd);
      (row as any).roce = roceFrom(ser, ctx);
      applyGrossMargin(row);   // zzz1205
      // The quadrant was computed at grade time without ROCE, because ROCE needs
      // the balance sheet and the balance sheet is attached here. Recompute it
      // now that the strongest quality input exists — same function, one more
      // fact — so the badge on the card reflects everything known about the row.
      {
        const q = quadrantScore({
          roce_pct: (row as any).roce?.unavailable ? null : ((row as any).roce?.pct ?? null),
          fcf_margin_pct: (row.fcf_curr_musd != null && row.revenue_curr_musd)
            ? (row.fcf_curr_musd / row.revenue_curr_musd) * 100 : null,
          cfo_to_ni: row.cfo_to_pat_ratio ?? null,
          // The trailing YEAR of free cash flow, from the filer's own quarterly
          // series. Burlington converted 1.48× in Q2 and is free-cash-flow
          // negative across the half on $875M of planned store capex; scoring
          // the quarter 20/20 for cash quality read one period and ignored the
          // other. Null (and so no cap) unless four quarters are on file.
          fcf_ttm_musd: (() => {
            const f = ser?.fcf;
            if (!f || f.length < 4) return null;
            const last4 = f.slice(-4);
            if (last4.some((x) => x == null)) return null;
            return (last4 as number[]).reduce((n, x) => n + x, 0) / 1e6;
          })(),
          opm_pct: row.opm_pct ?? null,
          profitable: row.net_income_curr_musd != null ? row.net_income_curr_musd > 0 : null,
          sales_yoy_pct: row.sales_yoy_pct,
          opm_delta_pp: (row.opm_pct != null && row.opm_prev_pct != null) ? row.opm_pct - row.opm_prev_pct : null,
          eps_improving: row.eps_yoy_pct != null ? row.eps_yoy_pct > 0
            : (row.eps_swing === 'loss-to-profit' || row.eps_swing === 'loss-narrowed'),
          guidance_raised: g.label === 'RAISED',
          guidance_lowered: g.label === 'LOWERED' || g.label === 'WITHDRAWN',
          loss_narrowing: row.eps_swing === 'loss-narrowed',
        });
        (row as any).quality_score = q.quality;
        (row as any).inflection_score = q.inflection;
        (row as any).quadrant = q.quadrant;
        (row as any).quadrant_parts = { quality: q.quality_parts, inflection: q.inflection_parts };
      }
      const pg = priors[pi] || null;
      if (pg && (pg.for_quarter.length || pg.for_year.length)) {
        const gpNow = ser ? ser.gross_profit[ser.gross_profit.length - 1] : null;
        const extra = {
          adj_eps: adjNow,
          fcf: (p.fundamentals.cfo != null && p.fundamentals.capex != null)
            ? p.fundamentals.cfo - Math.abs(p.fundamentals.capex) : null,
          // `series` carries gross profit in $M; the guidance side is in dollars.
          gross_profit: gpNow != null ? gpNow * 1e6 : null,
        };
        const splitK = splitSincePriorRelease(p.facts, pg.prior_filing_date, g.figures || [], pg.for_year);
        (row as any).vs_guide = {
          prior_filing_date: pg.prior_filing_date,
          prior_filing_url: pg.prior_filing_url,
          split_factor: splitK,
          for_quarter: withActual(pg.for_quarter, p.fundamentals, extra, !!splitK),
          for_year: withActual(pg.for_year, p.fundamentals, extra, !!splitK),
        };
        (row as any).tile_refs = tileRefs(
          (row as any).vs_guide.for_quarter,
          { est: streetRevenueFor(forwards[pi] || [], p.fundamentals.q_end), actual: p.fundamentals.revenue },
        );
        const chg = guideChange(g.figures || [], pg.for_year, splitK);
        if (chg.length) (row as any).guide_change = chg;
        // A guidance LABEL is read from prose ("we now expect…"); a guidance
        // CHANGE is arithmetic on two stated ranges. When they disagree, the
        // arithmetic wins: Okta's release reads as a cut and every FY line in
        // it went up, and the card said both at once.
        //
        // A MAJORITY IS NOT A DIRECTION. This used to compare the COUNT of
        // raised lines against the count of cut lines and take the winner, so
        // SentinelOne's Q2 FY27 revision \u2014 FY27 revenue and operating income
        // raised, FY27 adjusted EPS cut 11.4% \u2014 came out "RAISED" (two votes to
        // one) and put a green "\ud83d\udce3 Own outlook raised" chip on top of a card
        // whose own guidance block, four lines lower, read "FY27 GUIDE \u00b7 MIXED
        // VS OWN PRIOR GUIDE". Salesforce and Autodesk sat in the same state.
        // A revision that went both ways is a THIRD verdict, and it is now
        // computed by the one function the card's chip and the card's guidance
        // block also call (`ownGuideVerdict`), so the three cannot disagree.
        // On MIXED the row keeps its prose label \u2014 that is genuinely what the
        // release SAYS \u2014 but neither the "guidance raised" methodology tag nor
        // the "guidance cut" caveat may stand, because neither is true of the
        // whole revision.
        const gv = ownGuideVerdict(g.figures || [], chg, null);
        if (gv?.computed) {
          (row as any).guidance_verdict = gv.verdict;
          const dropMeth = () => {
            const i = row.methodology_tags.indexOf('guidance raised');
            if (i >= 0) row.methodology_tags.splice(i, 1);
          };
          const dropCav = () => {
            const i = row.caveat_tags.indexOf('guidance cut');
            if (i >= 0) row.caveat_tags.splice(i, 1);
          };
          if (gv.verdict === 'RAISED') {
            (row as any).guidance = 'RAISED';
            (row as any).guidance_basis = 'computed from the two releases\u2019 own ranges';
            dropCav();
            if (!row.methodology_tags.includes('guidance raised')) row.methodology_tags.push('guidance raised');
          } else if (gv.verdict === 'LOWERED') {
            (row as any).guidance = 'LOWERED';
            (row as any).guidance_basis = 'computed from the two releases\u2019 own ranges';
            dropMeth();
            if (!row.caveat_tags.includes('guidance cut')) row.caveat_tags.push('guidance cut');
          } else if (gv.verdict === 'MIXED') {
            (row as any).guidance_basis = 'computed from the two releases\u2019 own ranges \u2014 some lines raised, some cut';
            // No caveat chip is added in its place: a mixed revision is a fact
            // the guidance block states in full, and filing it as a caveat
            // would silently demote the row in every preset that counts
            // caveats — a second wrong answer to a display problem.
            dropMeth();
            dropCav();
          }
        }
      }
      // CFO/PAT is a funding artefact for banks, insurers and REITs — flag the
      // sector so the client preset can skip that gate, exactly as India does
      // for NBFCs.
      (row as any).is_financial = isFinancialSic(p.f.sic);
      if ((row as any).is_financial) { try { Object.assign(row as any, bankRowFields(bankQuarterFromFacts(p.facts, p.fundamentals?.q_end ?? null))); const ea = equityToAssets(p.facts); if (ea) { (row as any).equity_assets_pct = ea.pct; (row as any).equity_assets_asof = ea.asOf; } } catch { /* bank figures are extra */ } }   // zzz1161
      // zzz1068 — no quarter cash flow yet (8-K only): the last 10-K's same-year CFO ÷ net income, labelled
      if (row.cfo_curr_musd == null && !(row as any).is_financial) { const ac = annualCashFromFacts(p.facts, p.fundamentals?.q_end ?? null); if (ac) (row as any).cash_annual = ac; }
      (row as any).close_30d = p.t.close_30d;
      (row as any).reaction_date = p.t.reaction_date;
      // Consensus surprise (street basis, both sides) — tagged so it shows up
      // beside the methodology / caveat chips like every other signal.
      if (adjNow != null) {
        const est = estForSurprise;
        (row as any).eps_adj = adjNow;
        (row as any).eps_adj_source = adjProvenance;
        (row as any).eps_adj_label = pa?.label ?? null;
        (row as any).eps_adj_quote = pa?.source ?? null;
        (row as any).eps_estimate = est;
        (row as any).eps_basis = adjProvenance === 'filing'
          ? `adjusted (${pa!.label})` : 'adjusted (street)';
        // Recomputed against the actual we resolved, not the one the feed
        // shipped with its own estimate — and refused entirely when the
        // estimate is within a dime of zero, because a percentage off $0.00 is
        // arithmetic noise (Domo "+5,888%"). The cents delta is kept instead.
        if (est != null) {
          // Surprise on the CORE figure (ex the one-offs the release itself
          // quantifies), matching what the grade read above. The headline
          // surprise is kept beside it so the card can show both.
          const cents = (adjForBeat ?? adjNow) - est;
          (row as any).eps_surprise_abs = Math.round(cents * 1000) / 1000;
          if (exOne) {
            (row as any).eps_surprise_headline_abs = Math.round((adjNow - est) * 1000) / 1000;
            (row as any).eps_surprise_headline_pct = est >= 0.10 ? Math.round(((adjNow - est) / est) * 1000) / 10 : null;
          }
          // A surprise percentage needs a POSITIVE base. SentinelOne's
          // consensus was −$0.23 and its actual +$0.08 — a real and important
          // swing, but "+134%" off a negative estimate is not a number.
          const pct = est >= 0.10 ? (cents / est) * 100 : null;
          (row as any).eps_surprise_pct = pct != null ? Math.round(pct * 10) / 10 : null;
          const beat = pct != null ? pct >= 5 : cents >= 0.03;
          const miss = pct != null ? pct <= -5 : cents <= -0.03;
          if (beat && !row.methodology_tags.includes('consensus beat')) row.methodology_tags.push('consensus beat');
          if (miss && !row.caveat_tags.includes('missed consensus')) row.caveat_tags.push('missed consensus');
        } else if (estBasis.conflict && sLatest?.eps_estimate != null) {
          // THE ESTIMATE IS SHOWN, THE SURPRISE IS NOT. The mirror of the
          // branch below: there we have a street estimate and no adjusted
          // actual, here we have an adjusted actual and a street estimate that
          // is not on its basis. Either way the honest output is the estimate
          // plus the reason no surprise accompanies it — never a subtraction
          // across two books.
          (row as any).eps_estimate = sLatest.eps_estimate;
          (row as any).eps_basis_note = estBasis.note;
          (row as any).eps_basis_evidence = estBasis.evidence;
          // A METHODOLOGY tag, not a caveat: nothing is wrong with the company
          // or with this print — the feed's estimate is simply not measurable
          // against it. Filing it as a caveat would silently demote the row in
          // every preset that counts caveats, which is a second wrong answer.
          if (!row.methodology_tags.includes('consensus not on a comparable basis')) {
            row.methodology_tags.push('consensus not on a comparable basis');
          }
        }
      } else if (sLatest && sLatest.eps_actual != null && vendorLooksGaap) {
        // The feed's "adjusted actual" is the GAAP figure. Show the estimate so
        // the reader knows one exists, but never a surprise computed across two
        // different bases.
        (row as any).eps_estimate = sLatest.eps_estimate;
        (row as any).eps_basis_note = 'no adjusted EPS in the release; the consensus estimate is on an adjusted basis, so no surprise is shown';
      }
      // ── THE SIGNAL ROW — revenue, EPS, operating income, net income ──────
      //
      // The four lines every earnings feed leads with, in one block, each with
      // a light. What a light MEANS is stated on the line itself, because the
      // two possible meanings are not interchangeable:
      //
      //   • vs est — a real consensus figure exists for THIS period, bound to
      //     it by date (revenue) or by the basis guard (EPS). Only revenue and
      //     EPS ever have one: no free source publishes an operating-income or
      //     net-income consensus, so a "(Est. $137M)" on those lines would be a
      //     number we invented. We do not print one.
      //   • YoY — no consensus; the light reads the year-on-year change, and
      //     the line says so.
      //
      // Thresholds differ for the same reason. A 2% miss against the street is
      // a red print; 2% growth against last year is not a green one.
      {
        const sig: any[] = [];
        const light = (surprisePct: number | null, yoy: number | null): 'green' | 'amber' | 'red' | null => {
          if (surprisePct != null) return surprisePct >= 2 ? 'green' : surprisePct <= -2 ? 'red' : 'amber';
          if (yoy != null) return yoy >= 10 ? 'green' : yoy <= -5 ? 'red' : 'amber';
          return null;
        };
        const pctOf = (a: number | null, b: number | null): number | null =>
          (a != null && b != null && b !== 0) ? ((a - b) / Math.abs(b)) * 100 : null;
        const push = (label: string, value: number | null, unit: 'musd' | 'usd_share',
                      prev: number | null, est: number | null) => {
          if (value == null) return;
          const yoy = pctOf(value, prev);
          const surprise = (est != null && est !== 0) ? ((value - est) / Math.abs(est)) * 100 : null;
          sig.push({
            label, value, unit, prev, yoy_pct: yoy,
            est, surprise_pct: surprise,
            basis: est != null ? 'est' : 'yoy',
            light: light(surprise, yoy),
          });
        };
        // Revenue: the street figure only when Yahoo's trend still carries an
        // entry whose period END is this quarter (±20 days) — the same binding
        // the guidance tiles use, and it refuses an ambiguous match outright.
        // The live feed first; then the consensus captured before the print,
        // which is the only place a REPORTED quarter's revenue estimate still
        // exists. Both are the vendor's own number for this exact period — the
        // snapshot simply remembers it after the feed drops it.
        const revEst = streetRevenueFor(forwards[pi] || [], p.fundamentals.q_end)
          ?? (snapshots[pi]?.revenue ?? null);
        push('Revenue', row.revenue_curr_musd, 'musd', row.revenue_prev_musd,
          revEst != null ? revEst / 1e6 : null);
        // Where that estimate came from, so the card never implies a live
        // consensus where it is showing one read weeks earlier.
        if (revEst != null && sig.length) {
          const live = streetRevenueFor(forwards[pi] || [], p.fundamentals.q_end) != null;
          sig[sig.length - 1].est_as_of = live ? null : (snapshots[pi]?.captured_at ?? null);
        }
        // EPS: the adjusted basis when the release states one, measured on the
        // core figure where a one-off sits inside it, against the estimate the
        // basis guard cleared. Otherwise GAAP, with no estimate at all.
        if (adjNow != null) {
          // Both ends on the SAME basis. The core figure measured against the
          // headline prior year is a growth rate on two different books.
          push('Adj. EPS', adjForBeat ?? adjNow, 'usd_share', adjPrevForGrowth, estForSurprise);
        } else {
          push('EPS', row.eps_curr, 'usd_share', row.eps_prev, null);
        }
        push('Oper income', (row as any).operating_income_curr_musd, 'musd',
          (row as any).operating_income_prev_musd, null);
        push('Net income', row.net_income_curr_musd, 'musd', row.net_income_prev_musd, null);
        if (sig.length) (row as any).signals = sig;
      }

      // THE NARRATIVE IS REBUILT FROM THE FINAL CAVEAT LIST.
      //
      // `gradeUsRow` composed the sentence before this loop attached the tags
      // only the route can know ("guidance cut", "consensus not on a comparable
      // basis", the own-guide tags above), so the sentence and the METHODOLOGY
      // & CAVEATS chips were two lists that had stopped agreeing: Aviat's chips
      // carried "market rejected print" and its sentence did not; Electromed's
      // carried "sold off — fundamentals intact". One recomposition here, off
      // the same arrays the chips render, and there is only one list again.
      row.narrative = composeUsNarrative(row.narrative_stem, row.caveat_tags, row.methodology_tags,
        row.tier, row.company || row.ticker, row.quarter, row.market_context);   // zzz697 — head follows the FINAL tier
      graded.push(row);
    }

    // ── 5. PRELIMINARY grades for fresh prints whose XBRL hasn't posted ───
    // DELL, AVGO, PANW report on day D; the 10-Q with the GAAP numbers can be
    // a week or more behind. Nasdaq's surprise table carries the street-basis
    // EPS the same evening, so we grade on EPS growth + surprise + reaction,
    // mark the row PRELIM, and let the full grade replace it when the filing
    // lands. Only for 8-K filers whose surprise row matches the filing date.
    if (awaitingXbrl.length) {   // zzz1163 — the explicit re-grade gets the same release reading as the daily run
      const sur = await pooled(awaitingXbrl, 6, (x) => yahooEarningsHistory(x.f.ticker!));
      const prelimCiks = new Set<number>();
      let dbgRows = 0, dbgMatch = 0, dbgEps = 0, dbgRow = 0;
      for (let i = 0; i < awaitingXbrl.length; i++) {
        const { f, t, facts: facts0 } = awaitingXbrl[i];
        if (overBudget()) { budgetSkipped++; addPending(f, 'time-budget'); continue; }
        prog('reading earnings releases (10-Q not posted yet)');
        const rows = sur[i] || [];
        if (rows.length) dbgRows++;
        if (f.form !== '8-K') continue;
        // The freshest row whose quarter ended in the ~110 days before the
        // filing and that already carries an actual — i.e. this print.
        const latest = rows.slice().reverse().find((r) => r.quarter && r.eps_actual != null
          && daysBetween(f.filed, r.quarter) >= 0 && daysBetween(f.filed, r.quarter) <= 110) || null;
        if (latest) { dbgMatch++; dbgEps++; }

        // ── the GAAP numbers, read from the press release ──────────────────
        // The 10-Q is days away, but the statement of operations is in the
        // 8-K's Exhibit 99.1 right now — and its PRIOR-YEAR column is a figure
        // we already hold from last year's XBRL. Every value is accepted only
        // when that prior-year column reproduces the XBRL year-ago number, so a
        // PRELIM card shows revenue, margin and GAAP EPS that have been checked
        // against a filing, or shows nothing at all.
        //
        // NO CONSENSUS FEED IS REQUIRED. This used to bail out whenever Yahoo
        // had no earnings history for the ticker, which is the normal state for
        // micro-caps and recent listings — and those are exactly the names the
        // owner saw sitting in "numbers not on EDGAR yet" with nothing on the
        // card. The consensus row was only ever supplying the quarter END, and
        // the release states that itself, on every US income statement, in the
        // period header. So: use the consensus quarter when there is one, and
        // otherwise read the date the filer wrote.
        let doc: { url: string | null; html: string | null } | null = null;
        if (f.accession) {
          try { doc = await releaseDocument(f.cikNum, f.accession, f.filing_url); } catch { doc = null; }
        }
        const relUrl: string | null = doc?.url ?? null;
        const qEnd = latest?.quarter
          ?? (doc?.html ? periodEndFromReleaseHtml(doc.html, f.filed) : null);
        if (!qEnd) continue;                       // no quarter to attribute the print to
        const qEndFromRelease = !latest?.quarter;

        const yaEnd = isoAddDays(qEnd, -365);
        const ya = facts0 ? extractFundamentals(facts0, yaEnd) : null;
        // A year-ago quarter that is not actually a year ago cannot validate
        // anything — 52/53-week calendars shift by up to a week, no more.
        const yaUsable = !!ya && !!ya.q_end && Math.abs(Math.abs(daysBetween(qEnd, ya.q_end)) - 365) <= 25;
        let pr: ReturnType<typeof financialsFromReleaseHtml> | null = null;
        if (yaUsable && ya && (ya.revenue != null || ya.net_income != null) && doc?.html) {
          try {
            pr = financialsFromReleaseHtml(doc.html, {
              revenue: ya.revenue, operating_income: ya.operating_income,
              net_income: ya.net_income, eps: ya.eps,
              // zzz804 — the release's own three-month cash-flow column,
              // validated against the year-ago quarter's XBRL like every line.
              cfo: ya.cfo ?? null, capex: ya.capex != null ? Math.abs(ya.capex) : null,
            }, { reportedPeriodEnd: qEnd });
          } catch { pr = null; }
        }
        // Nothing to say: no validated figures AND no consensus. Leave it in
        // the pending list, where it honestly belongs.
        // The filer's own adjusted EPS, from the same release — see the note on
        // the full-graded path. The vendor figure stands in only when the
        // release states none, and never when it merely repeats GAAP.
        const paP = doc?.html
          ? adjustedEpsFromReleaseHtml(doc.html, { gaapEps: pr?.eps ?? null, periodEndISO: qEnd })
          : null;
        const vendorAdjP = latest?.eps_actual ?? null;
        const vendorLooksGaapP = vendorAdjP != null && pr?.eps != null && Math.abs(vendorAdjP - pr.eps) <= 0.011;
        const vendorUsableP = !vendorLooksGaapP && !doc?.html;
        const adjNowP = paP ? paP.value : (vendorUsableP ? vendorAdjP : null);
        const adjPrevP = paP ? (paP.prior ?? null) : (!vendorUsableP ? null
          : ((latest?.quarter ? rows.find((r) => r.quarter && r.eps_actual != null
              && Math.abs(daysBetween(latest.quarter!, r.quarter) - 365) <= 30)?.eps_actual : null) ?? null));
        if ((!pr || !pr.matched.length) && adjNowP == null) continue;
        // Same basis guard as the full path, on the evidence a PRELIM row has:
        // the GAAP EPS comes from the release's own statement of operations
        // (validated against last year's XBRL) rather than from this quarter's
        // 10-Q, which has not posted — and the prior quarters' GAAP EPS still
        // comes from XBRL, because those quarters have long since been filed.
        // A PRELIM card is the FIRST thing the owner sees on the evening of a
        // print, so it is exactly where a fabricated beat does the most damage.
        const estBasisP = epsEstimateBasisConflict({
          estimate: latest?.eps_estimate ?? null,
          actual: adjNowP,
          gaapEps: pr?.eps ?? null,
          vendorActual: vendorAdjP,
          history: vendorRowsWithGaap(rows, latest, facts0 ? quarterSeries(facts0, null) : null),
        });
        const estUsableP = !estBasisP.conflict;
        // The feed's OWN surprise percentage is what a PRELIM row forwards, so
        // it is judged on the same rule — see `vendorSurpriseUsable`. Gap's
        // +180.9% is an adjusted estimate paired with a GAAP actual, by the
        // feed itself.
        const vendorSurpP = vendorSurpriseUsable({
          estimate: latest?.eps_estimate ?? null,
          vendorActual: vendorAdjP,
          gaapEps: pr?.eps ?? null,
          adjustedEps: paP ? paP.value : null,
        });
        // OUR OWN ARITHMETIC FIRST, the feed's percentage only as a fallback.
        // When we hold both a release-read adjusted EPS and a usable estimate,
        // the surprise is ours to compute and is on one stated basis; the feed's
        // number is a black box that has been caught pairing two books. This
        // also means refusing the feed's figure costs nothing where we can do
        // the sum ourselves — TJX keeps its real +$0.03 while losing the feed's
        // +14.5%, which was struck against the GAAP actual.
        const ownSurprisePct = (adjNowP != null && estUsableP && (latest?.eps_estimate ?? null) != null
          && (latest!.eps_estimate as number) >= 0.10)
          ? ((adjNowP - (latest!.eps_estimate as number)) / (latest!.eps_estimate as number)) * 100
          : null;
        const vendorSurprisePct = ownSurprisePct ?? (vendorSurpP.usable ? (latest?.surprise_pct ?? null) : null);
        // Guidance first: it also carries the filer's own name for the quarter
        // ("Q2 FY27"), read from the release headline.
        let gPre: Guidance | null = null;
        try { gPre = f.accession ? await guidanceFromFiling(f.cikNum, f.accession, f.filing_url) : null; } catch { gPre = null; }
        const fiscalPrev = facts0 ? fiscalPeriodFromFacts(facts0, ya?.q_end || yaEnd) : { fy: null, q: null };
        const fiscalNow = nextFiscalYear(fiscalPrev);
        const fund = {
          q_end: qEnd, q_end_prev: ya?.q_end ?? null, q_filed: null,
          revenue: pr?.revenue ?? null, revenue_prev: pr?.revenue_prev ?? null,
          operating_income: pr?.operating_income ?? null, operating_income_prev: pr?.operating_income_prev ?? null,
          net_income: pr?.net_income ?? null, net_income_prev: pr?.net_income_prev ?? null,
          // GAAP diluted EPS from the release when it validated; the street
          // (adjusted) figure stays on `eps_adj`, never mixed into the YoY tile.
          eps: pr?.eps ?? null, eps_prev: pr?.eps_prev ?? null, eps_derived: false,
          // zzz804 — the quarter's cash flow when the release prints a
          // validated three-month column; unknown (null, never zero) otherwise.
          cfo: pr?.cfo ?? null, cfo_prev: pr?.cfo_prev ?? null,
          capex: pr?.capex ?? null, capex_prev: pr?.capex_prev ?? null, tags: {},
          quarters_revenue: null, quarters_eps: null, quarters_opm: null,
        };
        const fwdP = await yahooForwardEstimates(f.ticker!).catch(() => [] as ForwardEstimate[]);
        const revEstP = streetRevenueFor(fwdP, qEnd)
          ?? (await readEstimateSnapshot(f.ticker || '', qEnd).catch(() => null))?.revenue ?? null;
        const row = gradeUsRow({
          ticker: f.ticker!, company: f.company, sector: sectorFromSic(f.sic, f.company, { facts: facts0 }),
          filing_date: f.filed, form: f.form, items: f.items, filing_url: f.filing_url,
          fundamentals: fund,
          price: {
            price: t.price, d1_pct: t.d1_pct, gap_pct: t.gap_pct, move_pct: t.move_pct,
            pct_from_52w_high: t.pct_from_52w_high, stage: t.stage, rs_rating: t.rs_rating,
            addv_musd: t.addv_musd, vol_ratio_20d: t.vol_ratio_20d,
          },
          // Cover-page share count — filed with every 10-Q/10-K/8-K wrapper, so
          // it is current even before this quarter's numbers land. Gives the
          // PRELIM card a real market cap instead of a blank.
          shares_outstanding: facts0 ? sharesOutstandingFromFacts(facts0, null) : null,
          adj_eps: adjNowP,
          adj_eps_prev: adjPrevP,
          prelim_surprise_pct: vendorSurprisePct,
          consensus_beat_pct: vendorSurprisePct,
          // Same rule as the full path: only an estimate that survived the
          // basis guard may produce a cents beat.
          consensus_beat_abs: (adjNowP != null && estUsableP && (latest?.eps_estimate ?? null) != null)
            ? adjNowP - (latest!.eps_estimate as number) : null,
          positive_guidance: gPre?.label === 'RAISED',
          revenue_beat_pct: (revEstP != null && revEstP > 0 && pr?.revenue != null)
            ? ((pr.revenue - revEstP) / revEstP) * 100 : null,
          cash_explained_by_working_capital: releaseAttributesCashToWorkingCapital(doc?.html ?? null),
          visibility_growth_pct: visibilityGrowth(gPre?.metrics)?.pct ?? null,
          visibility_label: visibilityGrowth(gPre?.metrics)?.label ?? null,
          is_financial: isFinancialSic(f.sic),
          close_30d: t.close_30d,
          // Same ladder as the full path: the filer's own label, then the year
          // implied by the year-ago quarter's XBRL, then the bare ordinal —
          // never a fiscal year nothing establishes.
          fiscal_label: gPre?.fiscal_label || usFiscalLabel(fiscalNow)
            || ((gPre?.fiscal_q ?? fiscalNow.q) ? `Q${gPre?.fiscal_q ?? fiscalNow.q}` : null),
          fiscal_year_own: gPre?.fiscal_fy ?? fiscalNow.fy,
        });
        if (!row) continue;
        if (pr && pr.matched.length) {
          (row as any).prelim_source = 'press release (EX-99), validated against the year-ago XBRL';
          (row as any).prelim_matched = pr.matched;
          (row as any).release_url = relUrl;
        }
        dbgRow++;
      {
        const annual=fwdP.find(x=>x.period==='+1y');
        const est=revEstP, actual=pr?.revenue;
        if(annual?.end_date)(row as any).callAnnual={day:new Date().toISOString().slice(0,10),end:annual.end_date,eps:annual.eps,revenue:annual.revenue};
        if(est!=null&&est>0&&actual!=null)(row as any).callRevenueBeat=(actual/est-1)*100;
      }
        // PRELIM never outranks a full GAAP grade.
        if (row.tier === 'BLOCKBUSTER') row.tier = 'STRONG';
        {
          const g = gPre;
          if (!g) (row as any).guidance_absent_reason = 'release-unavailable';
          if (g) {
            (row as any).guidance = g.label; (row as any).guidance_score = g.score;
            (row as any).guidance_snippets = g.snippets; (row as any).guidance_url = g.source_url;
            if (!g.label) {
              (row as any).guidance_absent_reason = g.absent_reason;
              (row as any).guidance_absent_doc_url = g.absent_doc_url;
              (row as any).guidance_absent_doc_label = g.absent_doc_label;
            }
            (row as any).guidance_figures = withEstimates(g.figures, await yahooForwardEstimates(f.ticker!).catch(() => []), {
              period_end: qEnd,
              fiscal_q: g.fiscal_q ?? fiscalNow.q ?? null,
              fiscal_fy: g.fiscal_fy ?? fiscalNow.fy ?? null,
            });
            // zzz804 — same period discipline as the full path. Where the
            // release's own cash-flow statement gave us the quarter, a stated
            // FCF that disagrees with CFO − capex is a different period and is
            // dropped; one that agrees is labelled the quarter; with no quarter
            // figure to check against, it is shown with its period unconfirmed.
            (row as any).key_metrics = (g.metrics || []).filter((m: KeyMetric) => {
              if (m.id !== 'free_cash_flow' || fund.cfo == null || fund.capex == null) return true;
              const ours = fund.cfo - Math.abs(fund.capex);
              return !(Math.abs(ours) > 1e6 && Math.abs(m.value - ours) > Math.abs(ours) * 0.15);
            }).map((m: KeyMetric) => m.id !== 'free_cash_flow' ? m
              : ({ ...m, period: (fund.cfo != null && fund.capex != null) ? 'quarter' : 'unconfirmed' } as any));
            if (g.label === 'RAISED' && !row.methodology_tags.includes('guidance raised')) row.methodology_tags.push('guidance raised');
            if ((g.label === 'LOWERED' || g.label === 'WITHDRAWN') && !row.caveat_tags.includes('guidance cut')) row.caveat_tags.push('guidance cut');
          }
        }
        // ── history + context for a PRELIM row ─────────────────────────────
        // The quarter just announced is not on EDGAR yet, so the XBRL series
        // stops one quarter short. Rather than show a table whose newest column
        // is last quarter — which would read as this quarter and be wrong — the
        // release's own validated figures are appended as the final column, and
        // the lines the release does not carry (cash flow) stay null.
        if (facts0) {
          const ser0 = quarterSeries(facts0, null);
          if (ser0 && (ser0.ends[ser0.ends.length - 1] || '') < qEnd) {
            if (pr && pr.matched.length) {
              ser0.ends.push(qEnd);
              ser0.revenue.push(pr.revenue != null ? Math.round(pr.revenue / 1e4) / 100 : null);
              ser0.gross_profit.push(null);
              ser0.operating_income.push(pr.operating_income != null ? Math.round(pr.operating_income / 1e4) / 100 : null);
              ser0.net_income.push(pr.net_income != null ? Math.round(pr.net_income / 1e4) / 100 : null);
              ser0.eps.push(pr.eps ?? null);
              ser0.cfo.push(pr.cfo != null ? Math.round(pr.cfo / 1e4) / 100 : null);
              ser0.fcf.push(pr.cfo != null && pr.capex != null ? Math.round((pr.cfo - Math.abs(pr.capex)) / 1e4) / 100 : null);
              (row as any).series = ser0;
            }
            // No validated release figures → the series would end on the wrong
            // quarter, so none is sent. Nothing is better than misaligned.
          } else if (ser0) {
            (row as any).series = ser0;
          }
          // ── the balance sheet ────────────────────────────────────────────
          // The announced quarter's is not on EDGAR yet. The PREVIOUS quarter's
          // XBRL — resolved from the newest date on file and stamped with
          // `as_of` so the card says which quarter it is showing — is the
          // floor, and it is what this used to be, full stop.
          //
          // But most 8-K releases print the condensed consolidated balance
          // sheet in full, so the CURRENT cash, debt and total assets are
          // sitting in the exhibit we have already fetched. `us-pr-balance`
          // reads it, binding the columns by their headers (two instants, one
          // of which must name the announced period end) and proving every line
          // against the comparative column, whose own XBRL we hold. When that
          // comes back with something, it is strictly better — the announced
          // quarter instead of the one before it — and when it comes back null
          // nothing changes.
          const ctx0 = balanceContext(facts0, null);
          let ctxUse: UsBalanceContext | null = (ctx0 && ctx0.as_of) ? { ...ctx0, source: 'xbrl' as const } : null;
          if (doc?.html) {
            try {
              const relBs = balanceSheetFromReleaseHtml(doc.html, {
                periodEndISO: qEnd,
                xbrlAt: (iso) => balanceContext(facts0, iso),
                prior: ctx0,
              });
              if (relBs) {
                // A release's cash-flow statement is year-to-date, exactly as
                // the 10-Q's is, and the release carries nothing to de-cumulate
                // it against — so the reader only publishes flows when the
                // filer prints a three-month column. Where it did not, the
                // stock comp / buybacks / dividends / share count stay on the
                // previous quarter's XBRL and `flows_as_of` says so, rather
                // than the card losing those bullets entirely.
                const gotGroup = relBs.sbc_musd != null || relBs.buyback_musd != null
                  || relBs.dividends_musd != null || relBs.diluted_shares_m != null;
                if (!gotGroup && ctx0?.as_of) {
                  relBs.sbc_musd = ctx0.sbc_musd;
                  relBs.buyback_musd = ctx0.buyback_musd;
                  relBs.dividends_musd = ctx0.dividends_musd;
                  relBs.diluted_shares_m = ctx0.diluted_shares_m;
                  relBs.diluted_shares_yoy_pct = ctx0.diluted_shares_yoy_pct;
                  relBs.flows_as_of = ctx0.as_of;
                } else if (!relBs.flows_as_of) {
                  relBs.flows_as_of = relBs.as_of;
                }
                ctxUse = relBs;
                (row as any).balance_source = 'release';
                if (!row.methodology_tags.includes('balance sheet from the release')) {
                  row.methodology_tags.push('balance sheet from the release');
                }
              }
            } catch { /* a release we cannot read is not an error — keep the XBRL one */ }
          }
          if (ctxUse) (row as any).context = ctxUse;
          (row as any).rule40 = rule40From((row as any).series ?? null, row.sales_yoy_pct, row.revenue_curr_musd, row.fcf_curr_musd);
          (row as any).roce = roceFrom((row as any).series ?? null, ctxUse);
          applyGrossMargin(row);   // zzz1205
        }
        // Own-guide comparison works on a PRELIM row too: the guide came from
        // last quarter's release and the actuals came from this quarter's.
        if (f.accession) {
          try {
            const pg = await priorGuidanceFor({
              cikNum: f.cikNum, currentAccession: f.accession, currentFilingDate: f.filed,
              reportedPeriodEnd: qEnd,
              reportedFiscalQ: gPre?.fiscal_q ?? fiscalNow.q ?? null,
              reportedFiscalFy: gPre?.fiscal_fy ?? fiscalNow.fy ?? null,
            });
            if (pg && (pg.for_quarter.length || pg.for_year.length)) {
              const extra = { adj_eps: adjNowP, fcf: null, gross_profit: null };
              const splitK = splitSincePriorRelease(facts0, pg.prior_filing_date, gPre?.figures || [], pg.for_year);
              (row as any).vs_guide = {
                prior_filing_date: pg.prior_filing_date,
                prior_filing_url: pg.prior_filing_url,
                split_factor: splitK,
                for_quarter: withActual(pg.for_quarter, fund, extra, !!splitK),
                for_year: withActual(pg.for_year, fund, extra, !!splitK),
              };
              (row as any).tile_refs = tileRefs(
                (row as any).vs_guide.for_quarter,
                { est: streetRevenueFor(await yahooForwardEstimates(f.ticker!).catch(() => []), qEnd),
                  actual: pr?.revenue ?? null },
              );
              const chg = guideChange(gPre?.figures || [], pg.for_year, splitK);
              if (chg.length) (row as any).guide_change = chg;
              // The arithmetic wins on a PRELIM row too — same function, same
              // rule as the full path above, so a PRELIM card's chip and its
              // guidance block cannot disagree either.
              const gvP = ownGuideVerdict(gPre?.figures || [], chg, null);
              if (gvP?.computed) {
                (row as any).guidance_verdict = gvP.verdict;
                (row as any).guidance_basis = gvP.verdict === 'MIXED'
                  ? 'computed from the two releases’ own ranges — some lines raised, some cut'
                  : 'computed from the two releases’ own ranges';
                const iM = row.methodology_tags.indexOf('guidance raised');
                const iC = row.caveat_tags.indexOf('guidance cut');
                if (gvP.verdict === 'RAISED') {
                  (row as any).guidance = 'RAISED';
                  if (iC >= 0) row.caveat_tags.splice(iC, 1);
                  if (iM < 0) row.methodology_tags.push('guidance raised');
                } else if (gvP.verdict === 'LOWERED') {
                  (row as any).guidance = 'LOWERED';
                  if (iM >= 0) row.methodology_tags.splice(iM, 1);
                  if (iC < 0) row.caveat_tags.push('guidance cut');
                } else if (gvP.verdict === 'MIXED') {
                  if (iM >= 0) row.methodology_tags.splice(iM, 1);
                  if (iC >= 0) row.caveat_tags.splice(iC, 1);
                }
              }
            }
          } catch { /* a missing prior release is not an error */ }
        }
        (row as any).prelim = true;
        (row as any).is_financial = isFinancialSic(f.sic);
        if ((row as any).is_financial) {   // zzz1161 — lender figures: XBRL quarter if filed, else the release row that reproduces last year's quarter
          try {
            const bq = bankQuarterFromFacts(facts0, qEnd);
            const rel = doc?.html && bq.nii == null ? bankFromRelease(doc.html, bq) : {};
            const merged = { ...bq, ...Object.fromEntries(Object.entries(rel).filter(([, v]) => v != null)) };
            Object.assign(row as any, bankRowFields(merged));
            const ea = equityToAssets(facts0); if (ea) { (row as any).equity_assets_pct = ea.pct; (row as any).equity_assets_asof = ea.asOf; }
          } catch { /* bank figures are extra */ }
        }
        if (row.cfo_curr_musd == null && !(row as any).is_financial && facts0) { const ac = annualCashFromFacts(facts0, null); if (ac) (row as any).cash_annual = ac; }   // zzz1068
        (row as any).close_30d = t.close_30d;
        (row as any).reaction_date = t.reaction_date;
        if (adjNowP != null) {
          // Same rule as the full path: an estimate that is not on this
          // actual's basis is shown, never subtracted from it.
          const estP = estUsableP ? (latest?.eps_estimate ?? null) : null;
          (row as any).eps_basis = paP ? `adjusted (${paP.label})` : 'adjusted (street)';
          (row as any).eps_adj = adjNowP;
          (row as any).eps_adj_source = paP ? 'filing' : 'vendor';
          (row as any).eps_adj_label = paP?.label ?? null;
          (row as any).eps_adj_quote = paP?.source ?? null;
          (row as any).eps_estimate = estP;
          if (estP != null) {
            const cents = adjNowP - estP;
            (row as any).eps_surprise_abs = Math.round(cents * 1000) / 1000;
            const pct = estP >= 0.10 ? (cents / estP) * 100 : null;
            (row as any).eps_surprise_pct = pct != null ? Math.round(pct * 10) / 10 : null;
            const beat = pct != null ? pct >= 5 : cents >= 0.03;
            const miss = pct != null ? pct <= -5 : cents <= -0.03;
            if (beat && !row.methodology_tags.includes('consensus beat')) row.methodology_tags.push('consensus beat');
            if (miss && !row.caveat_tags.includes('missed consensus')) row.caveat_tags.push('missed consensus');
          } else if (estBasisP.conflict && latest?.eps_estimate != null) {
            (row as any).eps_estimate = latest.eps_estimate;
            (row as any).eps_basis_note = estBasisP.note;
            (row as any).eps_basis_evidence = estBasisP.evidence;
            if (!row.methodology_tags.includes('consensus not on a comparable basis')) {
              row.methodology_tags.push('consensus not on a comparable basis');
            }
          }
        } else if (!row.methodology_tags.includes('no analyst coverage')) {
          // Not a defect — most listed US companies have no consensus at all.
          // Saying so is more useful than a blank where a surprise would be.
          row.methodology_tags.push('no analyst coverage');
        }
        if (!row.caveat_tags.includes('prelim · 10-Q pending')) row.caveat_tags.push('prelim · 10-Q pending');
        if (qEndFromRelease && !row.methodology_tags.includes('quarter read from the release')) {
          row.methodology_tags.push('quarter read from the release');
        }
        const surpP = (row as any).eps_surprise_pct as number | null | undefined;
        // The sentence must not pair the two figures either. Writing "adjusted
        // EPS $0.08 vs $-0.23 consensus" invites the reader to do the
        // subtraction the engine just refused to do, so when the bases differ
        // the narrative states the adjusted figure alone and says why the
        // consensus is missing from it.
        const consensusLine = (latest?.eps_estimate != null && estUsableP)
          ? ` vs $${latest.eps_estimate.toFixed(2)} consensus${surpP != null ? ` (${surpP >= 0 ? '+' : ''}${surpP.toFixed(0)}%)` : ''}`
          : (estBasisP.conflict ? ' (the consensus on file is struck on the GAAP basis, so no surprise is shown)' : '');
        const adjLine = adjNowP != null
          ? `${paP ? paP.label.toLowerCase() : 'adjusted EPS'} $${adjNowP.toFixed(2)}${consensusLine}`
          : null;
        // Same rebuild as the full path — the PRELIM branch has been pushing
        // caveats ("prelim · 10-Q pending", "missed consensus") since the
        // sentence was composed, and the sentence has to carry the final list
        // before the PRELIM tail is appended to it.
        // zzz804 — the cash-flow sentence says what is actually on the card.
        // "Cash flow arrives with the 10-Q" beside a −$975.6M FREE CASH FLOW
        // tile was a contradiction: the release had printed its own statement
        // of cash flows. Now: read from the release when we read it; stated
        // but period-unconfirmed when only a headline FCF figure exists; and
        // "arrives with the 10-Q" only when there genuinely is none.
        const fcfStated = ((row as any).key_metrics || []).find((m: any) => m?.id === 'free_cash_flow');
        const cashLine = fund.cfo != null
          ? ` Operating cash flow ${fund.cfo < 0 ? '−' : ''}$${(Math.abs(fund.cfo) / 1e6).toFixed(1)}m for the quarter, read from the release's own cash-flow statement.`
          : fcfStated
          ? ' The release states a free-cash-flow figure, but its period could not be tied to this quarter, so it is shown and not graded; the full cash-flow statement arrives with the 10-Q.'
          : ' Cash flow arrives with the 10-Q.';
        const prelimTail = (pr && pr.matched.length)
          ? ` Read from the earnings release and checked against last year's filing${adjLine ? `; ${adjLine}` : ' (no analyst consensus covers this name)'}.${cashLine}`
          : null;
        (row as any).narrative_tail = prelimTail;
        row.narrative = composeUsNarrative(row.narrative_stem, row.caveat_tags, row.methodology_tags,
        row.tier, row.company || row.ticker, row.quarter, row.market_context);   // zzz697 — head follows the FINAL tier
        row.narrative = (pr && pr.matched.length)
          // We have the release's own GAAP statement — keep the normal
          // narrative and add the street line plus what is still missing.
          ? `${row.narrative}${prelimTail}`
          : `${f.company} reported ${row.quarter}: ${adjLine ?? 'no GAAP statement could be verified'}. Revenue, margins and cash flow will fill in when the 10-Q posts to EDGAR.`;
        if (!(pr && pr.matched.length)) (row as any).narrative_fixed = true;
        graded.push(row);
        prelimCiks.add(f.cikNum);
      }
      // A name with a PRELIM grade is no longer "pending".
      if (prelimCiks.size) {
        const prelimTickers = new Set(awaitingXbrl.filter((x) => prelimCiks.has(x.f.cikNum)).map((x) => x.f.ticker));
        for (let i = pending.length - 1; i >= 0; i--) {
          if (prelimTickers.has(pending[i].ticker) && (pending[i].reason === 'xbrl-not-posted' || pending[i].reason === 'quarter-stale')) {
            pending.splice(i, 1); pendingXbrl = Math.max(0, pendingXbrl - 1);
          }
        }
        notes.push(`${prelimCiks.size} fresh print(s) graded PRELIM — revenue, margin and GAAP EPS read from the earnings release and validated against the year-ago XBRL; the full grade follows when the 10-Q posts`);
      } else if (awaitingXbrl.length) {
        notes.push(`prelim: ${awaitingXbrl.length} awaiting XBRL, ${dbgRows} had a Nasdaq surprise history, ${dbgMatch} matched the filing date, ${dbgEps} with EPS, ${dbgRow} graded`);
      }
    }

    // Scheduled on `date` but not yet filed — the "results pending" list.
    let scheduled: ExpectedReporter[] = [];
    if (!explicit) {
      try {
        const filedSet = new Set(filings.map((f) => f.ticker).filter(Boolean).map((t) => normalizeUsTicker(t)));
        const { rows: exp, ok: nasdaqOk } = await nasdaqEarningsOnDetailed(date);
        if (!nasdaqOk) notes.push('Nasdaq schedule could not be read for this date — "scheduled / results pending" is unknown, not empty');
        scheduled = exp.filter((e) => !filedSet.has(normalizeUsTicker(e.ticker)));
        // A foreign private issuer (Grifols, NIO, Canaan…) reports on a 6-K, not
        // an 8-K, and files 20-F/40-F annually — it will NEVER move into a tier
        // off an 8-K, and leaving it sitting in "results pending" for ever looks
        // like the engine missed it. Mark them so the card can say why. Checked
        // for the largest names only; `submissions` is cached 6h.
        const probe = scheduled.slice()
          .sort((a, b) => (b.market_cap_musd ?? 0) - (a.market_cap_musd ?? 0)).slice(0, 20);
        const marks = await pooled(probe, 5, async (e) => {
          const cik = await tickerToCik(e.ticker);
          if (!cik) return { t: e.ticker, foreign: false };
          const s = await submissions(cik);
          if (!s) return { t: e.ticker, foreign: false };
          const recent = s.recent.slice(0, 250);
          const foreign = recent.some((r) => /^(6-K|20-F|40-F)/.test(r.form))
            && !recent.some((r) => r.form === '8-K' && r.items.includes('2.02'));
          return { t: e.ticker, foreign };
        });
        const foreignSet = new Set(marks.filter((m) => m?.foreign).map((m) => m!.t));
        if (foreignSet.size) {
          scheduled = scheduled.map((e) => foreignSet.has(e.ticker) ? { ...e, foreign_filer: true } as ExpectedReporter : e);
        }
      } catch { scheduled = []; }
    }

    // The post-earnings setup score needs the whole cohort (its valuation
    // factor is measured against the day's own median P/E), so it runs once
    // over every graded row — full and PRELIM alike — after grading is done.
    assignSetupScores(graded as any[]);

    // zzz680 — and now the tier is allowed to hear what the setup said. This
    // only ever moves a row DOWN, and it must run after the line above,
    // because the verdict it reads does not exist until then.
    const _gates = applySetupGates(graded as any[]);
    if (_gates.demoted || _gates.capped) {
      // zzz804 — only the fundamental floor remains; price no longer gates.
      notes.push(`${_gates.demoted} top-tier row${_gates.demoted === 1 ? '' : 's'} moved to MIXED: growth, quality and confirmation together fall short of the top-tier bar`);
    }

    // ── THE COMPANY'S OWN NEXT-QUARTER GUIDE.                      (zzz698)
    //
    // Braze beat by 22%, raised the year, and fell 26%. ServiceTitan beat by
    // 14%, raised the year, and fell 35%. Both cards graded the beat and the
    // raise and could say nothing about the quarter, because the estimate feed
    // carries no next-quarter consensus for either filer — so the chip read
    // "FY only" and the grader read nothing at all.
    //
    // The quarter guide needs no consensus to be read. Braze guided adjusted
    // EPS of $0.13-0.14 against the $0.19 it had just delivered; ServiceTitan
    // guided revenue of $285-287M against $292.8M. Against the company's OWN
    // just-reported quarter, both are a step down, and that is what the tape
    // reacted to.
    //
    // This runs here rather than in the core because `guidance_figures` are
    // attached by this route, and it runs AFTER the setup gates so the caveat
    // lands on the final tier — which the narrative now follows (zzz697).
    // It only ever moves a row DOWN.
    let _guideDown = 0;
    for (const row of graded as any[]) {
      const hits = guidesNextQuarterBelowThisOne(row.guidance_figures, {
        epsAdj: row.eps_adj_curr, epsGaap: row.eps_curr, revenueMusd: row.revenue_curr_musd,
      });
      if (!hits.length) continue;
      const worst = hits.slice().sort((a, b) => b.shortfallPct - a.shortfallPct)[0];
      const tag = `guides ${worst.period_label || 'next quarter'} ${worst.label} below this quarter`;
      row.caveat_tags = Array.from(new Set([...(row.caveat_tags || []), tag]));
      row.next_quarter_guide_down = hits;
      // A beat-and-raise that guides the coming quarter down is not the clean
      // beat-and-raise the top tiers are for. STRONG is as far as it goes.
      if (row.tier === 'BLOCKBUSTER') { row.tier = 'STRONG'; }
      _guideDown++;
    }
    if (_guideDown) {
      notes.push(`${_guideDown} row${_guideDown > 1 ? 's' : ''} guide the coming quarter below the quarter just reported (measured against the company's own figures, not consensus)`);
    }

    // ── ONE VERDICT, ONE SENTENCE.                                    (zzz804)
    //
    // The setup gate and the guide-down pass above both move tiers AFTER the
    // narrative was composed, so a card could read "prints a blockbuster" under
    // a MIXED badge. The sentence is rebuilt here, last, from the final tier,
    // the final caveats and the price context — so the adjective always comes
    // from the verdict it sits under.
    for (const row of graded as any[]) {
      if (row.narrative_fixed || !row.narrative_stem) continue;
      row.narrative = composeUsNarrative(row.narrative_stem, row.caveat_tags || [], row.methodology_tags || [],
        row.tier, row.company || row.ticker, row.quarter, row.market_context || []) + (row.narrative_tail || '');
    }

    const by_tier: Record<EarningsTier, UsGradedRow[]> = {
      BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [],
    };
    for (const r of graded) by_tier[r.tier].push(r);
    for (const t of US_TIER_ORDER) {
      by_tier[t].sort((a, b) =>
        (b.composite_score - a.composite_score) ||
        ((b.pead_score ?? 0) - (a.pead_score ?? 0)) ||
        b.filing_date.localeCompare(a.filing_date));
    }

    if (budgetSkipped > 0) {
      notes.push(`${budgetSkipped} filer${budgetSkipped > 1 ? 's were' : ' was'} not graded in this pass — the run reached its ${Math.round(RUN_BUDGET_MS / 60_000)}-minute budget; they are listed as pending and a re-scan picks them up`);
    }
    if (filerFetch?.status === 'none-yet') {
      notes.push(`SEC EDGAR has no earnings filings for ${date} yet — releases usually appear in EDGAR's search index within minutes of filing, most before 9:30 or after 16:00 ET; this day is re-checked every few minutes`);
    }
    if (pendingXbrl > 0) {
      notes.push(`${pendingXbrl} filer${pendingXbrl > 1 ? 's' : ''} announced but XBRL not yet posted (the 10-Q usually follows the 8-K by days to weeks)`);
    }
    const earlierN = pending.filter((p) => p.reason === 'reported-earlier').length;
    if (earlierN > 0) notes.push(`${earlierN} filing(s) in the window were 10-Qs or follow-up 8-Ks for results already announced before the window — not re-graded as fresh`);
    if (noPrice > 0) {
      // Name the actual upstream failure. Without this, a Yahoo-side block from
      // the deploy host is indistinguishable from "these are all OTC tickers",
      // and diagnosing it costs a redeploy.
      const reasons = new Map<string, number>();
      for (let i = 0; i < listed.length; i++) {
        if (techs[i]) continue;
        const r = yahooLastError.get(listed[i].ticker!) || 'insufficient history';
        reasons.set(r, (reasons.get(r) || 0) + 1);
      }
      const top = Array.from(reasons.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([r, n]) => `${r} ×${n}`).join(', ');
      notes.push(`${noPrice} filer(s) had no usable price history — ${top || 'OTC / newly listed / delisted'}`);
    }

    const payload: UsGradedPayload = {
      filing_date: date,
      window_days: days,
      window_start: windowStart,
      candidates_total: graded.length,
      raw_items_total: rawTotal,
      pending_xbrl_total: pendingXbrl,
      no_price_total: noPrice,
      by_tier,
      pending: pending
        .filter((p) => p.ticker)
        .sort((a, b) => b.filed.localeCompare(a.filed) || a.ticker.localeCompare(b.ticker)),
      scheduled: scheduled.sort((a, b) => (b.market_cap_musd ?? 0) - (a.market_cap_musd ?? 0)),
      generated_at: new Date().toISOString(),
      engine_version: US_ENGINE_VERSION,
      sources_polled: 3,
      truncated,
      notes,
      excluded,
      filers_status: filerFetch?.status ?? 'ok',
      filers_found: filerFetch?.found ?? rawTotal,
      source_failed_dates: filerFetch?.failed?.length ? filerFetch.failed : undefined,
      time_budget_skipped: budgetSkipped || undefined,
    } as UsGradedPayload;

    const includesToday = date >= today;
    // zzz805 — an incomplete window (a day whose filer list failed, or filers
    // left for the time budget) is not final: short-lived, never shared.
    const incomplete = (filerFetch?.failed?.length ?? 0) > 0 || budgetSkipped > 0;
    // zzz1205 — most US results land 06:00–10:00 ET (NVT 30 Oct, ~06:50): today's session is re-read every 5 minutes then,
    // so a pre-market release reaches the page within minutes instead of up to 25 (15 here + 10 in the browser)
    const etHr = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(new Date())) % 24;
    const todayTtl = includesToday && etHr >= 6 && etHr < 10 ? 5 * 60_000 : 15 * 60_000;
    const ttl = explicit ? 15 * 60_000 : (includesToday || incomplete) ? todayTtl : 90 * 24 * 3600_000;
    if (_cache.size >= CACHE_MAX) {
      const oldest = Array.from(_cache.entries()).sort((a, b) => a[1].at - b[1].at).slice(0, 15);
      for (const [k] of oldest) _cache.delete(k);
    }
    _cache.set(cacheKey, { at: Date.now(), ttl, data: payload });
    // A COMPLETED SESSION IS WRITTEN WHERE EVERY INSTANCE CAN SEE IT, and the
    // write is not awaited: a client still holding the connection should not
    // wait on Redis, and a client that has already timed out is exactly who
    // this write is for. Today's date is excluded — it is still filling up.
    _outcome = { ok: true };
    if (!explicit && !includesToday && !incomplete) {
      void kvSet(kvKey, zipPayload(payload), 30 * 24 * 3600).catch(() => {});
      // zzz878: a completed session's BLOCKBUSTER / STRONG cards go onto the US Conviction bench now, not at the next daily job
      if (days === 1) void import('@/lib/server-bench-upsert').then((m) => m.upsertUsServerBench(payload, date)).catch(() => {});
      // zzz879 — this session's index, and drop a stale one from memory
      if (days === 1) { const own = sessionIndexOf(payload); _sessIdx.set(date, { at: Date.now(), index: own }); void kvSet(US_SESSION_INDEX_KEY(date), own, US_SESSION_INDEX_TTL_S).catch(() => {}); }
    }

    return NextResponse.json(await withSessionDedupe(payload, date, days, explicit), {
      headers: {
        'x-mc-cache': 'miss',
        'x-mc-ms': String(Date.now() - t0),
        'Cache-Control': 'private, max-age=60',
      },
    });
  } catch (err: any) {
    _outcome = { ok: false, error: String(err?.message || err) };
    return NextResponse.json({
      source_failed: !!err?.sourceFailed,
      filing_date: date,
      window_days: days,
      window_start: null,
      candidates_total: 0,
      raw_items_total: 0,
      pending_xbrl_total: 0,
      no_price_total: 0,
      by_tier: { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] },
      pending: [],
      scheduled: [],
      generated_at: new Date().toISOString(),
      engine_version: US_ENGINE_VERSION,
      sources_polled: 0,
      truncated: false,
      notes: [`error: ${String(err?.message || err)}`],
      error: String(err?.message || err),
    }, { status: 502 });
  } finally {
    // Whatever happened — success, error, or a thrown timeout — this key is no
    // longer being computed. Leaving it claimed would make the page report a
    // session as "grading" for ever and stop anything from ever retrying it.
    if (claimedHere) _queue.release(cacheKey, _outcome ?? { ok: false, error: 'the grade did not finish' });
  }
}

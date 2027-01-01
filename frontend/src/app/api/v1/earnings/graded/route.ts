// ═══════════════════════════════════════════════════════════════════════════
// SERVER-SIDE GRADED ENDPOINT (PATCH 0159)
//
// GET /api/v1/earnings/graded?date=YYYY-MM-DD
//
// Replaces the client-side join (hub + enrichment) with a single server call
// that returns the FULLY GRADED payload — cards already include Sales/PAT/EPS
// YoY + abs Cr pairs + price + Stage + RS + methodology pills + caveat pills
// + score + tier + narrative.
//
// CACHING strategy (key insight: past filings are immutable):
//   • Past dates (< today_IST): cache 90 days. Once a Q4 is filed, the
//     numbers don't change — re-fetching is pure waste. KV key
//     'graded:v10:<YYYY-MM-DD>' is hit on every subsequent visit (<100ms). (zzz190: v9->v10 to purge stale historic dates that got dropped by the old 7-day rule)
//   • Today's date: cache 15 min. New filings come throughout the day,
//     so we accept brief staleness for freshness.
//   • Future dates: not cached (Upcoming only).
//
// Server fetches in parallel:
//   1. /api/market/earnings?month=YYYY-MM (hub — authoritative filed list)
//   2. /api/v1/earnings/enrich?symbols=A,B,C (NSE+Screener+Yahoo)
//   3. Applies gradeRow logic, sorts into tiers, returns OpportunitiesPayload
// ═══════════════════════════════════════════════════════════════════════════

import { quarterEndDate as _quarterEndDateZ897 } from '@/lib/earnings/quarter-window';   // zzz897
import { NextResponse } from 'next/server';
import { basisVerdict, PARENT_ONLY_NOTE, withGroupFigures } from '@/lib/india-basis';
import { groupRefs } from '@/lib/india-basis-server';
import { gradedKey, gradedKeyCandidates, gradedMemoTtl, GRADED_CACHE_VERSION } from '@/lib/graded-cache-key';
import { regradeIndiaDayPayload, versionOfGradedKey } from '@/lib/india-regrade';
// zzz669 — the grader and its two date helpers now live in ONE place, shared
// with the Earnings Opportunities page. See lib/india-grade.ts for why.
import { gradeIndiaRow as gradeRow, gradeIndiaRowExplained, deriveQuarterLabel } from '@/lib/india-grade';
import { kvGet, kvSet, isRedisAvailable } from '@/lib/kv';
import { overlayInGuideLines, prewarmInGuideIndex } from '@/lib/in-guide-check';   // zzz975
import { withReactionDay } from '@/lib/results-book-server';   // zzz1455
import { shownEarlierIndex, moveShownEarlier } from '@/lib/india-shown-earlier';   // zzz1264
import {forIndiaFiling} from '@/lib/earnings/india-dated-source';
import { COVER_ASK_KEY, endOfLabel, storedFigures } from '@/lib/india-coverage';   // zzz1450
import { cachedRoute, defaultCacheable, forgetCachedRoute } from '@/lib/server-memo';   // zzz1053
import { serverTiming } from '@/lib/server-timing';
// zzz1053 — the guidance documents index is read when this route is first loaded, not inside the first request (it waited up to 4 s)
if (process.env.NEXT_PHASE !== 'phase-production-build') void prewarmInGuideIndex();
import { swrGet, swrHeaders, privateCache, SwrUnusableError } from '@/lib/swr-cache';
import { checkQuarterLabel, refetchTickers, filedAwaitingFigures, halfYearLabel } from '@/lib/india-eo-card-data';  // zzz820 · zzz826
import { filedFiguresPendingReason } from '@/lib/india-results-filing';   // zzz1068
import { CAVEAT_PENALTY, CAVEAT_PENALTY_DEFAULT, marginQualityDelta, decideTier, marketReactionDelta, typicalDailyMovePct, thinFloatGate, quadrantForIndiaRow } from '@/lib/earnings-grade-shared';

// zzz379 — derive the correct RESULT quarter from a filing date instead of the
// hard-coded 'Q4' that mislabelled every non-Jan–Mar filing (an August/Q1-FY27
// print was rendering "reported Q4 results"). Mapping matches getExpectedQuarter
// in api/market/earnings: Jan–Mar filing → Q3, Apr–Jun → Q4, Jul–Sep → Q1, Oct–Dec → Q2.


// PATCH 0983 — Railway self-fetch loopback fallback (module-level).
// graded/route.ts makes TWO self-fetches to /api/v1/earnings/enrich
// using its own public URL. On Railway these fail like the hub fetch
// because the edge layer rejects self-loops. Retry via 127.0.0.1:$PORT.
async function _doEnrichSelfFetch(url: string, init?: RequestInit): Promise<Response> {
  const port = process.env.PORT;
  const loop = (port && /^https?:\/\/[^/]+\//.test(url))
    ? url.replace(/^https?:\/\/[^/]+/, `http://127.0.0.1:${port}`)
    : null;
  // zzz411 — ROOT CAUSE of the persistent "screener gap" / "0/N updated" bug.
  // On Railway the container frequently cannot reach its OWN public URL: the
  // edge rejects the self-loop with a NON-OK status (404/421/5xx) — or worse,
  // a 200 with an error body — instead of throwing a network error. The old
  // catch-only fallback never triggered for those cases, so the caller's
  // `r.ok ? r.json() : {data:{}}` silently returned an EMPTY enrich body and
  // every card stayed a preview ("0/42 updated" on Refresh) even though /enrich
  // returns full data in ~6s when reached directly. On Railway the reliable
  // path is the in-container loopback, so try it FIRST there and only fall back
  // to the public URL. On Vercel (no RAILWAY_* env) keep public-first.
  // "Self-hosted node server with a loopback port, and NOT Vercel serverless"
  // — i.e. Railway (or any long-running container). Vercel sets VERCEL=1 and its
  // functions can't loopback to 127.0.0.1, so there we keep public-first.
  const onRailway = !!loop && !process.env.VERCEL;
  if (loop && onRailway) {
    try {
      const rl = await fetch(loop, init);
      if (rl.ok) return rl;
      console.log(`[graded/enrich] loopback returned ${rl.status}, falling back to public URL`);
    } catch (e: any) {
      console.log(`[graded/enrich] loopback failed (${e?.message}), falling back to public URL`);
    }
  }
  try {
    const r = await fetch(url, init);
    if (!r.ok && loop && !onRailway) {
      // Vercel-side safety: non-OK public self-loop → try loopback once.
      try { const rl = await fetch(loop, init); if (rl.ok) return rl; } catch {}
    }
    return r;
  } catch (err: any) {
    if (loop) {
      console.log(`[graded/enrich] public-URL fetch failed (${err?.message}), retrying via loopback`);
      return await fetch(loop, init);
    }
    throw err;
  }
}

export const runtime = 'nodejs';
export const maxDuration = 300;  // PATCH 0993 — was 30s; dense dates need ~60s enrichment // PATCH 0818
// PATCH 0819: removed force-dynamic so Cache-Control headers aren't overridden by Next.js. Query params still force dynamic at runtime.

// ─── Types (mirror frontend) ───────────────────────────────────────────────
type EarningsTier = 'BLOCKBUSTER' | 'STRONG' | 'MIXED' | 'AVOID';
const TIER_ORDER: EarningsTier[] = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'];

interface ParsedEarning {
  ticker: string;
  company: string;
  sector?: string;
  filing_date: string;
  quarter: string;
  market_cap_bucket?: string;
  market_cap_cr?: number | null;
  pe?: number | null;
  price?: number | null;
  sales_yoy_pct: number | null;
  net_profit_yoy_pct: number | null;
  eps_yoy_pct: number | null;
  sales_curr_cr: number | null;
  sales_prev_cr: number | null;
  pat_curr_cr: number | null;
  pat_prev_cr: number | null;
  eps_curr: number | null;
  eps_prev: number | null;
  gap_pct: number | null;
  d1_pct: number | null;
  move_pct: number | null;
  rs_rating: number | null;
  stage: 1 | 2 | 3 | 4 | null;
  pct_from_52w_high: number | null;
  composite_score: number;
  tier: EarningsTier;
  methodology_tags: string[];
  caveat_tags: string[];
  narrative: string;
  filing_url?: string;
  source: string;
  // Pre-existing gap: the no-financials preview branch already returns these
  // (PATCH 1015 / zzz505 / zzz507) but the interface never declared them.
  opm_pct?: number | null;
  opm_prev_pct?: number | null;
  quarters_sales?: number[] | null;
  quarters_eps?: number[] | null;
  quarters_pat?: number[] | null;
}

// zzz414 — "Jun 2026" → "2026-06-30" (last day of the labelled month).
// Screener's quarterly-table column label, converted to the quarter-end ISO
// used by the corroboration guards. Null-safe: returns null on any mismatch.
function _isoFromQuarterLabel(label: any): string | null {
  const m = String(label || '').match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})/i);
  if (!m) return null;
  const mi: Record<string, number> = { JAN:0,FEB:1,MAR:2,APR:3,MAY:4,JUN:5,JUL:6,AUG:7,SEP:8,OCT:9,NOV:10,DEC:11 };
  const d = new Date(Date.UTC(parseInt(m[2],10), (mi[m[1].toUpperCase().slice(0,3)] ?? 0) + 1, 0));
  return d.toISOString().slice(0, 10);
}

/** zzz800 — "Q4 FY26" → "2026-03-31" (the quarter's last day), or null. */
function _quarterEndFromFyLabel(label: any): string | null {
  // zzz897 — century resolved against today (was `2000 + yy`)
  const d = _quarterEndDateZ897(String(label || ''));
  return d ? d.toISOString().slice(0, 10) : null;
}

// zzz878 — a rebuilt day with ZERO cards may replace a saved day that had cards ONLY when every name on the day's calendar was moved
// to "pending" for a stated, data-based reason (not a fetch failure). PATCH 1002 blocked every empty write, which also froze wrong cards
// in place after the engine learned to hold them back (STEAMHOUSE / GLCL / LCCPROJECT on 5 Oct kept their June-quarter cards).
function _everyNameExplained(payload: any): boolean {
  const drops: any[] = Array.isArray(payload?._dropped) ? payload._dropped : [];
  const n = Number(payload?.raw_items_total) || 0;
  if (n === 0 || drops.length < n) return false;
  return drops.every((d) => typeof d?.reason === 'string' && d.reason.length > 0 && !/fetch|timeout|timed out|failed|unknown|rate.?limit/i.test(d.reason));
}

/** zzz879 — the most recent quarter end strictly before a filing date ("2026-10-03" → "2026-09-30"). */
function _lastQuarterEndBefore(iso: any): string | null {
  const t = Date.parse(`${String(iso || '').slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t - 86_400_000); const y = d.getUTCFullYear(); const m = d.getUTCMonth() + 1;
  const q = m >= 10 ? [y, 9, 30] : m >= 7 ? [y, 6, 30] : m >= 4 ? [y, 3, 31] : [y - 1, 12, 31];
  return `${q[0]}-${String(q[1]).padStart(2, '0')}-${q[2]}`;
}

/** zzz878 — "2026-06-30" → "Q1 FY27" (Indian fiscal year). Null for a date that is not a quarter end. */
function _labelOfQuarterEnd(iso: any): string | null {
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(String(iso || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  const fy = (n: number) => String(n).slice(2);
  return mo === 6 ? `Q1 FY${fy(y + 1)}` : mo === 9 ? `Q2 FY${fy(y + 1)}` : mo === 12 ? `Q3 FY${fy(y + 1)}` : mo === 3 ? `Q4 FY${fy(y)}` : null;
}

// zzz876f — the board meeting names the quarter (hub label, e.g. "Q2 FY27" for a 5 Oct meeting) and Screener's newest quarter is OLDER
// than it: the numbers on Screener belong to the previous quarter (GLCL on 5 Oct showed its June-quarter figures under "Q2 FY27", the same
// figures as its 30 Sep card). Those results are not out yet: the row stays pending, never graded on last quarter's numbers. Only the
// explicit label counts (a label for a quarter that had not ended by the filing date is ignored), so a late filer is never held back.
function _olderThanScheduledQuarter(label: any, resultDate: any, e: any): string | null {
  const want = _quarterEndFromFyLabel(label);
  const have = e?.latest_quarter_end_iso ? String(e.latest_quarter_end_iso).slice(0, 10) : _isoFromQuarterLabel(e?.latest_quarter_label);
  const filed = String(resultDate || '').slice(0, 10);
  if (!want || !have || !filed || want > filed) return null;
  return have < want ? `scheduled for ${String(label).trim()} (quarter ending ${want}); Screener's newest quarter is ${have}: results for ${String(label).trim()} not on Screener yet` : null;
}

// zzz1068 — a hub row that came from a BOARD MEETING ('Upcoming') becomes a confirmed filing
// when the exchange feed shows the results themselves for the same company on that date.
function upgradeToConfirmedByLiveFiling(dayList: any[], sym: string, f: any): boolean {
  const m = dayList.find((r: any) => String(r?.ticker || '').toUpperCase() === sym);
  if (!m) return false;
  m.filing_confirmed = 'exchange-filing';
  if (!m.filing_iso && f?.filing_iso) m.filing_iso = f.filing_iso;
  if (!m.announcement_text && f?.subject) m.announcement_text = f.subject;
  if (f?.attachment_url) m.source_url = f.attachment_url;
  if (typeof f?.quarter_label === 'string' && f.quarter_label) { m.quarter = f.quarter_label; m.quarter_explicit = true; }
  if (String(m.quality || '') !== 'Upcoming') return false;
  m.quality = 'Confirmed';
  return true;
}

// ─── gradeRow (server-side, mirrors page.tsx PATCH 0158) ───────────────────


// ─── Main handler ──────────────────────────────────────────────────────────
// zzz855: the original handler, unchanged; GET (bottom of file) fronts plain ?date= reads with the SWR cache.
async function gradedLegacyGET(req: Request) {
  const { searchParams } = new URL(req.url);
  const date = searchParams.get('date') || '';
  // zzz1450 — cover=1: grade only the companies the job `india-coverage` put on this day's ask list (KV), and store nothing. The list never
  // comes from the address, so nobody can add a company from outside. The job puts the cards on the stored day (lib/india-coverage-server).
  const cover = searchParams.get('cover') === '1';
  // PATCH 0160 — refreshMissing=1 means: load existing payload, find cards
  // with no financials (sales_curr_cr null AND pat_curr_cr null), re-enrich
  // ONLY those tickers with cache bypass, merge back. Leaves populated cards
  // 100% untouched.
  const refreshMissing = searchParams.get('refreshMissing') === '1';
  // PATCH 0175 — force=1 BUSTS the KV cache and rebuilds from scratch (with
  // a fresh hub fetch). Used by the top "Refresh" button so the user can
  // pull in newly-discovered tickers that the previous cached pass missed.
  const force = searchParams.get('force') === '1' || cover;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'date param required (YYYY-MM-DD)' }, { status: 400 });
  }

  let coverRows: any[] = [];
  if (cover) {
    const ask = await kvGet<any>(COVER_ASK_KEY(date)).catch(() => null);
    coverRows = (Array.isArray(ask?.rows) ? ask.rows : []).slice(0, 24).map((x: any) => ({ ticker: String(x.t), company: x.n || String(x.t), resultDate: date, quarter: x.quarter, quarter_explicit: true, filing_confirmed: 'coverage check', sector: null, marketCap: null, quality: 'Confirmed', __source: 'coverage' }));
    if (!coverRows.length) return NextResponse.json({ filing_date: date, by_tier: { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] }, _dropped: [], cover: true }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  const isPast = date < todayIso;
  const cacheKey = gradedKey(date);  // zzz665 — ONE definition, shared with refresh-bench (lib/graded-cache-key.ts)  // zzz622 — CACHE-ONLY READ. Callers that are assembling a multi-day
  // window (the AI Research Desk) must never be able to trigger a full
  // enrichment sweep on a reader's clock: thirty sessions × one sweep is a
  // ten-minute page load and a rate-limit apology. cache_only answers from
  // what is already built, and says plainly when a session is not built yet,
  // so the caller can show the gap instead of hanging on it. Inserted before
  // any of the auto-heal machinery below so it cannot start work either.
  if ((searchParams.get('cache_only') === '1') && !force && !refreshMissing) {
    if (!isRedisAvailable()) return NextResponse.json({ pending: true, reason: 'no cache backend' }, { status: 200 });
    try {
      const cached = await kvGet<any>(cacheKey);
      if (cached?.by_tier) return NextResponse.json(cached, { status: 200 });
    } catch { /* fall through */ }
    // ═══════════════════════════════════════════════════════════════════
    // A COLD VERSION IS NOT AN EMPTY DAY.  (zzz671)
    //
    // Bumping the engine version abandons every cached session on purpose:
    // a verdict produced by older rules should not be served as though the
    // new rules produced it. That is right, and it has a cost nobody had
    // priced — on the day of a bump EVERY date is cold, so the page asks for
    // the new namespace, gets nothing, and shows an empty screen while 274
    // companies re-grade eight at a time against Screener's rate limit.
    //
    // The bench cron already falls back through the abandoned namespaces for
    // exactly this reason. The page did not, so the two disagreed about
    // whether the data existed, and the one the owner looks at was the one
    // that said no.
    //
    // So: serve the newest verdict that DOES exist, clearly stamped with the
    // engine that produced it, rather than nothing at all. `engine_stale`
    // travels with the payload so the caller can mark the rows rather than
    // pass them off as current, and the background grade still runs — the
    // fresh payload replaces this one as soon as it lands.
    //
    // Honest, not silent: a stale verdict labelled stale is strictly better
    // than a blank page, and strictly worse than a current one. It is a
    // bridge across a bump, not a substitute for grading.
    // ═══════════════════════════════════════════════════════════════════
    for (const legacyKey of gradedKeyCandidates(date).slice(1)) {
      try {
        const old = await kvGet<any>(legacyKey);
        const rows = old?.by_tier
          ? (Object.values(old.by_tier) as any[][]).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0)
          : 0;
        if (rows > 0) {
          // zzz819 — A RULES CHANGE IS NOT A DATA CHANGE. Regrade the stored
          // day in-process from its own figures (lib/india-regrade.ts), store
          // it under the current engine and serve it as current. Only a day
          // that cannot be regraded falls through to the stale label below.
          try {
            const re = regradeIndiaDayPayload(old, versionOfGradedKey(legacyKey));
            if (re) {
              try { await kvSet(cacheKey, re, isPast ? 365 * 24 * 3600 : 5 * 60); } catch { /* serve anyway */ }
              return NextResponse.json({ ...re, _cache: 'regraded' }, { status: 200 });
            }
          } catch { /* fall through to the stale label */ }
          return NextResponse.json({
            ...old,
            engine_stale: true,
            engine_stale_key: legacyKey.split(':')[1],
            engine_current: GRADED_CACHE_VERSION,
            engine_stale_note: `Graded by engine ${legacyKey.split(':')[1]}; the current engine is ${GRADED_CACHE_VERSION} and is re-grading this session now.`,
          }, { status: 200 });
        }
      } catch { /* try the next namespace */ }
    }
    return NextResponse.json({ pending: true, date }, { status: 200 });
  }
// zzz503: v10->v11 to regenerate cards with honest "newly listed"/"no YoY yet" labels + richer newly-listed narrative (was "prior-year missing")

  // Try cache first (past dates are immutable, 90-day TTL — practically forever for our use)
  // ── BUT bypass cache when refreshMissing or force is set ────────────────
  //
  // PATCH 0360 — Auto-heal preview-heavy past-date caches.
  //
  // Symptom we're fixing: user visits /earnings-opportunities for an old date.
  // The cached payload was written weeks ago when the day's filings hadn't
  // propagated to Screener yet. Most cards in cache are preview-shape (no
  // YoY data, narrative='Financial detail awaiting enrichment'). Cache-hit
  // serves them as-is, so user sees stale previews and must click Refresh.
  //
  // Fix: on cache hit for a past date, count how many cards lack YoY data.
  // If more than 30% are previews AND the date is past, internally promote
  // this request to a refreshMissing pass — which targets just those preview
  // tickers and returns enriched results. Subsequent visits hit the now-
  // fully-enriched cache.
  //
  // No automatic re-enrich for today's date — those are expected to be
  // preview-heavy until filings propagate (we still respect manual Refresh).
  let autoPromoteToRefreshMissing = false;
  // zzz819 — nothing under the current engine yet, but the same day exists
  // under an older one: regrade it in-process instead of re-enriching every
  // company from Screener. Milliseconds, no network beyond the KV reads.
  if (isRedisAvailable() && !refreshMissing && !force) {
    try {
      const current = await kvGet<any>(cacheKey);
      if (!current) {
        for (const legacyKey of gradedKeyCandidates(date).slice(1)) {
          const old = await kvGet<any>(legacyKey).catch(() => null);
          if (!old?.by_tier) continue;
          const re = regradeIndiaDayPayload(old, versionOfGradedKey(legacyKey));
          if (!re) break;   // newest stored day cannot be regraded → normal rebuild
          const n = (Object.values(re.by_tier) as any[][]).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0);
          if (n === 0) break;
          try { await kvSet(cacheKey, re, isPast ? 365 * 24 * 3600 : 5 * 60); } catch { /* serve anyway */ }
          return NextResponse.json({ ...re, _cache: 'regraded' }, {
            headers: { 'Cache-Control': isPast ? 's-maxage=3600, stale-while-revalidate=86400' : 's-maxage=60, stale-while-revalidate=300' },
          });
        }
      }
    } catch { /* fall through to the normal path */ }
  }
  if (isRedisAvailable() && !refreshMissing && !force) {
    try {
      const cached = await kvGet(cacheKey);
      if (cached) {
        const allCards: any[] = (TIER_ORDER as EarningsTier[])
          .flatMap((t) => (cached as any)?.by_tier?.[t] || []);
        const totalCards = allCards.length;
        const previewCards = allCards.filter((c) =>
          c.sales_yoy_pct == null && c.net_profit_yoy_pct == null && c.eps_yoy_pct == null
        ).length;
        const previewRatio = totalCards > 0 ? previewCards / totalCards : 0;
        // PATCH 0454 P1-26 — Audit found auto-heal could fire 12×/hour on
        // hot dates (47-ticker fan-out per fire = enormous load). Added a
        // KV-backed lockout so a date that just auto-healed can't trigger
        // again for 30 minutes regardless of how many users hit the route.
        const HEAL_LOCKOUT_S = 30 * 60;
        const lockoutKey = `graded:autoheal-lock:${cacheKey}`;
        let recentlyHealed = false;
        try {
          const lock = await kvGet<number>(lockoutKey);
          if (lock && Date.now() - lock < HEAL_LOCKOUT_S * 1000) recentlyHealed = true;
        } catch {}
        // Auto-heal threshold: past date, ≥3 cards in payload, ≥40% previews
        // (was 30% — too sensitive; raised so we don't re-heal cards that
        // are genuinely preview-only because sources never published).
        //
        // PATCH 0497 — Bypass empty-cache for recent past dates so the new
        // live-NSE augmentation actually runs. Indian companies file Fri/
        // Sat/Sun/Mon every week; an empty cache from an earlier crawl
        // shouldn't lock that out for 90 days.
        const dateAgeDaysForCache = Math.max(0, Math.floor(
          (new Date(todayIso).getTime() - new Date(date).getTime()) / 86_400_000
        ));
        const isRecentPast = isPast && dateAgeDaysForCache <= 14;
        const isEmptyCache = totalCards === 0;
        const bypassEmptyCache = isPast && isEmptyCache && !recentlyHealed && !(cached as any)?.coverage_at;  // zzz1471 — a day the coverage check emptied is sorted out, not unread  // zzz419 — heal empty caches on ANY past date (calendar-fallback recovers hub-missing dates like Jul 24), not just <=14d
        // zzz417 — UNDERCOUNT heal. A cache written before the day's filings
        // propagated holds far fewer graded cards than the day actually filed.
        // raw_items_total records how many filings existed at write time; when
        // candidates are a small fraction of that, the cache is stale-undercounted.
        // refreshMissing can't fix this (it only re-enriches EXISTING cards, never
        // ADDS missing tickers) — only a full rebuild does. This is the 1-of-89 bug.
        const cachedRaw = Number((cached as any)?.raw_items_total) || 0;
        // zzz1450 — a day the coverage check has sorted out is complete: its missing names are asked for one by one, not by a rebuild
        const isUndercounted = isPast && !(cached as any)?.coverage_at && cachedRaw >= 8 && totalCards < 0.6 * cachedRaw;
        if (isPast && totalCards >= 3 && previewRatio >= 0.40 && !recentlyHealed && !isUndercounted) {
          autoPromoteToRefreshMissing = true;
          // Set the lockout immediately so other concurrent requests skip.
          try { await kvSet(lockoutKey, Date.now(), HEAL_LOCKOUT_S); } catch {}
        } else if (bypassEmptyCache || (isUndercounted && !recentlyHealed)) {
          // Empty payload for a recent date — try a full rebuild so the
          // new live-NSE augmentation can fire. Set lockout to throttle.
          try { await kvSet(lockoutKey, Date.now(), HEAL_LOCKOUT_S); } catch {}
          // Fall through to rebuild path (don't return cached empty).
        } else {
          const swr = isPast ? 's-maxage=3600, stale-while-revalidate=86400' : 's-maxage=60, stale-while-revalidate=300';
          return NextResponse.json({ ...cached, _cache: 'hit' }, { headers: { 'Cache-Control': swr } });
        }
      }
    } catch {}
  }
  // Promote in-request when auto-heal fires. From this point on, treat
  // the request as refreshMissing=1 (but keep force=false so we don't
  // delete the cache before reading it).
  const effectiveRefreshMissing = refreshMissing || autoPromoteToRefreshMissing;
  // PATCH 0175 / 0358 — on force=1, delete the existing KV entry so the
  // post-rebuild kvSet writes a clean payload (avoids stale shape merge).
  // CRITICAL: only delete when force=1 WITHOUT refreshMissing=1. The
  // refreshMissing path needs the existing payload to identify which
  // tickers need re-enrichment; deleting it first makes that block fall
  // through to full rebuild, which returns no `_refresh` field and
  // produces a meaningless "0/0 updated" message on the client.
  // zzz417 — no longer pre-delete on force by default. The full-rebuild path
  // overwrites KV on success and PATCH 1002 preserves the prior payload when a
  // rebuild yields zero. Pre-deleting first meant a timed-out rebuild left the
  // date EMPTY (worse than a stale count). Only wipe when explicitly asked.
  if (force && !refreshMissing && searchParams.get('wipe') === '1' && isRedisAvailable()) {
    try { await kvSet(cacheKey, null, 1); } catch {}  // null + 1s TTL = effective delete
  }

  // ── PARTIAL REFRESH PATH ──────────────────────────────────────────────
  // Read cached payload, identify cards needing enrichment, refetch only those.
  // PATCH 0360 — also fires when auto-heal promoted the request.
  if (effectiveRefreshMissing && isRedisAvailable()) {
    try {
      const existing: any = await kvGet(cacheKey);
      if (existing?.by_tier) {
        const allCards: any[] = (TIER_ORDER as EarningsTier[]).flatMap((t) => existing.by_tier[t] || []);
        // PATCH 0360 — broadened "missing" criterion. A card with raw
        // sales_curr_cr but no YoY data renders identical to a preview
        // (all dashes), so it should be re-enriched too.
        // PATCH 1011 — also re-enrich when opm/d1/gap are missing.
        // Old cached payloads from before Patches 1003/1005 have sales/pat/eps
        // populated but lack opm_pct + d1_pct + gap_pct. Those cards show
        // 'screener gap' and prevent ELITE qualification. Detect and refresh.
        const needTickers = allCards
          .filter((c) => {
            const noFinancials = c.sales_yoy_pct == null
                               && c.net_profit_yoy_pct == null
                               && c.eps_yoy_pct == null;
            // zzz235 — treat opm==0 with sales_curr_cr>=100 as "needs refresh".
            // The Cloudflare Worker used to emit opm_pct=0 for NBFCs/banks
            // (Financing Margin % not matched). zzz234 in enrich now fixes
            // this at the source, but existing cached cards still carry the
            // stale 0. Without this, refresh_missing=1 sees "0 != null" and
            // skips them → LTF/INDIANB/MAHABANK never re-enrich, keep 0.0%.
            const opmCur = (c as any).opm_pct;
            const opmPrev = (c as any).opm_prev_pct;
            const salesCur = (c as any).sales_curr_cr;
            const opmIsStaleZero = (opmCur === 0 || opmPrev === 0) &&
              salesCur != null && Number.isFinite(Number(salesCur)) && Number(salesCur) >= 100;
            const noMargin = (opmCur == null && opmPrev == null) || opmIsStaleZero;
            const noPriceAction = c.d1_pct == null && c.gap_pct == null;
            // Refresh if NO financials OR margin is missing/stale-zero.
            // Note: dropped the `noPriceAction` co-requirement for the margin
            // refresh path — stale-zero OPM is enough evidence a refresh is
            // needed even when D1/Gap is intact.
            return noFinancials || noMargin;
          })
          .map((c) => c.ticker);
        if (needTickers.length === 0) {
          return NextResponse.json({ ...existing, _cache: 'hit', _refresh: 'no-op (all populated)' }, { headers: { 'Cache-Control': 's-maxage=300, stale-while-revalidate=900' } });  // PATCH 0818
        }
        const base = new URL(req.url);
        // zzz420 — small SERIAL batches with a pause. Screener rate-limits big
        // bursts (40-at-once filled only 1-3 per pass); batches of 8 with a short
        // delay reliably fill the tail. Symbols are URL-encoded so tickers that
        // contain '&' (S&SPOWER, GMRP&UI, GVT&D) no longer break the query string.
        const RM_CHUNK = 8;
        const chunks: string[][] = [];
        for (let i = 0; i < needTickers.length; i += RM_CHUNK) chunks.push(needTickers.slice(i, i + RM_CHUNK));
        const responses: any[] = [];
        for (const ch of chunks) {
          const r = await _doEnrichSelfFetch(`${base.protocol}//${base.host}/api/v1/earnings/enrich?symbols=${ch.map(encodeURIComponent).join(',')}&filed=${date}&nocache=1`, { cache: 'no-store' })
            .then((rr: Response) => rr.ok ? rr.json() : { data: {} })
            .catch(() => ({ data: {} }));
          responses.push(r);
          await new Promise((res) => setTimeout(res, 1000));
        }
        const enrich: Record<string, any> = {};
        for (const r of responses) Object.assign(enrich, r.data || {});

        // Re-grade ONLY the missing-data cards
        const replacedTickers = new Set<string>();
        const updatedCards: ParsedEarning[] = [];
        const heldInPartial: Array<{ ticker: string; reason: string }> = [];   // zzz879
        for (const c of allCards) {
          // PATCH 0360 — keep card unchanged ONLY when it already has YoY
          // data (matches the new preview-detection criterion). A card with
          // sales_curr_cr=N but null YoY is preview-shape and should re-enrich.
          const cardAlreadyHasYoY =
            c.sales_yoy_pct != null ||
            c.net_profit_yoy_pct != null ||
            c.eps_yoy_pct != null;
          // zzz235 — even when the card has YoY, if OPM is a stale zero (Worker
          // pre-zzz234 NBFC/bank quirk), merge in fresh margin from the enrich
          // response so LTF/INDIANB/MAHABANK get a real number without
          // re-grading the whole card.
          const _opmCurStale = (c as any).opm_pct === 0 &&
            (c as any).sales_curr_cr != null && Number((c as any).sales_curr_cr) >= 100;
          const _opmPrevStale = (c as any).opm_prev_pct === 0 &&
            (c as any).sales_prev_cr != null && Number((c as any).sales_prev_cr) >= 100;
          if (cardAlreadyHasYoY) {
            if (_opmCurStale || _opmPrevStale) {
              const e = enrich[c.ticker];
              if (e) {
                const patched: any = { ...c };
                if (_opmCurStale && e.opm_pct != null && e.opm_pct !== 0) patched.opm_pct = e.opm_pct;
                if (_opmPrevStale && e.opm_prev_pct != null && e.opm_prev_pct !== 0) patched.opm_prev_pct = e.opm_prev_pct;
                updatedCards.push(patched);
                continue;
              }
            }
            updatedCards.push(c);
            continue;
          }
          const e = enrich[c.ticker];
          // PATCH 0360 — enrich-success criterion used YoY presence.
          // zzz411 — ALSO accept absolute current-quarter financials. Recent
          // IPOs and names Screener has no year-ago quarter for (CAMPUS, CRIZAC,
          // AWFIS, PATELRMART …) return sales_curr/pat_curr/eps/opm with NO YoY.
          // gradeRow's `hasAnyAbsolute` branch renders those perfectly, but this
          // gate was discarding them as "no useful data" → permanent screener-gap.
          const enrichHasData = !!e && (
            e.sales_yoy_pct != null || e.pat_yoy_pct != null || e.eps_yoy_pct != null ||
            e.sales_curr_cr != null || e.pat_curr_cr != null || e.eps_curr != null ||
            e.opm_pct != null || e.market_cap_cr != null || e.pe != null
          );
          if (!enrichHasData) {
            updatedCards.push(c);  // still no useful data → keep preview
            continue;
          }
          // zzz876f — same rule as the full build: last quarter's numbers never grade a newer scheduled quarter
          // zzz879 — a card whose label is a NEWER quarter than its numbers is held, not relabelled: a late filer's
          // card already carries its real quarter (the full build relabels it), so only a scheduled-but-not-filed
          // card reaches this. Relabelling it here put STEAMHOUSE / GLCL / LCCPROJECT back on 5 Oct.
          if (_olderThanScheduledQuarter((c as any).quarter, (c as any).filing_date || date, e)) {
            const _scr = _labelOfQuarterEnd(e?.latest_quarter_end_iso);
            heldInPartial.push({ ticker: c.ticker, reason: `results for ${(c as any).quarter} not out yet — Screener's newest quarter is ${_scr || 'older'} (scheduled, not filed)` });
            continue;
          }
          // Re-grade with new enrichment data
          const row = {
            // zzz414 — was `hub_quality: undefined`, which made gradeRow's
            // preview path return NULL for absolute-only enrichments (recent
            // IPOs like CMRGREEN: full Rev/PAT/EPS/OPM but no year-ago
            // quarter → all YoY null → !hasFin → preview branch → no
            // hubQuality → dropped). The card being IN the cached payload
            // means the filing was already confirmed once, so reconstruct
            // the quality from its existing tier — the absolutes branch then
            // renders Rev/PAT/EPS instead of "awaiting enrichment".
            hub_quality: ((): any => {
              const t = (c as any)?.tier;
              return t === 'BLOCKBUSTER' ? 'Excellent' : t === 'STRONG' ? 'Great' : t === 'AVOID' ? 'Weak' : 'Good';
            })(),
            // PATCH 0369 — prefer enrich's resolved company name (it now
            // queries Screener.in search when NSE name was missing/junk).
            // Falls back to the cached card name if enrich didn't resolve.
            symbol: c.ticker,
            dated_results: forIndiaFiling((e as any).dated_results,c.ticker,c.company),
            company: (e.company && e.company !== c.ticker && e.company.toUpperCase() !== String(c.ticker).toUpperCase())
              ? e.company
              : (c.company || e.company_name || c.ticker),
            filing_date: c.filing_date,
            quarter: halfYearLabel((e as any).quarters_dates) || checkQuarterLabel(c.quarter, c.filing_date || date).label || c.quarter, sector: e.sector || c.sector,  // zzz820; zzz1364 half-year filers
            ...(halfYearLabel((e as any).quarters_dates) ? { period_kind: 'half-year' } : {}),
            market_cap_bucket: e.market_cap_bucket || c.market_cap_bucket,
            market_cap_cr: e.market_cap_cr ?? (c as any).market_cap_cr ?? null,
            adtv_cr: e.adtv_cr ?? null,  // PATCH 1037 — carry liquidity into grader
            // zzz826 — the average counts only with the days it covers; a
            // single day's turnover travels under its own name.
            adtv_days: e.adtv_days ?? null, turnover_1d_cr: e.turnover_1d_cr ?? null,
            cash_rule_v: e.cash_rule_v ?? null, yoy_rule_v: e.yoy_rule_v ?? null,
      announcement_text: (c as any).announcement_text ?? null,  // zzz668
      guidance_text: e.guidance_text ?? null,                    // zzz669
      guidance_raised: e.guidance_raised ?? null,
      guidance_lowered: e.guidance_lowered ?? null,
      has_concrete_guidance: e.has_concrete_guidance ?? null,
      // ─── zzz668 — FIELDS THE SCRAPER FETCHED AND THE GRADER NEVER SAW ───
      //
      // Enrichment has been returning all of these for months. The row builder
      // dropped every one, so they reached the card and could not influence a
      // single grade — the US engine uses its equivalents as tier ceilings.
      //
      // `vol_ratio_20d` is the one that stings: PEAD's volume leg has been the
      // hard-coded constant 50 because "the India feed does not carry a volume
      // ratio", and the feed has carried it all along. A quarter of that score
      // was a placeholder sitting next to the real number.
      vol_ratio_20d: e.vol_ratio_20d ?? null,
      rvol: e.rvol ?? null,
      exceptional_curr_cr: e.exceptional_curr_cr ?? null,
      exceptional_pct_pbt: e.exceptional_pct_pbt ?? null,
      pledged_pct: e.pledged_pct ?? null,
      int_coverage: e.int_coverage ?? null,
      // zzz665c — enrich has computed this all along and the row builder dropped
      // it, which is the only reason India's reaction ladder ran unscaled.
      close_30d: e.close_30d ?? null,
            source_url: c.filing_url,
            sales_curr_cr: e.sales_curr_cr, sales_prev_cr: e.sales_prev_cr, sales_yoy_pct: e.sales_yoy_pct,
            nii_curr_cr: e.nii_curr_cr ?? null, nii_prev_cr: e.nii_prev_cr ?? null, nii_yoy_pct: e.nii_yoy_pct ?? null,   // zzz1161
            pat_curr_cr: e.pat_curr_cr, pat_prev_cr: e.pat_prev_cr, pat_yoy_pct: e.pat_yoy_pct,
            eps_curr: e.eps_curr, eps_prev: e.eps_prev, eps_yoy_pct: e.eps_yoy_pct,
            newly_listed: e.newly_listed ?? undefined, num_quarters: e.num_quarters ?? null,  // zzz503
            quarters_sales: e.quarters_sales ?? null, quarters_eps: e.quarters_eps ?? null, quarters_pat: e.quarters_pat ?? null,  // zzz505/507
            op_profit_yoy_pct: e.op_profit_yoy_pct, opm_pct: e.opm_pct, opm_prev_pct: e.opm_prev_pct,
            pe: e.pe, current_price: e.current_price ?? c.price,
            gap_pct: e.gap_pct ?? c.gap_pct, d1_pct: e.d1_pct ?? c.d1_pct, move_pct: e.move_pct ?? c.move_pct,
            pct_from_52w_high: e.pct_from_52w_high ?? c.pct_from_52w_high,
            rs_rating: e.rs_rating ?? c.rs_rating, stage: e.stage ?? c.stage,
            trend_template_passes: e.trend_template_passes,
            ocf_annual_cr: e.ocf_annual_cr, pat_annual_cr: e.pat_annual_cr, ocf_to_pat_ratio: e.ocf_to_pat_ratio,
            cash_fy: e.cash_fy ?? null, basis_note: e.basis_note ?? null, basis_fixed: e.basis_fixed ?? null, cash_basis: e.cash_basis ?? null,   // zzz821
            industry: e.industry ?? null, broad_industry: e.broad_industry ?? null, broad_sector: e.broad_sector ?? null,
            period_ended: e.period_ended, latest_quarter_end_iso: e.latest_quarter_end_iso ?? _isoFromQuarterLabel(e.latest_quarter_label),  // zzz414
            announce_date_iso: e.announce_date_iso,
            financials_source: e.financials_source,
          };
          const g = gradeRow(row);
          // zzz815 — keep the filing timestamp across a partial refresh.
          if (g && (c as any).filing_time_iso) (g as any).filing_time_iso = (c as any).filing_time_iso;
          // PATCH 0359 — only count a card as "replaced" when enrich produced
          // a card with meaningful financial data (YoY %s present, not just
          // a raw sales_curr_cr). Previously gradeRow could return a card
          // with sales_curr_cr=N but YoY=null which counts as "updated" in
          // the message but renders identical to the preview card on screen.
          // The user sees "Updated 11/11" while staring at preview cards.
          const hasRealFinancials = !!g && (
            g.sales_yoy_pct != null || g.net_profit_yoy_pct != null || g.eps_yoy_pct != null ||
            // zzz411 — an absolute-financials card (Rev/PAT/EPS present, no YoY)
            // is a real, informative card, not a preview. Count it as updated so
            // Refresh stops falsely reporting "0/N updated" for these names.
            g.sales_curr_cr != null || g.pat_curr_cr != null || g.eps_curr != null
          );
          if (g && hasRealFinancials) {
            updatedCards.push(g);
            replacedTickers.add(c.ticker);
          } else {
            updatedCards.push(c);
          }
        }

        // Rebuild by_tier and re-sort
        const by_tier: Record<EarningsTier, ParsedEarning[]> = { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] };
        for (const g of updatedCards) by_tier[g.tier].push(g);
        for (const t of TIER_ORDER) by_tier[t].sort((a, b) => b.composite_score - a.composite_score);

        // PATCH 0192 — Return the exact tickers that were attempted but failed
        // (still missing financials after the refresh). Client uses this for
        // accurate error messages instead of relying on its potentially stale
        // local view.
        const failedTickers = needTickers.filter((t) => !replacedTickers.has(t));
        await fillCompanyNames(by_tier);   // zzz1149
        const payload = {
          ...existing,
          by_tier,
          candidates_total: updatedCards.length,
          generated_at: new Date().toISOString(),
          _cache: 'partial-refresh',
          _refresh: `${replacedTickers.size}/${needTickers.length} updated`,
          _attempted_tickers: needTickers,
          _failed_tickers: failedTickers,
          _updated_tickers: [...replacedTickers],
          // zzz879 — names held back in this pass join the day's pending list with their reason
          ...(heldInPartial.length ? { _dropped: [...((existing as any)?._dropped || []).filter((d: any) => !heldInPartial.some((h) => h.ticker === d?.ticker)), ...heldInPartial] } : {}),
        };
        // Write back with same TTL strategy
        const ttl = isPast ? 365 * 24 * 3600 : 5 * 60;
        // PATCH 1002 — guard final cache write too. If the new payload graded
    // ZERO tickers but a cached version had entries, preserve the cache.
    try {
      const _t = (payload as any).by_tier;
      const _gradedCount = (_t?.BLOCKBUSTER?.length || 0)
                         + (_t?.STRONG?.length || 0)
                         + (_t?.MIXED?.length || 0)
                         + (_t?.AVOID?.length || 0);
      let _skipWrite = false;
      if (_gradedCount === 0) {
        const _prior: any = await kvGet(cacheKey);
        if (_prior?.by_tier) {
          const _priorN = (_prior.by_tier.BLOCKBUSTER?.length || 0)
                        + (_prior.by_tier.STRONG?.length || 0)
                        + (_prior.by_tier.MIXED?.length || 0)
                        + (_prior.by_tier.AVOID?.length || 0);
          if (_priorN > 0 && !_everyNameExplained(payload)) {
            _skipWrite = true;
            console.log(`[graded] PATCH 1002: final write blocked — payload empty but cache has ${_priorN} entries`);
          }
        }
      }
      if (!_skipWrite) await kvSet(cacheKey, payload, ttl);
      // zzz877: new BLOCKBUSTER / STRONG cards go onto the server Conviction bench now, not at the next daily job
      if (!_skipWrite) { try { const { upsertServerBench } = await import('@/lib/server-bench-upsert'); await upsertServerBench(payload, date); } catch {} }
    } catch {}
        return NextResponse.json(payload, { headers: { 'Cache-Control': 's-maxage=300, stale-while-revalidate=900' } });  // PATCH 0818
      }
    } catch (e) {
      // Fall through to full-rebuild path
    }
  }

  // Fetch hub for the month
  const base = new URL(req.url);
  const month = date.slice(0, 7);
  // PATCH 0175 — when force=1, propagate to the hub so its in-memory cache also gets bypassed
  const hubUrl = `${base.protocol}//${base.host}/api/market/earnings?market=india&month=${month}${force ? '&force=1' : ''}`;
  // PATCH 0461 — hard 25s timeout on the hub fetch. Previously this could
  // hang for the full Vercel function lifetime (60s) and return a 504,
  // poisoning the client's retry loop. AbortController fires at 25s so
  // we still have a few seconds of budget left for KV write + response.
  // PATCH 0909 — Resilient hub fetch. Instead of returning hard 504/502 on
  // upstream failure, fall back through a tiered chain:
  //   1. Stale KV payload for this date (even past TTL — better than nothing)
  //   2. Live-NSE today-live filings (skip hub entirely)
  //   3. 200 + empty payload with `_stale` reason flag (client renders empty
  //      state cleanly without a hard error toast)
  // User report: "/api/v1/earnings/graded returning 502" cascaded into "few
  // companies in graded tiers" because client retry loop saw the error and
  // didn't bother trying again.
  let hubRes: Response | null = null;
  let hubFailReason: string | null = null;
  // PATCH 0982 — Railway self-fetch loopback fallback.
  // On Railway, `fetch(<public-URL of self>)` from inside the container
  // fails immediately with `fetch failed` because the edge layer rejects
  // the self-loop. We retry the same path via 127.0.0.1:PORT loopback.
  // No-op on Vercel (different runtime, public self-fetch works there).
  const _doHubFetch = async (url: string): Promise<Response> => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25_000);
    try {
      return await fetch(url, { cache: 'no-store', signal: ctl.signal });
    } finally {
      clearTimeout(timer);
    }
  };
  // zzz411b — same root cause as _doEnrichSelfFetch: on Railway the container
  // often cannot reach its own PUBLIC URL (edge rejects self-loops with a
  // non-OK response OR a throw). The old code only fell back to loopback on
  // THROW, so a non-OK public response left hubRes=!ok → fallback chain →
  // "0 graded / sources have no Q-data" even when the hub was healthy.
  // On a long-running node server (PORT set, not Vercel), go LOOPBACK-FIRST.
  const _hubPort = process.env.PORT;
  const _hubLoop = (_hubPort && /^https?:\/\/[^/]+\//.test(hubUrl))
    ? hubUrl.replace(/^https?:\/\/[^/]+/, `http://127.0.0.1:${_hubPort}`)
    : null;
  const _hubOnRailway = !!_hubLoop && !process.env.VERCEL;
  if (!cover && _hubOnRailway) {
    try {
      const rl = await _doHubFetch(_hubLoop!);
      if (rl.ok) hubRes = rl;
      else console.log(`[graded] hub loopback returned ${rl.status}, falling back to public URL`);
    } catch (e: any) {
      console.log(`[graded] hub loopback failed (${e?.message}), falling back to public URL`);
    }
  }
  if (!cover && !hubRes) {
    try {
      hubRes = await _doHubFetch(hubUrl);
    } catch (e: any) {
      const firstFail = e?.name === 'AbortError' ? 'hub_timeout_25s' : `hub_throw_${e?.message || 'unknown'}`;
      if (_hubLoop && !_hubOnRailway) {
        // Vercel-side throw → try loopback once (legacy path).
        try {
          hubRes = await _doHubFetch(_hubLoop);
          console.log(`[graded] hub public-URL failed (${firstFail}), recovered via loopback`);
        } catch (e2: any) {
          hubFailReason = `${firstFail},loopback_also_failed_${e2?.message || 'unknown'}`;
          hubRes = null;
        }
      } else {
        hubFailReason = firstFail;
        hubRes = null;
      }
    }
  }
  if (hubRes && !hubRes.ok) {
    hubFailReason = `hub_http_${hubRes.status}`;
  }
  const hubOk = hubRes && hubRes.ok;
  let hub: any = null;
  if (hubOk) {
    try {
      hub = await hubRes!.json();
    } catch (e: any) {
      hubFailReason = `hub_parse_${e?.message || 'unknown'}`;
      hub = null;
    }
  }
  if (cover) hub = { results: coverRows };
  if (!hub) {
    // Fallback chain — hub failed for some reason. Try not to hard-error.
    console.warn(`[graded] ${date}: hub fetch failed (${hubFailReason}), attempting fallback chain`);
    // Tier 1: stale KV payload (allow any cache hit even if force=1 came in)
    if (isRedisAvailable()) {
      try {
        const staleCached = await kvGet(cacheKey);
        if (staleCached) {
          console.log(`[graded] ${date}: served stale KV cache (hub down: ${hubFailReason})`);
          return NextResponse.json(
            { ...staleCached, _cache: 'stale-fallback', _hub_fail: hubFailReason },
            { headers: { 'Cache-Control': 'no-store' } }
          );
        }
      } catch {}
    }
    // Tier 2: live-NSE only path — skip hub entirely. We synthesize a tiny
    // hub stub so the rest of the pipeline can run on just live NSE filings.
    hub = { results: [] };
  }
  // PATCH zzz101 — DROP the quality !== 'Upcoming' filter so hub Upcoming
  // entries (like VIKASLIFE on 2026-06-24) flow through gradeRow.
  let dayList: any[] = (hub?.results || []).filter((r: any) => r.resultDate === date);

  // PATCH zzz102 — REMOVED manual override list. User confirmed those tickers
  // weren't actual Q4 filers — they were stale screener-data ghosts that
  // happened to share "Outcome of Board Meeting" subjects. The true real
  // Q4 filing on 2026-06-24 was ONLY VIKASLIFE, which is correctly listed
  // on the EarningsPulse hub. Hub-corroboration is the right signal.

  // PATCH zzz96 — Build set of tickers the hub knows about for the WHOLE month.
  // The hub is the authoritative aggregator of filings, including "Upcoming"
  // entries from EarningsPulse forecast. Used downstream in dropGhosts to
  // drop today-live items that have NO corroboration anywhere in the hub —
  // those are bare "Outcome of Board Meeting" filings about dividends, AGMs,
  // share allotments, etc. — NOT Q4 results.
  const _monthlyHubTickers = new Set<string>();
  for (const r of (hub?.results || [])) {
    if (r?.ticker) _monthlyHubTickers.add(String(r.ticker).toUpperCase());
  }

  // PATCH 0363 / PATCH 0497 — Augment with live NSE corp-announcements.
  //
  // Original (0363): only fired for today + yesterday, on the theory that
  // older dates already settled in the hub aggregator.
  //
  // 0497 rewrite: the hub aggregator routinely misses Fri/Sat/Sun/Mon filings
  // (Indian companies DO file on weekends — board meetings can be Sat or Sun).
  // User pasted EarningsPulse showing 47 candidates for Fri 15 May while we
  // showed 0 with stale Apr 30 as "latest". Root cause: hub never picked
  // those up, and the live-NSE fallback refused to fire for any date >1d old.
  //
  // New rule: fire live-NSE augmentation for ANY past date within last 14
  // calendar days. NSE corp-announcements is the authoritative filing feed,
  // and 14d covers the worst-case "I'm browsing last week's filings on
  // Tuesday" window. Also fire when dayList is sparse (<10 items) even if
  // the hub is populated — the hub often returns Confirmed entries from
  // board-meeting forecasts but misses the actual filings.
  const dateAgeDays = Math.max(0, Math.floor((new Date(todayIso).getTime() - new Date(date).getTime()) / 86_400_000));
  const isHubSparse = dayList.length < 10;
  const shouldLiveAugment = !cover && dateAgeDays <= 14;  // zzz425 — fire for ALL recent dates, not just sparse ones: the hub misses recent real filers (IPOs like RUBICON) even when the day is otherwise populated
  if (shouldLiveAugment) {
    try {
      const liveUrl = `${base.protocol}//${base.host}/api/v1/earnings/today-live?date=${date}${force ? '&force=1' : ''}`;
      // PATCH zzz94 — Railway edge blocks public self-loops; use loopback on failure
      const _doLiveFetch = async (u: string) => fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      let liveRes: Response;
      try {
        liveRes = await _doLiveFetch(liveUrl);
      } catch (e: any) {
        const port = process.env.PORT;
        if (port) {
          const loopUrl = liveUrl.replace(/^https?:\/\/[^/]+/, `http://127.0.0.1:${port}`);
          console.log(`[graded] zzz94 today-live public fetch failed, retrying loopback: ${loopUrl}`);
          liveRes = await _doLiveFetch(loopUrl);
        } else { throw e; }
      }
      if (liveRes.ok) {
        const live: any = await liveRes.json();
        const liveFilings: any[] = Array.isArray(live?.filings) ? live.filings : [];
        const existingTickers = new Set<string>(dayList.map((r: any) => String(r.ticker || '').toUpperCase()));
        let addedFromLive = 0, confirmedFromLive = 0;
        for (const f of liveFilings) {
          const sym = String(f.symbol || '').toUpperCase();
          if (!sym) continue;
          if (existingTickers.has(sym)) {
            // zzz1068 — the hub lists this company from its BOARD MEETING ('Upcoming'); the exchange
            // feed now shows the results filing itself. Before, the live filing was skipped because the
            // ticker was already on the list, so a filed company stayed "board meeting only — results not
            // out yet" until Screener.in added the quarter (KROSS, ICICIBANK, PSB … 17 Oct 2026).
            const hit = upgradeToConfirmedByLiveFiling(dayList, sym, f);
            if (hit) confirmedFromLive++;
            continue;
          }
          dayList.push({
            ticker: sym,
            company: f.company || sym,
            resultDate: date,
            quarter: (typeof f.quarter_label === 'string' && f.quarter_label) || deriveQuarterLabel(date),  // zzz1068 — the quarter the filing names; zzz379 — else from the filing date
            ...(typeof f.quarter_label === 'string' && f.quarter_label ? { quarter_explicit: true } : {}),
            filing_confirmed: 'exchange-filing',
            sector: null,
            marketCap: null,
            quality: 'Confirmed',  // it's a real NSE filing, not a board-meeting forecast
            source_url: f.attachment_url || `https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=${encodeURIComponent(sym)}`,
            filing_iso: f.filing_iso,
            // zzz668 — the announcement's own subject line. The grader has
            // scanned six text fields for guidance signals since it was
            // written and NOTHING has ever populated any of them, so
            // `positiveGuidance` was permanently false and Blockbuster Path A's
            // guidance alternative was unreachable. This is the one real text
            // the pipeline already holds. Expect a LOW yield — a subject line
            // is usually "Outcome of Board Meeting", not a narrative — but a
            // field that is sometimes true beats one that cannot be.
            announcement_text: f.subject || null,
            __source: 'nse-live',
          });
          existingTickers.add(sym);
          addedFromLive++;
        }
        console.log(`[graded] ${date} (age=${dateAgeDays}d, sparse=${isHubSparse}): ${confirmedFromLive} scheduled names confirmed filed by the exchange feed; augmented dayList with ${addedFromLive} live NSE filings (hub had ${dayList.length - addedFromLive}, live total ${liveFilings.length})`);
      }
    } catch (err) {
      console.warn(`[graded] today-live fetch failed for ${date}:`, (err as Error).message);
    }
  }

  // PATCH zzz64 — Calendar fallback seed. When the hub returns 0 candidates
  // for a date, the calendar endpoint may still know about real filings via
  // its cron+worker fallback chain (mc-scraper Worker, NSE auto-keys). Pull
  // from there and seed dayList. This bridges the gap where the hub aggregator
  // hasn't yet picked up filings the Worker already has.
  //
  // NB: Railway's edge layer rejects self-loops on the public URL, so we use
  // the same loopback-on-failure pattern as _doEnrichSelfFetch.
  if (dayList.length === 0) {
    try {
      const calUrlPublic = `${base.protocol}//${base.host}/api/v1/earnings/calendar?date=${date}`;
      const _calFetch = async (u: string) => fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      let calRes: Response | null = null;
      try {
        calRes = await _calFetch(calUrlPublic);
      } catch (err: any) {
        const port = process.env.PORT;
        if (port) {
          const loop = calUrlPublic.replace(/^https?:\/\/[^/]+/, `http://127.0.0.1:${port}`);
          console.log(`[graded] calendar public fetch failed (${err?.message}), retrying via loopback`);
          calRes = await _calFetch(loop);
        } else {
          throw err;
        }
      }
      if (calRes && calRes.ok) {
        const cal: any = await calRes.json();
        const calItems: any[] = Array.isArray(cal?.items) ? cal.items : [];
        const existingTickers = new Set<string>(dayList.map((r: any) => String(r.ticker || '').toUpperCase()));
        let addedFromCal = 0;
        for (const it of calItems) {
          const sym = String(it.symbol || '').toUpperCase();
          if (!sym || existingTickers.has(sym)) continue;
          // zzz72 — defense-in-depth: never grade Clarification announcements
          if (it.period_type === 'Clarification') continue;
          dayList.push({
            ticker: sym,
            company: it.company || sym,
            resultDate: date,
            quarter: deriveQuarterLabel(date),  // zzz379
            sector: null,
            marketCap: null,
            quality: 'Confirmed',
            source_url: it.source_url || it.attachment || `https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=${encodeURIComponent(sym)}`,
            filing_iso: it.filing_dt_iso || null,
            __source: 'calendar-fallback',
          });
          existingTickers.add(sym);
          addedFromCal++;
        }
        if (addedFromCal > 0) {
          console.log(`[graded] ${date}: PATCH zzz64 — seeded ${addedFromCal} candidates from calendar fallback (source=${cal?.source})`);
        }
      }
    } catch (err) {
      console.warn(`[graded] calendar fallback fetch failed for ${date}:`, (err as Error).message);
    }
  }

  // PATCH 0497 — 2nd-pass live-NSE attempt with force=1 if first pass
  // returned empty (NSE may have been transiently blocked). Only for recent
  // past dates where we expect filings to exist.
  if (dateAgeDays > 0 && dateAgeDays <= 14 && dayList.length === 0) {
    try {
      const retryUrl = `${base.protocol}//${base.host}/api/v1/earnings/today-live?date=${date}&force=1`;
      // PATCH zzz94 — Railway edge blocks public self-loops; use loopback on failure
      const _doRetryFetch = async (u: string) => fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      let retryRes: Response;
      try {
        retryRes = await _doRetryFetch(retryUrl);
      } catch (e: any) {
        const port = process.env.PORT;
        if (port) {
          const loopUrl = retryUrl.replace(/^https?:\/\/[^/]+/, `http://127.0.0.1:${port}`);
          console.log(`[graded] zzz94 today-live retry public fetch failed, retrying loopback: ${loopUrl}`);
          retryRes = await _doRetryFetch(loopUrl);
        } else { throw e; }
      }
      if (retryRes.ok) {
        const retry: any = await retryRes.json();
        const filings: any[] = Array.isArray(retry?.filings) ? retry.filings : [];
        let addedFromRetry = 0;
        const existingTickers = new Set<string>(dayList.map((r: any) => String(r.ticker || '').toUpperCase()));
        for (const f of filings) {
          const sym = String(f.symbol || '').toUpperCase();
          if (!sym || existingTickers.has(sym)) continue;
          dayList.push({
            ticker: sym,
            company: f.company || sym,
            resultDate: date,
            quarter: deriveQuarterLabel(date),  // zzz379
            sector: null,
            marketCap: null,
            quality: 'Confirmed',
            source_url: f.attachment_url || `https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=${encodeURIComponent(sym)}`,
            filing_iso: f.filing_iso,
            __source: 'nse-live-retry',
          });
          existingTickers.add(sym);
          addedFromRetry++;
        }
        console.log(`[graded] ${date}: 2nd-pass live-NSE retry added ${addedFromRetry} filings`);
      }
    } catch (err) {
      console.warn(`[graded] live-NSE retry failed for ${date}:`, (err as Error).message);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // A REBUILD MUST NOT FORGET A COMPANY A PREVIOUS GRADE FOUND.     (zzz800)
  //
  // The live-NSE/BSE augmentation above only runs for the last 14 days. A
  // company that reached this date ONLY through it — typically a recent
  // listing (INDOMIM-class) that the month hub never picked up because it has
  // no board-meeting row and no NSE financial-results-API row — was graded
  // once, cached, and then silently vanished the next time the date was
  // rebuilt: a force refresh, an auto-heal, or an engine-version bump (which
  // re-grades EVERY date). Nothing reported the loss.
  //
  // So the tickers of the newest existing grade for this date (current or
  // legacy namespace) are unioned back in. They still pass through
  // dropGhosts (as `prior-grade`) and every freshness guard below, so a name
  // later rules would reject is still rejected — it is simply no longer
  // dropped for the accident of which feed happened to answer on the day.
  // zzz877b — the previous grade's cards that carried real numbers, by ticker. If this pass gets NO data at all for one of them (a flaky
  // Screener / relay read), the earlier card is kept instead of being dropped: a fetch failure is not evidence (MYSPAPE / PANCM, 29 Sep).
  const priorCardsBy = new Map<string, any>();
  if (!cover && isRedisAvailable()) {
    try {
      const existingTickers = new Set<string>(dayList.map((r: any) => String(r.ticker || '').toUpperCase()));
      let addedFromPrior = 0;
      for (const k of gradedKeyCandidates(date)) {
        const prior: any = await kvGet<any>(k);
        const rows: any[] = prior?.by_tier
          ? (Object.values(prior.by_tier) as any[][]).flatMap((v) => (Array.isArray(v) ? v : []))
          : [];
        // zzz1471 — a day the coverage check has sorted out is the last word: an older engine's copy still holds the cards that were moved to
        // their own day (Sunday 18 Oct 2026 came back with 504 results of other days when it was opened)
        if (prior?.coverage_at && rows.length === 0) break;
        if (rows.length === 0) continue;
        for (const c of rows) {
          const sym0 = String(c?.ticker || '').toUpperCase();
          if (sym0 && (c.sales_yoy_pct != null || c.net_profit_yoy_pct != null || c.eps_yoy_pct != null || c.sales_curr_cr != null || c.pat_curr_cr != null)) priorCardsBy.set(sym0, c);
        }
        for (const c of rows) {
          const sym = String(c?.ticker || '').toUpperCase();
          if (!sym || existingTickers.has(sym)) continue;
          dayList.push({
            ticker: sym,
            company: c.company || sym,
            resultDate: date,
            quarter: checkQuarterLabel(c.quarter, date).label || deriveQuarterLabel(date),  // zzz820
            sector: c.sector || null,
            marketCap: null,
            quality: 'Confirmed',
            source_url: c.filing_url || `https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=${encodeURIComponent(sym)}`,
            ...(c.filing_time_iso ? { filing_iso: c.filing_time_iso } : {}),   // zzz1450 — the exchange's own time stays with the card
            __source: 'prior-grade',
          });
          existingTickers.add(sym);
          addedFromPrior++;
        }
        break;  // the newest namespace that has rows is the one to trust
      }
      if (addedFromPrior > 0) console.log(`[graded] ${date}: re-seeded ${addedFromPrior} tickers from the previous grade (not in hub/live this pass)`);
    } catch { /* best effort — never block a rebuild */ }
  }

  if (dayList.length === 0) {
    const empty: any = {
      filing_date: date,
      candidates_total: 0,
      raw_items_total: 0,
      by_tier: { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] },
      generated_at: new Date().toISOString(),
      sources_polled: 1,
    };
    // PATCH 0909 — tag the empty payload with the hub failure reason so the
    // client can show "upstream degraded — retry shortly" instead of a silent
    // empty state. Only cache the empty when hub was actually OK (don't
    // poison KV with a false-negative).
    if (hubFailReason) {
      empty._hub_fail = hubFailReason;
    } else if (isPast && isRedisAvailable()) {
      // PATCH 1002 — don't blow away a good cached payload with empty.
      // Read existing; if it has entries, keep it (no kvSet).
      let existingHasData = false;
      try {
        const prior: any = await kvGet(cacheKey);
        if (prior && prior.by_tier) {
          const n = (prior.by_tier.BLOCKBUSTER?.length || 0)
                  + (prior.by_tier.STRONG?.length || 0)
                  + (prior.by_tier.MIXED?.length || 0)
                  + (prior.by_tier.AVOID?.length || 0);
          existingHasData = n > 0;
        }
      } catch {}
      // ═══ AN HOUR IS RIGHT FOR TODAY AND WRONG FOR LAST WEEK  (zzz647) ═══
      //
      // PATCH 1002 cut this to one hour so a day that looked empty only
      // because the filings had not propagated would re-resolve quickly. That
      // is correct for a session still settling — and badly wrong once it has
      // settled, because after the hour expires the day reverts to having NO
      // CACHE AT ALL, and every cache_only reader is told `pending: true`
      // for ever. The AI Research Desk reads exactly that way, so 2026-09-09
      // — a session on which no Indian company filed anything, a completed and
      // entirely ordinary fact — showed on the page as "1 session not graded
      // yet", permanently, alongside a genuinely ungraded today.
      //
      // "Nothing was filed" and "we have not looked yet" are opposite
      // statements and the page can only tell them apart if the first one is
      // actually stored. So the TTL now follows the age of the SESSION rather
      // than being one number for all of them: a few days of settling time at
      // an hour, and after that the empty is a fact and is kept like one. A
      // force rebuild still overrides it at any time.
      const SETTLE_DAYS = 4;
      const ageDays = Math.floor((Date.now() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
      const emptyTtl = ageDays > SETTLE_DAYS ? 180 * 24 * 3600 : 3600;
      if (!existingHasData) {
        try { await kvSet(cacheKey, empty, emptyTtl); } catch {}
      } else {
        console.log(`[graded] PATCH 1002: kept existing non-empty cache for ${date}, skipped empty overwrite`);
      }
    }
    return NextResponse.json(empty, { headers: { 'Cache-Control': hubFailReason ? 'no-store' : 's-maxage=300, stale-while-revalidate=900' } });
  }

  // Fetch enrichment for all tickers (chunk to 40 per request)
  const symbols: string[] = dayList.map((r: any) => r.ticker);

  // PATCH 1021 — revert Patch 1014's blanket nocache=1 on the MAIN path.
  // 1014 forced an uncached full enrichment (worker+NSE+Screener+bhavcopy) for
  // EVERY ticker, so a 100-ticker date blew past the 45s client timeout.
  // The original 1014 problem (stale empty entries) is already handled by
  // Patch 1002 (enrich never caches empty/null payloads) + the v6 cache bump
  // (1013) + gradeRow now emitting opm (1015). So we can safely use the enrich
  // KV cache here for speed. The refreshMissing path (line ~601) keeps
  // nocache=1 for targeted, user-triggered re-fetches.
  // zzz826 — RE-CHECK = RE-FETCH. The prewarm re-check (force=1&refetch=1)
  // exists to replace figures that were wrong or incomplete when stored: growth
  // against an unverified year-ago quarter, cash from an older rule. Reading
  // the enrichment cache would re-serve the same figures, so those tickers
  // (and only those — the day's others keep the cache) are fetched with the
  // cache bypassed, in the same chunk size and route limits as refreshMissing.
  const refetchSet = new Set<string>(cover ? symbols : []);
  const recheck = force && searchParams.get('refetch') === '1';
  // An exchange filing may arrive after the meeting preview cached the
  // previous quarter. Do not wait for that enrichment to expire. Existing
  // populated cards stay cached and the normal 24-name cap still applies.
  if (recheck) for (const row of dayList) {
    if (row.filing_confirmed !== 'exchange-filing') continue;
    const prior = priorCardsBy.get(String(row.ticker).toUpperCase());
    const want = endOfLabel(row.quarter);
    if (!prior || (want && endOfLabel(prior.quarter) !== want)) refetchSet.add(row.ticker);
  }
  // zzz1146 — a company whose results are FILED but whose figures were not out yet when the day was last built ("filed — figures being
  // read": Bajaj Finance, Hindustan Zinc, LTTS on 19 Oct, Screener still on the June quarter) is fetched again with the cache bypassed
  // on EVERY rebuild of the day, so the next figure source (NSE filing, worker, Yahoo, results PDF) is tried instead of re-reading the
  // cached June figures until tomorrow.
  if (isRedisAvailable()) {
    try {
      for (const k of gradedKeyCandidates(date)) {
        const prior: any = await kvGet<any>(k);
        if (!prior?.by_tier) continue;
        if (recheck) for (const t of refetchTickers(prior)) if (symbols.includes(t)) refetchSet.add(t);
        for (const t of filedAwaitingFigures(prior)) if (symbols.includes(t)) refetchSet.add(t);
        break;
      }
    } catch { /* best effort */ }
  }
  // At most REFETCH_MAX per rebuild, in the refreshMissing pacing (serial
  // batches of 8, a pause between) so Screener is not burst; the rest stay
  // flagged and are taken by the next re-check.
  const REFETCH_MAX = 24, REFETCH_CHUNK = 8;
  const freshSyms = symbols.filter((s) => refetchSet.has(s)).slice(0, REFETCH_MAX);
  const cachedSyms = symbols.filter((s) => !freshSyms.includes(s));
  const _enrichUrl = (syms: string[], nocache: boolean) =>
    `${base.protocol}//${base.host}/api/v1/earnings/enrich?symbols=${syms.map(encodeURIComponent).join(',')}&filed=${date}${nocache ? '&nocache=1' : ''}`;
  const _enrichCall = (syms: string[], nocache: boolean): Promise<any> =>
    _doEnrichSelfFetch(_enrichUrl(syms, nocache), { cache: 'no-store' })
      .then((r: Response) => r.ok ? r.json() : { data: {} })
      .catch(() => ({ data: {} }));
  const cachedChunks: string[][] = [];
  for (let i = 0; i < cachedSyms.length; i += 40) cachedChunks.push(cachedSyms.slice(i, i + 40));
  const enrichResponses: any[] = await Promise.all(cachedChunks.map((chunk) => _enrichCall(chunk, false)));
  const enrich: Record<string, any> = {};
  for (const r of enrichResponses) Object.assign(enrich, r.data || {});
  if (freshSyms.length) {
    const fresh: Record<string, any> = {};
    for (let i = 0; i < freshSyms.length; i += REFETCH_CHUNK) {
      const r = await _enrichCall(freshSyms.slice(i, i + REFETCH_CHUNK), true);
      Object.assign(fresh, r?.data || {});
      if (i + REFETCH_CHUNK < freshSyms.length) await new Promise((res) => setTimeout(res, 1000));
    }
    const hasFin = (e: any) => e && (e.sales_curr_cr != null || e.pat_curr_cr != null || e.eps_curr != null);
    Object.assign(enrich, fresh);
    // A re-fetch that came back empty must not cost the card its figures:
    // those tickers fall back to the ordinary (cached) enrichment.
    const missed = freshSyms.filter((t) => !hasFin(fresh[t]));
    if (missed.length) {
      const r = await _enrichCall(missed, false);
      for (const [k, v] of Object.entries(r?.data || {})) if (hasFin(v) || !enrich[k]) enrich[k] = v;
    }
  }

  // zzz1441 — parent-only figures are replaced by the group's when the stored company page has the quarter; when only the year-ago
  // quarter shows the mismatch the card keeps its figures, says so and is not graded above MIXED (lib/india-basis)
  try {
    const refs = await groupRefs(symbols);
    for (const t of symbols) {
      const e = enrich[t]; const ref = refs.get(String(t).toUpperCase()); if (!e || !ref) continue;
      const fixed = withGroupFigures(e, ref);
      if (fixed) enrich[t] = fixed;
      else if (basisVerdict(e, ref) === 'YEAR_AGO_DIFFERENT') enrich[t] = { ...e, basis_note: PARENT_ONLY_NOTE };
    }
    // zzz1450 — second source: the page the stock screener already stored has the quarter when the live read does not
    if (cover) for (const m of dayList) {
      const want = endOfLabel(m.quarter); const e = enrich[m.ticker] || {}; if (!want) continue;
      const have = e.latest_quarter_end_iso ? String(e.latest_quarter_end_iso).slice(0, 10) : _isoFromQuarterLabel(e.latest_quarter_label);
      if (have && have >= want && (e.sales_curr_cr != null || e.pat_curr_cr != null)) continue;
      const f = storedFigures(e, refs.get(String(m.ticker).toUpperCase()), want); if (f) enrich[m.ticker] = f;
    }
  } catch { /* the figures stay as read */ }

  // Join + grade
  // PATCH 0403 — Defensive guard against today-live ghost-filings.
  // If a ticker came from today-live ONLY (not hub) AND enrich can't
  // verify the quarter-end matches the filing_date within 75 days, drop
  // it. Symptom we're fixing: today-live's regex used to match
  // "Reply to Clarification- Financial results" subjects, dragging in
  // companies that hadn't actually filed Q4 — Screener served their
  // historic latest-quarter data, gradeRow happily produced a
  // BLOCKBUSTER card attributed to the wrong date. Even with the
  // today-live regex tightened in this patch, this guard provides
  // belt-and-suspenders so a future regex regression can't silently
  // resurrect the bug.
  const dropGhosts = (m: any, e: any): boolean => {
    if (m.__source !== 'nse-live' && m.__source !== 'nse-live-retry' && m.__source !== 'nse-announcements' && m.__source !== 'prior-grade') return false;

    // PATCH zzz102 — STRICT hub-corroboration guard.
    // The user verified that bare "Outcome of Board Meeting" filings from
    // today-live are unreliable: routine BMs about dividends, AGMs, share
    // allotments share the same metadata as real Q4 filings. The only
    // reliable signal is the EarningsPulse hub. If the hub has NO record
    // of this ticker anywhere this month AND there's no announce_date
    // corroboration from enrich, drop.
    const tickerUpper = String(m.ticker || '').toUpperCase();
    const hubKnowsTicker = _monthlyHubTickers.has(tickerUpper);
    // zzz425 — a FRESH quarter-end matching the filing window is strong evidence
    // of a REAL result. Recent IPOs (RUBICON etc.) aren't in the EarningsPulse hub
    // and often lack an announce_date, yet have valid Screener quarter data. Check
    // that BEFORE the strict hub+announce drop so we don't discard them. Ghost
    // "Outcome of Board Meeting" filings fail this — Screener serves their STALE
    // prior quarter (daysSince > 95) — so they still get dropped just below.
    if (e.latest_quarter_end_iso) {
      const _q = new Date(e.latest_quarter_end_iso).getTime();
      const _f = new Date(m.resultDate).getTime();
      const _ds = (_f - _q) / 86_400_000;
      if (_ds >= 0 && _ds <= 95) return false;
    }
    if (!hubKnowsTicker && !e.announce_date_iso) {
      return true;  // not on hub + no announce date + no fresh quarter = noise
    }

    // Has announce_date and matches → OK
    if (e.announce_date_iso) {
      const d = new Date(e.announce_date_iso).getTime();
      const f = new Date(m.resultDate).getTime();
      if (Math.abs(d - f) <= 3 * 86_400_000) return false;
    }
    // Quarter-end within 95 days of filing → OK
    // PATCH zzz95 — bumped from 75 to 95 days. Small caps routinely file
    // Q4 results late: VIKASLIFE filed Q4 Mar-2026 on 24-Jun-2026 = 85 days,
    // got dropped by the 75-day cap even though it's a legitimate filing.
    // SEBI deadline is 60 days but extensions push small caps to 90+ days.
    if (e.latest_quarter_end_iso) {
      const q = new Date(e.latest_quarter_end_iso).getTime();
      const f = new Date(m.resultDate).getTime();
      const daysSince = (f - q) / 86_400_000;
      if (daysSince >= 0 && daysSince <= 95) return false;
    }
    // PATCH 0511 — When BOTH announce_date AND quarter_end are missing
    // from enrich (Screener Cloudflare-blocked us, or Yahoo had no Q-data),
    // we have no signal to verify against. In that case TRUST the live
    // filing instead of dropping it. Previously this branch dropped any
    // weekend BSE filing whose enrich came back empty — which is exactly
    // the Sat/Sun pattern the user keeps reporting.
    //
    // The live-NSE/BSE source itself is a strong signal (we already
    // applied SUBJECT_BLOCKLIST + RESULT_PATTERNS + category metadata
    // in today-live before getting here). If both verification paths
    // are missing, accept the filing as-is — it'll render as a preview
    // card with the company name and source URL, which is far better
    // than disappearing entirely.
    if (!e.announce_date_iso && !e.latest_quarter_end_iso) return false;
    // We have SOME enrich data but it doesn't match — likely a real
    // ghost-filing or a wrong-period attribution. Drop.
    return true;
  };
  const graded: ParsedEarning[] = [];
  const otherDayCards: any[] = [];   // zzz1158
  // zzz878 — one card per company per quarter: if the same ticker + quarter was already graded on one of the previous 7 days, that
  // earlier day keeps it and this day lists it as "already shown" (MOLBIO 5 & 8 Sep, LUMINO 21 & 22 Sep, HTEL, SKYWAYS … appeared twice:
  // once on the board-meeting day, once on the filing day).
  // zzz1264 — every session of the last 100 days (was the previous 7: AEQUS, graded 27 Oct, was a new card again on 11 Nov),
  // read through the shared graded-session reader. Only an earlier card WITH figures keeps the quarter.
  const shownEarlier = new Map<string, string>();
  if (!cover && isRedisAvailable()) {
    try { for (const [k, d] of (await shownEarlierIndex(date)).withFigures) shownEarlier.set(k, d); } catch { /* best effort */ }
  }
  // zzz800 — every candidate that does not become a card is recorded with the
  // reason, and travels in the payload. "Why is X missing?" is answered by the
  // response itself instead of by re-deriving five guards by hand.
  const dropped: Array<{ ticker: string; reason: string; source?: string }> = [];
  const _rpQueue: Array<{ ticker: string; filed: string; want: string; label: string | null; url: string | null; added_at: string }> = [];   // zzz879
  const _rpAdd = (m: any, want: string | null) => { const f = String(m?.resultDate || '').slice(0, 10); if (want && /^\d{4}-\d{2}-\d{2}$/.test(f) && want < f) _rpQueue.push({ ticker: String(m.ticker || '').toUpperCase(), filed: f, want, label: m.quarter || null, url: m.source_url || null, added_at: new Date().toISOString() }); };
  for (const m of dayList) {
    const e = enrich[m.ticker] || {};
    if (cover) {
      const want = endOfLabel(m.quarter); const have = e.latest_quarter_end_iso ? String(e.latest_quarter_end_iso).slice(0, 10) : _isoFromQuarterLabel(e.latest_quarter_label);
      if (!want || !have || (e.sales_curr_cr == null && e.pat_curr_cr == null)) { dropped.push({ ticker: m.ticker, reason: 'no figures from any source yet', source: m.__source }); continue; }
      e.announce_date_iso = null;                                   // the day was settled by the coverage check
      m.quarter = halfYearLabel(e.quarters_dates) || (have > want ? _labelOfQuarterEnd(have) : m.quarter);
    }
    // zzz800 — a ticker re-seeded from a previous grade whose enrichment came
    // back EMPTY this pass (Screener rate-limit) has no evidence either way;
    // it was confirmed once, so keep it rather than let a transient miss
    // delete it.
    {
      const _noData = !e.latest_quarter_end_iso && !e.latest_quarter_label && e.sales_curr_cr == null && e.pat_curr_cr == null && e.sales_yoy_pct == null && e.pat_yoy_pct == null;
      const _prior = priorCardsBy.get(String(m.ticker || '').toUpperCase());
      // zzz1450 — a card is never replaced by an OLDER quarter: a stale read (screener.in back on June) is not evidence that the September
      // results are gone. This is how POWERGRID, KEC and NATIONALUM lost their cards.
      const _pe = _prior?.grade_input?.latest_quarter_end_iso ? String(_prior.grade_input.latest_quarter_end_iso).slice(0, 10) : null;
      const _ne = e.latest_quarter_end_iso ? String(e.latest_quarter_end_iso).slice(0, 10) : _isoFromQuarterLabel(e.latest_quarter_label);
      const _staleRead = !!_pe && !!_ne && _ne < _pe && _pe < date && endOfLabel(_prior.quarter) === _pe;
      // a company listed after the quarter ended may file it up to 240 days later: its card, put here by the coverage check, stays
      const _lateListing = !!_prior?.covered_at && !!_pe && Date.parse(date) - Date.parse(_pe) > 100 * 86_400_000;
      if ((_noData || _staleRead || _lateListing) && _prior) { graded.push({ ..._prior, _kept_from_prior: true } as any); console.log(`[graded] ${date}: kept the previous card for ${m.ticker} (no data this pass)`); continue; }
    }
    const _priorNoEvidence = m.__source === 'prior-grade' && !e.announce_date_iso && !e.latest_quarter_end_iso;
    if (!_priorNoEvidence && dropGhosts(m, e)) {
      console.log(`[graded] ${date}: dropping ghost-filing ${m.ticker} (no announce_date and quarter_end too far)`);
      dropped.push({ ticker: m.ticker, reason: 'ghost-filing guard: not on hub, no announce date, Screener quarter not fresh', source: m.__source });
      continue;
    }
    // PATCH zzz102 — Freshness guard. If screener's latest_quarter_end_iso
    // is more than 100 days before the filing_date, the company hasn't yet
    // filed Q4 — screener is serving the prior quarter (Q3 Dec data).
    // Catches hub-confirmed Upcoming tickers like GENCON (2025-12-31 ÷
    // 2026-06-25 = 176 days) that haven't actually filed Q4 yet.
    {
      const _older = _olderThanScheduledQuarter(m.quarter, m.resultDate, e);
      if (_older) {
        // zzz878 — hold back when the meeting text named the quarter, when the older quarter's results were already graded on an earlier
        // day (GLCL: June numbers on 30 Sep, again under a Q2 meeting on 5 Oct), or when the day has only a SCHEDULED meeting (no filing
        // confirmed: STEAMHOUSE / LCCPROJECT 5 Oct). A CONFIRMED filing whose Screener quarter is older is a late filing of that quarter
        // (a new listing files the quarter before its listing late: MPIMANIPAL, PRANAV 1 Oct): graded, labelled with the real quarter.
        const _scrLabel = _labelOfQuarterEnd(e?.latest_quarter_end_iso);
        const _alreadyGraded = !!_scrLabel && shownEarlier.has(`${String(m.ticker || '').toUpperCase()}|${_scrLabel.toUpperCase()}`);
        // a board meeting with NO confirmed filing (hub 'Upcoming') whose Screener numbers are older: the results are simply not out yet
        const _onlyScheduled = String(m.quality || '') === 'Upcoming';
        // zzz879 — a filing that NAMES its quarter and is not on Screener yet: the results PDF backup reads it after 2 days
        // zzz1068 — the exchange feed showed the results filing itself: never relabel it to Screener's older quarter
        const _exchangeFiled = !!m.filing_confirmed && !_onlyScheduled;
        if ((m.quarter_explicit === true || _exchangeFiled) && !_alreadyGraded && !_onlyScheduled) _rpAdd(m, _quarterEndFromFyLabel(m.quarter));
        if (m.quarter_explicit === true || _exchangeFiled || _alreadyGraded || _onlyScheduled || !_scrLabel) {
          // zzz1068 — a CONFIRMED filing is never described as "scheduled": it says filed, figures being read
          const _reason = _alreadyGraded ? `${_older} (its ${_scrLabel} results are already shown on ${shownEarlier.get(`${String(m.ticker || '').toUpperCase()}|${_scrLabel!.toUpperCase()}`)})`
            : _onlyScheduled ? _older
            : filedFiguresPendingReason(m.quarter, m.resultDate, e?.latest_quarter_end_iso, m.filing_confirmed);
          dropped.push({ ticker: m.ticker, reason: _reason, source: m.__source, ...(_onlyScheduled || _alreadyGraded ? {} : { filed: true }) } as any); continue;
        }
        m.quarter = _scrLabel;
      }
    }
    if (e?.latest_quarter_end_iso) {
      const q = new Date(e.latest_quarter_end_iso).getTime();
      const f = new Date(m.resultDate).getTime();
      const daysSince = (f - q) / 86_400_000;
      // zzz800 — unless the filing is FOR that very quarter. A new listing
      // files the quarter preceding its listing up to 21 days after listing
      // (and late filers get extensions), so "Mar-quarter results filed in
      // July" is a real filing whose Screener quarter is legitimately >100
      // days old. The hub now admits those (previous quarter, <=120 days);
      // this guard must not then throw them away.
      const _filedForThatQuarter = _quarterEndFromFyLabel(m.quarter) === String(e.latest_quarter_end_iso).slice(0, 10);
      if (daysSince > 100 && !(cover && _filedForThatQuarter && daysSince <= 240) && !(_filedForThatQuarter && daysSince <= 125)) {
        console.log(`[graded] ${date}: dropping ${m.ticker} — screener quarter ${e.latest_quarter_end_iso} is ${Math.round(daysSince)}d stale (Q4 not filed yet)`);
        // zzz879 — more than ~5 months after Screener's quarter, the filing is almost always THAT quarter's results filed late (ANSALAPI on
        // 3 Oct 2026: a newspaper copy of its March results, board meeting 29 Sep), not a newer quarter Screener is missing. Said so, and
        // not sent to the results-PDF backup (there is no newer quarter to read).
        const _late = daysSince > 150;
        dropped.push({ ticker: m.ticker, reason: _late
          ? `late filing: Screener's latest quarter ${e.latest_quarter_end_iso} is ${Math.round(daysSince)}d before the filing — most likely that quarter's results filed late, not a new quarter`
          : `Screener's latest quarter ${e.latest_quarter_end_iso} is ${Math.round(daysSince)}d before the filing (new quarter not on Screener yet)`, source: m.__source });
        if (!_late && String(m.quality || '') !== 'Upcoming') _rpAdd(m, _lastQuarterEndBefore(m.resultDate));   // zzz879 — a confirmed filing: results PDF backup
        continue;
      }
    }
    const row = {
      hub_quality: m.quality,
      // PATCH 0369 — Prefer enrich's resolved company name over the
      // hub's raw name when (a) hub returned blank/ticker, OR (b) enrich
      // has a real, non-ticker name from Screener search.
      symbol: m.ticker,
      dated_results: forIndiaFiling((e as any).dated_results,m.ticker,m.company),
      company: (e.company && e.company !== m.ticker && e.company.toUpperCase() !== String(m.ticker).toUpperCase())
        ? e.company
        : (m.company && m.company.toUpperCase() !== String(m.ticker).toUpperCase() ? m.company : (e.company || m.company || m.ticker)),
      filing_date: m.resultDate,
      // zzz820 — a stored label for a quarter that had not ended by the filing
      // date (hub "Q1 FY28" on a Jul 2026 filing) is replaced from the date.
      quarter: cover ? m.quarter : (checkQuarterLabel(m.quarter || e.quarter, m.resultDate).label || deriveQuarterLabel(m.resultDate)),
      sector: e.sector || m.sector,
      market_cap_bucket: e.market_cap_bucket ||
        (m.marketCap === 'L' ? 'LARGE' : m.marketCap === 'M' ? 'MID' : m.marketCap === 'S' ? 'SMALL' : m.marketCap === 'Micro' ? 'MICRO' : null),
      market_cap_cr: e.market_cap_cr ?? null,
      adtv_cr: e.adtv_cr ?? null,  // PATCH 1037 — carry liquidity into grader
      // zzz826 — same four fields as the partial-refresh builder.
      adtv_days: e.adtv_days ?? null, turnover_1d_cr: e.turnover_1d_cr ?? null,
      cash_rule_v: e.cash_rule_v ?? null, yoy_rule_v: e.yoy_rule_v ?? null,
      // ─── zzz668 — THIS IS THE BUILDER THE NORMAL GRADING PATH USES ───────
      //
      // There are TWO row builders in this file: this one, and a second inside
      // the partial-refresh branch. They must carry the same fields, and twice
      // now a field has been added to only one of them — `close_30d` went to
      // the partial-refresh copy alone, so the volatility-scaled reaction
      // ladder it was fetched for never ran on the main path and reported no
      // error while not working. Anything added here gets added there too.
      close_30d: e.close_30d ?? null,
      vol_ratio_20d: e.vol_ratio_20d ?? null,
      rvol: e.rvol ?? null,
      exceptional_curr_cr: e.exceptional_curr_cr ?? null,
      exceptional_pct_pbt: e.exceptional_pct_pbt ?? null,
      pledged_pct: e.pledged_pct ?? null,
      int_coverage: e.int_coverage ?? null,
      announcement_text: (m as any).announcement_text ?? null,
      // zzz669 — the guidance overlay, built by refresh-guidance from the
      // concall pipeline. Explicit booleans beat a regex over prose.
      guidance_text: e.guidance_text ?? null,
      guidance_raised: e.guidance_raised ?? null,
      guidance_lowered: e.guidance_lowered ?? null,
      has_concrete_guidance: e.has_concrete_guidance ?? null,
      source_url: e.source_url || `https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol=${encodeURIComponent(m.ticker)}`,
      sales_curr_cr: e.sales_curr_cr ?? null, sales_prev_cr: e.sales_prev_cr ?? null,
      sales_yoy_pct: e.sales_yoy_pct ?? null,
      nii_curr_cr: e.nii_curr_cr ?? null, nii_prev_cr: e.nii_prev_cr ?? null, nii_yoy_pct: e.nii_yoy_pct ?? null,   // zzz1161
      pat_curr_cr: e.pat_curr_cr ?? null, pat_prev_cr: e.pat_prev_cr ?? null,
      pat_yoy_pct: e.pat_yoy_pct ?? null,
      eps_curr: e.eps_curr ?? null, eps_prev: e.eps_prev ?? null, eps_yoy_pct: e.eps_yoy_pct ?? null,
      newly_listed: e.newly_listed ?? undefined, num_quarters: e.num_quarters ?? null,  // zzz503
      quarters_sales: e.quarters_sales ?? null, quarters_eps: e.quarters_eps ?? null, quarters_pat: e.quarters_pat ?? null,  // zzz505/507
      op_profit_yoy_pct: e.op_profit_yoy_pct ?? null, opm_pct: e.opm_pct ?? null, opm_prev_pct: e.opm_prev_pct ?? null,
      pe: e.pe ?? null,
      current_price: e.current_price ?? m.cmp ?? null,
      gap_pct: e.gap_pct ?? null, d1_pct: e.d1_pct ?? null,
      move_pct: e.move_pct ?? m.priceMove ?? null,
      pct_from_52w_high: e.pct_from_52w_high ?? null,
      rs_rating: e.rs_rating ?? null, stage: e.stage ?? null,
      trend_template_passes: e.trend_template_passes ?? false,
      ocf_annual_cr: e.ocf_annual_cr ?? null, pat_annual_cr: e.pat_annual_cr ?? null, ocf_to_pat_ratio: e.ocf_to_pat_ratio ?? null,
      // zzz821 — the fiscal year the cash figures belong to; without it the
      // grader treats cash as unknown. Industry chain for lender / investment-
      // company detection.
      cash_fy: e.cash_fy ?? null, basis_note: e.basis_note ?? null, basis_fixed: e.basis_fixed ?? null, cash_basis: e.cash_basis ?? null,
      industry: e.industry ?? null, broad_industry: e.broad_industry ?? null, broad_sector: e.broad_sector ?? null,
      period_ended: e.period_ended,
      // zzz414 — fall back to deriving the quarter-end from the Screener
      // quarter label when the enrich payload predates the enrich-side fix
      // (cached entries) or came from a source that only sets the label.
      latest_quarter_end_iso: e.latest_quarter_end_iso ?? _isoFromQuarterLabel(e.latest_quarter_label),
            announce_date_iso: e.announce_date_iso,
      financials_source: e.financials_source,
    };
    const { card: g, dropReason } = gradeIndiaRowExplained(row);
    // zzz815 — carry the exchange filing TIMESTAMP (when the source has one)
    // so the page can put the freshest filing on top. A date-only value is
    // not a time and is not copied.
    if (g) { const _ft = (m as any).filing_iso; if (typeof _ft === 'string' && /\d{2}:\d{2}/.test(_ft)) (g as any).filing_time_iso = _ft; }
    if (g) {
      const _earlier = shownEarlier.get(`${String(g.ticker || m.ticker).toUpperCase()}|${String((g as any).quarter || '').toUpperCase()}`);
      if (_earlier && _earlier < date) {
        dropped.push({ ticker: m.ticker, reason: `already shown on ${_earlier} (same ${String((g as any).quarter)} results)`, source: m.__source });
        // zzz1158 — the card itself is kept beside the tiers (never counted, never in a tier) so the day still SHOWS it, marked with
        // the day it was first graded (ROSSARI: graded 17 Oct, listed on the 18 Oct calendar, was missing from 18 Oct)
        otherDayCards.push({ ...(g as any), _first_shown: _earlier });
        continue;
      }
      graded.push(g);
    }
    else dropped.push({ ticker: m.ticker, reason: dropReason || 'unknown', source: m.__source });
  }

  const by_tier: Record<EarningsTier, ParsedEarning[]> = { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] };
  for (const g of graded) by_tier[g.tier].push(g);
  for (const t of TIER_ORDER) by_tier[t].sort((a, b) => b.composite_score - a.composite_score);

  // PATCH 0358 + 0359 — compute how many tickers got REAL financials with
  // YoY data attached (not just preview-shape cards). Previously this only
  // checked sales_curr_cr/pat_curr_cr presence which let preview cards
  // (sales_curr_cr=null, but hub_quality stamped) leak into the "updated"
  // count, producing the lying "Updated 11/11" message while the UI showed
  // 11 preview cards. New criterion mirrors what the user sees on screen:
  // YoY data present = real financials = counted as populated.
  const populated = graded.filter(g =>
    g.sales_yoy_pct != null || g.net_profit_yoy_pct != null || g.eps_yoy_pct != null
  ).length;
  const failedTickers = dayList
    .filter((m: any) => {
      const e = enrich[m.ticker];
      return !e || (
        e.sales_yoy_pct == null && e.pat_yoy_pct == null && e.eps_yoy_pct == null
      );
    })
    .map((m: any) => m.ticker);

  if (_rpQueue.length) void import('@/lib/india-results-pdf-run').then(async (mod) => { const k = await import('@/lib/kv'); await mod.enqueueResultsPdf({ get: (x) => k.kvGet(x), set: (x, v, t) => k.kvSet(x, v, t) }, _rpQueue as any); }).catch(() => {});   // zzz879
  await fillCompanyNames(by_tier);   // zzz1149
  const payload = {
    filing_date: date,
    candidates_total: graded.length,
    raw_items_total: dayList.length,
    by_tier,
    generated_at: new Date().toISOString(),
    sources_polled: 2,
    _cache: 'miss',
    _refresh: `${populated}/${dayList.length} updated`,
    _attempted_tickers: dayList.map((m: any) => m.ticker),
    _failed_tickers: failedTickers,
    // zzz800 — candidates that did not become cards, with the reason.
    _dropped: dropped,
    // zzz1158 — cards first graded on an earlier day (same results), shown on this day too, outside the tiers
    ...(otherDayCards.length ? { _other_day_cards: otherDayCards.slice(0, 50) } : {}),
    // PATCH 0909 — propagate hub failure flag if applicable (live-NSE saved us)
    ...(hubFailReason ? { _hub_fail: hubFailReason } : {}),
  };

  // Cache: past dates 90 days (immutable), today 15 min
  // PATCH 0909 — Don't cache payloads built without the hub. Live-NSE is a
  // subset of what the hub knows, so caching this would lock out the
  // complete view once the hub recovers.
  if (cover) return NextResponse.json({ ...payload, cover: true }, { headers: { 'Cache-Control': 'no-store' } });   // zzz1450 — nothing stored here
  if (isRedisAvailable() && !hubFailReason) {
    const ttl = isPast ? 365 * 24 * 3600 : 5 * 60;
    // PATCH 1002 — guard final cache write too. If the new payload graded
    // ZERO tickers but a cached version had entries, preserve the cache.
    try {
      const _t = (payload as any).by_tier;
      const _gradedCount = (_t?.BLOCKBUSTER?.length || 0)
                         + (_t?.STRONG?.length || 0)
                         + (_t?.MIXED?.length || 0)
                         + (_t?.AVOID?.length || 0);
      let _skipWrite = false;
      if (_gradedCount === 0) {
        const _prior: any = await kvGet(cacheKey);
        if (_prior?.by_tier) {
          const _priorN = (_prior.by_tier.BLOCKBUSTER?.length || 0)
                        + (_prior.by_tier.STRONG?.length || 0)
                        + (_prior.by_tier.MIXED?.length || 0)
                        + (_prior.by_tier.AVOID?.length || 0);
          if (_priorN > 0 && !_everyNameExplained(payload)) {
            _skipWrite = true;
            console.log(`[graded] PATCH 1002: final write blocked — payload empty but cache has ${_priorN} entries`);
          }
        }
      }
      if (!_skipWrite) await kvSet(cacheKey, payload, ttl);
      // zzz877: new BLOCKBUSTER / STRONG cards go onto the server Conviction bench now, not at the next daily job
      if (!_skipWrite) { try { const { upsertServerBench } = await import('@/lib/server-bench-upsert'); await upsertServerBench(payload, date); } catch {} }
    } catch {}
  }

  return NextResponse.json(payload, { headers: { 'Cache-Control': hubFailReason ? 'no-store' : 's-maxage=300, stale-while-revalidate=900' } });
}

// ─── zzz855: stale-while-revalidate front ─────────────────────────────────────
// Today's session cache lives 5 min in KV; when it lapsed, the next page load paid a full hub + enrichment rebuild (~12 s).
// Plain `?date=` reads now go through swrGet: the last good payload for the date is served at once (true age in
// generated_at + x-mc-cache-age; `_cache` says hit/stale) and ONE background call to the original handler rebuilds it.
// The original handler still owns every rule (auto-heal, PATCH 1002 empty guard, hub-fail no-store). A response it marks
// no-store (hub down) or one with no graded cards is never put in this cache, so it can never replace a good day.
// force / refreshMissing / cache_only / wipe / refetch go straight to the original handler; a successful force or
// refreshMissing result is written into this cache so plain readers see it immediately.
type GradedEnvelope = { body: any; status: number };
const gradedCardCount = (b: any): number => {
  const t = b?.by_tier; if (!t || typeof t !== 'object') return 0;
  return (Object.values(t) as any[]).reduce((n: number, v: any) => n + (Array.isArray(v) ? v.length : 0), 0);
};
// zzz879 — an EMPTY day whose every name is pending for a stated reason (_everyNameExplained) is a real answer and replaces the
// saved one. Requiring at least one card kept serving the wrong 5 Oct cards (STEAMHOUSE / GLCL / LCCPROJECT) for 90 days after
// the corrected rebuild had held all three back.
const gradedUsable = (e: GradedEnvelope): boolean => !!e && e.status === 200 && !!e.body?.by_tier && !e.body?._hub_fail && !e.body?.engine_stale
  && (gradedCardCount(e.body) > 0 || _everyNameExplained(e.body));
async function runLegacy(req: Request): Promise<{ env: GradedEnvelope; res: Response; noStore: boolean }> {
  const res = await gradedLegacyGET(req);
  const cc = res.headers.get('Cache-Control') || '';
  const body = await res.clone().json().catch(() => null);
  return { env: { body, status: res.status }, res, noStore: /no-store/.test(cc) };
}

async function gradedSwrGET(req: Request) {
  const { searchParams } = new URL(req.url);
  const date = searchParams.get('date') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return gradedLegacyGET(req);
  const todayIso = new Date().toISOString().slice(0, 10);
  if (date > todayIso) return gradedLegacyGET(req);   // future dates are never cached
  const isPast = date < todayIso;
  const key = `graded-swr:${gradedKey(date)}`;
  const freshMs = isPast ? 15 * 60_000 : 60_000;
  const maxStaleMs = isPast ? 90 * 86_400_000 : 12 * 3_600_000;
  const kvTtlS = isPast ? 90 * 86400 : 2 * 86400;
  const cc = isPast ? privateCache(300, 86400) : privateCache(30, 300);
  const passThrough = ['force', 'refreshMissing', 'cache_only', 'wipe', 'refetch'].some((p) => searchParams.has(p));

  if (passThrough) {
    const forceLike = searchParams.get('force') === '1' || searchParams.get('refreshMissing') === '1';
    if (!forceLike) return gradedLegacyGET(req);
    let legacy: Awaited<ReturnType<typeof runLegacy>> | null = null;
    const build = async (): Promise<GradedEnvelope> => { legacy = await runLegacy(req); return legacy.noStore ? { ...legacy.env, status: 0 } : legacy.env; };
    try { await swrGet<GradedEnvelope>({ key, freshMs, maxStaleMs, kvTtlS, build, isUsable: gradedUsable, force: true }); } catch { /* not cached: pass through below */ }
    return legacy ? (legacy as { res: Response }).res : gradedLegacyGET(req);
  }

  // A no-store or empty answer is passed through as-is (uncached), exactly as before.
  let passResponse: Response | null = null;
  const build = async (): Promise<GradedEnvelope> => {
    const l = await runLegacy(req);
    if (l.noStore || !gradedUsable(l.env)) passResponse = l.res;
    return l.noStore ? { ...l.env, status: 0 } : l.env;
  };
  try {
    const r = await swrGet<GradedEnvelope>({ key, freshMs, maxStaleMs, kvTtlS, build, isUsable: gradedUsable });
    if (r.source === 'build' && !r.rebuildFailed) {
      return NextResponse.json(r.value.body, { status: r.value.status, headers: swrHeaders(r, cc) });
    }
    return NextResponse.json({ ...r.value.body, _cache: r.state, _cache_age_s: Math.round(r.ageMs / 1000), ...(r.rebuildFailed ? { _cache_note: 'Refresh failed; showing the last good grading for this date (see generated_at).' } : {}) },
      { status: r.value.status, headers: swrHeaders(r, cc) });
  } catch (e) {
    if (passResponse) return passResponse;
    if (e instanceof SwrUnusableError) return gradedLegacyGET(req);
    throw e;
  }
}

// ─── zzz975: the guidance line on every served day ───────────────────────────
// Applied to the RESPONSE only (every path above: swr hit, rebuild, force, regrade, legacy), never to what is stored, so a regrade
// from the stored grader input is unchanged and a concall read later updates the line on the next read. Each row gets `guide_line`;
// a BLOCKBUSTER / STRONG row whose guidance was lowered (or a profit line guided below last year) is shown as MIXED.
// `in_overlay_v` lets the browser refetch a day it saved before this existed.
async function gradedOverlayGET(req: Request): Promise<Response> {
  const res = await gradedSwrGET(req);
  try {
    if (res.status !== 200 || !/json/i.test(res.headers.get('content-type') || '')) return res;
    const body = await res.clone().json().catch(() => null);
    if (!body?.by_tier) return res;
    let out = await overlayInGuideLines(body);
    // zzz1264 — one card per company per quarter, also on days stored before the rule covered the whole season
    try { const d = new URL(req.url).searchParams.get('date') || ''; if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out = moveShownEarlier(out, await shownEarlierIndex(d)); } catch { /* the day is served as stored */ }
    out = await withReactionDay(out);   // zzz1455 — first-day move of the session that traded on the result
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    return NextResponse.json(out, { status: res.status, headers });
  } catch { return res; }
}

// ─── zzz1053: the SERVED answer per date, kept in memory ─────────────────────
// A plain `?date=` read paid the swr lookup + a JSON clone/parse + the guidance overlay (KV reads) + two serialisations on EVERY
// request (2.4–3.5 s for past dates on the home page, which loads five days). The final answer (overlay applied) is now kept per
// date: 5 minutes for a past date (immutable, rule 13.3), 30 seconds for today, rebuilt behind the served copy (stale-while-
// revalidate, one rebuild at a time) for up to 30 minutes / 5 minutes (lib/graded-cache-key.ts gradedMemoTtl). Only 200 answers that are not no-store are kept (a hub
// failure, an empty or pending day passes straight through). force / refreshMissing / cache_only / wipe / refetch, and any other
// parameter, bypass it. The ETag lets an unchanged revisit be a 304. Server-Timing shows memo state and time.
/** zzz1149 — a card whose company name is only its ticker (MDRNSTL, MODAIRY on 19 Oct) takes the name from the app's own India
 *  screener list (NSE's equity master + screener.in). Best effort: a missing snapshot leaves the card as it was. */
async function fillCompanyNames(byTier: Record<string, any[]>): Promise<void> {
  const need = Object.values(byTier || {}).flat().filter((c: any) => c && (!c.company || String(c.company).toUpperCase() === String(c.ticker || '').toUpperCase()));
  if (!need.length) return;
  try {
    const { getSnapshot } = await import('@/lib/screener/snapshot-cache');
    const snap = await Promise.race([getSnapshot('IN'), new Promise<null>((r) => setTimeout(() => r(null), 3_000))]);
    if (!snap) return;
    const names = new Map<string, string>();
    for (const r of snap.rows) if (r?.t && r?.n) names.set(String(r.t).toUpperCase(), String(r.n));
    for (const c of need) { const n = names.get(String(c.ticker || '').toUpperCase()); if (n && n.toUpperCase() !== String(c.ticker).toUpperCase()) c.company = n; }
  } catch { /* names are cosmetic */ }
}

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const date = sp.get('date') || '';
  if (sp.get('cover') === '1') return gradedLegacyGET(req);   // zzz1450
  const plain = [...sp.keys()].every((k) => k === 'date');
  const ttl = plain ? gradedMemoTtl(date, new Date().toISOString().slice(0, 10)) : null;
  if (!ttl) {
    // a force / refreshMissing rebuild replaces the day: plain readers must see it at once, not the kept answer
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && (sp.get('force') === '1' || sp.get('refreshMissing') === '1')) {
      const res = await gradedOverlayGET(req);
      forgetCachedRoute(`graded|${gradedKey(date)}`);
      return res;
    }
    return gradedOverlayGET(req);
  }
  const t = serverTiming();
  // kept only when it came from the swr layer (x-mc-cache): a usable graded day, never a pass-through empty / pending / failed one
  return cachedRoute(req, { key: `graded|${gradedKey(date)}`, ...ttl, handler: () => gradedOverlayGET(req), timing: t,
    cacheable: (a) => defaultCacheable(a) && a.headers.some(([k]) => k === 'x-mc-cache') });
}

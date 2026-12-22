// ═══════════════════════════════════════════════════════════════════════════
// PATCH 0390 — Warrant Momentum Intelligence feed
//
// Endpoint: GET /api/v1/concall-intel/warrant-feed
//   ?days=7           lookback (default 7 — warrants are slower-moving)
//   ?threshold=8      conviction floor (default 8/10 per user spec)
//   ?passingOnly=1    only return filings that pass the strict gate
//   ?force=1          cache bust
//
// Separate intelligence lane from the concall feed because warrants are
// structural slow-moving signals vs concall's short-term narrative.
// ═══════════════════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from 'next/server';
import { kvGet, kvSet, kvMGet, isRedisAvailable } from '@/lib/kv';
import { swrGet, swrHeaders, privateCache, SwrPendingError, SwrUnusableError } from '@/lib/swr-cache';   // zzz1070
import { fetchNSEAnnouncements, fetchBSEAnnouncements, type FilingRecord } from '@/lib/nse-bse-feed';
import { isUsableSubwindow } from '@/lib/concall-feed';
import { getDailySeries } from '@/lib/chart-data';   // zzz1438
import { yieldToServer } from '@/lib/screener/yield';
import { extractFirstPdf } from '@/lib/pdf-text-extractor';
import { extractSections } from '@/lib/concall-sections';
import { scoreBullish } from '@/lib/concall-bullish';
import {
  classifyWarrantFiling, extractWarrantDetails, scoreWarrantConviction,
  type WarrantFilingType, type WarrantDetails, type WarrantConvictionScore,
} from '@/lib/warrant-momentum';
import { warrantSignal, closeOnOrBefore, type WarrantStage } from '@/lib/warrant-register';   // zzz1331

// PATCH 0430 — bumped v8 → v9 to flush the corrupt v8 payload that had
// count_relevant=0 due to over-budget early-break bug.
// PATCH 0536 — v9 → v10 to flush the strict-gate cache (count_passing=0)
// after gate-D promoter-premium-proxy was added and the floor dropped to 5.5.
// zzz1070 — the answer cache is now `swr:warrant-feed:swr:v1:<days>` (see GET); the old `warrant-feed:v10:days:<n>` key is unused.
const CACHE_TTL_SHORT = 5 * 60;
const CACHE_TTL_LONG = 30 * 60;
// PATCH 0422 — bumped 15 → 40 so more warrant candidates get full PDF
// body scoring. With only 15, most warrants fell back to subject-only
// (score 2.5 OTHER_WARRANT) and none could cross the strict ≥8/10 gate
// because issue price / promoter participation / conversion period are
// only in the PDF body. Time-budget guard (Patch 0420) still bails early
// if Vercel 45s soft cap is hit.
const MAX_PDF_EXTRACTS = 40;

// ─── KV-stored historical warrant memory ─────────────────────────────────
interface PriorWarrant {
  date: string;            // ISO
  price_at_filing: number | null;
  current_perf_pct: number | null;
}

const HISTORY_KEY = (symbol: string) => `warrant-history:v1:${symbol.toUpperCase()}`;
const HISTORY_TTL = 365 * 24 * 60 * 60;  // 365 days

async function getWarrantHistory(symbol: string): Promise<PriorWarrant[]> {
  if (!isRedisAvailable()) return [];
  const v = await kvGet<PriorWarrant[]>(HISTORY_KEY(symbol));
  return Array.isArray(v) ? v : [];
}

async function appendWarrantHistory(symbol: string, entry: PriorWarrant): Promise<void> {
  if (!isRedisAvailable()) return;
  const existing = await getWarrantHistory(symbol);
  // De-dupe by date — don't re-store same filing
  if (existing.some(e => e.date.slice(0, 10) === entry.date.slice(0, 10))) return;
  existing.push(entry);
  existing.sort((a, b) => a.date.localeCompare(b.date));
  await kvSet(HISTORY_KEY(symbol), existing.slice(-20), HISTORY_TTL);  // cap at 20
}

// ─── Price lookup via Yahoo Finance ─────────────────────────────────────
// We compute current price + 90d perf + 52w-high distance to inform the
// breakout/RS component.

interface PriceContext {
  cmp: number | null;
  perf_90d_pct: number | null;
  perf_52w_high_pct: number | null;
  /** zzz1331c — close on (or just before) the filing day: the market price the warrant was priced against */
  at_filing?: number | null;
  /** zzz1438 — the session `cmp` belongs to (YYYY-MM-DD) */
  as_of?: string | null;
  /** internal only (never sent): day stamps (s) and closes of the last year, to find the close on a filing day */
  ts?: number[];
  cl?: number[];
}

const NO_PRICE: PriceContext = { cmp: null, perf_90d_pct: null, perf_52w_high_pct: null };

/** zzz1438 — the shared daily series (the one the charts use: three routes, kept in Postgres). The old direct call to Yahoo was
 *  refused for this server, so EVERY filing had no price: nothing could be "in the money" and 88 rows said "terms not read". */
async function fetchPriceContext(symbol: string): Promise<PriceContext> {
  if (!symbol) return NO_PRICE;
  try {
    const s = await getDailySeries('IN', symbol, '2y');
    const all = (s?.bars || []).filter((b) => b.c > 0);
    if (!all.length) return NO_PRICE;
    const yearAgo = all[all.length - 1].t - 366 * 86_400_000;
    const bars = all.filter((b) => b.t >= yearAgo);
    const cmp = bars[bars.length - 1].c;
    const d90 = bars.filter((b) => b.t <= bars[bars.length - 1].t - 90 * 86_400_000).pop();
    const peak = Math.max(...bars.map((b) => b.h || b.c));
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      cmp: Math.round(cmp * 100) / 100,
      perf_90d_pct: d90 ? r1((cmp / d90.c - 1) * 100) : null,
      perf_52w_high_pct: peak > 0 ? r1((cmp / peak - 1) * 100) : null,
      as_of: new Date(bars[bars.length - 1].t).toISOString().slice(0, 10),
      ts: all.map((b) => Math.floor(b.t / 1000)), cl: all.map((b) => b.c),
    };
  } catch { return NO_PRICE; }
}

// ─── Feed payload ────────────────────────────────────────────────────────

interface ScoredWarrantFiling extends FilingRecord {
  warrant_type: WarrantFilingType;
  details: WarrantDetails;
  price: PriceContext;
  conviction: WarrantConvictionScore;
  business_momentum_score: number | null;
  prior_warrants: PriorWarrant[];
  /** zzz1331 — where the issue is (board → approval → allotment → conversion) and what proved it is a warrant filing */
  stage: WarrantStage;
  evidence: 'SUBJECT' | 'DETAIL' | 'PDF';
  shares_only: boolean;
  /** zzz1331 — other filings of the same company in the same fortnight, folded into this row by the de-duplication */
  related?: Array<{ subject: string; detail?: string; filing_datetime: string; source_url: string; stage: WarrantStage }>;
}

interface WarrantFeedPayload {
  generated_at: string;
  count_total: number;
  count_relevant: number;
  count_passing: number;
  filings: ScoredWarrantFiling[];
  /** zzz1331 — umbrella filings (board outcomes, EGM notices) whose PDF was not read, so they could not be checked */
  count_unchecked?: number;
  ranked_all?: ScoredWarrantFiling[];   // PATCH 0411 — full ranked list (ignores passingOnly filter) for Top-N
  sources: { nse: string; bse: string };
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** zzz1070 — the query parameters (shared by the cached and the forced path). */
function warrantParams(sp: URLSearchParams) {
  // PATCH 0393 — max lookback bumped 30 → 60 days per user request
  // PATCH 0405 — bumped 60 → 90 days for full-quarter view
  // PATCH 0407 — bumped 90 → 180 days for historical validation
  // PATCH zzz65 — NaN guards on numeric params so ?days=abc / ?threshold=foo
  // can't poison downstream arithmetic.
  const daysRaw = parseInt(sp.get('days') || '14');
  const days = Math.min(180, Math.max(1, Number.isFinite(daysRaw) ? daysRaw : 14));
  // PATCH 0392 — threshold default dropped 8 → 5 (ranking, not hard gate)
  // PATCH 0536 — keep ranking floor at 5 but the hard passing gate in
  // warrant-momentum.ts is now 5.5 (was 6.5); callers passing threshold=6.5
  // get the old behaviour but the default surface is more permissive.
  const thresholdRaw = parseFloat(sp.get('threshold') || '5');
  const threshold = Number.isFinite(thresholdRaw) ? thresholdRaw : 5;
  const passingOnly = sp.get('passingOnly') === '1';
  // PATCH 0392 — top-N ranking mode (returns best N regardless of threshold)
  const topNRaw = parseInt(sp.get('topN') || '0');
  const topN = Number.isFinite(topNRaw) ? Math.max(0, Math.min(500, topNRaw)) : 0;
  const force = sp.get('force') === '1';
  return { days, threshold, passingOnly, topN, force };
}

/** zzz1070 — the feed itself (NSE + BSE sub-windows, warrant filings, PDF scoring), without any answer-level cache. */
async function buildWarrantPayload(days: number, force: boolean): Promise<WarrantFeedPayload> {
  // PATCH 0420 — Strict time budget to prevent Vercel 60s hard cap kills.
  // Hard cap is 60s; soft budget is 45s, bail out of expensive operations
  // (PDF extraction + per-filing async work) once exceeded and return what
  // we have. Better partial results with cache write than HTTP 500.
  const STARTED_AT = Date.now();
  const TIME_BUDGET_MS = 45_000;
  const overBudget = () => Date.now() - STARTED_AT > TIME_BUDGET_MS;

  // PATCH 0408 — Long-window chunked fetch (same as live-feed). NSE
  // corp-announcements caps per-call rows; one 180-day request returns
  // only the most recent ~500 filings, silently dropping older ones.
  // Chunk into 30-day sub-windows + parallel fetch + merge.
  const today = new Date();
  const CHUNK_DAYS = 30;
  const subWindows: Array<{ fromIso: string; toIso: string }> = [];
  {
    let cur = new Date(today);
    let remaining = days;
    while (remaining > 0) {
      const chunkSize = Math.min(CHUNK_DAYS, remaining);
      const winTo = new Date(cur);
      const winFrom = new Date(cur);
      winFrom.setDate(winFrom.getDate() - chunkSize + 1);
      subWindows.push({
        fromIso: winFrom.toISOString().slice(0, 10),
        toIso: winTo.toISOString().slice(0, 10),
      });
      cur.setDate(cur.getDate() - chunkSize);
      remaining -= chunkSize;
    }
  }
  const bsePages = Math.min(12, Math.max(2, Math.ceil(days / 15)));
  // PATCH 0409 — serialize sub-window fetches (parallel triggered NSE 429)
  // PATCH 0413 — cache closed sub-windows for 6 months so we don't re-scrape
  const totalBudgetMs = 14000;
  const SUBWIN_CONCURRENCY = 2;
  const todayIsoForCache = new Date().toISOString().slice(0, 10);
  const SUBWIN_KEY = (fromIso: string, toIso: string) => `subwin-filings:v1:${fromIso}:${toIso}`;
  const ttlForSubwindow = (toIso: string) => toIso < todayIsoForCache ? 180 * 24 * 60 * 60 : 30 * 60;
  const fetchSubWindow = (fromIsoW: string, toIsoW: string) => {
    const nseCtrl = new AbortController();
    const bseCtrl = new AbortController();
    const tNse = setTimeout(() => nseCtrl.abort(), totalBudgetMs);
    const tBse = setTimeout(() => bseCtrl.abort(), totalBudgetMs);
    return Promise.all([
      fetchNSEAnnouncements({ signal: nseCtrl.signal, fromIso: fromIsoW, toIso: toIsoW }),
      fetchBSEAnnouncements({ signal: bseCtrl.signal, fromIso: fromIsoW, toIso: toIsoW, pages: bsePages }),
    ]).finally(() => { clearTimeout(tNse); clearTimeout(tBse); });
  };
  type SubWinCache = { fromIso: string; toIso: string; nse: any; bse: any };
  const subwinCacheHits: SubWinCache[] = [];
  const subwinMisses: typeof subWindows = [];
  if (isRedisAvailable() && !force) {
    const reads = await Promise.all(subWindows.map(w =>
      kvGet<SubWinCache>(SUBWIN_KEY(w.fromIso, w.toIso)).catch(() => null)
    ));
    for (let i = 0; i < subWindows.length; i++) {
      // zzz810 — a stored window whose fetch was blocked / empty is a miss, not "no filings".
      if (isUsableSubwindow(reads[i])) subwinCacheHits.push(reads[i]!);
      else subwinMisses.push(subWindows[i]);
    }
  } else {
    subwinMisses.push(...subWindows);
  }
  const allResults: Array<Awaited<ReturnType<typeof fetchSubWindow>>> = [];
  // PATCH 0416 — null-guard against malformed cache entries (same fix as live-feed)
  for (const hit of subwinCacheHits) {
    if (!hit || !hit.nse || !hit.bse || !Array.isArray(hit.nse.filings) || !Array.isArray(hit.bse.filings)) continue;
    allResults.push([hit.nse, hit.bse]);
  }
  for (let i = 0; i < subwinMisses.length; i += SUBWIN_CONCURRENCY) {
    // PATCH 0420 — stop fetching new sub-windows once over budget; use what we have
    if (overBudget()) break;
    const batch = subwinMisses.slice(i, i + SUBWIN_CONCURRENCY);
    const batchResults = await Promise.all(batch.map(w => fetchSubWindow(w.fromIso, w.toIso)));
    if (isRedisAvailable()) {
      for (let j = 0; j < batch.length; j++) {
        const [nseR, bseR] = batchResults[j];
        const w = batch[j];
        const payload: SubWinCache = {
          fromIso: w.fromIso, toIso: w.toIso,
          nse: { filings: nseR.filings, source: nseR.source },
          bse: { filings: bseR.filings, source: bseR.source },
        };
        // zzz810 — never store a failed fetch as an empty window.
        if (isUsableSubwindow(payload)) kvSet(SUBWIN_KEY(w.fromIso, w.toIso), payload, ttlForSubwindow(w.toIso)).catch(() => {});
      }
    }
    allResults.push(...batchResults);
    if (i + SUBWIN_CONCURRENCY < subwinMisses.length) {
      await new Promise(r => setTimeout(r, 600 + Math.random() * 200));
    }
  }

  const merged = new Map<string, FilingRecord>();
  let nseStatus: string = 'NSE_EMPTY';
  let bseStatus: string = 'BSE_EMPTY';
  for (const [nseR, bseR] of allResults) {
    if (nseR.source === 'NSE_OK') nseStatus = 'NSE_OK';
    if (bseR.source === 'BSE_OK') bseStatus = 'BSE_OK';
    for (const f of nseR.filings) merged.set(f.content_hash, f);
    for (const f of bseR.filings) {
      if (!merged.has(f.content_hash)) merged.set(f.content_hash, f);
    }
  }
  const nseResult = { filings: [] as FilingRecord[], source: nseStatus as any };
  const bseResult = { filings: [] as FilingRecord[], source: bseStatus as any };

  // Phase 1: filter to warrant-relevant filings
  // zzz1331 — the subject alone let every "Outcome of Board Meeting" and every ESOP allotment in (959 rows, 956 noise,
  // 7 Dec 2026). Now: subject + the exchange's detail line must name warrants / a preferential issue (CONFIRMED); a
  // generic umbrella subject (board outcome, EGM notice, issue of securities) whose detail says nothing is only POSSIBLE —
  // it is kept only if its PDF, read after every confirmed one, names warrants near a stage word.
  const UMBRELLA = /\b(?:outcome|notice|intimation)\s+of\s+(?:the\s+)?(?:e?gm|board\s+meeting|extra[-\s]?ordinary|postal\s+ballot)|\bissue\s+of\s+securities|\bpostal\s+ballot|\bfund[-\s]?rais/i;
  const candidates: Array<{ filing: FilingRecord; warrant_type: WarrantFilingType; possible: boolean; stage: WarrantStage | null; evidence: 'SUBJECT' | 'DETAIL' | 'PDF'; shares_only: boolean }> = [];
  for (const f of merged.values()) {
    const sig = warrantSignal(f.subject, f.detail || '');
    if (sig) {
      candidates.push({ filing: f, warrant_type: classifyWarrantFiling(`${f.subject}\n${f.detail || ''}`) || 'PREFERENTIAL_ALLOTMENT', possible: false, stage: sig.stage, evidence: sig.evidence, shares_only: sig.sharesOnly });
      continue;
    }
    if (UMBRELLA.test(f.subject) && classifyWarrantFiling(f.subject)) {
      candidates.push({ filing: f, warrant_type: 'OTHER_WARRANT', possible: true, stage: null, evidence: 'PDF', shares_only: false });
    }
  }
  // PATCH 0425 — Extraction priority. User reported STLTECH/Sterlite
  // (4.5Cr promoter warrants @ ₹24, ₹108 Cr to Twin Star Overseas) was
  // missing from Top 10 because its PDF never got extracted. Only 40 of
  // 129 candidates get full PDF body scoring; before this patch, the
  // queue was sorted purely by recency, so a generic 'Outcome of Board
  // Meeting' filing could push a specific 'Preferential Allotment of
  // Warrants to Promoter Group' filing out of the extraction window.
  // Now: higher-specificity classifications get PDF-extracted first,
  // then within each tier by recency.
  const TYPE_PRIORITY: Record<WarrantFilingType, number> = {
    PROMOTER_WARRANT:        0,   // strongest signal — extract first
    CONVERTIBLE_WARRANT:     1,
    PREFERENTIAL_ALLOTMENT:  2,
    WARRANT_CONVERSION:      3,
    QIP_WARRANT:             4,
    OTHER_WARRANT:           5,   // generic fallback — extract last
  };
  candidates.sort((a, b) => {
    if (a.possible !== b.possible) return a.possible ? 1 : -1;   // zzz1331 — confirmed filings get the PDF budget first
    const pa = TYPE_PRIORITY[a.warrant_type];
    const pb = TYPE_PRIORITY[b.warrant_type];
    if (pa !== pb) return pa - pb;
    return new Date(b.filing.filing_datetime).getTime() - new Date(a.filing.filing_datetime).getTime();
  });

  // Phase 2: extract PDFs for top candidates (warrant details + concall context)
  // PATCH 0420 — bail PDF extraction entirely if already over budget
  const extracts = new Map<string, string>();
  // zzz1332 — every PDF read is kept (KV `warrant-pdf:v1:<hash>`, 150 days; a PDF with no text 3 days), so each build reads up to
  // MAX_PDF_EXTRACTS NEW documents instead of the same 40 again: coverage of issue prices / terms grows with every warm run.
  const withPdf = candidates.filter(c => c.filing.attachment_urls.length > 0);
  const pdfKey = (h: string) => `warrant-pdf:v1:${h}`;
  const known = new Set<string>();
  for (let i = 0; i < withPdf.length && !overBudget(); i += 200) {
    const part = withPdf.slice(i, i + 200);
    const got = await kvMGet<{ t: string }>(part.map(c => pdfKey(c.filing.content_hash))).catch(() => [] as Array<{ t: string } | null>);
    part.forEach((c, j) => { const v = got[j]; if (v && typeof v.t === 'string') { known.add(c.filing.content_hash); if (v.t) extracts.set(c.filing.content_hash, v.t); } });
  }
  if (!overBudget()) {
    const toExtract = withPdf.filter(c => !known.has(c.filing.content_hash)).slice(0, MAX_PDF_EXTRACTS);
    if (toExtract.length > 0) {
      // zzz1438 — four at a time, each one stored as soon as it is read, and none started after the time is up (all 40 used to start
      // at once, so the budget was gone before the scoring loop and every price came out empty)
      let next = 0;
      await Promise.all([0, 1, 2, 3].map(async () => {
        while (next < toExtract.length && !overBudget()) {
          const c = toExtract[next++];
          try {
            const ext = await extractFirstPdf(c.filing.attachment_urls);
            const text = (ext?.text || '').slice(0, 20_000);
            await kvSet(pdfKey(c.filing.content_hash), { t: text }, text ? 150 * 86_400 : 3 * 86_400).catch(() => {});
            if (text) extracts.set(c.filing.content_hash, text);
          } catch { /* the next build tries this document again */ }
        }
      }));
    }
  }

  // Phase 3: score each
  // PATCH 0430 — CRITICAL fix for 0-relevant regression. Previously, if
  // overBudget() fired BEFORE entering the loop, `all` stayed empty and the
  // UI showed '76464 filings · 0 warrant-related'. With Patches 0427/0428
  // adding entity-dedup + weighted scoring, the 45s soft budget was getting
  // hit before Phase 3 even began on cold 180d cache.
  //
  // Fix: ALWAYS process every candidate. When over budget, fall back to a
  // 'minimum-viable' score that uses subject + warrant_type only — no PDF
  // text, no Yahoo price fetch, no history. Result: user sees the universe
  // of warrants in the window even when fundamentals can't be fully scored.
  const all: ScoredWarrantFiling[] = [];
  let unchecked = 0;
  // zzz1438 — prices and history once per COMPANY, before the loop, with their own time limit (30 s): documents can never use it up
  const symbols = Array.from(new Set(candidates.filter((c) => !c.possible || extracts.has(c.filing.content_hash)).map((c) => c.filing.symbol).filter(Boolean)));
  const prices = new Map<string, PriceContext>(); const histories = new Map<string, PriorWarrant[]>();
  {
    const until = Date.now() + 30_000;
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < symbols.length && Date.now() < until) {
        const sym = symbols[next++];
        const [h, p] = await Promise.all([getWarrantHistory(sym).catch(() => [] as PriorWarrant[]), fetchPriceContext(sym)]);
        histories.set(sym, h); prices.set(sym, p);
      }
    }));
  }
  let done = 0;
  for (const cand of candidates) {
    if (++done % 25 === 0) await yieldToServer();
    const { filing: f, warrant_type } = cand;
    const pdfText = extracts.get(f.content_hash) || '';
    // zzz1331 — a POSSIBLE filing stays only when its PDF names warrants / a preferential issue
    let stage = cand.stage;
    let shares_only = cand.shares_only;
    if (cand.possible) {
      if (!pdfText) { unchecked++; continue; }
      const sig = warrantSignal(f.subject, f.detail || '', pdfText);
      if (!sig) continue;
      stage = sig.stage; shares_only = sig.sharesOnly;
    } else if (pdfText && stage === 'PROPOSED') {
      // the PDF may say more than the one-line detail (e.g. "allotment" on a filing headed "Issue of Securities")
      const deeper = warrantSignal('', '', pdfText);
      if (deeper && deeper.stage !== 'PROPOSED') stage = deeper.stage;
    }
    // zzz1438 — the exchange's detail line is read too: it often names the count and who gets the warrants when the PDF does not open
    const combinedText = `${f.subject}. ${f.detail || ''}\n\n${pdfText}`;

    // Extract warrant-specific details from full text
    const details = extractWarrantDetails(combinedText);

    // Business momentum from concall scoring on forward-looking sections
    let momentum: number | null = null;
    if (pdfText.length > 300) {
      const sections = extractSections(pdfText);
      const bullish = scoreBullish(`${f.subject}\n${sections.forward_text}`);
      momentum = bullish.score;
    }

    const history = histories.get(f.symbol) || [];
    const price = prices.get(f.symbol) || NO_PRICE;

    // zzz1331c — the price the warrant was priced against is the close on the filing day, not today's price
    const atFiling = closeOnOrBefore(price.ts, price.cl, f.filing_datetime);
    const priceOut: PriceContext = { cmp: price.cmp, perf_90d_pct: price.perf_90d_pct, perf_52w_high_pct: price.perf_52w_high_pct, at_filing: atFiling, as_of: price.as_of ?? null };

    // Compute prior_warrant_perf using stored prices + current price
    const prior_warrant_perf = history.map(h => ({
      date: h.date,
      perf_pct: (h.price_at_filing != null && price.cmp != null)
        ? ((price.cmp / h.price_at_filing) - 1) * 100
        : 0,
    })).filter(p => p.perf_pct !== 0);

    const conviction = scoreWarrantConviction({
      details,
      cmp: atFiling ?? price.cmp,   // premium / discount at issue (was measured against today's price)
      perf_90d_pct: price.perf_90d_pct,
      perf_52w_high_pct: price.perf_52w_high_pct,
      market_cap_cr: null,        // we don't have mcap from filings; would need a second lookup
      promoter_holding_pct: null,
      pledge_pct: null,
      business_momentum_score: momentum,
      prior_warrant_perf,
    });

    all.push({
      ...f,
      warrant_type,
      details,
      price: priceOut,   // zzz1331c — no daily series in the answer
      conviction,
      business_momentum_score: momentum,
      prior_warrants: history,
      stage: stage || 'PROPOSED',
      evidence: cand.evidence,
      shares_only,
    });

    // Append to history (for future runs to compare against) — a day already stored is not written again
    if (price.cmp != null && !history.some((h) => h.date.slice(0, 10) === f.filing_datetime.slice(0, 10))) {
      await appendWarrantHistory(f.symbol, {
        date: f.filing_datetime,
        price_at_filing: atFiling ?? price.cmp,
        current_perf_pct: null,
      });
    }
  }

  // PATCH 0426/0427 — DEDUPLICATION + ENTITY GROUP CANONICALIZATION.
  // 0426: collapse (symbol, 14-day-bucket) when same warrant transaction
  // produces 3-4 filings.
  // 0427: also collapse listed entities that belong to the SAME corporate
  // group. STLTECH (Sterlite Technologies, parent) and STLNETWORK (STL
  // Networks Limited, subsidiary) are separately listed but related —
  // showing both as distinct "warrants" in the top 10 is misleading
  // entity-mapping risk. Canonical group map collapses them to a single
  // group key for ranking purposes; we keep both filings tagged in the
  // group_aliases field so the UI can show "and related: X, Y".
  const ENTITY_GROUPS: Record<string, string> = {
    'STLTECH':     'STERLITE_GROUP',
    'STLNETWORK':  'STERLITE_GROUP',
    'STERLITETECH': 'STERLITE_GROUP',
    // Vedanta group
    'HZL':         'VEDANTA_GROUP',
    'VEDL':        'VEDANTA_GROUP',
    // Adani group (high-promoter-warrant frequency)
    'ADANIENT':    'ADANI_GROUP',
    'ADANIPORTS':  'ADANI_GROUP',
    'ADANIGREEN':  'ADANI_GROUP',
    'ADANIPOWER':  'ADANI_GROUP',
    'ADANITRANS':  'ADANI_GROUP',
    'ATGL':        'ADANI_GROUP',
    'NDTV':        'ADANI_GROUP',
    'AMBUJACEM':   'ADANI_GROUP',
    'ACC':         'ADANI_GROUP',
    // GMR
    'GMRINFRA':    'GMR_GROUP',
    'GMRP&UI':     'GMR_GROUP',
    'GMRPUI':      'GMR_GROUP',
    // Reliance — though warrants here would be unusual
    'RELIANCE':    'RELIANCE_GROUP',
    'JIOFIN':      'RELIANCE_GROUP',
  };
  const canonicalKey = (sym: string): string => {
    const u = sym.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return ENTITY_GROUPS[u] || u;
  };
  const dedupBuckets = new Map<string, typeof all[number]>();
  const groupAliases = new Map<string, Set<string>>();   // key → {symbol, symbol, …}
  for (const sf of all) {
    const sym = (sf.symbol || sf.company_name || '').toUpperCase();
    const groupCanon = canonicalKey(sym);
    const dateMs = new Date(sf.filing_datetime).getTime();
    const bucketStart = Math.floor(dateMs / (14 * 24 * 60 * 60 * 1000));
    const key = `${groupCanon}:${bucketStart}`;
    // Track aliases for transparency
    if (!groupAliases.has(key)) groupAliases.set(key, new Set());
    groupAliases.get(key)!.add(sym);
    const existing = dedupBuckets.get(key);
    if (!existing) { dedupBuckets.set(key, sf); continue; }
    // zzz1331 — keep the folded filing on the winner's time line (board approval + allotment in one fortnight are two stages)
    const fold = (into: typeof sf, from: typeof sf) => {
      // zzz1438 — terms read in the folded filing (price, count, size) are kept when the winner has none
      for (const k of ['issue_price', 'warrant_count', 'total_size_cr', 'conversion_period_months', 'promoter_participation_pct'] as const) {
        if (into.details[k] == null && from.details[k] != null) (into.details as any)[k] = from.details[k];
      }
      if (from.details.is_promoter_subscribed) into.details.is_promoter_subscribed = true;
      into.related = [...(into.related || []), ...(from.related || []), { subject: from.subject, detail: from.detail, filing_datetime: from.filing_datetime, source_url: from.source_url, stage: from.stage }];
    };
    // Prefer higher conviction; tie-break on extraction richness
    const richness = (s: typeof sf) =>
      (s.conviction.diagnostics.pdf_extracted ? 1 : 0) +
      (s.conviction.diagnostics.promoter_subscribed_found ? 1 : 0) +
      (s.conviction.diagnostics.issue_price_found ? 1 : 0) +
      (s.conviction.diagnostics.conversion_period_found ? 1 : 0) +
      (s.conviction.diagnostics.total_size_found ? 1 : 0);
    if (sf.conviction.conviction > existing.conviction.conviction ||
        (sf.conviction.conviction === existing.conviction.conviction && richness(sf) > richness(existing))) {
      fold(sf, existing);
      dedupBuckets.set(key, sf);
    } else fold(existing, sf);
  }
  const deduped = Array.from(dedupBuckets.entries()).map(([key, sf]) => {
    const aliases = Array.from(groupAliases.get(key) || []);
    const otherEntities = aliases.filter(a => a !== (sf.symbol || sf.company_name || '').toUpperCase());
    if (otherEntities.length > 0) {
      (sf as any).group_aliases = otherEntities;
    }
    return sf;
  });

  // Sort: passing gate first, then conviction desc
  deduped.sort((a, b) => {
    if (a.conviction.passes_gate !== b.conviction.passes_gate) return a.conviction.passes_gate ? -1 : 1;
    return b.conviction.conviction - a.conviction.conviction;
  });

  const payload: WarrantFeedPayload = {
    generated_at: new Date().toISOString(),
    count_total: merged.size,
    count_relevant: deduped.length,
    count_passing: deduped.filter(x => x.conviction.passes_gate).length,
    count_unchecked: unchecked,
    filings: deduped,
    sources: { nse: nseResult.source, bse: bseResult.source },
  };
  return payload;
}

function applyWarrantFilters(payload: WarrantFeedPayload, opts: { passingOnly: boolean; threshold: number; topN: number }): WarrantFeedPayload {
  let filings = payload.filings;
  // PATCH 0411 — Always preserve the FULL ranked list separately so the
  // Top-N panel can render even when passingOnly empties the main filings
  // array. Previously the page showed "No warrant filings" because the
  // panel only looked at `filings` which was filtered to passing-gate ≥8.
  const ranked_all = payload.filings.slice(0, Math.max(10, opts.topN || 10));
  if (opts.passingOnly) filings = filings.filter(f => f.conviction.passes_gate);
  if (opts.threshold > 0) filings = filings.filter(f => f.conviction.conviction >= opts.threshold);
  // PATCH 0392 — top-N ranking. When topN > 0, return the best N regardless
  // of absolute threshold. Lets the UI show 'top 10 warrant setups this
  // month' even when no filing crosses the strict gate.
  if (opts.topN > 0) filings = filings.slice(0, opts.topN);
  return { ...payload, filings, ranked_all };
}

// zzz1070 — the feed (per window) lives in the shared stale-while-revalidate cache (memory + Redis, so a deploy no longer empties
// it — zzz1053 kept it in process memory only, and a cold rebuild hung the home page for 70 s+ with "feed warming up"):
// fresh 30 min (5 min for ≤ 3 days), last good kept 7 days and served at once while ONE rebuild runs; a cold rebuild is awaited
// at most WARRANT_WAIT_MS, then the reader gets `building: true` and the rebuild finishes for the next ask. A feed where neither
// exchange returned a filing is never kept. Filters (threshold / passingOnly / topN) are applied per request. force=1 rebuilds.
const WARRANT_WAIT_MS = 9_000;
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const { days, threshold, passingOnly, topN, force } = warrantParams(sp);
  const opts = { passingOnly, threshold, topN };
  try {
    // force=1 (the warm job, "rescan"): rebuild now, wait for it, and write it as the new last good copy.
    const r = await swrGet<WarrantFeedPayload>({
      key: `warrant-feed:swr:v4:${days}`, freshMs: (days <= 3 ? CACHE_TTL_SHORT : CACHE_TTL_LONG) * 1000, maxStaleMs: 7 * 24 * 3_600_000,
      build: () => buildWarrantPayload(days, force), isUsable: (p) => !!p && Array.isArray(p.filings) && p.count_total > 0,
      force, waitMs: force ? undefined : WARRANT_WAIT_MS,
    });
    return NextResponse.json(applyWarrantFilters(r.value, opts), { headers: swrHeaders(r, privateCache(120, 1800)) });
  } catch (e) {
    if (e instanceof SwrPendingError) {
      return NextResponse.json({
        generated_at: new Date().toISOString(), count_total: 0, count_relevant: 0, count_passing: 0, filings: [], ranked_all: [],
        sources: { nse: 'PENDING', bse: 'PENDING' }, building: true, message: 'Reading the latest warrant filings — ask again in a minute',
      }, { headers: { 'Cache-Control': 'no-store', 'x-mc-cache': 'building' } });
    }
    if (e instanceof SwrUnusableError && e.value) return NextResponse.json(applyWarrantFilters(e.value as WarrantFeedPayload, opts), { headers: { 'Cache-Control': 'no-store' } });
    console.error('[warrant-feed] build failed', e instanceof Error ? e.message : String(e));
    return NextResponse.json({
      generated_at: new Date().toISOString(), count_total: 0, count_relevant: 0, count_passing: 0, filings: [], ranked_all: [],
      sources: { nse: 'NSE_BLOCKED', bse: 'BSE_BLOCKED' }, error: 'warrant-feed temporarily unavailable',
    }, { headers: { 'Cache-Control': 'no-store' } });
  }
}

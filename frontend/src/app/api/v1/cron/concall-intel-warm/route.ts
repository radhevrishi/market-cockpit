// ═══════════════════════════════════════════════════════════════════════════
// PATCH 0399 — Concall Intel cache pre-warmer.
//
// Triggered by Vercel cron to keep KV PDF + feed caches fresh so users get
// instant data on page open instead of waiting 30s for PDF extraction.
//
// Each invocation:
//   - Calls live-feed with force=1 (extracts up to 25 fresh PDFs)
//   - Calls warrant-feed with force=1 (warrant context refresh)
//   - Returns extraction stats
//
// Auth: secret query param required.
// ═══════════════════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from 'next/server';
import { secretFromRequest } from '@/lib/request-secret';   // zzz883: header first, ?secret= only for old callers
import { railwaySelfFetch } from '@/lib/railway-self-fetch'; // PATCH 0985

// PATCH 0452 P0-7 — Audit found hardcoded 'mc-bot-2026' fallback let
// anyone trigger 60s LLM loops. Require CRON_SECRET env now; bail out
// with 503 if unset rather than accept a default.
const SECRET = process.env.CRON_SECRET || '';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!SECRET) {
    return NextResponse.json({ error: 'CRON_SECRET env not configured on server' }, { status: 503 });
  }
  const secret = secretFromRequest(req);
  if (secret !== SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const origin = new URL(req.url).origin;
  const started = Date.now();
  const results: Record<string, unknown> = {};

  // Warm the bullish live-feed (extracts 25 fresh PDFs)
  try {
    const r = await railwaySelfFetch(`${origin}/api/v1/concall-intel/live-feed?days=7&force=1`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'MC-Cron-ConcallWarm/1.0' },
    });
    if (r.ok) {
      const j = await r.json();
      results.live_feed = {
        ok: true,
        count_total: j.count_total,
        count_relevant: j.count_relevant,
        count_high_bullish: j.count_high_bullish,
      };
    } else {
      results.live_feed = { ok: false, status: r.status };
    }
  } catch (e: any) {
    results.live_feed = { ok: false, error: e?.message || String(e) };
  }

  // Warm the warrant feed
  try {
    const r = await railwaySelfFetch(`${origin}/api/v1/concall-intel/warrant-feed?days=14&force=1`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'MC-Cron-ConcallWarm/1.0' },
    });
    if (r.ok) {
      const j = await r.json();
      results.warrant_feed = {
        ok: true,
        count_total: j.count_total,
        count_relevant: j.count_relevant,
        count_passing: j.count_passing,
      };
    } else {
      results.warrant_feed = { ok: false, status: r.status };
    }
  } catch (e: any) {
    results.warrant_feed = { ok: false, error: e?.message || String(e) };
  }

  // zzz1070 — also the home page's window (days=45): force=1 now writes the feed's shared last-good copy, so the home
  // "Warrant" lane reads it at once instead of waiting on a cold NSE/BSE scan.
  try {
    const r = await railwaySelfFetch(`${origin}/api/v1/concall-intel/warrant-feed?days=45&force=1`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'MC-Cron-ConcallWarm/1.0' },
      signal: AbortSignal.timeout(90_000),
    });
    results.warrant_feed_home = r.ok ? { ok: true, count_relevant: (await r.json())?.count_relevant } : { ok: false, status: r.status };
  } catch (e: any) {
    results.warrant_feed_home = { ok: false, error: e?.message || String(e) };
  }

  // zzz1331 — and the Warrants page's register window (180 days: a warrant lives up to 18 months after allotment)
  try {
    const r = await railwaySelfFetch(`${origin}/api/v1/concall-intel/warrant-feed?days=180&force=1`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'MC-Cron-ConcallWarm/1.0' },
      signal: AbortSignal.timeout(90_000),
    });
    results.warrant_feed_register = r.ok ? { ok: true, count_relevant: (await r.json())?.count_relevant } : { ok: false, status: r.status };
  } catch (e: any) {
    results.warrant_feed_register = { ok: false, error: e?.message || String(e) };
  }

  // Warm the keyword-watch feed
  try {
    const r = await railwaySelfFetch(`${origin}/api/v1/concall-intel/keyword-watch?days=14&force=1`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'MC-Cron-ConcallWarm/1.0' },
    });
    if (r.ok) {
      const j = await r.json();
      results.keyword_watch = {
        ok: true,
        count_relevant: j.count_relevant,
        count_matched: j.count_matched,
      };
    } else {
      results.keyword_watch = { ok: false, status: r.status };
    }
  } catch (e: any) {
    results.keyword_watch = { ok: false, error: e?.message || String(e) };
  }

  // zzz477 — pre-warm the TRANSFORMATION SCREENER so the Radar + home Daily Signal
  // Inbox are graded on the freshest filings automatically (no user ↻ Fresh). Runs
  // AFTER the live-feed warm above, so the PDFs it needs are already extracted. Both
  // the radar and the home inbox read days=60 & limit=80, so this one call warms the
  // exact cache key both pages use. refresh=1 recomputes fresh and rewrites the cache.
  try {
    const r = await railwaySelfFetch(`${origin}/api/v1/concall-intel/transformation-screener?days=60&limit=80&refresh=1`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'MC-Cron-ConcallWarm/1.0' },
    });
    if (r.ok) {
      const j = await r.json();
      results.transformation_screener = {
        ok: true,
        scanned: j.scanned ?? j.entries?.length,
        candidates_total: j.candidates_total,
        generated_at: j.generated_at,
      };
    } else {
      results.transformation_screener = { ok: false, status: r.status };
    }
  } catch (e: any) {
    results.transformation_screener = { ok: false, error: e?.message || String(e) };
  }

  return NextResponse.json({
    ok: true,
    elapsed_ms: Date.now() - started,
    ts: new Date().toISOString(),
    results,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// POST SHIM  (zzz664)
// A scheduled caller that POSTs to a GET-only route is answered 405 by Next
// before any code here runs — the job reports failure and the route looks fine
// when tried by hand in a browser, because a browser sends GET. That is exactly
// how prewarm-us-earnings went un-warmed since it was written. Accepting both
// verbs everywhere makes the whole class of bug impossible rather than fixing
// it one route at a time.
// ─────────────────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) { return GET(req); }

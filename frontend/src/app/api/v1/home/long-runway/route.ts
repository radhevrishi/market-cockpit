// zzz1375 — GET /api/v1/home/long-runway — Home's "Long-runway special situations" card.
// The Special Situations feed (/api/v1/special-situations/feed, ~10 MB) is read in-process (same cache, same gating), the
// page's own steps are repeated — the final event set, confirmed evidence only, NOISE tier out, then the Event Radar
// (splitRadarInputs → buildRadar) — and only the long-running names are kept (lib/home-long-runway). The answer is a few KB.
// Kept in memory 30 minutes; one build at a time; the radar build pauses between items so the server keeps answering.
import { NextResponse } from 'next/server';
import { GET as feedGET } from '../../special-situations/feed/route';
import { finalListOf, applyEvidenceFilter } from '@/components/special-situations/final-set';
import { splitRadarInputsAsync } from '@/lib/multibagger-radar-adapter';
import { buildRadarAsync } from '@/lib/multibagger-radar';
import { pickLongRunway, pickFiledRunway, runwayMix, type LongRunwayRow, type FiledRow } from '@/lib/home-long-runway';
import { yieldToServer } from '@/lib/screener/yield';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TTL_MS = 30 * 60_000;
interface Built { diag?: unknown[]; at: number; feedAt: string | null; rows: LongRunwayRow[]; largeLeftOut: number; considered: number; confirmed: number; ms: number; mix: ReturnType<typeof runwayMix> }
let cache: Built | null = null;
let inflight: Promise<Built> | null = null;

const names = new Map<string, string>();
async function capLookup(): Promise<(t: string, m: string) => number | null> {
  const maps: Record<string, Map<string, number>> = { IN: new Map(), US: new Map() };
  try {
    const { getSnapshot } = await import('@/lib/screener/snapshot-cache');
    for (const m of ['IN', 'US'] as const) {
      const snap: any = await Promise.race([getSnapshot(m), new Promise((r) => setTimeout(() => r(null), 8_000))]);
      for (const r of snap?.rows || []) {
        if (r?.t && typeof r.mc === 'number' && r.mc > 0) maps[m].set(String(r.t).toUpperCase(), m === 'IN' && r.mc > 1e7 ? r.mc / 1e7 : r.mc);
        if (m === 'IN' && r?.t && r?.n) names.set(String(r.t).toUpperCase(), String(r.n));
      }
      await yieldToServer();
    }
  } catch { /* sizes stay unknown */ }
  return (t, m) => maps[m]?.get(t) ?? null;
}

async function build(): Promise<Built> {
  const t0 = Date.now();
  const res = await feedGET(new Request('http://local/api/v1/special-situations/feed'));
  const feed: any = await res.json();
  await yieldToServer();
  const confirmed = applyEvidenceFilter(finalListOf(feed, 'ALL') as any[], 'CONFIRMED').filter((e: any) => e.tier !== 'NOISE');
  const { inputs } = await splitRadarInputsAsync(confirmed as any);
  const radar = await buildRadarAsync(inputs);
  const capOf = await capLookup();
  const picked = pickLongRunway(radar.items, capOf, 12);
  // zzz1385b — India companies' own lasting filings (120 days) after the radar's reads
  let filed = { rows: [] as LongRunwayRow[], largeLeftOut: 0, considered: 0 };
  try {
    const { dbQuery } = await import('@/lib/db');
    const rows = await dbQuery<FiledRow>(`SELECT symbol, at::text AS at, kind, title, text, url, importance FROM filing_archive WHERE market='IN' AND kind IN ('DEAL','CAPACITY','FUNDRAISE') AND importance >= 2 AND d >= (now() - interval '120 days')::date ORDER BY at DESC LIMIT 3000`);
    filed = pickFiledRunway(rows, capOf, (t) => names.get(t) || null, new Set(picked.rows.map((r) => `${r.region}:${r.ticker}`)), 24);
  } catch { /* no database: radar reads only */ }
  const merged = { rows: [...picked.rows, ...filed.rows], largeLeftOut: picked.largeLeftOut + filed.largeLeftOut, considered: picked.considered + filed.considered };
  // zzz1385 — compact list of every radar read, for ?debug=1 (owner-only page anyway)
  const diag = radar.items.map((i: any) => ({ t: i.ticker, r: i.region, b: i.bucket, k: i.kind, sk: i.subKind || null, p: i.priority, e: i.evidence?.status, d: i.duration?.code ?? null, db: i.duration?.basis, low: !!i.lowSignal, ev: String(i.event || '').slice(0, 90) }));
  return { diag, at: Date.now(), feedAt: feed?.last_updated ?? null, ...merged, mix: runwayMix(radar.items), confirmed: confirmed.length, ms: Date.now() - t0 };
}

export async function GET(req?: Request) {
  const debug = !!req && new URL(req.url).searchParams.get('debug') === '1';
  try {
    if (!cache || Date.now() - cache.at > TTL_MS) {
      inflight ??= build().finally(() => { inflight = null; });
      if (cache) void inflight.then((b) => { cache = b; }).catch(() => { /* keep the last good */ });
      else cache = await inflight;
    }
    const { diag, ...rest } = cache;
    return NextResponse.json({ ok: true, ...rest, ...(debug ? { diag } : {}), ageMin: Math.round((Date.now() - cache.at) / 60_000) }, { headers: { 'cache-control': 'private, max-age=300' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200), rows: [] }, { status: 200 });
  }
}

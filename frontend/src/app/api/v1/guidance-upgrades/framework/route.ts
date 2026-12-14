// zzz1377 — GET /api/v1/guidance-upgrades/framework?tickers=A,B (India) — what the Transformation Radar read from each company's
// own concall, in the owner's framework terms: stage on the 10-stage ladder, Story → Evidence total, transformations at once.
// The Guidance Upgrades multibagger score (lib/gu-multibagger) uses it; companies the radar has not read are simply absent.
// Reads the radar in-process (same 90-day scan the page and the coverage job keep warm); the map is kept 30 minutes, one build at a time.
import { NextRequest, NextResponse } from 'next/server';
import { GET as radarGET } from '../../concall-intel/transformation-screener/route';
import { frameworkOf } from '@/lib/transformation-framework';
import type { MbRadar } from '@/lib/gu-multibagger';
import { yieldToServer } from '@/lib/screener/yield';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TTL_MS = 30 * 60_000;
let cache: { at: number; map: Map<string, MbRadar> } | null = null;
let inflight: Promise<{ at: number; map: Map<string, MbRadar> }> | null = null;

async function build() {
  const res = await radarGET(new NextRequest('http://local/api/v1/concall-intel/transformation-screener?days=90&limit=1000'));
  const j: any = await res.json();
  const map = new Map<string, MbRadar>();
  let n = 0;
  for (const e of (j?.entries || []) as any[]) {
    const sym = String(e?.symbol || '').toUpperCase();
    if (!sym || map.has(sym)) continue;
    const fw = frameworkOf(e);
    map.set(sym, {
      stage: Number.isFinite(Number(e.stage)) ? Number(e.stage) : null,
      evidenceTotal: fw.evidence.total, evidenceShown: fw.evidence.shown,
      patterns: fw.simultaneous.keys,
      quote: String(e.evidence_quote || '').slice(0, 240) || null,
      date: String(e.filing_datetime || '').slice(0, 10) || null,
      doc: e.doc_label || e.doc_class || null,
      state: e.insight?.transformation?.state ?? null,
    });
    if (++n % 50 === 0) await yieldToServer();
  }
  return { at: Date.now(), map };
}

export async function GET(req: NextRequest) {
  const tickers = Array.from(new Set(String(req.nextUrl.searchParams.get('tickers') || '').split(',').map((t) => t.trim().toUpperCase()).filter((t) => /^[A-Z0-9][A-Z0-9&.\-]{0,19}$/.test(t)))).slice(0, 300);
  try {
    if (!cache || Date.now() - cache.at > TTL_MS) {
      inflight ??= build().finally(() => { inflight = null; });
      if (cache) void inflight.then((b) => { if (b.map.size) cache = b; }).catch(() => { /* keep the last good */ });
      else { const b = await inflight; if (b.map.size) cache = b; else return NextResponse.json({ ok: true, companies: {}, read: 0, note: 'radar not built yet' }); }
    }
    const out: Record<string, MbRadar> = {};
    for (const t of tickers) { const r = cache!.map.get(t); if (r) out[t] = r; }
    return NextResponse.json({ ok: true, companies: out, read: cache!.map.size, ageMin: Math.round((Date.now() - cache!.at) / 60_000) }, { headers: { 'cache-control': 'private, max-age=300' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200), companies: {} });
  }
}

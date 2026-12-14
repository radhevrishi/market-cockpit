// zzz1375 — GET /api/v1/home/tg-best — Home's "Best Transformational Gainers" card.
// Reads the board in-process (/api/v1/transformational, ~7 MB: same review, verification and pattern reads), keeps the board's
// default view (Strong only + Small & mid + US quality) and ranks one row per company like the board's default sort
// (lib/transformational/board-filters pickTgBest). The answer is a few KB; the browser drops names the owner rejected.
// Kept in memory 15 minutes; one build at a time.
import { NextRequest, NextResponse } from 'next/server';
import { GET as boardGET } from '../../transformational/route';
import { pickTgBest, type TgBestRow } from '@/lib/transformational/board-filters';
import { yieldToServer } from '@/lib/screener/yield';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TTL_MS = 15 * 60_000;
interface Built { at: number; rows: TgBestRow[]; companies: number; from: string | null; to: string | null; ms: number }
let cache: Built | null = null;
let inflight: Promise<Built> | null = null;

async function build(): Promise<Built> {
  const t0 = Date.now();
  const res = await boardGET(new NextRequest('http://local/api/v1/transformational?days=60'));
  const j: any = await res.json();
  if (!j?.ok) throw new Error(j?.error || 'board unavailable');
  await yieldToServer();
  const { rows, companies } = pickTgBest(j.items || [], { pgel: j.pgel, cupid: j.cupid }, 25);
  return { at: Date.now(), rows, companies, from: j.from ?? null, to: j.to ?? null, ms: Date.now() - t0 };
}

export async function GET() {
  try {
    if (!cache || Date.now() - cache.at > TTL_MS) {
      inflight ??= build().finally(() => { inflight = null; });
      if (cache) void inflight.then((b) => { cache = b; }).catch(() => { /* keep the last good */ });
      else cache = await inflight;
    }
    return NextResponse.json({ ok: true, ...cache, ageMin: Math.round((Date.now() - cache.at) / 60_000) }, { headers: { 'cache-control': 'private, max-age=300' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200), rows: [] }, { status: 200 });
  }
}

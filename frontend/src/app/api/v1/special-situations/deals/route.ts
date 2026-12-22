// zzz1441 — GET /api/v1/special-situations/deals — US takeover offers with offer price, price now, gap and what the price implies.
// Public company data only; no AI call. See lib/special-sit-deals.ts for every formula.
import { NextRequest, NextResponse } from 'next/server';
import { cachedRoute } from '@/lib/server-memo';
import { buildDeals } from '@/lib/special-sit-deals-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  return cachedRoute(req, { key: 'special-situations-deals', freshMs: 20 * 60_000, staleMs: 6 * 3600_000, cacheControl: 'no-store', cacheable: (a) => a.status === 200, handler: async () => {
    try { return NextResponse.json(await buildDeals()); }
    catch { return NextResponse.json({ ok: false, error: 'The deal table could not be built right now.', rows: [] }, { status: 503 }); }
  } });
}

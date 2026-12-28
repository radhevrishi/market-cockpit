// GET /api/v1/portfolio/action-list[?fresh=1] → one daily list: buy, add, trim, sell or wait, each with its reasons (lib/action-list-server).
// Owner only (the /api/v1/portfolio prefix is protected). Stored data and free daily prices, no AI.
import { NextRequest, NextResponse } from 'next/server';
import { getActionList } from '@/lib/action-list-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store' };
  try { return NextResponse.json(await getActionList({ fresh: req.nextUrl.searchParams.get('fresh') === '1' }), { headers }); }
  catch (e: any) { console.warn('[action-list]', String(e?.message || e).slice(0, 160)); return NextResponse.json({ ok: false, error: 'The list could not be worked out just now.' }, { status: 503, headers }); }
}

// zzz1354 — GET /api/v1/strategic-hires[?force=1] → senior appointments from our NSE filing archive
// (lib/strategic-hires-server). Each call reads up to 15 new appointment PDFs; no model call.
import { NextRequest, NextResponse } from 'next/server';
import { strategicHires } from '@/lib/strategic-hires-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const force = req.nextUrl.searchParams.get('force') === '1';
  const v = await strategicHires({ force });
  return NextResponse.json(v, { headers: { 'Cache-Control': 'private, max-age=300' } });
}

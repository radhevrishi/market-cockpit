import { NextResponse, type NextRequest } from 'next/server';
import { readReclaims } from '@/lib/home-ema-reclaims-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const market = req.nextUrl.searchParams.get('market') ?? 'BOTH';
  if (!['IN', 'US', 'BOTH'].includes(market)) return NextResponse.json({ok:false, error:'Invalid market'}, {status:400});
  return NextResponse.json(await readReclaims(market as 'IN' | 'US' | 'BOTH'), {
    headers: {'cache-control':'private, no-store'},
  });
}

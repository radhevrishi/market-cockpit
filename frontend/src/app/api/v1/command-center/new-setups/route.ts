import { NextRequest, NextResponse } from 'next/server';
import { readNewSetups } from '@/lib/command-center/new-setups-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const market = req.nextUrl.searchParams.get('market');
  if (market !== 'US' && market !== 'IN') return NextResponse.json({ ok: false, error: 'Invalid market' }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...await readNewSetups(market) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ ok: false, error: 'New setups unavailable' }, { status: 503 });
  }
}

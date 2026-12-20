import { NextResponse } from 'next/server';
import { allocationOverview } from '@/lib/allocation-breadth-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'cache-control': 'private, no-store' };

export async function GET() {
  try {
    return NextResponse.json(await allocationOverview(), { headers });
  } catch {
    return NextResponse.json({ error: 'The latest allocation readings are unavailable.' }, { status: 503, headers });
  }
}

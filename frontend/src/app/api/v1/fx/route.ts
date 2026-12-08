// zzz883 — GET /api/v1/fx → { usdInr, asOf, source, live }. Public, cheap, cached.
import { NextResponse } from 'next/server';
import { getUsdInr, getEurUsd } from '@/lib/fx';
export const dynamic = 'force-dynamic';
export async function GET() {
  const [fx, eurUsd] = await Promise.all([getUsdInr(), getEurUsd().catch(() => null)]);
  return NextResponse.json({ ok: true, ...fx, eurUsd }, { headers: { 'Cache-Control': 'public, max-age=900' } });
}

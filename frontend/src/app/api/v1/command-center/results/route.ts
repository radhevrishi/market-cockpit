// zzz1335 — GET /api/v1/command-center/results?market=IN|US&t=TICKER → quarterly + yearly results table with
// YoY / QoQ and valuations at each period end (lib/command-center/results-table-server). The page picks how many to show.
import { NextRequest, NextResponse } from 'next/server';
import { resultsTable } from '@/lib/command-center/results-table-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const u = new URL(req.url);
  const m = String(u.searchParams.get('market') || '').toUpperCase();
  const t = String(u.searchParams.get('t') || '').toUpperCase().replace(/[^A-Z0-9&.\-]/g, '').slice(0, 20);
  if ((m !== 'IN' && m !== 'US') || !t) return NextResponse.json({ ok: false, error: 'market IN or US and t= required' }, { status: 400 });
  try {
    const v = await resultsTable(m, t);
    return NextResponse.json(v, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 });
  }
}

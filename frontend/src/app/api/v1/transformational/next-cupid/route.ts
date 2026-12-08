// zzz1341 — GET /api/v1/transformational/next-cupid?market=IN|US → the last whole-market Next Cupid scan (lib/transformational/
// next-cupid-scan). POST ?market=IN|US → run the scan now (owner; the app job runs it on a schedule). Stored data only, no AI.
import { NextRequest, NextResponse } from 'next/server';
import { CUPID_SCAN_KEY, runNextCupidScan, type CupidScan } from '@/lib/transformational/next-cupid-scan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const mk = (v: string | null) => (String(v || '').toUpperCase() === 'US' ? 'US' : 'IN') as 'IN' | 'US';

export async function GET(req: NextRequest) {
  const { kvGet } = await import('@/lib/kv');
  const sp = new URL(req.url).searchParams;
  const ms = sp.get('market') ? [mk(sp.get('market'))] : (['IN', 'US'] as const);
  const out: Record<string, CupidScan | null> = {};
  for (const m of ms) out[m] = await kvGet<CupidScan>(CUPID_SCAN_KEY(m)).catch(() => null);
  return NextResponse.json({ ok: true, scans: out }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const m = mk(new URL(req.url).searchParams.get('market'));
  try {
    const r = await runNextCupidScan(m);
    return NextResponse.json({ ok: true, market: m, scanned: r.scanned, kept: r.rows.length, top: r.rows.slice(0, 10).map((x) => ({ t: x.t, s: x.score })) });
  } catch (e: any) { return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 }); }
}

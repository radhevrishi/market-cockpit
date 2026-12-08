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
  const probe = (sp.get('probe') || '').toUpperCase();
  if (probe) {   // what one company's read is built from (owner debugging)
    const m = mk(sp.get('market'));
    const { scanInputs } = await import('@/lib/transformational/next-pgel-server');
    const { nextCupidOf } = await import('@/lib/transformational/next-cupid');
    const [x] = await scanInputs(m, [probe], []);
    const i = x.input;
    return NextResponse.json({ ok: true, sizes: { texts: i.base.texts.length, extra: i.extraTexts.length, capex: i.capex.length, guides: i.guides.length, quarters: i.quarters.length, years: i.base.years.length, prom: i.base.promHistory.length, snap: !!i.base.snap, mc: i.base.marketCap },
      guides: i.guides.slice(-6), quarters: i.quarters.slice(-6), extra: i.extraTexts.slice(0, 8), capex: i.capex.slice(0, 4), read: nextCupidOf(i) });
  }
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

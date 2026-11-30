// zzz1310e — /api/v1/rs-scanner?market=IN|US : the Relative Strength scanner (lib/rs-scanner). Market data only, read from the
// stock-screener snapshot; worked out once per snapshot build. Companies without an RS rank are left out.
import { NextResponse } from 'next/server';
import { rsScan } from '@/lib/rs-scanner/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const m = new URL(req.url).searchParams.get('market') === 'US' ? 'US' : 'IN';
  try {
    const s = await rsScan(m);
    if (!s) return NextResponse.json({ ok: false, error: 'the stock-screener snapshot is not built yet' }, { status: 503 });
    const rows = s.rows.filter((r) => r.rs != null);
    return NextResponse.json({ ok: true, market: m, builtAt: s.builtAt, past: s.past, groups: s.groups, rows, unranked: s.rows.length - rows.length },
      { headers: { 'cache-control': 'private, max-age=60' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 });
  }
}

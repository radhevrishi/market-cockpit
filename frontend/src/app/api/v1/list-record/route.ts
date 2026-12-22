// zzz1443 — GET /api/v1/list-record?market=IN|US : the stored record of every list (lib/list-record). Reads only; no price call.
import { NextResponse } from 'next/server';
import { kvGet } from '@/lib/kv';
import { lrKey, viewOf, type LrStore } from '@/lib/list-record';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const m = new URL(req.url).searchParams.get('market') === 'US' ? 'US' as const : 'IN' as const;
  try {
    return NextResponse.json({ ok: true, ...viewOf(await kvGet<LrStore>(lrKey(m)), m) }, { headers: { 'cache-control': 'private, max-age=300' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 160) }, { status: 500 });
  }
}

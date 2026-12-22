// zzz1364 — India earnings track record: how BLOCKBUSTER / STRONG / MIXED / AVOID grades did after the filing.
// ?market=US (zzz1410) → the same for the USA (built by the app job eo-track-record-us).
// GET → the stored result (built by the app job eo-track-record). ?run=1 (owner or service key) rebuilds now.
import { NextResponse } from 'next/server';
import { readTrackRecord, buildTrackRecordIn } from '@/lib/eo-track-record-server';
import { verifyCronSecret } from '@/lib/verifyAuth';
import { siteAuthOk } from '@/lib/site-auth-request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

let building: Promise<unknown> | null = null;

export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get('run') === '1') {
    if (!(verifyCronSecret(req).ok || (await siteAuthOk(req)))) return NextResponse.json({ ok: false, error: 'owner or service key required' }, { status: 401 });
    building = building || buildTrackRecordIn().finally(() => { building = null; });
    const r = await building;
    return NextResponse.json({ ok: true, result: r });
  }
  const market = u.searchParams.get('market') === 'US' ? 'US' as const : 'IN' as const;
  const r = await readTrackRecord(market);
  if (market === 'US') return NextResponse.json({ ok: true, result: r, building: false, note: r ? null : 'built every Saturday morning' }, { headers: { 'Cache-Control': 'no-store' } });
  if (!r && !building) building = buildTrackRecordIn().catch(() => null).finally(() => { building = null; });
  return NextResponse.json({ ok: true, result: r, building: !!building && !r }, { headers: { 'Cache-Control': 'no-store' } });
}

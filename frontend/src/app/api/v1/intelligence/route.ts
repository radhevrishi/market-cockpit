// zzz1310e — /api/v1/intelligence : the Intelligence tab (lib/intelligence).
//   GET               the last stored ranking (owner login or service key)
//   POST ?refresh=1   build it now from every source and store it (owner or the app job "intelligence"); one build at a time
import { NextResponse } from 'next/server';
import { verifyCronSecret } from '@/lib/verifyAuth';
import { siteAuthOk } from '@/lib/site-auth-request';
import { internalBase } from '@/lib/internal-base';
import { kvGet } from '@/lib/kv';
import { runIntelligence, INTEL_KEY, type IntelPayload } from '@/lib/intelligence/run';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 240;

const G = globalThis as any;

async function auth(req: Request) { return verifyCronSecret(req).ok || (await siteAuthOk(req)); }

export async function GET(req: Request) {
  if (!(await auth(req))) return NextResponse.json({ ok: false, error: 'owner or service key required' }, { status: 401 });
  const last = await kvGet<IntelPayload>(INTEL_KEY).catch(() => null);
  const { ids: _ids, ...rest } = (last || {}) as any;
  return NextResponse.json({ ok: true, building: !!G.__MC_INTEL_BUILD__, last: last ? rest : null }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request) {
  if (!(await auth(req))) return NextResponse.json({ ok: false, error: 'owner or service key required' }, { status: 401 });
  const secret = (process.env.CRON_SECRET || '').trim();
  try {
    if (!G.__MC_INTEL_BUILD__) G.__MC_INTEL_BUILD__ = runIntelligence({ base: internalBase(req), secret }).finally(() => { G.__MC_INTEL_BUILD__ = null; });
    const out: IntelPayload = await G.__MC_INTEL_BUILD__;
    console.log(`[intelligence] counts=${JSON.stringify(out.counts)} took=${out.tookMs}ms`);   // counts only
    return NextResponse.json({ ok: true, counts: out.counts, tookMs: out.tookMs }, { headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 300) }, { status: 500 });
  }
}

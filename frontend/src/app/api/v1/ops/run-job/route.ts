// zzz1380 — POST /api/v1/ops/run-job {name, slot} → runs one scheduled job in THIS process. Answered only by the job worker
// (MC_ROLE=job-worker, lib/job-worker) and only with the cron secret; the web process refuses, so nobody can make the page
// server run a heavy job through this address.
import { NextRequest, NextResponse } from 'next/server';
import { IS_JOB_WORKER } from '@/lib/job-worker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 3600;

export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET || '';
  if (!IS_JOB_WORKER) return NextResponse.json({ ok: false, status: 404, error: 'not a job worker' }, { status: 404 });
  if (!secret || req.headers.get('x-cron-secret') !== secret) return NextResponse.json({ ok: false, status: 401, error: 'service key required' }, { status: 401 });
  const body: any = await req.json().catch(() => null);
  const name = String(body?.name || '');
  if (!/^[a-z0-9-]{2,60}$/.test(name)) return NextResponse.json({ ok: false, status: 400, error: 'bad job name' }, { status: 400 });
  const { runJobHere } = await import('@/lib/app-scheduler');
  const port = parseInt(process.env.PORT || '', 10) || 3101;
  const out = await runJobHere(name, String(body?.slot || new Date().toISOString()), `http://127.0.0.1:${port}`, secret);
  return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } });
}

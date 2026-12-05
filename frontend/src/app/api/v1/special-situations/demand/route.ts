import { NextResponse } from 'next/server';
import { siteAuthOk } from '@/lib/site-auth-request';
import { CHOKE_KEY } from '@/lib/choke-themes/run';
import type { ChokeReport } from '@/lib/choke-themes/core';
import { validFor } from '@/lib/instrument-id';
import { kvGet } from '@/lib/kv';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { buildDemandBoard } from '@/lib/special-sit-demand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(req: Request) {
  if (!(await siteAuthOk(req))) return NextResponse.json({ error: 'Sign in to open Demand Research.' }, { status: 401, headers });

  const params = new URL(req.url).searchParams;
  const market = params.get('market') === 'IN' ? 'IN' : 'US';
  const symbol = params.get('symbol')?.trim().toUpperCase();
  if (symbol && !validFor(market, symbol)) {
    return NextResponse.json({ error: 'Enter a ticker listed in the selected market.' }, { status: 400, headers });
  }

  // This route only reads existing snapshots. The research panel's running
  // jobs and paid AI refresh are separate from discovery.
  const [snapshot, report] = await Promise.all([
    getSnapshot(market),
    kvGet<ChokeReport>(CHOKE_KEY).catch(() => null),
  ]);
  return NextResponse.json(buildDemandBoard(market, snapshot?.rows ?? [], snapshot?.builtAt ?? null, report, Date.now(), symbol), { headers });
}

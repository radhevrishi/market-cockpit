// zzz1332 — GET /api/v1/guidance-track?in=A,B&us=X,Y → each company's guidance history from the append-only growth-guidance ledger
// (lib/growth-guidance-ledger), cut to the fields the track record needs (lib/gu-track-record). Public company data; no model call.
import { NextRequest, NextResponse } from 'next/server';
import { readGgLedgers } from '@/lib/growth-guidance-ledger';
import { boardHistory } from '@/lib/guidance-board/server';
import { withBoard } from '@/lib/guidance-board/track';
import type { TrackEntry } from '@/lib/gu-track-record';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const list = (v: string | null) => Array.from(new Set(String(v || '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z0-9][A-Z0-9.&\-]{0,19}$/.test(x)))).slice(0, 300);

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const IN = list(sp.get('in')), US = list(sp.get('us'));
  const since = new Date(Date.now() - 730 * 86_400_000).toISOString().slice(0, 10);
  const slim = (m: Map<string, any[]>) => {
    const o: Record<string, TrackEntry[]> = {};
    for (const [t, es] of m) o[t] = es.filter((e) => String(e?.date || '') >= since).map((e) => ({ date: String(e.date).slice(0, 10), metric: e.metric, period: e.period, periodKind: e.periodKind, low: e.low ?? null, high: e.high ?? null, revision: e.revision, withdrawn: e.withdrawn || undefined }));
    return o;
  };
  const [a, b, ha, hb] = await Promise.all([IN.length ? readGgLedgers(IN, 'IN') : new Map(), US.length ? readGgLedgers(US, 'US') : new Map(), IN.length ? boardHistory('IN', new Set(IN)) : [], US.length ? boardHistory('US', new Set(US)) : []]);
  return NextResponse.json({ ok: true, IN: withBoard(slim(a as Map<string, any[]>), ha, since), US: withBoard(slim(b as Map<string, any[]>), hb, since) }, { headers: { 'Cache-Control': 'private, max-age=900' } });
}

// zzz1490 — GET /api/v1/bets?market=IN|US: the owner's ten questions answered for every small and mid cap (lib/bets-server). Public company data
// only, nothing about the owner's holdings. Read-only; the jobs bets-in / bets-us write it after each session.
import { NextResponse } from 'next/server';
import { BETS_V } from '@/lib/bets';
import { betsRunning, rawKey, readBets, wakeBets } from '@/lib/bets-server';
import { kvGet } from '@/lib/kv';
import { etagFor, sendText } from '@/lib/server-memo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const text: Record<string, { v: string; body: string }> = {};

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, m = q.get('market') === 'US' ? 'US' as const : 'IN' as const;
  // the public filings and call sentences the catalysts were chosen from, to check the choice
  if (q.get('texts') === '1') return NextResponse.json(await kvGet(rawKey(m)).catch(() => null), { headers: { 'Cache-Control': 'no-store' } });
  const a = await readBets(m);
  // Friday evening to Monday evening is the longest normal gap; a longer one means a job was missed
  if (!a || a.v !== BETS_V || Date.now() - Date.parse(a.at) > 80 * 3_600_000) wakeBets(m);
  if (!a) return NextResponse.json({ ok: false, building: betsRunning(m), error: 'The list is being built. It takes a few minutes.' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' } });
  const v = a.at;
  if (text[m]?.v !== v) text[m] = { v, body: JSON.stringify(a) };
  return sendText(req, { text: text[m].body, contentType: 'application/json', etag: etagFor('bets-evidence-v1', m, v), cacheControl: 'private, no-cache', compressKey: `bets-evidence-v1|${m}|${v}` });
}

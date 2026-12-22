// zzz1409 — GET /api/v1/home/strong-closes — Home's "Strong closes" list for India and the USA (lib/screener/strong-close.ts), read
// from the stored screener snapshots. It changes by itself: the India snapshot is rebuilt every 20 minutes, the US one after each
// close (22:45 and 02:45 UTC), and only the last completed session counts. Public market data; a few KB.
import { NextResponse } from 'next/server';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { strongCloseList, type StrongCloseList } from '@/lib/screener/strong-close';
import { lastCompletedSession } from '@/lib/exchange-calendar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const memo = new Map<string, { builtAt: string; list: StrongCloseList }>();

export async function GET() {
  const now = new Date();
  const read = async (m: 'IN' | 'US') => {
    const snap = await getSnapshot(m);
    if (!snap) return { ok: false as const, error: 'screener data could not be read' };
    let hit = memo.get(m);
    if (!hit || hit.builtAt !== snap.builtAt) { hit = { builtAt: snap.builtAt, list: strongCloseList(snap.rows, m) }; memo.set(m, hit); }
    const expected = lastCompletedSession(m, now);
    return { ok: true as const, ...hit.list, builtAt: snap.builtAt, expected, behind: !!hit.list.session && hit.list.session < expected };
  };
  const [IN, US] = await Promise.all([read('IN'), read('US')]);
  return NextResponse.json({ ok: IN.ok || US.ok, IN, US }, { headers: { 'cache-control': 'private, max-age=120' } });
}

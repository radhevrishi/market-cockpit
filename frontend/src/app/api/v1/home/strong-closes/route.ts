// zzz1409 — GET /api/v1/home/strong-closes — Home's "Strong closes" list for India and the USA (lib/screener/strong-close.ts), read
// from the stored screener snapshots. It changes by itself: the India snapshot is rebuilt every 20 minutes, the US one after each
// close (22:45 and 02:45 UTC), and only the last completed session counts. Public market data; a few KB.
import { NextResponse, type NextRequest } from 'next/server';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { strongCloseList, type StrongCloseList } from '@/lib/screener/strong-close';
import { STRONG_HISTORY_KV, STRONG_HISTORY_VERSION, type ShSummary } from '@/lib/screener/strong-history';
import { whyStrongClose } from '@/lib/why-missing';   // zzz1415
import { kvGet } from '@/lib/kv';
import { lastCompletedSession } from '@/lib/exchange-calendar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const history = new Map<string, { at: number; s: ShSummary | null }>();
/** zzz1414 — the two-year replay of the rule, worked out by the screener build. */
async function historyOf(m: 'IN' | 'US'): Promise<ShSummary | null> {
  const hit = history.get(m);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.s;
  const got = await kvGet<ShSummary>(STRONG_HISTORY_KV(m)).catch(() => null);
  const s = got?.v === STRONG_HISTORY_VERSION ? got : null;
  history.set(m, { at: Date.now(), s });
  return s;
}

const memo = new Map<string, { builtAt: string; list: StrongCloseList }>();

export async function GET(req: NextRequest) {
  // zzz1415 — ?why=TICKER&market=IN|US : why one company is not on the list, rule by rule
  const why = (req.nextUrl.searchParams.get('why') || '').trim().slice(0, 60);
  if (why) {
    const m = req.nextUrl.searchParams.get('market') === 'US' ? 'US' as const : 'IN' as const;
    const snap = await getSnapshot(m);
    if (!snap) return NextResponse.json({ ok: false, error: 'screener data could not be read' }, { status: 503 });
    return NextResponse.json({ ok: true, answer: whyStrongClose(snap.rows, why, m) }, { headers: { 'cache-control': 'no-store' } });
  }
  const now = new Date();
  const read = async (m: 'IN' | 'US') => {
    const [snap, test] = await Promise.all([getSnapshot(m), historyOf(m)]);
    if (!snap) return { ok: false as const, error: 'screener data could not be read' };
    let hit = memo.get(m);
    if (!hit || hit.builtAt !== snap.builtAt) { hit = { builtAt: snap.builtAt, list: strongCloseList(snap.rows, m) }; memo.set(m, hit); }
    const expected = lastCompletedSession(m, now);
    return { ok: true as const, ...hit.list, builtAt: snap.builtAt, test, expected, behind: !!hit.list.session && hit.list.session < expected };
  };
  const [IN, US] = await Promise.all([read('IN'), read('US')]);
  return NextResponse.json({ ok: IN.ok || US.ok, IN, US }, { headers: { 'cache-control': 'private, max-age=120' } });
}

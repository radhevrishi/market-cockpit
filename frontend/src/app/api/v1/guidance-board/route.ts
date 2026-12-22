// zzz1429 — GET /api/v1/guidance-board?market=us|in → the Raise board of one market: every raise, cut, mixed and repeated guidance of the
// last 120 days with its score parts, the market's answer and the test of what happened afterwards. ?refresh=1 rebuilds (the job uses it).
import { NextResponse } from 'next/server';
import { buildBoard, readBoard } from '@/lib/guidance-board/server';
import { etagFor, sendText } from '@/lib/server-memo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 480;

const TEXT = new Map<string, { at: string; text: string }>();

export async function GET(req: Request) {
  const u = new URL(req.url), m = /^in/i.test(u.searchParams.get('market') || '') ? 'IN' as const : 'US' as const;
  try {
    const p = u.searchParams.get('refresh') === '1' ? await buildBoard(m) : await readBoard(m);
    if (!p) return NextResponse.json({ ok: false, market: m, error: 'The board is being built for the first time. It takes a few minutes.' }, { status: 503 });
    if (u.searchParams.get('brief') === '1') return NextResponse.json({ ok: true, market: m, builtAt: p.builtAt, sourceAt: p.sourceAt, rows: p.rows.length, checks: { ...p.checks, rejected: p.checks.rejected.length }, notes: p.notes });
    let t = TEXT.get(m);
    if (!t || t.at !== p.builtAt) { t = { at: p.builtAt, text: JSON.stringify({ ok: true, ...p }) }; TEXT.set(m, t); }
    return sendText(req, { text: t.text, contentType: 'application/json; charset=utf-8', etag: etagFor('guidance-board', m, p.builtAt), cacheControl: 'private, no-cache', compressKey: `guidance-board|${m}|${p.builtAt}` });
  } catch (e) {
    return NextResponse.json({ ok: false, market: m, error: 'The board could not be read. Try again in a minute.', detail: String((e as Error)?.message || e).slice(0, 160) }, { status: 503 });
  }
}

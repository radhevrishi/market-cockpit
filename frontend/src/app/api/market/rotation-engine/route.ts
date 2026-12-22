// zzz1424 — GET /api/market/rotation-engine?market=us|india → the whole Rotation & Leadership payload for one market (market bar, every
// liquid stock with its score parts, themes and industry groups, daily feed, lists, track record). The page filters in the browser.
import { NextResponse } from 'next/server';
import { getRotation } from '@/lib/rotation-engine/server';
import { etagFor, sendText } from '@/lib/server-memo';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TEXT = new Map<string, { at: string; text: string }>();

export async function GET(req: Request) {
  const url = new URL(req.url);
  const m = url.searchParams.get('market') === 'us' ? 'US' as const : 'IN' as const;
  try {
    const r = await getRotation(m, url.searchParams.get('refresh') === '1');
    const p = r.value;
    let t = TEXT.get(m);
    if (!t || t.at !== p.builtAt) { t = { at: p.builtAt, text: JSON.stringify({ ok: true, ...p }) }; TEXT.set(m, t); }
    if (url.searchParams.get('brief') === '1') return NextResponse.json({ ok: true, market: m, session: p.session, builtAt: p.builtAt, state: p.bar.state, stocks: p.stocks.length, groups: p.groups.length, signals: p.feed[0]?.sig.length ?? 0 });
    return sendText(req, { text: t.text, contentType: 'application/json; charset=utf-8', etag: etagFor('rotation-engine', m, p.builtAt), cacheControl: 'private, no-cache', compressKey: `rotation-engine|${m}|${p.builtAt}` });
  } catch (e) {
    return NextResponse.json({ ok: false, market: m, error: 'The page data is being built. Try again in a minute.', detail: String((e as Error)?.message || e).slice(0, 160) }, { status: 503 });
  }
}

// zzz1455 — GET /api/v1/results-book?market=IN|US: every result of the season, newest per company, scored and ranked (lib/results-book-server).
// ?view=conviction: only the names that meet his Conviction Beats criteria, in the page's order (Command Center, Home, Cockpit).
// ?ticker=X: one company with everything known about its result. ?view=bench: the top grades as the browser's own Conviction Beats copy
// stores them. ?view=status: how complete and how fresh it is, without the rows. Read-only; the list is kept current by the light job `results-book`.
import { NextResponse } from 'next/server';
import { getBook } from '@/lib/results-book-server';
import { etagFor, sendText } from '@/lib/server-memo';
import { BOOK_DAYS, isTop, listItem } from '@/lib/results-book';
import { picksFrom } from '@/lib/results-picks';
import { BENCH_KEY, US_BENCH_KEY_UPSERT } from '@/lib/server-bench-upsert';
import { usBenchFields } from '@/lib/conviction-beats-us';
import { kvGet } from '@/lib/kv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const text: Record<string, { v: string; body: string }> = {};
const bench: Record<string, { v: string; body: string }> = {};
const picks: Record<string, { v: string; body: string }> = {};
/** a top-grade card without its long texts and nested parts: what lib/conviction-beats(-us) keeps in the browser */
function browserCard(c: any, m: 'IN' | 'US'): any {
  const o: any = m === 'US' ? usBenchFields(c) : { ...c };
  for (const [k, v] of Object.entries(o)) if (v == null || (typeof v === 'string' && v.length > 200) || (typeof v === 'object' && !Array.isArray(v)) || (Array.isArray(v) && (v.length > 30 || typeof v[0] === 'object')) || k === 'close_30d') delete o[k];
  return o;
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, m = q.get('market') === 'US' ? 'US' as const : 'IN' as const;
  if (q.get('view') === 'bench') {
    const doc = await kvGet<any>(m === 'IN' ? BENCH_KEY : US_BENCH_KEY_UPSERT).catch(() => null);
    if (!Array.isArray(doc?.entries) || !doc.entries.length) return NextResponse.json({ ok: false, error: 'list not available' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    const v = `${doc.updatedAt}|${doc.entries.length}`;
    if (bench[m]?.v !== v) bench[m] = { v, body: JSON.stringify({ ok: true, market: m, updatedAt: doc.updatedAt, complete: doc.built_by === 'results-book', from: new Date(Date.now() - (BOOK_DAYS - 5) * 86_400_000).toISOString().slice(0, 10), entries: doc.entries.map((c: any) => browserCard(c, m)) }) };
    return sendText(req, { text: bench[m].body, contentType: 'application/json', etag: etagFor('results-bench', m, v), cacheControl: 'private, no-cache', compressKey: `results-bench|${m}|${v}` });
  }
  const b = await getBook(m).catch(() => null);
  if (!b) return NextResponse.json({ ok: false, error: 'The results list is being built. Try again in a minute.' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' } });
  if (q.get('view') === 'conviction') {
    if (picks[m]?.v !== b.v) picks[m] = { v: b.v, body: JSON.stringify({ ok: true, market: m, at: b.builtAt, rows: picksFrom(b.rows) }) };
    return sendText(req, { text: picks[m].body, contentType: 'application/json', etag: etagFor('results-picks', m, b.v), cacheControl: 'private, no-cache', compressKey: `results-picks|${m}|${b.v}` });
  }
  if (q.get('view') === 'status') {
    const n = (t: string) => b.rows.filter((r) => r.tier === t).length;
    return NextResponse.json({ ok: true, market: m, builtAt: b.builtAt, pricesAt: b.pricesAt, season: b.season, results: b.rows.length, top: b.rows.filter((r) => isTop(r.tier)).length,
      tiers: { BLOCKBUSTER: n('BLOCKBUSTER'), STRONG: n('STRONG'), MIXED: n('MIXED'), AVOID: n('AVOID') }, days: b.days.length, from: b.days[0]?.d ?? null, to: b.days[b.days.length - 1]?.d ?? null, anchors: b.anchors, unread: b.unread, log: b.log.slice(0, 20) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const one = String(q.get('ticker') || '').toUpperCase().replace(/^(NSE|BSE|US|NASDAQ|NYSE):/, '');
  if (one) {
    const row = b.rows.find((r) => r.t === one);
    return NextResponse.json(row ? { ok: true, market: m, row, log: b.log.filter((c) => c.t === one).slice(0, 5) } : { ok: false, error: `${one} has no graded result in the last ${BOOK_DAYS} days` }, { status: row ? 200 : 404, headers: { 'Cache-Control': 'private, max-age=60' } });
  }
  if (text[m]?.v !== b.v) text[m] = { v: b.v, body: JSON.stringify({ ...b, rows: b.rows.map(listItem) }) };
  return sendText(req, { text: text[m].body, contentType: 'application/json', etag: etagFor('results-book', m, b.v, 'quarters-v2'), cacheControl: 'private, no-cache', compressKey: `results-book|quarters-v2|${m}|${b.v}` });
}

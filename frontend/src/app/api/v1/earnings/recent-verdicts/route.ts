import { after, NextResponse } from 'next/server';
import { gradedKey } from '@/lib/graded-cache-key';
import { overlayInGuideLines } from '@/lib/in-guide-check';
import { todayLiveKey, TODAY_LIVE_FRESH_SECONDS } from '@/lib/india-results-filing';
import { isRedisAvailable, kvMGet, kvSetNX } from '@/lib/kv';
import { istToday } from '@/lib/market-hours';
import { railwaySelfFetch } from '@/lib/railway-self-fetch';
import { recentVerdicts, verdictDates, type FilingFeed, type RecentVerdictsAnswer } from '@/lib/recent-verdicts';
import { restoreSavedBook } from '@/lib/results-book-server';
import { reviewedRevisions } from '@/lib/reviewed-revisions';
import { cachedRoute } from '@/lib/server-memo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function liveFeed(origin: string, date: string): Promise<FilingFeed | null> {
  try {
    const res = await railwaySelfFetch(`${origin}/api/v1/earnings/today-live?date=${date}`, {
      cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
    const data = res.ok ? await res.json() : null;
    return data?.date === date && !data.error && Array.isArray(data.filings) ? data : null;
  } catch { return null; }
}

// The normal day grader owns enrichment, deduplication and all writes. Share one
// rebuild between visitors. Revisions never go through the new-quarter grader.
async function refreshMissing(origin: string, today: string, rows: RecentVerdictsAnswer['rows']) {
  if (!isRedisAvailable() || !rows.some(r => r.filing_date === today && !r.revised && !r.tier)) return;
  if (!await kvSetNX(`home:grade-recheck:${today}`, Date.now(), 240)) return;
  const res = await railwaySelfFetch(`${origin}/api/v1/earnings/graded?date=${today}&force=1&refetch=1`, {
    cache: 'no-store', signal: AbortSignal.timeout(240_000),
  });
  await res.body?.cancel();
}

async function read(origin: string, today: string) {
  const dates = verdictDates(today);
  const [values, book] = await Promise.all([
    kvMGet([...dates.map(gradedKey), ...dates.map(todayLiveKey)]),
    // A cold Home request must never start a full-season build.
    restoreSavedBook('IN'),
  ]);
  const stored: FilingFeed | null = values[dates.length] || null;
  const fresh = stored && !stored.error && Date.now() - Date.parse(stored.fetched_at) < TODAY_LIVE_FRESH_SECONDS * 1000;
  const live = fresh ? Promise.resolve(stored) : liveFeed(origin, today);
  const [feed, days] = await Promise.all([
    // Let a slow exchange poll finish after the response. Its result will be
    // stored by today-live and the next Home poll will pick it up.
    fresh ? live : Promise.race([live, new Promise<null>(resolve => setTimeout(() => resolve(null), 1500))]),
    Promise.all(dates.map(async (date, i) => ({
      date, graded: await overlayInGuideLines(values[i], { quiet: true }),
      feed: (values[dates.length + i] || null) as FilingFeed | null,
    }))),
  ]);
  const reviewed = reviewedRevisions(book);
  if (feed) days[0].feed = feed;
  const rows = recentVerdicts(days, book, reviewed);
  after(async () => {
    try {
      const updated = await live;
      const latest = updated && !feed ? recentVerdicts([{ ...days[0], feed: updated }], book, reviewed) : rows;
      await refreshMissing(origin, today, latest);
    } catch (e) { console.warn('[recent-verdicts] refresh failed', e); }
  });
  return NextResponse.json<RecentVerdictsAnswer>({ ok: true, today, at: new Date().toISOString(), rows, feedOk: !!feed });
}

export async function GET(req: Request) {
  const today = istToday();
  return cachedRoute(req, {
    key: `recent-verdicts|${today}`, freshMs: 20_000, staleMs: 0, cacheControl: 'private, no-store',
    handler: () => read(new URL(req.url).origin, today),
  });
}

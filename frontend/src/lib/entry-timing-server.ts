// zzz1472 — the entry prices of a company's newest result or raised guidance (lib/entry-timing). Reads what the results book and the
// Raise board have stored; only the daily prices of the asked companies are read (the shared, cached series). No AI.
import { getBook, dailyBars, bookIndex } from './results-book-server';
import { LARGE } from './results-book-compose';
import { getSnapshot } from './screener/snapshot-cache';
import { readBoard } from './guidance-board/server';
import { anchorOf, type BookMarket } from './results-book';
import { ENTRY_WINDOW, entryHeadline, entryWords, levelsOf, pathOf, raiseGroup, resultGroup, sessionsSince, stepOf, STEP, type EntryGroup, type EntryLevels, type EntryPath, type EntryStep, type EntryWords, trendDown, DOWN_HEAD } from './entry-timing';

export interface EntryPlan {
  t: string; c: string; market: BookMarket;
  /** what the plan is about */ on: 'result' | 'raise'; date: string; tier: string | null;
  group: EntryGroup; step: EntryStep; label: string; tone: string; note: string; head: string;
  /** a buy on this news is still a question: good result or raise, inside the 20 sessions, jump not given back, not run away, trend not down */ open: boolean; /** the site's trend rule says wait */ down: boolean;
  px: number; pxOn: string | null; sessions: number | null; left: number | null; x: number | null;
  levels: EntryLevels; path: EntryPath; words: EntryWords;
}
interface News { t: string; c: string; on: 'result' | 'raise'; date: string; tm: string | null; tier: string | null; mc: number | null; group: (x: number | null) => EntryGroup }

/** The newest result, or a raised guidance when it is newer (USA: also when both came together; raises in India could not be tested). */
export function pickNews(m: BookMarket, res: News | null, raise: News | null): News | null {
  if (!res || !raise) return res || raise;
  const days = (Date.parse(raise.date) - Date.parse(res.date)) / 86_400_000;
  return days > 4 || (m === 'US' && days >= -4) ? raise : res;
}

const why = { none: 'no graded result and no raised guidance in the last months', wait: 'the first session on the news has not closed yet', px: 'prices could not be read' } as const;
export type EntryAnswer = { t: string; plan: EntryPlan } | { t: string; plan: null; why: string };

export async function entryPlans(m: BookMarket, tickers: readonly string[]): Promise<EntryAnswer[]> {
  const ask = [...new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))].slice(0, 40);
  const [book, board, snap, ix] = await Promise.all([getBook(m).catch(() => null), readBoard(m).catch(() => null), getSnapshot(m).catch(() => null), bookIndex(m).catch(() => null)]);
  const want = new Set(ask), rows = new Map((book?.rows || []).filter((r) => want.has(r.t)).map((r) => [r.t, r]));
  const live = new Map<string, any>((snap?.rows || []).filter((r: any) => want.has(String(r.t).toUpperCase())).map((r: any) => [String(r.t).toUpperCase(), r]));
  const days = ix ? [...ix.big.keys()] : [];
  const one = async (t: string): Promise<EntryAnswer> => {
    const r = rows.get(t), g = (board?.rows || []).filter((x) => x.t === t).sort((a, b) => (a.d < b.d ? 1 : -1))[0], s = live.get(t), mc = s?.mc ?? r?.mc ?? g?.mc ?? null;
    const news = pickNews(m,
      r ? { t, c: r.c, on: 'result', date: r.fd, tm: r.tm, tier: r.tier, mc, group: (x) => resultGroup(r, x) } : null,
      // only when the newest word on guidance is a raise: a later cut or repeat ends it
      g && g.k === 'RAISE' ? { t, c: g.n, on: 'raise', date: g.d, tm: null, tier: r && Math.abs(Date.parse(r.fd) - Date.parse(g.d)) < 5 * 86_400_000 ? r.tier : null, mc, group: () => raiseGroup(m) } : null);
    if (!news) return { t, plan: null, why: why.none };
    const bars = await dailyBars(m, t).catch(() => null);
    if (!bars?.length || !ix) return { t, plan: null, why: why.px };
    const today = new Date(Date.now() + (m === 'IN' ? 330 : -300) * 60_000).toISOString().slice(0, 10);
    const a = anchorOf(bars, (mc ?? 0) >= LARGE[m] ? ix.big : ix.small, { fd: news.date, tm: news.tm }, m), l = levelsOf(a);
    if (!a) return { t, plan: null, why: Date.parse(today) - Date.parse(news.date) < 6 * 86_400_000 ? why.wait : why.px };
    if (!l) return { t, plan: null, why: why.px };
    const last = bars[bars.length - 1], px = s?.px > 0 && Math.abs(s.px / last.c - 1) < 0.35 ? s.px : last.c;
    const n = sessionsSince(days.length ? days : bars.map((b) => b.d), l.d), group = news.group(a.x), step = stepOf(l, px, n);
    const fits = group !== 'OTHER' && group !== 'RAISE_IN' && (step === 'PULL' || step === 'FIRST' || step === 'ABOVE'), down = trendDown(s?.twSt, px, s?.sma200);
    return { t, plan: {
      t, c: news.c, market: m, on: news.on, date: news.date, tier: news.tier, group, step, label: STEP[step].label, tone: (group === 'OTHER' || (fits && down)) && STEP[step].tone === 'good' ? 'dim' : STEP[step].tone, note: STEP[step].note, head: fits && down ? DOWN_HEAD : entryHeadline(group, m, step),
      open: fits && !down, down: fits && down,
      px: Math.round(px * 100) / 100, pxOn: px === last.c ? last.d : snap?.builtAt ?? null, sessions: n, left: n == null ? null : Math.max(0, ENTRY_WINDOW - n), x: a.x, levels: l, path: pathOf(bars, l), words: entryWords(group, m),
    } };
  };
  const out: EntryAnswer[] = new Array(ask.length); let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < ask.length) { const k = i++; out[k] = await one(ask[k]); } }));
  return out;
}

// zzz1450 — job `india-coverage`: puts every India result on its own day and adds the ones that are missing (rules: lib/india-coverage.ts).
//   1. every stored day of the season is read; a card on the wrong day moves to the day it was filed (share move recalculated for that day);
//   2. every company with figures for the newest quarter (stock screener list), every company on the results calendar: is there a card?
//   3. the missing ones are graded in small groups (GET earnings/graded?cover=1, which stores nothing) and put on their day;
//   4. what is still missing is kept by name with the reason (KV REPORT_KEY → /api/v1/earnings/coverage?summary=1 and the Earnings page).
// A day is copied once before it is changed (BACKUP_KEY, 60 days). Sources: stored data + the same reads as every grade. No AI, no messages.
import { isNseSession } from './nse-day-file';
import { dbQuery } from './db';
import { kvGet, kvSet } from './kv';
import { gradedKey, GRADED_CACHE_VERSION } from './graded-cache-key';
import { clearGradedSessionMemo, gradedSessions } from './graded-session-index';
import { regradeIndiaCard } from './india-regrade';
import { BENCH_KEY, BENCH_TTL_S, upsertServerBench } from './server-bench-upsert';
import { forgetCachedRoute } from './server-memo';
import { swrForget } from './swr-cache';
import { yieldToServer } from './screener/yield';
import { BSE_CODES_KEY, INDIA_BSE_CODES } from '@/data/india-bse-codes';
import { pickScreenerByName, storedSlug } from './screener-slug-pick';
import { fyQuarterLabelForEnd } from './india-results-filing';
import {
  COVER_ASK_KEY, LATE_LISTING_DAYS, TIERS, cardKey, cardOnDay, cardsOf, changeDay, dueAgain, endOfHeader, endOfLabel, findMissing, fixOtherDayNotes, hasFigures, hubDaysFor, openWhy, plusDays,
  reactionOf, rightDayOf, type Bar, type HubDays, type HubRow, type Missing, type SeenCard, type Tried,
} from './india-coverage';

export const REPORT_KEY = 'india-coverage:v1';
const TRIED_KEY = 'india-coverage:tried:v1';
const NAMES_KEY = 'india-coverage:names:v1';
const BACKUP_KEY = (d: string) => `graded-backup:cov1:${d}`;
const DAY_TTL = 365 * 86_400;
const MOVE_DAYS = 100, GROUP = 8;

export interface CoverageReport {
  at: string; quarter: string | null; expected: number; shown: number;
  moved: number; added: Array<{ t: string; day: string }>;
  /** companies whose figures are out and that still have no card */
  waiting: Array<{ t: string; n: string | null; quarter: string; day: string | null; why: string; mc: number | null }>;
  /** calendar companies outside the screener list, no figures from any source yet */
  small: Array<{ t: string; day: string | null; why: string }>;
  notes: string[];
}
type Read = (path: string) => Promise<any | null>;
const up = (v: unknown) => String(v ?? '').toUpperCase();

async function saveDay(date: string, before: any, after: any): Promise<void> {
  if (before?.by_tier && cardsOf(before).length) {
    const k = BACKUP_KEY(date);
    if (!(await kvGet<any>(k))) await kvSet(k, before, 60 * 86_400);
  }
  await kvSet(gradedKey(date), after, DAY_TTL);
  await swrForget(`graded-swr:${gradedKey(date)}`);
  forgetCachedRoute(`graded|${gradedKey(date)}`);
}

/** NSE's stored day files from `from` on, only the companies asked for, oldest first. */
async function dayFiles(from: string, today: string, want: ReadonlySet<string>): Promise<Array<{ d: string; px: Record<string, Bar> }>> {
  const { nseDayRatios } = await import('./screener/in-build');
  const out: Array<{ d: string; px: Record<string, Bar> }> = [];
  for (let d = from; d <= today; d = plusDays(d, 1)) {
    if (!isNseSession(d)) continue;   // zzz1500
    const read = () => dbQuery<{ data: Record<string, Bar> }>(`SELECT data FROM sec_frame_cache WHERE key = $1`, [`nse-bhav:${d}`]).catch(() => []);
    let rows = await read();
    if (!rows[0]) { await nseDayRatios(d).catch(() => null); rows = await read(); }
    const px: Record<string, Bar> = {};
    for (const t of want) { const b = rows[0]?.data?.[t]; if (Array.isArray(b)) px[t] = b; }
    if (Object.keys(px).length) out.push({ d, px });
    await yieldToServer();
  }
  return out;
}

/** The first results filing per company in our exchange archive since `from`. */
async function archiveDays(from: string): Promise<Map<string, string>> {
  const rows = await dbQuery<{ symbol: string; d: string }>(`SELECT symbol, MIN(d)::text AS d FROM filing_archive WHERE market = 'IN' AND kind = 'RESULTS' AND d > $1 GROUP BY symbol`, [from]).catch(() => []);
  return new Map(rows.map((r) => [up(r.symbol), String(r.d).slice(0, 10)]));
}

/** zzz1451 — calendar companies whose ticker has no page (BSE only): their page is looked up by the exact full name, one at a time, and kept
 *  where the results reader looks (screener-slug:v4). A company not found is asked again after a week. Returns the tickers found now. */
/** zzz1458 — a BSE-only company's page stands under its BSE code: note the code as the page of this ticker. Returns the ones that are new. */
async function pagesByCode(list: Missing[]): Promise<Set<string>> {
  const fromCalendar: Record<string, string> = (await kvGet<any>(BSE_CODES_KEY).catch(() => null)) || {};
  const fresh = new Set<string>();
  for (const m of list) {
    const code = INDIA_BSE_CODES.get(m.t) || fromCalendar[m.t]; if (!code || !/^\d{5,7}$/.test(code)) continue;
    const key = `screener-slug:v4:${m.t}`; if (storedSlug(await kvGet<unknown>(key).catch(() => null)) === code) continue;
    await kvSet(key, code, 180 * 86_400); fresh.add(m.t);
  }
  return fresh;
}

async function pagesByName(list: Missing[], nowMs: number, budgetMs: number): Promise<{ found: Set<string>; silent: string | null }> {
  const known: Record<string, { at: number; slug: string }> = (await kvGet<any>(NAMES_KEY).catch(() => null)) || {};
  const found = new Set<string>(); const end = Date.now() + budgetMs; let failed = 0, asked = 0, answer = '';
  for (const m of list) {
    if (!m.n || Date.now() > end || failed >= 4) continue;
    const k = known[m.t]; if (k && (k.slug !== '-' || nowMs - k.at < 7 * 86_400_000)) continue;
    try {
      const q = m.n.replace(/\b(ltd|limited)\b\.?/gi, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
      const res = await fetch(`https://www.screener.in/api/company/search/?q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      const j: any = res.ok ? await res.json().catch(() => null) : null;
      const hits = Array.isArray(j) ? j : Array.isArray(j?.companies) ? j.companies : null;
      if (!hits) { failed++; answer = `HTTP ${res.status}`; await new Promise((r) => setTimeout(r, 3000)); continue; }
      failed = 0; asked++;
      const hit = pickScreenerByName(m.n, hits);
      known[m.t] = { at: nowMs, slug: hit?.slug || '-' };
      if (hit) { await kvSet(`screener-slug:v4:${m.t}`, hit.slug, 180 * 86_400); found.add(m.t); }
    } catch (e: any) { failed++; answer = e?.name === 'TimeoutError' ? 'no answer in 8 s' : 'network error'; }
    await new Promise((r) => setTimeout(r, 400));
  }
  if (asked) await kvSet(NAMES_KEY, known, 180 * 86_400);
  return { found, silent: failed >= 4 ? answer : null };
}

export async function runIndiaCoverage(read: Read, opts: { budgetMs?: number; now?: number } = {}): Promise<CoverageReport> {
  const t0 = Date.now(), budget = opts.budgetMs ?? 15 * 60_000, left = () => budget - (Date.now() - t0);
  const nowMs = opts.now ?? t0; const today = new Date(nowMs + 330 * 60_000).toISOString().slice(0, 10);
  const notes: string[] = [];

  // the results calendar, months back to the start of the season
  const hubRows: HubRow[] = []; let hubOk = true;
  for (let m = plusDays(today, -MOVE_DAYS).slice(0, 7); m <= today.slice(0, 7); m = plusDays(`${m}-28`, 5).slice(0, 7)) {
    const j = await read(`/api/market/earnings?market=india&month=${m}`);
    if (Array.isArray(j?.results)) for (const r of j.results) hubRows.push({ ticker: r.ticker, resultDate: r.resultDate, quality: r.quality, quarter: r.quarter, company: r.company });
    else { hubOk = false; notes.push(`calendar ${m} not read`); }
  }
  const hubMemo = new Map<string, Map<string, HubDays>>();
  const hubFor = (end: string) => { let h = hubMemo.get(end); if (!h) hubMemo.set(end, h = hubDaysFor(hubRows, end)); return h; };

  const { getSnapshot } = await import('./screener/snapshot-cache');
  const snap = await getSnapshot('IN'); if (!snap?.rows?.length) notes.push('stock list not read');
  const listedOn = new Map<string, string>();   // ticker|quarter end → the day screener.in had its figures
  for (const r of (snap?.rows || []) as any[]) { const e = endOfHeader(r?.q); if (e && typeof r.earnD === 'number') listedOn.set(`${up(r.t)}|${e}`, new Date(r.earnD * 86_400_000).toISOString().slice(0, 10)); }

  // 1. cards on the wrong day. Today is left alone: it is still being built.
  const moves: Array<{ from: string; day: string; basis: string; card: any }> = [];
  if (hubOk) for (let d = plusDays(today, -MOVE_DAYS); d < today; d = plusDays(d, 1)) {
    const p = await kvGet<any>(gradedKey(d)).catch(() => null);
    for (const c of cardsOf(p)) {
      const end = endOfLabel(c.quarter); if (!end) continue;
      const r = rightDayOf(c, d, hubFor(end).get(up(c.ticker)), today, listedOn.get(`${up(c.ticker)}|${end}`));
      if (r) moves.push({ from: d, day: r.day, basis: r.basis, card: c });
    }
    await yieldToServer();
  }
  if (moves.length) { await moveCards(moves, today); clearGradedSessionMemo(); }

  // 2. who is missing. A day that could not be read means "do not know": nothing is added then.
  const days: string[] = []; for (let i = 0; i <= LATE_LISTING_DAYS; i++) days.push(plusDays(today, -i));
  const s = await gradedSessions(days);
  if (s.unread.length) notes.push(`${s.unread.length} days not read, nothing added this time`);
  const seen: SeenCard[] = s.sessions.flatMap((x) => x.rows.map((r) => ({ t: r.t, c: r.c, q: r.q, fig: r.fig })));
  const archive = await archiveDays(plusDays(today, -MOVE_DAYS));
  const f = findMissing((snap?.rows || []) as any, seen, hubFor, archive, today);

  // 3. grade them, biggest first
  const tried: Record<string, Tried> = (await kvGet<any>(TRIED_KEY).catch(() => null)) || {};
  const key = (m: Missing) => `${m.t}|${m.end}`;
  const added: CoverageReport['added'] = [];
  if (!s.unread.length && hubOk) {
    const own = new Set(((snap?.rows || []) as any[]).map((r) => up(r?.t)));   // these have a page under their ticker
    const noPage = f.missing.filter((m) => m.day && !m.known && !own.has(m.t));
    const byCode = await pagesByCode(noPage);
    const calendarCodes: Record<string, string> = (await kvGet<any>(BSE_CODES_KEY).catch(() => null)) || {};
    const byName = await pagesByName(noPage.filter((m) => !INDIA_BSE_CODES.has(m.t) && !calendarCodes[m.t]), nowMs, Math.min(4 * 60_000, left() / 3));
    if (byName.silent) notes.push(`company search did not answer (${byName.silent})`);
    for (const m of f.missing) if (byName.found.has(m.t) || byCode.has(m.t)) delete tried[key(m)];   // a page now: read it today
    const due = f.missing.filter((m) => m.day && dueAgain(m, tried[key(m)], nowMs));
    const groups: Missing[][] = [];
    for (const known of [true, false]) {                         // figures known to be out come first
      const by = new Map<string, Missing[]>(); for (const m of due) if (m.known === known) by.set(m.day!, [...(by.get(m.day!) || []), m]);
      for (const list of by.values()) for (let i = 0; i < list.length; i += GROUP) groups.push(list.slice(i, i + GROUP));
    }
    for (const g of groups) {
      if (left() < 3.5 * 60_000) { notes.push('more companies next run'); break; }
      const day = g[0].day!;
      await kvSet(COVER_ASK_KEY(day), { at: new Date().toISOString(), rows: g.map((m) => ({ t: m.t, n: m.n, quarter: m.quarter })) }, 900);
      const ans = await read(`/api/v1/earnings/graded?date=${day}&cover=1`);
      const got = cardsOf(ans).filter(hasFigures);
      const on: any[] = [];
      if (got.length) {
        const bars = await dayFiles(day, today, new Set(got.map((c) => up(c.ticker))));
        for (const c of got) {
          const m = g.find((x) => x.t === up(c.ticker));
          on.push({ ...cardOnDay(c, day, m?.dayBasis || 'calendar', reactionOf(c.ticker, day, bars), (x) => regradeIndiaCard(x, GRADED_CACHE_VERSION)), day_was: null, covered_at: new Date().toISOString() });
        }
        const before = await kvGet<any>(gradedKey(day));
        const r = changeDay(before, day, new Set(), on);
        await saveDay(day, before, r.payload);
        await upsertServerBench({ by_tier: Object.fromEntries(TIERS.map((t) => [t, r.added.filter((c) => c.tier === t)])) }, day);
        for (const c of on) added.push({ t: up(c.ticker), day });
      }
      const ok = new Set(on.map((c) => up(c.ticker)));
      for (const m of g) {
        if (ok.has(m.t)) { delete tried[key(m)]; continue; }
        const why = (ans?._dropped || []).find((x: any) => up(x?.ticker) === m.t)?.reason;
        tried[key(m)] = { at: new Date().toISOString(), n: (tried[key(m)]?.n || 0) + 1, why: ans ? String(why || 'no figures from any source yet').slice(0, 200) : 'the grading read did not answer' };
      }
      await kvSet(TRIED_KEY, tried, 120 * 86_400);
    }
  }
  clearGradedSessionMemo();

  // 4. the report
  const done = new Set(added.map((a) => a.t));
  const open = f.missing.filter((m) => !done.has(m.t));
  const why = (m: Missing) => (!m.day ? 'new listing: no results filing found yet, result day not known' : tried[key(m)]?.why || 'next run');
  const newest = [...new Set(f.missing.map((m) => m.end))].sort().pop() || endOfLabel(seen.map((x) => x.q).filter((q) => endOfLabel(q)).sort((a, b) => (endOfLabel(a)! < endOfLabel(b)! ? 1 : -1))[0]);
  const report: CoverageReport = {
    at: new Date().toISOString(), quarter: fyQuarterLabelForEnd(newest), expected: f.expected, shown: f.expected - open.filter((m) => m.known).length, moved: moves.length, added,
    waiting: open.filter((m) => m.known).map((m) => ({ t: m.t, n: m.n, quarter: m.quarter, day: m.day, why: why(m), mc: m.mc })),
    small: open.filter((m) => !m.known).map((m) => ({ t: m.t, day: m.day, why: why(m) })), notes,
  };
  if (snap?.rows?.length) await kvSet(REPORT_KEY, report, 30 * 86_400);
  return report;
}

/** Puts each card on its day first, then takes it off the wrong one: a stop in between leaves two copies, never none. */
async function moveCards(moves: Array<{ from: string; day: string; basis: string; card: any }>, today: string): Promise<void> {
  const bars = await dayFiles(moves.reduce((m, x) => (x.day < m ? x.day : m), today), today, new Set(moves.map((m) => up(m.card.ticker))));
  const on = new Map<string, any[]>(), off = new Map<string, Set<string>>(), movedTo = new Map<string, string>(), was = new Map<string, any>();
  let i = 0;
  for (const m of moves) {
    const c = cardOnDay(m.card, m.day, m.basis, reactionOf(m.card.ticker, m.day, bars), (x) => regradeIndiaCard(x, GRADED_CACHE_VERSION));
    const t = up(c.ticker);
    on.set(m.day, [...(on.get(m.day) || []), c]);
    if (!off.has(m.from)) off.set(m.from, new Set()); off.get(m.from)!.add(cardKey(m.card));
    movedTo.set(`${t}|${endOfLabel(c.quarter)}`, m.day); was.set(`${t}|${m.from}`, c);
    if (++i % 50 === 0) await yieldToServer();
  }
  for (const [day, cards] of on) {
    const before = await kvGet<any>(gradedKey(day));
    const r = changeDay(before, day, new Set(), cards);
    await saveDay(day, before, r.payload); await yieldToServer();
  }
  for (const [day, gone] of off) {
    const before = await kvGet<any>(gradedKey(day)); if (!before?.by_tier) continue;
    // only the cards that were wrong there: a card put on this day a moment ago stays
    const stays = new Set((on.get(day) || []).map(cardKey));
    await saveDay(day, before, changeDay(before, day, new Set([...gone].filter((t) => !stays.has(t))), []).payload); await yieldToServer();
  }
  for (let d = plusDays(today, -MOVE_DAYS); d <= today; d = plusDays(d, 1)) {
    const p = await kvGet<any>(gradedKey(d)).catch(() => null); if (!p?.by_tier) continue;
    const x = fixOtherDayNotes(p, d, movedTo); if (x) await saveDay(d, p, x);
    await yieldToServer();
  }
  // the Conviction bench holds a copy of the card with its old day
  const doc = await kvGet<any>(BENCH_KEY).catch(() => null);
  if (Array.isArray(doc?.entries)) {
    let n = 0;
    const entries = doc.entries.flatMap((e: any) => {
      const c = was.get(`${up(e?.ticker)}|${String(e?.filing_date || '').slice(0, 10)}`); if (!c) return [e];
      n++; return c.tier === 'BLOCKBUSTER' || c.tier === 'STRONG' ? [{ ...c, seen_date: c.filing_date }] : [];
    });
    if (n) await kvSet(BENCH_KEY, { ...doc, entries, count: entries.length, updatedAt: new Date().toISOString() }, BENCH_TTL_S);
  }
}

export async function readCoverage(): Promise<CoverageReport | null> {
  try {
    const r = await kvGet<CoverageReport>(REPORT_KEY);
    if (!r) return null;
    const plain = <T extends { day: string | null; why: string }>(rows: T[] | undefined): T[] => (rows || []).map((x) => ({ ...x, why: openWhy(x.why, x.day) }));   // zzz1461: worded when read, so "just filed" turns into "late filer" by itself
    return { ...r, waiting: plain(r.waiting), small: plain(r.small) };
  } catch { return null; }
}

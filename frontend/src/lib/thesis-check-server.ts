// Why I own it, server part: the owner's holdings (server copy), the stored figures of each, and the reasons. Stored data only: no AI call,
// no outside read. A source that does not answer is named and never read as "nothing wrong". Logs carry no tickers.
import { getSnapshot } from './screener/snapshot-cache';
import { forensicLender, readForensic } from './forensic-risk';
import { kvGetStrict, kvSet } from './kv';
import { getUserState } from './user-state-store';
import { vaultValue } from './owner-briefs/common';
import { readIndiaHoldings } from './portfolio-durable';
import { seriesBase } from './holding-twins';
import { normSymbol } from './portfolio-symbols';
import { alertsOf, entryOf, thesisKey, type HoldingFacts, type Mk, type ThesisAlert, type ThesisFacts } from './thesis-check';
import type { ThesisEntry } from './thesis-store';

const MK: Mk[] = ['IN', 'US'];
export const AUTO_KEY = 'thesis:auto:v2';   // v1 lived for one hour and named results as business changes
/** a holding away this long and back again is a new decision: its automatic reason is drafted anew */
const GONE_DAYS = 10;
export interface AutoStore { v: 1; day: string; by: Record<string, ThesisEntry & { held: string }> }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const norm = (s: unknown) => String(s || '').toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/i, '').replace(/-(BE|BZ|SM|ST)$/, '').trim();
interface Held { m: Mk; t: string; qty: number; n?: string }

export async function readHeld(m: Mk, india = readIndiaHoldings): Promise<{ held: Held[]; left: string[] }> {
  const add = (xs: Held[]) => { const by = new Map<string, Held>(); for (const x of xs) { const p = by.get(x.t); if (p) p.qty += x.qty; else by.set(x.t, { ...x }); } return [...by.values()]; };
  if (m === 'US') {
    const { readUsBook, US_BOOK_OWNER } = await import('./us-book-store'), r = await readUsBook(US_BOOK_OWNER);
    if (r.error) throw new Error('US book');
    const hs = (r.book.holdings || []).filter((h: any) => h?.ticker && Number(h.quantity) > 0), us = (h: any) => h.listing == null || h.listing === 'US';
    return { held: add(hs.filter(us).map((h: any) => ({ m, t: norm(h.ticker), qty: Number(h.quantity) }))), left: hs.filter((h: any) => !us(h)).map((h: any) => `${h.ticker} (${h.listing})`) };
  }
  const rows = await india();
  const held = rows.flatMap((h) => {
    if ('market' in h && h.market === 'US') return [];
    const t = seriesBase(normSymbol(h.symbol)), qty = Number(h.quantity);
    return t && Number.isFinite(qty) && qty > 0 ? [{ m, t, qty }] : [];
  });
  return { held: add(held), left: [] };
}

/** The figures of the given companies, plus which sources failed. */
export async function factsFor(m: Mk, tickers: readonly string[], now = new Date()): Promise<{ by: Map<string, { n: string | null; f: ThesisFacts }>; fx: { eurUsd: number | null; usdInr: number | null } | null; failed: string[]; dataAt: string | null }> {
  const want = new Set(tickers), failed: string[] = [], land = m === 'IN' ? 'India' : 'USA';
  const read = async <T>(name: string, ms: number, f: () => Promise<T>): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([f(), new Promise<never>((_, bad) => { timer = setTimeout(() => bad(new Error('too slow')), ms); })]); }
    catch { failed.push(`${name} (${land})`); return null; } finally { clearTimeout(timer); }
  };
  const [snap, res, board, events] = await Promise.all([
    read('stock data', 20_000, async () => { const s = await getSnapshot(m); if (!s?.rows?.length) throw new Error('empty'); return s; }),
    read('result grades', 25_000, async () => (await (await import('./screener/latest-result-server')).getResultPayload(m, async () => null)).results as Record<string, any>),
    read('guidance changes', 10_000, async () => {
      const [{ readBoard }, { changeText }] = await Promise.all([import('./guidance-board/server'), import('./guidance-board/view')]);
      const b = await readBoard(m); if (!b) throw new Error('not built');
      const by = new Map<string, ThesisFacts['guide']>();
      for (const r of b.rows) { const t = r.t.toUpperCase(), p = by.get(t); if (want.has(t) && (r.k === 'RAISE' || r.k === 'CUT') && (!p || r.d > p.d)) by.set(t, { d: r.d, k: r.k, text: changeText(r), url: r.src.u }); }
      return { by, fx: b.fx };
    }),
    read('business changes', 15_000, async () => {
      const [{ loadReviewed }, { chanceOf }] = await Promise.all([import('./transformational/reviewed'), import('./transformational/core')]);
      const by = new Map<string, { s: number; e: NonNullable<ThesisFacts['event']> }>();
      for (const x of await loadReviewed(60, m, want)) { const t = x.ticker.toUpperCase(); const head = want.has(t) && !x.needsCheck ? businessNews(x.headline) : null; if (!head) continue; const s = chanceOf(x).score; if (s >= 50 && (by.get(t)?.s ?? 0) < s) by.set(t, { s, e: { d: (x.eventDate || x.sessionDate).slice(0, 10), head, url: x.sourceUrl ?? null } }); }
      return by;
    }),
  ]);
  const by = new Map<string, { n: string | null; f: ThesisFacts }>(), at = now.toISOString();
  for (const r of (snap?.rows || []) as any[]) {
    const t = String(r.t).toUpperCase(); if (!want.has(t)) continue;
    const fr = readForensic(r, m), x = res?.[t], da = num(r.debtAssetsQ) ?? num(r.debtAssetsA);
    // no quarterly figures in the stock data (foreign companies listed in the USA): the graded result has them
    const own = num(r.revQYoY) != null || num(r.epsQYoY) != null || !x;
    by.set(t, { n: r.n ?? null, f: { at, q: r.q ?? (own ? null : x?.q ?? null), rev: own ? num(r.revQYoY) : num(x?.s), eps: own ? num(r.epsQYoY) : num(x?.p), opm: num(r.opmTTM), opmFY: num(r.opmFY), debt: da == null ? null : Math.round(da * 100), lender: forensicLender(r.sec, r.ind), roce: num(r.roceTTM) ?? num(r.roceFY),
      fsc: fr.score, fscAt: fr.at, px: num(r.px), res: x?.d ? { d: String(x.d).slice(0, 10), q: x.q ?? null, g: x.g ?? null } : null, guide: board?.by.get(t) ?? null, event: events?.get(t)?.e ?? null } });
  }
  return { by, fx: board?.fx ?? null, failed, dataAt: snap?.builtAt ?? null };
}

export interface ThesisBook {
  ok: true; at: string; rows: Array<{ h: HoldingFacts; auto: ThesisEntry | null }>; extra: HoldingFacts[];
  /** holdings on other exchanges, not covered */ left: string[]; failed: string[]; dataAt: Record<Mk, string | null>;
}
/** A headline that only reports the quarter is no reason of its own: the growth figures already say it. */
export const businessNews = (head: string): string | null => (/\b(results?|quarter|Q[1-4]|H[12]|net income|net profit|PAT|EPS|operating margin)\b/i.test(head) ? null : head.length > 170 ? `${head.slice(0, 170).replace(/\s+\S*$/, '')} …` : head);
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** Pure: keeps the automatic reasons that exist, drafts the missing ones. Null = nothing to save. */
export function nextAuto(was: AutoStore | null, rows: ReadonlyArray<HoldingFacts>, day: string, complete: boolean): AutoStore | null {
  const by = { ...(was?.by || {}) }; let moved = !was || was.day !== day;
  for (const h of rows) {
    const k = thesisKey(h.m, h.t), old = by[k];
    if (old && daysBetween(old.held, day) <= GONE_DAYS) { if (old.held !== day) by[k] = { ...old, held: day }; continue; }
    // drafted only when every source answered: a reason written without the guidance source would miss the raise it stands on
    if (!h.f || !complete) continue;
    by[k] = { ...entryOf(h, h.f), held: day }; moved = true;
  }
  return moved ? { v: 1, day, by } : null;
}

let saving: Promise<unknown> = Promise.resolve();
/** `also` = companies with a saved reason that are not held now ("IN:ABC"). */
export async function thesisBook(also: readonly string[] = [], now = new Date()): Promise<ThesisBook> {
  const failed: string[] = [], left: string[] = [], extra: HoldingFacts[] = [], held: HoldingFacts[] = [], day = now.toISOString().slice(0, 10), dataAt: Record<Mk, string | null> = { IN: null, US: null };
  const bad: Record<Mk, boolean> = { IN: false, US: false };
  let fx: { eurUsd: number | null; usdInr: number | null } | null = null;
  const got = await Promise.all(MK.map(async (m) => {
    const book = await readHeld(m).catch(() => { failed.push(m === 'IN' ? 'your India holdings' : 'your US holdings'); return { held: [] as Held[], left: [] as string[] }; });
    const own = new Set(book.held.map((h) => h.t)), more = also.filter((x) => x.startsWith(`${m}:`)).map((x) => x.slice(3)).filter((t) => t && !own.has(t));
    const facts = own.size || more.length ? await factsFor(m, [...own, ...more], now) : null;
    if (facts) { failed.push(...facts.failed); bad[m] = facts.failed.length > 0; dataAt[m] = facts.dataAt; if (facts.fx?.eurUsd) fx = { eurUsd: facts.fx.eurUsd, usdInr: facts.fx.usdInr ?? fx?.usdInr ?? null }; }
    left.push(...book.left);
    return { m, book, more, facts };
  }));
  const rate = fx as { eurUsd: number | null; usdInr: number | null } | null;
  for (const { m, book, more, facts } of got) {
    const row = (t: string, qty: number): HoldingFacts => {
      const x = facts?.by.get(t), per = m === 'US' ? rate?.eurUsd ?? null : rate?.eurUsd && rate.usdInr ? rate.eurUsd * rate.usdInr : null;
      return { m, t, n: x?.n || t, eur: x?.f.px && per && qty ? (x.f.px * qty) / per : null, f: x?.f ?? null };
    };
    held.push(...book.held.map((h) => row(h.t, h.qty))); extra.push(...more.map((t) => row(t, 0)));
  }
  // one at a time: two pages opened together must not write two different starting points
  const job = saving.then(async () => {
    const was = await kvGetStrict<AutoStore>(AUTO_KEY);
    let next = nextAuto(was, held.filter((h) => h.m === 'IN'), day, !bad.IN) ?? was;
    next = nextAuto(next, held.filter((h) => h.m === 'US'), day, !bad.US) ?? next;
    if (next && next !== was && held.length) await kvSet(AUTO_KEY, next, 3650 * 86_400);
    return next;
  });
  saving = job.catch(() => undefined);
  const auto = await job.catch(() => { failed.push('the automatic reasons'); return null; });
  return { ok: true, at: now.toISOString(), rows: held.map((h) => ({ h, auto: auto?.by[thesisKey(h.m, h.t)] ?? null })), extra, left, failed, dataAt };
}

/** The owner's saved reasons, server copy. Throws when they cannot be read: an alarm must not fall back to the draft in silence. */
export async function savedReasons(): Promise<Record<string, ThesisEntry>> {
  const row = await getUserState('mc:thesis:v1'), v = row ? vaultValue(row.value) : null, out: Record<string, ThesisEntry> = {};
  if (v && typeof v === 'object') for (const [k, e] of Object.entries(v as Record<string, ThesisEntry>)) if (e && typeof e === 'object') out[k.toUpperCase()] = { ...e, triggers: Array.isArray(e.triggers) ? e.triggers : [] };
  return out;
}
/** For Home, notices, the morning mail and the daily action list: every holding whose reason has a newly broken rule. */
export async function thesisAlerts(now = new Date()): Promise<{ alerts: ThesisAlert[]; failed: string[]; checked: number; book: ThesisBook; entries: Map<string, ThesisEntry> }> {
  const [book, own] = await Promise.all([thesisBook([], now), savedReasons()]);
  const entries = new Map<string, ThesisEntry>(), rows = book.rows.map(({ h, auto }) => { const k = thesisKey(h.m, h.t), e = own[k] ?? auto; if (e) entries.set(k, e); return { h, e }; });
  return { alerts: alertsOf(rows), failed: book.failed, checked: rows.filter((r) => r.e && r.h.f).length, book, entries };
}

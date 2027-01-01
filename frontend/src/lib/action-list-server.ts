// zzz1474 — server part of the daily action list (rules: lib/action-list). Reads what the other parts of the site have already worked out;
// no AI, no new source. A source that does not answer is named in `failed`. Logs carry no tickers and no amounts.
import { createHash } from 'node:crypto';
import { CHAT_ID } from './config';
import { kvGet, kvSet } from './kv';
import { readTwice } from './read-twice';
import { getSnapshot } from './screener/snapshot-cache';
import { getBook } from './results-book-server';
import { picksFrom, bigEnough, type Pick } from './results-picks';
import { LARGE } from './results-book-compose';
import { readBoard } from './guidance-board/server';
import { entryPlans, type EntryPlan } from './entry-timing-server';
import { exitReadOf, sessionState, type ExitFull } from './exit-rule-server';
import { bookReadOf, buyChecks, type BookLine } from './home-risk-server';
import { factsFor, readHeld, thesisAlerts } from './thesis-check-server';
import { assess, thesisKey, type Mk, type ThesisFacts } from './thesis-check';
import { isCashFund } from './tradebook/core';
import { marketDate } from './exchange-calendar';
import { yieldToServer } from './screener/yield';
import { ACTION_RULES, decide, orderRows, type ActionList, type ActionRow, type Subject } from './action-list';
import type { BuyCheck } from './buy-check';

const MK: Mk[] = ['IN', 'US'], KEY = 'action-list:last:v2', FRESH_MS = 10 * 60_000, PARTLY_MS = 90_000, SHOW_MS = 12 * 3_600_000, CANDIDATES = 14, WATCH = 8;
const land = (m: Mk) => (m === 'IN' ? 'India' : 'USA'), norm = (s: unknown) => String(s || '').toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/i, '').replace(/-(BE|BZ|SM|ST)$/, '').trim();
const selfGet = async (path: string, ms: number): Promise<any | null> => { try { const r = await fetch(`http://127.0.0.1:${process.env.PORT || '3000'}${path}`, { signal: AbortSignal.timeout(ms) }); return r.ok ? await r.json() : null; } catch { return null; } };
const pool = async <T>(xs: readonly T[], n: number, f: (x: T) => Promise<void>) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { await f(xs[i++]); await yieldToServer(); } })); };

async function calendar(m: Mk, today: string): Promise<Map<string, { d: string; when?: string }> | null> {
  const to = new Date(Date.parse(`${today}T00:00:00Z`) + (ACTION_RULES.dueDays + 1) * 86_400_000).toISOString().slice(0, 10), out = new Map<string, { d: string; when?: string }>();
  const put = (t: unknown, d: string, when?: string) => { const k = norm(t); if (k && d >= today && !out.has(k)) out.set(k, { d: d.slice(0, 10), when }); };
  const j = await selfGet(m === 'IN' ? `/api/v1/earnings/calendar?from=${today}&to=${to}` : `/api/v1/earnings/calendar-us?from=${today}&to=${to}`, 40_000);
  if (m === 'IN' ? !j?.by_date : !j?.days) return null;
  for (const [d, xs] of Object.entries<any>(j.by_date || {}).sort()) for (const x of xs || []) put(x?.symbol || x?.ticker, d);
  for (const day of j.days || []) if (day?.date && !day.weekend) for (const x of day.expected || []) put(x?.ticker, day.date, x.time === 'after-hours' ? 'after the close' : x.time === 'pre-market' ? 'before the open' : undefined);
  return out;
}

/** New names worth a look: top grades that meet his criteria, and good raises on the Raise board. Small and mid companies only. */
export function candidates(m: Mk, picks: readonly Pick[], raises: ReadonlyArray<{ t: string; k: string; d: string; mc: number | null; fsc: number | null; sc: { now: number } | null }>, held: ReadonlySet<string>, today: string): string[] {
  const small = (mc: number | null | undefined) => mc != null && mc <= LARGE[m], age = (d: string) => (Date.parse(today) - Date.parse(d)) / 86_400_000, seen = new Map<string, number>();
  for (const p of picks) if (!held.has(p.t) && small(p.mc) && bigEnough(m, p) && p.ok !== 'unknown' && p.ph !== 'EXT' && p.ph !== 'FADE') seen.set(p.t, p.pts + (age(p.d) <= 30 ? 30 : 0) + (p.ph === 'READY' ? 20 : 0));
  const newest = new Map<string, (typeof raises)[number]>(); for (const r of raises) { const o = newest.get(r.t); if (!o || r.d > o.d) newest.set(r.t, r); }
  for (const r of newest.values()) if (r.k === 'RAISE' && !held.has(r.t) && small(r.mc) && bigEnough(m, { mc: r.mc ?? 0 }) && age(r.d) <= 30 && (r.sc?.now ?? 0) >= 52) seen.set(r.t, (seen.get(r.t) ?? 0) + 60 + r.sc!.now / 2);
  return [...seen.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, CANDIDATES).map((x) => x[0]);
}

type Books = Record<Mk, Awaited<ReturnType<typeof readHeld>> | null>;
async function readBooks(): Promise<Books> {
  const [IN, US] = await Promise.all([readHeld('IN').catch(() => null), readHeld('US').catch(() => null)]);
  return { IN, US };
}

export async function buildActionList(now = new Date(), books?: Books): Promise<ActionList> {
  const current = books ?? await readBooks();
  const failed = new Set<string>(), today = { IN: marketDate('IN', now), US: marketDate('US', now) };
  const miss = <T>(name: string) => (): T | null => { failed.add(name); return null; };
  const [why, regime, ...per] = await Promise.all([
    thesisAlerts(now).catch(miss<Awaited<ReturnType<typeof thesisAlerts>>>('why you own it')),
    selfGet('/api/market/regime', 20_000),
    ...MK.map(async (m) => {
      const raw = current[m];
      const [book, board, cal, snap] = await Promise.all([getBook(m).catch(() => null), readBoard(m).catch(() => null), calendar(m, today[m]), getSnapshot(m).catch(() => null)]);
      if (!book) failed.add(`results list (${land(m)})`); if (!board) failed.add(`Raise board (${land(m)})`); if (!cal) failed.add(`results calendar (${land(m)})`); if (!raw) failed.add(`your ${m === 'IN' ? 'India' : 'US'} holdings`);
      const picks = book ? picksFrom(book.rows) : [], funds = (raw?.held || []).filter((h) => isCashFund(h.t)), held = (raw?.held || []).filter((h) => !isCashFund(h.t));
      return { m, picks, board, cal, held, funds, left: raw?.left || [], cand: raw ? candidates(m, picks, board?.rows || [], new Set(raw.held.map((h) => h.t)), today[m]) : [], px: new Map<string, number>((snap?.rows || []).filter((r: any) => r.px > 0).map((r: any) => [String(r.t).toUpperCase(), r.px])) };
    }),
  ]);
  for (const f of why?.failed || []) failed.add(f);
  const kind: Record<Mk, string | null> = { IN: regime?.india?.kind && regime.india.kind !== 'UNKNOWN' ? regime.india.kind : null, US: regime?.usa?.kind && regime.usa.kind !== 'UNKNOWN' ? regime.usa.kind : null };
  if (!kind.IN || !kind.US) failed.add('state of the market');

  const all = per.flatMap((p) => [...p.held.map((h) => ({ m: p.m, t: h.t, qty: h.qty, n: h.n })), ...p.cand.map((t) => ({ m: p.m, t, qty: 0, n: undefined as string | undefined }))]), id = (m: Mk, t: string) => `${m}:${t}`;
  const exits = new Map<string, ExitFull>(), plans = new Map<string, EntryPlan>(), fits = new Map<string, BuyCheck>(), facts = new Map<string, { n: string | null; f: ThesisFacts }>(), state = { IN: sessionState('IN', now), US: sessionState('US', now) };
  for (const r of why?.book.rows || []) if (r.h.f) facts.set(id(r.h.m, r.h.t), { n: r.h.n, f: r.h.f });
  await Promise.all([
    // zzz1477: six US names were left without a sell rule although the same read worked seconds later, so what is missing is read again
    readTwice(all, async (xs) => { const miss: typeof all = []; await pool(xs, 6, async (x) => { const r = await exitReadOf(x.m, x.t, state[x.m]).catch(() => null); if (r) exits.set(id(x.m, x.t), r); else miss.push(x); }); return miss; }),
    ...per.map(async (p) => {
      const names = [...p.held.map((h) => h.t), ...p.cand];
      for (let i = 0; i < names.length; i += 40) try { for (const a of await entryPlans(p.m, names.slice(i, i + 40))) if (a.plan) plans.set(id(p.m, a.t), a.plan); } catch { failed.add(`entry prices (${land(p.m)})`); }
    }),
    ...per.filter((p) => p.cand.length).map(async (p) => { const x = await factsFor(p.m, p.cand, now).catch(() => null); if (!x) { failed.add(`stock data (${land(p.m)})`); return; } for (const f of x.failed) failed.add(f); for (const [t, v] of x.by) facts.set(id(p.m, t), v); }),
  ]);

  // the size check needs every holding, cash funds too: they are part of the book
  const priceOf = (m: Mk, t: string) => { const e = exits.get(id(m, t)); return per.find((p) => p.m === m)?.px.get(t) ?? e?.live ?? e?.close ?? null; };
  const lines: BookLine[] = per.flatMap((p) => [...p.held, ...p.funds].flatMap((h) => { const px = priceOf(p.m, h.t); return px ? [{ market: p.m, ticker: h.t, v: px * h.qty }] : []; }));
  // an incomplete book would make every share look too big: no size without both halves
  const whole = per.every((p) => !failed.has(`your ${p.m === 'IN' ? 'India' : 'US'} holdings`));
  let perEur: Record<Mk, number> | null = null;
  if (lines.length && whole) try {
    const { read } = await bookReadOf(lines); perEur = { IN: read.fx.eurInr, US: read.fx.eurUsd };
    const keys = all.map((x) => id(x.m, x.t));
    for (let i = 0; i < keys.length; i += 20) for (const c of await buyChecks(keys.slice(i, i + 20), lines, read, 1000)) fits.set(id(c.market, c.key), c);
  } catch { failed.add('size check'); }
  const total = perEur ? lines.reduce((a, l) => a + l.v / perEur![l.market], 0) : 0;

  const rows: ActionRow[] = [];
  for (const p of per) for (const x of all.filter((y) => y.m === p.m)) {
    const k = id(x.m, x.t), px = priceOf(x.m, x.t), v = x.qty > 0 ? (px && perEur ? (px * x.qty) / perEur[x.m] : null) : 0, fact = facts.get(k), e = why?.entries.get(thesisKey(x.m, x.t)), pick = p.picks.find((q) => q.t === x.t);
    const read = x.qty > 0 && e ? assess(e, fact?.f ?? null, x.m) : null, live = read?.live || [];
    const s: Subject = {
      m: x.m, t: x.t, n: fact?.n || x.n || plans.get(k)?.c || x.t, eur: v, pct: v && total ? (v / total) * 100 : null, exit: exits.get(k) ?? null,
      thesis: read ? { state: read.state, own: read.own, lines: live.map((r) => r.text), known: read.state === 'known' ? read.line : null, id: live.map((r) => `${r.id}@${r.key}`).sort().join(',') } : null,
      f: fact?.f ?? null, plan: plans.get(k) ?? null, fit: fits.get(k) ?? null, due: p.cal?.get(x.t) ?? null, pick: pick && pick.ok !== 'unknown' ? { pts: pick.pts, ph: pick.ph, tier: pick.tier, d: pick.d } : null,
    };
    rows.push(decide(s, kind[x.m] ? { kind: kind[x.m]! } : null, today[x.m]));
  }
  const heldKeys = new Set(per.flatMap((p) => p.held.map((h) => id(p.m, h.t)))), sorted = orderRows(rows), holds = sorted.filter((r) => heldKeys.has(id(r.m, r.t))), news = sorted.filter((r) => !heldKeys.has(id(r.m, r.t)));
  const lost = holds.filter((r) => r.missing.includes('sell rule')).length; if (lost) failed.add(`sell rule of ${lost} holding${lost === 1 ? '' : 's'}`);
  const buys = news.filter((r) => r.act === 'BUY'), later = news.filter((r) => r.act === 'WAIT' && r.why.length).slice(0, WATCH);
  return { ok: true, at: now.toISOString(), rows: orderRows([...holds, ...buys.slice(0, ACTION_RULES.topBuys)]), watch: [...buys.slice(ACTION_RULES.topBuys), ...later], market: kind, failed: [...failed], holdings: holds.length, checked: holds.length - lost, left: per.flatMap((p) => p.left) };
}

// Including quantity and cash funds is essential: a change can alter every position's size check.
// null (unreadable) and a confirmed empty book must never share a cache entry.
const signature = (books: Books) => createHash('sha256').update(JSON.stringify([CHAT_ID, books])).digest('hex');
type Cached = { signature: string; list: ActionList };

export function createActionListReader({
  read = readBooks,
  build = (books: Books) => buildActionList(new Date(), books),
  load = () => kvGet<Cached>(KEY),
  save = (entry: Cached) => kvSet(KEY, entry, 2 * 86_400),
} = {}) {
  let mem: Cached | null = null;
  const running = new Map<string, Promise<ActionList>>();
  function refresh(books: Books, key: string, retry = true): Promise<ActionList> {
    const pending = running.get(key);
    if (pending) return pending;
    const job: Promise<ActionList> = build(books).then(async (list) => {
      // A broker sync or an edit may have completed while prices and signals were loading.
      const current = await read(), next = signature(current);
      if (next !== key) {
        if (!retry) throw new Error('Portfolio changed during refresh');
        running.delete(key);
        return refresh(current, next, false);
      }
      mem = { signature: key, list };
      await save(mem).catch(() => undefined);
      return list;
    }).finally(() => { if (running.get(key) === job) running.delete(key); });
    running.set(key, job);
    return job;
  }

  return async function getActionList(o: { fresh?: boolean } = {}): Promise<ActionList> {
    const books = await read(), key = signature(books);
    if (o.fresh) return refresh(books, key);
    if (!mem) {
      const entry = await load().catch(() => null);
      if (entry?.list?.ok && !mem) mem = entry;
    }
    const cached = mem?.signature === key ? mem.list : null;
    const age = cached ? Date.now() - Date.parse(cached.at) : Infinity;
    if (cached && age < (cached.checked < cached.holdings ? PARTLY_MS : FRESH_MS)) return cached;
    const next = refresh(books, key);
    // Stale market data can be shown during refresh only for the same positions.
    if (cached && age < SHOW_MS) { next.catch(() => undefined); return { ...cached, stale: true }; }
    return next;
  };
}

export const getActionList = createActionListReader();

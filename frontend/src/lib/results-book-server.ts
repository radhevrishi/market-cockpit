// zzz1455 — keeps the results book (lib/results-book) current on the server, without anybody opening a page.
//
// One pass every 10 minutes (light job `results-book`), per market:
//   1. days: the graded days written since the last pass are read again (lib/graded-dirty); every 6 hours all days are.
//   2. prices: for results whose reaction session has closed, the prices around the result are read once and kept (KV `…:anchors`).
//   3. the screener snapshot is laid over every row (price, stage, entry, debt, forensic score …).
//   4. the change log gets a line for every company that joined, moved within or left the top grades, with the reason.
//   5. the server lists that Conviction Beats, Portfolio Catalysts and the header chip read (`bench:server:v1`, `bench:us:server:v1`) are written
//      from the same rows: a name graded MIXED since then leaves, results older than 60 days stay.
// No AI, no paid source. Works with what is stored; only step 2 asks the free chart feed, a few hundred series a pass at most.
import {archivedResult} from './earnings/archived-results';
import {dbQuery} from './db';
import {datedGrowth,needsDatedGrowth,datedPreviousGrowth,datedSalesBasis,historySymbol,needsSalesBasis,needsSalesHistory,type StoredSales} from './results-book-history';
import {restoreSeason} from './results-book-restore';
import { decodeEntities } from './india-eo-card-data';
import { gunzipSync } from 'node:zlib';
import { kvExistsMany, kvGet, kvSet } from './kv';
import { gradedKeyCandidates } from './graded-cache-key';
import { withCurrentIndiaRules } from './india-regrade';
import { US_ENGINE_VERSION } from './us-engine-version';
import { overlayInGuideLines } from './in-guide-check';
import { overlayGuideChecks } from './us-guide-check';
import { withFinalDay } from './us-final-grades-server';
import { getSnapshot } from './screener/snapshot-cache';
import { yieldToServer } from './screener/yield';
import { putBackGradedWrites, takeGradedWrites } from './graded-dirty';
import { BENCH_KEY, BENCH_TTL_S, US_BENCH_KEY_UPSERT } from './server-bench-upsert';
import { resultGroup } from './entry-timing';
import { boundEntries } from './bench-scan';
import { anchorKey, composeBook, firstOfQuarter, LARGE } from './results-book-compose';
import {
  anchorOf, BOOK_DAYS, dayCounts, diffBook, isTop, newestPerCompany, rowsOfDay, stateOf, withoutRedating,
  type Anchor, type BookAnswer, type BookMarket, type BookRow, type BookState, type Change, type DayBar,
} from './results-book';

const DAY = 86_400_000, FULL_MS = 6 * 3_600_000, LOG_MAX = 500, BENCH_MAX_BYTES = 6 * 1024 * 1024;
const KEY = (m: BookMarket, what: 'state' | 'anchors' | 'answer') => `results-book:v1:${m}:${what}`;
const INDEX: Record<BookMarket, { small: string; big: string }> = { IN: { small: 'HDFCSML250', big: 'NIFTYBEES' }, US: { small: 'IWM', big: 'SPY' } };

interface DayCopy { rows: BookRow[]; cards: Map<string, any> }
/** a result whose prices could not be read is asked again after a while */
interface Tried { at: number; n: number }
interface Mem { benchAt: number; days: Map<string, DayCopy>; fullAt: number; anchors: Record<string, Anchor | null> | null; tried: Map<string, Tried>; index: { small: Map<string, number>; big: Map<string, number>; at: number } | null; answer: BookAnswer | null; benchSig: string; running: Promise<PassResult> | null; unread: string[] }
const G = globalThis as any;
const MEM: Record<BookMarket, Mem> = G.__MC_RESULTS_BOOK__ || (G.__MC_RESULTS_BOOK__ = { IN: blank(), US: blank() });
function blank(): Mem { return { benchAt: 0, days: new Map(), fullAt: 0, anchors: null, tried: new Map(), index: null, answer: null, benchSig: '', running: null, unread: [] }; }

export interface PassResult { market: BookMarket; days: number; results: number; top: number; priced: number; wanted: number; changes: number; benchWritten: boolean; ms: number; unread: number }

const today = (m: BookMarket) => (m === 'IN' ? new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10) : new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })).toISOString().slice(0, 10));
export function bookDays(m: BookMarket, end = today(m)): string[] {
  const out: string[] = [];
  for (let i = 0; i <= BOOK_DAYS; i++) out.push(new Date(Date.parse(`${end}T00:00:00Z`) - i * DAY).toISOString().slice(0, 10));
  return m === 'US' ? out.filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() % 6 !== 0) : out;
}

function unzipUs(raw: any): any | null {
  if (typeof raw?.z === 'string') { try { return JSON.parse(gunzipSync(Buffer.from(raw.z, 'base64')).toString('utf8')); } catch { return null; } }
  return raw?.by_tier ? raw : null;
}
/** A stored day as the pages show it: today's rules, then the guidance check (a lowered guidance is never a top grade), then the full US report. */
async function asShown(m: BookMarket, raw: any, key: string): Promise<any | null> {
  if (m === 'IN') return raw?.by_tier ? overlayInGuideLines(withCurrentIndiaRules(raw, key), { quiet: true }) : null;
  const p = unzipUs(raw);
  return p ? withFinalDay(await overlayGuideChecks(p)) : null;
}
/** The stored grading of some days: payload, null = nothing graded that day. A day missing from the map could not be read. */
async function readDays(m: BookMarket, days: string[], use: (d: string, payload: any | null) => void): Promise<string[]> {
  const unread: string[] = [];
  const cands = days.map((d) => (m === 'IN' ? gradedKeyCandidates(d) : [`us-graded:${US_ENGINE_VERSION}:${d}|1`]));
  const ex = await kvExistsMany(cands.flat()).catch(() => null);
  let at = 0;
  for (let i = 0; i < days.length; i++) {
    const keys = cands[i].filter((_, k) => (ex ? ex[at + k] : k === 0)); at += cands[i].length;
    let got: any | null = null, failed = false;
    for (const k of keys) {
      try { const raw = await kvGet<any>(k); got = await asShown(m, raw, k); } catch { failed = true; }
      if (got?.by_tier) break;
    }
    if (!got?.by_tier && (failed || (!ex && !keys.length))) unread.push(days[i]); else use(days[i], got?.by_tier ? got : null);
    await yieldToServer();
  }
  return unread;
}

/** What the lists store of a card: everything the pages read, without the grader's own input; the quarters come out of it instead. */
export function slimCard(card: any, d: string): any {
  const { grade_input: g, filing_docs: _f, guidance_snippets: _s, tags_used: _t, ...rest } = card; void _f; void _s; void _t;
  const q = (own: any, from: any) => (Array.isArray(own) && own.length ? own : Array.isArray(from) && from.length ? from.slice(-8) : own ?? null);
  return { ...rest, ...(g ? { quarters_sales: q(card.quarters_sales, g.quarters_sales), quarters_eps: q(card.quarters_eps, g.quarters_eps), close_30d: q(card.close_30d, g.close_30d) } : {}), seen_date: d };
}

async function readBook(m: BookMarket, mem: Mem, force: boolean): Promise<{ changed: boolean }> {
  const all = bookDays(m), full = force || !mem.days.size || Date.now() - mem.fullAt > FULL_MS;
  const wrote = takeGradedWrites(m), inWindow = new Set(all);
  const todo = full ? all : [...new Set([...wrote, ...mem.unread])].filter((d) => inWindow.has(d));
  if (!todo.length) return { changed: false };
  const unread = await readDays(m, todo, (d, p) => {
    if (!p) { if (full && d !== all[0]) mem.days.delete(d); return; }   // today's copy can lapse between two gradings: keep what was read
    const rows = rowsOfDay(m, p, d), cards = new Map<string, any>();
    for (const tier of ['BLOCKBUSTER', 'STRONG']) for (const c of p.by_tier[tier] || []) if (c?.ticker) cards.set(String(c.ticker).toUpperCase(), slimCard({ ...c, tier: c.tier || tier }, d));

    if(m==='IN'){
      // An explicit warning about the accounting scope overrides matching
      // rounded figures. The compact BookRow does not retain this note.
      const disputed=new Set<string>();
      for(const group of Object.values(p.by_tier))if(Array.isArray(group))for(const c of group){
        if(c?.basis_note||c?.grade_input?.basis_note)disputed.add(String(c.ticker).toUpperCase());
      }
      for(const row of rows){
        if(disputed.has(row.t))disputedSales.add(row);
        else Object.assign(row,archivedResult(row));
      }
    }
    mem.days.set(d, { rows, cards });
  });
  for (const d of [...mem.days.keys()]) if (!inWindow.has(d)) mem.days.delete(d);
  mem.unread = unread; if (unread.length) putBackGradedWrites(m, unread);
  if (full && unread.length < all.length / 10) mem.fullAt = Date.now();
  return { changed: true };
}
const allRows = (mem: Mem): BookRow[] => [...mem.days.values()].flatMap((x) => x.rows);

// ── prices around the result ───────────────────────────────────────────────────────────────────────
const isoDay = (t: number) => new Date(t < 1e11 ? t * 1000 : t).toISOString().slice(0, 10);
export async function dailyBars(m: BookMarket, t: string): Promise<Array<DayBar & { l: number }> | null> {
  const { dailySeriesOnce } = await import('./chart-data');
  const s = await dailySeriesOnce(m, t).catch(() => null);
  if (!s?.bars?.length) return null;
  return s.bars.filter((b) => b.c > 0).map((b) => ({ d: isoDay(b.t + (m === 'IN' && b.t < 1e11 ? 19_800 : 0)), h: b.h, l: b.l, c: b.c }));
}
export const bookIndex = (m: BookMarket) => indexCloses(m, MEM[m]);
async function indexCloses(m: BookMarket, mem: Mem): Promise<Mem['index']> {
  if (mem.index && Date.now() - mem.index.at < 20 * 60_000) return mem.index;
  const [small, big] = await Promise.all([dailyBars(m, INDEX[m].small), dailyBars(m, INDEX[m].big)]);
  if (!small && !big) return mem.index;
  const map = (b: DayBar[] | null) => new Map((b || []).map((x) => [x.d, x.c]));
  return (mem.index = { small: map(small || big), big: map(big || small), at: Date.now() });
}
/** Reads the prices around results that have none yet: top grades first, newest first, inside a time budget. */
async function fillAnchors(m: BookMarket, mem: Mem, rows: BookRow[], px: ReadonlyMap<string, any>, budgetMs: number, max: number): Promise<number> {
  const t0 = Date.now(), ix = await indexCloses(m, mem);
  if (!ix || !mem.anchors) return 0;
  const store = mem.anchors, last = [...ix.big.keys()].pop() || '';
  // a split or bonus since then makes the kept prices wrong: a very large move is checked against a fresh series once a week
  const suspicious = (r: BookRow, a: Anchor) => { const p = px.get(r.t)?.px; return p > 0 && (p / a.c > 1.9 || p / a.c < 0.55); };
  const recent = new Date(Date.now() - 35 * DAY).toISOString().slice(0, 10);
  const want = rows.filter((r) => {
    const k = anchorKey(r), a = store[k], tr = mem.tried.get(k);
    // zzz1472 — good results of the last weeks also need the first-day high and the daily range (entry prices); asked twice at most
    if (a && a.at == null && a.d >= recent && resultGroup(r, a.x) !== 'OTHER' && (!tr || (tr.n < 2 && Date.now() - tr.at > 6 * 3_600_000))) return true;
    if (a && !(suspicious(r, a) && (!tr || Date.now() - tr.at > 7 * DAY))) return false;
    if (r.fd > last) return false;                                             // no session since
    return !tr || Date.now() - tr.at > Math.min(24, 0.5 * 4 ** tr.n) * 3_600_000 || (!!a && Date.now() - tr.at > 7 * DAY);
  }).sort((a, b) => Number(isTop(b.tier)) - Number(isTop(a.tier)) || (a.fd < b.fd ? 1 : -1)).slice(0, max);
  let i = 0, n = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < want.length && Date.now() - t0 < budgetMs) {
      const r = want[i++], k = anchorKey(r), bars = await dailyBars(m, r.t).catch(() => null);
      const a = bars ? anchorOf(bars, (r.mc ?? 0) >= LARGE[m] ? ix.big : ix.small, r, m) : null;
      // the running session is not a close yet: wait until a later bar exists or the day is over
      const open = !!a && a.d >= today(m);
      if (a && !open) { store[k] = a; n++; }
      mem.tried.set(k, { at: Date.now(), n: open ? 0 : (mem.tried.get(k)?.n ?? 0) + 1 });
      await yieldToServer();
    }
  }));
  if (n) {
    const keep = new Set(allRows(mem).map(anchorKey));
    for (const k of Object.keys(store)) if (!keep.has(k)) delete store[k];
    await kvSet(KEY(m, 'anchors'), store, 400 * 86_400).catch(() => null);
  }
  return n;
}

async function anchorsOf(m: BookMarket, mem: Mem): Promise<Record<string, Anchor | null> | null> {
  if (mem.anchors) return mem.anchors;
  const kept = await kvGet<Record<string, Anchor | null>>(KEY(m, 'anchors')).catch(() => undefined);
  // the prices around the results already out on 23 Dec 2026 were read once and ship with the code, so the first pass has nothing to fetch
  if (kept !== undefined && !mem.anchors) mem.anchors = kept || unpackAnchors((await import('@/data/results-anchors-seed.json')).default as any, m);
  return mem.anchors;
}
/** A card with the first-day move of the session that traded on the result; the sentence about a fall follows the figure, or goes. */
export function reactionCard(c: any, a: Anchor | null | undefined): any {
  if (!a || !(a.b > 0)) return c;
  const d1 = Math.round((a.c / a.b - 1) * 1000) / 10, o = { ...c, d1_pct: d1, d1_excess_pct: a.x, reaction_date: a.d }, tags: string[] = c?.market_reaction?.tags || [];
  if (!c?.market_reaction) return o;
  if (d1 < 0) o.market_reaction = { ...c.market_reaction, d1_pct: d1, note: `The share price fell ${Math.abs(d1)}% on the first day after the results; that does not change the grade.` };
  else { o.market_reaction = null; if (Array.isArray(c.market_context)) o.market_context = c.market_context.filter((t: string) => !tags.includes(t)); }
  return o;
}
/** A served India day with the first-day move of the session that really traded on the result (cards store the move of the filing day,
 *  which for a result after the close is the day BEFORE the reaction). For the answer only, never for what is stored. */
export async function withReactionDay<P extends { by_tier?: any }>(payload: P): Promise<P> {
  const a = payload?.by_tier ? await anchorsOf('IN', MEM.IN).catch(() => null) : null;
  if (!a) return payload;
  const fix = (c: any) => reactionCard(c, a[`${String(c?.ticker || '').toUpperCase()}|${String(c?.filing_date || '').slice(0, 10)}`]);
  return { ...payload, by_tier: Object.fromEntries(Object.entries<any>(payload.by_tier).map(([t, xs]) => [t, Array.isArray(xs) ? xs.map(fix) : xs])) };
}

/** The seed file: [ticker, filing day, reaction day, close before, close after, excess %, below high %, index close] per result. */
export function unpackAnchors(seed: Record<BookMarket, Array<[string, string, string, number, number, number | null, number | null, number | null]>>, m: BookMarket): Record<string, Anchor> {
  return Object.fromEntries((seed?.[m] || []).map(([t, fd, d, b, c, x, h, i]) => [`${t}|${fd}`, { d, b, c, x, h, i }]));
}

// A single projection of the stored company tables, never a request per name.
// Keep the result with the graded day until it is refreshed (at most six hours).
// If the store is unavailable the book still works and the next pass retries.
const checkedSales = new WeakSet<BookRow>();
const disputedSales = new WeakSet<BookRow>();
async function completeSalesHistory(rows:BookRow[]){
  const wanted=rows.filter(r=>!checkedSales.has(r)&&(needsSalesHistory(r)||!disputedSales.has(r)&&(needsSalesBasis(r)||needsDatedGrowth(r))));
  if(!wanted.length)return;
  const symbols=[...new Set(wanted.map(r=>historySymbol(r.t)).filter(Boolean))];
  const tables=await dbQuery<StoredSales>(`
    SELECT split_part(upper(ticker), ':', 1) AS ticker, payload->>'basis' AS basis,
           payload#>'{raw,T,q,headers}' AS headers,
           payload#>'{raw,T,a,headers}' AS "annualHeaders",
           coalesce(payload#>'{raw,T,q,rows,Sales}',payload#>'{raw,T,q,rows,sales}',
                    payload#>'{raw,T,q,rows,Revenue}',payload#>'{raw,T,q,rows,revenue}') AS sales,
           coalesce(payload#>'{raw,T,q,rows,Net Profit}',payload#>'{raw,T,q,rows,net profit}') AS pat
    FROM screener_store WHERE market='IN' AND kind='fund'
      AND split_part(upper(ticker), ':', 1)=ANY($1)`,[symbols]).catch(()=>null);
  if(!tables)return;
  const unique=new Map<string,StoredSales|null>();
  for(const t of tables)unique.set(t.ticker,unique.has(t.ticker)?null:t);
  for(const row of wanted){
    const table=unique.get(historySymbol(row.t));
    const previous=table&&datedPreviousGrowth(row,table);
    if(previous)Object.assign(row,previous);
    const basis=table&&!disputedSales.has(row)&&datedSalesBasis(row,table);
    if(basis)row.salesBasis=basis;
    const recovered=table&&!disputedSales.has(row)&&datedGrowth(row,table);
    if(recovered)Object.assign(row,recovered);
    checkedSales.add(row);
  }
}

// ── one pass ────────────────────────────────────────────────────────────────────────────────────────
function seasonOf(rows: readonly BookRow[]): string | null {
  const n = new Map<string, number>();
  for (const r of rows.slice(0, 1500)) if (r.q) n.set(r.q, (n.get(r.q) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
export interface PassOpts { force?: boolean; anchorMs?: number; anchorMax?: number }
export function runBookPass(m: BookMarket, o: PassOpts = {}): Promise<PassResult> {
  const mem = MEM[m];
  if (mem.running) return mem.running;
  mem.running = pass(m, mem, o).finally(() => { mem.running = null; });
  return mem.running;
}
async function pass(m: BookMarket, mem: Mem, o: PassOpts): Promise<PassResult> {
  const t0 = Date.now();
  await readBook(m, mem, !!o.force);
  await anchorsOf(m, mem);
  const snap = await getSnapshot(m).catch(() => null);
  const px = new Map<string, any>((snap?.rows || []).map((r: any) => [String(r.t).toUpperCase(), r]));
  const newest = newestPerCompany(m === 'IN' ? firstOfQuarter(allRows(mem)) : allRows(mem));
  if (!newest.length) return { market: m, days: 0, results: 0, top: 0, priced: 0, wanted: 0, changes: 0, benchWritten: false, ms: Date.now() - t0, unread: mem.unread.length };
  if(m==='IN')await completeSalesHistory(newest);
  await fillAnchors(m, mem, newest, px, o.anchorMs ?? 90_000, o.anchorMax ?? 400);
  const ix = await indexCloses(m, mem);
  const lastOf = (x?: Map<string, number>) => (x && x.size ? [...x.values()].pop()! : null);
  await yieldToServer();
  const rows = composeBook({ market: m, rows: newest, snap: px, anchors: mem.anchors || {}, card: (r) => mem.days.get(r.d)?.cards.get(r.t), index: { small: lastOf(ix?.small), big: lastOf(ix?.big) }, sessions: ix ? [...ix.big.keys()] : [] });
  await yieldToServer();

  // the change log: only on a complete read (a day that could not be read must not look like companies leaving)
  const at = new Date().toISOString();
  const st = (await kvGet<{ state: BookState; log: Change[]; since: string }>(KEY(m, 'state')).catch(() => undefined));
  let log = withoutRedating(st?.log || []), since = st?.since || at, changes: Change[] = [];
  if (st !== undefined && !mem.unread.length) {
    if (st?.state) changes = diffBook(st.state, newest, at);
    if (!st?.state || changes.length || Object.keys(st.state).length !== newest.length) {
      log = [...changes, ...log].slice(0, LOG_MAX); since = st?.since || at;
      await kvSet(KEY(m, 'state'), { state: { ...(st?.state || {}), ...stateOf(newest) }, log, since }, 400 * 86_400).catch(() => null);
    }
  }

  const top = newest.filter((r) => isTop(r.tier));
  const priced = newest.filter((r) => mem.anchors?.[anchorKey(r)]).length;
  const answer: BookAnswer = {
    ok: true, market: m, v: '', builtAt: at, pricesAt: snap?.builtAt ?? null, season: seasonOf(newest), rows, days: dayCounts(newest), log: log.slice(0, 200).map((x) => ({ ...x, c: decodeEntities(x.c) })), since,
    anchors: { have: priced, want: newest.length }, unread: mem.unread,
  };
  answer.v = `${snap?.builtAt || ''}|${newest.length}|${priced}|${log[0]?.at || ''}|${newest.map((r) => r.tier[0]).join('').length}|${sig(rows.map((r) => `${r.t}${r.tier[0]}${r.fd}${r.pts}${r.et?.step || ''}${r.callPrint?JSON.stringify(r.callPrint):''}${r.reportedSales??''}`))}`;
  // Failed reads and recovery must invalidate the chart even if the cached rows did not change.
  answer.v += '|facts='+sig(rows.map(r=>JSON.stringify([r.t,r.q,r.sg,r.pg,r.eg,r.fin,r.reportedEps,r.salesBasis,r.pe,r.pq,r.turn,r.om,r.omp,r.cash,r.gd,r.gl,r.guidanceSource,r.ph,r.ok,r.sx,r.url,r.tm,r.precisionExcluded,r.reportedPat,r.issuerQuarter,r.cadence,r.growthEvidence,r.prevSalesYoy,r.prevSalesSource,r.salesEvidence,r.fc,r.why,r.tags,r.opmChange,...(r.filingPrecision?[r.filingPrecision]:[])])))+'|unread=' + mem.unread.slice().sort().join(',');
  if (mem.answer?.v !== answer.v) { mem.answer = answer; await kvSet(KEY(m, 'answer'), answer, 14 * 86_400).catch(() => null); }
  else mem.answer = { ...mem.answer, builtAt: at };

  const benchWritten = mem.unread.length ? false : await writeBench(m, mem, top);
  return { market: m, days: mem.days.size, results: newest.length, top: top.length, priced, wanted: newest.length, changes: changes.length, benchWritten, ms: Date.now() - t0, unread: mem.unread.length };
}
function sig(xs: string[]): string { let h = 5381; for (const s of xs) for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }

/** The server list of top grades, exactly the newest result of every company. Written only when it changed. */
async function writeBench(m: BookMarket, mem: Mem, top: BookRow[]): Promise<boolean> {
  const cards = top.map((r) => {
    const c = mem.days.get(r.d)?.cards.get(r.t); if (!c) return null;
    const a = mem.anchors?.[anchorKey(r)];
    // India: the first-day move is the move of the session that first traded on the result (zzz1455), not of the filing day
    return m === 'IN' ? reactionCard(c, a) : c;
  }).filter(Boolean);
  if (cards.length < 20) return false;                                        // never replace the list with a fragment
  const s = sig(cards.map((c: any) => `${c.ticker}${c.tier}${c.filing_date}${c.composite_score}${c.sales_yoy_pct}${c.net_profit_yoy_pct}${c.d1_pct}`));
  if (s === mem.benchSig && Date.now() - mem.benchAt < 3_600_000) return false;   // once an hour in any case: other jobs add to this list
  const b = boundEntries(cards, BENCH_MAX_BYTES), updatedAt = new Date().toISOString();
  await kvSet(m === 'IN' ? BENCH_KEY : US_BENCH_KEY_UPSERT, { updatedAt, count: b.entries.length, entries: b.entries, built_by: 'results-book', ...(m === 'US' ? { engine_version: US_ENGINE_VERSION } : {}) }, m === 'IN' ? BENCH_TTL_S : 30 * 86_400);
  mem.benchSig = s; mem.benchAt = Date.now();
  return true;
}

/** Restore only already built data at boot. Never run discovery or a price pass here. */
export function restoreSavedBook(m: BookMarket) {
  return restoreSeason(MEM[m],m,()=>kvGet<BookAnswer>(KEY(m,'answer')));
}

/** The answer for the pages: memory, else the stored copy, else a first pass (days only; prices follow with the job). */
export async function getBook(m: BookMarket): Promise<BookAnswer | null> {
  const saved = await restoreSavedBook(m);
  if (saved) return saved;
  await runBookPass(m, { anchorMs: 5_000, anchorMax: 20 });
  return MEM[m].answer;
}

/** The light job: both markets, one after the other. The first pass after a start waits until the server has settled. */
export async function resultsBookJob(): Promise<{ ok: boolean; status: number; error?: string | null }> {
  if (process.uptime() < 90) return { ok: true, status: 200, error: 'server just started' };
  const out: PassResult[] = [];
  for (const m of ['IN', 'US'] as const) out.push(await runBookPass(m));
  // Brief recovery also covers companies outside the graded season.
  for (const market of ['IN', 'US'] as const) {
    void import('./call-backfill').then(m=>m.refreshCallBriefs(market,MEM[market].answer))
      .catch(()=>console.warn('[call-brief] background pass unavailable',market));
  }
  const ready=MEM.IN.answer;
  if(ready&&out[0].results>0){
    // Independent of the page and its EMA filter. Bound network work separately
    // so one slow exchange cannot hold the next results refresh open.
    void import('./call-backfill').then(m=>m.refreshCallEvidence(ready))
      .catch(()=>console.warn('[call-evidence] background pass unavailable'));
    void import('./call-ledger-reader').then(m=>m.warmLedgerSummaries(ready)).catch(()=>{});
  }
  if (out.some((r) => r.changes || r.benchWritten || r.unread)) console.log('[results-book]', JSON.stringify(out));
  return { ok: out.every((r) => r.results > 0), status: 200, error: out.some((r) => !r.results) ? 'no graded results could be read' : null };
}

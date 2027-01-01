// Home EMA alerts. One market-wide scan per minute, independent of open browsers.
// The endpoint never fetches a quote and never treats a live reading as a closing bar.
import { dbQuery } from './db';
import { lastCompletedSession, marketDate, phaseAt, sessionCloseUtc } from './exchange-calendar';
import { reclaimMid, recoverClosingBars, sessionFile, officialNseClose, storedReclaims } from './home-ema-history';
import type { LiveQuote } from './alerts/conditions';
import { getSnapshot, type SnapshotData } from './screener/snapshot-cache';
import { passesStrongClose, sessionOfRows } from './screener/strong-close';
import {
  canCheckCompleted, canCheckReclaim, completedReclaim, liveReclaim, validReclaimQuote,
  type ReclaimHit,
} from './screener/ema-reclaim';
import type { ScreenMarket, ScreenRow } from './screener/types';

export type ReclaimRow = ReclaimHit & { asOf: string };
export interface ReclaimMarket {
  market: ScreenMarket;
  session: string;
  mode: 'live' | 'confirmed';
  status: 'ready' | 'partial' | 'waiting' | 'unavailable';
  checkedAt: string | null;
  snapshotAt: string | null;
  eligible: number;
  checked: number;
  rows: ReclaimRow[];
}
export interface ReclaimAnswer {
  ok: true;
  at: string;
  markets: Partial<Record<ScreenMarket, ReclaimMarket>>;
}

const MIN = 60_000;
const LIVE = 'home-ema-live-v1';
const HISTORY = 'home-ema-history-v1';
const CLAIM = 'home-ema-minute-v1';
const ALL: ScreenMarket[] = ['IN', 'US'];
const rank = (a: ReclaimRow, b: ReclaimRow) => b.value - a.value || a.t.localeCompare(b.t);

export function reclaimWindow(market: ScreenMarket, now: Date): ReclaimMarket {
  const today = marketDate(market, now);
  const close = sessionCloseUtc(market, today);
  // NSE's calendar includes the 15:30 minute in trading. Stop showing live hits
  // at 15:30:00 itself and wait for the dated, completed snapshot.
  const closed = close !== null && now.getTime() >= close;
  const live = !closed && phaseAt(market, now) === 'regular';
  return {
    market, mode: live ? 'live' : 'confirmed', session: closed || live ? today : lastCompletedSession(market, now),
    status: 'waiting', checkedAt: null, snapshotAt: null, eligible: 0, checked: 0, rows: [],
  };
}

async function load<T>(m: ScreenMarket, kind: string): Promise<T | undefined> {
  const [record] = await dbQuery<{payload: T}>(
    "SELECT payload FROM screener_store WHERE market=$1 AND ticker='market' AND kind=$2", [m, kind]);
  return record?.payload;
}

// A single, bounded row per market and kind. A slow earlier worker cannot
// overwrite a newer reading. The same guard claims the minute across replicas.
async function save(m: ScreenMarket, kind: string, value: unknown, at: Date): Promise<boolean> {
  const rows = await dbQuery(
    `INSERT INTO screener_store (market,ticker,kind,payload,updated_at)
       VALUES ($1,'market',$2,$3,$4)
       ON CONFLICT (market,ticker,kind) DO UPDATE SET payload=EXCLUDED.payload,updated_at=EXCLUDED.updated_at
       WHERE screener_store.updated_at < EXCLUDED.updated_at RETURNING updated_at`,
    [m, kind, JSON.stringify(value), at.toISOString()]);
  return rows.length > 0;
}

type LiveState = {
  session: string; snapshotAt: string; checkedAt: string; eligible: number;
  cursor: string; coverage: [string, number][]; rows: ReclaimRow[];
};

/** Visit current hits first so a fade disappears quickly. Rotate the remainder
 * in ticker order, including after failed reads, so a busy feed can't starve a name. */
export function reclaimBatch(mids: string[], priority: Set<string>, cursor = '', limit = 400) {
  const ordered = mids.slice().sort();
  const urgent = ordered.filter(mid => priority.has(mid)).slice(0, Math.floor(limit / 2));
  const reserved = new Set(urgent);
  const normal = ordered.filter(mid => !reserved.has(mid));
  const start = Math.max(0, normal.findIndex(mid => mid > cursor));
  const batch = normal.slice(start).concat(normal.slice(0, start)).slice(0, limit - urgent.length);
  return { mids: urgent.concat(batch), cursor: batch[batch.length - 1] ?? '' };
}

function quoteFresh(stamp: number, now: Date) {
  const age = now.getTime() - stamp;
  return age >= -MIN && age <= 20 * MIN;
}

export function visibleReclaims(view: ReclaimMarket, state: LiveState | undefined, now: Date): ReclaimMarket {
  if (view.mode !== 'live' || !state || state.session !== view.session) return view;
  const current = now.getTime() - Date.parse(state.checkedAt);
  if (!(current >= -MIN && current <= 3 * MIN)) return view;
  const rows = state.rows.filter(r => r.session === view.session && quoteFresh(Date.parse(r.asOf), now));
  const checked = state.coverage.filter(([, at]) => quoteFresh(at, now)).length;
  return {
    ...view, snapshotAt: state.snapshotAt, checkedAt: state.checkedAt, eligible: state.eligible, checked, rows,
    status: !state.eligible ? 'waiting' : checked === state.eligible ? 'ready' : 'partial',
  };
}

export async function scanReclaims(
  view: ReclaimMarket, snap: SnapshotData, previous: LiveState | undefined,
  read: (mids: string[]) => Promise<Map<string, LiveQuote>>, clock = () => new Date(),
): Promise<LiveState | null> {
  const {market, session} = view;
  const candidates = new Map<string, ScreenRow>();
  const priority = new Set<string>();
  const prior = previous?.session === session ? previous : undefined;
  const oldHits = new Map((prior?.rows ?? []).map(r => [r.t, r]));
  let eligible = 0;
  for (const r of snap.rows) {
    if (!canCheckReclaim(r, market, session)) continue;
    eligible++;
    const mid = reclaimMid(market, r);
    if (!mid) continue;
    candidates.set(mid, r);
    if (oldHits.has(r.t)) priority.add(mid);
  }
  const batch = reclaimBatch([...candidates.keys()], priority, prior?.cursor);
  const quotes = await read(batch.mids);
  const now = clock();
  const end = reclaimWindow(market, now);
  if (end.mode !== 'live' || end.session !== session) return null;
  const requested = new Set(batch.mids);
  const coverage = new Map<string, number>();
  const rows: ReclaimRow[] = [];
  for (const [mid, stamp] of prior?.coverage ?? []) {
    const row = candidates.get(mid);
    if (!row || requested.has(mid) || !quoteFresh(stamp, now)) continue;
    const hit = oldHits.get(row.t);
    if (hit && prior?.snapshotAt !== snap.builtAt) continue;
    coverage.set(mid, stamp);
    if (hit) rows.push(hit);
  }
  for (const mid of batch.mids) {
    const row = candidates.get(mid)!;
    const q = quotes.get(mid);
    if (!q?.marketTime) continue;
    const quote = {price: q.price, prevClose: q.prevClose, dayLow: q.dayLow ?? null,
      dayHigh: q.dayHigh ?? null, volume: q.volume ?? null, marketTime: q.marketTime};
    if (!validReclaimQuote(row, market, session, quote, now)) continue;
    coverage.set(mid, q.marketTime);
    const hit = liveReclaim(row, market, session, quote, now);
    if (hit) rows.push({...hit, asOf: new Date(q.marketTime).toISOString()});
  }
  return {session, snapshotAt: snap.builtAt, checkedAt: now.toISOString(), eligible, cursor: batch.cursor,
    coverage: [...coverage], rows: rows.sort(rank)};
}

type Bootstrap = { session: string; entries: [string, {at: string; close: ScreenRow['reclaimClose']}][] };

function needsHistory(r: ScreenRow) {
  // A new listing with no 200-day EMA cannot be repaired by fetching the
  // same candles again. Only backfill older records with a known price basis.
  return !r.reclaimClose && !r.pxConflict && !!r.ema50 && !!r.ema200 && !!r.scanEx;
}

function keyFor(r: ScreenRow) {
  return JSON.stringify([r.t, r.scanEx, r.sesD, r.sesC, r.sesChg, r.dcr, r.sesV, r.twSt, r.ema50, r.ema200]);
}

export function closingCandidates(view: ReclaimMarket, snap: SnapshotData) {
  const s = sessionOfRows(snap.rows);
  const close = sessionCloseUtc(view.market, view.session);
  if (!s || s.sesD !== Date.parse(view.session) / 86_400_000 || s.have < s.of / 2 ||
      close === null || !(Date.parse(snap.builtAt) >= close)) return null;
  return snap.rows.filter(r => r.sesD === s.sesD && Number.isFinite(r.sesV) && passesStrongClose(r, view.market));
}

export function confirmedReclaims(view: ReclaimMarket, snap: SnapshotData, candidates: ScreenRow[], history?: Bootstrap): ReclaimMarket {
  const {market, session} = view;
  const rows: ReclaimRow[] = [];
  let checked = 0, checkedAt = snap.builtAt;
  const cached = new Map(history?.session === session ? history.entries : []);
  for (const row of candidates) {
    let source = row, asOf = snap.builtAt;
    if (!row.reclaimClose) {
      const recovered = cached.get(keyFor(row));
      if (!recovered) continue;
      source = {...row, reclaimClose: recovered.close};
      asOf = recovered.at;
    }
    if (!canCheckCompleted(source, market, session)) continue;
    checked++;
    if (asOf > checkedAt) checkedAt = asOf;
    const hit = completedReclaim(source, market, session);
    if (hit) rows.push({...hit, asOf});
  }
  return {...view, snapshotAt:snap.builtAt, checkedAt, eligible:candidates.length, checked,
    status: checked === candidates.length ? 'ready' : 'partial', rows:rows.sort(rank)};
}

// Coalesce visitors during rollout. Retain the compact result only, never
// the raw 10-year price arrays or unrelated screen rows.
const backfills = new Map<ScreenMarket, {key:string; at:number; result: ReturnType<typeof storedReclaims>}>();
function localBackfill(view: ReclaimMarket, snap: SnapshotData, rows: ScreenRow[]) {
  const key = JSON.stringify([view.session, snap.builtAt, rows.map(keyFor)]);
  const last = backfills.get(view.market);
  if (last?.key === key && Date.now()-last.at < 60_000) return last.result;
  const result = storedReclaims(view.market,view.session,rows);
  backfills.set(view.market,{key,at:Date.now(),result});
  return result;
}

async function readMarket(market: ScreenMarket, now: Date): Promise<ReclaimMarket> {
  const view = reclaimWindow(market, now);
  try {
    if (view.mode === 'live') return visibleReclaims(view, await load<LiveState>(market, LIVE), now);
    const snap = await getSnapshot(market);
    if (!snap) return {...view, status:'unavailable'};
    const candidates = closingCandidates(view, snap);
    if (!candidates) return {...view, snapshotAt:snap.builtAt};
    const history = candidates.some(needsHistory)
      ? await load<Bootstrap>(market, HISTORY).catch(() => undefined) : undefined;
    // On rollout an existing official India file can answer immediately,
    // before the first background tick, without a provider request.
    const filled = new Set(history?.session === view.session ? history.entries.map(([k]) => k) : []);
    const need = market === 'IN' ? candidates.filter(r => needsHistory(r) && !filled.has(keyFor(r))) : [];
    const file = need.length ? await sessionFile(view.session, need).catch(() => undefined) : undefined;
    const available = file ? candidates.map(r => {
      if (r.reclaimClose || filled.has(keyFor(r))) return r;
      return {...r, reclaimClose:officialNseClose(view.session,r,file)};
    }) : candidates;
    const pending = available.filter(r => needsHistory(r) && !filled.has(keyFor(r)));
    const fromCharts = pending.length ? await localBackfill(view,snap,pending).catch(() => undefined) : undefined;
    const verified = fromCharts?.size ? available.map(r => fromCharts.has(r.t)
      ? {...r,reclaimClose:fromCharts.get(r.t)} : r) : available;
    return confirmedReclaims(view, snap, verified, history);
  } catch {
    return {...view, status:'unavailable'};
  }
}

export async function readReclaims(request: ScreenMarket | 'BOTH', clock = () => new Date()): Promise<ReclaimAnswer> {
  const start = clock();
  const markets: ReclaimAnswer['markets'] = {};
  const views = await Promise.all((request === 'BOTH' ? ALL : [request]).map(m => readMarket(m, start)));
  const end = clock();
  for (const v of views) {
    // A cold read can span the closing bell. No live result may cross it.
    const expected = reclaimWindow(v.market, end);
    markets[v.market] = expected.mode === v.mode && expected.session === v.session ? v : expected;
  }
  return {ok:true, at:end.toISOString(), markets};
}

/** Older snapshots stored the EMA, but no verified low. Recover only the dated
 * Strong Closes shortlist until the normal history rebuild has supplied it. */
async function bootstrap(view: ReclaimMarket, snap: SnapshotData, now: Date) {
  const candidates = closingCandidates(view, snap);
  const missing = candidates?.filter(r => needsHistory(r) && reclaimMid(view.market, r));
  if (!missing?.length) return;
  const previous = await load<Bootstrap>(view.market, HISTORY);
  const saved = new Map(previous?.session === view.session ? previous.entries : []);
  const todo = missing.filter(r => !saved.has(keyFor(r)));
  if (!todo.length) return;
  const results = await recoverClosingBars(view.market, view.session, todo, now);
  for (const [r, close] of results) saved.set(keyFor(r), {at:new Date().toISOString(), close});
  if (!results.length) return;
  const keys = new Set(missing.map(keyFor));
  const entries = [...saved].filter(([key]) => keys.has(key));
  await save(view.market, HISTORY, {session:view.session, entries}, now);
  console.info('[home-ema-reclaims]', view.market, view.session, 'recovered', results.length, 'remaining', todo.length-results.length);
}

async function runMarket(market: ScreenMarket, now: Date) {
  const view = reclaimWindow(market, now);
  const minute = Math.floor(now.getTime() / MIN);
  if (view.mode === 'confirmed' && minute % 5 !== 0) return;
  const snap = await getSnapshot(market);
  if (!snap) return;
  if (view.mode === 'confirmed' && !snap.rows.some(r => needsHistory(r) && passesStrongClose(r, market))) return;
  if (!await save(market, CLAIM, {}, new Date(minute * MIN))) return;
  if (view.mode === 'confirmed') return bootstrap(view, snap, now);
  const [{fetchLiveQuotes}, previous] = await Promise.all([import('./alerts/sources'), load<LiveState>(market, LIVE)]);
  const state = await scanReclaims(view, snap, previous, fetchLiveQuotes);
  if (!state) return;
  await save(market, LIVE, state, now);
  if (minute % 15 === 0 || state.rows.length !== previous?.rows.length) {
    console.info('[home-ema-reclaims]', market, view.session, state.rows.length, 'live', state.coverage.length, '/', state.eligible);
  }
  if (state.eligible && !state.coverage.length) throw Error(market + ' no usable regular-session quotes');
}

export async function runReclaims(now = new Date()) {
  const results = await Promise.allSettled(ALL.map(m => runMarket(m, now)));
  for (const r of results) {
    if (r.status === 'rejected') return {ok:false, status:503, error:String(r.reason).slice(0,200)};
  }
  return {ok:true, status:200};
}

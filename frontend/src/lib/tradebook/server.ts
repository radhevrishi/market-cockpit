// zzz1231 — tradebook storage (Postgres) + the analytics run (prices from the chart data cache, Yahoo). Server only.
import { createHash } from 'node:crypto';
import { behaviour, type Behaviour, type EuroLot } from './behaviour';
import { adjustIndiaGaps, type ExitBar } from '../exit-rule';
import { yieldToServer } from '../screener/yield';
import { dbQuery, getPool } from '../db';
import type { PoolClient } from 'pg';
import { kvDel, kvGet, kvSet } from '../kv';
import { ensureSchema } from '../db-migrate';
import {assertCompatibleExecutions} from './identity-conflicts';
import { TRADEBOOK_UPLOAD_CHUNK_SIZE, type validateTradebookUpload } from './import-validation';
import { getDailySeries, unpackSeries, type DailySeries } from '../chart-data';
import { annualIndexPrices, restoreBenchmarkFunding } from './annual-returns';
import { ensureIndexHistory, indexCloses } from '../index-history';
import { nseEquityIsins } from '../screener/in-build';
import { earlierEvents, fillMissingCloses, valuationBoundaries, recoverProviderCloses, SMALLCAP_INDEX_SYMBOL, type CloseMark } from './price-recovery';
import { lastCompletedSession } from '../exchange-calendar';
import { istDateIso } from '../calendar-dates';
import {
  buildLedger, companyKey, dailySeries, inferIsinSplits, splitsForInstrument, dropDemergerSplits, normalizeTrades, MERGERS, dayMs, dividendsByFy, isoDay, lotsTurningLongTerm, pnlByFy, pnlStats, closedByYear, tradebookValuationDate, windowReturn, fyOf, qtyAt,
  type Flow, type Ledger, type Split, type Trade, type TradebookGrowthPoint, type WindowReturn,
  stockScorecard, holdBuckets, afterSale, type StockScore, type HoldBucket, type AfterSale,
} from './core';

const DAY = 86_400_000;
const MAX_CLOSE_AGE = 7 * DAY;
export const BENCH_NAME = 'NIFTY Smallcap 100';   // NSE's daily index file (Yahoo ^CNXSC has no history)

export async function tradebookFiles(): Promise<Array<{ hash: string; name: string | null; from: string | null; to: string | null; rows: number; added: number; at: string }>> {
  if (!(await ensureSchema())) return [];
  const r = await dbQuery<any>(`SELECT hash, name, to_char(from_date, 'YYYY-MM-DD') AS f, to_char(to_date, 'YYYY-MM-DD') AS t, rows, added, uploaded_at FROM tradebook_file ORDER BY uploaded_at DESC LIMIT 200`);
  return r.map((x) => ({ hash: x.hash, name: x.name, from: x.f, to: x.t, rows: Number(x.rows), added: Number(x.added), at: new Date(x.uploaded_at).toISOString() }));
}

/** Serialize tradebook mutations and commit each submitted batch and its file
 * metadata together. The injected client is used by synthetic transaction tests. */
export async function withTradebookTransaction<T>(client:Pick<PoolClient,'query'|'release'>, work:(client:Pick<PoolClient,'query'|'release'>)=>Promise<T>):Promise<T>{
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(1231, 1)');
    const result=await work(client);
    await client.query('COMMIT');
    return result;
  } catch(e) {
    await client.query('ROLLBACK').catch(()=>{});
    throw e;
  } finally { client.release(); }
}
async function requireTradebookClient(){
  const pool=getPool();
  if(!pool)throw Error('database not available');
  return pool.connect();
}

type Upload = ReturnType<typeof validateTradebookUpload>;
type TradebookFile = Upload['file'];
type TradebookClient = Pick<PoolClient, 'query' | 'release'>;

export class TradebookUploadConflict extends Error {}

async function completedFile(client: TradebookClient, hash: string): Promise<boolean> {
  const result = await client.query('SELECT 1 FROM tradebook_file WHERE hash = $1 AND rows > 0', [hash]);
  return result.rows.length > 0;
}

async function commitTradebookFile(client: TradebookClient, file: TradebookFile, trades: Trade[]) {
  assertCompatibleExecutions(trades);
  // Check under the same advisory lock as inserts; no race between archive and manual upload.
  const prior=(await client.query<Pick<Trade,'key'|'symbol'|'side'|'qty'|'price'>>('SELECT key,symbol,side,qty,price FROM tradebook_trade WHERE key = ANY($1::text[])',[trades.map(t=>t.key)])).rows;
  assertCompatibleExecutions(trades,prior);
  if (await completedFile(client, file.hash)) return { added: 0, duplicateFile: true };
  let added = 0;
  for (let i = 0; i < trades.length; i += 2000) {
    const c = trades.slice(i, i + 2000);
    const r = (await client.query<{ n: number }>(
      `WITH ins AS (
         INSERT INTO tradebook_trade (key, isin, symbol, trade_date, exchange, segment, side, qty, price, order_id, trade_id, exec_time, file_hash)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::date[], $5::text[], $6::text[], $7::text[], $8::float8[], $9::float8[], $10::text[], $11::text[], $12::text[], $13::text[])
         ON CONFLICT (key) DO NOTHING RETURNING 1)
       SELECT count(*)::int AS n FROM ins`,
      [c.map((t) => t.key), c.map((t) => t.isin), c.map((t) => t.symbol), c.map((t) => t.date), c.map((t) => t.exchange), c.map((t) => t.segment),
        c.map((t) => t.side), c.map((t) => t.qty), c.map((t) => t.price), c.map((t) => t.orderId || null), c.map((t) => t.tradeId || null), c.map((t) => t.time), c.map(() => file.hash)],
    )).rows;
    added += Number(r[0]?.n || 0);
  }
  await client.query(
    `INSERT INTO tradebook_file (hash, name, from_date, to_date, rows, added) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (hash) DO UPDATE SET added = tradebook_file.added + EXCLUDED.added, rows = GREATEST(tradebook_file.rows, EXCLUDED.rows)`,
    [file.hash, file.name.slice(0, 200), file.from, file.to, file.rows, added],
  );
  return { added, duplicateFile: false };
}

export async function saveTrades(file: TradebookFile, trades: Trade[]) {
  if (trades.length !== file.rows) throw Error('Tradebook file row count mismatch.');
  if (!(await ensureSchema())) throw Error('database not available');
  const result = await withTradebookTransaction(await requireTradebookClient(), client =>
    commitTradebookFile(client, file, trades),
  );
  if (result.added) invalidateAnalytics();
  return result;
}

export async function saveTradebookUpload({ file, trades, uploadId, offset, last }: Upload) {
  if (!uploadId) return saveTrades(file, trades);
  if (!(await ensureSchema())) throw Error('database not available');
  const result = await withTradebookTransaction(await requireTradebookClient(), async client => {
    if (offset === 0) {
      await client.query("DELETE FROM tradebook_upload_chunk WHERE received_at < now() - interval '1 day'");
    }
    if (await completedFile(client, file.hash)) {
      await client.query('DELETE FROM tradebook_upload_chunk WHERE upload_id = $1', [uploadId]);
      return { added: 0, duplicateFile: true };
    }

    const metadata = JSON.stringify(file);
    const staged = await client.query(
      `INSERT INTO tradebook_upload_chunk (upload_id, row_offset, file, trades)
       VALUES ($1, $2, $3::jsonb, $4::jsonb)
       ON CONFLICT (upload_id, row_offset) DO UPDATE SET received_at = now()
       WHERE tradebook_upload_chunk.file = EXCLUDED.file AND tradebook_upload_chunk.trades = EXCLUDED.trades
       RETURNING row_offset`,
      [uploadId, offset, metadata, JSON.stringify(trades)],
    );
    if (!staged.rowCount) throw new TradebookUploadConflict('Upload data changed during retry. Select the file again.');
    if (!last) return { added: 0, duplicateFile: false };

    const { rows } = await client.query<{ row_offset: number; matches: boolean; trades: Trade[] }>(
      `SELECT row_offset, file = $2::jsonb AS matches, trades
       FROM tradebook_upload_chunk WHERE upload_id = $1 ORDER BY row_offset`,
      [uploadId, metadata],
    );
    const wholeFile: Trade[] = [];
    for (const chunk of rows) {
      if (!chunk.matches || chunk.row_offset !== wholeFile.length ||
          chunk.trades.length !== Math.min(TRADEBOOK_UPLOAD_CHUNK_SIZE, file.rows - wholeFile.length)) {
        throw new TradebookUploadConflict('Upload is incomplete. Select the file again.');
      }
      wholeFile.push(...chunk.trades);
    }
    if (wholeFile.length !== file.rows) throw new TradebookUploadConflict('Upload is incomplete. Select the file again.');

    const saved = await commitTradebookFile(client, file, wholeFile);
    await client.query('DELETE FROM tradebook_upload_chunk WHERE upload_id = $1', [uploadId]);
    return saved;
  });
  if (result.added) invalidateAnalytics();
  return result;
}

export async function loadTrades(): Promise<Trade[]> {
  if (!(await ensureSchema())) return [];
  const r = await dbQuery<any>(`SELECT key, isin, symbol, to_char(trade_date, 'YYYY-MM-DD') AS d, exchange, segment, side, qty, price, order_id, trade_id, exec_time FROM tradebook_trade`);
  return r.map((x) => ({ key: x.key, isin: x.isin, symbol: x.symbol, date: x.d, exchange: x.exchange, segment: x.segment, side: x.side, qty: Number(x.qty), price: Number(x.price), orderId: x.order_id || '', tradeId: x.trade_id || '', time: x.exec_time || null }));
}

export async function clearTradebook(): Promise<void> {
  if (!(await ensureSchema())) throw Error('database not available');
  await withTradebookTransaction(await requireTradebookClient(), async client=>{
    await client.query('DELETE FROM tradebook_upload_chunk');
    await client.query('DELETE FROM tradebook_trade');
    await client.query('DELETE FROM tradebook_file');
  });
  invalidateAnalytics();
  await kvDel(STORE_KEY).catch(() => undefined);
}

// ── prices ─────────────────────────────────────────────────────────────────────

interface Px { /** zzz1416 — the main series' own candles, untouched by the close repairs below */ bars?: ExitBar[]; t: Float64Array; c: Float64Array; splits?: Split[]; divs?: Array<{ t: number; amount: number }>; at: string | null }
function compact(s: DailySeries | null): Px | null {
  if (!s || !s.bars.length) return null;
  return { bars: s.bars as ExitBar[], t: Float64Array.from(s.bars.map((b) => b.t)), c: Float64Array.from(s.bars.map((b) => b.c)), splits: s.splits, divs: s.divs, at: isoDay(s.bars[s.bars.length - 1].t) };
}
function closeAt(p: Px | null | undefined, t: number, maxAge = MAX_CLOSE_AGE): number | null {
  if (!p || !p.t.length || t < p.t[0]) return null;
  let lo = 0, hi = p.t.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (p.t[m] <= t) lo = m; else hi = m - 1; }
  const close = p.c[lo];
  return t - p.t[lo] <= maxAge && Number.isFinite(close) && close > 0 ? close : null;
}

type Venue = 'NSE' | 'BSE';
type PriceCandidate = { symbol: string; venue?: Venue };
type PriceRequest = { options: PriceCandidate[]; first: number; last: number; boundaries: number[] };

function marks(p?: Px | null): CloseMark[] {
  return p ? Array.from(p.t, (t, i) => ({ t, c: p.c[i] })) : [];
}

function withMarks(series: Px | null | undefined, prices: readonly CloseMark[]): Px {
  return { ...series, t: Float64Array.from(prices, x => x.t), c: Float64Array.from(prices, x => x.c),
    at: isoDay(prices[prices.length - 1].t) };
}

function covers(p: Px | null | undefined, target: PriceRequest): boolean {
  return !!p && closeAt(p, target.first) !== null && closeAt(p, target.last) !== null &&
    target.boundaries.every(t => closeAt(p, t) !== null);
}

function extendPrices(primary: Px, donor: Px): Px {
  const merged = fillMissingCloses(marks(primary), marks(donor), .025, true);
  if (merged.length === primary.t.length) return primary;
  const from = merged[0].t, until = primary.t[0];
  return { ...withMarks(primary, merged),
    splits: earlierEvents(primary.splits, donor.splits, from, until),
    divs: earlierEvents(primary.divs, donor.divs, from, until) };
}

function rangeFor(r: PriceRequest, completed: number) {
  return r.first < completed - 5 * 365 * DAY ? '10y' : '5y';
}

// The chart store keeps the last successful public quote after a provider
// timeout. Only missing instruments need this second pass. Retain the actual
// observation dates, so stale closes still fail the seven-day valuation limit.
async function restoreCachedPrices(px: Map<string, Px>, candidates: Map<string, PriceRequest>, completed: number) {
  const cached = new Set<string>();
  const entries = [...candidates].filter(([key, r]) => !covers(px.get(key), r));
  if (!entries.length || !getPool()) return cached;
  const keysFor = (r: PriceRequest) => r.options.map(({symbol, venue}) =>
    'chart-series:v1:IN:' + symbol + ':' + rangeFor(r, completed) + ':' + (venue ?? 'auto'));
  for (let i = 0; i < entries.length; i += 12) {
    const batch = entries.slice(i, i + 12);
    const keys = batch.flatMap(([,r]) => keysFor(r));
    const rows = await dbQuery<{key:string;data:unknown;fetched_at:string | Date}>(
      `SELECT key, data, fetched_at FROM sec_frame_cache
       WHERE key = ANY($1::text[]) AND fetched_at >= NOW() - INTERVAL '30 days'`, [keys]).catch(() => []);
    const found = new Map(rows.map(row => [row.key,row]));
    for (const [isin,request] of batch) {
      for (const key of keysFor(request)) {
        const row = found.get(key);
        if (!row) continue;
        const primary = px.get(isin);
        // Old split units require a fresh overlapping series to validate them.
        if (!primary && Date.now() - new Date(row.fetched_at).getTime() > MAX_CLOSE_AGE) continue;
        try {
          const series = unpackSeries(row.data);
          if (!series) continue;
          const bars = series.bars.filter(x => x.t <= completed && x.c > 0);
          const donor = compact({...series,bars:adjustIndiaGaps(bars).bars});
          if (!donor) continue;
          const next = primary ? extendPrices(primary, donor) : donor;
          if (primary === next) continue;
          px.set(isin,next);
          cached.add(isin);
          if (covers(next, request)) break;
        } catch { /* malformed cache entry, try a different listing */ }
      }
    }
  }
  return cached;
}

async function pricesFor(candidates: Map<string, PriceRequest>, budgetMs: number, completed: number) {
  const px = new Map<string, Px>();
  const repaired = new Set<string>();
  // Give actual period boundaries priority over tickers bought and sold inside
  // a year. A provider budget must not depend on database insertion order.
  const list = [...candidates].sort((a,b) => b[1].boundaries.length - a[1].boundaries.length);
  const deadline = Date.now() + budgetMs;
  let i = 0;
  const worker = async () => {
    while (i < list.length && Date.now() < deadline) {
      const [isin, request] = list[i++];
      let best: Px | null = null;
      for (const { symbol, venue } of request.options) {
        if (Date.now() >= deadline) break;
        const candidate = compact(await getDailySeries('IN', symbol, rangeFor(request, completed), venue).catch(() => null));
        if (!candidate) continue;
        if (!best) best = candidate;
        else {
          const next = extendPrices(best, candidate);
          if (next !== best) repaired.add(isin);
          best = next;
        }
        if (covers(best, request)) break;
      }
      if (best) px.set(isin, best);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  const cached = await restoreCachedPrices(px, candidates, completed);
  return {px,repaired,cached};
}

async function recoverPriceCoverage(px: Map<string, Px>, candidates: Map<string, PriceRequest>, completed: string) {
  const needed = [...candidates].filter(([key, request]) => !covers(px.get(key), request));
  // Give incomplete instruments with an existing series priority. Their overlap
  // lets us check the additional history uses the same split units.
  needed.sort(([a, ar], [b, br]) =>
    Number(br.boundaries.some(t => closeAt(px.get(b), t) === null)) -
    Number(ar.boundaries.some(t => closeAt(px.get(a), t) === null)) ||
    Number(px.has(b)) - Number(px.has(a)));
  const selected = needed.slice(0, 24);
  const symbolsFor = (r: PriceRequest) => [...new Set(r.options.filter(o => o.venue && /^[A-Z0-9._&-]+$/.test(o.symbol))
    .map(o => `${o.venue}:${o.symbol}`))].slice(0, 4);
  const symbols = [...new Set([SMALLCAP_INDEX_SYMBOL, ...selected.flatMap(([, r]) => symbolsFor(r))])];
  // Small parallel groups keep exchange coverage repair inside the analytics deadline.
  const groups = Array.from({ length: Math.ceil(symbols.length / 14) }, (_, n) => symbols.slice(n * 14, n * 14 + 14));
  const recovered = new Map<string, CloseMark[]>();
  await Promise.all(groups.map(async group => {
    const found = await recoverProviderCloses(group).catch(() => new Map<string, CloseMark[]>());
    for (const [symbol, history] of found) recovered.set(symbol, history.filter(x => x.t <= dayMs(completed)));
  }));
  const repaired = new Set<string>();
  let recoveryOnly = 0;
  for (const [key, request] of selected) {
    const before = px.get(key);
    let repairedMarks = marks(before);
    for (const symbol of symbolsFor(request)) {
      const donor = recovered.get(symbol);
      if (donor?.length) repairedMarks = fillMissingCloses(repairedMarks, donor, .025, true);
    }
    if (repairedMarks.length > (before?.t.length ?? 0)) {
      repaired.add(key);
      if (!before) recoveryOnly++;
      px.set(key, withMarks(before, repairedMarks));
    }
  }
  return { benchmark: recovered.get(SMALLCAP_INDEX_SYMBOL) ?? [], repaired, recoveryOnly };
}

// ── analytics ──────────────────────────────────────────────────────────────────

export interface TradebookAnalytics {
  refreshWarning?: string;
  priceCoverage?: { incompleteSymbols: string[]; missingIndexDates: number; repairedSymbols?: string[]; cachedSymbols?: string[] };
  ok: true; builtAt: string; tradeCount: number; firstDate: string | null; lastDate: string | null; priceDate: string | null;
  files: Awaited<ReturnType<typeof tradebookFiles>>;
  summary: {
    invested: number; pricedCost: number; pricedCount: number; value: number | null; unrealized: number | null; realized: number; dividends: number;
    xirrAll: number | null; xirrYtd: number | null; xirrFytd: number | null; benchXirrAll: number | null;
    xirrAllAnnualised: boolean; totalGain: number | null; netInvested: number;
  };
  trailing: WindowReturn[];
  byFy: WindowReturn[];
  byYear: WindowReturn[];
  growth: TradebookGrowthPoint[];
  holdings: Array<{ isin: string; symbol: string; qty: number; avgCost: number; cost: number; price: number | null; value: number | null; pnl: number | null; pnlPct: number | null; weight: number | null; firstBuy: string | null; daysHeld: number | null; ltcgPct: number }>;
  pnl: ReturnType<typeof pnlStats>;
  pnlByFy: ReturnType<typeof pnlByFy>;
  bySymbol: Array<{ symbol: string; realized: number; trades: number }>;
  dividends: ReturnType<typeof dividendsByFy>;
  turningLongTerm: ReturnType<typeof lotsTurningLongTerm>;
  unmatched: { count: number; symbols: string[] };
  /** zzz1249 — per-company scorecard (realised + unrealised + dividends), holding-period buckets, what happened after selling */
  stocks?: StockScore[];
  holdBuckets?: HoldBucket[];
  afterSale?: AfterSale[];
  notes: string[];
  ledgerPositions: Array<{ symbol: string; qty: number; avgCost: number; isin: string }>;
  unmatchedIsins: string[];
  tradedSymbols: Array<{ symbol: string; isin: string }>;
  /** zzz1416 — lots still held (euro cost at the buy-date rate) and the behaviour mirror */
  openLots?: EuroLot[];
  behaviour?: Behaviour;
  /** zzz1485 — closed positions per calendar year, for the year review */
  closedYear?: ReturnType<typeof closedByYear>;
}

// zzz1243 — the last result is STORED (key-value store, kept 2 years) and served as it is on every visit. Prices and returns
// are worked out again only when the owner asks (↻ Recompute → force) or uploads new trades (the upload asks with force).
// A stored result built from fewer trades or by an older version is still served, marked `stale` / `outdated`.
const STORE_KEY = 'tradebook:analytics:v1';
export const ANALYTICS_VERSION = 'valuation-coverage-v3';
type Stored = { sig: string; version: string; data: TradebookAnalytics };
let _cache: Stored | null = null;
let _running: { sig: string; promise: Promise<TradebookAnalytics> } | null = null;
let generation = 0;
function invalidateAnalytics() {
  generation++;
  _cache = null;
}

// A delete and fresh upload can have identical row counts and end dates.
// Include execution details so a previous ledger is never mistaken for this one.
export function tradebookSignature(trades: Trade[], marketDate: string): string {
  const hash = createHash('sha256');
  for (const t of [...trades].sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) {
    hash.update(JSON.stringify([t.key, t.date <= marketDate, t.date, t.time, t.exchange,
      t.isin, t.symbol, t.side, t.qty, t.price]));
  }
  return hash.digest('hex');
}

type Coverage = Pick<TradebookAnalytics, 'priceDate' | 'priceCoverage'>;
export function lostCoverage(previous: Coverage, next: Coverage) {
  const before = previous.priceCoverage, after = next.priceCoverage;
  return !!previous.priceDate && previous.priceDate === next.priceDate && !!before && !!after &&
    !before.incompleteSymbols.length && !before.missingIndexDates &&
    (after.incompleteSymbols.length > 0 || after.missingIndexDates > 0);
}

function withAnnualPrices(rows: WindowReturn[], index: readonly CloseMark[]) {
  return rows.map(row => ({...row, indexPrices: row.indexPrices ?? annualIndexPrices(row.from, row.to, index)}));
}

export async function tradebookAnalytics(force = false): Promise<TradebookAnalytics & { stale?: boolean; outdated?: boolean }> {
  const started = generation;
  const trades = await loadTrades();
  const marketDate = istDateIso();
  const sig = tradebookSignature(trades, marketDate);
  if (started !== generation) return tradebookAnalytics(force);
  if (!force) {
    const hit = _cache ?? (await kvGet<Stored>(STORE_KEY).catch(() => null));
    if (hit?.data?.ok && (trades.length || hit.sig === sig)) {
      _cache = hit;
      // Upgrade existing snapshots from the stored NSE series without repricing
      // any holdings or waiting for the external price feeds.
      if (hit.version === ANALYTICS_VERSION && [...hit.data.byFy, ...hit.data.byYear].some(row => row.indexPrices === undefined)) {
        const index = await indexCloses(BENCH_NAME).catch(() => []);
        if (index.length) hit.data = {...hit.data, byFy: withAnnualPrices(hit.data.byFy, index), byYear: withAnnualPrices(hit.data.byYear, index)};
      }
      if (hit.version === ANALYTICS_VERSION && [...hit.data.byFy, ...hit.data.byYear, ...hit.data.trailing].some(r => r.bench && r.bench.borrowed === undefined)) {
        const { growth, byFy, byYear, trailing } = hit.data;
        const restore = (row: WindowReturn) => restoreBenchmarkFunding(row, growth);
        hit.data = { ...hit.data, byFy: byFy.map(restore), byYear: byYear.map(restore), trailing: trailing.map(restore) };
      }
      const files = await tradebookFiles().catch(() => hit.data.files);
      if (started !== generation) return tradebookAnalytics(force);
      return { ...hit.data, files, stale: hit.sig !== sig, outdated: hit.version !== ANALYTICS_VERSION };
    }
  }
  if (_running) {
    if (_running.sig === sig) return _running.promise;
    await _running.promise.catch(() => null);
    return tradebookAnalytics(force);
  }
  const promise = build(trades, marketDate).then(async (data) => {
    const previous = data.priceCoverage?.incompleteSymbols.length || data.priceCoverage?.missingIndexDates
      ? _cache ?? await kvGet<Stored>(STORE_KEY).catch(() => null) : null;
    if (started !== generation) throw Error('Trade history changed during valuation. Recompute the new history.');
    if (previous?.version === ANALYTICS_VERSION && previous.sig === sig && lostCoverage(previous.data, data)) {
      return { ...previous.data, files: data.files,
        refreshWarning: 'The price feed returned incomplete data. Showing the previous complete valuation for the same trades and date.' };
    }
    _cache = { sig, version: ANALYTICS_VERSION, data };
    await kvSet(STORE_KEY, _cache, 730 * 86_400).catch(() => undefined);
    return data;
  }).finally(() => { _running = null; });
  _running = { sig, promise };
  return promise;
}

async function build(storedTrades: Trade[], marketDate: string): Promise<TradebookAnalytics> {
  const files = await tradebookFiles();
  const today = dayMs(marketDate);
  const rawTrades = storedTrades.filter(t => t.date <= marketDate);
  // zzz1239 — one company = one instrument (missing BSE ISINs, split-changed ISINs, renames, mergers)
  const nseIsin = await nseEquityIsins().catch(() => ({} as Record<string, string>));
  const trades = normalizeTrades(rawTrades, (sym) => nseIsin[sym] ?? null);
  const nowSymbol = new Map<string, string>();   // company key → today's NSE symbol
  for (const [sym, isin] of Object.entries(nseIsin)) nowSymbol.set(companyKey(isin), sym);
  const notes: string[] = [
    'Brokerage, STT and other charges are not in a tradebook — gains here are before charges and tax.',
    'Splits and bonus issues are applied from Yahoo\'s records, checked against your own trade prices, so quantities are in today\'s share units.',
    'Gains and XIRR include estimated cash dividends (shares held before each ex-date × dividend per share). Nifty Smallcap 100 is a price index — its dividends are not in it, so the comparison slightly favours the book.',
  ];
  if (rawTrades.length < storedTrades.length) notes.push(`${storedTrades.length - rawTrades.length} trades dated after ${marketDate} are awaiting their trade date and are excluded from this valuation.`);
  // first pass without splits, only to know the instruments and their latest symbols
  const pre = buildLedger(trades);
  const cands = new Map<string, PriceRequest>();
  const symsOf = new Map<string, Trade[]>();
  const held = new Set(pre.positions.map(p => p.isin));
  const completed = lastCompletedSession('IN', new Date());
  for (const t of trades) { const a = symsOf.get(t.isin) || []; a.push(t); symsOf.set(t.isin, a); }
  const boundaries = valuationBoundaries(dayMs(pre.firstDate ?? completed), dayMs(completed));
  for (const [isin, sym] of pre.symbolOf) {
    const seen = (symsOf.get(isin) ?? []).slice().sort((a, b) => b.date.localeCompare(a.date));
    const options = new Map<string, PriceCandidate>();
    const add = (symbol: string | undefined, venue?: Venue) => {
      if (!symbol || (!venue && /^\d+$/.test(symbol))) return;
      options.set(`${venue ?? 'auto'}:${symbol}`, { symbol, venue });
    };
    add(nowSymbol.get(isin), 'NSE');
    for (const t of seen) {
      const venue = t.exchange === 'NSE' || t.exchange === 'BSE' ? t.exchange : undefined;
      // Zerodha sometimes appends the BSE group to the trading symbol.
      if (venue === 'BSE' && /-[A-Z]$/.test(t.symbol)) add(t.symbol.slice(0, -2), venue);
      add(t.symbol, venue);
    }
    add(sym);
    cands.set(isin, { options: [...options.values()], boundaries: boundaries.filter(t => qtyAt(pre, isin, t) > 0),
      first: dayMs(seen.at(-1)?.date ?? completed), last: dayMs(held.has(isin) ? completed : seen[0]?.date ?? completed) });
  }
  const exactDates = [...new Set(pre.flows.filter(f => f.amt !== 0).map(f => isoDay(f.t)))];
  const indexTask = pre.firstDate
    ? ensureIndexHistory(isoDay(dayMs(pre.firstDate) - 7 * DAY), completed, 90_000, { name: BENCH_NAME, dates: exactDates }).catch(() => undefined)
    : Promise.resolve();
  const {px,repaired,cached} = await pricesFor(cands, 135_000, dayMs(completed));
  const recovery = cands.size ? await recoverPriceCoverage(px, cands, completed) : { benchmark: [], repaired: new Set<string>(), recoveryOnly: 0 };
  await indexTask;
  const official = await indexCloses(BENCH_NAME).catch(() => []);
  const index = fillMissingCloses(official, recovery.benchmark, .00001);
  const bench = index.length ? withMarks(null, index) : null;
  const knownIndexDays = new Set(index.map(p => isoDay(p.t)));
  const missingIndexDates = exactDates.filter(d => !knownIndexDays.has(d));
  if (index.length > official.length) notes.push('Missing Nifty Smallcap 100 dates were filled from the same index on TradingView.');
  if (missingIndexDates.length) notes.push(`The benchmark still needs official closes on ${missingIndexDates.length} trade dates (${missingIndexDates.slice(0, 5).join(', ')}${missingIndexDates.length > 5 ? ' …' : ''}).`);
  for (const key of recovery.repaired) repaired.add(key);
  const symbolsOf = (keys: Set<string>) => [...keys].map(key => nowSymbol.get(key) ?? pre.symbolOf.get(key) ?? key).sort();
  if (repaired.size) notes.push(`Additional exchange histories filled missing closes for ${repaired.size} instruments. Overlapping quotes use the primary listing.`);
  if (cached.size) notes.push(`Fallback prices for ${cached.size} instruments use previously saved market closes, checked by date.`);
  if (recovery.recoveryOnly) notes.push(`${recovery.recoveryOnly} instruments use the exchange price fallback. Their dividend history may be incomplete.`);
  const missing = [...cands].filter(([key]) => !px.has(key)).map(([key, request]) => request.options[0]?.symbol ?? key);
  if (!pre.firstDate) notes.push('No trades yet — upload your broker tradebook files (Excel or CSV) to see returns.');
  const priceAt = (isin: string, t: number) => closeAt(px.get(isin), t);
  const openAt = (isin: string, startT: number) => {
    const p = px.get(isin);
    if (!p || !p.t.length) return null;
    if (p.t[0] > startT) return { t: p.t[0], px: p.c[0] };   // listed (or first priced) after the first file
    const c = closeAt(p, startT - DAY);
    return c ? { t: startT, px: c } : null;
  };
  // zzz1239 — the price source's splits, plus splits read from an ISIN change in the files when it has none near that date
  // zzz1242 — and checked against the trades: price ÷ adjusted close must be the split factor. Where the price source's list
  // does not explain the trades, the units are read from the trades themselves (see splitsForInstrument).
  const inferred = inferIsinSplits(rawTrades);
  const splitMap = new Map<string, Split[] | undefined>();
  const fromTrades: string[] = [];
  const demergerNotes: string[] = [];
  for (const [isin, ts] of symsOf) {
    const r0 = splitsForInstrument(ts, (t) => closeAt(px.get(isin), t), px.get(isin)?.splits, inferred.get(isin));
    const dm = dropDemergerSplits([...ts.map((x: any) => String(x.symbol ?? '')), nowSymbol.get(isin) ?? '', pre.symbolOf.get(isin) ?? ''], r0.splits);   // zzz1374
    if (dm.dropped.length) demergerNotes.push(`${nowSymbol.get(isin) ?? pre.symbolOf.get(isin) ?? isin} (${dm.dropped.map((x) => isoDay(x.t)).join(', ')})`);
    const r = { ...r0, splits: dm.splits };
    splitMap.set(isin, r.splits);
    if (r.source === 'trades') fromTrades.push(`${nowSymbol.get(isin) ?? pre.symbolOf.get(isin) ?? isin} (${(r.splits || []).map((x) => `${isoDay(x.t)} ×${+x.ratio.toFixed(2)}`).join(', ') || 'none'})`);
  }
  const splitsOf = (isin: string): Split[] | undefined => splitMap.get(isin);
  if (demergerNotes.length) notes.push(`A price drop on a demerger is not a split — no share-count change applied for: ${demergerNotes.join('; ')}.`);
  if (fromTrades.length) notes.push(`Split / bonus records that did not match your trade prices were read from the trades instead (price ÷ that day's adjusted close): ${fromTrades.slice(0, 20).join('; ')}${fromTrades.length > 20 ? ' …' : ''}.`);
  const l: Ledger = buildLedger(trades, splitsOf, openAt);
  const benchAt = bench ? (t: number) => closeAt(bench, t) : undefined;
  const benchmarkFlowClose = bench ? (t: number) => closeAt(bench, t, 0) : undefined;
  if (missing.length) notes.push(`Price history is unavailable for ${missing.length} instruments (${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ' …' : ''}).`);
  notes.push('Price marks use a close from the last seven calendar days. Window returns require usable opening and closing values. Benchmark returns also require an index close on each cash-flow date.');

  const first = l.firstDate ? dayMs(l.firstDate) : today;
  const lastPriceT = Math.max(...Array.from(px.values()).map((p) => p.t[p.t.length - 1] || 0), 0);
  const asOf = tradebookValuationDate(today, l.lastDate, lastPriceT);

  // holdings
  const showSym = (isin: string, sym: string) => nowSymbol.get(isin) ?? sym;   // zzz1239 — today's NSE symbol for a renamed company
  const marked = l.positions.map((p) => {
    const price = priceAt(p.isin, asOf);
    const value = price != null ? p.qty * price : null;
    const lt = p.lots.filter((lot) => dayMs(lot.date) < asOf - 365 * DAY).reduce((s, lot) => s + lot.qty, 0);
    return {
      isin: p.isin, symbol: showSym(p.isin, p.symbol), qty: p.qty, avgCost: p.avgCost, cost: p.cost, price, value,
      pnl: value != null ? value - p.cost : null, pnlPct: value != null && p.cost > 0 ? (value - p.cost) / p.cost : null,
      firstBuy: p.lots[0]?.date ?? p.firstBuy, daysHeld: p.lots[0] ? Math.round((asOf - dayMs(p.lots[0].date)) / DAY) : null,
      ltcgPct: p.qty > 0 ? lt / p.qty : 0,
    };
  }).sort((a, b) => (b.value ?? b.cost) - (a.value ?? a.cost));

  const priced = marked.filter(p => p.value !== null);
  const pricedCost = priced.reduce((s, p) => s + p.cost, 0);
  const pricedValue = priced.reduce((s, p) => s + (p.value ?? 0), 0);
  const holdings = marked.map(p => ({ ...p, weight: p.value !== null && pricedValue > 0 ? p.value / pricedValue : null }));
  const invested = holdings.reduce((s, p) => s + p.cost, 0);
  const pnlAll = pnlStats(l.realized);
  const netInvested = -l.flows.reduce((s, f) => s + f.amt, 0);
  const divs = dividendsByFy(l, (isin) => px.get(isin)?.divs?.filter(d => d.t <= asOf));
  const divTotal = divs.byFy.reduce((s, x) => s + x.amount, 0);
  // zzz1242 — estimated dividends are cash received: in every period's gain and XIRR
  const divFlows: Flow[] = divs.items.map((d) => ({ t: dayMs(d.exDate), amt: d.amount }));
  const returns = (label: string, from: number, to: number) => windowReturn(l, label, from, to, priceAt, benchAt, divFlows, benchmarkFlowClose);

  // windows
  const yr = new Date(asOf).getUTCFullYear();
  const fyStartYear = new Date(asOf).getUTCMonth() >= 3 ? yr : yr - 1;
  const ytd = returns(`${yr} so far`, Math.max(first, Date.UTC(yr, 0, 1)), asOf);
  const fytd = returns(`${fyOf(isoDay(asOf))} so far`, Math.max(first, Date.UTC(fyStartYear, 3, 1)), asOf);
  const sinceStart = returns('Since start', first, asOf);
  const trailing: WindowReturn[] = [];
  for (const [label, yrs] of [['1 year', 1], ['3 years', 3]] as const) {
    const from = Date.UTC(new Date(asOf).getUTCFullYear() - yrs, new Date(asOf).getUTCMonth(), new Date(asOf).getUTCDate()) + DAY;
    if (from >= first) trailing.push(returns(label, from, asOf));
  }
  trailing.push(sinceStart);
  const byFy: WindowReturn[] = [];
  for (let y = new Date(first).getUTCMonth() >= 3 ? new Date(first).getUTCFullYear() : new Date(first).getUTCFullYear() - 1; y <= fyStartYear; y++) {
    const from = Math.max(first, Date.UTC(y, 3, 1)), to = Math.min(asOf, Date.UTC(y + 1, 2, 31));
    byFy.push(returns(fyOf(isoDay(Date.UTC(y, 3, 1))) + (to < Date.UTC(y + 1, 2, 31) ? ' (so far)' : ''), from, to));
  }
  const byYear: WindowReturn[] = [];
  for (let y = new Date(first).getUTCFullYear(); y <= yr; y++) {
    const from = Math.max(first, Date.UTC(y, 0, 1)), to = Math.min(asOf, Date.UTC(y, 11, 31));
    byYear.push(returns(String(y) + (to < Date.UTC(y, 11, 31) ? ' (so far)' : ''), from, to));
  }

  // zzz1242 — growth day by day (weekdays): value, cost of the shares held, net money put in, and the same money in the index
  const days: number[] = [];
  for (let t = first; t <= asOf; t += DAY) { const wd = new Date(t).getUTCDay(); if (t === first || (wd !== 0 && wd !== 6)) days.push(t); }
  if (days[days.length - 1] !== asOf) days.push(asOf);
  const growth = dailySeries(l, days, priceAt, benchAt, benchmarkFlowClose);

  const bySym = new Map<string, { realized: number; trades: number }>();
  for (const r of l.realized) { const x = bySym.get(r.symbol) || { realized: 0, trades: 0 }; x.realized += r.pnl; x.trades++; bySym.set(r.symbol, x); }

  const benchAll = sinceStart.bench?.xirr ?? null;
  if (l.demerged.length) notes.push(`Shares received in demergers (no money paid; their cost stays with the parent): ${Array.from(new Set(l.demerged.map((d) => `${d.symbol} from ${d.parent}`))).join(', ')}.`);
  const mergedSeen = MERGERS.filter((m) => rawTrades.some((t) => t.symbol === m.from));
  if (mergedSeen.length) notes.push(`Mergers applied: ${mergedSeen.map((m) => m.note).join('; ')}.`);
  if (l.unmatched.length) notes.push(`${new Set(l.unmatched.map((u) => u.isin)).size} instruments have sells without a recorded buy. Performance uses available opening market values for these shares. Realised gains require the original cost basis.`);
  return {
    ok: true, builtAt: new Date().toISOString(), tradeCount: l.tradeCount, firstDate: l.firstDate, lastDate: l.lastDate, priceDate: isoDay(asOf), files,
    summary: {
      invested, pricedCost, pricedCount: priced.length, value: priced.length || holdings.length === 0 ? pricedValue : null,
      unrealized: priced.length ? pricedValue - pricedCost : null, realized: pnlAll.total, dividends: divTotal,
      xirrAll: sinceStart.xirr, xirrAllAnnualised: sinceStart.annualised, xirrYtd: ytd.xirr, xirrFytd: fytd.xirr, benchXirrAll: benchAll,
      totalGain: sinceStart.gain, netInvested,
    },
    trailing, byFy: withAnnualPrices(byFy, index), byYear: withAnnualPrices(byYear, index), growth, holdings,
    priceCoverage: {
      incompleteSymbols: [...new Set([...trailing, ...byFy, ...byYear].flatMap(w => w.estimatedSymbols))].sort(),
      missingIndexDates: missingIndexDates.length, repairedSymbols: symbolsOf(repaired), cachedSymbols: symbolsOf(cached),
    },
    pnl: pnlAll, pnlByFy: pnlByFy(l.realized), closedYear: closedByYear(l.realized, showSym),
    bySymbol: Array.from(bySym.entries()).map(([symbol, v]) => ({ symbol, ...v })).sort((a, b) => b.realized - a.realized),
    dividends: { byFy: divs.byFy, items: divs.items.slice(0, 400) },
    turningLongTerm: lotsTurningLongTerm(l, asOf, 60),
    stocks: stockScorecard(trades, l.realized, holdings, divs.items, showSym, l.positions.flatMap((p) => p.lots.map((lot) => ({ isin: p.isin, date: lot.date, cost: lot.qty * lot.px })))),
    holdBuckets: holdBuckets(l.realized),
    afterSale: afterSale(l.realized, new Set(l.positions.map((p) => p.isin)), (isin) => priceAt(isin, asOf), showSym).sort((a, b) => b.amount - a.amount),
    unmatched: { count: l.unmatched.length, symbols: Array.from(new Set(l.unmatched.map((u) => u.symbol))).slice(0, 60) },
    notes,
    ledgerPositions: l.positions.map((p) => ({ symbol: showSym(p.isin, p.symbol), qty: p.qty, avgCost: p.avgCost, isin: p.isin })),
    openLots: l.positions.flatMap((p) => p.lots.filter((x) => x.qty > 0 && x.px > 0).map((x) => ({ symbol: showSym(p.isin, p.symbol), date: x.date, qty: x.qty, px: x.px }))),
    behaviour: await behaviour(l, trades, (k) => px.get(k)?.bars, (t) => (bench ? closeAt(bench, t) : null), showSym, new Date().toISOString(), yieldToServer),
    unmatchedIsins: Array.from(new Set(l.unmatched.map((u) => u.isin))),
    tradedSymbols: Array.from(new Set([...trades.map((t) => `${t.symbol}|${t.isin}`), ...l.positions.map((p) => `${showSym(p.isin, p.symbol)}|${p.isin}`)])).map((x) => { const [symbol, isin] = x.split('|'); return { symbol, isin }; }),
  };
}

// Read-only projection for Portfolio Book. Visiting Holdings must never
// trigger a valuation, a portfolio write or a tradebook import.
export async function savedLotSnapshot() {
  const version = generation;
  const hit = _cache ?? await kvGet<Stored>(STORE_KEY);
  if (!hit?.data?.ok || hit.version !== ANALYTICS_VERSION || !hit.data.openLots?.length) return null;
  const trades = await loadTrades();
  if (version !== generation || hit.sig !== tradebookSignature(trades, istDateIso())) return null;
  return hit.data;
}

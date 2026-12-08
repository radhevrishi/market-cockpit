// PATCH 1016 — NSE Bhavcopy integration for D1/Gap price data.
//
// Replaces Yahoo Finance (which blocks Railway IPs intermittently) with
// NSE's official end-of-day bhavcopy CSV — a static archive file that
// never rejects requests. URL format:
//   https://archives.nseindia.com/products/content/sec_bhavdata_full_DDMMYYYY.csv
//
// Each CSV contains every NSE-listed security's OHLCV for the day:
//   SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE,
//   LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, ...
//
// Per-symbol data is cached in KV indefinitely (historical bhavcopy data
// is immutable). A "loaded" flag prevents re-fetching the full CSV.

import { kvGet, kvSet, isRedisAvailable } from '@/lib/kv';

export interface BhavData {
  symbol: string;
  date: string;          // YYYY-MM-DD
  prev_close: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  delivery_pct: number | null;
}

export interface PriceReaction {
  gap_pct: number | null;        // (open - prev_close) / prev_close * 100
  d1_pct: number | null;         // (close - prev_close) / prev_close * 100
  // zzz231 — 2-trading-day cumulative reaction. Computed as (day2_close - prev_close) / prev_close.
  d2_pct: number | null;
  // zzz231 — cumulative % close move from reaction day to most recent bhavcopy day.
  move_pct: number | null;
  current_price: number | null;
  prev_close: number | null;
  volume: number | null;
  delivery_pct: number | null;
}

const BHAV_URL = (ddmmyyyy: string) =>
  `https://archives.nseindia.com/products/content/sec_bhavdata_full_${ddmmyyyy}.csv`;

function isoToDdmmyyyy(iso: string): string {
  // '2026-05-27' → '27052026'
  const [y, m, d] = iso.split('-');
  return `${d}${m}${y}`;
}

function shiftDate(iso: string, days: number): string {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isWeekend(iso: string): boolean {
  const dow = new Date(iso).getUTCDay();
  return dow === 0 || dow === 6;
}

/** Parse the bhavcopy CSV. Field names have leading whitespace. */
function parseBhavcopy(csv: string, isoDate: string): Map<string, BhavData> {
  const out = new Map<string, BhavData>();
  const lines = csv.split('\n');
  if (lines.length < 2) return out;
  // Header: SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',').map((c) => c.trim());
    if (cols.length < 15) continue;
    const series = cols[1];
    // Only EQ (equity) and SM (SME) series — skip GS/GB/Bonds etc.
    if (series !== 'EQ' && series !== 'SM' && series !== 'BE' && series !== 'BZ') continue;
    const symbol = cols[0];
    const prevClose = parseFloat(cols[3]);
    const open = parseFloat(cols[4]);
    const high = parseFloat(cols[5]);
    const low = parseFloat(cols[6]);
    const close = parseFloat(cols[8]);
    const volume = parseFloat(cols[10]);
    const delivPer = parseFloat(cols[14]);
    if (!Number.isFinite(prevClose) || !Number.isFinite(open) || !Number.isFinite(close)) continue;
    out.set(symbol.toUpperCase(), {
      symbol,
      date: isoDate,
      prev_close: prevClose,
      open,
      high: Number.isFinite(high) ? high : 0,
      low: Number.isFinite(low) ? low : 0,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
      delivery_pct: Number.isFinite(delivPer) ? delivPer : null,
    });
  }
  return out;
}

const BHAV_TIMEOUT_MS = 12_000;

// PATCH 1016b — memory-safe module-level cache. The 2000-entry Promise.all
// KV bulk-write in the original Patch 1016 spiked memory and OOM'd Railway.
// Instead: parse the CSV once per warm container per date, hold the Map in
// process memory (~1-2 MB), and write ONLY individually-requested symbols to
// KV (lazy, small). The mem cache is bounded to the 5 most-recent dates.
const _memCache = new Map<string, Map<string, BhavData>>();
const _memOrder: string[] = [];
const MEM_MAX_DATES = 5;

function _memPut(isoDate: string, map: Map<string, BhavData>) {
  _memCache.set(isoDate, map);
  _memOrder.push(isoDate);
  while (_memOrder.length > MEM_MAX_DATES) {
    const evict = _memOrder.shift();
    if (evict && evict !== isoDate) _memCache.delete(evict);
  }
}

// zzz1211 — a date whose file is not there (not traded yet, holiday, NSE refusing this host) was fetched again for EVERY
// symbol: one KV read + one 12 s NSE call per symbol per request (≈4,600 reads in the first minutes after a restart, and
// the slow pages). Now: one fetch per date at a time (shared), and a miss is remembered — 10 min for today / a recent date,
// 6 h for a date more than 5 days back — so the next symbols answer at once with no Redis and no NSE call.
const _missUntil = new Map<string, number>();
const _inflight = new Map<string, Promise<Map<string, BhavData>>>();
export function bhavMissTtlMs(isoDate: string, now = Date.now()): number {
  const ageDays = (now - Date.parse(`${isoDate}T00:00:00Z`)) / 86_400_000;
  return ageDays > 5 ? 6 * 3600_000 : 10 * 60_000;
}
export function _bhavKnownMissing(isoDate: string, now = Date.now()): boolean {
  const u = _missUntil.get(isoDate);
  if (u == null) return false;
  if (u > now) return true;
  _missUntil.delete(isoDate);
  return false;
}
async function fetchBhavcopyMap(isoDate: string): Promise<Map<string, BhavData>> {
  // In-memory first
  const mem = _memCache.get(isoDate);
  if (mem) return mem;
  if (_bhavKnownMissing(isoDate)) return new Map();
  // a future date has no file yet
  if (isoDate > new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)) return new Map();
  const fly = _inflight.get(isoDate);
  if (fly) return fly;
  const p = fetchBhavcopyMapOnce(isoDate).then((m) => {
    if (!m.size) { _missUntil.set(isoDate, Date.now() + bhavMissTtlMs(isoDate)); if (_missUntil.size > 200) _missUntil.clear(); }
    return m;
  }).finally(() => _inflight.delete(isoDate));
  _inflight.set(isoDate, p);
  return p;
}
async function fetchBhavcopyMapOnce(isoDate: string): Promise<Map<string, BhavData>> {

  const ddmm = isoToDdmmyyyy(isoDate);
  const url = BHAV_URL(ddmm);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), BHAV_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'text/csv,text/plain,*/*' },
      signal: ctrl.signal,
    });
    // zzz241 — do not memo-cache empty on transient failure; retry gets a chance
    if (!res.ok) { return new Map(); }
    const csv = await res.text();
    const parsed = parseBhavcopy(csv, isoDate);
    _memPut(isoDate, parsed);  // hold in memory, NO bulk KV write
    // Mark date loaded so cross-container we know it was attempted
    if (isRedisAvailable() && parsed.size > 0) {
      kvSet(`bhav:loaded:${isoDate}`, true, 24 * 3600).catch(() => null);
    }
    return parsed;
  } catch {
    // zzz241 — do not cache empties on catch; let next request retry
    return new Map();
  } finally {
    clearTimeout(t);
  }
}

/** Get single-symbol bhavcopy data — per-symbol KV cache, then full-map fetch. */
export async function getBhavForSymbol(symbol: string, isoDate: string): Promise<BhavData | null> {
  const sym = symbol.toUpperCase();
  // zzz1203: the day's file already parsed in this process answers first (no Redis read; was ~1,600 reads an hour)
  const inMem = _memCache.get(isoDate);
  if (inMem && inMem.size > 0) return inMem.get(sym) || null;
  if (_bhavKnownMissing(isoDate)) return null;   // zzz1211: the day's file was just looked for and is not there
  // 1. Per-symbol KV cache (only symbols actually looked up get written here)
  if (isRedisAvailable()) {
    try {
      const cached = await kvGet<BhavData>(`bhav:v1:${isoDate}:${sym}`);
      if (cached) return cached;
    } catch {}
  }
  // 2. Full-map fetch (in-memory cached per container)
  const map = await fetchBhavcopyMap(isoDate);
  const data = map.get(sym) || null;
  // 3. Lazily write JUST this symbol to KV for cross-container reuse
  if (data && isRedisAvailable()) {
    kvSet(`bhav:v1:${isoDate}:${sym}`, data, 90 * 24 * 3600).catch(() => null);
  }
  return data;
}

/**
 * Compute price reaction for a given filing date.
 * Tries: filing_date → +1 → +2 → +3 (in case filing day was weekend/holiday).
 * Returns gap_pct, d1_pct, current_price (close of reaction day), prev_close.
 */
export async function getPriceReaction(symbol: string, filingDateIso: string): Promise<PriceReaction> {
  const empty: PriceReaction = {
    gap_pct: null, d1_pct: null, d2_pct: null, move_pct: null,
    current_price: null, prev_close: null,
    volume: null, delivery_pct: null,
  };
  if (!symbol || !filingDateIso) return empty;
  // Try the filing date itself, then up to +3 days for weekends/holidays.
  let attempt = filingDateIso;
  for (let i = 0; i < 5; i++) {
    if (isWeekend(attempt)) {
      attempt = shiftDate(attempt, 1);
      continue;
    }
    const bhav = await getBhavForSymbol(symbol, attempt);
    if (bhav && bhav.prev_close > 0) {
      const gap = ((bhav.open - bhav.prev_close) / bhav.prev_close) * 100;
      const d1 = ((bhav.close - bhav.prev_close) / bhav.prev_close) * 100;
      const anchorPrev = bhav.prev_close;
      // zzz241 — walk forward for day-2 close (skip weekends). Widened from 5 → 10
      // so long weekends + missing bhavcopies still yield D2.
      let d2Pct: number | null = null;
      let d2Close: number | null = null;
      let d2Date = attempt;
      for (let j = 0; j < 10; j++) {
        d2Date = shiftDate(d2Date, 1);
        if (isWeekend(d2Date)) continue;
        const bhav2 = await getBhavForSymbol(symbol, d2Date);
        if (bhav2 && bhav2.close > 0) {
          d2Pct = ((bhav2.close - anchorPrev) / anchorPrev) * 100;
          d2Close = bhav2.close;
          break;
        }
      }
      // zzz241 — Walk BACKWARD from today with WEEKDAY-BUDGETED counter.
      // Previous zzz237 walk of 5 iterations blew budget on 2 weekend days,
      // leaving only 3 real fetches. If today's bhavcopy is 404 (published late)
      // + yesterday empty-cached, move_pct falls back to D1 close and looks broken.
      // New: burn up to 10 real WEEKDAY fetches, up to 20 total date shifts.
      let lastClose: number | null = d2Close ?? bhav.close;
      const today = new Date().toISOString().slice(0, 10);
      let walkDate = today;
      let found = false;
      let weekdayFetches = 0;
      for (let k = 0; k < 20 && !found && weekdayFetches < 10; k++) {
        if (!isWeekend(walkDate)) {
          weekdayFetches++;
          const bhavK = await getBhavForSymbol(symbol, walkDate);
          if (bhavK && bhavK.close > 0) {
            lastClose = bhavK.close;
            found = true;
          }
        }
        walkDate = shiftDate(walkDate, -1);
      }
      const movePct = lastClose != null ? ((lastClose - anchorPrev) / anchorPrev) * 100 : null;
      return {
        gap_pct: gap,
        d1_pct: d1,
        d2_pct: d2Pct,
        move_pct: movePct,
        current_price: lastClose ?? bhav.close,
        prev_close: bhav.prev_close,
        volume: bhav.volume,
        delivery_pct: bhav.delivery_pct,
      };
    }
    attempt = shiftDate(attempt, 1);
  }
  return empty;
}

/**
 * zzz1364 — one session's close ÷ previous close for every NSE equity (prev_close is adjusted by NSE on ex-dates, so a
 * chain of these ratios is a split-proof return). Stored compactly per day (past days never change); a weekday with no
 * file older than 4 days is stored as empty (a holiday). Returns null when the day could not be read yet.
 */
export async function bhavDayRatios(isoDate: string): Promise<Record<string, number> | null> {
  const key = `bhav-ret:v1:${isoDate}`;
  if (isRedisAvailable()) {
    try { const c = await kvGet<Record<string, number>>(key); if (c && typeof c === 'object') return c; } catch { /* read below */ }
  }
  const map = await fetchBhavcopyMap(isoDate);
  const ageDays = (Date.now() - Date.parse(isoDate + 'T12:00:00Z')) / 86_400_000;
  if (!map.size) {
    if (ageDays > 4 && isRedisAvailable()) kvSet(key, {}, 400 * 86400).catch(() => null);
    return ageDays > 4 ? {} : null;
  }
  const out: Record<string, number> = {};
  for (const [sym, b] of map) {
    if (b.prev_close > 0 && b.close > 0) out[sym] = Math.round((b.close / b.prev_close) * 1e5) / 1e5;
  }
  if (isRedisAvailable()) kvSet(key, out, 400 * 86400).catch(() => null);
  return out;
}

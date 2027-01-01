// zzz983 — PINE SCREENER (our own, like TradingView's Pine Screener): which companies' charts show a pattern right now.
//
// How patterns get into the data: the screener builds (us-build.ts / in-build.ts) already download ~5 years of Yahoo daily
// bars per company for the price figures (tech-fetch.ts). While those bars are in memory, `techEntry` below also runs the
// chart-pattern engine (lib/chart-patterns.ts — the same one the chart's pattern line uses) and keeps the hits with
// likelihood ≥ 35 as compact tags next to the price figures. The tags are stored with the price figures (one database row per
// market), so a company that is not re-read in a run keeps its last tags; `patAt` is the date of the last bar the patterns
// were read from (a pattern is "as of" that close — or, when read during a session, that day's live bar).
// `patV` is the version of this scan: an entry without the current version is re-read on the next build.
// zzz993 (MC-02) — every entry carries `scan` (status ready / no-pattern / insufficient-history / invalid-data / error /
// stale-version, scan version, usable bars, as-of, volume coverage); only a current, ready scan exposes tags. (MC-01) — the
// entry also keeps the close it was read from (`scanPx` / `scanAt` / `scanSrc`), so the row's latest quote (`px`, which in the
// US comes from Nasdaq, not from the Yahoo bars) can be shown next to it with its own source instead of silently mixing.
//
// The rest of this file is pure: the filters the page applies (bias / sub-pattern / stage / likelihood / distance to the
// pivot / liquidity), counts per pattern for the chips, and the cleaning of saved Pine screens.
import { analyzePatterns, analyzeDailyAs, toTags, PATTERN_META, PATTERN_IDS, PATTERN_MIN_HISTORY, LONG_BASE_MONTHS, type PatternId, type PatternTag, type PatternAnalysis, type PBar } from '../chart-patterns';
import { tenWeekAverage } from '../command-center/ibd-leaders';
import { techFigures, closedFigures, usSessionOpen, liveSessionBar, recentBars, TECH_FIGURE_DAYS, PRICE_LEVEL_KEYS, pxFull, type DailyBars } from './tech';
import { fcfmSourceText, passes, cleanScreens, fieldOf, filterKeys, filterLabel, evalPattern, patMissingWhy, tagDirDist, shapeWord, PATTERN_TFS, FIELDS, type Filter, type NumKey, type PatTf, type PatternEval } from './filters';
import type { ScreenMarket, ScreenRow } from './types';
import type { TechStored } from './tech-fetch';
import { strongCloseFigures } from './strong-close';
import { reclaimFields } from './ema-reclaim';
import { tvFigures, rsRatings, type TvFigures } from './tv-screens';
import { setupFigures, SETUP_FIGURE_KEYS, type SetupBar, type SetupFigures } from '../setups';
import { passesResult, resultRuleOn, resultRuleText, marketToday } from './latest-result';
import { accEntry, accRowFields, barVolX, ACC_ROW_KEYS, DLV_ROW_KEYS } from './acc-row';
import { vwapFigures, type VwapFigures, type ResultsDate } from '../anchored-vwap';   // zzz1310d

/** Bump when the engine or the stored tag changes: every stored entry without it is re-read on the next build. */
export const PATTERN_SCAN_VERSION = 11;   // 11 = zzz1024: watchlist recall audit (line triangles with volatility-aware flat lines, bottoms after a ≥ 30% fall, triangles voided by a close beyond the sloped line; cp-3.5-triangles) — every stored reading is re-read; 10 = zzz1014: chart-pattern recall audit (flat bases to 20% / near-record lips, base breakouts read where they happen, wicks above a lip, deep-cup roundness, monthly reversals over 4 years, last-turn candidates, H&S search window; cp-3.4-recall) — every stored reading is re-read; 9 = zzz1009: weekly double / triple / H&S span ≥ 5 weekly candles, hits carry breakT / breakAgo (cp-3.3-indicator) — every stored reading is re-read; 8 = zzz1008: auditable geometry on every tag (pts / ev), the 1-year-high runaway rule for reversals and the 6-candle monthly minimum (cp-3.2-geometry) — every stored reading is re-read; 7 = zzz1005: chart-pattern precision audit (real turning points, cp-3.1-precision) — every stored reading is re-read; 2 = zzz984: + the owner's TradingView indicator fields (tv-screens.ts); 3 = zzz987: + Stage Analysis (TheWrap method); 4 = zzz990: chart-pattern audit (volume missingness, IPO first base + listing date, projected sloped boundaries, strict HTF); 5 = zzz993: scan status / quality (MC-02) + scan-close provenance (MC-01) + weekly / monthly patterns (patW / patM); 6 = zzz1003: W / M scans always carry their own close `px` (PS-01), the daily scan reads COMPLETED sessions only (+ an optional provisional live reading, PS-03), monthly scans read ~10 years (PS-07)
/** zzz1003 (PS-01) — older scan versions whose DAILY reading is still shown during the changeover to the current version: their daily
 *  tags / fields are what the current version would show for a completed session (a v5 entry read during a session is labelled
 *  `session: 'provisional'`). Their WEEKLY / MONTHLY readings are NOT shown (v5 W / M scans may lack `px`, the close their `d` is
 *  measured from): they read as 'stale-version' until the company is re-read. */
export const PATTERN_SCAN_DAILY_COMPAT: readonly number[] = [5];
/** zzz1003 (PS-07) — monthly bars a monthly scan asks for (10 years); the daily / weekly scans and every price figure keep reading the
 *  last ~5 years (TECH_FIGURE_DAYS), exactly as before. */
export const MONTHLY_HISTORY_REQ = 120;
/** zzz1003 (PS-07) — monthly bars a pattern needs to be read in full on M: its longest formation + the prior-trend window (130 sessions
 *  = 6 months) + the failed-breakout window (40 sessions = 2 months), never under the engine-wide 24. Only the rounding (U) base,
 *  which may span LONG_BASE_MONTHS (60) months, needs more than 24; the others' longest monthly body is ~16 months (330 sessions). */
export const MONTHLY_CONTEXT_BARS: Partial<Record<PatternId, number>> = { u_base: LONG_BASE_MONTHS + 6 + 2 };
/** Only hits at least this likely are stored (the engine's own floor is 35 as well). */
export const PATTERN_MIN_STORE = 35;
/** zzz993 (MC-01) — latest quote and scan close further apart than this (%) on the same (or an unknown) date = vendors disagree. */
export const PX_CONFLICT_PCT = 2;
/** zzz993 (MC-01) — what the daily bars are: Yahoo's chart `close` is adjusted for splits (and bonus issues), NOT for dividends. */
export const SCAN_BASIS = 'split-adjusted price';

/** A stored pattern: the engine's compact tag plus its length in trading days (`l`) and depth % (`dp`).
 *  zzz993: `vq: 0` = the pattern's bars carry too little usable volume (engine volumeOk false — "volume not confirmed");
 *  `tf` = timeframe of the bars ('D' when absent; 'W' / 'M' for patW / patM); `dq` (only in the page's lean rows) = distance
 *  to the pivot from the LATEST QUOTE (px), %, same sign rule as `d` — `d` itself is always from the scan close. */
export interface ScreenPatternTag extends PatternTag { l?: number; dp?: number | null; vq?: 0; tf?: 'D' | 'W' | 'M'; dq?: number; lu?: 'd' | 'w' | 'm'; lv?: 1; bx?: number }
//   zzz1046a — `bx` (daily breakout tags only, s 'b') = the volume of the first close beyond the pivot ÷ the average volume of the 50
//   sessions before it (acc-row.ts barVolX); absent when that session or its volume is unknown (tags read before zzz1046a too).
//   zzz1003 (PS-03) — `lv: 1` = a PROVISIONAL daily tag read with today's unfinished session (row `patLive`, scanned at
//   `scanLive.at`); its `d` is from the live bar's close (scanLive.px). Never part of `pat`.
//   zzz998 — `lu` = the unit of `l`: 'w' (weeks) on weekly tags, 'm' (months) on monthly tags; absent on daily tags (= trading days).
//   Use tagLengthText(tag) to show it.

/** zzz998 — a tag's length in words with its unit: daily "9 d" (from 10 bars shown in weeks, "6 wk", 5 sessions a week),
 *  weekly "6 wk", monthly "9 mo". Weekly / monthly tags stored before `lu` existed are read by their `tf`. '' when unknown. */
export function tagLengthText(tag: Pick<ScreenPatternTag, 'l' | 'lu' | 'tf'> | null | undefined): string {
  const l = tag?.l;
  if (!fin(l) || l < 0) return '';
  const unit = tag?.lu ?? (tag?.tf === 'W' ? 'w' : tag?.tf === 'M' ? 'm' : 'd');
  if (unit === 'w') return `${l} wk`;
  if (unit === 'm') return `${l} mo`;
  return l >= 10 ? `${Math.max(1, Math.round(l / 5))} wk` : `${l} d`;
}

/** zzz993 (MC-02) — how a company's pattern scan went:
 *  ready = scanned, at least one pattern stored · no-pattern = scanned, nothing qualified · insufficient-history = fewer than
 *  PATTERN_MIN_BARS usable bars (nothing analysed) · invalid-data = enough bars supplied but too many rejected by validation ·
 *  error = the scan threw (price figures kept) · stale-version = read by an older scan version (tags withheld until re-read). */
export type ScanStatus = 'ready' | 'no-pattern' | 'insufficient-history' | 'invalid-data' | 'error' | 'stale-version';
/** `v` scan version (0 = unknown, snapshot rows from before zzz993) · `n` usable bars · `asOf` date of the last bar ·
 *  `vc` share 0–1 of the last 60 analysed bars with usable volume · `tf` timeframe ('D' when absent). n / asOf / vc: when known. */
export interface ScanMeta {
  st: ScanStatus; v: number; n?: number; asOf?: string; vc?: number; tf?: 'D' | 'W' | 'M'; e?: string; px?: number; rep?: number; rej?: number;
  /** zzz1003 (PS-03, daily scan only) — 'completed': read from completed sessions (asOf = the last completed session, px its close);
   *  'provisional': read with today's unfinished session (only v5 entries read during a session — v6 never stores that as `scan`). */
  session?: 'completed' | 'provisional';
  /** zzz1003 (PS-03, daily scan only) — when the bars were observed (ISO time of the read). */
  obsAt?: string;
  /** zzz1003 (PS-07, monthly scan only) — completed monthly bars available to the scan · monthly bars requested · first daily bar
   *  date used · patterns whose full context needs more monthly bars than available (id → bars needed, MONTHLY_CONTEXT_BARS). */
  hist?: number; req?: number; from?: string; need?: Partial<Record<PatternId, number>>;
}
//   `e` = the chart engine's rule-set version (PATTERN_ENGINE_VERSION) the reading was made with.
//   zzz998 — `px` (weekly / monthly only) = the close of the last COMPLETED week / month the reading used (its date is `asOf`); the
//   W / M tags' `d` is measured from it, so it is the close to show beside them (tagScanClose). zzz1003 — mandatory on a scanned
//   (ready / no-pattern) W / M reading of the current version (periodScanUsable), and also stored on the daily scan (v6: the close of
//   the last completed session the daily tags were read from). `rep` / `rej` = DAILY bars repaired /
//   rejected by validation (D) or aggregation (W / M) — present when above 0. More than SCAN_MAX_REJECT_SHARE of the supplied
//   daily bars rejected → 'invalid-data' (no tags).
/** zzz998 — more than this share of the supplied daily bars rejected = the data is bad: status 'invalid-data', no tags. */
export const SCAN_MAX_REJECT_SHARE = 0.05;
/** Statuses that count as "scanned" (a genuine reading of the chart: patterns, or a real absence of them). */
export const isScanned = (st: ScanStatus | undefined | null): boolean => st === 'ready' || st === 'no-pattern';

const DAY = 86_400_000;

const toPBars = (b: DailyBars): PBar[] => {
  const n = b.c.length, bars: PBar[] = new Array(n);
  for (let i = 0; i < n; i++) bars[i] = { t: Date.parse(`${b.d[i]}T00:00:00Z`), o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i], v: b.v[i] };
  return bars;
};
/** One engine analysis → stored tags + scan status (shared by the daily and the weekly / monthly scans). */
function scanResult(a: PatternAnalysis, tf: 'D' | 'W' | 'M', asOf: string | undefined, supplied: number, q?: { rep: number; rej: number; daily: number; px?: number | null }, bxOf?: (breakT: number) => number | null): { pat: ScreenPatternTag[]; scan: ScanMeta } {
  const rep = q ? q.rep : a.repairedBars, rej = q ? q.rej : a.rejectedBars, daily = q ? q.daily : supplied;
  const meta: Omit<ScanMeta, 'st'> = {
    v: PATTERN_SCAN_VERSION, n: a.usableBars, ...(asOf ? { asOf } : {}), vc: a.volumeCoverage, ...(tf !== 'D' ? { tf } : {}), e: a.engineVersion,
    ...(q?.px != null && fin(q.px) && q.px > 0 ? { px: Number(q.px.toPrecision(6)) } : {}),
    ...(rep > 0 ? { rep } : {}), ...(rej > 0 ? { rej } : {}),
  };
  // zzz998 — too many daily bars thrown out: whatever is left is not a trustworthy chart
  if (daily > 0 && rej / daily > SCAN_MAX_REJECT_SHARE) return { pat: [], scan: { st: 'invalid-data', ...meta } };
  if (a.tooShort) {
    // enough bars supplied but validation threw too many out → the data is bad, not the history short
    const st: ScanStatus = a.rejectedBars > 0 && supplied >= PATTERN_MIN_HISTORY[tf] ? 'invalid-data' : 'insufficient-history';
    return { pat: [], scan: { st, ...meta } };
  }
  const tags = toTags(a.hits);
  const pat: ScreenPatternTag[] = [];
  a.hits.forEach((h, k) => {
    const t = tags[k];
    if (t.c < PATTERN_MIN_STORE) return;
    const bx = bxOf && t.s === 'b' && h.breakT != null && Number.isFinite(h.breakT) ? bxOf(h.breakT) : null;   // zzz1046a
    pat.push({ ...t, l: h.lengthBars, dp: h.depthPct, ...(h.volumeOk === false ? { vq: 0 as const } : {}), ...(tf !== 'D' ? { tf, lu: tf === 'W' ? 'w' as const : 'm' as const } : {}), ...(bx != null ? { bx } : {}) });
  });
  return { pat, scan: { st: pat.length ? 'ready' : 'no-pattern', ...meta } };
}

/** The chart patterns the latest bars are forming (or just broke out of / failed), as stored on a screener row, with the scan's
 *  status (MC-02). `patAt` is set only for a genuine reading (ready / no-pattern). Never throws. */
export function patternsFromBars(b: DailyBars, ipoD: number | null | undefined, opts?: { session?: 'completed' | 'provisional'; obsAt?: string }): { pat: ScreenPatternTag[]; patAt: string | null; scan: ScanMeta } {
  const n = b.c.length;
  const v = PATTERN_SCAN_VERSION;
  // zzz1003 (PS-03) — the session basis and observation time travel with every outcome, not only with a ready scan
  const prov = { ...(opts?.session ? { session: opts.session } : {}), ...(opts?.obsAt ? { obsAt: opts.obsAt } : {}) };
  if (!n) return { pat: [], patAt: null, scan: { st: 'insufficient-history', v, n: 0, ...prov } };
  const asOf = b.d[n - 1];
  try {
    const bars = toPBars(b);
    const a = analyzePatterns(bars, ipoD != null && Number.isFinite(ipoD) ? { firstTradeT: ipoD * DAY } : undefined);
    // zzz1046a — a breakout tag's session volume ÷ the 50 sessions before it (the breakout session found by its date)
    let idx: Map<number, number> | null = null;
    const bxOf = (t: number) => { if (!idx) { idx = new Map(); bars.forEach((x, i) => idx!.set(x.t, i)); } const i = idx.get(t); return i == null ? null : barVolX(b.v, i); };
    // zzz1003 — the daily scan keeps its own close too (the last bar it read; tags' `d` is measured from it)
    const r = scanResult(a, 'D', asOf, n, { rep: a.repairedBars, rej: a.rejectedBars, daily: n, px: b.c[n - 1] }, bxOf);
    return { pat: r.pat, patAt: isScanned(r.scan.st) ? asOf : null, scan: { ...r.scan, ...prov } };
  } catch {
    // a pattern failure never costs the company its price figures — but it is reported as a failure, never as "no pattern"
    return { pat: [], patAt: null, scan: { st: 'error', v, asOf, ...prov } };
  }
}

/** zzz993 — the same daily bars read as COMPLETED weeks ('W', ISO weeks) or months ('M', calendar months) — the current, unfinished
 *  period is left out. Tags carry tf 'W' / 'M'; their `d` is the last completed period's close vs the pivot (scan.asOf = the date of
 *  the last daily bar in that period), so W / M readings are coherent on their own bars and can lag the daily scan close.
 *  Minimum history W 30 weeks / M 24 months. zzz1003 (PS-07): the build downloads ~10 years of daily bars; the monthly scan reads
 *  all of them (up to MONTHLY_HISTORY_REQ = 120 months, the engine's monthly window), the weekly one the last ~5 years as before.
 *  The monthly scan records `hist` / `req` / `from` / `need` (monthlyHistory). Never throws; a failure is status 'error' and never
 *  costs the daily scan. */
export function monthlyHistory(hist: number, from: string | undefined): Pick<ScanMeta, 'hist' | 'req' | 'from' | 'need'> {
  const have = Math.min(hist, MONTHLY_HISTORY_REQ);
  const need: Partial<Record<PatternId, number>> = {};
  for (const [id, bars] of Object.entries(MONTHLY_CONTEXT_BARS) as Array<[PatternId, number]>) if (have < bars) need[id] = bars;
  return { hist, req: MONTHLY_HISTORY_REQ, ...(from ? { from } : {}), ...(Object.keys(need).length ? { need } : {}) };
}
/** zzz1003 (PS-07) — the monthly-history note for a scanM in words ('' when nothing is short), e.g.
 *  "59 monthly bars (from 2021-09-14); U base needs 68 to be read at its longest (60 months + prior trend)". */
export function monthlyNeedText(sc: Pick<ScanMeta, 'hist' | 'from' | 'need'> | null | undefined): string {
  if (!sc?.need) return '';
  const parts = (Object.entries(sc.need) as Array<[PatternId, number]>).map(([id, n]) => `${PATTERN_META[id]?.label || id} needs ${n}`);
  return parts.length ? `${sc.hist ?? '?'} monthly bars${sc.from ? ` (from ${sc.from})` : ''}; ${parts.join(', ')} to be read at its longest (formation + prior trend)` : '';
}
export function periodPatternsFromBars(b: DailyBars, tf: 'W' | 'M', ipoD: number | null | undefined, now?: Date, market?: string | null): { pat: ScreenPatternTag[]; scan: ScanMeta } {
  const n = b.c.length;
  if (!n) return { pat: [], scan: { st: 'insufficient-history', v: PATTERN_SCAN_VERSION, n: 0, tf } };
  try {
    const a = analyzeDailyAs(toPBars(b), tf, { completedOnly: true, ...(now ? { now } : {}), ...(market === 'IN' || market === 'US' ? { market } : {}), ...(ipoD != null && Number.isFinite(ipoD) ? { firstTradeT: ipoD * DAY } : {}) });   // zzz1079 — exchange clock
    const asOf = a.periodEnd != null && Number.isFinite(a.periodEnd) ? new Date(a.periodEnd).toISOString().slice(0, 10) : undefined;
    const lastBar = a.bars.length ? a.bars[a.bars.length - 1] : null;
    const r = scanResult(a, tf, asOf, a.bars.length, { rep: a.dailyRepaired, rej: a.dailyRejected, daily: a.dailySupplied, px: lastBar ? lastBar.c : null });
    if (tf === 'M') r.scan = { ...r.scan, ...monthlyHistory(a.bars.length, b.d[0]) };   // zzz1003 (PS-07)
    return r;
  } catch {
    return { pat: [], scan: { st: 'error', v: PATTERN_SCAN_VERSION, tf, asOf: b.d[n - 1] } };
  }
}

/** What the screener build keeps per company from one download of its daily bars: price figures + chart patterns.
 *  `bench` (zzz987) = the market index's weekly closes by week key, for the Mansfield RS of the Stage Analysis.
 *  `src` (zzz993) = where the bars came from ('yahoo', or 'yahoo+nse-bhav' when NSE's own prices were laid over them) and the
 *  exchange Yahoo names for the symbol — stored with the scan close so every price-based figure has its provenance. */
/** zzz1003 (PS-03 / PS-07):
 *  • `bars` may hold ~10 years. Every price figure, the TradingView-script fields, the daily and the weekly scans read only the last
 *    TECH_FIGURE_DAYS (~5 years, as before — recentBars); the monthly scan reads all of it (≤ 120 months).
 *  • The daily scan reads COMPLETED sessions: when the last bar is today's unfinished session (`partial` from Yahoo, or the
 *    market clock — liveSessionBar with src.market), it is left out; `scan.session` = 'completed', `scan.asOf` / `scan.px` = the last
 *    completed session and its close, `patAt` that session's date. The live bar is read separately as a PROVISIONAL scan:
 *    `patLive` (tags with `lv: 1`, only when ready) + `scanLive` { st, session: 'open', at: observation time, asOf: the live bar's
 *    date, px: its close } — about one more daily analysis (~5 ms a company), so it is always done when live.
 *  • `cc` (the completed-session price figures) is now kept whenever the last bar is live by either test, consistent with the scan.
 *  • scanPx / scanAt stay the LAST bar (live or not): the close the price figures (moving averages, RSI, performance) were worked
 *    out from. The daily tags' own close is `scan.px` (tagScanClose / analysisContext). */
export function techEntry(bars: DailyBars, firstTradeSec: number | null, partial?: boolean, bench?: ReadonlyMap<string, number> | null, src?: { src?: string; ex?: string | null; now?: Date; market?: ScreenMarket; ern?: ResultsDate | null; histFrom?: string | null }): TechStored {
  const ipoD = firstTradeSec != null ? Math.floor((firstTradeSec * 1000) / DAY) : null;
  const now = src?.now ?? new Date();
  const obsAt = now.toISOString();
  const recent = recentBars(bars, TECH_FIGURE_DAYS);
  const n = recent.c.length;
  const live = n > 0 && (!!partial || (!!src?.market && liveSessionBar(recent.d[n - 1], src.market, now)));
  const cc = live ? closedFigures(recent) : null;
  const done: DailyBars = live ? { ...recent, d: recent.d.slice(0, -1), o: recent.o.slice(0, -1), h: recent.h.slice(0, -1), l: recent.l.slice(0, -1), c: recent.c.slice(0, -1), v: recent.v.slice(0, -1) } : recent;
  const p = patternsFromBars(done, ipoD, { session: 'completed', obsAt });
  let lv: { pat: ScreenPatternTag[]; scan: LiveScanMeta } | null = null;
  if (live) {
    const q = patternsFromBars(recent, ipoD, { obsAt });
    const { session: _s, obsAt: _o, ...rest } = q.scan;
    lv = { pat: q.scan.st === 'ready' ? q.pat.map((t) => ({ ...t, lv: 1 as const })) : [], scan: { ...rest, at: obsAt, session: 'open' } };
  }
  let tv: Partial<TvFigures> = {};
  // zzz1044a — Stage Analysis from completed exchange weeks (the open week left out, at the observation time `now`)
  try { tv = tvFigures(recent, bench, { market: src?.market, now }); } catch { /* never costs the price figures */ }
  // zzz1020 — trader setups (lib/setups.ts) from the COMPLETED sessions only (same bars as the daily pattern scan)
  const st = setupEntry(done, src?.market, now);
  // zzz1046a — volume & accumulation from the same COMPLETED sessions (big-volume weeks: completed exchange weeks only)
  const acc = accEntry(done, src?.market, now);
  // zzz1409 — the last completed session: change, daily closing range, value traded, distance from the 30-week average
  const ses = src?.market ? { ...strongCloseFigures(done, src.market), ...reclaimFields(done, src.market, tv.twSt ?? null) } : {};
  // zzz993 (MC-01) — the close every price figure of this entry was worked out from, and its date / source
  const scanPx = n && Number.isFinite(recent.c[n - 1]) ? Number(recent.c[n - 1].toPrecision(6)) : null;
  // zzz993 — weekly / monthly patterns from the same daily bars (completed periods only); zzz1003 — monthly from the full ~10 years
  const w = periodPatternsFromBars(recent, 'W', ipoD, now, src?.market), m = periodPatternsFromBars(bars, 'M', ipoD, now, src?.market);
  // zzz1310d — IPO VWAP (from the listing, over the full ~10 years held) and Earnings VWAP (from the latest results session)
  let vw: VwapFigures = {};
  try { vw = vwapFigures(bars, ipoD != null ? new Date(ipoD * DAY).toISOString().slice(0, 10) : null, src?.ern ?? null, src?.histFrom ?? null); } catch { vw = {}; }
  return {
    ...techFigures(recent), ...(src?.market ? { sma10W: tenWeekAverage(done, now, src.market) } : {}), ipoD, ...vw, ...(cc ? { cc } : {}), pat: p.pat, patAt: p.patAt, patV: PATTERN_SCAN_VERSION, scan: p.scan, ...tv, ...st, ...acc, ...ses,
    patW: w.pat, scanW: w.scan, patM: m.pat, scanM: m.scan,
    ...(lv ? { patLive: lv.pat, scanLive: lv.scan } : {}),
    ...(scanPx != null ? { scanPx, scanAt: recent.d[n - 1] } : {}), scanSrc: src?.src || 'yahoo', ...(src?.ex ? { scanEx: src.ex } : {}),
  };
}

/** zzz1003 (PS-03) — the provisional reading of today's unfinished daily bar: `at` = when it was observed (ISO), `asOf` = the live
 *  bar's date, `px` = its (live) close. Never a completed close. */
export type LiveScanMeta = Omit<ScanMeta, 'session' | 'obsAt'> & { session: 'open'; at: string };

/** zzz1003 (PS-01) — is a weekly / monthly reading trustworthy for its tags and its close? Current version (a lean row strips `v`
 *  when current: absent = current) and, when scanned (ready / no-pattern), its own close `px` (> 0) and date `asOf` present.
 *  Not-scanned statuses (insufficient / invalid / error) of the current version are usable as statuses. */
export function periodScanUsable(sc: Pick<ScanMeta, 'st' | 'v' | 'px' | 'asOf'> | null | undefined, scanV: number = PATTERN_SCAN_VERSION): boolean {
  if (!sc || sc.st === 'stale-version') return false;
  if (sc.v != null && sc.v !== scanV) return false;
  if (isScanned(sc.st)) return fin(sc.px) && sc.px > 0 && !!sc.asOf;
  return true;
}
/** The 'stale-version' stand-in for a W / M reading that is not usable (kept: its version, n, asOf, tf — never its tags or px). */
function staleScanOf(sc: ScanMeta, fallbackV: number): ScanMeta {
  return { st: 'stale-version', v: sc.v ?? fallbackV, ...(sc.n != null ? { n: sc.n } : {}), ...(sc.asOf ? { asOf: sc.asOf } : {}), ...(sc.tf ? { tf: sc.tf } : {}) };
}

/** The pattern fields a screener row carries, from a stored entry: nothing when the entry predates the pattern scan; only
 *  `scan: { st: 'stale-version' }` (no tags, no patAt) when it was read by an older scan version (MC-02 — an old reading is
 *  never shown as current); otherwise the tags (ready only), patAt (ready / no-pattern) and the scan status. */
export type RowPatternKeys = 'pat' | 'patAt' | 'scan' | 'patW' | 'patM' | 'scanW' | 'scanM' | 'patLive' | 'scanLive';
/** zzz1003 (PS-01) — changeover rule: an entry of a version in PATTERN_SCAN_DAILY_COMPAT (v5) keeps its DAILY reading (scan keeps
 *  its own `v`; `session` = 'provisional' when it was read during a session — it then carries `cc` — else 'completed'), while its
 *  weekly / monthly readings become 'stale-version' (no tags). A current entry's W / M reading that lacks its own close / date
 *  (periodScanUsable) is withheld the same way. Older versions: 'stale-version' everywhere, as before. */
export function rowPatternFields(tf: TechStored | undefined): Pick<ScreenRow, RowPatternKeys> {
  if (!tf || tf.patV == null) return {};
  const compat = PATTERN_SCAN_DAILY_COMPAT.includes(tf.patV);
  if (tf.patV !== PATTERN_SCAN_VERSION && !compat) {
    const old = tf.scan;
    return { scan: { st: 'stale-version', v: tf.patV, ...(old?.n != null ? { n: old.n } : {}), ...(old?.asOf || tf.patAt ? { asOf: old?.asOf || tf.patAt || undefined } : {}), ...(old?.vc != null ? { vc: old.vc } : {}) } };
  }
  let scan: ScanMeta = tf.scan || { st: tf.pat?.length ? 'ready' : 'no-pattern', v: tf.patV, ...(tf.patAt ? { asOf: tf.patAt } : {}) };
  if (compat && !scan.session) scan = { ...scan, session: tf.cc ? 'provisional' : 'completed' };
  const out: Pick<ScreenRow, RowPatternKeys> = { scan };
  if (scan.st === 'ready' && tf.pat?.length) out.pat = tf.pat;
  if (isScanned(scan.st) && tf.patAt) out.patAt = tf.patAt;
  // weekly / monthly readings: only a current reading with its own close (never the daily close in their place)
  for (const [sk, pk] of [['scanW', 'patW'], ['scanM', 'patM']] as const) {
    const sc = tf[sk];
    if (!sc) continue;
    if (compat || !periodScanUsable(sc)) { out[sk] = staleScanOf(sc, tf.patV); continue; }
    out[sk] = sc;
    if (sc.st === 'ready' && tf[pk]?.length) out[pk] = tf[pk];
  }
  // the provisional reading of today's unfinished session (current version only)
  if (!compat && tf.scanLive) { out.scanLive = tf.scanLive; if (tf.scanLive.st === 'ready' && tf.patLive?.length) out.patLive = tf.patLive; }
  return out;
}

/** zzz993 (MC-01) — price provenance on a row: the scan close (what the patterns, distances, stages AND every moving average /
 *  RSI / performance figure were worked out from) next to the latest quote shown as `px`. `pxGap` = (px ÷ scanPx − 1) × 100;
 *  `pxConflict: 1` = more than PX_CONFLICT_PCT apart while both are for the same day (or the quote's day is unknown) — the two
 *  vendors disagree materially. Neither reading is certified as the exchange close. A gap on DIFFERENT known days is a timing
 *  gap (the bars are older than the quote), shown by pxGap / scanAt / pxAt but not flagged as a conflict. */
export type ScanPriceFields = Pick<ScreenRow, 'scanPx' | 'scanAt' | 'scanSrc' | 'scanBasis' | 'scanEx' | 'pxSrc' | 'pxAt' | 'pxGap' | 'pxConflict'>;
export function rowScanFields(tf: TechStored | undefined, quote: { px: number | null | undefined; src: string; at?: string | null }): ScanPriceFields {
  const out: ScanPriceFields = { pxSrc: quote.src, ...(quote.at ? { pxAt: quote.at } : {}) };
  if (!tf) return out;
  const scanPx = fin(tf.scanPx) ? tf.scanPx : fin(tf.close) ? tf.close : null;   // entries from before zzz993: the rounded close
  const scanAt = tf.scanAt || tf.d || null;
  if (scanPx == null || !(scanPx > 0)) return out;
  out.scanPx = scanPx; if (scanAt) out.scanAt = scanAt;
  out.scanSrc = tf.scanSrc || 'yahoo'; out.scanBasis = SCAN_BASIS; if (tf.scanEx) out.scanEx = tf.scanEx;
  if (fin(quote.px) && quote.px > 0) {
    const gap = Math.round((quote.px / scanPx - 1) * 10000) / 100;
    out.pxGap = gap;
    const differentDays = !!(quote.at && scanAt && quote.at !== scanAt);
    if (Math.abs(gap) > PX_CONFLICT_PCT && !differentDays) out.pxConflict = 1;
  }
  return out;
}

/** zzz996 — Nasdaq's list can lag a session (seen 13 Oct 2026: RPD 13.74, AVAV 137.11, AAPL 336.64 = their 9 Oct closes while
 *  the daily bars already had 12 Oct). When the quote is a session behind, use the last bar's close (and its change) so price,
 *  averages and patterns agree; the stale quote is kept as `pxAlt`.
 *  zzz998 — a price alone is weak evidence (a genuine quote can equal yesterday's close), so ALL of these are required:
 *   • not during the US regular session (a live quote is never replaced);
 *   • the quote equals the PREVIOUS bar's close and not the last one (within 0.15%);
 *   • the quote's change % (Nasdaq `chg`) equals the PREVIOUS session's change ((prevClose ÷ prev2Close − 1) × 100, within
 *     0.05 point) and not the last session's.
 *  Missing chg, missing prev2Close (entries read before zzz998) or any doubt → the Nasdaq quote is kept. */
export interface ResolvedQuote { px: number | null; chg: number | null; src: string; at?: string | null; pxAlt?: number; mcScale: number; live?: boolean }
export const QUOTE_CHG_TOL = 0.05;
export function resolveUsQuote(
  q: { px: number | null; chg: number | null },
  tf: { close?: number | null; prevClose?: number | null; prev2Close?: number | null; scanPx?: number | null; scanAt?: string | null; d?: string; cc?: unknown; scanLive?: unknown } | undefined,
  now: Date = new Date(),
): ResolvedQuote {
  const keep: ResolvedQuote = { px: q.px, chg: q.chg, src: 'nasdaq', mcScale: 1 };
  if (!tf || !fin(q.px) || !(q.px > 0) || !fin(q.chg)) return keep;
  // zzz1008 — the bars' last bar is today's UNFINISHED session (read during trading: `cc` / `scanLive`). Then Nasdaq's list showing
  // yesterday's close (with yesterday's change) is a session behind even DURING the session (seen 13 Oct 2026: 1,466 US "price
  // conflicts" — px = the 12 Oct close, scanPx = the 13 Oct live bar). The live bar's close is used, labelled provisional.
  const liveBar = !!(tf.cc || tf.scanLive);
  if (usSessionOpen(now) && !liveBar) return keep;
  const last = fin(tf.scanPx) ? tf.scanPx : fin(tf.close) ? tf.close : null;
  const prev = tf.prevClose, prev2 = tf.prev2Close;
  if (last == null || !(last > 0) || !fin(prev) || !(prev > 0) || !fin(prev2) || !(prev2 > 0)) return keep;
  const near = (x: number, y: number) => Math.abs(x / y - 1) < 0.0015;
  // zzz1409 — two almost equal closes (AKAM 119.17 → 119.34, S 34.01 → 34.05 on 21 Dec 2026) are both "near": the old rule then kept
  // Friday's quote WITH Friday's +6% as today's move. The closer close decides; the change test below still has to agree.
  if (!near(q.px, prev) || Math.abs(q.px - last) <= Math.abs(q.px - prev)) return keep;
  const prevChg = (prev / prev2 - 1) * 100, lastChg = (last / prev - 1) * 100;
  if (Math.abs(q.chg - prevChg) > QUOTE_CHG_TOL || Math.abs(q.chg - lastChg) <= QUOTE_CHG_TOL) return keep;
  return { px: last, chg: Math.round(lastChg * 100) / 100, src: liveBar ? 'yahoo live bar (provisional; Nasdaq list a session behind)' : 'yahoo (Nasdaq list a session behind)', at: tf.scanAt || tf.d || null, pxAlt: q.px, mcScale: last / q.px, ...(liveBar ? { live: true } : {}) };
}

/** zzz1043 — India: NSE's daily price file for a session comes out in the evening (often 18:00–20:00 IST), so between the 15:30
 *  close and then the build only has YESTERDAY's file (seen 15 Oct 2026, 16:15 IST: every price / "change today" was the 14 Oct
 *  close while the Yahoo bars already had the completed 15 Oct session). When the bars hold a COMPLETED session newer than the
 *  price file, that close is used — change measured from NSE's official close of the file's day — until the file arrives.
 *  Required: the bars' last session is newer than the file, is not today's unfinished session, was not read during trading (`cc`
 *  / `scanLive`), and the bars' previous close agrees with NSE's close of the file's day within 1.5% (same day, no unadjusted
 *  split / bad tick). Any doubt → NSE's file is kept. Pure; client-safe. */
export const IN_BAR_AGREE_PCT = 1.5;
export function resolveInQuote(
  file: { px: number; at: string },
  tf: { close?: number | null; prevClose?: number | null; scanPx?: number | null; scanAt?: string | null; d?: string | null; cc?: unknown; scanLive?: unknown } | undefined,
  now: Date = new Date(),
): ResolvedQuote {
  const keep: ResolvedQuote = { px: file.px, chg: null, src: 'nse-bhav', at: file.at, mcScale: 1 };
  if (!tf || !fin(file.px) || !(file.px > 0) || !file.at) return keep;
  if (tf.cc || tf.scanLive) return keep;
  const at = tf.scanAt || tf.d || null;
  if (!at || !(at > file.at) || liveSessionBar(at, 'IN', now)) return keep;
  const last = fin(tf.scanPx) ? tf.scanPx : fin(tf.close) ? tf.close : null;
  const prev = tf.prevClose;
  if (last == null || !(last > 0) || !fin(prev) || !(prev > 0)) return keep;
  if (Math.abs(prev / file.px - 1) * 100 > IN_BAR_AGREE_PCT) return keep;
  return { px: last, chg: Math.round((last / file.px - 1) * 1000) / 10, src: 'yahoo (completed close; NSE price file for this day not out yet)', at, pxAlt: file.px, mcScale: last / file.px };
}

/** zzz993 (MC-01) — the build note on price sources: px and the averages / patterns come from different feeds in the US, so a
 *  "price above SMA 50" rule compares a Nasdaq quote with a Yahoo-based average; scanPx is the close on the averages' own source. */
export function priceSourceNote(rows: readonly ScreenRow[], market: ScreenMarket): string | null {
  let both = 0, conflicts = 0, gaps = 0;
  for (const r of rows) {
    if (r.pxGap == null) continue;
    both++;
    if (r.pxConflict) conflicts++; else if (Math.abs(r.pxGap) > PX_CONFLICT_PCT) gaps++;
  }
  if (!both) return null;
  const quote = market === 'US' ? 'Nasdaq\'s list (last sale)' : 'NSE\'s daily price file (official close)';
  const bars = market === 'US' ? 'Yahoo daily bars' : 'Yahoo daily bars with NSE\'s own prices laid over the last ~3 months';
  return `price sources: Price / change today come from ${quote}; moving averages, RSI, performance and chart patterns from ${bars} (split-adjusted, not dividend-adjusted), whose last close is kept as the scan close. ` +
    `Price-vs-average rules therefore compare the quote with averages of the scan bars. ${conflicts} of ${both} companies have a quote more than ${PX_CONFLICT_PCT}% from the scan close on the same (or an unknown) day — flagged as a price conflict, neither source certified` +
    `${gaps ? `; ${gaps} more differ by over ${PX_CONFLICT_PCT}% because the bars are older than the quote` : ''}`;
}

/** zzz984 — the TradingView-script fields a row carries (entries read before scan version 2 carry none). `adv$` = average daily
 *  traded value in the market's money unit ($ million / ₹ crore). The RS Rating is ranked later, over the whole snapshot. */
export const TV_ROW_KEYS = ['tt', 'ttOk', 'rsiMA', 'rsiX', 'gcD', 'dcD', 'emaXU', 'emaXD', 'stage', 'st12', 'ppD', 'rvol', 'ripB', 'twSt', 'sata', 'mrs', 'twWk', 'twH', 'twDd'] as const;
export function rowTvFields(tf: TechStored | undefined, market: ScreenMarket): Partial<ScreenRow> {
  if (!tf || !(typeof tf.patV === 'number' && tf.patV >= 2)) return {};
  const o: Partial<ScreenRow> = {};
  for (const k of TV_ROW_KEYS) { const v = (tf as any)[k]; if (v != null) (o as any)[k] = v; }
  // zzz1020 — trader setups only from a current setup reading (an older / missing one = blank, never a stale value)
  if (setupsCurrent(tf)) for (const k of SETUP_ROW_KEYS) { const v = (tf as any)[k]; if (v != null) (o as any)[k] = v; }
  // zzz1046a — volume & accumulation only from a current reading (accV; an older / missing one = blank, never a stale value)
  Object.assign(o, accRowFields(tf as any));
  if (typeof tf.adv === 'number') o['adv$'] = Math.round((tf.adv / (market === 'US' ? 1e6 : 1e7)) * 100) / 100;
  return o;
}
// ── zzz1020: trader setups (lib/setups.ts) ──────────────────────────────────────────────────────────────────────────────
/** Bump when lib/setups.ts's rules change: every stored entry with another `setV` is re-read (after the companies whose prices or
 *  patterns are due), and its setup fields are withheld from the rows until then. Independent of PATTERN_SCAN_VERSION. */
export const SETUP_VERSION = 6;   // zzz1295 — 6: Stage 2 left on a deep break under a still-rising 30-week line (8% → Stage 3, 15% + 13-week low → Stage 4); zzz1047 — 5: Stage 2 health (twH) and the stage drawdown (twDd) stored with the Stage Analysis; zzz1044a — 4: weekly setups (wt3 / wt3P / dc20W) and the Stage Analysis (twSt / twWk / sata / mrs) from COMPLETED exchange weeks only; zzz1027 — 3: stage weeks counted from the confirmed week; 2 (zzz1023): re-read so the reworked Stage Analysis (twSt / twWk) is stored too
/** The setup figures a row carries (epT, the gap day, stays on the stored entry — it feeds epE). */
export const SETUP_ROW_KEYS = [
  'wt3', 'wt3P', 'udv', 'x10A', 'x50A', 'dvx', 'dvT', 'dvB', 'dc20D', 'dc55D', 'dc20W', 'sqzN', 'sqzF', 'sqzM', 'nr7', 'ib',
  'epD', 'epG', 'gvD', 'mbD', 'antD', 'wpD', 'ecbD', 'nhD', 'athD', 'hgD', 'sprD', 'td9',
] as const satisfies ReadonlyArray<keyof ScreenRow & keyof SetupFigures>;
/** Daily bars (ISO dates) → setup bars (t = the date at 00:00 UTC, ms). */
export function setupBarsOf(b: DailyBars): SetupBar[] {
  const out: SetupBar[] = [];
  for (let i = 0; i < b.c.length; i++) out.push({ t: Date.parse(`${b.d[i]}T00:00:00Z`), o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i], v: b.v[i] });
  return out;
}
/** What a stored entry keeps from the setups: the known figures (nulls left out, to keep the stored row small) and `setV`. A failure
 *  stores no figures but still the version, so a company is not re-read on every run because of it. */
export function setupEntry(done: DailyBars, market?: ScreenMarket, now?: Date): Partial<SetupFigures> & { setV: number } {
  const out: Partial<SetupFigures> & { setV: number } = { setV: SETUP_VERSION };
  try {
    const f = setupFigures(setupBarsOf(done), { market, now });
    for (const k of SETUP_FIGURE_KEYS) { const v = f[k]; if (v != null) (out as any)[k] = v; }
  } catch { /* never costs the price figures */ }
  return out;
}
/** Is a stored entry's setup reading current? */
export const setupsCurrent = (tf: { setV?: number } | undefined | null): boolean => !!tf && tf.setV === SETUP_VERSION;
/** CANSLIM points 0–5 from a row: C quarterly EPS growth ≥ 25%, A TTM EPS growth ≥ 25%, N price ≥ 85% of the 52-week high,
 *  S up/down volume ≥ 1.2, L RS Rating ≥ 80. M (the market's own trend) is not counted. A missing figure is a point not earned. */
export function canslimPoints(r: Partial<ScreenRow>): number {
  let p = 0;
  if (fin(r.epsQYoY) && r.epsQYoY >= 25) p++;
  if (fin(r.epsTTMYoY) && r.epsTTMYoY >= 25) p++;
  if (fin(r.px) && fin(r.hi52) && r.hi52 > 0 && r.px >= 0.85 * r.hi52) p++;
  if (fin(r.udv) && r.udv >= 1.2) p++;
  if (fin(r.rsR) && r.rsR >= 80) p++;
  return p;
}
/** zzz1020 — run after applyRsRating: CANSLIM points (`csl`, only for companies whose setups were read with the current version) and
 *  `epE` (1 = the episodic-pivot gap came within 3 days of the results date, 0 = not; only when both dates are known). */
export function applyTraderSetups(rows: ScreenRow[], entryOf: (t: string) => { setV?: number; epT?: number | null } | undefined): void {
  for (const r of rows) {
    const e = entryOf(r.t);
    if (!setupsCurrent(e)) continue;
    r.csl = canslimPoints(r);
    if (fin(r.epD) && fin(e?.epT) && fin(r.earnD)) r.epE = Math.abs(r.earnD - (e!.epT as number)) <= 3 ? 1 : 0;
  }
}
/** The build note on how many companies have the current setup reading. */
export function setupCoverageNote(store: ReadonlyMap<string, { setV?: number }>): string {
  let cur = 0;
  for (const v of store.values()) if (setupsCurrent(v)) cur++;
  return `trader setups (our own version of the published rules — 3 weeks tight, Darvas, Donchian, squeeze, episodic pivot …): ${cur} of ${store.size} companies read with setup version ${SETUP_VERSION}${cur < store.size ? ` — ${store.size - cur} wait for their next price read (setup figures blank until then)` : ''}`;
}

/** zzz984 — RS Rating 1–99 for every row of one market's snapshot, from the stored weighted performance (`rsRaw`). */
export function applyRsRating(rows: ScreenRow[], rawOf: (t: string) => number | null | undefined): void {
  const rank = rsRatings(rows.map((r) => ({ t: r.t, v: rawOf(r.t) })));
  for (const r of rows) { const v = rank.get(r.t); if (v != null) r.rsR = v; }
}
/** zzz984 — the owner's "Revenue Growth YoY + FCF Margin" (custom Rule of 40): latest quarter's revenue growth + FCF margin. */
/** zzz991 — left blank when an input is not meaningful, so a company cannot pass on an artefact of a tiny sales base:
 *  revenue growth above +300% (growth from almost nothing) or an FCF margin outside −100%…+100% (cash flow larger than
 *  all sales). Example: MOVE, growth +3,590% and FCF margin −2,602%, summed to +988% and passed "≥ 40". */
export const R40_MAX_GROWTH = 300, R40_MAX_ABS_FCFM = 100;
export function ruleOf40Usable(revQYoY: number | null | undefined, fcfm: number | null | undefined): boolean {
  return fin(revQYoY) && fin(fcfm) && revQYoY <= R40_MAX_GROWTH && Math.abs(fcfm) <= R40_MAX_ABS_FCFM;
}
export function ruleOf40(revQYoY: number | null | undefined, fcfm: number | null | undefined): number | null {
  return ruleOf40Usable(revQYoY, fcfm) ? Math.round(((revQYoY as number) + (fcfm as number)) * 10) / 10 : null;
}

// ── the page's filters (pure) ─────────────────────────────────────────────────────────────────────────────────────────
// zzz994 — stages are explicit (an empty choice matches nothing; "All stages" is its own state), analysis timeframes D / W / M
// with ANY / ALL, the score is called a SHAPE SCORE (0–100, how closely the shape fits — not a probability), and the result is
// STRICT: a company whose rule cannot be evaluated (figure missing, timeframe not scanned) is never a match; it is listed apart
// as provisional (runPineFull). The pattern matcher is shared with the Stock Screener's 'pattern' filter (filters.ts).
export type PineBias = 'U' | 'D' | 'both';
export type PineStage = 'f' | 'b' | 'x';
export type PerfKey = 'perf1M' | 'perf3M' | 'perf6M' | 'perf1Y';
export const STAGES: ReadonlyArray<{ id: PineStage; label: string; tip: string }> = [
  { id: 'f', label: 'Forming', tip: 'No close beyond the pivot yet' },
  { id: 'b', label: 'Breakout', tip: 'First close beyond the pivot within the last 5 sessions (bearish: breakdown)' },
  { id: 'x', label: 'Failed', tip: 'Broke out within the last 40 sessions and is now more than 7.5% back through the pivot' },
];
/** The shape-score floors (possible / likely / very likely are documented thresholds of a heuristic score, not probabilities). */
export const LIKELIHOODS: ReadonlyArray<{ min: number; label: string }> = [
  { min: 35, label: 'Possible or better (≥ 35)' }, { min: 55, label: 'Likely or better (≥ 55)' }, { min: 75, label: 'Very likely (≥ 75)' },
];
export const SHAPE_SCORE_LABEL = 'Shape score (0–100)';
export const SHAPE_SCORE_TIP = 'Shape score 0–100: how closely the chart fits the pattern\'s definition (each rule passed adds to it). Possible ≥ 35, likely ≥ 55, very likely ≥ 75. It is not a probability of the pattern working.';
export const likelihoodWord = shapeWord;
export const TIMEFRAMES = PATTERN_TFS;

export interface PineQuery {
  /** query format: 2 = zzz994 (empty stages mean "none"; older saved screens with no stage ticked meant "all" and are migrated) */
  qv: 2;
  bias: PineBias;
  /** sub-patterns ticked (empty = every pattern of the chosen bias) */
  ids: PatternId[];
  /** stages (empty = none: nothing matches until one is chosen) */
  stages: PineStage[];
  /** shape-score floor, 35 / 55 / 75 (field name kept for saved screens) */
  minConf: number;
  /** zzz994 — analysis timeframes of the pattern scan (D = daily, W = weekly, M = monthly) and how they combine */
  tfs: PatTf[]; tfMode: 'any' | 'all';
  /** distance to the pivot in the pattern's direction, %: − = not reached yet, + = beyond it (bearish: below the breakdown level) */
  dist: { on: boolean; lo: number; hi: number };
  mcMin: number | null; mcMax: number | null;   // market cap: $ million / ₹ crore
  pxMin: number | null;
  turnMin: number | null;                      // average daily traded value: $ million / ₹ crore
  perfKey: PerfKey; perfMin: number | null;     // relative strength: performance over the period ≥
  sectors: string[];                            // TradingView sectors (empty = all)
  /** extra rules in the Stock Screener's own filter language (e.g. the trend template) */
  filters: Filter[];
  /** zzz984 — 'pattern': a company must show a matching chart pattern; 'any': the rules alone decide (patterns still shown) */
  need: 'pattern' | 'any';
  /** zzz984 — extra columns shown in the result table (Stock Screener field keys) */
  cols: NumKey[];
  /** zzz1007 — the Rule of 40 control: revenue growth (latest quarter, YoY) + FCF margin at least this (%); null = off. Evaluated like
   *  any other rule (strict: a company without a usable Rule of 40 fails; provisional only while NO company has the figure) and
   *  combined AND-style with the pattern part, the company list, the timeframes and every other choice. Optional in saved data. */
  r40Min?: number | null;
  /** zzz1008 — count breakouts (breakdowns) whose analysis close is back on the near side of the pivot as stage 'breakout' (true,
   *  the default; labelled "broke out · back below pivot") or only those holding beyond it (false — the setup cards' screens). */
  returned?: boolean | 'only';
  /** zzz1032 — the latest earnings result (rows carry it as `lr`, attached in the page from /api/v1/pine-screener?results=1): result
   *  filed in the last N days / grade at least / on the Conviction Beats bench. Optional in saved data; off when absent. */
  resDays?: number | null;
  resTier?: 'STRONG' | 'BLOCKBUSTER' | null;
  resCb?: boolean;
}
/** zzz984 — the extra columns the owner can switch on (the TradingView-script fields first). */
export const OPTIONAL_COLS: readonly NumKey[] = ['tt', 'rsR', 'stage', 'twSt', 'twH', 'twDd', 'sata', 'mrs', 'twWk', 'r40', 'revQYoY', 'fcfmTTM', 'rsiMA', 'rsiX', 'gcD', 'dcD', 'emaXU', 'emaXD', 'ppD', 'rvol', 'adv$', 'adrP', 'ripB', 'ttOk', 'st12', 'perf1M', 'perf6M', 'perf1Y',
  // zzz1020 — trader setups
  'csl', 'udv', 'x50A', 'wt3', 'dvx', 'dc20D', 'dc55D', 'sqzN', 'sqzF', 'epD', 'epG', 'mbD', 'wpD', 'ecbD', 'nhD', 'hgD', 'sprD', 'td9',
  // zzz1046a — volume & accumulation
  'accS', 'accR', 'accD', 'disD', 'cmf21', 'cmf65', 'obvLead', 'bigUpW', 'vboD', 'vboX', 'distWarn', 'dlv10', 'dlvChg'];

export const DEFAULT_QUERY: PineQuery = {
  qv: 2, bias: 'U', ids: [], stages: ['f', 'b'], minConf: 55, tfs: ['D'], tfMode: 'any', dist: { on: true, lo: -15, hi: 5 },
  mcMin: null, mcMax: null, pxMin: null, turnMin: null, perfKey: 'perf3M', perfMin: null, sectors: [], filters: [],
  need: 'pattern', cols: [], r40Min: null, returned: true,
};

// ── zzz1007: the Rule of 40 control ─────────────────────────────────────────────────────────────────────────────────────
/** The control's quick choices (off / ≥ 40 / ≥ 60; any other number is "custom"). */
export const R40_LEVELS: readonly number[] = [40, 60];
/** The columns shown (and exported) while the control is on: the Rule of 40 and its two inputs. */
export const R40_COLS: readonly NumKey[] = ['r40', 'revQYoY', 'fcfmTTM'];
/** The rule the control stands for, in the Stock Screener's filter language (null when off). */
export function r40Rule(q: Pick<PineQuery, 'r40Min'>): Filter | null {
  return q.r40Min != null && Number.isFinite(q.r40Min) ? { kind: 'num', key: 'r40', op: 'ge', v: q.r40Min } : null;
}
/** Every rule the Pine query applies: the extra rules plus the Rule of 40 control (when on). Evaluate THIS, never q.filters alone. */
export function pineFilters(q: Pick<PineQuery, 'filters' | 'r40Min'>): Filter[] {
  const r = r40Rule(q);
  return r ? [...q.filters, r] : q.filters;
}
/** zzz1007 — a stored Rule of 40 whose inputs are outside the meaningful range (ruleOf40Usable: growth > 300% or |FCF margin| > 100%)
 *  is not a figure: such a company never passes a Rule of 40 rule (lean rows already blank it; this also covers any other source). */
export function r40Guarded(r: Partial<ScreenRow>): boolean {
  return fin(r.r40) && fin(r.revQYoY) && fin(r.fcfmTTM) && !ruleOf40Usable(r.revQYoY, r.fcfmTTM);
}
const readsR40 = (f: Filter) => !f.off && (filterKeys(f) as string[]).includes('r40');
/** zzz1007 — the result columns shown and exported to CSV: the chosen ones, plus the Rule of 40 and its two inputs while the control is on. */
export function pineShownCols(q: Pick<PineQuery, 'cols' | 'r40Min'>): NumKey[] {
  return q.r40Min != null ? Array.from(new Set<NumKey>([...R40_COLS, ...q.cols])) : q.cols;
}
/** zzz1007 — the Rule of 40 control in words, for the query summary / CSV ('' when off). */
export function r40Text(q: Pick<PineQuery, 'r40Min'>): string {
  return q.r40Min != null && Number.isFinite(q.r40Min) ? `Rule of 40 ≥ ${q.r40Min}` : '';
}

/** zzz1011 — the Rule of 40 in full: the exact formula, the period of each input, the fields it needs, and this company's state.
 *  A missing input is UNKNOWN (never 0, never a pass); an input outside the meaningful range blanks the figure ('guarded'). */
// zzz1044 (F03) — the FCF margin is the LATEST FULL FISCAL YEAR's (not trailing twelve months): USA (operating cash flow − capex) ÷
// revenue from SEC filings (unknown when no capex is filed); India a cash-flow PROXY, (cash from operations + ALL cash from investing)
// ÷ sales — screener.in prints no capex line, and investing cash can include buying / selling investments or acquisitions.
export const R40_FORMULA = 'Rule of 40 = revenue growth (latest reported quarter vs the same quarter a year earlier, %) + free-cash-flow margin (latest full fiscal year: free cash flow ÷ revenue, %). India: FCF margin is a cash-flow proxy — (cash from operations + cash from investing) ÷ sales';
export { fcfmSourceText };
export const R40_FIELDS: ReadonlyArray<{ key: 'revQYoY' | 'fcfmTTM'; label: string; period: string }> = [
  { key: 'revQYoY', label: 'Revenue growth YoY', period: 'latest reported quarter vs the same quarter a year earlier' },
  { key: 'fcfmTTM', label: 'FCF margin', period: 'latest full fiscal year' },
];
export interface R40Explain { value: number | null; state: 'known' | 'unknown' | 'guarded'; missing: string[]; text: string; pass: boolean | null }
export function r40Explain(r: Partial<ScreenRow>, min?: number | null): R40Explain {
  const missing = R40_FIELDS.filter((f) => !fin((r as any)[f.key])).map((f) => `${f.label} (${f.period})`);
  if (missing.length) return { value: null, state: 'unknown', missing, pass: null, text: `Unknown — missing ${missing.join(' and ')}. Not counted as 0 and never a pass.` };
  const g = r.revQYoY as number, m = r.fcfmTTM as number;
  if (!ruleOf40Usable(g, m)) return { value: null, state: 'guarded', missing: [], pass: min == null ? null : false, text: `Not meaningful — growth ${g}% + FCF margin ${m}%: growth above +${R40_MAX_GROWTH}% or an FCF margin outside ±${R40_MAX_ABS_FCFM}% (a tiny sales base) — does not pass.` };
  const v = ruleOf40(g, m) as number;
  const at = typeof r.fcfmAt === 'string' && r.fcfmAt ? ` (FY to ${r.fcfmAt})` : ' (latest full year)';
  // zzz1045e — the trailing-12-month version (USA) is shown for comparison only; this rule keeps the full-year figure
  const tt = fin(r.r40T) && fin(r.fcfmT) ? ` · on trailing-12-month FCF (${r.fcfmT}%${typeof r.fcfmTAt === 'string' && r.fcfmTAt ? ` to ${r.fcfmTAt}` : ''}) it would be ${r.r40T} — a separate field, not used by this rule` : '';
  return { value: v, state: 'known', missing: [], pass: min == null ? null : v >= min, text: `${g > 0 ? '+' : ''}${g}% growth + ${m > 0 ? '+' : ''}${m}% FCF margin${at} = ${v}${min != null ? ` (needs ≥ ${min})` : ''}${tt}` };
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Distance in the pattern's direction (bullish: close vs pivot; bearish: the mirror). */
export const dirDist = (t: PatternTag): number | null => tagDirDist(t);

type PatQ = Pick<PineQuery, 'bias' | 'ids' | 'stages' | 'minConf' | 'dist'> & Partial<Pick<PineQuery, 'tfs' | 'tfMode' | 'returned'>>;
const ruleOf = (q: PatQ) => ({ bias: q.bias, ids: q.ids, stages: q.stages, minScore: q.minConf, dist: q.dist, tfs: q.tfs?.length ? q.tfs : (['D'] as PatTf[]), tfMode: q.tfMode === 'all' ? 'all' as const : 'any' as const, returned: q.returned !== false });
/** zzz1011 — a breakout (bearish: breakdown) whose analysis close is back on the near side of its level — the historical event stays,
 *  the current condition is "returned inside". Same rule as pine-view isReturned (kept here so the engine does not import the view). */
export const tagReturned = (t: Pick<PatternTag, 's' | 'b' | 'd'>): boolean => t.s === 'b' && fin(t.d) && (t.b === 'U' ? t.d < 0 : t.d > 0);
/** The pattern part on one row: pass / fail / missing (a selected timeframe cannot be read) and the matching tags (with tf).
 *  zzz1011 — returned 'only': of the breakouts, keep only those back inside the structure (the "Recent breakouts back below the
 *  pivot" workflow); forming / failed tags are kept when their stage is selected. ANY / ALL is decided again on the kept tags, so a
 *  timeframe left with no tag fails ALL. */
export function evalRowPatterns(row: unknown, q: PatQ): PatternEval {
  const e = evalPattern(row, ruleOf(q));
  if (q.returned !== 'only' || e.status !== 'pass') return e;
  const tags = e.tags.filter((t) => t.s !== 'b' || tagReturned(t as PatternTag));
  const tfs = q.tfs?.length ? q.tfs : (['D'] as PatTf[]);
  const matchedTfs = tfs.filter((tf) => tags.some((t) => (t.tf || 'D') === tf));
  const pass = q.tfMode === 'all' ? matchedTfs.length === tfs.length : matchedTfs.length > 0;
  return { ...e, status: pass ? 'pass' : 'fail', tags: pass ? tags : [], matchedTfs };
}
/** The row's pattern tags that pass the pattern part of the query (each carries its timeframe `tf`). */
export function matchTags(row: Pick<ScreenRow, 'pat'> | Record<string, unknown>, q: PatQ): ScreenPatternTag[] {
  return evalRowPatterns(row, q).tags as ScreenPatternTag[];
}

/** Average daily traded value in the market's money unit ($ million / ₹ crore), from price × 30-day (else 10-day) volume. */
export function turnoverOf(r: Pick<ScreenRow, 'px' | 'avgVol30' | 'avgVol10'>, market: ScreenMarket): number | null {
  const v = fin(r.avgVol30) ? r.avgVol30 : fin(r.avgVol10) ? r.avgVol10 : null;
  if (!fin(r.px) || v == null) return null;
  return (r.px * v) / (market === 'US' ? 1e6 : 1e7);
}

/** The company part of the query (liquidity, size, strength, sector, extra rules). */
export function passesCompany(r: ScreenRow, q: PineQuery, market: ScreenMarket, now: Date = new Date()): boolean {
  return passesCompanyBasics(r, q, market) && passesResult((r as any).lr, q, marketToday(market, now))
    && pineFilters(q).every((f) => passes(r, f, now) && !(readsR40(f) && r40Guarded(r)));
}
/** Size, price, liquidity, strength and sector (a missing figure fails). */
function passesCompanyBasics(r: ScreenRow, q: PineQuery, market: ScreenMarket): boolean {
  if (q.mcMin != null && !(fin(r.mc) && r.mc >= q.mcMin)) return false;
  if (q.mcMax != null && !(fin(r.mc) && r.mc <= q.mcMax)) return false;
  if (q.pxMin != null && !(fin(r.px) && r.px >= q.pxMin)) return false;
  if (q.turnMin != null) { const t = turnoverOf(r, market); if (t == null || t < q.turnMin) return false; }
  if (q.perfMin != null) { const p = r[q.perfKey]; if (!fin(p) || p < q.perfMin) return false; }
  if (q.sectors.length && !(r.tvSec && q.sectors.includes(r.tvSec))) return false;
  return true;
}

/** `best` is null only for a company that passed a rules-only screen (need 'any') without a matching pattern. `missing` (provisional
 *  hits only) names the rules that could not be evaluated for this company. */
export interface PineHit { row: ScreenRow; tags: ScreenPatternTag[]; best: ScreenPatternTag | null; missing?: string[] }
/** Strongest first; a breakout beats a forming / failed reading of the same strength. */
export function bestTag(tags: readonly ScreenPatternTag[]): ScreenPatternTag {
  const rank = (t: ScreenPatternTag) => t.c + (t.s === 'b' ? 0.5 : t.s === 'x' ? -0.5 : 0);
  return tags.reduce((a, b) => (rank(b) > rank(a) ? b : a));
}
/** zzz994 (MC-07) — one extra rule on one company: pass / fail / missing. A figure the company does not have is "missing" (the
 *  rule cannot be evaluated) — except a SPARSE field, where absence is itself the answer (e.g. no golden cross in 20 sessions). */
export function ruleState(r: ScreenRow, f: Filter, market: ScreenMarket, now: Date = new Date()): 'pass' | 'fail' | 'missing' {
  if (f.off) return 'pass';
  if (f.kind === 'pattern') { const e = evalPattern(r, f); return e.status; }
  if (readsR40(f) && r40Guarded(r)) return 'fail';   // zzz1007 — a guard-blanked Rule of 40 is not a figure
  if (f.kind === 'num' || f.kind === 'cmp' || f.kind === 'near' || f.kind === 'date') {
    const absent = filterKeys(f).filter((k) => !fin((r as any)[k]));
    if (absent.length && absent.some((k) => !fieldOf(k)?.sparse?.[market])) return 'missing';
  }
  return passes(r, f, now) ? 'pass' : 'fail';
}
const ruleName = (f: Filter, market: ScreenMarket) => filterLabel(f, market);
export interface PineRun {
  /** every rule evaluated and passed */
  strict: PineHit[];
  /** no rule failed, but at least one could not be evaluated (named in hit.missing) — a preview, never a match */
  provisional: PineHit[];
}
export function runPineFull(rows: readonly ScreenRow[], q: PineQuery, market: ScreenMarket, now: Date = new Date()): PineRun {
  const strict: PineHit[] = [], provisional: PineHit[] = [];
  // zzz997 — ticking pattern types means "show companies with one of these patterns": rows without one are not listed, even on a
  // rules-only screen (seen: Flat base ticked, but hundreds of "no matching chart pattern" rows from the Rule of 40 rule).
  const needPattern = q.need !== 'any' || (Array.isArray(q.ids) && q.ids.length > 0);
  // zzz997 — "cannot be evaluated" (provisional) only when NO company has the figure yet (a build pending). A company missing a
  // figure that others have simply does not meet the rule (e.g. no FCF margin → no Rule of 40): it fails, it is not provisional.
  const anyHas = new Map<string, boolean>();
  const someoneHas = (k: string) => { let v = anyHas.get(k); if (v === undefined) { v = rows.some((x) => fin((x as any)[k])); anyHas.set(k, v); } return v; };
  const tfScanned = new Map<string, boolean>();
  const someoneScanned = (tf: string) => { let v = tfScanned.get(tf); if (v === undefined) { const key = tf === 'W' ? 'patW' : tf === 'M' ? 'patM' : 'pat'; const sk = tf === 'W' ? 'scanW' : tf === 'M' ? 'scanM' : 'scan'; v = rows.some((x) => Array.isArray((x as any)[key]) || ((x as any)[sk] && ((x as any)[sk].st === 'ready' || (x as any)[sk].st === 'no-pattern'))); tfScanned.set(tf, v); } return v; };
  // zzz1032 — the latest-result rules: provisional only while NO company carries a result yet (the results are still loading)
  const resOn = resultRuleOn(q), resToday = marketToday(market, now);
  const resLoaded = resOn && rows.some((x) => (x as any).lr);
  for (const r of rows) {
    const ev = evalRowPatterns(r, q);
    const missing: string[] = [];
    if (resOn) {
      if (resLoaded) { if (!passesResult((r as any).lr, q, resToday)) continue; }
      else missing.push(`latest result (${resultRuleText(q)}) — results not loaded yet`);
    }
    if (needPattern) {
      if (ev.status === 'fail') continue;
      if (ev.status === 'missing') {
        if (ev.missingTfs.some((tf) => someoneScanned(tf))) continue;   // this company was not scanned while others were: no match
        missing.push(`chart pattern — ${ev.missingTfs.map((tf) => patMissingWhy(r, tf)).join('; ')}`);
      }
    }
    if (!passesCompanyBasics(r, q, market)) continue;
    let failed = false;
    for (const f of pineFilters(q)) {   // zzz1007 — the extra rules + the Rule of 40 control
      const st = ruleState(r, f, market, now);
      if (st === 'fail') { failed = true; break; }
      if (st === 'missing') {
        if (f.kind !== 'pattern' && filterKeys(f).every((k) => fin((r as any)[k]) || someoneHas(k))) { failed = true; break; }
        missing.push(ruleName(f, market));
      }
    }
    if (failed) continue;
    const tags = (ev.tags as ScreenPatternTag[]).slice().sort((a, b) => b.c - a.c);
    const hit: PineHit = { row: r, tags, best: tags.length ? bestTag(tags) : null };
    if (missing.length) provisional.push({ ...hit, missing }); else strict.push(hit);
  }
  return { strict, provisional };
}
/** Strict matches only (every rule evaluated and passed). */
export function runPine(rows: readonly ScreenRow[], q: PineQuery, market: ScreenMarket, now: Date = new Date()): PineHit[] {
  return runPineFull(rows, q, market, now).strict;
}

/** For the chips: per pattern, how many companies pass everything else in the query with that pattern (sub-pattern and bias
 *  choices ignored, so every chip shows its own number). */
export function patternCounts(rows: readonly ScreenRow[], q: PineQuery, market: ScreenMarket, now: Date = new Date()): Record<PatternId, number> {
  const out = Object.fromEntries(PATTERN_IDS.map((id) => [id, 0])) as Record<PatternId, number>;
  const open = { ...q, ids: [], bias: 'both' as const };
  for (const r of rows) {
    const tags = matchTags(r, open);
    if (!tags.length || !passesCompany(r, q, market, now)) continue;
    for (const id of new Set(tags.map((t) => t.id))) out[id]++;
  }
  return out;
}

/** Pattern groups for the chips, in the engine's order: bullish groups first, then bearish. */
export function patternGroups(bias: PineBias): Array<{ group: string; bias: 'bullish' | 'bearish'; ids: PatternId[] }> {
  const out: Array<{ group: string; bias: 'bullish' | 'bearish'; ids: PatternId[] }> = [];
  for (const b of ['bullish', 'bearish'] as const) {
    if (bias === 'U' && b === 'bearish') continue;
    if (bias === 'D' && b === 'bullish') continue;
    for (const id of PATTERN_IDS) {
      const m = PATTERN_META[id];
      if (m.bias !== b) continue;
      let g = out.find((x) => x.group === m.group && x.bias === b);
      if (!g) { g = { group: m.group, bias: b, ids: [] }; out.push(g); }
      g.ids.push(id);
    }
  }
  return out;
}

// ── the lean rows the page downloads (only companies with a pattern) ──────────────────────────────────────────────────
/** Fields sent to the Pine Screener page. Every field a built-in Pine screen's extra rules read must be here (tested). */
export const LEAN_KEYS = [
  't', 'n', 'sec', 'ind', 'tvSec', 'exch', 'px', 'chg', 'mc', 'vol', 'avgVol10', 'avgVol30', 'sma50', 'sma150', 'sma200', 'ema21', 'hi52',
  'rsi', 'adrP', 'perf1W', 'perf1M', 'perf3M', 'perf6M', 'perfYTD', 'perf1Y', 'q', 'ipoD', 'earnD', 'pat', 'patAt',
  // zzz984 — the TradingView-script fields and the Rule of 40 parts
  'tt', 'ttOk', 'rsR', 'rsiMA', 'rsiX', 'gcD', 'dcD', 'emaXU', 'emaXD', 'stage', 'st12', 'ppD', 'rvol', 'adv$', 'ripB', 'revQYoY', 'fcfmTTM', 'fcfmAt', 'r40', 'approx',
  // zzz1045e — the trailing-12-month FCF margin and its Rule of 40 (USA)
  'fcfmT', 'fcfmTAt', 'r40T',
  // zzz987 — Stage Analysis (TheWrap method)
  'twSt', 'sata', 'mrs', 'twWk', 'twH', 'twDd',
  // zzz993 — scan status / quality (MC-02), scan-close vs latest-quote provenance (MC-01), weekly / monthly readings (when wired)
  'scan', 'scanPx', 'scanAt', 'scanSrc', 'scanBasis', 'scanEx', 'pxSrc', 'pxAt', 'pxGap', 'pxConflict', 'pxAlt', 'pxLive', 'patW', 'patM', 'scanW', 'scanM',
  // zzz1003 (PS-03) — the provisional reading of today's unfinished session
  'patLive', 'scanLive',
  // zzz993 — fields the Pine rule editor offers (price figures, growth, valuation, quality)
  'rsiW', 'rsiM', 'epsQYoY', 'revAYoY', 'ps', 'evRev', 'de', 'cash', 'roeTTM', 'roceTTM', 'gmFY', 'epsTTMYoY', 'revTTMYoY', 'gpQYoY', 'pe',
  'opmTTM', 'nmTTM', 'sma21', 'sma100', 'ema10', 'ema50', 'atrP', 'chg1W', 'perf5D', 'perf5Y', 'avgVol60', 'fs',
  // zzz1020 — trader setups (lib/setups.ts) + CANSLIM points and the episodic pivot on results
  ...SETUP_ROW_KEYS, 'csl', 'epE',
  // zzz1046a — volume & accumulation (+ India's delivery %)
  ...ACC_ROW_KEYS, ...DLV_ROW_KEYS,
] as const satisfies ReadonlyArray<keyof ScreenRow>;
/** zzz993 — numbers sent to the page are rounded: 2 decimals from 1 up, 4 significant digits below 1 (penny prices keep their
 *  meaning); whole numbers unchanged. Pattern tags and scan objects are left as stored. */
const PRICE_LEVEL_SET = new Set<string>(PRICE_LEVEL_KEYS);
export function leanNum(v: number): number {
  if (!Number.isFinite(v) || Number.isInteger(v)) return v;
  return Math.abs(v) >= 1 ? Math.round(v * 100) / 100 : Number(v.toPrecision(4));
}
export function leanRow(r: ScreenRow): Partial<ScreenRow> & { live?: 1 } {
  const o: Record<string, unknown> = {};
  // zzz1106 (N02) — price levels travel at full precision so the page's comparisons match the server's
  for (const k of LEAN_KEYS) { const v = (r as any)[k]; if (v != null) o[k] = typeof v === 'number' ? (PRICE_LEVEL_SET.has(k) && Number.isFinite(v) ? pxFull(v) : leanNum(v)) : v; }
  if (r.cc) o.live = 1;   // read during a session: the latest bar (and its patterns) is the live, unfinished day
  return o as Partial<ScreenRow> & { live?: 1 };
}
/** zzz993 — a row's scan status. Snapshot rows built before zzz993 carry patAt but no `scan`: an older scan version, so
 *  'stale-version' (their tags are withheld until the company is re-read). No patAt and no scan = never scanned (null). */
export function scanStatusOf(r: Pick<ScreenRow, 'scan' | 'patAt'>): ScanStatus | null {
  return r.scan?.st ?? (r.patAt ? 'stale-version' : null);
}
/** zzz1008 — a tag without its geometry (`pts` / `ev`): the list payload stays small; the row detail asks for one company's geometry
 *  (/api/v1/pine-screener?detail=<T>, rowGeometry). */
export const leanTag = <T extends ScreenPatternTag>(t: T): T => { if (!t || (t.pts == null && t.ev == null)) return t; const { pts: _p, ev: _e, ...rest } = t; return rest as T; };
/** zzz993 (MC-01) — distance from the LATEST QUOTE to each tag's pivot (`dq`, %, 0.1), next to the scan-close distance `d`. */
const withQuoteDist = (tags: ScreenPatternTag[], px: number | null | undefined): ScreenPatternTag[] =>
  (fin(px) && px > 0 ? tags.map((t) => (fin(t.p) && t.p > 0 ? { ...t, dq: Math.round((px / t.p - 1) * 1000) / 10 } : t)) : tags).map(leanTag);
/** zzz1008 — one company's pattern tags WITH their geometry, for the row detail: the same tags the list shows (current, ready scans
 *  only — normalizeRowScans), keyed D / W / M / L (the provisional live-bar reading). */
export interface RowGeometry { D: ScreenPatternTag[]; W: ScreenPatternTag[]; M: ScreenPatternTag[]; L: ScreenPatternTag[] }
export function rowGeometry(r0: ScreenRow): RowGeometry {
  const r: ScreenRow = { ...r0, ...normalizeRowScans(r0) };
  const ok = (tags: ScreenPatternTag[] | undefined, sc: ScanMeta | undefined | null) => (sc?.st === 'ready' && Array.isArray(tags) ? tags.filter((t) => t && PATTERN_META[t.id]) : []);
  return { D: ok(r.pat, r.scan), W: ok(r.patW, r.scanW), M: ok(r.patM, r.scanM), L: r.scanLive?.st === 'ready' && Array.isArray(r.patLive) ? r.patLive.filter((t) => t && PATTERN_META[t.id]) : [] };
}
/** zzz998 — the scan close that belongs to a tag's timeframe: daily → the close of the session the daily tags were read from;
 *  weekly / monthly → the close of the last completed week / month the reading used (scanW / scanM `px`, dated `asOf`). Its `d` is
 *  measured from this close, so show this one beside a W / M tag, never the daily close. px / at null when the row does not carry it.
 *  zzz1003 (PS-01 / PS-03):
 *   • D: `scan.px` / `scan.asOf` (v6: the last COMPLETED session); a row without them (v5 and older) → scanPx / scanAt, the bar
 *     those older daily tags were read from.
 *   • a provisional live tag (`lv: 1`, from patLive) → scanLive.px / scanLive.asOf (today's unfinished bar).
 *   • W / M: px only when the reading is usable (periodScanUsable: current version, scanned with its own px + asOf); otherwise px
 *     null ("weekly / monthly analysis close unavailable") — NEVER the daily close; `at` stays the reading's own period date. */
export function tagScanClose(
  row: Partial<Pick<ScreenRow, 'scanPx' | 'scanAt' | 'scan' | 'scanW' | 'scanM' | 'scanLive'>> | null | undefined,
  tag: Pick<ScreenPatternTag, 'tf'> & { lv?: 1 } | null | undefined,
  scanV: number = PATTERN_SCAN_VERSION,
): { px: number | null; at: string | null; tf: 'D' | 'W' | 'M' } {
  const tf = tag?.tf === 'W' || tag?.tf === 'M' ? tag.tf : 'D';
  if (tf === 'D') {
    if (tag?.lv) { const lv = row?.scanLive; return { px: fin(lv?.px) && lv!.px > 0 ? lv!.px as number : null, at: lv?.asOf || null, tf }; }
    const sc = row?.scan;
    if (fin(sc?.px) && sc!.px > 0 && sc!.asOf) return { px: sc!.px as number, at: sc!.asOf, tf };
    return { px: fin(row?.scanPx) ? row!.scanPx as number : null, at: row?.scanAt || null, tf };
  }
  const sc = tf === 'W' ? row?.scanW : row?.scanM;
  return { px: periodScanUsable(sc, scanV) ? sc!.px as number : null, at: sc?.asOf || null, tf };
}

/** zzz1003 (PS-01) — a snapshot row's three scans as they may be shown (snapshots built before v6 still hold v5 W / M readings):
 *  daily — a compat (v5) reading is kept and gets its `session` ('provisional' when the row was read during a session, i.e. has `cc`);
 *  an older scanned reading becomes 'stale-version'. Weekly / monthly — compat or not usable (periodScanUsable) → 'stale-version'
 *  (no px). Pure; works on full snapshot rows and on lean rows (a lean row without `v` is the current version). */
export function normalizeRowScans(r: Partial<Pick<ScreenRow, 'scan' | 'scanW' | 'scanM' | 'cc'>>, scanV: number = PATTERN_SCAN_VERSION): Pick<ScreenRow, 'scan' | 'scanW' | 'scanM'> {
  const out: Pick<ScreenRow, 'scan' | 'scanW' | 'scanM'> = {};
  const d = r.scan;
  if (d) {
    const compat = d.v != null && PATTERN_SCAN_DAILY_COMPAT.includes(d.v);
    if (d.v != null && d.v !== scanV && !compat && d.v !== 0 && d.st !== 'stale-version') out.scan = staleScanOf(d, d.v);
    else out.scan = compat && !d.session ? { ...d, session: r.cc ? 'provisional' : 'completed' } : d;
  }
  for (const k of ['scanW', 'scanM'] as const) {
    const sc = r[k];
    if (!sc) continue;
    const compat = sc.v != null && PATTERN_SCAN_DAILY_COMPAT.includes(sc.v);
    out[k] = compat || !periodScanUsable(sc, scanV) ? (sc.st === 'stale-version' ? sc : staleScanOf(sc, sc.v ?? 0)) : sc;
  }
  return out;
}
/** zzz1003 — a row's scan status on one timeframe after normalizeRowScans (D also reads legacy rows: patAt without scan = stale). */
export function tfScanStatus(r: Partial<Pick<ScreenRow, 'scan' | 'scanW' | 'scanM' | 'cc' | 'patAt'>>, tf: 'D' | 'W' | 'M', scanV: number = PATTERN_SCAN_VERSION): ScanStatus | null {
  const n = normalizeRowScans(r, scanV);
  if (tf === 'D') return n.scan?.st ?? (r.patAt ? 'stale-version' : null);
  return (tf === 'W' ? n.scanW : n.scanM)?.st ?? null;
}

/** zzz1003 (PS-02) — the analysis context of one tag (or of one timeframe: pass { tf }), so a row / tooltip / CSV can say which close,
 *  date, session and scan it was read on — by ITS OWN timeframe, never the daily one under a W / M label.
 *   tf / unit · close + at: tagScanClose · session: 'completed' (D completed sessions, every usable W / M reading) | 'provisional'
 *   (a live tag, or a v5 daily reading read during a session) | null (unknown / not usable) · status: the scan status on that
 *   timeframe (tfScanStatus; a live tag: scanLive.st) · v: the scan version (null when not scanned) · obsAt: when the daily bars
 *   were observed (D only; a live tag: scanLive.at). */
export interface AnalysisContext {
  tf: 'D' | 'W' | 'M'; unit: 'session' | 'week' | 'month';
  close: number | null; at: string | null;
  session: 'completed' | 'provisional' | null;
  status: ScanStatus | null; v: number | null; obsAt: string | null;
}
export function analysisContext(
  row: Partial<Pick<ScreenRow, 'scanPx' | 'scanAt' | 'scan' | 'scanW' | 'scanM' | 'scanLive' | 'cc' | 'patAt'>> | null | undefined,
  tag: Pick<ScreenPatternTag, 'tf'> & { lv?: 1 } | null | undefined,
  scanV: number = PATTERN_SCAN_VERSION,
): AnalysisContext {
  const r = row || {};
  const { px, at, tf } = tagScanClose(r, tag, scanV);
  const unit = tf === 'W' ? 'week' as const : tf === 'M' ? 'month' as const : 'session' as const;
  if (tf === 'D' && tag?.lv) {
    const lv = r.scanLive;
    return { tf, unit, close: px, at, session: 'provisional', status: lv?.st ?? null, v: lv ? lv.v ?? scanV : null, obsAt: lv?.at || null };
  }
  const n = normalizeRowScans(r, scanV);
  const sc = tf === 'D' ? n.scan : tf === 'W' ? n.scanW : n.scanM;
  const status = tfScanStatus(r, tf, scanV);
  const v = sc ? sc.v ?? scanV : null;
  let session: AnalysisContext['session'] = null;
  if (tf === 'D') session = sc?.session ?? null;
  else if (periodScanUsable(sc, scanV)) session = 'completed';
  return { tf, unit, close: px, at, session, status, v, obsAt: tf === 'D' ? sc?.obsAt || null : null };
}

/** zzz1003 (PS-02) — coverage of one timeframe's scan over rows (any scope: the API sends it for every company; the page can call
 *  scanCoverage(scopeRows, tf) for a portfolio / list). ready / noPattern = genuine readings; insufficient = too little history;
 *  invalid = price data rejected; error = the scan threw; stale = older version or missing mandatory metadata (re-read pending);
 *  none = never scanned. D only: provisional = daily readings that include an unfinished session (v5 rows read live); live = rows
 *  that also carry a provisional live-bar reading (scanLive). asOf = the most common reading date (D: scan.asOf / patAt; W / M:
 *  asOf of usable readings). */
export interface ScanCoverage { ready: number; noPattern: number; insufficient: number; invalid: number; error: number; stale: number; none: number; provisional: number; live: number; asOf: string | null }
export function scanCoverage(rows: ReadonlyArray<Partial<ScreenRow>>, tf: 'D' | 'W' | 'M', scanV: number = PATTERN_SCAN_VERSION): ScanCoverage {
  const c: ScanCoverage = { ready: 0, noPattern: 0, insufficient: 0, invalid: 0, error: 0, stale: 0, none: 0, provisional: 0, live: 0, asOf: null };
  const dates = new Map<string, number>();
  for (const r of rows) {
    const n = normalizeRowScans(r, scanV);
    const sc = tf === 'D' ? n.scan : tf === 'W' ? n.scanW : n.scanM;
    const st = tf === 'D' ? sc?.st ?? (r.patAt ? 'stale-version' : null) : sc?.st ?? null;
    if (st === 'ready') c.ready++; else if (st === 'no-pattern') c.noPattern++; else if (st === 'insufficient-history') c.insufficient++;
    else if (st === 'invalid-data') c.invalid++; else if (st === 'error') c.error++; else if (st === 'stale-version') c.stale++; else c.none++;
    if (tf === 'D') { if (sc?.session === 'provisional' && isScanned(st)) c.provisional++; if (r.scanLive) c.live++; }
    const d = isScanned(st) ? (tf === 'D' ? sc?.asOf || r.patAt : sc?.asOf) : null;
    if (d) dates.set(d, (dates.get(d) || 0) + 1);
  }
  c.asOf = Array.from(dates.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0] || null;
  return c;
}
export interface LeanResult {
  rows: Array<Partial<ScreenRow>>; total: number;
  /** genuine readings only: scan ready or no-pattern (MC-02) */
  scanned: number; withPattern: number; patAt: string | null;
  /** too little history (< PATTERN_MIN_BARS usable bars) · data rejected by validation · scan threw · read by an older scan version */
  insufficient: number; invalid: number; errors: number; stale: number;
  /** rows whose latest quote and scan close disagree by more than PX_CONFLICT_PCT on the same / an unknown day (MC-01) */
  pxConflicts: number;
  /** weekly / monthly scans: genuine readings (ready / no-pattern) and rows with a current weekly / monthly pattern */
  scannedW: number; scannedM: number; withPatternW: number; withPatternM: number;
  /** sent once instead of on every row: a row's scan / scanW / scanM WITHOUT `v` is the current version (scanV) and was read by
   *  the engine rule set `engine`; a row without `scanBasis` has this basis. Rows that differ keep their own value. */
  scanV: number; engine: string | null; scanBasis: string;
  /** zzz1003 (PS-02) — per-timeframe coverage over every company of the market (scanCoverage); scope counts: the page calls
   *  scanCoverage on its scope's rows. */
  coverage: { D: ScanCoverage; W: ScanCoverage; M: ScanCoverage };
}
/** zzz984 — every company is sent (rules-only screens need them all); `patternsOnly` keeps the companies with a pattern.
 *  zzz993 — tags are sent only for a current, ready scan; `scan` is always sent (legacy rows get { st: 'stale-version', v: 0 }). */
export function leanRows(rows: readonly ScreenRow[], bias?: 'U' | 'D' | null, patternsOnly = false): LeanResult {
  let scanned = 0, withPattern = 0, insufficient = 0, invalid = 0, errors = 0, stale = 0, pxConflicts = 0;
  let scannedW = 0, scannedM = 0, withPatternW = 0, withPatternM = 0;
  const engines = new Set<string>();
  const dates = new Map<string, number>();
  const out: Array<Partial<ScreenRow>> = [];
  const keep = (tags: ScreenPatternTag[] | undefined, sc: ScanMeta | undefined | null) =>
    sc?.st === 'ready' && Array.isArray(tags) ? tags.filter((t) => t && PATTERN_META[t.id] && (!bias || t.b === bias)) : [];
  for (const r0 of rows) {
    // zzz1003 (PS-01) — v5 W / M readings (and any without their own close) are withheld as 'stale-version'; v5 daily readings kept
    const r: ScreenRow = { ...r0, ...normalizeRowScans(r0) };
    const st = scanStatusOf(r);
    if (isScanned(st)) { scanned++; if (r.patAt) dates.set(r.patAt, (dates.get(r.patAt) || 0) + 1); }
    else if (st === 'insufficient-history') insufficient++;
    else if (st === 'invalid-data') invalid++;
    else if (st === 'error') errors++;
    else if (st === 'stale-version') stale++;
    if (r.pxConflict) pxConflicts++;
    const pat = keep(r.pat, st ? r.scan || { st, v: 0 } : null);
    const patW = keep(r.patW, r.scanW), patM = keep(r.patM, r.scanM);
    const patLive = r.scanLive?.st === 'ready' && Array.isArray(r.patLive) ? r.patLive.filter((t) => t && PATTERN_META[t.id] && (!bias || t.b === bias)) : [];
    if (isScanned(r.scanW?.st)) scannedW++;
    if (isScanned(r.scanM?.st)) scannedM++;
    if (patW.length) withPatternW++;
    if (patM.length) withPatternM++;
    if (pat.length) withPattern++;
    else if (patternsOnly && !patW.length && !patM.length && !patLive.length) continue;
    const lr = leanRow(r);
    // zzz991 — snapshots built before the guard: recompute so a tiny-base artefact never passes a Rule of 40 rule
    if (lr.r40 != null && !ruleOf40Usable(r.revQYoY, r.fcfmTTM)) lr.r40 = null;
    if (pat.length) lr.pat = withQuoteDist(pat, r.px); else delete lr.pat;
    if (patW.length) lr.patW = withQuoteDist(patW, r.px); else delete lr.patW;
    if (patM.length) lr.patM = withQuoteDist(patM, r.px); else delete lr.patM;
    if (patLive.length) lr.patLive = withQuoteDist(patLive, r.px); else delete lr.patLive;
    for (const k of ['scan', 'scanW', 'scanM'] as const) { if (r[k]) lr[k] = r[k]; else delete lr[k]; }
    if (st && !r.scan) lr.scan = { st, v: 0 };          // a pre-zzz993 snapshot row
    // payload: the version / engine / price basis repeated on every row are sent once (LeanResult.scanV / engine / scanBasis)
    for (const k of ['scan', 'scanW', 'scanM', 'scanLive'] as const) {
      const sc = lr[k];
      if (sc && sc.v === PATTERN_SCAN_VERSION) { const { v: _v, e, ...rest } = sc; if (e) engines.add(e); (lr as any)[k] = rest; }
    }
    if (lr.scanBasis === SCAN_BASIS) delete lr.scanBasis;
    if (!isScanned(st)) delete lr.patAt;                 // patAt only for a genuine reading
    out.push(lr);
  }
  const patAt = Array.from(dates.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0] || null;
  return { rows: out, total: rows.length, scanned, withPattern, patAt, insufficient, invalid, errors, stale, pxConflicts, scannedW, scannedM, withPatternW, withPatternM,
    scanV: PATTERN_SCAN_VERSION, engine: engines.size === 1 ? [...engines][0] : engines.size ? [...engines].sort().join(', ') : null, scanBasis: SCAN_BASIS,
    coverage: { D: scanCoverage(rows, 'D'), W: scanCoverage(rows, 'W'), M: scanCoverage(rows, 'M') } };
}

// ── saved Pine screens ────────────────────────────────────────────────────────────────────────────────────────────────
export const PINE_SCREENS_KEY = 'mc:pine-screens:v1';
/** zzz984 — where a built-in screen is listed: the owner's own TradingView scripts, chart patterns, momentum & trend. */
export type PineGroup = 'tv' | 'r40' | 'patterns' | 'momentum' | 'setups' | 'portfolio' | 'volume';
export const PINE_GROUPS: ReadonlyArray<{ id: PineGroup; label: string }> = [
  { id: 'portfolio', label: 'My portfolio' },
  { id: 'tv', label: 'Your TradingView screens' }, { id: 'r40', label: 'Rule of 40 + chart setups' }, { id: 'patterns', label: 'Chart patterns' }, { id: 'momentum', label: 'Momentum & trend' },
  { id: 'setups', label: 'Trader setups' },   // zzz1020
  { id: 'volume', label: 'Volume & accumulation' },   // zzz1046a
];
/** zzz1004 — `scope` (optional): the company list saved WITH the screen ('pf' my portfolio, 'cb', 'wl:<id>', 'ss:<id>', '' every
 *  company). Opening a screen that has one switches the list to it; a screen without one leaves the current list as it is. */
export interface PineScreen { id: string; name: string; note?: string; market?: ScreenMarket; q: PineQuery; builtIn?: boolean; group?: PineGroup; scope?: string }
/** zzz1004 — a company-list value that may be saved with a screen ('hand' — a one-off hand-off — never is). */
/** zzz1101 (deep audit N04) — the ONE list of fixed "Companies" choices a saved screen may keep. The page's select offers these
 *  (+ "hand", a one-off hand-over from the Stock Screener that is never saved); 'tech' (the Technicals list) was offered but
 *  dropped on save, so a saved Technicals screen reopened on another list. A test keeps this list and the page's options together. */
export const SAVED_SCOPES: readonly string[] = ['', 'pf', 'cb', 'tech'];
export const cleanScopeValue = (v: unknown): string | undefined =>
  typeof v === 'string' && (SAVED_SCOPES.includes(v) || /^(wl|ss):[\w.:\-]{1,80}$/.test(v)) ? v : undefined;

const numOrNull = (v: unknown, lo = -1e15, hi = 1e15) => (fin(v) && v >= lo && v <= hi ? v : null);
/** Pure clean-up of a stored / pasted query: anything unknown falls back to the default. */
export function cleanQuery(raw: unknown): PineQuery {
  const x = (raw && typeof raw === 'object' ? raw : {}) as any;
  const d = DEFAULT_QUERY;
  const ids = Array.isArray(x.ids) ? x.ids.filter((i: unknown): i is PatternId => typeof i === 'string' && i in PATTERN_META) : [];
  let stages: PineStage[] = Array.isArray(x.stages) ? x.stages.filter((s: unknown): s is PineStage => s === 'f' || s === 'b' || s === 'x') : d.stages.slice();
  // zzz994 (MC-03) — before query format 2, no stage ticked meant EVERY stage (failed included): say so explicitly now
  if (x.qv !== 2 && !stages.length) stages = ['f', 'b', 'x'];
  const tfs: PatTf[] = Array.isArray(x.tfs) ? Array.from(new Set<PatTf>(x.tfs.filter((t: unknown): t is PatTf => t === 'D' || t === 'W' || t === 'M'))) : [];
  const dist = x.dist && typeof x.dist === 'object' && fin(x.dist.lo) && fin(x.dist.hi) ? { on: x.dist.on !== false, lo: x.dist.lo, hi: x.dist.hi } : d.dist;
  const filters = Array.isArray(x.filters) ? cleanScreens([{ id: 'q', name: 'q', market: 'US', filters: x.filters }])[0]?.filters || [] : [];
  return {
    qv: 2,
    bias: x.bias === 'D' || x.bias === 'both' ? x.bias : 'U',
    ids: Array.from(new Set<PatternId>(ids)).slice(0, PATTERN_IDS.length),
    stages: Array.from(new Set<PineStage>(stages)),
    minConf: fin(x.minConf) ? Math.min(100, Math.max(35, x.minConf)) : d.minConf,
    tfs: tfs.length ? tfs : ['D'], tfMode: x.tfMode === 'all' ? 'all' : 'any',
    dist,
    mcMin: numOrNull(x.mcMin, 0), mcMax: numOrNull(x.mcMax, 0), pxMin: numOrNull(x.pxMin, 0), turnMin: numOrNull(x.turnMin, 0),
    perfKey: ['perf1M', 'perf3M', 'perf6M', 'perf1Y'].includes(x.perfKey) ? x.perfKey : d.perfKey,
    perfMin: numOrNull(x.perfMin, -100, 100000),
    sectors: Array.isArray(x.sectors) ? x.sectors.filter((s: unknown) => typeof s === 'string').slice(0, 40) : [],
    filters,
    need: x.need === 'any' ? 'any' : 'pattern',
    r40Min: numOrNull(x.r40Min, -1000, 1000),
    ...(fin(x.resDays) && x.resDays >= 1 && x.resDays <= 400 ? { resDays: Math.round(x.resDays) } : {}),
    ...(x.resTier === 'STRONG' || x.resTier === 'BLOCKBUSTER' ? { resTier: x.resTier } : {}),
    ...(x.resCb === true ? { resCb: true } : {}),
    returned: x.returned === 'only' ? 'only' : x.returned !== false,
    cols: Array.isArray(x.cols) ? Array.from(new Set<NumKey>(x.cols.filter((k: unknown): k is NumKey => typeof k === 'string' && !!fieldOf(k)))).slice(0, 30) : [],
  };
}
export function cleanPineScreens(raw: unknown): PineScreen[] {
  if (!Array.isArray(raw)) return [];
  const out: PineScreen[] = [];
  for (const s of raw.slice(0, 100)) {
    if (!s || typeof s !== 'object') continue;
    const x = s as any;
    if (typeof x.id !== 'string' || typeof x.name !== 'string' || !x.name.trim()) continue;
    const scope = cleanScopeValue(x.scope);
    out.push({ id: x.id.slice(0, 60), name: x.name.slice(0, 80), ...(x.market === 'US' || x.market === 'IN' ? { market: x.market } : {}), q: cleanQuery(x.q), ...(scope !== undefined ? { scope } : {}) });
  }
  return out;
}

/** zzz994 — kept for compatibility; the page no longer applies a relaxed query (strict + provisional, runPineFull).
 *  zzz989 — "show data first": what the stored snapshot can answer right now. A rule whose figure no company has yet (a field
 *  added by a newer build that has not run) is PAUSED instead of emptying the list, and a "chart pattern required" choice is
 *  dropped while the market has not been scanned for patterns. The page names every paused rule; nothing is hidden. */
export interface Available { q: PineQuery; paused: NumKey[]; patternsPaused: boolean }
export function availableQuery(rows: readonly ScreenRow[], q: PineQuery, scanned: number): Available {
  const has = new Map<NumKey, boolean>();
  const present = (k: NumKey): boolean => {
    let v = has.get(k);
    if (v === undefined) { v = rows.some((r) => (r as any)[k] != null); has.set(k, v); }
    return v;
  };
  const paused: NumKey[] = [];
  const filters = q.filters.map((f) => {
    if ((f as { off?: boolean }).off || !rows.length) return f;
    const miss = filterKeys(f).filter((k) => !present(k));
    if (!miss.length) return f;
    for (const k of miss) if (!paused.includes(k)) paused.push(k);
    return { ...f, off: true } as Filter;
  });
  const patternsPaused = q.need !== 'any' && rows.length > 0 && scanned === 0 && !rows.some((r) => r.pat?.length);
  return { q: { ...q, filters, ...(patternsPaused ? { need: 'any' as const } : {}) }, paused, patternsPaused };
}

/** zzz994 (MC-07) — can a rule's figure be evaluated on the Pine Screener at all, and does the stored data have it yet?
 *  unsupported-pine   = the field is not delivered in the Pine Screener's lean data (LEAN_KEYS) — it never fills in here;
 *  unsupported-market = the field does not exist for this market;
 *  pending            = delivered, but no company has it yet (a newer build has not run);
 *  partial / ok       = some / all companies have it. */
export type FieldCover = 'ok' | 'partial' | 'pending' | 'unsupported-pine' | 'unsupported-market';
export interface RuleCoverage { key: NumKey; label: string; status: FieldCover; have: number; total: number }
export const pineFieldSupported = (k: string): boolean => (LEAN_KEYS as readonly string[]).includes(k);
/** The Stock Screener fields a Pine rule may use for this market (only fields the page receives). */
export function pineRuleFields(market: ScreenMarket) { return FIELDS.filter((f) => f.markets.includes(market) && pineFieldSupported(f.key)); }
/** zzz1007 — the fundamental figures the Pine Screener receives (LEAN_KEYS) and offers again in "+ Add a rule" (zzz999 had limited it to
 *  chart figures; the owner wants growth / quality / valuation rules to combine with any setup here too). */
export const PINE_GROWTH_QUALITY_KEYS: readonly NumKey[] = ['r40', 'revQYoY', 'revAYoY', 'revTTMYoY', 'epsQYoY', 'epsTTMYoY', 'gpQYoY', 'fcfmTTM', 'gmFY', 'opmTTM', 'nmTTM', 'roeTTM', 'roceTTM', 'de', 'cash'];
export const PINE_VALUATION_KEYS: readonly NumKey[] = ['ps', 'evRev', 'pe'];
/** The groups of the rule editor, in order. */
export const PINE_RULE_GROUPS = ['Price & volume', 'Averages', 'Momentum', 'Trader setups', 'Volume & accumulation', 'Growth & quality', 'Valuation'] as const;
export type PineRuleGroup = typeof PINE_RULE_GROUPS[number];
/** The editor group of a field (null = not offered in the Pine rule editor). */
export function pineRuleGroup(f: { key: string; group: string }): PineRuleGroup | null {
  if ((PINE_GROWTH_QUALITY_KEYS as readonly string[]).includes(f.key)) return 'Growth & quality';
  if ((PINE_VALUATION_KEYS as readonly string[]).includes(f.key)) return 'Valuation';
  if (f.group === 'Price & volume') return 'Price & volume';
  if (f.group === 'Moving averages') return 'Averages';
  if (f.group === 'Momentum') return 'Momentum';
  if (f.group === 'Trader setups') return 'Trader setups';   // zzz1020
  if (f.group === 'Volume & accumulation') return 'Volume & accumulation';   // zzz1046a
  return null;
}
/** zzz1007 — the "+ Add a rule" menu: the fields this market receives, grouped (Price & volume / Averages / Momentum / Growth & quality
 *  / Valuation). Only fields in LEAN_KEYS, so a rule added here can always be evaluated on this page. */
export function pineRuleMenu(market: ScreenMarket): Array<{ group: PineRuleGroup; fields: ReturnType<typeof pineRuleFields> }> {
  const all = pineRuleFields(market);
  return PINE_RULE_GROUPS.map((group) => ({ group, fields: all.filter((f) => pineRuleGroup(f) === group) })).filter((g) => g.fields.length);
}
export function ruleCoverage(rows: readonly ScreenRow[], filters: readonly Filter[], market: ScreenMarket): RuleCoverage[] {
  const seen = new Set<string>();
  const out: RuleCoverage[] = [];
  for (const f of filters) {
    if (f.off) continue;
    for (const k of filterKeys(f)) {
      if (seen.has(k)) continue;
      seen.add(k);
      const d = fieldOf(k);
      const have = rows.reduce((n, r) => n + (fin((r as any)[k]) ? 1 : 0), 0);
      const status: FieldCover = !d || !d.markets.includes(market) ? 'unsupported-market' : !pineFieldSupported(k) ? 'unsupported-pine'
        : !rows.length ? 'pending' : have === 0 ? (d.sparse?.[market] ? 'partial' : 'pending') : have < rows.length ? 'partial' : 'ok';
      out.push({ key: k, label: d?.label || k, status, have, total: rows.length });
    }
  }
  return out;
}

/** zzz989 — the watchlist / bench link: keep only the companies on a chosen list (null = every company). */
export function onList(hits: PineHit[], tickers: ReadonlySet<string> | null): PineHit[] {
  return tickers ? hits.filter((h) => tickers.has(h.row.t.toUpperCase())) : hits;
}

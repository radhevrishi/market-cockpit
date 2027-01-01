import { jCurvePrices, type JCurvePrices } from './j-curve';
import { coversListing, earlyEmaFields, latestRecord, recordIsFresh, TREND_SCREENS_VERSION, type RecordHigh } from './fresh-trends';
import { recoverIpoCross, includeIpoSessions, barsFromDate, ipoHistoryDays, listingDate, type IpoCache } from './ipo-cross-build';
import { lastCompletedSession } from '../exchange-calendar';
import { MYB_RULES, multiyearBase, type MultiyearBase } from './multiyear-base';
import { maFigures, type MaFigures } from './ma-screen';
// zzz948 — daily bars for the screener's price figures (server only). One Yahoo chart call per company: 5 years of daily
// open / high / low / close / volume (~50 KB). Measured from a data-centre address: 150 companies in ~2 s with 8 at a time.
// zzz1003 (PS-07) — now ~10 years (HISTORY_DAYS), so the monthly pattern scan sees up to 120 monthly bars (a 60-month U base needs
// ~68 with its prior trend). Every price figure and the daily / weekly scans still read the last ~5 years (pine.ts techEntry →
// recentBars), so they are unchanged. Measured 13 Oct 2026 from the sandbox: AAPL 5 y 141 KB / 1,272 bars, 10 y 277 KB / 2,529 bars,
// response time the same (~0.4–0.7 s, latency-bound); JSON parse 0.9 → 2.4 ms and the whole techEntry ~15 → ~20 ms a company
// (+ ~5 ms for the provisional live-bar scan during a session) — about +25–45 s of CPU over a 4,400-company US run, inside its
// 6.5-minute fetch budget (the reads are network-bound at 8 at a time).
// Only the worked-out figures are kept (lib/screener/tech.ts); the bars themselves are not stored.
import { pagedStoreRows } from './store-paged';
import { yieldToServer } from './yield';
import { dbQuery } from '@/lib/db';
import { CONTRACTION_VERSION } from '../contraction-score';
import { barsFromYahoo, overlayNse, adjustIndiaGapsDaily, restoreQuoteBar, type QuoteBar, IN_ADJ_VERSION, TECH_FIGURES_VERSION, type DailyBars, type NseDay, type TechFigures } from './tech';
import { techEntry, PATTERN_SCAN_VERSION, isScanned, MONTHLY_HISTORY_REQ, PATTERN_SCAN_DAILY_COMPAT, type ScreenPatternTag, type ScanMeta, type LiveScanMeta } from './pine';
import type { TvFigures } from './tv-screens';
import { SETUP_VERSION, setupCoverageNote } from './pine';
import type { SetupFigures } from '../setups';
import { benchWeekly } from '../stage-analysis';
import { ACC_VERSION } from '../accumulation';
import { accCoverageNote, type AccStored } from './acc-row';
import type { ResultsDate, VwapFigures } from '../anchored-vwap';
import { STRONG_CLOSE_VERSION, type StrongCloseFigures } from './strong-close';
import { sellHistory, sellSummary, SELL_HISTORY_KV, SELL_HISTORY_VERSION, type SellHistory } from './sell-history';   // zzz1416
import { strongHistory, strongJudge, strongSummary, STRONG_HISTORY_KV, STRONG_HISTORY_VERSION, type StrongHistory } from './strong-history';
import { rsLineFigures, benchDailyMap, RSL_VERSION, type RsLineFigures } from './rs-line';   // zzz1310e — RS line vs the index

// the same browser string the rest of the app uses for Yahoo (lib/us-prices.ts explains why it must be exactly this)
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What is kept per company: the figures, the first trading day (days since 1970) and the date the figures were worked out. */
/** zzz969 — `cc`: the same figures as of the last completed session, kept when the read happened during trading. */
/** zzz983 — `pat` / `patAt` / `patV`: the chart patterns read from the same bars (lib/screener/pine.ts), kept with the figures. */
/** zzz993 — `scan` (MC-02 status / quality), `scanPx` / `scanAt` / `scanSrc` / `scanEx` (MC-01: the close, date, source and Yahoo
 *  exchange of the bars every figure and pattern here was worked out from); `patW` / `patM` / `scanW` / `scanM` for weekly / monthly. */
export type TechStored = TechFigures & IpoCache & {
  jCurve?: JCurvePrices | null;
  ath?: RecordHigh;
  earlyEma?: ReturnType<typeof earlyEmaFields>;
  /** zzz1501 — multi-year base (0 = read, none) and the figures of the moving-average screen */
  myb?: MultiyearBase | 0;
  ma?: MaFigures | null;
  trendsV?: number;
  sma10W?: number | null;
  ipoAuditVersion?: number; ipoD: number | null; cc?: Record<string, number | null> | null; pat?: ScreenPatternTag[]; patAt?: string | null; patV?: number;
  scan?: ScanMeta; scanPx?: number; scanAt?: string; scanSrc?: string; scanEx?: string;
  patW?: ScreenPatternTag[]; patM?: ScreenPatternTag[]; scanW?: ScanMeta; scanM?: ScanMeta;
  /** zzz1003 (PS-03) — the provisional reading of today's unfinished session (pine.ts techEntry) */
  patLive?: ScreenPatternTag[]; scanLive?: LiveScanMeta;
  /** zzz1020 — the trader-setup version the setup figures were read with (pine.ts SETUP_VERSION) */
  setV?: number;
  /** zzz1106 — the price-figure precision version (tech.ts TECH_FIGURES_VERSION) */
  figV?: number;
  /** zzz1336 — India: history adjusted for unadjusted corporate actions (tech.ts adjustIndiaGapsDaily) */
  adjV?: number;
  adjD?: string[];
  /** zzz1310e — RS-line figures version (rs-line.ts RSL_VERSION) */
  rslV?: number;
  /** zzz1457 — USA: the finished day last taken from the quote (tech.ts QuoteBar) */
  qb?: QuoteBar;
} & Partial<RsLineFigures> & Partial<TvFigures> & Partial<SetupFigures> & Partial<AccStored> & VwapFigures & StrongCloseFigures & StrongHistory & SellHistory;

let route = 0;
let lastErr: string | null = null;
/** zzz1003 (PS-07) — calendar days of daily history asked for per company (10 years + 25 days). */
export const HISTORY_DAYS = 10 * 365 + 25;
async function yahooDaily(symbol: string, days: number = HISTORY_DAYS): Promise<{ j: any } | { status: number }> {
  const p2 = Math.floor(Date.now() / 1000) + 86_400;
  const p1 = p2 - days * 86_400;
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d`;
  const relay = (process.env.PROXY_URL || '').replace(/\/$/, ''), secret = process.env.PROXY_SECRET || '';
  const routes = [`https://query1.finance.yahoo.com${path}`, `https://query2.finance.yahoo.com${path}`];
  if (relay && secret) routes.push(`${relay}/proxy?url=${encodeURIComponent(`https://query1.finance.yahoo.com${path}`)}&secret=${encodeURIComponent(secret)}`);
  let status = 0;
  for (let k = 0; k < routes.length; k++) {
    const idx = (route + k) % routes.length;
    try {
      const res = await fetch(routes[idx], { headers: { 'User-Agent': UA }, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
      status = res.status;
      if (res.status === 404) return { status: 404 };   // Yahoo does not know the symbol
      if (!res.ok) { lastErr = `HTTP ${res.status}`; continue; }
      const j = await res.json();
      route = idx;
      return { j };
    } catch (e: any) { lastErr = e?.name === 'TimeoutError' ? 'timed out' : 'failed'; }
  }
  return { status };
}

/** zzz1353 — every stored company's figures, one row each (null = the table could not be read). Pauses between slices of rows. */
async function loadTechRows(market: 'US' | 'IN'): Promise<Map<string, TechStored> | null> {
  const rows = await pagedStoreRows<{ ticker: string; payload: TechStored }>(market, 'tech');   // zzz1366 — pages of 300
  if (!rows) return null;
  const out = new Map<string, TechStored>();
  for (let i = 0; i < rows.length; i++) { out.set(rows[i].ticker, rows[i].payload); if (i % 300 === 299) await yieldToServer(); }
  return out;
}
/** zzz1353 — writes the given companies' figures, 100 a statement, pausing in between. true = every statement succeeded. */
async function saveTechRows(market: 'US' | 'IN', tickers: string[], store: Map<string, TechStored>): Promise<boolean> {
  let allOk = true;
  for (let k = 0; k < tickers.length; k += 100) {
    const part = tickers.slice(k, k + 100).filter((t) => store.has(t));
    if (!part.length) continue;
    const bodies = part.map((t) => JSON.stringify(store.get(t)));
    const r = await dbQuery(`INSERT INTO screener_store (market, ticker, kind, payload, updated_at)
      SELECT $1, t, 'tech', p::jsonb, now() FROM unnest($2::text[], $3::text[]) AS x(t, p)
      ON CONFLICT (market, ticker, kind) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`, [market, part, bodies]).then(() => true, () => false);
    if (!r) allOk = false;
    await yieldToServer();
  }
  return allOk;
}

const sellSummed = new Map<string, { at: number; read: number }>();
/** Reads (or refreshes) the price figures for a list of companies. `symbolOf` turns our ticker into Yahoo's; `due` decides which
 *  stored entries are refreshed this run (oldest first) within `budgetMs`. Results are kept in one database row per market. */
export async function refreshTech(opts: {
  market: 'US' | 'IN'; tickers: string[]; symbolOf: (t: string) => string; due: (stored: TechStored | undefined) => boolean;
  budgetMs: number; concurrency?: number; notes: string[];
  /** India: NSE's own daily prices to lay over Yahoo's (loaded only when some company is due) */
  nse?: () => Promise<(t: string) => Array<{ date: string; day: NseDay | undefined }>>;
  /** zzz1310d — the latest results date per company (Earnings VWAP anchor); an entry anchored on another date is read again */
  ern?: (t: string) => ResultsDate | null;
  jCurveFiling?: (t: string) => string | null;
  athEligible?: (t: string) => boolean;
  ipoSessions?: readonly {date:string; px:Record<string,NseDay>}[];
  listing?: (t: string) => string | undefined;
  ipoRecovery?: (t: string, bars: DailyBars, anchor?: string, raw?: unknown) => DailyBars;
  ipoCheckpoint?: (t: string, bars: DailyBars, anchor?: string) => IpoCache['ipoPrefix'];
  usAnchor?: (t: string, firstTrade: number | null, bars: DailyBars, prior?: string, raw?: unknown) => {date: string; deal: string} | undefined;
  ipoYear?: (t: string) => number | null | undefined;
}): Promise<Map<string, TechStored>> {
  const key = `screener-tech:${opts.market}`;
  const store = new Map<string, TechStored>();
  // zzz1353: one row per company (screener_store kind 'tech'). The old single row held every company's figures; reading it
  // (~1.2 s JSON parse) and writing it (one JSON.stringify of everything) froze the server every 20 minutes.
  const own = await loadTechRows(opts.market);
  let migrateAll = false;
  if (own && own.size) for (const [t, v] of own) store.set(t, v);
  else {
    const hit = await dbQuery<{ data: Record<string, TechStored> }>(`SELECT data FROM sec_frame_cache WHERE key = $1`, [key]).catch(() => []);
    if (hit.length && hit[0].data) for (const [t, v] of Object.entries(hit[0].data)) store.set(t, v);
    migrateAll = own !== null && store.size > 0;   // the per-company table answered but is empty: move the old row over once
  }
  const changed = new Set<string>();
  // zzz983: an entry read before the pattern scan (or with an older scan version) is also due, so every company gets patterns
  // zzz1020: an entry whose trader setups were read with another SETUP_VERSION is due too — after the price / pattern-due ones
  // zzz1046a: the same for an entry without the current volume & accumulation reading (ACC_VERSION)
  // zzz1310d — a new results date (not the one the stored Earnings VWAP is anchored on) makes the entry due at once
  const DAYMS = 86_400_000;
  const ernChanged = (t: string, s: TechStored | undefined) => {
    if (!s || !opts.ern) return false;
    const r = opts.ern(t);
    if (!r) return false;
    const want = Math.floor(Date.parse(`${r.date.slice(0, 10)}T00:00:00Z`) / DAYMS);
    return s.avwapErnR !== want;
  };
  const batchSession = lastCompletedSession(opts.market, new Date());
  // Backfill older snapshots after regularly due prices. If a refresh read a live bar
  // earlier today, the finished session still needs one closing read.
  const ipoDue = (t: string, s: TechStored) => {
    const listed = opts.listing?.(t);
    return !s.ipoCross || (opts.market==='IN' && s.ipoCross.state==='checked' && !s.ipoCross.hit && !s.ipoAuditVersion) || (s.ipoCross.state !== 'checked' && !s.ipoCross.reason) || (s.d === batchSession && s.ipoCross.session < batchSession) || (!!listed && listed !== s.ipoListed);
  };
  const firstDueT = (t: string) => { const s = store.get(t); return opts.due(s) || (!!s && s.patV !== PATTERN_SCAN_VERSION) || ernChanged(t, s); };
  const rank = (t: string) => (firstDueT(t) ? 0 : 1);
  const due = opts.tickers.filter((t) => { const s = store.get(t); return firstDueT(t) || (!!s && (ipoDue(t, s) || s.setV !== SETUP_VERSION || s.accV !== ACC_VERSION || s.figV !== TECH_FIGURES_VERSION || s.rslV !== RSL_VERSION || s.sesVer !== STRONG_CLOSE_VERSION || s.shV !== STRONG_HISTORY_VERSION || s.sxV !== SELL_HISTORY_VERSION || (opts.athEligible && s.trendsV !== TREND_SCREENS_VERSION) || (opts.market === 'IN' && s.adjV !== IN_ADJ_VERSION) || (s as any).ctrV !== CONTRACTION_VERSION)); })   // zzz1337: VCP score
    .sort((a, b) => rank(a) - rank(b) || (store.get(a)?.d || '').localeCompare(store.get(b)?.d || ''));
  if (!due.length) return store;
  const nseOf = opts.nse ? await opts.nse() : null;
  // zzz987 — the market index's weekly closes (S&P 500 / Nifty 50), read once per run, for the Stage Analysis' Mansfield RS.
  // If Yahoo does not answer, the companies still get their stage and SATA; Mansfield RS (and its two SATA points) stay empty.
  let bench: Map<string, number> | null = null;
  let benchDaily: Map<string, number> | null = null;   // zzz1310e — daily index closes for the RS line
  try {
    const br = await yahooDaily(opts.market === 'US' ? '^GSPC' : '^NSEI', 5 * 365 + 25);   // the index: 5 years are enough for the weekly RS
    const bb = 'j' in br ? barsFromYahoo(br.j) : null;
    if (bb) bench = benchWeekly(bb.bars.d, bb.bars.c);
    if (bb) benchDaily = benchDailyMap(bb.bars.d, bb.bars.c);
  } catch { bench = null; }
  // zzz1311 — the RS line needs the index's daily closes; when this run's Yahoo read failed, take them from the theme-cycle reader
  // (own retries + the Cloudflare relay) so the RS line is not left empty for a whole run
  if (!benchDaily?.size) {
    try {
      const { dailyHistory } = await import('../theme-cycle/server');
      const h: any = await dailyHistory(opts.market === 'US' ? '^GSPC' : '^NSEI', Math.floor(Date.now() / 1000) - 3 * 365 * 86_400);
      const d: string[] = h?.d || h?.dates || [], c: number[] = h?.c || h?.closes || [];
      if (d.length && c.length === d.length) benchDaily = benchDailyMap(d, c);
    } catch { /* RS line stays empty this run and is read again next run */ }
    if (!benchDaily?.size) opts.notes.push(`RS line: the ${opts.market === 'US' ? 'S&P 500' : 'Nifty 50'} daily closes could not be read this run — RS line left empty for the companies updated now`);
  }
  if (!bench?.size) opts.notes.push(`Stage Analysis: the ${opts.market === 'US' ? 'S&P 500' : 'Nifty 50'} history could not be read this run — Mansfield RS left empty for the companies updated now`);
  let trendBench = benchDaily;
  if (opts.market === 'IN' && opts.athEligible) {
    const history = await yahooDaily('^CRSLDX', 2 * 365);
    const index = 'j' in history ? barsFromYahoo(history.j) : null;
    trendBench = index ? benchDailyMap(index.bars.d, index.bars.c) : null;
    if (!trendBench?.size) opts.notes.push('Early Stage 2: Nifty 500 history unavailable this run');
  }
  let extendedReads = 0;
  let extendedMissing = 0;
  const histFrom = new Date(Date.now() - HISTORY_DAYS * DAYMS).toISOString().slice(0, 10);   // zzz1310d — tells a late listing from a cut history
  const t0 = Date.now();
  let i = 0, ok = 0, miss = 0, fails = 0, streak = 0, stopped = false;
  const worker = async () => {
    while (i < due.length && !stopped && Date.now() - t0 < opts.budgetMs) {
      const t = due[i++];
      const oldTech = store.get(t);
      const official = opts.listing?.(t) ?? oldTech?.ipoListed;
      const symbol = opts.symbolOf(t);
      const requested = ipoHistoryDays(opts.market, batchSession, HISTORY_DAYS, oldTech, official);
      const wide = requested > HISTORY_DAYS;
      const r = await yahooDaily(symbol, requested);
      if ('j' in r) {
        streak = 0;
        const meta = r.j?.chart?.result?.[0]?.meta;
        if (String(meta?.symbol ?? '').toUpperCase() !== symbol.toUpperCase() || meta?.dataGranularity !== '1d') { miss++; continue; }
        const got = barsFromYahoo(r.j);
        if (got) {
          const keptDay = opts.market === 'US' ? got.quoteBar ?? store.get(t)?.qb : undefined;
          got.bars = restoreQuoteBar(got.bars, keptDay);
          const merged = nseOf ? overlayNse(got.bars, nseOf(t)) : got.bars;
          const adj = opts.market === 'IN' ? adjustIndiaGapsDaily(merged) : null;   // zzz1336
          // Never feed an extended listing history into legacy period indicators.
          const all = adj ? adj.bars : merged;
          const bars = wide ? barsFromDate(all, addDays(histFrom, 1)) : all;
          if (!bars.d.length) { miss++; continue; }
          // zzz1003 — `market` + `now`: the daily scan reads completed sessions (the market clock confirms Yahoo's own `partial`)
          changed.add(t);
          const observedAt = new Date();
          const entry = techEntry(bars, got.firstTrade, got.partial, bench,
            { src: nseOf ? 'yahoo+nse-bhav' : 'yahoo', ex: got.exchange, market: opts.market, now: observedAt, ern: opts.ern?.(t) ?? null, histFrom });
          const session = lastCompletedSession(opts.market, observedAt);
          const verified = opts.usAnchor?.(t, got.firstTrade, all, oldTech?.ipoListed, r.j);
          const anchor = verified?.date ?? listingDate(opts.market, official, got.firstTrade, opts.ipoYear?.(t));
          const source = opts.ipoRecovery?.(t, all, anchor, r.j) ?? all;
          const ipoBars = opts.ipoSessions ? includeIpoSessions(source, t, opts.ipoSessions) : source;
          const checkpoint = ipoBars && opts.ipoCheckpoint?.(t, ipoBars, anchor);
          const ipo: IpoCache = !ipoBars || (got.partial && all.d[all.d.length - 1] <= session)
            ? { ipoCross: { session, state: 'incomplete', reason: !ipoBars ? 'basis' : 'latest' } }
            : recoverIpoCross(ipoBars, opts.market, session, anchor, checkpoint ? { ipoPrefix: checkpoint } : oldTech, wide, r.j);
          // A warm read inherits the upstream venue only if it actually
          // continued the verified accumulator for the same listing.
          if (opts.market === 'US' && anchor && (source !== all ||
              (ipo.ipoPrefix && oldTech?.ipoNasdaq && oldTech.ipoListed === anchor && !all.d.includes(anchor)))) {
            ipo.ipoNasdaq = true;
            if (ipo.ipoCross?.hit) ipo.ipoCross.hit.source = 'Nasdaq daily + Yahoo';
          }
          if (verified && ipo.ipoCross?.hit) {
            ipo.ipoCross.hit.anchorSource = verified.deal.startsWith('cik-') ? 'Stock Analysis IPO date' : 'Nasdaq IPO calendar';
            ipo.ipoCross.hit.anchorDeal = verified.deal;
          }
          let ath: RecordHigh | null = null;
          if (opts.athEligible?.(t) && entry.scan?.asOf === session) {
            const recentHigh = latestRecord(bars, session);
            if (coversListing(bars, got.firstTrade)) ath = recentHigh;
            else if (wide && coversListing(all, got.firstTrade)) ath = latestRecord(all, session);
            else if (recordIsFresh(recentHigh) && got.firstTrade != null && extendedReads < 60 && Date.now() - t0 < opts.budgetMs - 20_000) {
              const old = store.get(t)?.ath;
              const oldClose = old && bars.c[bars.d.indexOf(old.session)];
              // The older history remains on the same split basis if its previously verified close still matches.
              if (old && oldClose === old.close) ath = old.peak >= recentHigh.peak ? { ...recentHigh, peak: old.peak, date: old.date } : recentHigh;
              else {
                extendedReads++;
                const days = Math.ceil((observedAt.getTime() / 1000 - got.firstTrade) / 86_400) + 10;
                const history = await yahooDaily(opts.symbolOf(t), Math.max(HISTORY_DAYS, days));
                const complete = 'j' in history ? barsFromYahoo(history.j) : null;
                if (complete && coversListing(complete.bars, got.firstTrade)) {
                  const mergedFull = nseOf ? overlayNse(complete.bars, nseOf(t)) : complete.bars;
                  const full = opts.market === 'IN' ? adjustIndiaGapsDaily(mergedFull).bars : mergedFull;
                  ath = latestRecord(full, session);
                }
                if (!ath) extendedMissing++;
              }
            }
          }
          const jCurve = entry.scan?.asOf === session ? jCurvePrices(bars, opts.jCurveFiling?.(t), observedAt, opts.market) : null;
          const earlyEma = entry.scan?.asOf === session ? earlyEmaFields(bars, trendBench, opts.market, observedAt) : {};
          // zzz1501 — from the same ten years of bars: no extra download, under 1 ms a company
          const readable = entry.scan?.asOf === session && bars.d.length > MYB_RULES.years * 240;
          const myb = readable ? multiyearBase(bars, session) ?? 0 : undefined;
          const ma = maFigures(bars, session);
          // zzz1414 — two-year replay of Home's strong-close rule (completed sessions only; stamped only when the index was read)
          let sh: StrongHistory & SellHistory = {};
          if (benchDaily?.size) {
            const n = bars.d.filter((d) => d <= session).length;
            const doneBars = { d: bars.d.slice(0, n), o: bars.o.slice(0, n), h: bars.h.slice(0, n), l: bars.l.slice(0, n), c: bars.c.slice(0, n), v: bars.v.slice(0, n) };
            try { sh = strongHistory(doneBars, opts.market, benchDaily, bench); }
            catch { sh = { shV: STRONG_HISTORY_VERSION }; }
            // zzz1416 — the owner's sell rule replayed over the same bars
            try { sh = { ...sh, ...sellHistory(doneBars, opts.market, benchDaily) }; } catch { sh.sxV = SELL_HISTORY_VERSION; }
          }
          store.set(t, { ...entry, ipoAuditVersion: 1, ...ipo, ...sh, ...(keptDay && got.bars.d[got.bars.d.length - 1] <= addDays(keptDay[0], 7) ? { qb: keptDay } : {}), ...(opts.athEligible ? { trendsV: TREND_SCREENS_VERSION, ...(ath ? { ath } : {}), jCurve, earlyEma, ...(myb !== undefined ? { myb } : {}), ma } : {}), figV: TECH_FIGURES_VERSION, ...(adj ? { adjV: IN_ADJ_VERSION, adjD: wide ? adj.adjusted.filter(d => d > bars.d[0]) : adj.adjusted } : {}),
            // zzz1310e — RS line vs the index + past RS scores; version stamped only when the index was read (else re-read later)
            ...rsLineFigures(bars, benchDaily), ...(benchDaily?.size ? { rslV: RSL_VERSION } : {}) });   // price figures + chart patterns from the same bars
          ok++;
          await yieldToServer();   // zzz1343 — each company's read is heavy (figures + D/W/M patterns): let page requests in between
        } else miss++;
      } else if (r.status === 404) miss++;
      else { fails++; streak++; if (streak >= 25) stopped = true; await sleep(1000); }   // Yahoo is refusing this address: stop, keep the old figures
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 8 }, worker));
  if (ok || migrateAll) {
    const write = migrateAll ? Array.from(store.keys()) : Array.from(changed);
    const allOk = await saveTechRows(opts.market, write, store);
    if (migrateAll && allOk) await dbQuery(`DELETE FROM sec_frame_cache WHERE key = $1`, [key]).catch(() => null);
  }
  const left = Math.max(0, due.length - ok - miss - fails);
  opts.notes.push(`price figures (moving averages, RSI, ATR, performance…): ${ok} companies updated this run, ${store.size} known${left ? `, ${left} still to update (next run)` : ''}${miss ? `, ${miss} unknown to Yahoo` : ''}${fails ? ` · ${fails} reads refused${stopped ? ' — Yahoo paused the reads, the next run continues' : ''}${lastErr ? ` (${lastErr})` : ''}` : ''}`);
  // zzz993 (MC-02) — genuine readings only; short histories, bad data, scan failures and older versions are counted apart
  let scanned = 0, withPat = 0, short = 0, bad = 0, errs = 0, stale = 0, sw = 0, sm = 0, pw = 0, pm = 0, compat = 0;
  for (const v of store.values()) {
    // zzz1003 (PS-01) — a v5 entry keeps its daily reading during the changeover; its weekly / monthly readings are withheld
    const isCompat = v.patV != null && PATTERN_SCAN_DAILY_COMPAT.includes(v.patV);
    if (v.patV !== PATTERN_SCAN_VERSION && !isCompat) { stale++; continue; }
    if (isCompat) compat++;
    else {
      if (isScanned(v.scanW?.st)) { sw++; if (v.patW?.length) pw++; }
      if (isScanned(v.scanM?.st)) { sm++; if (v.patM?.length) pm++; }
    }
    const st = v.scan?.st;
    if (isScanned(st)) { scanned++; if (st === 'ready' && v.pat?.length) withPat++; }
    else if (st === 'insufficient-history') short++;
    else if (st === 'invalid-data') bad++;
    else if (st === 'error') errs++;
  }
  if (extendedReads) opts.notes.push(`All-Time High: ${extendedReads} full-history reads, ${extendedMissing} without verified listing coverage`);
  opts.notes.push(`chart patterns (Pine Screener, from the same daily bars): ${scanned} of ${store.size} companies scanned with the current pattern rules, ${withPat} show at least one pattern${short ? `, ${short} too little price history (< 30 sessions)` : ''}${bad ? `, ${bad} price data rejected` : ''}${errs ? `, ${errs} scans failed (price figures kept)` : ''}${stale ? ` — ${stale} read by an older scan version (patterns withheld until re-read with the prices)` : ''}${compat ? ` — ${compat} of the scanned were read by scan version ${PATTERN_SCAN_DAILY_COMPAT.join('/')}: their daily patterns are shown, their weekly / monthly patterns wait for the re-read` : ''}`);
  opts.notes.push(`weekly / monthly chart patterns (completed weeks / months of the same daily bars): ${sw} companies scanned weekly (${pw} with a pattern), ${sm} monthly (${pm} with a pattern) — about 10 years of daily history is read for the monthly scan (up to ${MONTHLY_HISTORY_REQ} monthly bars; at least 24 completed months needed — younger listings show "too little history" there, and a U base is read at its full 60-month length only with ~68 months of history); weekly scans read the last ~5 years`);
  { // zzz1414 — the replay of the strong-close rule over every company held, for Home
    const sum = strongSummary(opts.market, Array.from(store.values()), store.size, new Date().toISOString());
    if (sum) await (await import('@/lib/kv')).kvSet(STRONG_HISTORY_KV(opts.market), sum, 30 * 86_400).catch(() => null);
    if (sum) opts.notes.push(`strong-close test: ${sum.strong['20'].n} finished cases in two years from ${sum.read} of ${sum.companies} companies`);
  }
  // zzz1416 — the sell-rule record: at most every 3 hours (the interval resamples every case), sooner while companies are still being added
  { const done = Array.from(store.values()).filter((v) => v.sxV === SELL_HISTORY_VERSION).length, was = sellSummed.get(opts.market);
    if (done && (!was || Date.now() - was.at > 3 * 3_600_000 || done > was.read * 1.1)) {
      const sum = sellSummary(opts.market, Array.from(store.values()), store.size, new Date().toISOString());
      if (sum) { await yieldToServer(); sum.strong = strongJudge(Array.from(store.values())); sellSummed.set(opts.market, { at: Date.now(), read: done }); await (await import('@/lib/kv')).kvSet(SELL_HISTORY_KV(opts.market), sum, 30 * 86_400).catch(() => null); opts.notes.push(`sell-rule test: ${sum.h['20'].n} finished signals in two years from ${sum.read} of ${sum.companies} companies`); }
    } }
  opts.notes.push(setupCoverageNote(store));   // zzz1020
  opts.notes.push(accCoverageNote(store));   // zzz1046a
  { // zzz1310d — anchored VWAP coverage
    let ipo = 0, before = 0, ern = 0, est = 0;
    for (const v of store.values()) { if (v.avwapIpoSt === 'ipo') ipo++; else if (v.avwapIpoSt === 'before') before++; if (v.avwapErn != null) { ern++; if (v.avwapErnSrc === 'est') est++; } }
    opts.notes.push(`anchored VWAP: IPO VWAP for ${ipo} companies listed inside the ~10 years of prices held (${before} listed before the data starts — no IPO VWAP); Earnings VWAP for ${ern}${est ? ` (${est} anchored on an ESTIMATED results day — a gap on heavy volume, no results date known)` : ''}`);
  }
  return store;
}

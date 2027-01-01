import { isTradingDay } from '../exchange-calendar';
import { NSE_IPO_SPECIAL, previousIpoSession } from './ipo-cross';
import { earlierTrading } from './ipo-listing-review';
import type { ScreenMarket, ScreenRow } from './types';

/** All numbers in a row refer to one completed session. A missing line is
 * unavailable, never evidence that the listing is new. */
export type LevelRow = [ticker: string, close: number | null, ema200: number | null,
  ema50Fallback: number | null, ipoVwap: number | null];

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const day = (s: string) => Date.parse(s) / 86_400_000;
const asDate = (n: number | null | undefined) => positive(n) && Number.isInteger(n) && n < 100_000
  ? new Date(n * 86_400_000).toISOString().slice(0, 10) : '';
const agrees = (a: number, b: number) => Number(a.toPrecision(6)) === Number(b.toPrecision(6));
const validDay = (market: ScreenMarket, d: string) => !!d && asDate(day(d)) === d &&
  (isTradingDay(market, d) || (market === 'IN' && NSE_IPO_SPECIAL.some(x => x === d)));

export function matchLevel([, close, long, short, vwap]: LevelRow) {
  const above = (line: number | null) => positive(close) && positive(line) && close > line;
  const ema200 = above(long);
  const ema50 = long == null && above(short);
  const ipo = above(vwap);
  return { ema200, ema50, ipo, pass: ema200 || ema50 || ipo };
}

type Input = Pick<ScreenRow, 't' | 'sesC' | 'sesD' | 'scan' | 'scanPx' | 'scanAt' | 'scanLive' | 'scanM' |
  'pxConflict' | 'ema200' | 'ema50' | 'cc' | 'ipoCross' | 'ipoD' | 'avwapIpo' | 'avwapIpoD' | 'avwapIpoSt'>;

/** Snapshot-only. Price quotes can be live or lag the indicators, so never
 * compare row.px, the snapshot build time, or a quote timestamp to a level. */
export function completedLevels(rows: readonly Input[], market: ScreenMarket, session: string,
  nseListings?: Readonly<Record<string, string>>): LevelRow[] {
  const recent = new Map<string, number>();
  let d = session;
  // Include exceptional NSE sessions. An older listing with a truncated
  // local chart must not gain the shorter EMA by losing its older bars.
  for (let n = 1; n <= 200; n++) {
    recent.set(d, n);
    d = previousIpoSession(market, d);
  }
  const sessionDay = day(session);
  return rows.map((r): LevelRow => {
    const empty: LevelRow = [r.t, null, null, null, null];
    if (r.pxConflict) return empty;
    const sc = r.scan;
    const scanOk = sc?.asOf === session && sc.session === 'completed' && (!sc.tf || sc.tf === 'D') &&
      (sc.st === 'ready' || sc.st === 'no-pattern' || sc.st === 'insufficient-history') && !sc.rej;
    const sesClose = r.sesD === sessionDay && positive(r.sesC) ? r.sesC : null;
    const scanClose = scanOk && positive(sc.px) ? sc.px : null;
    if (sesClose && scanClose && !agrees(sesClose, scanClose)) return empty;
    const close = sesClose ?? scanClose;
    const finalBar = r.scanAt === session && !r.scanLive && !!close &&
      (!positive(r.scanPx) || agrees(r.scanPx, close));
    // The top-level studies include a live candle while the market is
    // open. Only cc holds the study recalculated without that candle.
    const live = !!r.scanAt && r.scanAt > session && r.scanLive?.asOf === r.scanAt &&
      validDay(market, r.scanAt) && previousIpoSession(market, r.scanAt) === session;
    const studies = finalBar ? r : live ? r.cc : undefined;
    const n = scanOk && sc.n && Number.isInteger(sc.n) ? sc.n : 0;
    const long = n >= 200 && positive(studies?.ema200) ? studies.ema200 : null;
    const result: LevelRow = [r.t, close, long, null, null];
    const verified = r.ipoCross;
    if (!verified || verified.session !== session || verified.state !== 'checked' || verified.reason) return result;
    if (verified.levelGap) return result;
    const {hit, latest} = verified;
    const anchor = hit?.anchor ?? latest?.anchor ?? asDate(r.avwapIpoD);
    if (!validDay(market, anchor) || anchor >= session ||
      (market === 'IN' && earlierTrading(r.t, anchor, r.ipoD))) return result;
    const tx = hit?.transition ?? latest?.transition;
    if (market === 'US' && tx && tx.kind !== 'control' && tx.date > anchor && tx.filed <= session) return result;

    // A verified reclaim contains the precise closing price and running
    // line, including during the next live session. It need not be recent
    // enough to be a winner for the independent above-level test.
    if (hit) {
      if (!positive(hit.lastClose) || !positive(hit.lastVwap) || hit.day > session || hit.day <= anchor ||
        !validDay(market, hit.day) || (hit.day === session && (hit.close !== hit.lastClose || hit.vwap !== hit.lastVwap)) ||
        (market === 'IN' ? !['NSE daily','Yahoo daily + NSE'].includes(hit.source)
          : !['Yahoo daily','Nasdaq daily + Yahoo'].includes(hit.source))) return result;
      if (close && !agrees(close, hit.lastClose)) return empty;
      result[1] = hit.lastClose;
      result[4] = hit.lastVwap;
    } else if (latest) {
      if (!positive(latest.close) || !positive(latest.vwap)) return result;
      if (close && !agrees(close, latest.close)) return empty;
      result[1] = latest.close;
      result[4] = latest.vwap;
    } else {
      // The generic chart accepts approximate starts. The level screen
      // requires an exact first-trade match AND an independent checked read.
      if (market === 'IN' && nseListings?.[r.t] !== anchor) return result;
      if (r.avwapIpoSt !== 'ipo' || r.ipoD !== r.avwapIpoD || r.scanM?.from !== anchor) return result;
      const expected = recent.get(anchor);
      const unverifiedSpecial = !expected && market === 'IN' &&
        NSE_IPO_SPECIAL.some(d => d > anchor && d <= session);
      if (finalBar && scanOk && positive(r.avwapIpo) && !unverifiedSpecial &&
        (!expected || n === expected)) result[4] = r.avwapIpo;
    }
    const age = recent.get(anchor);
    // Prefer a complete audited close series, including extraordinary
    // sessions. Missing even one session disqualifies a warm chart EMA.
    if (age && age >= 50 && age < 200 && n < 200 && studies?.ema200 == null) {
      const rebuilt = verified.shortEMA;
      if ((hit || latest) && rebuilt?.n === age && positive(rebuilt.ema50)) result[3] = rebuilt.ema50;
      else if (n === age && r.scanM?.from === anchor && !sc?.rep && positive(studies?.ema50)) result[3] = studies.ema50;
    }
    return result;
  });
}

export function levelCoverage(levels: readonly LevelRow[]) {
  const count = { total: levels.length, closes: 0, ema200: 0, ema50Fallback: 0, ipoVwap: 0, unavailable: 0 };
  for (const [,close,long,short,vwap] of levels) {
    if (positive(close)) count.closes++;
    if (positive(long)) count.ema200++;
    if (positive(short)) count.ema50Fallback++;
    if (positive(vwap)) count.ipoVwap++;
    if (!(positive(long) || positive(short) || positive(vwap))) count.unavailable++;
  }
  return count;
}

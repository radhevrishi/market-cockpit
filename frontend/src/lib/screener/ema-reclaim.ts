// Home EMA alerts. A partial candle can move a screen's displayed price, EMA and average
// turnover. Build the completed reading and the next session's inputs from closed bars only.
import { addDays, isTradingDay, marketDate, phaseAt, prevTradingDay, sessionCloseUtc } from '../exchange-calendar';
import { stageFromDaily, STAGE_RULES, weekKey, weeklyBars } from '../stage-analysis';
import { dailyClosingRange, passesStrongClose, strongStage, type StrongStage } from './strong-close';
import { emaOf, pxFull, recentBars, TECH_FIGURE_DAYS, type DailyBars } from './tech';
import type { ScreenMarket, ScreenRow } from './types';

export interface ReclaimQuote {
  price: number;
  dayHigh: number | null;
  dayLow: number | null;
  prevClose: number | null;
  volume: number | null;
  marketTime: number | null;
}

export interface ReclaimHit {
  t: string; n: string; stage: StrongStage; session: string;
  px: number; low: number; high: number; chg: number; dcr: number; adv: number; value: number;
  ema50: number; ema200: number; prior50: number; prior200: number; lines: (50 | 200)[];
}

type Reading = Omit<ReclaimHit, 't' | 'n'>;
// A checked non-hit is distinct from a missing/stale history. Keep identity on the snapshot row.
export interface ReclaimClose { session: string; hit?: Reading }
export interface ReclaimSeed {
  date: string; prev: number; ema50: number; ema200: number;
  sum49: number; turn19: number; sum29w: number; past30w: number; stage: number;
}
type Fields = Pick<ScreenRow, 'reclaimSeed' | 'reclaimClose'>;
const DAY = 86_400_000;
const pos = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
const sig = (x: number) => Number(x.toPrecision(6));
const iso = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x));
const sum = (a: number[], start: number, end: number) => {
  let total = 0;
  for (let i = start; i < end; i++) total += a[i];
  return total;
};

function seed(b: DailyBars, end: number, session: string, stage: number): ReclaimSeed | null {
  if (end < 200) return null;
  const c = b.c.slice(0, end);
  const ema50 = emaOf(c, 50), ema200 = emaOf(c, 200);
  if (!pos(ema50) || !pos(ema200)) return null;
  let turn19 = 0;
  for (let i = end - 19; i < end; i++) {
    if (!pos(b.v[i])) return null;
    turn19 += c[i] * b.v[i];
  }
  // Roll the weekly close forward on Monday (or after a holiday). Within a week the
  // new price replaces that week's most recent close instead of counting it twice.
  const from = Math.max(0, end - 260);
  const w = weeklyBars({ d: b.d.slice(from, end), c: c.slice(from) });
  const n = w.length - (w[w.length - 1]?.wk === weekKey(session) ? 1 : 0);
  const pastEnd = n + 1 - STAGE_RULES.slopeWeeks;
  if (pastEnd < 30) return null;
  const wc = w.map(x => x.c);
  return {
    date: b.d[end - 1], prev: c[end - 1], ema50, ema200, stage,
    sum49: sum(c, end - 49, end), turn19, sum29w: sum(wc, n - 29, n),
    past30w: sum(wc, pastEnd - 30, pastEnd) / 30,
  };
}

function validRange(px: number, high: number | null, low: number | null, volume: number | null): boolean {
  return pos(px) && pos(high) && pos(low) && pos(volume) && low <= px && px <= high;
}

function read(s: ReclaimSeed, market: ScreenMarket, session: string, px: number, high: number, low: number, volume: number): Reading | null {
  // At the day's low, EMA(low) is a weighted mean of low and the prior closing EMA.
  // Therefore low <= EMA(low) iff low <= prior EMA. Using the end-of-day EMA for
  // the touch would invent touches when a rally lifted the line above the low.
  const next = (prior: number, period: number) => prior + (px - prior) * 2 / (period + 1);
  const ema50 = next(s.ema50, 50), ema200 = next(s.ema200, 200);
  if (px <= ema200) return null;
  const lines: (50 | 200)[] = [];
  if (low <= s.ema50 && px > ema50) lines.push(50);
  if (low <= s.ema200) lines.push(200);
  if (!lines.length) return null;

  const range = dailyClosingRange(high, low, px, s.prev);
  if (range == null) return null;
  const unit = market === 'US' ? 1e6 : 1e7;
  const ma = (s.sum29w + px) / 30;
  // Same units and precision as strongCloseFigures, tvFigures and rowTvFields.
  const chg = sig((px / s.prev - 1) * 100), dcr = sig(range);
  const adv = Math.round(Math.round((s.turn19 + px * volume) / 20) / unit * 100) / 100;
  const screen = {
    sesChg: chg, dcr, sesC: Number(px.toPrecision(8)), 'adv$': adv, sma50: pxFull((s.sum49 + px) / 50), twSt: s.stage,
    ma30P: sig((px / ma - 1) * 100), ma30S: sig((ma / s.past30w - 1) * 100),
  } as ScreenRow;
  if (!passesStrongClose(screen, market)) return null;
  return { session, stage: strongStage(screen)!, px, low, high, chg, dcr, adv, value: sig(px * volume / unit),
    ema50, ema200, prior50: s.ema50, prior200: s.ema200, lines };
}

/** Input must end at a completed session, on one adjusted price basis. The snapshot
 * already has confirmed weekly stage. A history backfill may compute it at that close. */
export function reclaimFields(done: DailyBars, market: ScreenMarket, twSt?: number | null): Fields {
  const count = done.c.length;
  if (count < 200 || count !== done.d.length || !iso(done.d[count - 1])) return {};
  const b = recentBars(done, TECH_FIGURE_DAYS);
  const L = b.c.length - 1, date = b.d[L];
  if (L < 199 || !isTradingDay(market, date) || b.d[L - 1] !== prevTradingDay(market, date)) return {};
  for (let i = 0; i <= L; i++) {
    if (!pos(b.c[i]) || !iso(b.d[i]) || (i && b.d[i] <= b.d[i - 1])) return {};
  }
  const close = sessionCloseUtc(market, date);
  // A stale intraday print can remain in metadata after the bell. It cannot
  // establish the closing range or seed tomorrow's EMAs.
  if (close == null || (b.quoteTime?.date === date && !(b.quoteTime.ms >= close - 60_000))) return {};
  const stage = twSt === undefined ? stageFromDaily(b, null, { market, now: close + 60_000 })?.stage : twSt;
  if (stage == null || ![1, 2, 3, 4].includes(stage)) return {};
  const out: Fields = {};
  if (stage === 1 || stage === 2) {
    let next = addDays(date, 1);
    while (!isTradingDay(market, next)) next = addDays(next, 1);
    const live = seed(b, L + 1, next, stage);
    if (live) out.reclaimSeed = live;
  }
  if (L >= 200 && !b.missingRanges?.includes(date) && validRange(b.c[L], b.h[L], b.l[L], b.v[L])) {
    const prev = seed(b, L, date, stage);
    if (prev) {
      const hit = read(prev, market, date, b.c[L], b.h[L], b.l[L], b.v[L]);
      out.reclaimClose = hit ? { session: date, hit } : { session: date };
    }
  }
  return out;
}

export function canCheckCompleted(row: ScreenRow, market: ScreenMarket, session: string): boolean {
  const hit = row.reclaimClose?.hit;
  return !row.pxConflict && row.reclaimClose?.session === session && iso(session)
    && (!hit || (hit.session === session && pos(row.sesC) && Math.abs(row.sesC / hit.px - 1) <= 0.000001))
    && row.sesD === Date.parse(session) / DAY && isTradingDay(market, session);
}

export function completedReclaim(row: ScreenRow, market: ScreenMarket, session: string): ReclaimHit | null {
  const hit = row.reclaimClose?.hit;
  if (!hit || !canCheckCompleted(row, market, session)) return null;
  return { t: row.t, n: row.n, ...hit };
}

export function canCheckReclaim(row: ScreenRow, market: ScreenMarket, session: string): boolean {
  const s = row.reclaimSeed;
  return !!s && !row.pxConflict && (s.stage === 1 || s.stage === 2) && iso(session) && isTradingDay(market, session)
    && s.date === prevTradingDay(market, session) && row.sesD === Date.parse(s.date) / DAY
    && [s.prev, s.ema50, s.ema200, s.sum49, s.turn19, s.sum29w, s.past30w].every(pos)
    && pos(row.sesC) && Math.abs(row.sesC / s.prev - 1) <= 0.000001;
}

export function validReclaimQuote(row: ScreenRow, market: ScreenMarket, session: string, q: ReclaimQuote, now: Date): boolean {
  if (!canCheckReclaim(row, market, session) || !q || !pos(q.marketTime) || !pos(q.prevClose)
    || !validRange(q.price, q.dayHigh, q.dayLow, q.volume)
    || Math.abs(q.prevClose / row.reclaimSeed!.prev - 1) > 0.005
    || q.marketTime > now.getTime() + 60_000 || now.getTime() - q.marketTime > 20 * 60_000) return false;
  const trade = new Date(q.marketTime);
  return marketDate(market, now) === session && phaseAt(market, now) === 'regular'
    && marketDate(market, trade) === session && phaseAt(market, trade) === 'regular';
}

export function liveReclaim(row: ScreenRow, market: ScreenMarket, session: string, q: ReclaimQuote, now: Date): ReclaimHit | null {
  if (!validReclaimQuote(row, market, session, q, now)) return null;
  const hit = read(row.reclaimSeed!, market, session, q.price, q.dayHigh!, q.dayLow!, q.volume!);
  return hit ? { t: row.t, n: row.n, ...hit } : null;
}

import { atrSeries } from '../atr';
import { addDays, isTradingDay, lastCompletedSession, prevTradingDay } from '../exchange-calendar';
import { lastCompletedWeekKey, weekCloseMs } from '../completed-weeks';
import type { ScreenMarket } from './types';
import { weeklyBars } from '../stage-analysis';
import { pxFull, type DailyBars } from './tech';

export const J_CURVE_ID = 'j-curve';
export const J_CURVE_NAME = 'Potential J-Curve';
// zzz1403 — margin test is in percentage POINTS (a relative % rewarded 2.0% → 2.2% and failed 30% → 32.9%); a loss → profit
// quarter is the classic J-curve and now counts (jcTurn); names already up 3x in a year are late in the curve (owner: first stage only).
export const J_CURVE_RULES = { revenue: 20, income: 30, marginPp: 1, reaction: 5, weeks: 10, atrFactor: 2, maxPerf1Y: 200 } as const;
/** A results filing that screener.in lists counts for the quarter only when it comes this many days after the quarter end. */
export const J_CURVE_FILING_DAYS = 75;
export const J_CURVE_NOTE = 'Quarterly revenue +20% and profit +30% YoY (a quarter that turned a year-ago loss into a profit counts), with operating margin up at least 1 percentage point on the year-ago quarter (improving negative margins qualify). Price must be up at least 5% from the results filing-day close and at or above the weekly Volatility Stop (10-week ATR × 2), and not already up 3x in a year (late in the curve). The scan uses completed sessions.';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const positive = (n: unknown): n is number => finite(n) && n > 0;
const dayMs = 86_400_000;
const iso = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const growth = (current: number, prior: number) => pxFull(100 * (current - prior) / Math.abs(prior));

export interface JCurveQuarter {
  jcPeriod: number;
  jcFiling?: number;
  jcRevenue: number;
  jcIncome: number;
  jcMargin?: number;
  jcPriorMargin?: number;
  jcMarginGrowth?: number;
  /** percentage-point change of the operating margin vs the year-ago quarter */
  jcMarginPp?: number;
  /** 1 = the year-ago quarter was a loss and this quarter is a profit (profit growth measured against the size of that loss) */
  jcTurn?: number;
}

export function growthQuarter(period: unknown, sales: unknown, oldSales: unknown, income: unknown, oldIncome: unknown,
  margin?: unknown, oldMargin?: unknown): JCurveQuarter | undefined {
  if (!iso(period) || !positive(sales) || !positive(oldSales) || !finite(income) || !finite(oldIncome)) return undefined;
  const turn = oldIncome < 0 && income > 0;
  if (!(oldIncome > 0) && !turn) return undefined;   // a loss that is still a loss, or a zero base: no profit growth to read
  return { jcPeriod: Date.parse(period) / dayMs, jcRevenue: growth(sales, oldSales), jcIncome: growth(income, oldIncome),
    ...(turn ? { jcTurn: 1 } : {}),
    ...(finite(margin) && finite(oldMargin)
      ? { jcMargin: margin, jcPriorMargin: oldMargin, jcMarginPp: pxFull(margin - oldMargin),
        ...(oldMargin !== 0 ? { jcMarginGrowth: growth(margin, oldMargin) } : {}) } : {}) };
}

/** All growth legs come from the same dated US results filing. */
export function jCurveQuarter(row: Record<string, unknown>, today: string): JCurveQuarter | undefined {
  const { period_end: period, filing_date: filing } = row;
  if (!iso(period) || !iso(filing) || period >= filing || filing > today || filing < addDays(today, -100)) return undefined;
  const reported = row.opm_basis === 'reported';
  const quarter = growthQuarter(period, row.revenue_curr_musd, row.revenue_prev_musd, row.net_income_curr_musd, row.net_income_prev_musd,
    reported ? row.opm_pct : null, reported ? row.opm_prev_pct : null);
  return quarter && { ...quarter, jcFiling: Date.parse(filing) / dayMs };
}

export function linkIndiaQuarter(quarter: JCurveQuarter | undefined, filing: string | null | undefined, filedPeriod: string | undefined, today: string,
  pageFiling?: string | null) {
  if (!quarter) return quarter;
  if (iso(filing) && iso(filedPeriod) && Date.parse(filedPeriod) / dayMs === quarter.jcPeriod
    && filedPeriod < filing && filing <= today && filing >= addDays(today, -100)) return { ...quarter, jcFiling: Date.parse(filing) / dayMs };
  // zzz1403 — most India companies are never graded on Earnings Opportunities, so the J-Curve never saw their filing. The
  // screener.in page the quarter was read from also lists its latest results date: use it when it falls just after that quarter.
  if (iso(pageFiling) && pageFiling <= today && pageFiling >= addDays(today, -100)) {
    const days = Date.parse(pageFiling) / dayMs - quarter.jcPeriod;
    if (days > 0 && days <= J_CURVE_FILING_DAYS) return { ...quarter, jcFiling: Date.parse(pageFiling) / dayMs };
  }
  return quarter;
}

export interface JCurvePrices {
  filing: string;
  session: string;
  close: number;
  reaction: number;
  stop: number;
}

export function completeStockWeeks(bars: DailyBars, market: ScreenMarket, now: Date) {
  const session = lastCompletedSession(market, now);
  const completedWeek = lastCompletedWeekKey(session, market, now);
  if (!completedWeek) return null;
  const weeks = weeklyBars(bars).filter(w => w.wk <= completedWeek);
  const latest = weeks.at(-1);
  if (latest?.wk !== completedWeek || latest.last !== new Date(weekCloseMs(completedWeek, market)).toISOString().slice(0, 10)) return null;
  // A missing full exchange week or its final session invalidates the trailing state after that gap.
  let start = weeks.length - 1;
  while (start > 0 && addDays(weeks[start].wk, -7) === weeks[start - 1].wk
    && weeks[start - 1].last === new Date(weekCloseMs(weeks[start - 1].wk, market)).toISOString().slice(0, 10)) start--;
  return weeks.slice(start);
}

export function weeklyVolatilityStop(bars: DailyBars, now: Date, market: ScreenMarket = 'US'): number | null {
  const series = completeStockWeeks(bars, market, now);
  if (!series) return null;
  const closes = series.map(w => w.c);
  const atr = atrSeries(series.map(w => w.h), series.map(w => w.l), closes, J_CURVE_RULES.weeks);
  let stop: number | null = null;
  let long = true;
  let extreme = 0;
  for (let i = J_CURVE_RULES.weeks - 1; i < series.length; i++) {
    const close = closes[i];
    const distance = J_CURVE_RULES.atrFactor * atr[i];
    if (stop === null) {
      extreme = close;
      stop = close - distance;
      continue;
    }
    extreme = long ? Math.max(extreme, close) : Math.min(extreme, close);
    stop = long ? Math.max(stop, extreme - distance) : Math.min(stop, extreme + distance);
    const nextLong: boolean = close >= stop;
    if (nextLong !== long) {
      long = nextLong;
      extreme = close;
      stop = close + (long ? -distance : distance);
    }
  }
  return finite(stop) ? stop : null;
}

/** The first full session after a filing is the earliest eligible reaction. */
export function jCurvePrices(bars: DailyBars, filing: string | null | undefined, now: Date, market: ScreenMarket = 'US'): JCurvePrices | null {
  const session = lastCompletedSession(market, now);
  if (!iso(filing) || filing >= session || filing < addDays(session, -100)) return null;
  const reference = isTradingDay(market, filing) ? filing : prevTradingDay(market, filing);
  const base = bars.c[bars.d.indexOf(reference)];
  const close = bars.c[bars.d.indexOf(session)];
  if (!positive(base) || !positive(close)) return null;
  const stop = weeklyVolatilityStop(bars, now, market);
  return stop === null ? null : { filing, session, close, reaction: growth(close, base), stop };
}

export function jCurveSnapshotFields(quarter: JCurveQuarter | undefined, prices: JCurvePrices | null | undefined, currentSession: string, market: ScreenMarket = 'US') {
  if (!quarter) return {};
  if (!prices || Date.parse(prices.filing) / dayMs !== quarter.jcFiling || prices.session < prevTradingDay(market, currentSession) || prices.session > currentSession) return quarter;
  return { ...quarter, jcSession: Date.parse(prices.session) / dayMs, jcClose: prices.close, jcReaction: prices.reaction, jcStop: prices.stop };
}

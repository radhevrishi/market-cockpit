import { atrSeries } from '../atr';
import { addDays, isTradingDay, lastCompletedSession, prevTradingDay } from '../exchange-calendar';
import { lastCompletedWeekKey, weekCloseMs } from '../completed-weeks';
import type { ScreenMarket } from './types';
import { weeklyBars } from '../stage-analysis';
import { pxFull, type DailyBars } from './tech';

import { J_CURVE_ID } from './j-curve-id';
export { J_CURVE_ID };
export const J_CURVE_NAME = 'Potential J-Curve';
export const J_CURVE_RULES = { revenue: 20, income: 30, margin: 10, marginStep: 1, reaction: 5, weeks: 10, atrFactor: 2 } as const;
export const J_CURVE_NOTE = 'Quarterly revenue +20% and profit +30% YoY, with operating margin improving at least 10% relative to the prior-year margin and by at least 1 percentage point (so 1.0% to 1.1% does not count). Price must be up at least 5% from the results filing-day close and at or above the weekly Volatility Stop (10-week ATR × 2). The scan uses completed sessions. Improving negative operating margins qualify.';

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
  /** zzz1414 — the same improvement in percentage points */
  jcMarginStep?: number;
}

export function growthQuarter(period: unknown, sales: unknown, oldSales: unknown, income: unknown, oldIncome: unknown,
  margin?: unknown, oldMargin?: unknown): JCurveQuarter | undefined {
  if (!iso(period) || !positive(sales) || !positive(oldSales) || !positive(oldIncome) || !finite(income)) return undefined;
  return { jcPeriod: Date.parse(period) / dayMs, jcRevenue: growth(sales, oldSales), jcIncome: growth(income, oldIncome),
    ...(finite(margin) && finite(oldMargin) && oldMargin !== 0
      ? { jcMargin: margin, jcPriorMargin: oldMargin, jcMarginGrowth: growth(margin, oldMargin), jcMarginStep: pxFull(margin - oldMargin) } : {}) };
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

export function linkIndiaQuarter(quarter: JCurveQuarter | undefined, filing: string | null | undefined, filedPeriod: string | undefined, today: string) {
  if (!quarter || !iso(filing) || !iso(filedPeriod) || Date.parse(filedPeriod) / dayMs !== quarter.jcPeriod
    || filedPeriod >= filing || filing > today || filing < addDays(today, -100)) return quarter;
  return { ...quarter, jcFiling: Date.parse(filing) / dayMs };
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
  // zzz1500 — only real sessions: one bar on a closed day (NSE repeats the day before; a Sunday Muhurat hour) made its whole week look
  // broken, and with it every list that needs completed weeks (28 Dec 2026: 3 of 2,620 Indian companies left)
  const at = bars.d.flatMap((d, i) => (isTradingDay(market, d) ? [i] : []));
  const pick = <T,>(a: readonly T[]) => at.map(i => a[i]);
  const open = at.length === bars.d.length ? bars : { d: pick(bars.d), o: pick(bars.o), h: pick(bars.h), l: pick(bars.l), c: pick(bars.c), v: pick(bars.v) };
  const weeks = weeklyBars(open).filter(w => w.wk <= completedWeek);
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

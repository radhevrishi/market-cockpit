import { addDays, lastCompletedSession, prevTradingDay } from '../exchange-calendar';
import { completeStockWeeks, J_CURVE_ID, J_CURVE_NAME } from './j-curve';
import { emaOf, pxFull, type DailyBars } from './tech';
import type { ScreenMarket, ScreenRow } from './types';

export const ATH_ID = 'all-time-high';
export const ATH_NAME = 'All-Time High';
export const EARLY_EMA_ID = 'early-stage2-ema';
export const EARLY_EMA_NAME = 'Early Stage 2 · 30W EMA';
export const TREND_SCREENS_VERSION = 2;   // zzz1403 — etCross + India J-Curve filings from screener.in: re-read once
export const TREND_SCREENS = [
  { id: J_CURVE_ID, name: J_CURVE_NAME },
  { id: ATH_ID, name: ATH_NAME },
  { id: EARLY_EMA_ID, name: EARLY_EMA_NAME },
] as const;
export type TrendScreen = (typeof TREND_SCREENS)[number]['id'];
export const trendScreenId = (id: TrendScreen, market: ScreenMarket) => market.toLowerCase() + '-' + id;
export const trendScreenFor = (id: string, market: ScreenMarket) => TREND_SCREENS.find(screen => trendScreenId(screen.id, market) === id)?.id;
export const trendCap = (market: ScreenMarket, early = false) => (market === 'IN' ? 1000 : 110) / (early ? 2 : 1);
export const trendSortKey = (id: TrendScreen) => id === J_CURVE_ID ? 'jcReaction' : id === ATH_ID ? 'athDays' : 'etGap';
export const trendEvidenceKeys = (id: TrendScreen) => id === J_CURVE_ID
  ? ['jcRevenue', 'jcIncome', 'jcTurn', 'jcMargin', 'jcPriorMargin', 'jcMarginPp', 'jcMarginGrowth', 'jcReaction', 'jcStop', 'perf1Y', 'jcFiling', 'jcSession'] as const
  : id === ATH_ID ? ['athPrice', 'athDate', 'athDays', 'athGap', 'athSession'] as const
    : ['jcRevenue', 'jcIncome', 'roceFY', 'etDebtEquity', 'etGap', 'etEma30', 'etEma40', 'etCross', 'etRs26', 'etSession'] as const;
export const ATH_RULES = { maxDays: 30, maxFromHigh: 5 } as const;
// zzz1403 — maxCrossWeeks: "early" = the 30-week EMA crossed above the 40-week EMA within ~6 months (a pullback to the 30-week
// EMA in an uptrend that is years old passed before).
export const EARLY_EMA_RULES = { revenue: 15, income: 20, roce: 12, debtEquity: 1.2, maxAboveEma: 5, relativeWeeks: 26, maxCrossWeeks: 26 } as const;

/** Weeks since the fast EMA last crossed above the slow one (0 = this week); null when it is not above or never crossed in the history. */
export function weeksSinceCross(closes: readonly number[], fast: number, slow: number): number | null {
  if (closes.length < slow) return null;
  const k1 = 2 / (fast + 1), k2 = 2 / (slow + 1);
  let f = 0, s = 0;
  for (let i = 0; i < slow; i++) { s += closes[i]; if (i < fast) f += closes[i]; }
  f /= fast; s /= slow;
  for (let i = fast; i < slow; i++) f = closes[i] * k1 + f * (1 - k1);
  // same seeding as emaOf: both series are comparable from the slow EMA's first value on
  let wasBelow = f < s;
  let cross: number | null = null;
  for (let i = slow; i < closes.length; i++) {
    f = closes[i] * k1 + f * (1 - k1);
    s = closes[i] * k2 + s * (1 - k2);
    const above = f >= s;
    if (above && wasBelow) cross = i;
    if (!above) cross = null;
    wasBelow = !above;
  }
  if (!(f >= s) || cross === null) return null;
  return closes.length - 1 - cross;
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const dayMs = 86_400_000;

export interface RecordHigh { date: string; peak: number; session: string; close: number }

/** Retain the first date of an equal high so a retest cannot renew the signal. */
export function latestRecord(bars: DailyBars, session: string): RecordHigh | null {
  const i = bars.d.lastIndexOf(session);
  if (i < 0 || !positive(bars.c[i])) return null;
  let peak = 0;
  let date = '';
  for (let k = 0; k <= i; k++) {
    if (positive(bars.h[k]) && bars.h[k] > peak) {
      peak = bars.h[k];
      date = bars.d[k];
    }
  }
  return peak > 0 ? { peak, date, session, close: bars.c[i] } : null;
}

export function recordIsFresh(high: RecordHigh | null): high is RecordHigh {
  return !!high && high.date >= addDays(high.session, -ATH_RULES.maxDays)
    && high.close >= high.peak * (1 - ATH_RULES.maxFromHigh / 100);
}

export function coversListing(bars: DailyBars, firstTrade: number | null): boolean {
  if (!positive(firstTrade) || !bars.d.length) return false;
  const listed = new Date(firstTrade * 1000).toISOString().slice(0, 10);
  return bars.d[0] <= addDays(listed, 3) && bars.d[0] >= addDays(listed, -3);
}

export function recordFields(high: RecordHigh | null) {
  if (!high) return {};
  return { athPrice: high.peak, athDate: Date.parse(high.date) / dayMs, athSession: Date.parse(high.session) / dayMs,
    athDays: (Date.parse(high.session) - Date.parse(high.date)) / dayMs, athGap: pxFull(100 * (high.peak - high.close) / high.peak) };
}

export function earlyEmaFields(bars: DailyBars, benchmark: ReadonlyMap<string, number> | null, market: ScreenMarket, now: Date): Partial<Pick<ScreenRow, 'etEma30' | 'etEma40' | 'etGap' | 'etRs26' | 'etSession' | 'etCross'>> {
  const weeks = completeStockWeeks(bars, market, now);
  const latest = weeks?.at(-1);
  const start = weeks?.at(-1 - EARLY_EMA_RULES.relativeWeeks);
  if (!weeks || weeks.length < 40 || !latest?.last || !start?.last) return {};
  const session = lastCompletedSession(market, now);
  const close = bars.c[bars.d.lastIndexOf(session)];
  if (!positive(close)) return {};
  const closes = weeks.map(w => w.c);
  const etEma30 = emaOf(closes, 30) as number;
  const etEma40 = emaOf(closes, 40) as number;
  const etCross = weeksSinceCross(closes, 30, 40);
  const b1 = benchmark?.get(latest.last);
  const b0 = benchmark?.get(start.last);
  return { etEma30, etEma40, etGap: pxFull(100 * (close - etEma30) / etEma30), etSession: Date.parse(session) / dayMs,
    ...(etCross !== null ? { etCross } : {}),
    ...(positive(b1) && positive(b0) ? { etRs26: pxFull(100 * ((latest.c / start.c) / (b1 / b0) - 1)) } : {}) };
}

export function trendSnapshotFields(tech: { ath?: RecordHigh; earlyEma?: ReturnType<typeof earlyEmaFields> } | undefined, session: string, market: ScreenMarket) {
  const cutoff = prevTradingDay(market, session);
  const ath = tech?.ath && tech.ath.session >= cutoff && tech.ath.session <= session ? recordFields(tech.ath) : {};
  const early = tech?.earlyEma;
  return { ...ath, ...(early?.etSession != null && early.etSession >= Date.parse(cutoff) / dayMs && early.etSession <= Date.parse(session) / dayMs ? early : {}) };
}

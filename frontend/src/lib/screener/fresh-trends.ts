import { addDays, lastCompletedSession, prevTradingDay } from '../exchange-calendar';
import { completeStockWeeks, J_CURVE_ID, J_CURVE_NAME } from './j-curve';
import { emaOf, pxFull, type DailyBars } from './tech';
import type { ScreenMarket, ScreenRow } from './types';
import { MULTIYEAR_BASE_ID, MULTIYEAR_BASE_NAME, mybRowFields, type MultiyearBase } from './multiyear-base';
import { maRowFields, MA_SCREEN_ID, MA_SCREEN_NAME, type MaFigures } from './ma-screen';

export const ATH_ID = 'all-time-high';
export const ATH_NAME = 'All-Time High';
export const EARLY_EMA_ID = 'early-stage2-ema';
export const EARLY_EMA_NAME = 'Early Stage 2 · 30W EMA';
export const TREND_SCREENS_VERSION = 2;   // zzz1501: + multi-year base, 20-day average and relative volume of the last full session
export const TREND_SCREENS = [
  { id: J_CURVE_ID, name: J_CURVE_NAME },
  { id: ATH_ID, name: ATH_NAME },
  { id: EARLY_EMA_ID, name: EARLY_EMA_NAME },
  { id: MULTIYEAR_BASE_ID, name: MULTIYEAR_BASE_NAME },
  { id: MA_SCREEN_ID, name: MA_SCREEN_NAME },
] as const;
export type TrendScreen = (typeof TREND_SCREENS)[number]['id'];
export const trendScreenId = (id: TrendScreen, market: ScreenMarket) => market.toLowerCase() + '-' + id;
export const trendScreenFor = (id: string, market: ScreenMarket) => TREND_SCREENS.find(screen => trendScreenId(screen.id, market) === id)?.id;
export const trendCap = (market: ScreenMarket, early = false) => (market === 'IN' ? 1000 : 110) / (early ? 2 : 1);
export const trendSortKey = (id: TrendScreen) => id === J_CURVE_ID ? 'jcReaction' : id === ATH_ID ? 'athDays' : id === MULTIYEAR_BASE_ID ? 'mybS' : id === MA_SCREEN_ID ? 'rsR' : 'etGap';
/** -1 = the highest figure first */
export const trendSortDir = (id: TrendScreen): 1 | -1 => (id === J_CURVE_ID || id === MULTIYEAR_BASE_ID || id === MA_SCREEN_ID ? -1 : 1);
export const trendEvidenceKeys = (id: TrendScreen) => id === J_CURVE_ID
  ? ['jcRevenue', 'jcIncome', 'jcMargin', 'jcPriorMargin', 'jcMarginGrowth', 'jcMarginStep', 'jcReaction', 'jcStop', 'jcFiling', 'jcSession'] as const
  : id === ATH_ID ? ['athPrice', 'athDate', 'athDays', 'athGap', 'athSession'] as const
  : id === MULTIYEAR_BASE_ID ? ['mybS', 'mybSt', 'mybTf', 'mybY', 'mybC', 'mybG', 'mybDp', 'mybN', 'mybBv', 'rsR', 'rvS'] as const
  : id === MA_SCREEN_ID ? ['maG20', 'maG200', 'rsiM', 'yrP', 'rsR', 'rvS'] as const
    : ['jcRevenue', 'jcIncome', 'roceFY', 'etDebtEquity', 'etGap', 'etEma30', 'etEma40', 'etRs26', 'etSession'] as const;
export const ATH_RULES = { maxDays: 30, maxFromHigh: 5 } as const;
export const EARLY_EMA_RULES = { revenue: 15, income: 20, roce: 12, debtEquity: 1.2, maxAboveEma: 5, relativeWeeks: 26 } as const;

/** zzz1500 — how many companies that should have the price reading of a list really have it. An empty list is only an answer when they do.
 *  J-Curve: companies with a dated result; Early Stage 2, Multiyear Breakout and the MA screen: companies with a 200-day average. All-Time High holds fresh highs only: no figure. */
export function trendInputs(rows: readonly ScreenRow[], id: TrendScreen): { have: number; of: number; ok: boolean } | null {
  if (id === ATH_ID) return null;
  const [need, got] = id === J_CURVE_ID ? ['jcFiling', 'jcStop'] as const
    : id === MULTIYEAR_BASE_ID ? ['sma200', 'mybTf'] as const   // 0 = read, no base; absent = not read yet, or under three years of prices
    : id === MA_SCREEN_ID ? ['sma200', 'rvS'] as const
      : ['sma200', 'etSession'] as const;
  const has = (r: ScreenRow, k: keyof ScreenRow) => typeof r[k] === 'number' && Number.isFinite(r[k] as number);
  const due = rows.filter(r => has(r, need));
  const have = due.filter(r => has(r, got)).length;
  return { have, of: due.length, ok: due.length > 0 && have >= due.length * 0.5 };
}
/** The sentence under an empty list: a fault in the data, or really no company. null = nothing to say. */
export function emptyTrendText(rows: readonly ScreenRow[], id: TrendScreen): string | null {
  const x = trendInputs(rows, id);
  if (!x || !rows.length) return null;
  const n = (v: number) => v.toLocaleString('en-US');
  return x.ok ? `The prices behind this list are complete (${n(x.have)} of ${n(x.of)} companies). No company passes every rule today.`
    : `This list is empty or short because price readings are missing (${n(x.have)} of ${n(x.of)} companies have them), not because of its rules. They are read again at the next rebuilds.`;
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

export function earlyEmaFields(bars: DailyBars, benchmark: ReadonlyMap<string, number> | null, market: ScreenMarket, now: Date): Partial<Pick<ScreenRow, 'etEma30' | 'etEma40' | 'etGap' | 'etRs26' | 'etSession'>> {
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
  const b1 = benchmark?.get(latest.last);
  const b0 = benchmark?.get(start.last);
  return { etEma30, etEma40, etGap: pxFull(100 * (close - etEma30) / etEma30), etSession: Date.parse(session) / dayMs,
    ...(positive(b1) && positive(b0) ? { etRs26: pxFull(100 * ((latest.c / start.c) / (b1 / b0) - 1)) } : {}) };
}

type TrendTech = { ath?: RecordHigh; earlyEma?: ReturnType<typeof earlyEmaFields>; myb?: MultiyearBase | 0; ma?: MaFigures | null; sma200?: number | null; perfYTD?: number | null; perf1Y?: number | null };
export function trendSnapshotFields(tech: TrendTech | undefined, session: string, market: ScreenMarket, px?: number | null, fund = false) {
  const cutoff = prevTradingDay(market, session);
  const ath = tech?.ath && tech.ath.session >= cutoff && tech.ath.session <= session ? recordFields(tech.ath) : {};
  const early = tech?.earlyEma;
  // zzz1501 — 0 = read, no multi-year base (a known "no"); absent = too little history or not read yet
  const m = tech?.myb, myb = m === 0 || (m && fund) ? { mybTf: 0 } : m && m.at >= cutoff && m.at <= session ? mybRowFields(m) : {};
  return { ...ath, ...myb, ...maRowFields(tech, session, cutoff, px), ...(early?.etSession != null && early.etSession >= Date.parse(cutoff) / dayMs && early.etSession <= Date.parse(session) / dayMs ? early : {}) };
}

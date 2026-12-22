import { addDays, isTradingDay, lastCompletedSession } from '../exchange-calendar';
import type { ScreenMarket, ScreenRow } from '../screener/types';
import { smaOf, weekStart, type DailyBars } from '../screener/tech';

export const IBD_LEADERS_ID = 'ibd-50';
export const IBD_LEADERS_NAME = 'IBD-style 50';
export const IBD_LEADERS_MAX = 50;
export const IBD_METHODOLOGY = 'https://www.capforceetf.com/hubfs/Regulatory_Documents/FFTY/Index-Construction.pdf';
export const IBD_OFFICIAL = 'https://research.investors.com/stock-lists/ibd-50/';
export const IBD_LIMITS = { price: 10, dailyMillions: 15, rs: 90, composite: 90 } as const;

export const INDIA_IBD_LIMITS = { price: 100, dailyCrores: 20 } as const;
const exchanges = { US: new Set(['NASDAQ', 'NYSE', 'AMEX', 'NYSE AMERICAN']), IN: new Set(['NSE', 'BSE']) };
export const ibdMarketRules = (market: ScreenMarket) => market === 'IN'
  ? { listing: 'India Screener universe (NSE listings, including cross-listings)', price: INDIA_IBD_LIMITS.price, volume: INDIA_IBD_LIMITS.dailyCrores, priceText: '₹100', volumeText: '₹20 Cr' }
  : { listing: 'NYSE, Nasdaq or NYSE American', price: IBD_LIMITS.price, volume: IBD_LIMITS.dailyMillions, priceText: '$10', volumeText: '$15M' };
const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const positive = (x: unknown): x is number => fin(x) && x > 0;


export function weekLastSession(date: string, market: ScreenMarket = 'US'): string {
  let end = addDays(weekStart(date), 4);
  while (!isTradingDay(market, end)) end = addDays(end, -1);
  return end;
}

export function tenWeekAverage(bars: Pick<DailyBars, 'd' | 'c'>, now: Date, market: ScreenMarket = 'US'): number | null {
  const close = lastCompletedSession(market, now);
  const completedWeek = weekLastSession(close, market);
  const cutoff = completedWeek <= close ? completedWeek : weekLastSession(addDays(close, -7), market);
  const oldest = addDays(cutoff, -70);
  const closes = new Map<string, { date: string; close: number }>();
  for (let i = bars.d.length - 1; i >= 0; i--) {
    const date = bars.d[i];
    if (date > cutoff) continue;
    if (date < oldest) break;
    const week = weekStart(date);
    if (!closes.has(week) && positive(bars.c[i])) closes.set(week, { date, close: bars.c[i] });
  }
  const ends = Array.from({ length: 10 }, (_, i) => weekLastSession(addDays(cutoff, -i * 7), market));
  const values = ends.map(end => {
    const bar = closes.get(weekStart(end));
    return bar?.date === end ? bar.close : null;
  });
  return values.every(positive) ? smaOf(values, 10) : null;
}

const getIndustry = (row: ScreenRow) => row.ind || row.sec || '';
const ratios = [
  (r: ScreenRow) => r.epsQYoY, (r: ScreenRow) => r.epsTTMYoY,
  (r: ScreenRow) => r.revQYoY, (r: ScreenRow) => r.revTTMYoY,
  (r: ScreenRow) => r.opmTTM, (r: ScreenRow) => r.roeTTM ?? r.roeFY,
  (r: ScreenRow) => r.udv,
];
function percentile(values: Array<[string, number]>): Map<string, number> {
  const ordered = values.sort((a, b) => a[1] - b[1]);
  const out = new Map<string, number>();
  for (let i = 0, j = 0; i < ordered.length; i = j) {
    for (j = i + 1; j < ordered.length && ordered[j][1] === ordered[i][1]; j++) { /* equal values share a percentile */ }
    const p = ordered.length > 1 ? 1 + 98 * ((i + j - 1) / 2) / (ordered.length - 1) : 50;
    for (let k = i; k < j; k++) out.set(ordered[k][0], p);
  }
  return out;
}
const mean = (parts: Array<number | undefined>, missing = 50) => {
  const known = parts.filter(fin);
  return known.length ? known.reduce((sum, p) => sum + p, 0) / known.length : missing;
};
/** The row's last COMPLETED close. A row read during trading (`cc`) has today's live price in scanPx / scanAt; its completed
 *  close and date are on the daily scan (scan.px / scan.asOf). `finishedOnly` leaves such rows out: their RS includes the live bar. */
function completedClose(r: ScreenRow, finishedOnly: boolean): { date: string; px: number } | null {
  const scan = r.scan;
  if (scan?.session !== 'completed' || !scan.asOf) return null;
  if (r.cc) return !finishedOnly && positive(scan.px) ? { date: scan.asOf, px: scan.px } : null;
  return scan.asOf === r.scanAt && positive(r.scanPx) ? { date: scan.asOf, px: r.scanPx } : null;
}
/** The newest session that at least half of the dated rows have reached. While a build is replacing prices, the first few
 *  companies of a new session must not empty the list for everyone else. */
function commonSession(dates: string[]): string | null {
  const counts = new Map<string, number>();
  for (const date of dates) counts.set(date, (counts.get(date) ?? 0) + 1);
  let reached = 0;
  for (const [date, n] of [...counts].sort((a, b) => b[0].localeCompare(a[0]))) {
    reached += n;
    if (reached * 2 >= dates.length) return date;
  }
  return null;
}
const idOf = (t: string) => t.toUpperCase();

export interface IbdCandidate {
  ticker: string;
  rank: number | null;
  rs: number | null;
  composite: number | null;
  reason: string;
  proxy: boolean;
}
export type IbdWeekly = { session: string; leaders: IbdCandidate[] };
export interface IbdRanking {
  session: string | null;
  leaders: IbdCandidate[];
  byTicker: Map<string, IbdCandidate>;
  evaluated: number;
  weeklyRead: number;
  live: number;   // ranked companies whose row was read during trading
}

export function rankIbdLeaders(rows: readonly ScreenRow[], now: Date, market: ScreenMarket = 'US', finishedOnly = false): IbdRanking {
  const last = lastCompletedSession(market, now);
  const rules = ibdMarketRules(market);
  const closes = new Map<ScreenRow, { date: string; px: number }>();
  for (const row of rows) {
    const close = completedClose(row, finishedOnly);
    if (close && close.date <= last) closes.set(row, close);
  }
  const session = commonSession([...closes.values()].map(close => close.date));
  const byTicker = new Map<string, IbdCandidate>();
  const listed = new Map<string, ScreenRow>();
  const reasons = new Map<string, string>();
  for (const row of rows) {
    const ticker = idOf(row.t);
    if (listed.has(ticker) || reasons.has(ticker)) continue;
    const reason = !row.exch?.some(e => exchanges[market].has(e.toUpperCase())) ? 'Outside listed exchange universe'
      : !row.q ? 'Quarterly filing data unavailable'
      : !session || closes.get(row)?.date !== session || row.pxConflict ? 'Comparable close unavailable'
      : closes.get(row)!.px < rules.price ? `Close below ${rules.priceText} or unavailable`
      : !fin(row['adv$']) || row['adv$'] < rules.volume ? `Less than ${rules.volumeText} average daily traded or unavailable` : null;
    if (reason) reasons.set(ticker, reason);
    else listed.set(ticker, row);
  }
  const peers = [...listed.values()];
  const percentiles = ratios.map(get => percentile(peers.flatMap(r => {
    const value = get(r);
    return fin(value) ? [[idOf(r.t), value] as [string, number]] : [];
  })));
  const industries = new Map<string, number[]>();
  for (const row of peers) {
    const key = getIndustry(row);
    if (!key || !fin(row.rsR)) continue;
    const strengths = industries.get(key) ?? [];
    strengths.push(row.rsR);
    industries.set(key, strengths);
  }
  const groupRanks = percentile([...industries].flatMap(([key, values]) => {
    if (values.length < 5) return [];
    values.sort((a, b) => a - b);
    return [[key, (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2]];
  }));
  const rawScores: Array<[string, number]> = [];
  for (const [ticker, row] of listed) {
    if (!fin(row.rsR) || row.rsR < 1 || row.rsR > 99) continue;
    // Market Cockpit factors. Missing EPS loses strength, and can't turn into a growth score.
    const eps = mean(percentiles.slice(0, 2).map(p => p.get(ticker)), 25);
    const fundamentals = mean(percentiles.slice(2, 6).map(p => p.get(ticker)), 25);
    const demand = percentiles[6].get(ticker) ?? 50;
    const group = groupRanks.get(getIndustry(row)) ?? 50;
    rawScores.push([ticker, .50 * row.rsR + .25 * eps + .15 * fundamentals + .05 * demand + .05 * group]);
  }
  const scores = percentile(rawScores);
  const ready: IbdCandidate[] = [];
  for (const row of rows) {
    const ticker = idOf(row.t);
    if (byTicker.has(ticker)) continue;
    const rs = fin(row.rsR) ? row.rsR : null;
    const score = scores.get(ticker);
    const composite = fin(score) ? Math.min(99, Math.max(1, Math.floor(score + 1e-8))) : null;
    const exactTrend = positive(row.sma10W);
    const trend = exactTrend ? row.sma10W : market === 'US' ? row.sma50 : null;
    const reason = reasons.get(ticker) ?? (!positive(trend) ? 'Weekly trend unavailable'
      : closes.get(row)!.px <= trend ? 'Close below the trend requirement'
      : rs == null || rs < IBD_LIMITS.rs ? 'Portal RS below 90 or unavailable'
      : composite == null || composite < IBD_LIMITS.composite ? 'Portal composite below 90 or unavailable' : '');
    const candidate = { ticker, rank: null, rs, composite, reason, proxy: !exactTrend && positive(trend) };
    byTicker.set(ticker, candidate);
    if (!reason) ready.push(candidate);
  }
  ready.sort((a, b) => scores.get(b.ticker)! - scores.get(a.ticker)! || b.rs! - a.rs! || a.ticker.localeCompare(b.ticker));
  const leaders = ready.slice(0, IBD_LEADERS_MAX).map((row, i) => ({ ...row, rank: i + 1, reason: 'Ranked' }));
  for (const row of ready.slice(IBD_LEADERS_MAX)) row.reason = 'Qualified outside the top 50';
  for (const row of leaders) byTicker.set(row.ticker, row);
  return { session, leaders, byTicker, evaluated: peers.length, weeklyRead: peers.filter(row => positive(row.sma10W)).length, live: peers.filter(row => row.cc).length };
}

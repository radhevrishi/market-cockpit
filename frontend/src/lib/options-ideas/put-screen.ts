import type { PBar } from '../chart-patterns';
import { lastCompletedSession } from '../exchange-calendar';
import { barMs } from './backtest';
import { bs, putExpiryProbability, type Chain, type Mkt } from './options';

export const PUT_SETUPS = {
  gap: 'Unfilled downside gap',
  breakout: 'Failed 20-session breakout',
  flag: 'Bear flag breakdown',
  reclaim: 'Failed 50-day reclaim',
} as const;
export type PutSetup = keyof typeof PUT_SETUPS;
type Signal = { id: PutSetup; trigger: number; stop: number; attempt?: number };
export type PutCandidate = Signal & {
  market: Mkt; ticker: string; name: string | null; asOf: string;
  price: number; support: number | null; roomR: number | null;
  nextEarnings: string | null; lot: number | null; monthlyWeak: boolean | null;
  contract?: PutContract | null; chainChecked?: boolean;
};
export type PutContract = { expiry: string; strike: number; ask: number; bid: number; spreadPct: number;
  breakEven: number; maxLoss: number; probability: number; oi: number; checkedAt: string; source: string; spot: number };
type Totals = { n: number; wins: number; sumR: number };
type StudyWindow = { all: Totals; recent: Totals; fiveDayMatched: Totals; priorHighCover: Totals };
export type PutStudy = Record<PutSetup, StudyWindow> & { reclaimAttempts: Partial<Record<number, StudyWindow>> };
export type DatedPutSignal = Pick<PutCandidate, 'ticker' | 'asOf'>;
export type PutScreen = {
  builtAt: string; expected: string; recentFrom: string;
  covered: number; universe: number; rows: PutCandidate[]; study: PutStudy; recentSignals?: DatedPutSignal[];
};

const zero = (): Totals => ({ n: 0, wins: 0, sumR: 0 });
const emptyWindow = (): StudyWindow => ({ all: zero(), recent: zero(), fiveDayMatched: zero(), priorHighCover: zero() });
export const emptyPutStudy = (): PutStudy => ({
  gap: emptyWindow(), breakout: emptyWindow(), flag: emptyWindow(), reclaim: emptyWindow(), reclaimAttempts: {},
});
export function putStudyFor(row: PutCandidate, study: PutStudy): StudyWindow {
  return row.attempt ? study.reclaimAttempts[row.attempt] ?? emptyWindow() : study[row.id];
}
export const putDate = (bar: PBar) => new Date(barMs(bar.t)).toISOString().slice(0, 10);

function signalsAt(b: readonly PBar[], i: number): Signal[] {
  const x = b[i], prev = b[i - 1];
  const out: Signal[] = [];
  if (x.h < prev.l && prev.v > 0 && x.v >= 2 * prev.v) out.push({ id: 'gap', trigger: prev.l, stop: x.h });
  for (let j = i - 1; j >= i - 3; j--) {
    const level = Math.max(...b.slice(j - 20, j).map(q => q.h));
    if (b[j].c <= level || x.c >= level || b.slice(j + 1, i).some(q => q.c < level)) continue;
    out.push({ id: 'breakout', trigger: level, stop: Math.max(...b.slice(j, i + 1).map(q => q.h)) });
    break;
  }
  for (let j = i - 1; j >= i - 5; j--) {
    const [a, r1, r2, r3] = b.slice(j - 3, j + 1);
    if (a.c > b[j - 8].c * .9 || !(a.c < r1.c && r1.c < r2.c && r2.c < r3.c)
      || !(r1.v > r2.v && r2.v > r3.v && r3.v > 0)) continue;
    const floor = Math.min(r1.l, r2.l, r3.l);
    if (x.c >= floor || b.slice(j + 1, i).some(q => q.c < floor)) continue;
    out.push({ id: 'flag', trigger: floor, stop: Math.max(r1.h, r2.h, r3.h, x.h) });
    break;
  }
  return out;
}

function supportBelow(bars: readonly PBar[], i: number) {
  const lows: number[] = [];
  for (let j = Math.max(2, i - 60); j < i - 2; j++) {
    const low = bars[j].l;
    if (low >= bars[i].c) continue;
    if ([j - 2, j - 1, j + 1, j + 2].every(k => bars[k].l > low)) lows.push(low);
  }
  return lows.length ? Math.max(...lows) : null;
}

function completedMonthWeakness(bars: readonly PBar[], expected: string): boolean | null {
  const availableMonths = new Map<string, number>();
  for (const bar of bars.slice(-100)) {
    const month = putDate(bar).slice(0, 7);
    if (month < expected.slice(0, 7)) availableMonths.set(month, bar.c);
  }
  const [a, b, last] = [...availableMonths.values()].slice(-3);
  return last == null ? null : last < a && last < b;
}

function evaluate(bars: readonly PBar[], i: number, signal: Signal, support: number | null) {
  const fill = bars[i + 1].o;
  if (support == null || fill >= signal.trigger || fill >= signal.stop || fill <= support || (fill - support) / (signal.stop - fill) < 2) return null;
  const exitBars = bars.slice(i + 1, i + 6);
  const stopped = exitBars.find(b => b.h >= signal.stop);
  const exit = stopped ? Math.max(signal.stop, stopped.o) : exitBars[4].c;
  return (fill - exit - .002 * fill) / (signal.stop - fill);
}

function alternateCover(bars: readonly PBar[], i: number, stop: number) {
  if (i + 20 >= bars.length) return null;
  const fill = bars[i + 1].o;
  let exit = bars[i + 20].c;
  for (let j = i + 1; j <= i + 20; j++) {
    if (bars[j].h >= stop) { exit = Math.max(stop, bars[j].o); break; }
    if (j < i + 20 && bars[j].c > bars[j - 1].h) { exit = bars[j + 1].o; break; }
  }
  return (fill - exit - .002 * fill) / (stop - fill);
}

function addOutcome(total: Totals, r: number) {
  total.n++;
  total.wins += Number(r > 0);
  total.sumR += r;
}

/** Fixed-rule price replay and latest candidates from the same completed session history. */
export function scanPutSetups(bars: readonly PBar[], market: Mkt, ticker: string, name: string | null,
  expected: string, recentFrom: string, signalsFrom?: string): { rows: PutCandidate[]; study: PutStudy; recentSignals: DatedPutSignal[] } {
  const study = emptyPutStudy();
  const rows: PutCandidate[] = [];
  const recentSignals: DatedPutSignal[] = [];
  if (bars.length < 51) return { rows, study, recentSignals };
  const latestComplete = putDate(bars[bars.length - 1]) === expected;
  let average = bars.slice(0, 50).reduce((sum, b) => sum + b.c, 0) / 50;
  let wasAbove = bars[49].c >= average;
  let episode = -1, attempt = 0, reclaimAt = -1, reclaimHigh = 0, nextTest = 0, nextComparison = 0;
  for (let i = 50; i < bars.length; i++) {
    const x = bars[i], prev = bars[i - 1];
    average += (x.c - bars[i - 50].c) / 50;
    const above = x.c >= average;
    const signals = signalsAt(bars, i);
    if (episode >= 0 && i - episode >= 40) { episode = -1; reclaimAt = -1; }
    if (!above && wasAbove) {
      if (episode >= 0 && reclaimAt >= 0 && i - reclaimAt < 5) {
        signals.push({ id: 'reclaim', trigger: average, stop: Math.max(reclaimHigh, x.h), attempt });
        reclaimAt = -1;
      } else {
        episode = i; attempt = 0; reclaimAt = -1;
      }
    } else if (above && episode >= 0) {
      if (!wasAbove) { attempt++; reclaimAt = i; reclaimHigh = x.h; }
      else reclaimHigh = Math.max(reclaimHigh, x.h);
      if (i - reclaimAt >= 4) { episode = -1; reclaimAt = -1; }
    }
    wasAbove = above;
    if (!signals.length) continue;
    if (market === 'US') {
      const dollars = bars.slice(i - 20, i).map(b => b.c * b.v).sort((a, b) => a - b);
      if (prev.c <= 10 || (dollars[9] + dollars[10]) / 2 <= 20_000_000) continue;
    }
    const support = supportBelow(bars, i);
    const asOf = putDate(x);
    if (signalsFrom && asOf >= signalsFrom && asOf <= expected && signals.some(signal => signal.stop > x.c)) {
      recentSignals.push({ ticker, asOf });
    }
    for (const signal of signals) {
      if (signal.stop <= x.c) continue;
      const roomR = support == null ? null : (x.c - support) / (signal.stop - x.c);
      if (latestComplete && i === bars.length - 1) rows.push({ ...signal, market, ticker, name, asOf: expected, price: x.c,
        support, roomR, nextEarnings: null, lot: null, monthlyWeak: completedMonthWeakness(bars, expected) });
      if (i < nextTest || i + 5 >= bars.length || roomR == null || roomR < 2) continue;
      const r = evaluate(bars, i, signal, support);
      if (r == null) continue;
      const windows = [study[signal.id]];
      if (signal.attempt) windows.push(study.reclaimAttempts[signal.attempt] ??= emptyWindow());
      const alternate = i >= nextComparison ? alternateCover(bars, i, signal.stop) : null;
      for (const window of windows) {
        addOutcome(window.all, r);
        if (putDate(x) >= recentFrom) addOutcome(window.recent, r);
        if (alternate != null) {
          addOutcome(window.fiveDayMatched, r);
          addOutcome(window.priorHighCover, alternate);
        }
      }
      if (alternate != null) nextComparison = i + 21;
      nextTest = i + 6; // one overlapping setup per ticker, in guide order
    }
  }
  return { rows, study, recentSignals };
}

export function mergePutStudy(totals: PutStudy, other: PutStudy) {
  const merge = (a: StudyWindow, b: StudyWindow) => {
    for (const period of ['all', 'recent', 'fiveDayMatched', 'priorHighCover'] as const) {
      a[period].n += b[period].n;
      a[period].wins += b[period].wins;
      a[period].sumR += b[period].sumR;
    }
  };
  for (const id of Object.keys(PUT_SETUPS) as PutSetup[]) merge(totals[id], other[id]);
  for (const [attempt, window] of Object.entries(other.reclaimAttempts)) {
    if (window) merge(totals.reclaimAttempts[Number(attempt)] ??= emptyWindow(), window);
  }
}

export function putSetupBlock(row: PutCandidate, study: PutStudy): string | null {
  if (row.roomR == null || row.roomR < 2) return 'Less than 2R to confirmed support';
  const { recent, all } = putStudyFor(row, study);
  if (recent.n < 30) return 'Fewer than 30 recent replay trades';
  if (recent.sumR <= 0 || all.sumR <= 0) return 'Stock replay lost money after costs';
  if (row.market === 'IN' && !row.lot) return 'NSE lot size unavailable';
  return null;
}

export function putBlock(row: PutCandidate, study: PutStudy): string | null {
  const setup = putSetupBlock(row, study);
  if (setup) return setup;
  if (!row.chainChecked) return 'Contract quote pending';
  if (!row.contract) return 'No put passes the quote, price and earnings checks';
  if (row.nextEarnings && row.nextEarnings <= row.contract.expiry) return 'Known earnings before expiry';
  return null;
}

/** One listed long put, using the ask to calculate expiry breakeven. */
export function pickGuidePut(row: PutCandidate, chain: Chain, now: Date): PutContract | null {
  if (row.support == null || (row.market === 'IN' && !row.lot)) return null;
  const { spot, spotAt, asOf } = chain;
  if (spot == null || spotAt == null || !asOf || !Number.isFinite(spot) || !Number.isFinite(spotAt)
    || spot >= row.trigger || spot >= row.stop || (spot - row.support) / (row.stop - spot) < 2) return null;
  const quoteAt = Date.parse(asOf);
  const maxAge = 24 * 3_600_000;
  if (!Number.isFinite(quoteAt) || quoteAt > now.getTime() || spotAt > now.getTime()
    || now.getTime() - Math.min(quoteAt, spotAt) > maxAge) return null;
  const checkedAt = new Date(Math.min(quoteAt, spotAt)).toISOString();
  const r = row.market === 'US' ? .04 : .065;
  const multiplier = row.market === 'US' ? 100 : row.lot!;
  const candidates: Array<{ contract: PutContract; rank: number }> = [];
  for (const expiry of chain.expiries) {
    const days = (Date.parse(expiry + 'T20:00:00Z') - now.getTime()) / 86_400_000;
    if (days < 29 || days > 90) continue;
    if (row.nextEarnings && row.nextEarnings <= expiry) continue;
    const years = days / 365.25;
    for (const q of chain.byExpiry[expiry]?.puts ?? []) {
      const { bid, ask, oi, iv, strike } = q;
      if (bid == null || ask == null || oi == null || iv == null || ![bid, ask, oi, strike, iv].every(Number.isFinite)
        || bid <= 0 || ask < bid || oi < 50 || iv <= 0 || iv > 5) continue;
      const spreadPct = 200 * (ask - bid) / (ask + bid);
      const breakEven = strike - ask;
      if (spreadPct > 12 || breakEven <= row.support) continue;
      const delta = Math.abs(bs(spot, strike, years, r, iv, false).delta);
      if (delta < .35 || delta > .75) continue;
      const probability = putExpiryProbability(spot, breakEven, years, r, iv);
      candidates.push({ contract: { strike, expiry, ask, bid, spreadPct, breakEven, probability, oi,
        maxLoss: ask * multiplier, spot, checkedAt, source: chain.source }, rank: Math.abs(delta - .55) + spreadPct / 100 + Math.abs(days - 45) / 500 });
    }
  }
  return candidates.sort((a, b) => a.rank - b.rank)[0]?.contract ?? null;
}

export function putScreenFresh(screen: PutScreen, market: Mkt, now: Date) {
  return screen.expected === lastCompletedSession(market, now);
}

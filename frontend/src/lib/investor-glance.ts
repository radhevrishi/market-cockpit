import { ema, type Bar } from './chart-math';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const positive = (n: unknown): n is number => finite(n) && n > 0;
const spread = (price: number, level: number) => (price / level - 1) * 100;

/** Most recent plotted price vs the previous 20 whole candles. Never let
 * today's high move its own reference. The current candle can be partial.
 * Weekly/monthly frames are measured in their own bars, never called days. */
export function barDecision(bars: readonly Bar[]) {
  if (bars.length < 21) return null;
  const slice = bars.slice(-21),
    last = slice[20],
    prior = slice.slice(0, 20);
  if (
    !positive(last.c) ||
    slice.some((b, i) => !finite(b.t) || (i > 0 && b.t <= slice[i - 1].t)) ||
    prior.some((b) => !positive(b.l) || !positive(b.h) || !positive(b.c) || b.h < b.c || b.l > b.c)
  )
    return null;
  const high = Math.max(...prior.map((b) => b.h)),
    low = Math.min(...prior.map((b) => b.l));
  const position = last.c > high ? 'Above' : last.c < low ? 'Below' : 'Inside';
  const pivot = last.c > high ? high : last.c < low ? low : last.c - low < high - last.c ? low : high;
  const average =
    bars.length >= 200 && bars.every((b) => positive(b.c))
      ? ema(
          bars.map((b) => b.c),
          200,
        )[bars.length - 1]
      : null;
  return {
    position,
    high,
    low,
    pivot,
    edge: pivot === high ? 'high' : 'low',
    gap: spread(last.c, pivot),
    vs200: positive(average) ? spread(last.c, average) : null,
  };
}

export type WatchMove = {
  ticker: string;
  market?: string;
  marketAmbiguous?: boolean;
  price: number | null;
  staleEOD?: boolean | null;
  changePercent: number | null;
  pct200?: number | null;
  reviewPct?: number | null;
};

/** Compute leader and drag only in the on-screen set. Ambiguous symbols,
 * stale quotes and unpriced entries are not flat moves. Use percentages to
 * avoid ranking rupee values against dollars. Never change row order. */
export function watchMoves<T extends WatchMove>(rows: readonly T[]) {
  let leader: T | undefined,
    drag: T | undefined,
    changed: T | undefined,
    above = 0,
    measured = 0,
    movers = 0,
    priced = 0;
  for (const row of rows) {
    if (!positive(row.price) || row.staleEOD || row.marketAmbiguous || !row.market) continue;
    priced++;
    if (finite(row.pct200)) {
      measured++;
      if (row.pct200 > 0) above++;
    }
    if (finite(row.reviewPct) && Math.abs(row.reviewPct) > Math.abs(changed?.reviewPct ?? 0)) changed = row;
    if (!finite(row.changePercent)) continue;
    movers++;
    if (row.changePercent > (leader?.changePercent ?? 0)) leader = row;
    if (row.changePercent < (drag?.changePercent ?? 0)) drag = row;
  }
  return { leader, drag, changed, above, measured, movers, priced };
}

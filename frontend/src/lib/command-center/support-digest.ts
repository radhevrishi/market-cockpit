import { lastCompletedSession } from '../exchange-calendar';
import type { ScreenMarket, ScreenRow, ScreenSnapshot } from '../screener/types';
import { symbolKey, trend } from '../transformation-rank';
import { lensMatches, supportEvidence } from './research-lenses';
import { trendGate, type CcCtx } from './screens';

export interface SupportMatch {
  ticker: string;
  name: string;
  price: number;
  average: number;
  gapPct: number;
  score: number;
}
export interface SupportDigest {
  market: ScreenMarket;
  session: string;
  /** Distinct symbols with a current close, before applying setup or optional filters. */
  fresh: number;
  total: number;
  fifty: SupportMatch[];
  twoHundred: SupportMatch[];
}
type Options = { smallMid?: boolean; liquidOnly?: boolean; emaOnly?: boolean };

function current(r: ScreenRow, session: string) {
  // scanAt dates the moving averages. Nasdaq quotes can lack pxAt. When
  // quoted separately, a newer price must never revive an older average.
  return r.scanAt === session && (!r.pxAt || r.pxAt === session)
    && !r.cc && !r.pxLive && !r.scanLive && !r.pxConflict
    && r.scan?.session !== 'provisional' && (!r.scan?.asOf || r.scan.asOf === session)
    && r.px != null && Number.isFinite(r.px) && r.px > 0;
}

/** Full-market support lenses after the close. Ignore browser-local narrowing
 * unless requested explicitly. No separate EMA bounce or Stage 2 requirement.
 * The caller supplies the target exchange date, independently of the snapshot. */
export function supportDigest(
  snapshot: Pick<ScreenSnapshot, 'market' | 'builtAt' | 'rows'>,
  session: string,
  options: Options = {},
): SupportDigest {
  const { market, builtAt, rows } = snapshot;
  const now = new Date(builtAt);
  const ctx: CcCtx = {
    market, now, sessionDone: 1,
    smallMid: options.smallMid ?? false, liquidOnly: options.liquidOnly ?? false,
  };
  const usable = Number.isFinite(now.getTime()) && lastCompletedSession(market, now) === session;
  const universe = new Set<string>();
  const bySymbol = new Map<string, { is50: boolean; item: SupportMatch } | null>();
  for (const r of rows) {
    const ticker = symbolKey(r?.t);
    if (!ticker) continue;
    universe.add(ticker);
    if (!usable || !current(r, session)) continue;
    const support = supportEvidence(r);
    let match: { is50: boolean; item: SupportMatch } | null = null;
    const is50 = support?.setup === 'AT_50';
    if (support?.pivotD != null && lensMatches(r, is50 ? 'support:50' : 'support:200', ctx)
      && trendGate(r) !== 'stretched' && (!options.emaOnly || trend(r.px, r.ema200) === 'above')) {
      const item = {
        ticker, name: r.n || ticker, price: r.px!, average: (is50 ? r.sma50 : r.sma200)!,
        gapPct: support.pivotD, score: support.setupScore,
      };
      // Each ticker belongs to exactly one lens. A duplicate with contradictory
      // evidence is withheld from both, irrespective of snapshot row order.
      const prev = bySymbol.get(ticker);
      if (prev === undefined || (prev && prev.is50 === is50 && prev.item.price === item.price
        && prev.item.average === item.average && prev.item.score === item.score)) match = { is50, item };
    }
    bySymbol.set(ticker, match);
  }

  const digest: SupportDigest = { market, session, fresh: bySymbol.size, total: universe.size, fifty: [], twoHundred: [] };
  for (const match of bySymbol.values()) {
    if (!match) continue;
    (match.is50 ? digest.fifty : digest.twoHundred).push(match.item);
  }
  for (const list of [digest.fifty, digest.twoHundred]) list.sort((a, b) => b.score - a.score);
  return digest;
}

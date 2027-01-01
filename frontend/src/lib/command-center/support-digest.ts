import { lastCompletedSession } from '../exchange-calendar';
import type { Decision } from '../decisions';
import type { ScreenMarket, ScreenRow, ScreenSnapshot } from '../screener/types';
import { symbolKey, trend } from '../transformation-rank';
import { chartRecord } from './decision-record';
import { currentSupportClose, lensMatches, supportEvidence, SUPPORT_LENSES } from './research-lenses';
import { reviewMatches, reviewId, type ReviewMap } from './review';
import { aboveBothEMA, salesPass } from './sales-growth';
import { DEFAULT_LAYOUT, DEFAULT_SUPPORT, trendGate, type CcCtx, type SupportFilters } from './screens';

export interface SupportMatch {
  ticker: string;
  name: string;
  price: number;
  average: number;
  gapPct: number;
  score: number;
}
export interface SupportScope extends SupportFilters { smallMid:boolean; liquidOnly:boolean }
export interface SupportOptions extends Partial<SupportScope> {
  decisions?:Record<string,Decision>;
  reviews?:ReviewMap;
}
export interface SupportDigest {
  market: ScreenMarket;
  session: string;
  fresh: number;
  total: number;
  scope: SupportScope;
  unique: number;
  correction?: boolean;
  fifty: SupportMatch[];
  twoHundred: SupportMatch[];
}

/** Command Center at the close. Apply saved filters and the default active
 * review list. Searches, temporary table selections and sort order stay local. */
export function supportDigest(
  snapshot: Pick<ScreenSnapshot, 'market' | 'builtAt' | 'rows'>,
  session: string,
  options: SupportOptions = {},
): SupportDigest {
  const { market, builtAt, rows } = snapshot;
  const now = new Date(builtAt);
  const scope: SupportScope = {
    smallMid: options.smallMid ?? DEFAULT_LAYOUT.smallMid, liquidOnly: options.liquidOnly ?? DEFAULT_LAYOUT.liquidOnly,
    above200: options.above200 ?? DEFAULT_SUPPORT.above200, bothEMA: options.bothEMA ?? DEFAULT_SUPPORT.bothEMA,
    salesOnly: options.salesOnly ?? DEFAULT_SUPPORT.salesOnly,
  };
  const ctx: CcCtx = {market, now, sessionDone:1, smallMid:scope.smallMid, liquidOnly:scope.liquidOnly};
  const usable = Number.isFinite(now.getTime()) && lastCompletedSession(market, now) === session;
  const universe = new Set<string>();
  type Pair = [SupportMatch | null, SupportMatch | null];
  const bySymbol = new Map<string, Pair | null>();
  for (const r of rows) {
    const ticker = symbolKey(r?.t);
    if (!ticker) continue;
    universe.add(ticker);
    if (!usable || !currentSupportClose(r, session)) continue;
    const pair: Pair = [null,null];
    if (trendGate(r) !== 'stretched'
        && (!scope.above200 || trend(r.px,r.ema200)==='above')
        && (!scope.bothEMA || aboveBothEMA(r))
        && (!scope.salesOnly || salesPass(r.revQYoY))
        && reviewMatches('active',chartRecord(options.decisions ?? {},market,ticker,options.reviews?.[reviewId(market,ticker)]).status)) {
      for (const {id} of SUPPORT_LENSES) {
        if (!lensMatches(r,id,ctx)) continue;
        const support = supportEvidence(r,id);
        if (support?.pivotD == null) continue;
        const is50 = id === 'support:50';
        pair[is50 ? 0 : 1] = {
          ticker, name:r.n || ticker, price:r.px!, average:(is50 ? r.sma50 : r.sma200)!,
          gapPct:support.pivotD, score:support.setupScore,
        };
      }
    }
    // Withhold conflicting listings, including contradictions on just one line.
    const prev = bySymbol.get(ticker);
    const conflict = prev === null || prev?.some((x,i) => x?.price !== pair[i]?.price
      || x?.average !== pair[i]?.average || x?.score !== pair[i]?.score);
    bySymbol.set(ticker, conflict ? null : pair);
  }
  const digest: SupportDigest = {market,session,scope,fresh:bySymbol.size,total:universe.size,unique:0,fifty:[],twoHundred:[]};
  for (const pair of bySymbol.values()) {
    if (!pair || (!pair[0] && !pair[1])) continue;
    digest.unique++;
    if (pair[0]) digest.fifty.push(pair[0]);
    if (pair[1]) digest.twoHundred.push(pair[1]);
  }
  for (const list of [digest.fifty, digest.twoHundred]) list.sort((a,b)=>b.score-a.score);
  return digest;
}

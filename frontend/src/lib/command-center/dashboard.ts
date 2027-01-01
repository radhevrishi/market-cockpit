import type { MarketPayload } from '../market-leadership/server';
import type { ReviewMap } from './review';
import type { ScreenRow } from '../screener/types';
import { normalizeDecisionSymbol } from '../decisions';
import { lastCompletedSession, marketDate } from '../exchange-calendar';

type Market = 'IN' | 'US';
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const percent = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
export const dated = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
export function dashboardMarket(
  j: (Partial<MarketPayload> & { ok?: boolean }) | null,
  market: Market,
  now = new Date(),
) {
  if (j?.ok !== true || j.market !== market || !dated(j.builtAt) || !dated(j.snapshotAt)) return null;
  const last = lastCompletedSession(market, now),
    today = marketDate(market, now);
  const date = marketDate(market, new Date(j.snapshotAt));
  if (date < last || date > today || marketDate(market, new Date(j.builtAt)) < last) return null;
  const b = j.breadth,
    d = j.bench?.dist;
  const benches = (Array.isArray(j.benches) ? j.benches : []).filter(
    (x) =>
      typeof x?.name === 'string' && positive(x.close) && dated(x.last) && x.last >= last && x.last <= today,
  );
  const valid = b && Number.isInteger(b.n) && b.n > 0 && percent(b.a50) && percent(b.a200);
  return {
    label: valid && benches.length && typeof j.regime?.label === 'string' ? j.regime.label : null,
    breadth: valid ? b : null,
    at: j.snapshotAt,
    computed: j.builtAt,
    benches,
    distribution:
      d?.volumeOk && Number.isInteger(d.count) && d.count >= 0 && j.bench?.last === last ? d.count : null,
  };
}

export function holdingTrends(
  symbols: string,
  rows: ReadonlyMap<string, Pick<ScreenRow, 'px' | 'ema200' | 'scanPx' | 'scanAt' | 'pxAt' | 'pxConflict'>>,
  session: string,
) {
  const names = [...new Set(symbols.split(',').filter(Boolean))];
  const weak: string[] = [];
  let known = 0;
  for (const t of names) {
    const row = rows.get(normalizeDecisionSymbol(t));
    if (!row || row.pxConflict || row.scanAt !== session || !positive(row.ema200)) continue;
    // Moving averages are computed from the chart series. Use the same bar.
    const close = row.scanPx ?? (row.pxAt === session ? row.px : null);
    if (!positive(close)) continue;
    known++;
    if (close <= row.ema200) weak.push(t);
  }
  return { names, known, weak };
}

export function dueReviews(m: Market, reviews: ReviewMap, today: string) {
  return Object.entries(reviews)
    .flatMap(([id, r]) =>
      id.startsWith(m + ':') && r.check && dated(r.check.next) && r.check.next <= today
        ? [{ ticker: id.slice(3), ...r.check }]
        : [],
    )
    .sort((a, b) => a.next.localeCompare(b.next) || a.ticker.localeCompare(b.ticker));
}

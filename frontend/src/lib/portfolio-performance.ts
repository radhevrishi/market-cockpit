import { prevTradingDay } from './exchange-calendar';
import { holdingKey } from './portfolio-health';
import { dayMs, isoDay, xirr } from './tradebook/core';
import type { TradebookAnalytics } from './tradebook/server';

export const BOOK_INDICES = ['Nifty 50', 'Nifty 500'] as const;
type Mark = { t: number; c: number };
type Lot = { t: number; cost: number; indices: (number | null)[] };
type Position = { symbol: string; qty: number; cost: number; value: number; lots: Lot[] };
type Snapshot = Pick<
  TradebookAnalytics,
  'holdings' | 'priceDate' | 'builtAt' | 'unmatchedIsins' | 'openLots'
>;
export type ComparisonData = {
  checked: string;
  date: string | null;
  builtAt: string | null;
  positions: Position[];
  daily: ({ from: string; to: string; returnPct: number } | null)[];
};

function repeated(keys: string[]) {
  const seen = new Set<string>(),
    duplicates = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return duplicates;
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const close = (a: number, b: number, epsilon: number) => Math.abs(a - b) <= epsilon;
const valid = (date: string) => Number.isFinite(dayMs(date)) && isoDay(dayMs(date)) === date;
const pct = (x: number | null) => (x === null || !Number.isFinite(x) ? null : x * 100);

/** Match open FIFO lots to the saved valuation only. Never infer purchase dates
 * from the date a symbol was added to a watchlist or imported into the book. */
export function comparisonData(snapshot: Snapshot | null, series: Mark[][], checked: string): ComparisonData {
  const marks = BOOK_INDICES.map(
    (_, i) =>
      new Map((series[i] ?? []).filter((p) => positive(p.c) && Number.isFinite(p.t)).map((p) => [p.t, p.c])),
  );
  const daily = marks.map((data) => {
    const [last, first] = [...data.keys()].sort((a, b) => b - a);
    if (!first || !last || isoDay(first) !== prevTradingDay('IN', isoDay(last))) return null;
    return {
      from: isoDay(first),
      to: isoDay(last),
      returnPct: 100 * (data.get(last)! / data.get(first)! - 1),
    };
  });
  const result: ComparisonData = { date: null, builtAt: null, positions: [], checked, daily };
  if (!snapshot?.priceDate || !valid(snapshot.priceDate) || !snapshot.openLots?.length) return result;
  result.date = snapshot.priceDate;
  result.builtAt = snapshot.builtAt;
  const end = dayMs(result.date);
  const groups = new Map<string, NonNullable<Snapshot['openLots']>>();
  for (const lot of snapshot.openLots) {
    const symbol = holdingKey(lot.symbol);
    const group = groups.get(symbol) ?? [];
    group.push(lot);
    groups.set(symbol, group);
  }
  const duplicates = repeated(snapshot.holdings.map((h) => holdingKey(h.symbol)));
  for (const h of snapshot.holdings) {
    const symbol = holdingKey(h.symbol),
      group = groups.get(symbol);
    if (
      !group ||
      duplicates.has(symbol) ||
      snapshot.unmatchedIsins.includes(h.isin) ||
      !positive(h.qty) ||
      !positive(h.cost) ||
      !positive(h.value)
    )
      continue;
    if (group.some((l) => !positive(l.qty) || !positive(l.px) || !valid(l.date) || dayMs(l.date) > end))
      continue;
    if (
      !close(
        group.reduce((s, l) => s + l.qty, 0),
        h.qty,
        1e-6,
      ) ||
      !close(
        group.reduce((s, l) => s + l.qty * l.px, 0),
        h.cost,
        0.01,
      )
    )
      continue;
    // Aggregate executions on the same day. The comparison only needs
    // dates and totals, not the individual executions or order identifiers.
    const outlays = new Map<number, number>();
    for (const lot of group) {
      const t = dayMs(lot.date);
      outlays.set(t, (outlays.get(t) ?? 0) + lot.qty * lot.px);
    }
    result.positions.push({
      symbol,
      qty: h.qty,
      cost: h.cost,
      value: h.value,
      lots: Array.from(outlays, ([t, cost]) => {
        // Exact NSE closes only. No interpolation or nearest-session fallback.
        const indices = marks.map((m) => (m.has(t) && m.has(end) ? (cost * m.get(end)!) / m.get(t)! : null));
        return { t, cost, indices };
      }),
    });
  }
  return result;
}

type Holding = { symbol: string; quantity: number; entryPrice: number };
export function openReturns(data: ComparisonData | undefined, holdings: Holding[]) {
  const returns = new Map<string, number>(),
    matched: Position[] = [];
  const positions = new Map(data?.positions?.map((p) => [p.symbol, p]));
  const duplicates = repeated(holdings.map((h) => holdingKey(h.symbol))),
    end = dayMs(data?.date ?? '');
  function rate(lots: Lot[], value: number) {
    if (!positive(value) || !lots.some((l) => end - l.t >= 30 * 86400000)) return null;
    return pct(xirr([...lots.map((l) => ({ t: l.t, amt: -l.cost })), { t: end, amt: value }]));
  }
  for (const h of holdings) {
    const key = holdingKey(h.symbol),
      p = positions.get(key);
    if (
      !p ||
      duplicates.has(key) ||
      !positive(h.entryPrice) ||
      !positive(h.quantity) ||
      !close(h.quantity, p.qty, 1e-6) ||
      !close(h.entryPrice, p.cost / p.qty, 0.00501)
    )
      continue;
    matched.push(p);
    const value = rate(p.lots, p.value);
    if (value !== null) returns.set(h.symbol, value);
  }
  const lots = matched.flatMap((p) => p.lots),
    value = matched.reduce((s, p) => s + p.value, 0);
  const cost = matched.reduce((s, p) => s + p.cost, 0);
  function stats(v: number | null) {
    return {
      xirr: v === null ? null : rate(lots, v),
      gainPct: v !== null && cost > 0 ? 100 * (v / cost - 1) : null,
    };
  }
  const indices = BOOK_INDICES.map((_, i) =>
    stats(
      lots.length && lots.every((l) => positive(l.indices[i]))
        ? lots.reduce((s, l) => s + l.indices[i]!, 0)
        : null,
    ),
  );
  return { returns, count: matched.length, book: stats(value), indices };
}

type DayRow = {
  cmp: number;
  currentValue: number;
  dayPnl: number;
  dayKnown?: boolean;
  quoteTime?: string | null;
};
export function dailyMove(rows: DayRow[]) {
  const known = rows.filter(
    (r) =>
      positive(r.cmp) &&
      r.dayKnown !== false &&
      Number.isFinite(r.dayPnl) &&
      positive(r.currentValue - r.dayPnl),
  );
  const profit = known.reduce((n, r) => n + r.dayPnl, 0);
  const previous = known.reduce((n, r) => n + r.currentValue - r.dayPnl, 0);
  const dates = new Set(
    known.map((r) =>
      r.quoteTime && Number.isFinite(Date.parse(r.quoteTime))
        ? new Date(Date.parse(r.quoteTime) + 19800000).toISOString().slice(0, 10)
        : null,
    ),
  );
  // Do not compare intraday prices against an index's completed session.
  const mixed = dates.size > 1;
  const atClose =
    !mixed &&
    known.length > 0 &&
    known.every((r) => r.quoteTime && (Date.parse(r.quoteTime) + 19800000) % 86400000 >= 930 * 60000);
  return {
    atClose,
    mixed,
    count: known.length,
    profit: !mixed && known.length ? profit : null,
    pct: !mixed && previous > 0 ? (100 * profit) / previous : null,
    day: dates.size === 1 ? [...dates][0] : null,
  };
}
export function median(values: number[]) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2 : null;
}

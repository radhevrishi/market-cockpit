export const ALLOCATION_RULES = {
  NDFI: { market: 'US', title: 'Nasdaq-100 above the 50-day average', cashAt: 95, partialAt: 75, partialEquity: 75, fullAt: 10 },
  ESTH: { market: 'IN', title: 'S&P ESG above the 200-day average', cashAt: 80, partialAt: 65, partialEquity: 60, fullAt: 30 },
} as const;

export type AllocationIndicator = keyof typeof ALLOCATION_RULES;
/** zzz1409c — ESTH is no longer read: it counts the members of a US ESG index, so it said nothing about India. Its rule stays here only
 *  because older alerts refer to it. India now shows our own breadth as a reading, without a cash rule (see INDIA_BREADTH_TEST). */
export const ALLOCATION_INDICATORS = ['NDFI'] as const satisfies readonly AllocationIndicator[];
export type EquityAllocation = 0 | 60 | 75 | 100;

export interface AllocationReading {
  value: number;
  at: number;
  high?: number;
  low?: number;
}

export interface AllocationState {
  value: number;
  at: number;
  high: number;
  low: number;
  equity: EquityAllocation | null;
  risk?: boolean;
  changedAt: number | null;
  bothTouched: boolean;
}

export type AllocationTransition = {
  at: number;
  reading: number;
  threshold: number;
  bothTouched: boolean;
  equity: EquityAllocation;
} & ({ indicator: 'NDFI'; risk: boolean } | { indicator: 'ESTH' });

/** Share of liquid Indian companies above their own averages, one point a day from our screener. */
export interface IndiaBreadth { d: string; a200: number; a50: number | null; weekAgo: { d: string; a200: number } | null }

export interface AllocationOverview {
  expectedSession: string;
  india?: IndiaBreadth | null;
  states: Partial<Record<AllocationIndicator, AllocationState>>;
}

/** Unchanged readings update the observed value while keeping the last allocation change. */
export function applyAllocationReading(
  indicator: AllocationIndicator, previous: AllocationState | null, reading: AllocationReading, now: number,
): { state: AllocationState; transition: AllocationTransition | null } | null {
  const { value, at } = reading;
  const high = reading.high ?? value, low = reading.low ?? value;
  if (![value, at, high, low].every(Number.isFinite) || low < 0 || high > 100 || value < low || value > high
    || at <= 0 || at > now || (previous && at <= previous.at)) return null;
  const rule = ALLOCATION_RULES[indicator];
  // The US paper backtest starts fully invested. An India replay waits for
  // an observed exit or full entry to establish its opening target.
  const before = previous?.equity ?? (indicator === 'NDFI' ? 100 : null);
  let equity = before;
  let threshold: number | null = null;
  let triggerValue = value;
  const bothTouched = high >= rule.cashAt && low <= rule.partialAt;
  // On a completed daily bar the high and low have no ordering. Keep the
  // cash signal if the bar contains both an exit and a re-entry.
  if (high >= rule.cashAt) {
    equity = 0;
    threshold = rule.cashAt;
    triggerValue = high;
  } else if (low <= rule.fullAt) {
    equity = 100;
    threshold = rule.fullAt;
    triggerValue = low;
  } else if (before === 0 && low <= rule.partialAt) {
    equity = rule.partialEquity;
    threshold = rule.partialAt;
    triggerValue = low;
  }
  const changedAt = equity !== before ? at : previous?.changedAt ?? null;
  const risk = indicator === 'NDFI' ? equity === 0 : undefined;
  const state = { value, at, high, low, equity, risk, changedAt, bothTouched };
  const change = previous && before !== null && equity !== null && equity !== before && threshold !== null
    ? { at, reading: triggerValue, threshold, equity, bothTouched } : null;
  const transition: AllocationTransition | null = change && (indicator === 'NDFI'
    ? { ...change, indicator, risk: equity === 0 }
    : { ...change, indicator });
  return { state, transition };
}

/** What the old India rule (all cash at 80, 60% back at 65, all back at 30) would have done on real Indian breadth: month-end share of
 *  NSE / BSE companies above ₹1,000 Cr over their 200-day average (StockScans) against the Nifty 500, Dec 2021 – Dec 2026, cash earning
 *  0.5% a month, no costs or tax. It lost to simply holding, so the card shows the reading and gives no cash signal. */
export const INDIA_BREADTH_TEST = { from: 'Dec 2021', to: 'Dec 2026', months: 61, holdPct: 59.5, rulePct: 37.5, holdMaxFall: -18.0, ruleMaxFall: -14.2 };

/** Next-3-month Nifty 500 result after a month-end reading in each band, same data. Few cases, so a description and not a forecast. */
export const INDIA_BREADTH_BANDS = [
  { from: 0, to: 30, label: 'Washed out', cases: 4, avg3m: 8.9, up: 3 },
  { from: 30, to: 45, label: 'Weak', cases: 11, avg3m: 3.5, up: 8 },
  { from: 45, to: 60, label: 'Mixed', cases: 18, avg3m: 0.7, up: 9 },
  { from: 60, to: 80, label: 'Healthy', cases: 14, avg3m: 1.8, up: 7 },
  { from: 80, to: 101, label: 'Very broad', cases: 11, avg3m: 3.9, up: 7 },
] as const;
export const indiaBreadthBand = (v: number) => INDIA_BREADTH_BANDS.find(b => v >= b.from && v < b.to) ?? null;

/** Newest point of the daily breadth record plus the point about a week before it. */
export function indiaBreadthOf(history: ReadonlyArray<{ d: string; a50: number | null; a200: number | null }> | null | undefined): IndiaBreadth | null {
  const h = (history ?? []).filter(p => p?.d && p.a200 != null).sort((a, b) => a.d.localeCompare(b.d));
  const last = h.at(-1);
  if (!last) return null;
  const cut = new Date(Date.parse(`${last.d}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const back = h.filter(p => p.d <= cut).at(-1);
  return { d: last.d, a200: last.a200!, a50: last.a50, weekAgo: back ? { d: back.d, a200: back.a200! } : null };
}

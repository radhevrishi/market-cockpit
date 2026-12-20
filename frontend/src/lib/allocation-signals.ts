export const ALLOCATION_RULES = {
  NDFI: { market: 'US', title: 'Nasdaq-100 above the 50-day average', alertAt: 95, clearAt: 75 },
  ESTH: { market: 'IN', title: 'S&P ESG above the 200-day average', cashAt: 80, partialAt: 65, partialEquity: 60, fullAt: 30 },
} as const;

export type AllocationIndicator = keyof typeof ALLOCATION_RULES;
export const ALLOCATION_INDICATORS = ['NDFI', 'ESTH'] as const;
export type EquityAllocation = 0 | 60 | 100;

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
} & ({ indicator: 'NDFI'; risk: boolean } | { indicator: 'ESTH'; equity: EquityAllocation });

export interface AllocationOverview {
  expectedSession: string;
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
  if (indicator === 'NDFI') {
    const { alertAt, clearAt } = ALLOCATION_RULES.NDFI;
    const before = previous?.risk ?? false;
    const risk = high >= alertAt || (before && low > clearAt);
    const bothTouched = high >= alertAt && low <= clearAt;
    const changedAt = risk !== before ? at : previous?.changedAt ?? null;
    return {
      state: { value, at, high, low, risk, changedAt, equity: null, bothTouched },
      transition: previous && risk !== before
        ? { indicator, at, risk, threshold: risk ? alertAt : clearAt, reading: risk ? high : low, bothTouched } : null,
    };
  }
  const rule = ALLOCATION_RULES.ESTH;
  const before = previous?.equity ?? null;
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
  const state = { value, at, high, low, equity, changedAt, bothTouched };
  const transition = before !== null && equity !== null && equity !== before && threshold !== null
    ? { indicator, at, reading: triggerValue, threshold, equity, bothTouched } : null;
  return { state, transition };
}

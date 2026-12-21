import { commodityQuotesInCents, commoditySpec } from './commodities';
import { monthStart, weekStart, type Bar, type Timeframe } from './chart-math';

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Estimated gross notional. A provider's zero/absent volume is withheld. */
export function barDollarVolume(price: number, volume: number, multiplier = 1, usdRate = 1): number | null {
  if (!Number.isFinite(price) || !price || ![volume, multiplier, usdRate].every(x => Number.isFinite(x) && x > 0)) return null;
  const value = Math.abs(price) * volume * multiplier * usdRate;
  return Number.isFinite(value) ? value : null;
}

/** Quotes of USDINR are INR per USD. Use the same or preceding FX session within five days. */
export function inrToUsdRate(date: string, fx: ReadonlyMap<string, number>): number | null {
  const stamp = Date.parse(date);
  if (!Number.isFinite(stamp)) return null;
  for (let i = 0; i <= 5; i++) {
    const rate = fx.get(iso(stamp - i * 86_400_000));
    if (rate && Number.isFinite(rate) && rate > 0) return 1 / rate;
  }
  return null;
}

export function dollarVolumeBars(bars: readonly Bar[], symbol: string, currency: string | null, tf: Timeframe,
  fx: ReadonlyMap<string, number> = new Map()) {
  const contract = commoditySpec(symbol);
  const multiplier = contract?.multiplier ?? 1;
  // Yahoo labels cents-quoted futures USX. The contract multiplier already converts those points to USD.
  const quotedInUsdUnits = currency === 'USD' || (currency === 'USX' && commodityQuotesInCents(symbol));
  const buckets = new Map<number, number | null>();
  for (const bar of bars) {
    const key = tf === 'W' ? weekStart(bar.t) : tf === 'M' ? monthStart(bar.t) : bar.t;
    const rate = quotedInUsdUnits ? 1 : currency === 'INR' && !contract ? inrToUsdRate(iso(bar.t), fx) : null;
    const value = rate === null ? null : barDollarVolume(bar.c, bar.v, multiplier, rate);
    const previous = buckets.get(key);
    // When a day is missing, a total across the period would understate turnover.
    buckets.set(key, value === null || previous === null ? null : (previous ?? 0) + value);
  }
  return [...buckets.values()];
}

export function dollarVolumeAverage(values: readonly (number | null)[], count: number): number | null {
  const part = values.slice(-count);
  return part.length === count && part.every((x): x is number => x !== null) ? part.reduce((a, b) => a + b, 0) / count : null;
}

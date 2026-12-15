/** Both chart endpoints send parallel columns. Check the complete batch before
 * replacing the visible series or writing a prefetch into the tab cache. */
export function candleProblem(bars: unknown): string | null {
  const b = bars as Record<string, unknown> | null;
  if (!b || !Array.isArray(b.t) || !b.t.length) return 'No candles available for this symbol and timeframe.';
  const times = b.t;
  for (let i = 0; i < times.length; i++) {
    if (!Number.isFinite(times[i]) || (i > 0 && times[i] <= times[i - 1])) {
      return 'Candle timestamps are missing or out of order.';
    }
  }
  for (const key of ['o', 'h', 'l', 'c', 'v']) {
    const values = b[key];
    if (!Array.isArray(values) || values.length !== times.length || !values.every(Number.isFinite)) {
      return 'Incomplete price or volume data.';
    }
  }
  if (b.s !== undefined && (!Array.isArray(b.s) || b.s.length !== times.length ||
      !b.s.every(session => typeof session === 'string' && session.length > 0))) {
    return 'Incomplete trading session data.';
  }
  return null;
}

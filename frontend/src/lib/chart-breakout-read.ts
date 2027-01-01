import type { Bar } from './chart-math';

/** Compare the latest plotted candle against a fixed prior range. No current
 * candle in the volume baseline or compression windows, on any timeframe. */
export function breakoutRead(bars: readonly Bar[]) {
  if (bars.length < 21) return null;
  const b = bars.slice(-21);
  const last = b.pop()!;
  const valid = (x: Bar) => [x.c,x.h,x.l].every(v => Number.isFinite(v) && v > 0)
    && x.l <= x.c && x.c <= x.h;
  if (!valid(last) || !b.every((x,i) => valid(x) && (!i || x.t > b[i-1].t)) || !(last.t > b[19].t)) return null;
  const high = Math.max(...b.map(x => x.h)), low = Math.min(...b.map(x => x.l));
  const setup = last.c > high ? 'Above resistance' : last.c < low ? 'Below support'
    : last.h > high && last.l < low ? 'Outside bar back in range'
    : last.h > high ? 'Breakout faded' : last.l < low ? 'Support recovered' : 'In range';
  const volume = Number.isFinite(last.v) && last.v > 0 && b.every(x => Number.isFinite(x.v) && x.v > 0)
    ? last.v / (b.reduce((v,x) => v + x.v, 0) / 20) : null;
  const width = (xs: Bar[]) => xs.reduce((sum,x)=>sum + (x.h - x.l) / x.c, 0) / xs.length;
  const baseline = width(b.slice(0,15)), recent = width(b.slice(-5));
  const squeeze = baseline > 0 ? recent / baseline : null;
  const location = last.h > last.l ? 100 * (last.c - last.l) / (last.h - last.l) : null;
  return { setup, high, low, volume, squeeze, location };
}

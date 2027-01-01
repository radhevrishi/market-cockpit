'use client';
import { useMemo } from 'react';
import { barDecision } from '@/lib/investor-glance';
import type { Bar } from '@/lib/chart-math';

const pct = (v: number) => (v > 0 ? '+' : '') + v.toFixed(2) + '%';
const level = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: v < 1 ? 5 : 2 });

export function ChartDecision({
  bars,
  tf,
  brief = false,
  old = false,
}: {
  bars: readonly Bar[];
  tf: string;
  brief?: boolean;
  old?: boolean;
}) {
  const read = useMemo(() => barDecision(bars), [bars]);
  if (!bars.length) return null;
  const period = tf === 'D' ? 'day' : tf === 'W' ? 'week' : tf === 'M' ? 'month' : 'bar';
  const label = 'prior 20-' + period;
  if (!read) return brief ? null : <span className="ct-fresh">Prior 20-{period} range unavailable</span>;
  const color =
    read.position === 'Above'
      ? 'var(--mc-bullish)'
      : read.position === 'Below'
        ? 'var(--mc-bearish)'
        : 'var(--mc-text-1)';
  return (
    <span
      data-testid="chart-range-read"
      title={
        'Last plotted price vs ' +
        label +
        ' range, excluding the latest bar. The current candle can still change. EMA uses 200 ' +
        period +
        ' candles on this chart.'
      }
      style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}
    >
      {brief ? ' · ' : null}
      {old && <strong>Last known · </strong>}
      <b style={{ color }}>
        {read.position} {label} range
      </b>
      {!brief && (
        <>
          {' '}
          {level(read.low)} – {level(read.high)}
        </>
      )}{' '}
      · {pct(read.gap)} vs {read.edge}
      {!brief && read.vs200 != null && <> · {pct(read.vs200)} vs EMA 200</>}
    </span>
  );
}

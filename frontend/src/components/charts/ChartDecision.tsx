'use client';
import { useMemo } from 'react';
import { breakoutRead } from '@/lib/chart-breakout-read';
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
  const evidence = useMemo(() => breakoutRead(bars), [bars]);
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
    <div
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
      {evidence && !brief && (
        <details data-testid="breakout-evidence" style={{marginTop:3}} title="">
          <summary style={{cursor:'pointer',fontWeight:600}}>
            {evidence.setup} · volume {evidence.volume==null?'unknown':evidence.volume.toFixed(2)+'×'}
            {evidence.squeeze!=null && <> · prior range {Math.round(evidence.squeeze*100)}% of baseline</>}
          </summary>
          <div style={{maxWidth:650,lineHeight:1.55}}>
            {evidence.location!=null ? 'Price is '+Math.round(evidence.location)+'% up the latest candle’s range. ' : 'Candle location unavailable. '}
            {evidence.setup==='Above resistance' ? 'Check whether the next close holds above '+level(evidence.high)+'. '
              : evidence.setup==='Breakout faded' ? 'The high cleared '+level(evidence.high)+' but price did not hold it. '
              : evidence.setup==='Support recovered' ? 'Price recovered after trading below '+level(evidence.low)+'. Check the next close. '
              : 'Watch the next close against '+level(evidence.low)+' and '+level(evidence.high)+'. '}
            Volume compares the latest candle so far with the previous 20. Prior range compares average high–low as a share
            of close over the preceding five candles with the 15 before those. Below 100% indicates contraction.
            The latest {period} may be incomplete.
          </div>
        </details>
      )}
    </div>
  );
}

'use client';
import { BOOK_INDICES, dailyMove, type ComparisonData, type openReturns } from '@/lib/portfolio-performance';
import type { PortfolioRow } from './types';

const percent = (n: number | null) => (n === null ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + '%');
const stamp = (s: string) =>
  new Date(s).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' IST';

export function PortfolioBenchmarks({
  rows,
  pricesLoading,
  summary,
  data,
  loading,
  error,
  retry,
}: {
  rows: PortfolioRow[];
  pricesLoading: boolean;
  summary: ReturnType<typeof openReturns>;
  data?: ComparisonData;
  loading: boolean;
  error: boolean;
  retry: () => void;
}) {
  const priced = rows.filter((r) => r.cmp > 0);
  const day = dailyMove(priced);
  const observed = priced.flatMap((r) => (r.quoteTime ? [r.quoteTime] : [])).sort();
  const sources = [...new Set(priced.map((r) => r.priceSource || 'India quote feed'))];
  const stale = priced.filter((r) => r.staleEOD).length;
  const stats = [summary.book, ...summary.indices];
  const year = summary.book.xirr !== null;
  const base = year ? summary.book.xirr : summary.book.gainPct;
  const daily = [
    day.pct,
    ...BOOK_INDICES.map((_, i) => {
      const d = data?.daily[i];
      return d && day.atClose && day.day === d.to ? d.returnPct : null;
    }),
  ];
  const showDay = day.day && daily.slice(1).some((d) => d !== null);
  return (
    <section
      aria-label="Portfolio benchmarks"
      style={{ margin: '12px 0', fontSize: 13, lineHeight: 1.55, color: 'var(--mc-text-2)' }}
    >
      <div>
        {priced.length ? (
          <>
            {sources.join(' · ')} ·{' '}
            {observed.length ? (
              <>
                Latest quote {stamp(observed[observed.length - 1])} · {observed.length}/{priced.length}{' '}
                timestamped
              </>
            ) : (
              'Price timestamps unavailable'
            )}
            {stale > 0 && <> · {stale} last-close prices</>}
          </>
        ) : pricesLoading ? (
          'Checking India quotes…'
        ) : (
          'No priced holdings'
        )}
      </div>
      {loading && <div role="status">Checking open lots and NSE index closes…</div>}
      {error && (
        <div role="status">
          Could not refresh comparisons.{' '}
          <button type="button" onClick={retry}>
            Retry comparisons
          </button>
        </div>
      )}
      {data && (
        <>
          <div
            style={{
              margin: '8px 0 4px',
              display: 'flex',
              alignItems: 'baseline',
              gap: '4px 12px',
              flexWrap: 'wrap',
            }}
          >
            <strong style={{ fontSize: 15, color: 'var(--mc-text-0)' }}>Open holdings vs NSE indices</strong>
            <span>
              {summary.count} of {rows.length} matched{data.date ? ' · valued ' + data.date : ''}
            </span>
          </div>
          {(summary.count > 0 || showDay) && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit,minmax(min(180px,100%),1fr))',
                gap: 8,
              }}
            >
              {[summary.count ? 'Matched holdings' : 'Priced holdings', ...BOOK_INDICES].map((label, i) => {
                const item = stats[i];
                const rate = year ? item.xirr : item.gainPct;
                const gap = base !== null && rate !== null ? base - rate : null;
                return (
                  <div
                    key={label}
                    style={{
                      padding: '8px 12px',
                      border: '1px solid var(--mc-border-2)',
                      borderRadius: 8,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <strong>{label}</strong>
                    {summary.count > 0 && (
                      <>
                        <div>
                          {year ? 'XIRR' : 'Price gain'}{' '}
                          <b style={{ fontSize: 17, color: 'var(--mc-text-0)' }}>{percent(rate)}</b>
                        </div>
                        {i > 0 && (
                          <div>
                            {gap === null
                              ? 'Comparison unavailable'
                              : 'Holdings ' + (gap > 0 ? '+' : '') + gap.toFixed(2) + ' pp'}
                          </div>
                        )}
                        {i === 0 && year && <div>Price gain {percent(item.gainPct)}</div>}
                      </>
                    )}
                    {showDay && <div>Day {percent(daily[i])}</div>}
                  </div>
                );
              })}
            </div>
          )}
          {showDay && (
            <div>
              Day moves · {day.day} · {day.count} holdings with previous closes, independent of open lot
              matches
            </div>
          )}
          {summary.count === 0 && (
            <div>
              No matching saved purchases. Nifty 50 and Nifty 500 comparisons require matching lots. Check the
              latest tradebook valuation.
            </div>
          )}
          <details>
            <summary style={{ cursor: 'pointer', color: 'var(--mc-info)' }}>
              How the comparison works · price only
            </summary>
            <div>
              Saved tradebook FIFO purchases must match the symbol, quantity and average cost. The two indices
              use the same amounts and purchase dates. Missing NSE closes leave gaps. XIRR is annualised after
              at least 30 days. Tradebook equity marks can use a close from the past seven calendar days.
              Excludes closed trades, dividends, fees and taxes.
            </div>
            <div>
              Day moves use {day.count} holdings with previous prices, separate from the matched lots. Index
              moves require closing prices from the same session{day.day ? ' (' + day.day + ')' : ''}.
            </div>
            <div>
              NSE index close history · checked {stamp(data.checked)}
              {data.builtAt ? ' · tradebook computed ' + stamp(data.builtAt) : ''}
            </div>
          </details>
        </>
      )}
    </section>
  );
}

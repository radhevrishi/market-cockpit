'use client';
import { watchMoves } from '@/lib/investor-glance';
import { watchlistReviewItems, chartReviewUrl } from '@/lib/watchlist-chart-handoff';
import type { WatchlistItem } from './types';

/** Read just the filtered rows and jump to a listing without changing the saved list. */
export function PriceRead({
  items,
  loading,
  failed,
}: {
  items: WatchlistItem[];
  loading: boolean;
  failed: boolean;
}) {
  if (!items.length) return null;
  const { leader, drag, changed, above, measured, movers, priced } = watchMoves(items);
  const tile = (title: string, row?: WatchlistItem, pct = row?.changePercent) => {
    const handoff = row && watchlistReviewItems([row])[0];
    if (!row || !handoff || pct == null) return null;
    return (
      <a
        style={{
          color: 'var(--mc-text-2)',
          padding: '5px 9px',
          border: '1px solid var(--mc-border-2)',
          borderRadius: 7,
          textDecoration: 'none',
        }}
        href={chartReviewUrl(handoff).split('&review=')[0]}
        title={'Open ' + handoff.exchange + ' chart for ' + row.ticker}
      >
        {title} · <strong>{row.ticker}</strong>{' '}
        <b style={{ color: pct > 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>
          {pct > 0 ? '+' : ''}
          {pct.toFixed(2)}%
        </b>{' '}
        ↗
      </a>
    );
  };
  return (
    <section
      aria-label="Watchlist price review"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px 12px',
        alignItems: 'center',
        fontSize: 13,
        marginBottom: 10,
        lineHeight: 1.55,
      }}
    >
      <b>
        Daily moves · {movers}/{items.length}
      </b>
      {failed ? (
        <span role="alert">Quote refresh failed. Retrying while open.</span>
      ) : (
        <>
          {tile('Largest fall', drag)}
          {tile('Largest rise', leader)}
          {tile('Since review', changed, changed?.reviewPct)}
          {measured > 0 && (
            <span>
              <b>
                {above}/{measured}
              </b>{' '}
              above 200-day SMA
            </span>
          )}
          {loading ? (
            <span>Updating quotes…</span>
          ) : priced < items.length ? (
            <span style={{ color: 'var(--mc-warn)' }}>
              {items.length - priced} excluded · missing, stale or ambiguous
            </span>
          ) : null}
        </>
      )}
    </section>
  );
}

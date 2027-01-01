'use client';
import { lineExposure } from '@/lib/portfolio-priorities';
import { holdingKey } from '@/lib/portfolio-health';
import { openChartList } from '@/lib/command-center/chart-list';
import { bookTotals } from '@/lib/book-totals';
import { fmt, fmtPct } from './helpers';
import type { Health } from './HoldingsHealth';
import type { PortfolioRow } from './types';

export function PortfolioPriorities({
  rows,
  health,
  failed,
}: {
  rows: PortfolioRow[];
  health: Health;
  failed: boolean;
}) {
  const totals = bookTotals(rows);
  const g = lineExposure(rows, health.reads);
  const buckets = [
    ['Sell signals', g.signals, 'var(--mc-bearish)'],
    ['Below line · no exit', g.under, 'var(--mc-warn)'],
    ['Within 3% above', g.near, 'var(--mc-text-1)'],
  ] as const;
  if (!rows.length) return null;
  const partial = health.state === 'part' || g.unknown.symbols.length > 0;
  return (
    <section
      aria-label="Portfolio risk priorities"
      style={{ marginBottom: 12, border: '1px solid var(--mc-border-2)', padding: 12, borderRadius: 10 }}
    >
      <div
        style={{
          display: 'flex',
          gap: '4px 16px',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          marginBottom: 8,
          fontSize: 13,
        }}
      >
        <b style={{ fontSize: 18 }}>{totals.pricedCount ? fmt(totals.current) : '—'}</b>
        <span>
          {totals.pricedCount}/{rows.length} holdings priced
        </span>
        {totals.pnl != null && (
          <span>
            Unrealised{' '}
            <strong style={{ color: totals.pnl < 0 ? 'var(--mc-bearish)' : 'var(--mc-text-1)' }}>
              {totals.pnl < 0 ? '−' : ''}
              {fmt(Math.abs(totals.pnl))} {totals.pnlPct != null && fmtPct(totals.pnlPct)}
            </strong>
          </span>
        )}
      </div>
      <div style={{ fontSize: 12.5, lineHeight: 1.55, display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
        <b>Capital to review</b>
        <span>All equity holdings · last completed sell checks · priced value</span>
        {health.state === 'loading' ? (
          <span role="status">Reading sell rules…</span>
        ) : (
          partial && (
            <span style={{ color: 'var(--mc-warn)' }}>
              Partial · {g.unknown.symbols.length} missing a line
            </span>
          )
        )}
        {(failed || rows.some((r) => r.staleEOD)) && (
          <span style={{ color: 'var(--mc-warn)' }}>Includes last known values</span>
        )}
      </div>
      {health.state !== 'loading' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))',
            gap: 8,
            marginTop: 8,
          }}
        >
          {buckets.map(([label, group, color]) => {
            const list = group.symbols.map(holdingKey);
            const value = group.priced ? fmt(group.amount) : list.length || partial ? '—' : '₹0';
            return (
              <button
                key={label}
                type="button"
                disabled={!list.length}
                onClick={() => void openChartList('IN', list, list[0], 'Portfolio · ' + label)}
                style={{
                  borderRadius: 8,
                  textAlign: 'left',
                  padding: '8px 10px',
                  background: 'var(--mc-bg-1)',
                  border: '1px solid var(--mc-border-2)',
                  cursor: list.length ? 'pointer' : 'default',
                  color: 'var(--mc-text-2)',
                  lineHeight: 1.6,
                  fontSize: 12,
                }}
              >
                {label} · {list.length}
                <strong
                  style={{
                    display: 'block',
                    fontSize: 17,
                    fontVariantNumeric: 'tabular-nums',
                    color: list.length ? color : undefined,
                  }}
                >
                  {value}
                  {group.priced < list.length && (
                    <small style={{ fontSize: 12 }}> · {list.length - group.priced} unpriced</small>
                  )}
                </strong>
                {list.length > 0 && (
                  <span style={{ color: 'var(--mc-cyan)' }}>
                    {list.slice(0, 2).join(' · ')}
                    {list.length > 2 ? ' +' + (list.length - 2) : ''} · Charts ↗
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

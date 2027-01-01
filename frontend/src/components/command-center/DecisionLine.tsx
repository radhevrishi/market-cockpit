'use client';

import { focusOf, type ReviewRow } from '@/lib/review-tools';

const value = (n?: number | null, suffix = '') =>
  n != null && Number.isFinite(n) ? Number(n.toFixed(1)) + suffix : '—';
const pct = (n?: number | null) => value(n, '%');

export default function DecisionLine({
  rows,
  selected,
  onPick,
}: {
  rows: ReviewRow[];
  selected?: string;
  onPick: (t: string) => void;
}) {
  if (!rows.length) return null;
  const i = rows.findIndex((x) => x.t === selected);
  const at = i >= 0 ? i : 0;
  const r = rows[at],
    focus = focusOf(r);
  const distance = r.ema200 && r.ema200 > 0 && r.px && r.px > 0 ? (r.px / r.ema200 - 1) * 100 : null;
  const flags = [
    r.danger ? 'Forensic risk · check the accounts' : null,
    r.debt === 99 ? 'Negative equity' : null,
    r.cash != null && r.cash < 0.7 ? '3y cash conversion below 0.7×' : null,
    r.sales != null && r.sales < 0 ? 'Quarterly sales fell' : null,
    r.eps != null && r.eps < 0 ? 'Quarterly EPS fell' : null,
    distance != null && distance < 0 ? 'Below EMA 200' : null,
  ].filter(Boolean);
  const reason =
    flags[0] ??
    (focus === 'Aligned'
      ? 'Buy and business scores align'
      : focus === 'Demand'
        ? 'Price strength with volume'
        : focus === 'Incomplete'
          ? 'Check missing measures'
          : 'Review the financials');
  const next = (n: number) => {
    onPick(rows[n].t);
  };
  return (
    <div aria-label="Company decision summary" className="mc-quick-review">
      <style>
        {
          '.mc-quick-review{font-size:12px;padding:4px 6px;border-left:3px solid var(--mc-cyan);background:var(--mc-bg-2);line-height:1.55}.mc-quick-review summary{cursor:pointer}.mc-quick-review button{font-size:12px;padding:2px 6px;min-height:23px}.mc-quick-review details[open]{max-height:17vh;overflow:auto}'
        }
      </style>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button type="button" className="mc-cc-btn" onClick={() => next(at)} title="Open chart">
          {r.t} ↗
        </button>
        <span style={{ color: flags.length ? 'var(--mc-warn)' : 'inherit', flex: 1 }}>{reason}</span>
        <button
          type="button"
          className="mc-cc-btn"
          aria-label="Previous company in filtered list"
          disabled={at === 0}
          onClick={() => next(at - 1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="mc-cc-btn"
          aria-label="Next company in filtered list"
          disabled={at === rows.length - 1}
          onClick={() => next(at + 1)}
        >
          ›
        </button>
      </div>
      <details>
        <summary>
          Sales {pct(r.sales)} · EPS {pct(r.eps)} YoY · RS {value(r.rs)}
        </summary>
        <div>
          {at + 1} of {rows.length} · {r.industry}
        </div>
        <div>
          Buy score {value(r.buy)} · Business {value(r.business)} · Forensic {value(r.forensic)}
        </div>
        <div>
          3y CFO/PAT {r.cash != null && r.cash > 10 ? '>10×' : value(r.cash, '×')} · Debt/equity{' '}
          {r.debt === 99 ? 'Negative equity' : value(r.debt, '×')} · ROCE {pct(r.roce)}
        </div>
        <div>
          Snapshot vs EMA 200 {pct(distance)} · Volume score {value(r.volume)} {r.volumeDate}
        </div>
        {flags.length > 1 && <div>{flags.slice(1).join(' · ')}</div>}
        <small>Latest quarterly growth · — unavailable. Chart prices can move after the snapshot.</small>
      </details>
    </div>
  );
}

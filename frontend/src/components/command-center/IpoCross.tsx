'use client';
import type { ScreenRow } from '@/lib/screener/types';
import type { ipoCrossScan } from '@/lib/screener/ipo-cross';

export const IPO_SCREEN = 'ipo-vwap-cross';
export const IPO_LABEL = 'IPO VWAP · 30 days';
export type IpoMode = 'all' | 'above' | 'below';
type Scan = ReturnType<typeof ipoCrossScan>;
type Hit = Scan['matched'][number];
type Market = 'IN' | 'US';
type Evidence = { market: Market; hit: Hit };
const price = (m: Market, n: number) =>
  Number.isFinite(n)
    ? (m === 'IN' ? '₹' : '$') +
      n.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: n < 1 ? 5 : 2,
      })
    : '—';
const pct = (n: number) => (Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(2) + '%' : '—');
const count = (n: number) => n.toLocaleString('en-US');

// Never synthesize rows for a broad-market hit absent from this Command Center.
export function ipoCrossRows(rows: readonly ScreenRow[], scan: Scan, mode: IpoMode) {
  const byTicker = new Map<string, ScreenRow>();
  for (const row of rows) if (!byTicker.has(row.t)) byTicker.set(row.t, row);
  const out: ScreenRow[] = [];
  for (const h of scan.matched) {
    if (mode !== 'all' && h.above !== (mode === 'above')) continue;
    const r = byTicker.get(h.t);
    if (r) {
      out.push(r);
      byTicker.delete(h.t);
    }
  }
  return out;
}

export function IpoCrossPanel({
  market,
  scan,
  visible,
  mode,
  change,
  refresh,
  busy,
  showAll,
}: {
  market: Market;
  scan: Scan;
  visible: number;
  mode: IpoMode;
  change: (mode: IpoMode) => void;
  refresh: () => void;
  busy: boolean;
  showAll: () => void;
}) {
  const total = scan.matched.length,
    above = scan.matched.filter((x) => x.above).length;
  const modes: [IpoMode, string, number][] = [
    ['all', 'All crosses', total],
    ['above', 'Still above', above],
    ['below', 'Back at or below', total - above],
  ];
  return (
    <section aria-label="IPO VWAP crossovers" className="ipo-screen">
      <style>{`
  .ipo-screen{display:grid;gap:5px;max-height:23vh;overflow:auto;line-height:1.45;overflow-wrap:anywhere}
  .ipo-screen>div{display:flex;align-items:center;gap:4px 9px;flex-wrap:wrap}
  .ipo-screen summary,.ipo-proof summary{cursor:pointer;font-weight:650}
  .ipo-screen button[aria-pressed=true]{color:var(--mc-bg-0,#fff);background:var(--mc-text-0,#153653)}
  .ipo-screen p,.ipo-proof p{margin:5px 0}
  .ipo-proof{flex-shrink:0;font-size:12px;padding:7px 9px;margin:4px 0;border:1px solid var(--mc-border-2,#87939b);border-radius:6px;line-height:1.45;overflow-wrap:anywhere}
  .ipo-proof table{width:100%;font-size:inherit;font-variant-numeric:tabular-nums}
  .ipo-proof th,.ipo-proof td{padding:3px;text-align:right}
  .ipo-proof th:first-child,.ipo-proof td:first-child{text-align:left}
  .ipo-screen button:focus-visible,.ipo-screen summary:focus-visible,.ipo-proof summary:focus-visible{outline:2px solid currentColor;outline-offset:1px}
  @media(max-width:700px){.ipo-screen{max-height:35vh}
  .mc-cc-tbl.ipo-list .rt-name :is(.nm,.rt-tags){max-width:clamp(58px,19vw,90px)!important}
  .mc-cc-tbl.ipo-list :is(td,th):nth-child(-n+5){padding-inline:3px}}
  `}</style>
      <div>
        <b>IPO VWAP crosses · {market}</b>
        <span>
          {scan.from} → {scan.session}
        </span>
        <button type="button" className="mc-cc-btn" disabled={busy} onClick={refresh}>
          {busy ? 'Refreshing…' : 'Refresh scan'}
        </button>
      </div>
      {!!scan.checked && (
        <div role="group" aria-label="Latest close vs IPO VWAP">
          {modes.map(([k, label, n]) => (
            <button
              type="button"
              key={k}
              className="mc-cc-btn"
              aria-pressed={mode === k}
              onClick={() => change(k)}
            >
              {label} <b>{count(n)}</b>
            </button>
          ))}
        </div>
      )}
      <div role="status">
        <span>
          {count(scan.checked)} of {count(scan.total)} stocks checked
        </span>
        {total > 0 && (
          <b>
            {count(visible)} of {count(total)} crosses shown
          </b>
        )}
        {total > visible && (
          <button
            type="button"
            className="mc-cc-btn"
            title="Clear search, review, sales and crossover filters for this list"
            onClick={showAll}
          >
            Show all {count(total)} crosses
          </button>
        )}
      </div>
      {!scan.checked ? (
        <span>
          {scan.pending
            ? 'Waiting for the daily history scan.'
            : 'No verified listing histories for this session.'}
        </span>
      ) : !total ? (
        <span>No upward crosses among the stocks checked.</span>
      ) : null}
      <details>
        <summary>Method and coverage</summary>
        <p>
          Only stocks in the {market === 'IN' ? 'India' : 'US'} Command Center snapshot. A completed daily
          close in the last 30 calendar days must be above its IPO VWAP after a previous close at or below
          that day’s VWAP. Each stock appears once, newest crossing first.
        </p>
        <p>
          VWAP accumulates typical price (high, low and close averaged) weighted by volume from listing. Each
          session uses its own line. Intraday touches do not count. The current price column can move after
          the scan.
        </p>
        <p>
          Outside coverage · {count(scan.pending)} pending · {count(scan.noAnchor)} without a verified listing
          anchor · {count(scan.incomplete)} incomplete history · {count(scan.stale)} stale.
        </p>
        <p>
          Source · Command Center daily bars through {scan.session}. This screen ignores EMA filters. Select a
          row to compare both closes.
        </p>
      </details>
    </section>
  );
}

export function IpoCrossCells({ market, hit: h }: Evidence) {
  return (
    <>
      <td className="n" title={h.crossings + ' upward crosses in this window. Latest crossing shown.'}>
        {h.day}
        <small className="rt-quote dim">{h.crossings > 1 ? h.crossings + ' crosses' : 'Crossed up'}</small>
      </td>
      <td className="n" title={'Daily close ' + price(market, h.lastClose) + ' on ' + h.session}>
        <b>{price(market, h.lastVwap)}</b>
        <small className="rt-quote dim">From {h.anchor}</small>
      </td>
      <td className={'n ' + (h.above ? 'up' : h.lastClose === h.lastVwap ? 'dim' : 'dn')}>
        <b>{pct(h.pct)}</b>
        <small className="rt-quote">
          {h.above ? 'Above' : h.lastClose === h.lastVwap ? 'On line' : 'Below'}
        </small>
      </td>
    </>
  );
}

export function IpoCrossEvidence({ market, hit: h }: Evidence) {
  const history: [string, number, number][] = [
    [h.previous, h.previousClose, h.previousVwap],
    [h.day, h.close, h.vwap],
  ];
  if (h.session !== h.day) history.push([h.session, h.lastClose, h.lastVwap]);
  return (
    <section aria-label="IPO VWAP evidence" className="ipo-proof">
      <b>
        {h.t} · Crossed above IPO VWAP on {h.day}
      </b>
      <div>
        {price(market, h.close)} close vs {price(market, h.vwap)} VWAP · {h.crossings} upward{' '}
        {h.crossings === 1 ? 'cross' : 'crosses'} in 30 days
      </div>
      <div>
        Latest close {price(market, h.lastClose)} · {pct(h.pct)} vs {price(market, h.lastVwap)} on {h.session}
      </div>
      <details>
        <summary>Check both closes</summary>
        <table>
          <thead>
            <tr>
              <th>Session</th>
              <th>Close</th>
              <th>IPO VWAP</th>
            </tr>
          </thead>
          <tbody>
            {history.map(([d, c, v]) => (
              <tr key={d}>
                <td>{d}</td>
                <td>{price(market, c)}</td>
                <td>{price(market, v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Listing anchor · {h.anchor} · {h.source}
        </p>
      </details>
    </section>
  );
}

'use client';
import { toCsv } from '@/lib/csv';
import type { ScreenRow } from '@/lib/screener/types';
import { useState, useMemo } from 'react';
import type { ipoCrossScan } from '@/lib/screener/ipo-cross';

export const IPO_SCREEN = 'ipo-vwap-cross';
export const IPO_LABEL = 'IPO VWAP reclaims · 30 days';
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
export function ipoCrossRows(rows: readonly ScreenRow[], scan: Scan) {
  const byTicker = new Map<string, ScreenRow>();
  for (const row of rows) if (!byTicker.has(row.t)) byTicker.set(row.t, row);
  const out: ScreenRow[] = [];
  for (const h of scan.matched) {
    const r = byTicker.get(h.t);
    if (r) {
      out.push(r);
      byTicker.delete(h.t);
    }
  }
  return out;
}

function Coverage({
  audit,
  market,
  scan,
}: {
  audit: ReadonlyMap<string, string>;
  market: Market;
  scan: Scan;
}) {
  const download = () => {
    const active = new Map(scan.matched.map((h) => [h.t, h]));
    const cells = Array.from(audit, ([symbol, status]) => {
      const hit = active.get(symbol);
      return [
        market,
        symbol,
        scan.from,
        scan.session,
        status,
        hit?.anchor,
        hit?.previous,
        hit?.previousClose,
        hit?.previousVwap,
        hit?.day ?? scan.excludedDates.get(symbol),
        hit?.close,
        hit?.vwap,
        hit?.lastClose,
        hit?.lastVwap,
        hit?.source,
        hit?.anchorSource,
        scan.transitions.get(symbol)?.kind,
        scan.transitions.get(symbol)?.filed,
        scan.transitions.get(symbol)?.url,
      ];
    });
    const csv = toCsv([
      [
        'Market',
        'Symbol',
        'Window start',
        'Last session',
        'Status',
        'Anchor',
        'Prior date',
        'Prior close',
        'Prior VWAP',
        'Reclaim date',
        'Reclaim close',
        'Reclaim VWAP',
        'Latest close',
        'Latest VWAP',
        'Price source',
        'Additional IPO source',
        'Issuer event','SEC filing date','SEC source',
      ],
      ...cells,
    ]);
    const link = document.createElement('a');
    link.download = 'ipo-coverage-' + market + '-' + scan.session + '.csv';
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const [query, setQuery] = useState('');
  const counts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const reason of audit.values()) counts.set(reason, (counts.get(reason) ?? 0) + 1);
    return counts;
  }, [audit]);
  const t = query.trim().toUpperCase();
  return (
    <>
      <label>
        Check IPO coverage{' '}
        <input
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="Ticker"
          style={{ width: 120 }}
        />
      </label>
      <output aria-live="polite">
        {t && ' ' + t + ' · ' + (audit.get(t) ?? 'Outside this Command Center list')}
        {scan.excludedDates.has(t) && ' · Earlier reclaim ' + scan.excludedDates.get(t) + ' predates ' + scan.from}
      </output>
      {scan.transitions.size>0 && <details>
        <summary>SEC history checks · {scan.transitions.size}</summary>
        {Array.from(scan.transitions,([ticker,event])=><p key={ticker}><b>{ticker}</b> · {event.kind==='control'?'Control change · review':'Predecessor history · excluded'} · {event.date} {event.url.startsWith('https://www.sec.gov/Archives/') && <a href={event.url} target="_blank" rel="noopener noreferrer">SEC filing ↗</a>}</p>)}
      </details>}
      <p>
        <button className="mc-cc-btn" type="button" onClick={download}>
          Download coverage CSV
        </button>{' '}
        All {count(audit.size)} stocks · Prices for active reclaims
      </p>
      <p>{Array.from(counts, ([reason, n]) => reason + ' ' + count(n)).join(' · ')}</p>
    </>
  );
}

export function IpoCrossPanel({
  audit,
  market,
  scan,
  visible,
  refresh,
  busy,
  showAll,
}: {
  market: Market;
  audit: ReadonlyMap<string, string>;
  scan: Scan;
  visible: number;
  refresh: () => void;
  busy: boolean;
  showAll: () => void;
}) {
  const total = scan.matched.length;
  return (
    <section aria-label="IPO VWAP crossovers" className="ipo-screen">
      <style>{`
  .ipo-screen{display:grid;gap:5px;max-height:23vh;overflow:auto;line-height:1.45;overflow-wrap:anywhere}
  .ipo-screen>div{display:flex;align-items:center;gap:4px 9px;flex-wrap:wrap}
  .ipo-screen summary,.ipo-proof summary{cursor:pointer;font-weight:650}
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
        <b>IPO VWAP reclaims · {market}</b>
        <span>
          {scan.from} → {scan.session}
        </span>
        <button type="button" className="mc-cc-btn" disabled={busy} onClick={refresh}>
          {busy ? 'Refreshing…' : 'Refresh scan'}
        </button>
      </div>
      <span>Crossed up in the last 30 calendar days and still above at the latest close.</span>
      <div role="status">
        <span>
          {count(scan.checked)} of {count(scan.total)} stocks checked
        </span>
        {total > 0 && (
          <b>
            {count(visible)} of {count(total)} reclaims shown
          </b>
        )}
        {total > visible && (
          <button
            type="button"
            className="mc-cc-btn"
            title="Clear search, review and sales filters for this list"
            onClick={showAll}
          >
            Show all {count(total)} reclaims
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
        <span>No active reclaims among the stocks checked.</span>
      ) : null}
      <details>
        <summary>Method and coverage</summary>
        <Coverage key={market} audit={audit} market={market} scan={scan} />
        <p>
          Only stocks in the {market === 'IN' ? 'India' : 'US'} Command Center snapshot. A completed daily
          close in the last 30 calendar days must be above its IPO VWAP after a previous close at or below
          that day’s VWAP. The window includes today in the local market. Each stock appears once, newest
          qualifying reclaim first. Stocks that closed back at or below VWAP are excluded until they reclaim
          it again.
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
        {market === 'IN' && <p>Anchored to the first verified NSE trading history. A move from the SME board to the main board does not restart VWAP. Where earlier trades remain unresolved the stock is excluded.</p>}
        {market === 'US' && (
          <p>
            US anchors use the first trade in the price series unless a separate IPO source is shown. Known pre-combination series are excluded. SEC coverage is partial, so unflagged series can still include predecessor trading.
          </p>
        )}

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
      <td className="n" title="Most recent confirmed move from at or below to above IPO VWAP">
        <b>{h.day}</b>
        <small className="rt-quote dim">
          {h.ageDays === 0 ? 'Today' : h.ageDays === 1 ? 'Yesterday' : h.ageDays + ' days ago'}
        </small>
      </td>
      <td className="n" title={'IPO VWAP on ' + h.session}>
        <b>{price(market, h.lastVwap)}</b>
        <small className="rt-quote dim">At close</small>
      </td>
      <td className="n up">
        <b>{pct(h.pct)}</b>
        <small className="rt-quote">Above</small>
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
        {h.previous} · {price(market, h.previousClose)} close ≤ {price(market, h.previousVwap)} VWAP
        <br />
        {h.day} · {price(market, h.close)} close &gt; {price(market, h.vwap)} VWAP
      </div>
      <div>
        {h.transition?.kind==='control' && <div>Control changed {h.transition.date} · check continuity</div>}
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
          {h.anchorSource ? <> · {h.anchorSource}</> : market === 'US' ? ' · Series start' : null}
          {!!h.idleSessions && <> · {h.idleSessions} zero-volume sessions between trades</>}
        </p>
      </details>
    </section>
  );
}

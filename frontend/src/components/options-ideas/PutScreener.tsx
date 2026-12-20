'use client';

import { useEffect, useMemo, useState } from 'react';
import { PUT_SETUPS, putBlock, putStudyFor, type PutCandidate, type PutScreen, type PutSetup } from '@/lib/options-ideas/put-screen';
import styles from './put-screener.module.css';

type Market = 'US' | 'IN';
type Payload = { screen: PutScreen | null; fresh: boolean; now: string };
const percent = (x: number) => `${Math.round(x * 100)}%`;
const meanR = (row: { n: number; sumR: number }) => `${(row.sumR / row.n).toFixed(2)}R`;
const describeReplay = (row: { n: number; sumR: number; wins: number }) => row.n
  ? `${row.n} trades · ${percent(row.wins / row.n)} wins · ${meanR(row)}` : 'No qualifying fills';
const price = (m: Market, value: number) => `${m === 'US' ? '$' : '₹'}${value.toFixed(2)}`;

function status(row: PutCandidate, data: Payload) {
  if (!data.fresh) return 'Waiting for the latest closing scan';
  const block = putBlock(row, data.screen!.study);
  if (block) return block;
  const age = Date.parse(data.now) - Date.parse(row.contract!.checkedAt);
  return age < 0 || age > 24 * 3_600_000 ? 'Waiting for a fresh contract quote' : null;
}

export default function PutScreener({ market, evidence = false }: { market: Market; evidence?: boolean }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState(false);
  const [watch, setWatch] = useState(false);
  const [setup, setSetup] = useState<PutSetup | 'all'>('all');
  useEffect(() => {
    const ctrl = new AbortController();
    const load = () => {
      void fetch(`/api/v1/options-ideas?market=${market}&guide=puts`, { signal: ctrl.signal }).then(async r => {
        if (!r.ok) throw new Error('Could not load put screen');
        const result = await r.json();
        if (!ctrl.signal.aborted) { setData(result); setError(false); }
      }).catch(() => { if (!ctrl.signal.aborted) setError(true); });
    };
    load();
    const refresh = setInterval(() => { if (!document.hidden) load(); }, 120_000);
    return () => { ctrl.abort(); clearInterval(refresh); };
  }, [market]);

  const rows = useMemo(() => {
    if (!data?.screen) return [];
    const unique = new Map<string, { row: PutCandidate; reason: string | null }>();
    for (const row of data.screen.rows) {
      if (setup !== 'all' && row.id !== setup) continue;
      const reason = error ? 'Waiting for a fresh scan response' : status(row, data);
      if (reason && !watch) continue;
      const old = unique.get(row.ticker);
      if (!old || (old.reason && !reason)) unique.set(row.ticker, { row, reason });
    }
    return [...unique.values()].sort((a, b) => Number(!!a.reason) - Number(!!b.reason));
  }, [data, error, setup, watch]);

  return (
    <section className={styles.panel} aria-labelledby="put-screen-title">
      <header className={styles.header}>
        <div>
          <h2 id="put-screen-title">Long puts</h2>
          <p>Daily bearish setups with a listed put, contract cost, and stock invalidation.</p>
        </div>
        {data?.screen && <span className={styles.meta}>Session {data.screen.expected} · {data.screen.covered}/{data.screen.universe} stocks covered</span>}
      </header>
      <div className={styles.controls}>
        <label>Setup <select value={setup} onChange={e => setSetup(e.target.value as PutSetup | 'all')}>
          <option value="all">All setups</option>
          {Object.entries(PUT_SETUPS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label><input type="checkbox" checked={watch} onChange={e => setWatch(e.target.checked)} /> Include watchlist</label>
      </div>
      {error && <p role="status">The latest scan could not be loaded. {data ? 'Showing the last response.' : 'The screen will retry automatically.'}</p>}
      {!data && !error && <p role="status">Loading the scheduled put scan…</p>}
      {data && !data.screen && <p role="status">Waiting for the first scheduled scan for {market === 'US' ? 'the US' : 'India'}.</p>}
      {data?.screen && !data.fresh && <p role="status">The latest session hasn’t been scanned yet. Check the watchlist for the previous scan.</p>}
      {data?.screen && data.fresh && !rows.length && <p role="status">No buy-put setup passes every check for this selection. Turn on the watchlist to see why candidates were held back.</p>}
      {rows.length > 0 && <div className={styles.scroll}>
        <table className={styles.table}>
          <thead><tr><th scope="col">Ticker and profit estimate</th><th scope="col">Action and contract</th><th scope="col">Stock levels</th><th scope="col">Setup evidence</th></tr></thead>
          <tbody>{rows.map(({ row, reason }) => {
            const contract = reason ? null : row.contract;
            const history = putStudyFor(row, data!.screen!.study);
            return <tr key={row.ticker}>
              <th scope="row">
                <strong>{row.ticker}</strong>
                {contract && <span className={styles.odds} title="Options-implied probability of finishing below ask-based breakeven at expiry, before fees">{percent(contract.probability)} implied</span>}
                <small>{row.name}</small>
              </th>
              <td>
                {contract ? <>
                  <strong className={styles.ready}>Buy {price(market, contract.strike)} put</strong>
                  <span>Expires {contract.expiry}</span>
                  <small>Ask {price(market, contract.ask)} · Max premium loss {price(market, contract.maxLoss)}</small>
                  <small>Stock at quote {price(market, contract.spot)}</small>
                  <small>Expiry breakeven {price(market, contract.breakEven)} · Quote {new Date(contract.checkedAt).toLocaleString()}</small>
                </> : <><strong>Watch</strong><small>{reason}</small></>}
              </td>
              <td>
                <span>Last close {price(market, row.price)}</span>
                <small>Trigger below {price(market, row.trigger)} · Stop at {price(market, row.stop)}</small>
                {row.support != null && <small>Support {price(market, row.support)} · {row.roomR?.toFixed(1)}R from close</small>}
              </td>
              <td>
                <strong>{PUT_SETUPS[row.id]}{row.attempt ? ` · attempt ${row.attempt}` : ''}</strong>
                <small>{history.recent.n ? `${percent(history.recent.wins / history.recent.n)} stock replay wins · ${history.recent.n} recent trades` : 'No recent qualifying replay trades'}</small>
                {evidence && <details>
                  <summary>Review the evidence</summary>
                  <small>Recent window from {data!.screen!.recentFrom}. All available history: {history.all.n} filled stock simulations.</small>
                  {history.recent.n > 0 && <small>Recent average {(history.recent.sumR / history.recent.n).toFixed(2)}R after modeled costs.</small>}
                  {history.priorHighCover.n > 0 && <small>Matched exit test ({history.priorHighCover.n} trades). Five-session average {(history.fiveDayMatched.sumR / history.fiveDayMatched.n).toFixed(2)}R. Prior-high cover {(history.priorHighCover.sumR / history.priorHighCover.n).toFixed(2)}R.</small>}
                  {contract && <small>{contract.source} · Open interest {contract.oi} · Spread {contract.spreadPct.toFixed(1)}%</small>}
                  <small>Completed-month weakness {row.monthlyWeak == null ? 'unknown' : row.monthlyWeak ? 'present' : 'absent'}</small>
                  <small>{row.nextEarnings ? `Known earnings ${row.nextEarnings}` : 'No earnings date found in the covered calendar'}</small>
                </details>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {evidence && data?.screen && <details className={styles.method}>
        <summary>Backtest results by setup</summary>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Setup</th><th scope="col">All stock trades</th><th scope="col">Latest year</th><th scope="col">Matched exit comparison</th></tr></thead>
            <tbody>{Object.entries(PUT_SETUPS).map(([id, name]) => {
              const { all, recent, fiveDayMatched, priorHighCover } = data.screen!.study[id as PutSetup];
              return <tr key={id}><th scope="row">{name}</th>
                <td>{describeReplay(all)}</td><td>{describeReplay(recent)}</td>
                <td>{priorHighCover.n ? `${priorHighCover.n} trades · five-day ${meanR(fiveDayMatched)} · prior-high ${meanR(priorHighCover)}` : 'No matched trades'}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </details>}
      <details className={styles.method}>
        <summary>How the estimate and replay work</summary>
        <p>Implied profit means the stock finishes below strike minus the quoted ask at expiry. It uses the contract’s implied volatility and the quoted stock price, before fees. Verify the trigger, ask and earnings date with your broker before entry.</p>
        <p>The historical replay covers up to five years from the current scan universe. It uses completed bars, the next open, an adverse gap-through stop, a five-session exit, and 0.20% round-trip costs. The latest year must have at least 30 fills and positive average payoff, and full-history payoff must also be positive. The evidence view also compares a cover at the next open after a close above the prior high, capped at 20 sessions. Historical option quotes and delisted names are outside this replay.</p>
      </details>
    </section>
  );
}

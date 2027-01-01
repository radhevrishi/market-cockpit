'use client';
import { ipoWinnerHref } from '@/lib/screener/ipo-winner-route';
import { useDecisionPulse } from './useDecisionPulse';
import styles from './HomeIpoReclaims.module.css';

type Market = 'IN' | 'US';
function date(iso: string) {
  return new Date(iso + 'T12:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function Session({market}: {market: Market}) {
  const {p,failed} = useDecisionPulse(market);
  const hits = p?.sessionReclaims;
  const price = (x: number) => (market === 'IN' ? '₹' : '$') +
    x.toLocaleString(market === 'IN' ? 'en-IN' : 'en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const status = failed ? 'Update unavailable · retrying' :
    !p ? 'Checking latest close…' :
    !hits || !p.checked ? 'Waiting for verified closes' :
    hits.length ? hits.length + ' new' : 'No new reclaims found';
  return <section className={styles.market} aria-label={(market === 'IN' ? 'India' : 'US') + ' IPO VWAP reclaims'}>
    <div className={styles.line}>
      <strong>{market === 'IN' ? 'India' : 'US'}{p && ' · ' + date(p.session)}</strong>
      <span>{status}</span>
      <a href={ipoWinnerHref(market)}>30 days{p?.checked && !failed ? ' · ' + p.active : ''} →</a>
    </div>
    {!failed && p && hits && !!hits.length && <>
      <ul className={styles.names}>
        {hits.map(h => <li key={h.t}>
          <a href={ipoWinnerHref(market,h.t)}>
            {h.t} <b>{h.pct < 0.01 ? '<0.01' : '+' + h.pct.toFixed(2)}%</b>
          </a>
        </li>)}
      </ul>
      <details>
        <summary>Check prior and latest closes vs VWAP</summary>
        {hits.map(h => <div className={styles.proof} key={h.t}>
          <strong>{h.t}</strong> · Anchor {h.anchor} · {h.source}<br/>
          {date(h.previous)} · close {price(h.previousClose)} vs VWAP {price(h.previousVwap)}<br/>
          {date(h.day)} · close {price(h.close)} vs VWAP {price(h.vwap)}
        </div>)}
      </details>
    </>}
    {!failed && p && p.checked < p.total && <small>{p.checked.toLocaleString('en-IN')} of {p.total.toLocaleString('en-IN')} checked</small>}
  </section>;
}

export default function HomeIpoReclaims({scope}: {scope: Market | 'BOTH'}) {
  return <section aria-label="IPO VWAP reclaims" className={styles.box} data-testid="home-ipo-reclaims">
    <div className={styles.line}>
      <h2>IPO VWAP reclaims</h2>
      <span>% above IPO VWAP at the latest close · Command Center · No EMA or stage filter</span>
    </div>
    <div className={styles.grid}>
      {scope !== 'US' && <Session market="IN" />}
      {scope !== 'IN' && <Session market="US" />}
    </div>
  </section>;
}

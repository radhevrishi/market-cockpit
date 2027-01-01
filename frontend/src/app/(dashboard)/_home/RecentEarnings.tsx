'use client';
import { useEffect, useState } from 'react';
import { earningsLens } from '@/lib/earnings-lens';
import { visibleUpdates } from '@/lib/visible-updates';
import { homeVerdicts, verdictFigures, verdictHref } from '@/lib/home-verdicts';
import type { RecentVerdict, RecentVerdictsAnswer } from '@/lib/recent-verdicts';
import styles from './RecentEarnings.module.css';

export function useRecentEarnings(enabled: boolean) {
  const [data, setData] = useState<RecentVerdictsAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    return visibleUpdates(async signal => {
      try {
        const res = await fetch('/api/v1/earnings/recent-verdicts', {
          cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
        });
        if (!res.ok) throw Error();
        const body: RecentVerdictsAnswer = await res.json();
        if (!body?.ok || !Array.isArray(body.rows)) throw Error();
        if (signal.aborted) return false;
        setData(body);
        setFailed(false);
        return true;
      } catch {
        if (!signal.aborted) setFailed(true);
        return false;
      }
    }, 45_000);
  }, [enabled]);
  return { data, failed };
}

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
function stamp(r: RecentVerdict) {
  const when = r.filing_iso && Date.parse(r.filing_iso);
  const date = day.format(new Date(r.filing_date + 'T00:00:00Z'));
  return when ? date + ' · ' + clock.format(when) + ' IST' : date;
}

const preview = 3;
export default function RecentEarnings({ feed: { data, failed }, held, watched }: {
  feed: ReturnType<typeof useRecentEarnings>;
  held: ReadonlySet<string>;
  watched: (ticker: string) => boolean;
}) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const rows = homeVerdicts(data?.rows || [], query, held, watched);
  const status = failed ? (data ? 'Refresh failed. Showing the last results.' : 'Results unavailable. Retrying…')
    : !data ? 'Checking filings…' : !data.feedOk ? 'Latest filings may be delayed.'
    : !data.rows.length ? 'No filings in the last 3 days.' : '';
  return (
    <section id="recent-earnings" style={{scrollMarginTop:100}} className={styles.wrap} aria-label="Latest India earnings">
      <div className={styles.header}>
        <h2>Latest earnings · India</h2>
        <span role="status" className={failed || data?.feedOk === false ? styles.warn : undefined}>{status}</span>
        {((data?.rows.length ?? 0) > preview || query) && <input type="search" aria-label="Find recent earnings"
          placeholder="Ticker or company" value={query} onChange={e => setQuery(e.target.value)} />}
        {rows.length > preview && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : 'Show all ' + rows.length}
        </button>}
        <a href="/earnings-opportunities">Earnings Opportunities →</a>
      </div>
      <div className={styles.rows} aria-live="polite">
        {query && !rows.length && <span>No match in the last 3 days.</span>}
        {(all ? rows : rows.slice(0, preview)).map(r => {
          const key = encodeURIComponent(r.ticker);
          const figures = verdictFigures(r);
          const lens = r.tier && !r.revised && earningsLens({t:r.ticker,sg:r.sales_yoy_pct??undefined,pg:r.net_profit_yoy_pct??undefined,eg:r.eps_yoy_pct??undefined,turn:r.turn});
          return (
            <article key={r.ticker + r.filing_date} className={styles.row}>
              <div className={styles.grade}>
                <a title={r.company} href={verdictHref(r)}>{r.ticker}</a>
                <strong data-tier={r.tier}>{r.tier || 'Awaiting grade'}</strong>
                {r.tier && r.composite_score != null && <span>Score {r.composite_score}</span>}
                {held.has('IN:' + r.ticker) ? <small>Held</small> : watched(r.ticker) && <small>Watchlist</small>}
              </div>
              <div className={styles.meta}>
                {r.revised && <b>Revised</b>}{r.quarter && <span>{r.quarter}</span>}
                <time dateTime={r.filing_iso || r.filing_date}>{stamp(r)}</time>
                {r.filing_url && /^https:\/\//i.test(r.filing_url) && (
                  <a href={r.filing_url} target="_blank" rel="noopener noreferrer">Filing →</a>
                )}
              </div>
              {figures && <span className={styles.figures}>{figures}</span>}
              {r.conviction && r.tier && <a href={'/watchlists?tab=conviction&ticker=' + key}>Conviction Beats →</a>}
              {lens && (lens.lane==='split'||lens.lane==='recovery'||r.turn==='toloss') &&
                <span className={styles.reason}><b>Check next</b> · {lens.check} <a href={'/command-center?view=calls&market=IN&ticker='+key}>Review calls →</a></span>}
              {r.reason && <span className={styles.reason}>{r.reason}</span>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

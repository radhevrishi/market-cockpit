'use client';

import { useEffect, useState } from 'react';
import { decisionLookup, setDecision, type Decision } from '@/lib/decisions';
import type { Candidate, Lens, Research } from '@/lib/ai-screeners/research';
import type { Mkt } from '@/lib/ai-screeners/core';
import styles from './research.module.css';

const names = { PROOF: 'Execution Proof', CASH: 'Cash-backed Acceleration' };
const date = (d: string) => !Number.isFinite(Date.parse(d)) ? 'Unknown' : new Date(d).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const change = (n: number | null) => n == null ? 'Unknown' : (n > 0 ? '+' : '') + n + ' pts';

function Result({ row, market, status }: { row: Candidate; market: Mkt; status?: Decision['status'] }) {
  const f = row.filing;
  const firstGap = row.tests.find(c => c.ok !== true);
  const title = f ? (f.stage === null ? '' : 'Stage ' + f.stage + ' · ') + f.phase : change(row.growth) + ' sales acceleration';
  return (
    <details className={styles.card}>
      <summary>
        <span><b>{row.ticker}</b> {status && <small>{status}</small>}<span className={styles.sub}>{row.company}</span></span>
        <span>{title}<span className={styles.sub}>{f ? f.total + '/11 evidence · ' + f.patterns.length + ' drivers · Radar ' + f.tier : row.industry}</span></span>
        <span className={row.pass ? styles.good : styles.warn}>{row.pass ? 'Pass' : 'Review'} · {row.passed}/{row.tests.length}</span>
        <span className={styles.arrow} aria-hidden="true">⌄</span>
      </summary>
      {firstGap && <div className={styles.gap}>{firstGap.ok === null ? 'Missing proof' : 'Unmet rule'} · {firstGap.label}</div>}
      <div className={styles.body}>
        {f && <div className={styles.excerpt}>
          <div>{f.speaker} · {date(f.date)}{f.period && ' · ' + f.period}{f.url && <> · <a href={f.url} target="_blank" rel="noopener noreferrer">Open original filing</a></>}</div>
          {f.quote && <blockquote>{f.quote}</blockquote>}
          <div>Next to verify · {f.next}</div>
          <small>Evidence items · {f.items.length ? f.items.join(' · ') : 'This scan provides a count only.'}</small>
          <small>Strongest evidence · {f.peak || 'Unclassified'} · Check for newer guidance before relying on this excerpt.</small>
        </div>}
        <div className={styles.sub}>Latest quarter · {row.quarter || 'Unspecified'} · FY = fiscal year · Trailing = last 12 months</div>
        {row.tests.map(c => <div key={c.label} className={styles.test}>
          <span className={c.ok ? styles.good : styles.warn}>{c.ok == null ? 'Unknown' : c.ok ? 'Pass' : 'Fail'}</span>
          <span>{c.label}</span><span>{c.value}</span>
        </div>)}
        <div className={styles.bar}>
          <a href={'/charts?t=' + encodeURIComponent(row.ticker) + '&m=' + market}>Chart</a>
          <a href={'/company-lab?add=' + market + ':' + encodeURIComponent(row.ticker)}>Company Lab</a>
          {!status && <button type="button" onClick={() => setDecision({ symbol: row.ticker, company: row.company, market, status: 'WATCH', reason: title })}>Watch</button>}
        </div>
      </div>
    </details>
  );
}

export default function ResearchPanel({ market, view, decisions, india }: {
  market: Mkt; view: Lens; decisions: Record<string, Decision>; india: () => void;
}) {
  const proof = view === 'PROOF';
  const unavailable = proof && market === 'US';
  const [data, setData] = useState<Research | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [review, setReview] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (unavailable) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => { controller.abort(); setError('Request timed out. Retry when the data is ready.'); }, 30000);
    void fetch('/api/v1/ai-screeners/research?market=' + market + '&view=' + view, {
      signal: controller.signal, cache: 'no-store',
    }).then(async response => {
      const result = await response.json();
      if (!response.ok || result.market !== market || result.view !== view || !Array.isArray(result.matches) || !Array.isArray(result.review)) {
        throw Error(result.error || 'Could not verify the returned market and screen.');
      }
      if (!controller.signal.aborted) setData(result);
    }).catch(e => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Data unavailable.');
    }).finally(() => clearTimeout(timeout));
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [market, view, retry, unavailable]);

  if (unavailable) return <div className={styles.panel}><p>Execution Proof uses Indian company filings. Cash-backed Acceleration covers both markets.</p>
    <button type="button" onClick={india}>View India filings</button></div>;
  const visible = (r: Candidate) => decisionLookup(decisions, r.ticker, market)?.status !== 'REJECTED';
  const matches = data?.matches.filter(visible) ?? [];
  const near = data?.review.filter(visible) ?? [];
  const rows = (review ? near : matches).filter(r => (r.ticker + ' ' + r.company).toLowerCase().includes(query.trim().toLowerCase()));
  return <section className={styles.panel} aria-label={names[view]}>
    <h2>{names[view]}</h2>
    <p>{proof ? 'Which companies have moved from announcements to execution, with financial results to back it up?'
      : 'Which companies are growing sales faster while protecting cash flow, margins and returns on capital?'}</p>
    <details className={styles.rules}>
      <summary>How a company qualifies</summary>
      {proof ? <><p>India only. A 90-day Radar scan of up to 1,000 ranked companies must find a dated, attributable company excerpt, an estimated stage of 3–7, at least 5 of 11 evidence items and 3 distinct drivers with at least two mentions each. Margin and mix count once, as do capacity and utilisation. Perception never counts. All six Radar checks must pass. Radar can still rate the company Watch. The 11-item count includes narrative signals. Repeated mentions in one filing can be related.</p>
        <p>Stage 3 requires facility readiness, 4 customer qualification, 5 a first order and 6 first revenue. Stage 7 also requires quarterly sales growth ≥20% and at least 5 points above trailing growth. This last test uses company-wide sales as a proxy for acceleration. Stages are estimates.</p></>
        : <p>Quarterly sales growth must be at least 20% and beat trailing sales growth by 5 percentage points. Quarterly EPS growth must be at least 20%, net margin positive and debt/equity between 0 and 0.8. Growth rates compare with a year earlier.</p>}
      <p>Five further checks require trailing sales growth ≥15%, operating margin ≥10% without deterioration, positive cash margin, stable or rising annual ROCE ≥12%, and P/E 4–40 with PEG ≤2. Operating margin and annual ROCE are proxies for EBITDA margin and incremental ROIC.</p>
      <p>{market === 'IN' ? 'India · ₹300–30,000 crore market cap, ₹2 crore daily turnover. Cash margin uses annual operating plus investing cash flows divided by sales, up to 550 days old. Asset sales may inflate it.' : 'USA · $200M–$10B market cap, $2M daily turnover. Cash margin uses trailing operating cash flow less capex divided by sales, up to 200 days old.'} Turnover is estimated from price and 30-day average volume. Financial firms and unknown liquidity are excluded.</p>
      <p>Every check must pass. Review shows up to 50 companies missing one or two checks. Ranked by checks passed, then evidence breadth where available, then sales acceleration. Logbook rejections are hidden. These research filters have not been backtested and do not add votes to Convergence.</p>
    </details>
    {error ? <div role="alert">{error} <button type="button" onClick={() => { setError(''); setRetry(n => n + 1); }}>Retry</button></div>
      : !data ? <p role="status">{proof ? 'Checking filing evidence against financial results…' : 'Comparing quarterly and annual results…'}</p>
      : <>
        <div className={styles.bar}>
          <button type="button" aria-pressed={!review} onClick={() => setReview(false)}>Passes · {matches.length}</button>
          <button type="button" aria-pressed={review} onClick={() => setReview(true)}>Review · {near.length}</button>
          <input type="search" aria-label="Filter results by ticker or company" placeholder="Ticker or company" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <p className={styles.sub}>{data.evaluated.toLocaleString()} of {data.eligible.toLocaleString()} eligible companies {proof ? 'matched to Radar filings' : 'checked'} · Snapshot {date(data.snapshot)}{data.radar && ' · Radar ' + date(data.radar)} · {data.omitted} outside displayed lists</p>
        {!rows.length && <p role="status">{query.trim() ? 'No matching results in this list.' : !data.evaluated ? 'No eligible companies with coverage in this scan.' : review ? 'No visible near misses.' : 'No visible passes. Open Review to inspect the missing checks.'}
          {!query.trim() && !review && data.topGap && <> Most common gap among the companies checked was “{data.topGap.label}” ({data.topGap.count.toLocaleString()} of {data.evaluated.toLocaleString()}).</>}
        </p>}
        {rows.map(r => <Result key={r.ticker} market={market} row={r} status={decisionLookup(decisions, r.ticker, market)?.status} />)}
      </>}
  </section>;
}

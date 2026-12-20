'use client';

import { useEffect, useState } from 'react';
import { decisionLookup, setDecision, type Decision } from '@/lib/decisions';
import type { PatCandidate, PatResearch } from '@/lib/ai-screeners/pat-runway';
import styles from './research.module.css';

const money = (cr: number) => `₹${cr.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr`;
const date = (stamp: string) => new Date(stamp).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });

function Candidate({ row, position, status }: { row: PatCandidate; position: number; status?: Decision['status'] }) {
  const ticker = encodeURIComponent(row.ticker);
  return (
    <details className={styles.card}>
      <summary>
        <span><b>{position}. {row.ticker}</b> {status && <small>{status}</small>}<span className={styles.sub}>{row.company}</span></span>
        <span>{row.theme}<span className={styles.sub}>{money(row.patCr)} trailing PAT · {row.needed5y.toFixed(1)}% CAGR needed over 5 years</span></span>
        <span className={row.tier === 'Evidence-backed' && !row.stretched ? styles.good : styles.warn}>
          {row.tier} · {row.score}<span className={styles.sub}>{row.stretched ? 'Price looks stretched' : row.quarter}</span>
        </span>
        <span className={styles.arrow} aria-hidden="true">⌄</span>
      </summary>
      <div className={styles.gap}>{row.next}</div>
      <div className={styles.body}>
        <p><b>Path to ₹1,000 Cr PAT</b> · {row.needed3y.toFixed(1)}% CAGR over 3 years or {row.needed5y.toFixed(1)}% over 5 years. At today’s trailing net margin, the business would need about {money(row.salesAtGoalCr)} in annual sales.</p>
        <div className={styles.sub}>
          {row.basis} accounts · Four quarters through {row.quarter} · P/E {row.pe == null ? 'unknown' : `${row.pe.toFixed(1)}×`}
        </div>
        {row.checks.map(check => <div key={check.label} className={styles.test}>
          <span>{check.points}/{check.max}</span><span>{check.label}</span><span>{check.detail}</span>
        </div>)}
        {row.evidence.length > 0 && <div className={styles.excerpt}>
          {row.evidence.map(e => <div key={e.type}>
            {e.type} · {date(e.date)} · {e.text}{e.url && <> · <a href={e.url} target="_blank" rel="noopener noreferrer">Source</a></>}
          </div>)}
        </div>}
        <div className={styles.bar}>
          <a href={`/charts?t=${ticker}&m=IN`}>Chart</a>
          <a href={`/company-lab?add=IN:${ticker}`}>Company Lab</a>
          {!status && <button type="button" onClick={() => setDecision({
            symbol: row.ticker, company: row.company, market: 'IN', status: 'WATCH', reason: row.next,
          })}>Watch</button>}
        </div>
      </div>
    </details>
  );
}

export default function PatRunwayPanel({ decisions }: { decisions: Record<string, Decision> }) {
  const [data, setData] = useState<PatResearch | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(() => { request.abort(); setError('The screen took too long to load.'); }, 30_000);
    void fetch('/api/v1/ai-screeners/research?market=IN&view=PAT', { cache: 'no-store', signal: request.signal })
      .then(async r => {
        const result = await r.json();
        if (!r.ok || result.view !== 'PAT' || result.market !== 'IN' || !Array.isArray(result.rows)) {
          throw new Error(result.error || 'Could not load the PAT shortlist.');
        }
        if (!request.signal.aborted) setData(result);
      }).catch(e => { if (!request.signal.aborted) setError(e instanceof Error ? e.message : 'Data unavailable.'); })
      .finally(() => clearTimeout(timeout));
    return () => { request.abort(); clearTimeout(timeout); };
  }, [retry]);

  const visible = (data?.rows ?? []).filter(r => decisionLookup(decisions, r.ticker, 'IN')?.status !== 'REJECTED');
  const filter = query.trim().toLowerCase();
  const rows = visible.filter(r => `${r.ticker} ${r.company} ${r.theme}`.toLowerCase().includes(filter));
  return (
    <section className={styles.panel} aria-labelledby="pat-runway-title">
      <h2 id="pat-runway-title">₹1,000 Cr PAT Runway</h2>
      <p>India · ₹100–400 Cr trailing PAT · up to 40 companies ranked by evidence</p>
      <details className={styles.rules}>
        <summary>How the shortlist works</summary>
        <p>Trailing PAT uses four reported quarters from the same set of accounts. The screen checks sector demand, growth and margins, debt and cash conversion, company filings and verified management delivery. A sector label alone leaves the demand thesis open.</p>
        <p>Companies need at least ₹2 Cr in estimated daily turnover. The ranking flags cyclical earnings and stretched prices. The 3- and 5-year figures show the PAT growth needed to reach ₹1,000 Cr.</p>
      </details>
      {error ? <div role="alert">{error} <button type="button" onClick={() => { setError(''); setRetry(n => n + 1); }}>Retry</button></div>
        : !data ? <p role="status">Reading Indian company accounts and filings…</p>
        : <>
          <div className={styles.bar}>
            <span className={styles.sub}>{visible.length} companies · Snapshot {date(data.snapshot)}{!data.intelAt && ' · Recent filing signals unavailable'}</span>
            <input type="search" aria-label="Find a company or theme" placeholder="Find a company or theme" value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          {!rows.length && <p role="status">{filter ? 'No company or theme matches that search.' : 'No companies meet the current evidence and financial checks.'}</p>}
          {rows.map(r => <Candidate key={r.ticker} row={r} position={visible.indexOf(r) + 1} status={decisionLookup(decisions, r.ticker, 'IN')?.status} />)}
        </>}
    </section>
  );
}

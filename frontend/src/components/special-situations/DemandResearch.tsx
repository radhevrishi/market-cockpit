'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Check, ChevronRight, GitCompare, RefreshCw, Search, X } from 'lucide-react';
import NavLink from '@/components/NavLink';
import { fmtChokeCap, type ChokeRegion } from '@/lib/choke-themes/core';
import { validFor } from '@/lib/instrument-id';
import { DEMAND_LANES, type DemandBoard, type DemandIdea, type DemandLane } from '@/lib/special-sit-demand';
import {
  demandIdeaKey, evidenceLink, isDemandReviewKey, readDemandReviews, saveDemandReview, type DemandDecision, type DemandReview,
} from '@/lib/special-sit-demand-reviews';
import styles from './DemandResearch.module.css';

const DECISION_LABEL: Record<DemandDecision, string> = {
  shortlist: 'Shortlisted',
  reviewed: 'Review complete',
  pass: 'Passed',
};

const CASE_TIMELINE = [
  {
    date: '24 Feb 2025', title: 'The separation creates a standalone NAND business',
    detail: 'Sandisk begins regular trading on Nasdaq after the Western Digital separation. The event makes the flash business easier to evaluate on its own.',
    source: 'SEC separation filing', url: 'https://www.sec.gov/Archives/edgar/data/2023554/000119312525033383/d847507d8k.htm',
  },
  {
    date: '6 Nov 2025', title: 'Datacenter demand starts showing up in sales',
    detail: 'Sandisk reports 26% sequential growth in datacenter revenue. Two hyperscalers are in qualification, a milestone to monitor for deployments.',
    source: 'Fiscal Q1 2026 results', url: 'https://investor.sandisk.com/news-releases/news-release-details/sandisk-reports-fiscal-first-quarter-2026-financial-results',
  },
  {
    date: '29 Jan 2026', title: 'Enterprise SSD deployments and product mix support follow-through',
    detail: 'Management reports accelerated enterprise SSD deployments and describes aligning supply with demand. Pricing, capacity additions and customer conversion remain important checks.',
    source: 'Fiscal Q2 2026 results', url: 'https://investor.sandisk.com/news-releases/news-release-details/sandisk-reports-fiscal-second-quarter-2026-financial-results',
  },
];

const pct = (value: number | null, unit = '%') => value === null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(1)}${unit}`;
const pe = (value: number | null) => value !== null && value > 0 ? `${value.toFixed(1)}×` : '—';
const dateLabel = (iso: string | null) => iso && Number.isFinite(Date.parse(iso))
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso))
  : 'Unavailable';
const dailyValue = (idea: DemandIdea) => idea.liquidity === null ? '—' : idea.market === 'US'
  ? `$${(idea.liquidity / 1e6).toFixed(1)}M` : `₹${(idea.liquidity / 1e7).toFixed(1)} Cr`;

function chartSymbol(idea: DemandIdea) {
  if (idea.market === 'US') return idea.ticker;
  return `${idea.ticker}.${idea.exchange === 'BSE' ? 'BO' : 'NS'}`;
}

async function fetchDemand(market: ChokeRegion, signal: AbortSignal, symbol?: string): Promise<DemandBoard> {
  const params = new URLSearchParams({ market });
  if (symbol) params.set('symbol', symbol);
  const response = await fetch(`/api/v1/special-situations/demand?${params}`, { signal });
  if (!response.ok) throw new Error(response.status === 401 ? 'Sign in again to continue.' : 'The research snapshot could not be read.');
  return response.json();
}

function HistoricalCase() {
  return (
    <details className={styles.case}>
      <summary>SanDisk case study <span>Separation, demand, follow-through</span></summary>
      <ol className={styles.timeline}>
        {CASE_TIMELINE.map(step => (
          <li key={step.date}>
            <time>{step.date}</time>
            <strong>{step.title}</strong>
            <p>{step.detail}</p>
            <a href={step.url} target="_blank" rel="noopener noreferrer">{step.source} <ArrowUpRight size={13} aria-hidden /></a>
          </li>
        ))}
      </ol>
    </details>
  );
}

function ReviewEditor({ idea, saved, onSaved }: { idea: DemandIdea; saved?: DemandReview; onSaved: () => void }) {
  const [decision, setDecision] = useState<DemandDecision>(saved?.decision ?? 'shortlist');
  const [proof, setProof] = useState(saved?.evidenceUrl ?? '');
  const [next, setNext] = useState(saved?.nextCheck ?? '');
  const [notes, setNotes] = useState(saved?.notes ?? '');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const proofRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('');
    setError('');
    const link = evidenceLink(proof.trim());
    if ((proof.trim() || decision === 'reviewed') && !link) {
      setError('Add an HTTPS link to the original evidence before completing the review.');
      proofRef.current?.focus();
      return;
    }
    if (decision === 'reviewed' && !next.trim()) {
      setError('Record the next proof point or what would invalidate the thesis.');
      nextRef.current?.focus();
      return;
    }
    try {
      saveDemandReview(localStorage, {
        market: idea.market, ticker: idea.ticker, company: idea.company,
        decision, evidenceUrl: link ?? '', nextCheck: next.trim(), notes: notes.trim(), updatedAt: new Date().toISOString(),
      });
      onSaved();
      setStatus('Review saved in this browser.');
    } catch { setError('Browser storage is unavailable. Your draft is still in the form.'); }
  }

  return (
    <form className={styles.editor} aria-label={`Research review for ${idea.ticker}`} onSubmit={submit} noValidate>
      <div className={styles.editorGrid}>
        <label>Decision
          <select value={decision} onChange={event => setDecision(event.target.value as DemandDecision)}>
            {Object.entries(DECISION_LABEL).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        <label>Primary evidence
          <input ref={proofRef} type="url" inputMode="url" value={proof} onChange={event => setProof(event.target.value)} placeholder="Link to a filing or company release" />
        </label>
      </div>
      <label>Next proof point or thesis breaker
        <input ref={nextRef} value={next} maxLength={400} onChange={event => setNext(event.target.value)} placeholder="What would strengthen or break the case?" />
      </label>
      <label>Valuation and thesis notes
        <textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={1500} rows={2} placeholder="What growth and margins does the price imply?" />
      </label>
      <div className={styles.saveRow}>
        <button type="submit" className={styles.primary}>Save review</button>
        {status ? <span role="status"><Check size={14} aria-hidden /> {status}</span>
          : saved ? <span>Updated {dateLabel(saved.updatedAt)}</span> : <span>Saved in this browser</span>}
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </form>
  );
}

function IdeaDetail({ idea, focus, saved, reviewsReady, onSaved, inCompare, compare }: {
  idea: DemandIdea;
  focus: boolean;
  saved?: DemandReview;
  reviewsReady: boolean;
  onSaved: () => void;
  inCompare: boolean;
  compare: () => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const f = idea.facts;
  useEffect(() => {
    if (focus) {
      titleRef.current?.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 979px)').matches) titleRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [idea.ticker, idea.market, focus]);

  const metrics = [
    ['Quarterly sales YoY', pct(f.revQ)], ['Full-year sales YoY', pct(f.revA)], ['Growth gap', pct(idea.acceleration, ' pp')],
    ['Quarterly EPS YoY', pct(f.epsQ)], ['Operating margin TTM', pct(f.opm)], ['P/E TTM', pe(f.pe)],
  ];

  return (
    <section className={styles.detail} aria-label={`Evidence for ${idea.ticker}`}>
      <div className={styles.detailHead}>
        <div>
          <div className={styles.detailMeta}><span className={styles.badge} data-lane={idea.lane}>{DEMAND_LANES[idea.lane]}</span>{idea.industry && <span>{idea.industry}</span>}</div>
          <h2 tabIndex={-1} ref={titleRef}>{idea.ticker} <span>{idea.company}</span></h2>
          <p>{idea.quarter ? `Reported period ${idea.quarter}` : 'Reporting period unavailable'} · {fmtChokeCap(f.mc, idea.market)} market cap</p>
        </div>
        <div className={styles.detailActions}>
          <button type="button" aria-pressed={inCompare} onClick={compare}>{inCompare ? 'In comparison' : 'Add to comparison'}</button>
          <NavLink className={styles.sourceLink} href={`/stock-sheet?ticker=${encodeURIComponent(chartSymbol(idea))}&market=${idea.market === 'US' ? 'us' : 'india'}`}>
            Company page <ArrowUpRight size={14} aria-hidden />
          </NavLink>
          <NavLink className={styles.sourceLink} href={`/special-situations?tab=all&market=${idea.market}&issuer=${encodeURIComponent(idea.ticker)}`}>
            Issuer events <ChevronRight size={14} aria-hidden />
          </NavLink>
        </div>
      </div>
      <dl className={styles.metrics}>
        {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <p className={styles.peer}>Price {pct(f.p3m)} in 3 months · {pct(f.p1y)} in 1 year · Daily traded value {dailyValue(idea)}</p>
      {idea.peers && <p className={styles.peer}>{idea.peers.accelerating} of {idea.peers.total} industry peers show faster quarterly sales growth.</p>}

      {idea.thesis && (
        <div className={styles.thesis}>
          <div className={styles.thesisHead}><h3>{idea.thesis.theme}</h3><span>{idea.thesis.fresh ? 'Theme research' : 'Older theme research'}</span></div>
          <dl>
            <div><dt>Demand driver</dt><dd>{idea.thesis.demand}</dd></div>
            <div><dt>Supply constraint</dt><dd>{idea.thesis.constraint || 'Evidence to collect'}</dd></div>
            <div><dt>Company exposure</dt><dd>{idea.thesis.product || idea.thesis.exposure.toLowerCase()}</dd></div>
            {idea.thesis.next && <div><dt>Next milestone</dt><dd>{idea.thesis.next}</dd></div>}
            {idea.thesis.invalidation && <div><dt>What breaks the thesis</dt><dd>{idea.thesis.invalidation}</dd></div>}
          </dl>
          <NavLink href="/bottleneck-workbench" className={styles.sourceLink}>Open bottleneck research <ChevronRight size={14} aria-hidden /></NavLink>
        </div>
      )}

      <div className={styles.evidence}>
        <div><h3>Evidence to review</h3><ul>{idea.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>
        {idea.risks.length > 0 && <div><h3>Risks and price stretch</h3><ul>{idea.risks.map(risk => <li key={risk}>{risk}</li>)}</ul></div>}
      </div>

      {reviewsReady && <details className={styles.review} key={demandIdeaKey(idea)}>
        <summary>Your review{saved && <span>{DECISION_LABEL[saved.decision]}</span>}</summary>
        <ReviewEditor idea={idea} saved={saved} onSaved={onSaved} />
      </details>}
    </section>
  );
}

function Comparison({ ideas, onRemove }: { ideas: DemandIdea[]; onRemove: (idea: DemandIdea) => void }) {
  if (ideas.length === 0) return null;
  const rows: Array<[string, (idea: DemandIdea) => string]> = [
    ['Evidence tier', i => DEMAND_LANES[i.lane]],
    ['Sales growth gap', i => pct(i.acceleration, ' pp')],
    ['Quarterly EPS YoY', i => pct(i.facts.epsQ)],
    ['Operating margin TTM', i => pct(i.facts.opm)],
    ['Free cash flow margin TTM', i => pct(i.facts.fcfm)],
    ['P/E TTM', i => pe(i.facts.pe)],
    ['1-year price move', i => pct(i.facts.p1y)],
    ['What to check next', i => i.thesis?.next || i.reasons[0] || 'Check the latest company release'],
  ];
  return (
    <section className={styles.comparison} aria-labelledby="demand-compare-title">
      <h2 id="demand-compare-title" tabIndex={-1}>Compare research leads</h2>
      <div className={styles.tableScroll}>
        <table>
          <thead><tr><th scope="col">Evidence</th>{ideas.map(i => <th key={demandIdeaKey(i)} scope="col">
            <div>{i.ticker} <small>{i.market}</small><button type="button" className={styles.iconButton} onClick={() => onRemove(i)} aria-label={`Remove ${i.ticker} from comparison`}><X size={15} aria-hidden /></button></div>
          </th>)}</tr></thead>
          <tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>{ideas.map(i => <td key={demandIdeaKey(i)}>{value(i)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

export default function DemandResearch() {
  const searchParams = useSearchParams();
  const market: ChokeRegion = searchParams?.get('market') === 'IN' ? 'IN' : 'US';
  const pinned = searchParams?.get('idea')?.toUpperCase() ?? '';
  const [lane, setLane] = useState<DemandLane | 'all'>('all');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [visible, setVisible] = useState(12);
  const [focus, setFocus] = useState(false);
  const [compared, setCompared] = useState<DemandIdea[]>([]);
  const [storedReviews, setStoredReviews] = useState<DemandReview[] | null>(null);
  const reviews = storedReviews ?? [];
  const query = useQuery({ queryKey: ['demand-research', market], queryFn: ({ signal }) => fetchDemand(market, signal), staleTime: 300_000, retry: 1 });
  const heldIdea = query.data?.ideas.find(idea => idea.ticker === pinned);
  const lookup = useQuery({
    queryKey: ['demand-research', market, pinned], queryFn: ({ signal }) => fetchDemand(market, signal, pinned),
    enabled: !heldIdea && validFor(market, pinned), staleTime: 300_000, retry: 1,
  });

  function refreshReviews() {
    try { setStoredReviews(readDemandReviews(localStorage)); } catch { setStoredReviews([]); }
  }

  useEffect(() => {
    refreshReviews();
    const update = (event: StorageEvent) => { if (isDemandReviewKey(event.key)) refreshReviews(); };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);

  function openIdea(nextMarket: ChokeRegion, ticker?: string) {
    const url = new URL(window.location.href);
    url.searchParams.set('market', nextMarket);
    if (ticker) url.searchParams.set('idea', ticker);
    else url.searchParams.delete('idea');
    window.history.replaceState(null, '', url);
  }

  function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ticker = search.trim().toUpperCase();
    if (!validFor(market, ticker)) {
      setNotice('Enter the exact ticker to look up a company outside the list.');
      return;
    }
    setNotice('');
    setFocus(true);
    openIdea(market, ticker);
  }

  function toggleCompare(idea: DemandIdea) {
    const key = demandIdeaKey(idea);
    if (compared.some(i => demandIdeaKey(i) === key)) {
      setCompared(compared.filter(i => demandIdeaKey(i) !== key));
      setNotice('');
    } else if (compared.length < 3) {
      setCompared([...compared, idea]);
      setNotice('');
    } else setNotice('Remove a company from the comparison before adding another.');
  }

  const data = query.data;
  const text = search.trim().toLowerCase();
  const matching = (data?.ideas ?? []).filter(i => (lane === 'all' || i.lane === lane)
    && (!text || i.ticker.toLowerCase().includes(text) || i.company.toLowerCase().includes(text) || i.industry?.toLowerCase().includes(text)));
  const selected = pinned ? heldIdea ?? lookup.data?.lookup : matching[0];
  const saved = selected ? reviews.find(r => demandIdeaKey(r) === demandIdeaKey(selected)) : undefined;

  return (
    <div className={styles.workspace}>
      <section className={styles.intro} aria-labelledby="demand-research-title">
        <div>
          <h2 id="demand-research-title">Demand Research</h2>
          <p>Find demand that is turning into earnings. Compare the evidence, valuation, and next milestone.</p>
        </div>
        <div className={styles.source}>
          <span>Screener snapshot <strong>{dateLabel(data?.snapshotAt ?? null)}</strong></span>
          <span>Theme research <strong>{dateLabel(data?.researchAt ?? null)}</strong></span>
          <button type="button" className={styles.iconButton} aria-label="Refresh research data" disabled={query.isFetching} onClick={() => { void query.refetch(); if (pinned && !heldIdea) void lookup.refetch(); }}>
            <RefreshCw size={17} aria-hidden />
          </button>
        </div>
      </section>

      <div className={styles.controls}>
        <div className={styles.segment} role="group" aria-label="Research market">
          {(['US', 'IN'] as const).map(m => <button key={m} type="button" aria-pressed={m === market} onClick={() => {
            if (m === market) return;
            setSearch(''); setLane('all'); setVisible(12); setNotice(''); setFocus(false); openIdea(m);
          }}>{m === 'US' ? 'United States' : 'India'}</button>)}
        </div>
        {compared.length > 0 && <a className={styles.compareLink} href="#demand-compare-title"><GitCompare size={16} aria-hidden /> Compare {compared.length}</a>}
        {reviews.length > 0 && <a className={styles.compareLink} href="#demand-saved-title">Saved research</a>}
        <form className={styles.search} onSubmit={lookUp}>
          <Search size={16} aria-hidden />
          <input type="search" aria-label="Filter research by ticker or company" placeholder="Ticker or company" value={search} onChange={event => { setSearch(event.target.value); setVisible(12); setNotice(''); }} />
          <button type="submit" disabled={!search.trim()}>Look up ticker</button>
        </form>
      </div>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {query.isError && <p role="alert" className={styles.notice}>{query.error.message} <button type="button" onClick={() => void query.refetch()}>Retry</button></p>}
      {data && (!data.snapshotAt || data.snapshotStale || !data.researchCurrent) && (
        <p className={styles.notice} role="status">{!data.snapshotAt
          ? 'The screener snapshot is unavailable for this market.'
          : data.snapshotStale
            ? 'The screener snapshot is more than five days old. Refresh the figures before completing a review.'
            : 'Current bottleneck research is unavailable for this market. Verify the demand and supply story for each lead.'}</p>
      )}

      <div className={styles.board}>
        <section className={styles.list} aria-label="Demand research leads">
          <div className={styles.listHead}>
            <h2>Research leads</h2>
            {data && <span>{data.covered.toLocaleString()} listings screened</span>}
          </div>
          <div className={styles.filters} role="group" aria-label="Filter by evidence tier">
            <button type="button" aria-pressed={lane === 'all'} onClick={() => { setLane('all'); setVisible(12); }}>All leads</button>
            {(Object.keys(DEMAND_LANES) as DemandLane[]).map(l => <button key={l} type="button" aria-pressed={l === lane}
              onClick={() => { setLane(l); setVisible(12); }}>{DEMAND_LANES[l]}{data && <span> {data.counts[l]}</span>}</button>)}
          </div>
          {query.isPending ? <p className={styles.empty} role="status">Reading the screener snapshot…</p> : matching.length === 0 ? (
            <p className={styles.empty}>{search ? 'No listed leads match the filter. Look up an exact ticker to check its evidence.' : 'No leads in this group for this market.'}</p>
          ) : (
            <ul className={styles.ideas}>
              {matching.slice(0, visible).map(i => {
                const key = demandIdeaKey(i);
                const isSelected = selected && demandIdeaKey(selected) === key;
                const inCompare = compared.some(item => demandIdeaKey(item) === key);
                const review = reviews.find(r => demandIdeaKey(r) === key);
                return (
                  <li key={key} className={styles.idea} data-demand-ticker={i.ticker} data-selected={isSelected || undefined}>
                    <button className={styles.pick} type="button" aria-pressed={!!isSelected} aria-label={`Review ${i.ticker}, ${i.company}`}
                      onClick={() => { setFocus(true); openIdea(i.market, i.ticker); }}>
                      <span className={styles.ideaName}><strong>{i.ticker}</strong><span>{i.company}</span></span>
                      <span className={styles.badge} data-lane={i.lane}>{DEMAND_LANES[i.lane]}</span>
                      <span className={styles.ideaNumbers}>Sales {pct(i.facts.revQ)} YoY · EPS {pct(i.facts.epsQ)} YoY{review ? ` · ${DECISION_LABEL[review.decision]}` : ''}</span>
                    </button>
                    <button type="button" aria-pressed={inCompare} className={styles.iconButton} aria-label={`Compare ${i.ticker}`} onClick={() => toggleCompare(i)}><GitCompare size={17} aria-hidden /></button>
                  </li>
                );
              })}
            </ul>
          )}
          {matching.length > visible && <button className={styles.more} type="button" onClick={() => setVisible(visible + 12)}>Show more leads</button>}
          {data && Object.values(data.counts).some(n => n > 18) && <p className={styles.limit}>Top 18 per tier. Use ticker lookup to review any covered company.</p>}
        </section>

        {selected ? <IdeaDetail idea={selected} focus={focus} saved={saved} reviewsReady={storedReviews !== null} onSaved={refreshReviews}
          inCompare={compared.some(i => demandIdeaKey(i) === demandIdeaKey(selected))} compare={() => toggleCompare(selected)} />
          : <p className={styles.empty} role="status">{pinned
            ? !validFor(market, pinned) ? 'This ticker format is unavailable for the selected market.'
              : lookup.isPending ? `Checking ${pinned} in the snapshot…`
                : lookup.isError ? lookup.error.message : `No usable screener record for ${pinned} in this market.`
            : 'Select a lead to see the evidence, risks, and review form.'}</p>}
      </div>

      <Comparison ideas={compared} onRemove={toggleCompare} />

      <section className={styles.saved} aria-labelledby="demand-saved-title">
        <h2 id="demand-saved-title" tabIndex={-1}>Saved research</h2>
        {reviews.length ? <ul>{reviews.map(r => <li key={demandIdeaKey(r)}>
          <button type="button" onClick={() => { setSearch(''); setLane('all'); setFocus(true); openIdea(r.market, r.ticker); }}>
            <strong>{r.ticker}</strong> {r.company} <small>{r.market} · {DECISION_LABEL[r.decision]}</small>
          </button>
          {r.nextCheck && <span>{r.nextCheck}</span>}
          {r.evidenceUrl && <a href={r.evidenceUrl} target="_blank" rel="noopener noreferrer">Saved evidence <ArrowUpRight size={13} aria-hidden /></a>}
        </li>)}</ul> : <p>Save a shortlist entry or a completed review to revisit it here.</p>}
      </section>

      <HistoricalCase />

      <details className={styles.method}>
        <summary>How the screen works</summary>
        <p>Quarterly and full-year growth are measured year over year. The growth gap compares those two rates. The broad screen surfaces operating companies with at least 15% quarterly sales growth, an 8-point growth gap, positive operating margins, and market caps of $300M or ₹500 Cr. Companies from saved theme research remain visible when their earnings weaken.</p>
        <p>Research first requires a recent quarter, positive trailing operating margin and EPS growth, current tight supply for a product the company sells or enables, usable price history, and daily traded value of at least $1M or ₹1 Cr. The screen checks for a snapshot within five days, a reported period within 155 days, and supporting theme research within 21 days.</p>
        <p>Theme research is a hypothesis to verify against issuer documents. Compare valuation, debt, liquidity, cash conversion, and the next milestone before acting. Research only.</p>
      </details>
    </div>
  );
}

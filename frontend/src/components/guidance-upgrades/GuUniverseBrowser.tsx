'use client';
import { useGuidanceLevels } from './GuidanceLevels';
import { priceEligible, trendListState } from './GuHighGrowthList';
// zzz848 — 📊 GUIDANCE UNIVERSE: scope chips (All | India | USA | My Book), metric chips and the Active / All active view.
// It never reads the event window. My Book is a client-side overlay using the holdings the page already loaded.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { bookKey, heldKeySet } from '@/lib/guidance-upgrades-book';
import {
  UNIVERSE_METRICS, UNIVERSE_SCOPES, UNIVERSE_UNAVAILABLE, ZERO_RECORDS_TEXT, universeNoticeLine, filterUniverse, sortUniverse, universeApiMarket, universeApiMetric,
  type UniverseMetric, type UniverseScope,
} from '@/lib/guidance-upgrades-format';
import type { GgCompany } from '@/lib/growth-guidance-types';
import { R, box } from './gu-tokens';
import { btn } from './GuBits';
import { VIEW_HINT, VIEW_ORDER, expiryLine, excludedWhy, reasonCountsLine, viewCountsLine, viewLabel, type GuView } from './gu-ui';
import { GuUniverseList } from './GuUniverseList';
import { ageText } from '@/lib/gu-client-cache';
import { universeStatusLine, useGuUniverse } from './useGuUniverse';
import { CappedList } from './GuMore';
import { GuPanel, pillStyle } from './GuPanel';

const pill = (on: boolean): React.CSSProperties => pillStyle(on, R.cyan);

const UNIVERSE_FIRST = 25;
/** "25 of 978 matching companies displayed" — never "978 shown" above 25 rows. */
export function universeShownLine(matching: number, displayed: number): string {
  return matching === 0 ? 'No matching companies' : displayed >= matching ? `All ${matching} matching ${matching === 1 ? 'company' : 'companies'} displayed` : `${displayed} of ${matching} matching companies displayed`;
}

export function GuUniverseBrowser({ held, onFull }: { held: string[]; onFull?: (c: GgCompany) => void }) {
  const levels=useGuidanceLevels();
  const [scope, setScope] = useState<UniverseScope>('ALL');
  const [metric, setMetric] = useState<UniverseMetric>('ALL');
  const [view, setView] = useState<GuView>('active');
  const uh = useGuUniverse({ market: universeApiMarket(scope), metric: universeApiMetric(metric), view });
  const { data, state, retry, error } = uh;
  const uLine = universeStatusLine(uh, ageText);   // zzz1129 (R2): refresh failures shown here too
  // zzz863: choosing India (or USA) while its Active list is empty opens the first list that has rows for that market, and says so
  const autoFor = useRef<string>('');
  const mk = scope === 'INDIA' ? 'IN' : scope === 'USA' ? 'US' : null;
  const mv = mk && data?.marketViews ? data.marketViews[mk] : null;
  useEffect(() => {
    if (!mk || !mv || view !== 'active' || autoFor.current === scope) return;
    const frame=requestAnimationFrame(()=>{
      autoFor.current = scope;
      if (mv.active === 0) { const next: GuView | null = mv.claims > 0 ? 'claims' : mv.review > 0 ? 'review' : null; if (next) setView(next); }
    });
    return ()=>cancelAnimationFrame(frame);
  }, [scope, mk, mv, view]);
  useEffect(() => { if (scope === 'ALL') autoFor.current = ''; }, [scope]);
  const heldSet = useMemo(() => heldKeySet(held), [held]);   // zzz1119 (G08): market-qualified
  // zzz1120 (G09) — a company search over the full universe (name or ticker); the count line says exactly how many are displayed
  const [q, setQ] = useState('');
  const listKey=JSON.stringify([scope,metric,view,q,levels.filterKey]);
  const [expandedKey, setExpandedKey] = useState<string|null>(null);
  const list = useMemo(() => {
    const all = sortUniverse(filterUniverse(data?.records || [], scope, metric, (t, m) => heldSet.has(bookKey(m, t))));
    const s = q.trim().toLowerCase();
    return all.filter(r=>priceEligible(levels,r.record?.market,r.record?.ticker) &&
      (!s || `${r.record?.company || ''} ${r.record?.ticker || ''}`.toLowerCase().includes(s)));
  }, [data, scope, metric, heldSet, q,levels]);
  const priceState=trendListState(levels,mk);
  const archiveMatch=(x:{market:'IN'|'US';ticker:string|null;company:string;metric:string})=>
    (!mk||mk===x.market) && (scope!=='MY_BOOK'||!!x.ticker&&heldSet.has(bookKey(x.market,x.ticker))) &&
    priceEligible(levels,x.market,x.ticker) && (metric==='ALL'||metric.startsWith('MULTI_')||x.metric===universeApiMetric(metric)) &&
    `${x.company} ${x.ticker||''}`.toLowerCase().includes(q.trim().toLowerCase());
  const inactive=view==='history'?(data?.inactive||[]).filter(archiveMatch):[];
  const excluded=view==='history'?(data?.excluded||[]).filter(archiveMatch):[];
  const shownAll=expandedKey===listKey?list.length:null;
  if(expandedKey&&expandedKey!==listKey)setExpandedKey(null);
  return (
    <GuPanel id="gu-universe" icon="📊" title="Guidance universe (full browser)" accent={R.cyan} count={data && !levels.loading ? list.length : null} defaultOpen={false}
      hint="Every guidance still in force, whenever it was announced. The time window in the next section only filters events; it does not change this universe.">
      <div className="gu-noprint" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Universe market">
        <span style={{ fontSize: 11, fontWeight: 800, color: R.dim, width: 56 }}>MARKET</span>
        {UNIVERSE_SCOPES.map(([k, l]) => <button key={k} type="button" style={pill(scope === k)} aria-pressed={scope === k} onClick={() => setScope(k)}>{l}</button>)}
        <span style={{ width: 10 }} /><span style={{ fontSize: 11, fontWeight: 800, color: R.dim }}>VIEW</span>
        {VIEW_ORDER.map((k) => (
          <button key={k} type="button" style={pill(view === k)} aria-pressed={view === k} title={VIEW_HINT[k]} onClick={() => setView(k)}>{viewLabel(k, levels.active?undefined:data?.viewCounts)}</button>
        ))}
      </div>
      <div style={{ fontSize: 12, color: R.dim }}>{VIEW_HINT[view]}</div>
      <div className="gu-noprint" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Universe metric">
        <span style={{ fontSize: 11, fontWeight: 800, color: R.dim, width: 56 }}>METRIC</span>
        {UNIVERSE_METRICS.map(([k, l]) => <button key={k} type="button" style={pill(metric === k)} aria-pressed={metric === k} onClick={() => setMetric(k)}>{l}</button>)}
      </div>
      {scope === 'MY_BOOK' && held.length === 0 && <div style={{ fontSize: 12, color: R.dim }}>No holdings found. Add them on the Portfolio page and this view fills in.</div>}
      {state === 'loading' && !data && <div style={box({ padding: 12, fontSize: 13, color: R.dim })}>Reading the guidance universe.</div>}
      {uLine && uLine.tone === 'warn' && <div role="alert" style={{ fontSize: 12, color: R.amber, display: 'flex', gap: 8, alignItems: 'center' }}><span>{uLine.text}</span><button type="button" style={btn()} onClick={retry}>Retry</button></div>}
      {state === 'error' && (
        <div style={box({ padding: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' })} role="alert">
          <span style={{ fontSize: 13 }}><b>{UNIVERSE_UNAVAILABLE}.</b> {error || 'Unknown error'}</span>
          <button type="button" style={btn(R.cyan, true)} onClick={retry}>Retry</button>
        </div>
      )}
      {data && (
        <>
          {levels.active&&<div role="status" style={{fontSize:12,color:R.dim}}>{priceState || 'Only confirmed trend matches are shown.'}</div>}
          <details open={!levels.active}>
            <summary style={{cursor:'pointer',fontSize:12,color:R.dim}}>Coverage before trend and company filters</summary>
          {universeNoticeLine(data.summary) && <div style={{ fontSize: 12, color: R.dim }}>{universeNoticeLine(data.summary)}</div>}
          {viewCountsLine(data.viewCounts) && <div style={{ fontSize: 12, color: R.dim }}>{viewCountsLine(data.viewCounts)}</div>}
          {view === 'review' && reasonCountsLine(data.summary?.reviewReasonCounts) && <div style={{ fontSize: 12, color: R.dim }}><b>Reasons:</b> {reasonCountsLine(data.summary?.reviewReasonCounts)}</div>}
          {view === 'claims' && <div style={{ fontSize: 12, color: R.dim }}>{data.countEquations?.claimsAwaiting?.text || 'Claims awaiting verification are found in media or not yet confirmed by the company\'s own document. They are never ranked or counted in Active.'}</div>}
          {data.countEquations?.rows?.text && <div style={{ fontSize: 12, color: data.countEquations.rows.holds === false ? R.red : R.dim }}><b>How the lists add up:</b> {data.countEquations.rows.text}</div>}
          {mk && mv && (
            <div data-gu-market-lists style={{ fontSize: 12, color: R.dim }}>
              <b style={{ color: R.text }}>{mk === 'IN' ? 'India' : 'USA'} rows by list:</b> {mv.active} active · {mv.review} need review · {mv.claims} awaiting verification · {mv.history} history.
              {mv.active === 0 && ` No ${mk === 'IN' ? 'India' : 'USA'} guidance has been confirmed from a company document yet, so the Active list is empty. ${mv.claims + mv.review > 0 ? 'The rows below are what was found and is still being checked.' : 'Nothing has been found for this market yet.'}`}
            </div>
          )}
          </details>
          <div className="gu-noprint" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search company or ticker" aria-label="Search the guidance universe"
              style={{ fontSize: 13, padding: '5px 10px', borderRadius: 6, border: `1px solid ${R.border}`, background: R.bg, color: R.text, minWidth: 220 }} />
            <span role="status" style={{ fontSize: 12, color: R.dim }}>{levels.loading?priceState:universeShownLine(list.length, shownAll ?? Math.min(list.length, UNIVERSE_FIRST))}{q.trim() ? ` for “${q.trim()}”` : ''}</span>
          </div>
          <div style={{ opacity: state === 'loading' ? 0.6 : 1 }}>
            <GuUniverseList key={listKey} records={list} limit={UNIVERSE_FIRST} onShownChange={n=>setExpandedKey(n>UNIVERSE_FIRST?listKey:null)} showMarket={scope === 'ALL' || scope === 'MY_BOOK'} onFull={onFull} emptyText={priceState || (data.records.length === 0 ? (view === 'review' ? 'Nothing is waiting for review.' : view === 'claims' ? 'No claims are waiting for verification.' : ZERO_RECORDS_TEXT) : "Nothing matches these filters. Clear a filter to see more.")} />
          </div>
          {view === 'history' && (
            <div style={{ display: 'grid', gap: 4 }}>
              {!levels.active && expiryLine(data.summary?.expiry) && <div style={{ fontSize: 12, color: R.dim }}>{expiryLine(data.summary?.expiry)}</div>}
              <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.4, color: R.dim }}>NO LONGER ACTIVE ({inactive.length})</div>
              {inactive.length === 0 ? <div style={{ fontSize: 12.5, color: R.dim }}>None.</div> : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 3 }}>
                  <CappedList inList color={R.dim} items={inactive} render={(x, i) => (
                    <li key={`${x.entityKey}-${i}`} className="gu-card" style={box({ padding: '5px 10px', fontSize: 13 })}>
                      <b>{x.company}</b> — {x.display} <span style={{ color: R.dim }}>{x.period} · {x.expiryReason || x.status}</span>
                    </li>
                  )} />
                </ul>
              )}
              <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.4, color: R.dim }}>LEFT OUT ON PURPOSE ({excluded.length})</div>
              {excluded.length === 0 ? <div style={{ fontSize: 12.5, color: R.dim }}>None.</div> : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 3 }}>
                  {excluded.slice(0, 50).map((x, i) => (
                    <li key={i} style={{ fontSize: 12.5, color: R.dim }}><b style={{ color: R.text }}>{x.company}</b> {x.period} — {excludedWhy(x)}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </GuPanel>
  );
}

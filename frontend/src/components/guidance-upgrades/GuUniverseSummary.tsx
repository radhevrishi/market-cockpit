'use client';
// zzz848 — 🔥 ACTIVE HIGH-GROWTH GUIDANCE: market toggle, a compact summary (numbers from the response only) and the numbered lists.
// zzz1448 — one ranked list (was four, split by how each figure was sourced). It is split by cohort (annual / multi-year CAGR / quarterly). Old cached answers without the groups still render the older list.
// Independent of the event window. Empty or failed fetch says 'not available', never an empty success claim.
import React, { useMemo, useState } from 'react';
import { UNIVERSE_UNAVAILABLE, ZERO_RECORDS_TEXT, buildHighGrowth, highGrowthLines, unlistedActiveLine } from '@/lib/guidance-upgrades-format';
import type { GgCompany } from '@/lib/growth-guidance-types';
import type { GuUniverseRecord } from '@/lib/guidance-universe-types';
import { R, box } from './gu-tokens';
import { btn } from './GuBits';
import { useGuidanceLevels } from './GuidanceLevels';
import { GuGroupList, GuHighGrowthList, priceEligible, trendListState } from './GuHighGrowthList';
import { ageText } from '@/lib/gu-client-cache';
import { universeStatusLine, useGuUniverse, type GuUniverseExt } from './useGuUniverse';
import { useHeldKeys, withoutHeld } from '@/lib/gu-held-store';
import { quarantineCounts } from '@/lib/gu-quarantine';
import { GuFold, GuPanel, pillStyle } from './GuPanel';
import { GuAtAGlance } from './GuAtAGlance';
import { SCOPE_NOTE, scopedTitle } from '@/lib/guidance-semantics';
import { COHORT_ORDER, SECTIONS, SECTION_ACTIVE, cohortTotal, freshnessLines, highestActiveFinal, rowCohortLine, sectionRows } from './gu-ui';

type Mk = 'IN' | 'US' | 'ALL';
const TOGGLE: Array<[Mk, string]> = [['ALL', 'All markets'], ['IN', 'India'], ['US', 'USA']];
const SECTION_ACCENT: Record<string, string> = { active: R.cyan, verified: R.green, derived: R.violet, claimsAwaiting: R.amber };

export function recordFinder(data: GuUniverseExt | null): (entityKey: string) => GuUniverseRecord | null {
  const m = new Map<string, GuUniverseRecord>();
  for (const r of data?.records || []) { const k = (r as unknown as { entityKey?: string }).entityKey; if (k) m.set(k, r); }
  return (k) => m.get(k) ?? null;
}

export function GuUniverseSummary({ onFull }: { onFull?: (c: GgCompany) => void }) {
  const levels=useGuidanceLevels();
  const [mk, setMk] = useState<Mk>('ALL');
  const uh = useGuUniverse({ market: 'ALL', view: 'active' });
  const { data, state, retry, error } = uh;
  const uLine = universeStatusLine(uh, ageText);   // zzz1129 (R2): refresh failures shown here too
  const heldKeys = useHeldKeys();   // zzz1116 (G04): the Focus list's held-back growths leave these rankings too
  const groups = useMemo(() => withoutHeld(data?.summary?.highGrowthGroups, heldKeys), [data, heldKeys]);
  const hasGroups = !!groups && !!groups.cohorts;
  const eligible = useMemo(() => (data?.records||[]).filter(r =>
    (mk==='ALL'||r.record?.market===mk)&&priceEligible(levels,r.record?.market,r.record?.ticker)), [data,mk,levels]);
  const legacy = useMemo(() => {
    if(!data||hasGroups)return null;
    const view=buildHighGrowth(data,mk);
    if(!levels.active)return view;
    const rows=view.rows.filter(r=>priceEligible(levels,r.market,r.rec?.record.ticker));
    return {...view,rows,activeInMarket:eligible.length};
  }, [data, mk, hasGroups,levels,eligible]);
  const priceState=trendListState(levels,mk);
  const lines = legacy ? highGrowthLines(legacy, mk, data?.summary?.threshold ?? 30) : [];
  const quiet = legacy ? unlistedActiveLine(legacy) : null;
  const find = useMemo(() => recordFinder(data), [data]);
  const thr = data?.summary?.threshold ?? groups?.threshold ?? 30;
  const scopeWord = SCOPE_NOTE[mk].toLowerCase().replace(' together', '');
  return (
    <GuPanel id="gu-high-growth" icon="🔥" title="Active high-growth guidance" accent={R.green}
      hint={`Companies that have guided ${thr}% or more growth and whose guidance is still in force.`}
      right={<div role="group" aria-label="Market" style={{ display: 'flex', gap: 6 }}>{TOGGLE.map(([k, l]) => <button key={k} type="button" style={pillStyle(mk === k, R.green)} aria-pressed={mk === k} onClick={() => setMk(k)}>{l}</button>)}</div>}>
      {state === 'loading' && !data && <div style={box({ padding: 12, fontSize: 13, color: R.dim })}>Reading the guidance universe.</div>}
      {uLine && uLine.tone === 'warn' && <div role="alert" style={{ fontSize: 12, color: R.amber, display: 'flex', gap: 8, alignItems: 'center' }}><span>{uLine.text}</span><button type="button" style={btn()} onClick={retry}>Retry</button></div>}
      {state === 'error' && (
        <div style={box({ padding: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' })} role="alert">
          <span style={{ fontSize: 13 }}><b>{UNIVERSE_UNAVAILABLE}.</b> {error || 'Unknown error'}. An empty list here does not mean nothing is active.</span>
          <button type="button" style={btn(R.cyan, true)} onClick={retry}>Retry</button>
        </div>
      )}
      {data && (
        <>
          {/* zzz880 — the plain summary first; the technical checks are folded below it */}
          {levels.active ? <div role="status" style={{fontSize:13,color:R.dim}}>
            {priceState || <><b style={{color:R.text}}>{eligible.length}</b> active guidance records pass the trend filters · {eligible.filter(r=>r.record.market==='IN').length} India · {eligible.filter(r=>r.record.market==='US').length} USA</>}
            <details><summary style={{cursor:'pointer'}}>Full market coverage before filters</summary><GuAtAGlance data={data} threshold={thr} /></details>
          </div> : <GuAtAGlance data={data} threshold={thr} />}
          {(data.invariantViolations?.length ?? 0) > 0 && (() => {
            // zzz1116 (G04) — counted three ways from the same snapshot; the points really are out of every ranking now
            const q = quarantineCounts(data.invariantViolations);
            const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
            return <div role="alert" style={{ fontSize: 12.5, color: R.red }}>Data checks failed: {pl(q.checks, 'failed check', 'failed checks')}{q.points ? ` on ${pl(q.points, 'guidance point', 'guidance points')} of ${pl(q.companies, 'company', 'companies')}` : ''} — those points are kept out of every ranked list on this page (they stay under Review). </div>;
          })()}
          {data.scan && !data.scan.complete && <div style={{ fontSize: 11.5, color: R.dim }}>Universe scan incomplete. {data.scan.note}</div>}
          {data.records.length === 0 ? <div style={{ fontSize: 13, color: R.dim }}>{ZERO_RECORDS_TEXT}</div> : (
            <>
              {hasGroups ? SECTIONS.filter((sec) => sec.key === 'active').map((sec) => {
                const rows = sectionRows(groups, sec.key, mk);
                if(levels.active)for(const key of COHORT_ORDER)rows[key]=rows[key].filter(r=>{
                  const rec=find(r.entityKey)?.record;
                  return priceEligible(levels,r.market,r.ticker||(rec?.market===r.market?rec.ticker:null));
                });
                const total = cohortTotal(rows);
                // zzz854: the Active heading carries its threshold and the backend equation, so 'Active N' vs 'Highest active M' is explained
                const ha = !levels.active && sec.key === 'active' && mk === 'ALL' ? highestActiveFinal(groups, data.countEquations?.active?.value ?? null, thr) : null;   // zzz1130 (R3)
                // zzz859: each list folds; the ranked lists open when they have rows, claims awaiting verification stay closed
                const accent = SECTION_ACCENT[sec.key] || R.cyan;
                return (
                  <div key={sec.key} role="group" aria-label={sec.title}>
                  <GuFold title={scopedTitle(ha ? ha.title.replace(/\s*\(\d+\)\s*$/, '') : sec.title.replace(/\s*\(\d+\)\s*$/, ''), mk)} count={total} accent={accent} defaultOpen={sec.key === 'active' && (levels.active||total > 0)}>
                    {ha?.note && <div data-gu-highest-note style={{ fontSize: 12, color: R.dim }}>{ha.note}</div>}
                    {ha && groups && groups.counts.rows !== total && <div style={{ fontSize: 12, color: R.amber }}>{total} rows are in this list; the count above says {groups.counts.rows}.</div>}
                    <div style={{ fontSize: 12, color: R.dim }}>{sec.hint}</div>
                    {sec.key === 'active' && groups && (
                      <div style={{ fontSize: 12.5, color: R.dim }}>
                        {rowCohortLine(rows)}
                      </div>
                    )}
                    <GuGroupList levels={levels} cohorts={rows} showMarket={mk === 'ALL'} findRecord={find} onFull={onFull}
                      emptyText={priceState || (levels.active?'No high-growth guidance matches the current filters.':`No active guidance of ${thr}% or more for ${scopeWord} in the current data.`)} />
                  </GuFold>
                  </div>
                );
              }) : legacy && (
                <>
                  <div style={box({ padding: '8px 12px', display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13, alignItems: 'baseline' })}>
                    {lines.map((l, i) => (
                      <span key={i} style={{ color: R.dim }}>{l.value ? <>{l.label} <b style={{ color: R.text }}>{l.value}</b></> : <b style={{ color: R.text, fontSize: 14 }}>{l.label}</b>}</span>
                    ))}
                  </div>
                  <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.4, color: R.text }}>{SECTION_ACTIVE}</div>
                  <GuHighGrowthList levels={levels} rows={legacy.rows} showMarket={mk === 'ALL'} onFull={onFull} emptyText={priceState || (levels.active?'No high-growth guidance matches the current filters.':`No active guidance of 30% or more for ${scopeWord} in the current data.`)} />
                  {quiet && <div style={{ fontSize: 12, color: R.dim }}>{quiet}</div>}
                </>
              )}
            </>
          )}
          <GuFold title="How fresh is this" accent={R.grey} hint="When the list was built">
            <FreshnessBlockUniverse data={data} />
            </GuFold>
        </>
      )}
    </GuPanel>
  );
}

/** The guidance-data line of the three freshness lines. The event-scan and source lines are shown with the event coverage. */
function FreshnessBlockUniverse({ data }: { data: GuUniverseExt }) {
  const l = freshnessLines({ builtAt: data.builtAt, servedFrom: data.servedFrom })[0];
  return <div style={{ fontSize: 12, color: R.dim }}><b style={{ color: R.text }}>{l.label}:</b> <span style={{ color: l.known ? R.dim : R.amber }}>{l.text}</span></div>;
}

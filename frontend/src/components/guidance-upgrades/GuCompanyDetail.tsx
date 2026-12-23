'use client';
// zzz849 — company details for one active guidance record. Sections: current guidance, guidance, history, why, next proof, forensic score.
// Every line comes from the record. Nothing is invented; a missing value says so.
import React, { useEffect, useState } from 'react';
import type { GuUniverseRecord } from '@/lib/guidance-universe-types';
import type { GgGuidancePoint } from '@/lib/growth-guidance-types';
import { fmtGrowthDisplay, metricShort, recordPeriodUnclear, PERIOD_UNCLEAR_HINT, PERIOD_UNCLEAR_LABEL } from '@/lib/guidance-upgrades-format';
import { kindLabel } from '@/lib/growth-guidance-format';
import { R, tint } from './gu-tokens';
import { Chip, Unconfirmed, BasisLine, btn } from './GuBits';
import { cohortLabel, reasonsPlain, recordBadge, recordBasis, recordReconcileLines, revisionShort, type GuRecX } from './gu-ui';
import type { GgCompany } from '@/lib/growth-guidance-types';
import { figureReasons, plainGuide } from '@/lib/gu-plain-text';
import { GuForensicPanel } from './GuForensic';

const H = ({ children }: { children: React.ReactNode }) => <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.4, color: R.dim, marginTop: 4 }}>{children}</div>;
const day = (s: string | null | undefined) => (s ? String(s).slice(0, 10) : '—');
const VALIDITY: Record<string, string> = { ACTIVE: 'Active', SUPERSEDED: 'Replaced by newer guidance', ACHIEVED: 'Achieved', MISSED: 'Missed', WITHDRAWN: 'Withdrawn', EXPIRED: 'Expired' };

// zzz886: list rows arrive lean (no history / sources / long text); opening one fetches the full row once and keeps it for the visit
const fullRows = new Map<string, GuUniverseRecord>();
export function GuCompanyDetail({ r, onFull }: { r: GuUniverseRecord; onFull?: (c: GgCompany) => void }) {
  const key = (r as unknown as { entityKey?: string; lean?: boolean }).entityKey;
  const isLean = !!(r as unknown as { lean?: boolean }).lean;
  const [full, setFull] = useState<GuUniverseRecord | null>(key ? fullRows.get(key) ?? null : null);
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // zzz1113 (G07) — a deadline and a Retry: a hung request ends as a visible note, never an endless "Loading"
  useEffect(() => {
    if (!isLean || !key || full) return;
    let alive = true;
    setLoadNote(null);
    fetch(`/api/v1/guidance-universe?entity=${encodeURIComponent(key)}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
      .then((x) => (x.status === 404 ? { gone: true } : x.ok ? x.json() : null))
      .then((j) => {
        if (!alive) return;
        if (j?.row) { fullRows.set(key, j.row); setFull(j.row); }
        else setLoadNote(j?.gone ? 'This company is no longer in the guidance universe; showing the saved summary.' : 'The full record could not be loaded; showing the summary.');
      })
      .catch((e) => { if (alive) setLoadNote(e?.name === 'TimeoutError' ? 'The full record did not arrive within 20 seconds; showing the summary.' : 'The full record could not be loaded; showing the summary.'); });
    return () => { alive = false; };
  }, [isLean, key, full, tick]);
  return (
    <>
      {isLean && !full && (
        <div style={{ fontSize: 11.5, color: R.dim, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span>{loadNote || 'Loading the full record…'}</span>
          {loadNote && <button type="button" onClick={() => setTick((t) => t + 1)} style={{ fontSize: 11, padding: '1px 8px', borderRadius: 6, border: `1px solid ${R.border}`, background: 'transparent', color: R.text, cursor: 'pointer' }}>Retry</button>}
        </div>
      )}
      <GuCompanyDetailBody r={full || r} onFull={full || !isLean ? onFull : undefined} />
    </>
  );
}

function GuCompanyDetailBody({ r, onFull }: { r: GuUniverseRecord; onFull?: (c: GgCompany) => void }) {
  const c = r.record;
  const pts = [c.primary, ...(c.others || [])].filter((p): p is GgGuidancePoint => !!p);
  const rl = c.reality;
  const hasNumbers = !!rl && [rl.fyActualRevenue, rl.latestQuarterGrowthPct, rl.latestAnnualGrowthPct, rl.ttmRevenue, rl.requiredGrowthFromRunRate].some((n) => typeof n === 'number');
  const hist = [...(c.history || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const unclear = recordPeriodUnclear(r);
  const x = r as GuRecX;
  const badge = recordBadge(x);
  const basis = recordBasis(x);
  const reasons = figureReasons(reasonsPlain(x));
  const gvp = x.growthVsPriorYear; const rvp = x.revisionVsPriorGuidance;
  const steps = Array.isArray(x.history) ? x.history : [];
  return (
    <div style={{ borderTop: `1px solid ${R.border}`, marginTop: 6, paddingTop: 6, display: 'grid', gap: 3, fontSize: 12.5, color: R.text }}>
      <H>CURRENT GUIDANCE</H>
      {pts.map((p, i) => (
        <div key={i}>
          <b>{metricShort(p.metric)} {plainGuide(fmtGrowthDisplay(p))}</b> <span style={{ color: R.dim }}>{p.period || ''}</span>
          {(() => { const h = ((r as any).points || []).find((q: any) => q?.scopeHeldReason && q.metric === p.metric && (q.period === p.period || q.periodNormalized === p.period)); return h ? <div data-gu-scope-held style={{ color: R.amber, fontSize: 12 }}>⚠ Not used as company growth: {h.scopeHeldReason}.</div> : null; })()}
        </div>
      ))}
      <H>COMPARED WITH BEFORE</H>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <Unconfirmed b={badge} />
        {x.cohort && <span><b>Group</b> {cohortLabel(x.cohort)}</span>}
        {x.periodNormalized && <span><b>Period</b> {x.periodNormalized}</span>}
      </div>
      {gvp?.display && <div><b>Growth vs prior-year actual:</b> {plainGuide(gvp.display)}{gvp.baseLabel ? <span style={{ color: R.dim }}> (base {plainGuide(gvp.baseLabel)})</span> : null}</div>}
      {rvp?.display && <div><b>Revision vs prior guidance:</b> {revisionShort(rvp.display)}<span style={{ color: R.dim }}> — {rvp.display}</span></div>}
      {!gvp?.display && !rvp?.display && basis?.line && <BasisLine t={basis} />}
      {gvp?.display && rvp?.display && <div style={{ color: R.dim, fontSize: 12 }}>Two different comparisons. The first is growth against last year&apos;s actual. The second is the change against what the company guided before.</div>}
      {reasons.length > 0 && <div style={{ color: R.amber }}><b>To check:</b> {reasons.join(' ')}</div>}
      {recordReconcileLines(x).map((l, k) => <div key={k} style={{ color: l.tone === 'red' ? R.red : l.tone === 'amber' ? R.amber : R.dim }}>{l.text}</div>)}
      {Array.isArray(x.caveats) && x.caveats.length > 0 && <div style={{ color: R.dim, fontSize: 12 }}>{figureReasons(x.caveats as string[]).join(' ')}</div>}
      <H>GUIDANCE</H>
      <div>
        <b>Period</b> {c.primary?.period || '—'}{unclear && <> <span title={PERIOD_UNCLEAR_HINT}><Chip color={R.grey} dashed>{PERIOD_UNCLEAR_LABEL}</Chip></span></>}
        {' · '}<b>Type</b> {c.primary ? kindLabel(c.primary.kind) : '—'}
        {' · '}<b>Status</b> {VALIDITY[c.validity] || c.validity || '—'}
      </div>
      {unclear && <div style={{ color: R.dim, fontSize: 12 }}>{PERIOD_UNCLEAR_HINT}</div>}
      <div><b>Issued</b> {day(c.announcedAt)} · <b>Latest update</b> {day(c.lastEvidenceAt)}</div>
      {c.primary?.originalStatement && c.primary.originalStatement.trim() && (
        <blockquote style={{ margin: 0, padding: '4px 10px', borderLeft: `3px solid ${R.cyan}`, background: tint(R.cyan, 6), fontStyle: 'italic', overflowWrap: 'anywhere' }}>“{c.primary.originalStatement}”</blockquote>
      )}
      <H>GUIDANCE HISTORY</H>
      {hist.length === 0 ? <div style={{ color: R.dim }}>No earlier guidance stored for this company.</div> : hist.map((h, i) => (
        <div key={i}>{day(h.date)} · {metricShort(h.metric)} {h.period} · {h.old && h.old.trim() ? <>{h.old} → <b>{h.next}</b></> : <>first seen: <b>{h.next}</b></>} <span style={{ color: R.dim }}>({h.revision.toLowerCase()})</span></div>
      ))}
      {steps.length > 1 && (<>
        <H>VERSIONS OF THIS GUIDANCE</H>
        {steps.map((st) => (
          <div key={st.step}>{day(st.date)} · {st.from ? `${st.from.display} → ` : 'first seen: '}<b>{st.to.display}</b> <span style={{ color: R.dim }}>({st.revision.toLowerCase()}{st.status !== 'ACTIVE' ? `, ${st.status.toLowerCase()}` : ''})</span></div>
        ))}
      </>)}
      <H>WHY</H>
      <div>{c.driverText && c.driverText.trim() ? c.driverText : <span style={{ color: R.dim }}>No reason given.</span>}</div>
      <H>NEXT PROOF</H>
      <div>{c.nextProof && c.nextProof.trim() ? c.nextProof : <span style={{ color: R.dim }}>Not set.</span>}</div>
      {hasNumbers && rl && rl.trackingWhy && <div style={{ color: R.dim }}>{rl.trackingWhy}</div>}
      <H>FORENSIC SCORE</H>
      <GuForensicPanel market={c.market} ticker={c.ticker} />
      {onFull && <div className="gu-noprint"><button type="button" style={btn()} onClick={() => onFull(c)}>Full growth guidance detail</button></div>}
    </div>
  );
}

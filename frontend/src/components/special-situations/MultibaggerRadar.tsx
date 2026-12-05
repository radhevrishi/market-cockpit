'use client';
// zzz841 — the "★ Multibagger Radar" tab body of Special Situations.
//
// Built from the events the feed already carries. Buckets are separate
// sections (never one merged list). Ranked by research value; PRICE IS NEVER
// USED. Research priority is a category with a reason, not a recommendation.
// Where the feed carries no numbers the card says "Not established".

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BUCKET_LABEL, BUCKET_ORDER, EVIDENCE_LABEL, KIND_LABEL, PRIORITY_LABEL,
  type CatalystKind, type EvidenceStatus, type LedgerEntry, type RadarBucket, type RadarItem, type ResearchPriority, type ThesisStatus,
} from '@/lib/multibagger-radar-types';
import { buildRadar } from '@/lib/multibagger-radar';
import { splitRadarInputs } from '@/lib/multibagger-radar-adapter';
import type { RadarFeedEvent } from '@/lib/multibagger-radar-feed-types';
import {
  LEDGER_EVENT, LEDGER_KEY, TAGS_KEY, loadLedger, loadTags, removeEntry, saveEntry, setTag, updateStatus, type OwnerTag,
} from '@/lib/multibagger-ledger-store';
import { normSymbol } from '@/lib/portfolio-symbols';
import { readLocalBookInput, fetchSavedHoldings } from '@/lib/thesis/book-sources';
import { EVIDENCE_ORDER, PRIORITY_RANK, R, box, isQuarantined, type RadarCardHints } from './radar-tokens';
import { btn, input } from './RadarBits';
import { RadarCard } from './RadarCard';
import { LedgerPanel } from './LedgerPanel';
import { LazyDetails, ShowMoreBar, usePrinting } from '@/components/guidance-upgrades/GuMore';
import { HoldingsMonitor } from './HoldingsMonitor';

type Region = 'ALL' | 'IN' | 'US' | 'GLOBAL';
type SubView = 'radar' | 'holdings' | 'ledger';
const CARD_CAP = 30;
const INITIAL_CARDS = 6;
const CATALYST_BUCKETS = BUCKET_ORDER.filter(b => b !== 'EVENT_DRIVEN' && !isQuarantined(b));
const KINDS = Object.keys(KIND_LABEL) as CatalystKind[];
const PRIORITIES = (Object.keys(PRIORITY_LABEL) as ResearchPriority[]).filter(priority => priority !== 'EXCLUDE');

/** Holdings the page already has: the Portfolio page's saved list (this browser + server copy). */
function useHoldings(prop?: string[]): { holdings: string[]; loaded: boolean } {
  const [found, setFound] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (prop) return;
    let alive = true;
    (async () => {
      const acc: string[] = [];
      try { acc.push(...(readLocalBookInput().browser || [])); } catch { /* ignore */ }
      try { const s = await fetchSavedHoldings(); if (s.ok) acc.push(...s.symbols); } catch { /* ignore */ }
      if (!alive) return;
      const seen = new Set<string>();
      setFound(acc.filter((x) => { const k = normSymbol(x); if (!k || seen.has(k)) return false; seen.add(k); return true; }));
      setLoaded(true);
    })();
    return () => { alive = false; };
  }, [prop]);
  if (prop) return { holdings: prop, loaded: true };
  return { holdings: found, loaded };
}

function useLedgerState() {
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [tags, setTags] = useState<Record<string, OwnerTag>>({});
  const refresh = useCallback(() => { setEntries(loadLedger()); setTags(loadTags()); }, []);
  useEffect(() => {
    refresh();
    const onStorage = (e: StorageEvent) => { if (!e.key || e.key === LEDGER_KEY || e.key === TAGS_KEY) refresh(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener(LEDGER_EVENT, refresh);
    return () => { window.removeEventListener('storage', onStorage); window.removeEventListener(LEDGER_EVENT, refresh); };
  }, [refresh]);
  return { entries, tags, refresh };
}

export interface MultibaggerRadarProps {
  events: ReadonlyArray<RadarFeedEvent>;
  holdings?: string[];
  region?: Region;
  isLoading?: boolean;
  error?: unknown;
  confirmedIds: ReadonlySet<string>;
}

export default function MultibaggerRadar({ events, holdings: holdingsProp, region = 'ALL', isLoading, error, confirmedIds }: MultibaggerRadarProps) {
  const { holdings, loaded } = useHoldings(holdingsProp);
  const { entries, tags, refresh } = useLedgerState();
  const [now] = useState(() => new Date().toISOString());
  const [view, setView] = useState<SubView>('radar');
  const [bucketF, setBucketF] = useState<RadarBucket | 'ALL'>('ALL');
  const [minPri, setMinPri] = useState<ResearchPriority | 'ALL'>('ALL');
  const [evF, setEvF] = useState<EvidenceStatus | 'ALL'>('ALL');
  const [kindF, setKindF] = useState<CatalystKind | 'ALL'>('ALL');
  const [heldOnly, setHeldOnly] = useState(false);
  // zzz855: per-bucket render limit (30, then 30 more); counts always come from the full bucket.
  const [limits, setLimits] = useState<Record<string, number>>({});
  const printing = usePrinting();

  const built = useMemo(() => {
    try {
      const { inputs } = splitRadarInputs(events.filter(e => confirmedIds.has(e.event_id)
        && (region === 'ALL' || (e.region || e.primary_filing?.region) === region)));
      const hints = new Map<string, RadarCardHints>();
      for (const i of inputs) hints.set(i.id, i as RadarCardHints);
      return { radar: buildRadar(inputs, { holdings }), hints };
    } catch { return null; }
  }, [events, confirmedIds, region, holdings]);

  const heldSet = useMemo(() => new Set(holdings.map(normSymbol)), [holdings]);
  const isHeld = (i: RadarItem) => !!i.ticker && heldSet.has(normSymbol(i.ticker));
  const ledgerIds = useMemo(() => new Set(entries.map((e) => e.id)), [entries]);

  const passes = (i: RadarItem) =>
    i.priority !== 'EXCLUDE' &&
    (minPri === 'ALL' || PRIORITY_RANK[i.priority] >= PRIORITY_RANK[minPri]) &&
    (evF === 'ALL' || i.evidence.status === evF) &&
    (kindF === 'ALL' || i.kind === kindF) &&
    (!heldOnly || isHeld(i));

  if (isLoading && !events.length) return <p role="status" style={{ color: R.dim }}>Loading catalysts…</p>;
  if (error && !events.length) return <p role="alert" style={{ color: R.red }}>Catalysts could not be loaded. Use Refresh events to try again.</p>;
  if (!built) return <p role="alert" style={{ color: R.red }}>Radar data is unavailable.</p>;

  const radar = built.radar;
  const sections = CATALYST_BUCKETS.filter(b => bucketF === 'ALL' || bucketF === b)
    .map(b => ({ b, list: (radar.byBucket[b] || []).filter(passes) }))
    .filter(({ list }) => list.length > 0);

  const onSave = (e: LedgerEntry) => { saveEntry(e); refresh(); };
  const onStatus = (id: string, to: ThesisStatus, reason: string, extra?: { postMortem?: { detectionFailureWhy?: string; failurePoint?: string } }) => { const r = updateStatus(id, to, reason, new Date(), undefined, extra || {}); refresh(); return r.error; };
  const onTag = (t: string, tag: OwnerTag | null) => { setTag(t, tag); refresh(); };

  const subBtn = (v: SubView, label: string) => (
    <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
      style={{ ...btn(view === v ? R.cyan : R.dim, view === v), fontSize: 12, padding: '5px 12px' }}>{label}</button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {subBtn('radar', 'Catalysts')}
        {subBtn('holdings', 'Holdings monitor')}
        {/* zzz1057: an empty ledger is not a tab of its own (entries are saved from the radar cards); it appears once it has entries */}
        {(entries.length > 0 || view === 'ledger') && subBtn('ledger', `Thesis ledger (${entries.length})`)}
      </div>

      {view === 'radar' && (
        <>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 750 }}>Confirmed catalysts</h2>
          <details style={{ color: R.dim, fontSize: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Radar filters</summary>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', paddingTop: 6 }}>
              <select aria-label="Radar category" value={bucketF} onChange={event => setBucketF(event.target.value as RadarBucket | 'ALL')} style={{ ...input, width: 'auto' }}>
                <option value="ALL">All categories</option>
                {CATALYST_BUCKETS.map(b => <option key={b} value={b}>{BUCKET_LABEL[b]}</option>)}
              </select>
              <select aria-label="Minimum research priority" value={minPri} onChange={event => setMinPri(event.target.value as ResearchPriority | 'ALL')} style={{ ...input, width: 'auto' }}>
                <option value="ALL">Any priority</option>
                {PRIORITIES.map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]} or higher</option>)}
              </select>
              <select aria-label="Evidence status" value={evF} onChange={event => setEvF(event.target.value as EvidenceStatus | 'ALL')} style={{ ...input, width: 'auto' }}>
                <option value="ALL">Any evidence level</option>
                {EVIDENCE_ORDER.map(status => <option key={status} value={status}>{EVIDENCE_LABEL[status]}</option>)}
              </select>
              <select aria-label="Catalyst type" value={kindF} onChange={event => setKindF(event.target.value as CatalystKind | 'ALL')} style={{ ...input, width: 'auto' }}>
                <option value="ALL">Any catalyst type</option>
                {KINDS.map(kind => <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>)}
              </select>
              <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                <input type="checkbox" checked={heldOnly} onChange={event => setHeldOnly(event.target.checked)} /> Holdings only
              </label>
              <button type="button" style={btn(R.dim)} onClick={() => {
                setBucketF('ALL'); setMinPri('ALL'); setEvF('ALL'); setKindF('ALL'); setHeldOnly(false);
              }}>Reset filters</button>
            </div>
          </details>
          {sections.length === 0 && <p style={box({ padding: 14, fontSize: 13, color: R.dim })}>No catalysts match the current filters.</p>}
          {sections.map(({ b, list }, index) => {
            const limit = printing ? list.length : (limits[b] ?? INITIAL_CARDS);
            const shown = list.slice(0, limit);
            const secondary = b === 'SPECIAL_SITUATION';
            const heading = <span style={{ fontSize: 14, fontWeight: 750 }}>{BUCKET_LABEL[b]}</span>;
            const body = (
              <>
                {shown.map(i => <RadarCard key={i.id} item={i} held={isHeld(i)} ownerTag={i.ticker ? tags[normSymbol(i.ticker)] : undefined} ledgerIds={ledgerIds} onSaveLedger={onSave} now={now} hints={built.hints.get(i.id)} />)}
                <ShowMoreBar shown={shown.length} total={list.length} step={CARD_CAP} color={R.cyan}
                  onMore={() => setLimits((s) => ({ ...s, [b]: (s[b] ?? INITIAL_CARDS) + CARD_CAP }))} onAll={() => setLimits((s) => ({ ...s, [b]: list.length }))} />
              </>
            );
            return (
              <section key={b} data-radar-bucket={b} data-radar-tier={secondary ? 'secondary' : 'primary'} aria-label={BUCKET_LABEL[b]}>
                <LazyDetails open={printing || bucketF === b || index === 0} summary={<summary style={{ cursor: 'pointer', listStyle: 'revert' }}>{heading}</summary>}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>{body}</div>
                </LazyDetails>
              </section>
            );
          })}
        </>
      )}

      {view === 'holdings' && (
        <HoldingsMonitor holdings={holdings} holdingsLoaded={loaded} items={radar.items} entries={entries} tags={tags} onTag={onTag} sharedDrivers={radar.sharedDrivers} />
      )}
      {view === 'ledger' && (
        <LedgerPanel entries={entries} onEdit={onSave} onDelete={(id) => { removeEntry(id); refresh(); }} onStatus={onStatus} now={now} />
      )}
    </div>
  );
}

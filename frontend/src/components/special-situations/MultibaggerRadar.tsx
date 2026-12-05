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
import { BUCKET_MEANING, EVIDENCE_ORDER, PRIORITY_RANK, QUARANTINE_HEADER, R, box, isOneLine, isQuarantined, type RadarCardHints } from './radar-tokens';
import { radarReconcile, type CountModelIn } from './ss-counts';
import { Chip, btn, input } from './RadarBits';
import { RadarCard, RadarRow } from './RadarCard';
import { LedgerPanel } from './LedgerPanel';
import { LazyDetails, ShowMoreBar, usePrinting } from '@/components/guidance-upgrades/GuMore';
import { HoldingsMonitor } from './HoldingsMonitor';

type Region = 'ALL' | 'IN' | 'US' | 'GLOBAL';
type SubView = 'radar' | 'holdings' | 'ledger';
const CARD_CAP = 30;
const KINDS = Object.keys(KIND_LABEL) as CatalystKind[];
const PRIORITIES = Object.keys(PRIORITY_LABEL) as ResearchPriority[];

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
  /** zzz854: the feed's one count model. When the region is ALL the radar checks that its sections add up to the same shown count. */
  countModel?: CountModelIn;
  confirmedIds: ReadonlySet<string>;
}

export default function MultibaggerRadar({ events, holdings: holdingsProp, region = 'ALL', isLoading, error, countModel, confirmedIds }: MultibaggerRadarProps) {
  const { holdings, loaded } = useHoldings(holdingsProp);
  const { entries, tags, refresh } = useLedgerState();
  const [now] = useState(() => new Date().toISOString());
  const [view, setView] = useState<SubView>('radar');
  const [bucketF, setBucketF] = useState<RadarBucket | 'ALL'>('ALL');
  const [minPri, setMinPri] = useState<ResearchPriority | 'ALL'>('ALL');
  const [evF, setEvF] = useState<EvidenceStatus | 'ALL'>('ALL');
  const [kindF, setKindF] = useState<CatalystKind | 'ALL'>('ALL');
  const [heldOnly, setHeldOnly] = useState(false);
  const [includeExtras, setIncludeExtras] = useState(false);
  // zzz855: per-bucket render limit (30, then 30 more); counts always come from the full bucket.
  const [limits, setLimits] = useState<Record<string, number>>({});
  const printing = usePrinting();

  const built = useMemo(() => {
    try {
      const split = splitRadarInputs((events || []).filter((e) => region === 'ALL' || (e.region || e.primary_filing?.region) === region));
      const hints = new Map<string, RadarCardHints>();
      for (const i of split.inputs) hints.set(i.id, i as RadarCardHints);
      return { radar: buildRadar(split.inputs, { holdings }), failed: null as string | null, heldBackLine: split.heldBack?.line || '', hints, shown: split.inputs.length };
    } catch (e: any) { return { radar: null, failed: String(e?.message || e), heldBackLine: '', hints: new Map<string, RadarCardHints>(), shown: 0 }; }
  }, [events, region, holdings]);

  const heldSet = useMemo(() => new Set(holdings.map(normSymbol)), [holdings]);
  const isHeld = (i: RadarItem) => !!i.ticker && heldSet.has(normSymbol(i.ticker));
  const ledgerIds = useMemo(() => new Set(entries.map((e) => e.id)), [entries]);

  const passes = (i: RadarItem) =>
    (includeExtras || confirmedIds.has(i.id)) &&
    (minPri === 'ALL' || PRIORITY_RANK[i.priority] >= PRIORITY_RANK[minPri]) &&
    (evF === 'ALL' || i.evidence.status === evF) &&
    (kindF === 'ALL' || i.kind === kindF) &&
    (!heldOnly || isHeld(i));

  const sectionCounts: Record<string, number> = {};
  if (built.radar) for (const b of BUCKET_ORDER) sectionCounts[b] = (built.radar.byBucket[b] || []).length;
  const reconcile = built.radar && region === 'ALL' && countModel && typeof countModel.shown === 'number' ? radarReconcile(sectionCounts, countModel.shown, built.radar.counts?.duplicatesMerged ?? 0) : null;
  if (isLoading && !events.length) return <p role="status" style={{ color: R.dim }}>Loading catalysts…</p>;
  if (error && !events.length) return <p role="alert" style={{ color: R.red }}>Catalysts could not be loaded. Use Refresh events to try again.</p>;
  if (!built.radar) return <p role="alert" style={{ color: R.red }}>Radar data is unavailable.</p>;

  const radar = built.radar;
  const order = includeExtras ? BUCKET_ORDER : BUCKET_ORDER.filter(b => b !== 'EVENT_DRIVEN' && !isQuarantined(b));
  const sections = order.filter(b => bucketF === 'ALL' || bucketF === b)
    .map(b => ({ b, all: radar.byBucket[b] || [], list: (radar.byBucket[b] || []).filter(passes) }))
    .filter(({ list }) => list.length > 0);
  const initialLimit = includeExtras ? CARD_CAP : 6;
  const shownCount = sections.reduce((sum, group) => sum + group.list.length, 0);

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
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 750 }}>{includeExtras ? 'All radar signals' : 'Confirmed catalysts'}</h2>
            <span style={{ fontSize: 12, color: R.dim }}>{shownCount} shown</span>
            <button type="button" aria-pressed={includeExtras} onClick={() => { setIncludeExtras(v => !v); setBucketF('ALL'); }} style={btn(R.dim, includeExtras)}>
              {includeExtras ? 'Show confirmed catalysts' : 'Include routine and unchecked'}
            </button>
          </div>
          <details style={{ color: R.dim, fontSize: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Radar filters</summary>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', paddingTop: 6 }}>
              <select aria-label="Radar category" value={bucketF} onChange={event => setBucketF(event.target.value as RadarBucket | 'ALL')} style={{ ...input, width: 'auto' }}>
                <option value="ALL">All categories</option>
                {order.map(b => <option key={b} value={b}>{BUCKET_LABEL[b]}</option>)}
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
          {shownCount === 0 && <p style={box({ padding: 14, fontSize: 13, color: R.dim })}>No catalysts match the current filters.</p>}
          {sections.map(({ b, all, list }, index) => {
            const limit = printing ? list.length : (limits[b] ?? initialLimit);
            const shown = list.slice(0, limit);
            const quarantined = isQuarantined(b);
            const secondary = b === 'SPECIAL_SITUATION';
            const heading = (
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', borderBottom: `1px solid ${R.border}`, paddingBottom: 4 }}>
                <h3 style={{ margin: 0, fontSize: quarantined || secondary ? 12 : 14, fontWeight: 900, letterSpacing: 0.4, color: quarantined ? R.dim : R.text, textTransform: 'uppercase' }}>{BUCKET_LABEL[b]}</h3>
                <Chip color={R.dim}>{list.length}{list.length !== all.length ? ` of ${all.length}` : ''}</Chip>
                <span style={{ fontSize: 12, color: R.dim }}>{BUCKET_MEANING[b]}</span>
              </div>
            );
            const body = (
              <>
                {shown.map((i) => (isOneLine(i)
                  ? <RadarRow key={i.id} item={i} hints={built.hints.get(i.id)} />
                  : <RadarCard key={i.id} item={i} held={isHeld(i)} ownerTag={i.ticker ? tags[normSymbol(i.ticker)] : undefined} ledgerIds={ledgerIds} onSaveLedger={onSave} now={now} hints={built.hints.get(i.id)} />))}
                <ShowMoreBar shown={shown.length} total={list.length} step={CARD_CAP} color={R.cyan}
                  onMore={() => setLimits((s) => ({ ...s, [b]: (s[b] ?? initialLimit) + CARD_CAP }))} onAll={() => setLimits((s) => ({ ...s, [b]: list.length }))} />
              </>
            );
            return (
              <section key={b} data-radar-bucket={b} data-radar-tier={quarantined ? 'quarantine' : secondary ? 'secondary' : 'primary'} aria-label={BUCKET_LABEL[b]} style={{ display: 'flex', flexDirection: 'column', gap: 8, opacity: quarantined ? 0.9 : 1 }}>
                <LazyDetails open={printing || bucketF === b || (!includeExtras && index === 0)} summary={<summary style={{ cursor: 'pointer', listStyle: 'revert' }}>{heading}</summary>}>
                  {quarantined && <div style={{ fontSize: 12, color: R.faint, padding: '6px 0' }}>{QUARANTINE_HEADER}</div>}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: quarantined ? 6 : 8, paddingTop: 6 }}>{body}</div>
                </LazyDetails>
              </section>
            );
          })}
          {radar.items.length > 0 && radar.diagnostics && (
            <details data-radar-diagnostics style={{ fontSize: 12, color: R.dim }}>
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Radar diagnostics</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 4 }}>
                {built.heldBackLine && <div>{built.heldBackLine}</div>}
                {reconcile && <div data-radar-reconcile>{reconcile.holds ? reconcile.text : `Counts differ. ${reconcile.text.replace(' = ', ' vs ')}`}</div>}
                <div>{radar.diagnostics.lines.bottleneck}.</div>
                <div>{radar.diagnostics.lines.structural}.</div>
                <div>{radar.diagnostics.lines.noLink}.</div>
                {radar.diagnostics.bottleneck.examples.length > 0 && <div>Examples: {radar.diagnostics.bottleneck.examples.map((x) => `${x.id} (${x.why})`).join('; ')}</div>}
              </div>
            </details>
          )}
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

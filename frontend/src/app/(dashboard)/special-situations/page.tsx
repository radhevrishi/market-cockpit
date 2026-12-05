'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import DemandResearch from '@/components/special-situations/DemandResearch';
import { ShowMoreBar } from '@/components/guidance-upgrades/GuMore';
import pageStyles from './SpecialSituations.module.css';
import { useSearchParams } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import api from '@/lib/api';
import { computeMergerArb, fmtPct } from '@/lib/merger-arb';
// PATCH 0328 — Wire lifecycle + playbook intelligence into event cards
import { getPlaybook } from '@/lib/specsit-playbooks';
import type { LifecycleState } from '@/lib/special-sit-lifecycle';
import { LIFECYCLE_CONFIG } from '@/lib/special-sit-lifecycle';
// PATCH 0353 — Phase 1 institutional rebuild: wire deal-probability for
// per-row prob chip + the Best Risk/Reward leaderboard at top of feed.
import { computeDealProbability } from '@/lib/deal-probability';
import type { FilingTier } from '@/lib/deal-probability';
// PATCH 0254 — Source-tier classifier (PRIMARY / SPECIALIST / SECONDARY / AGGREGATOR)
import { classifySource, TIER_VISUAL } from '@/lib/source-tiers';
// zzz1066 — one final event set (S01/S04), issuer identity + provenance (S02), separated deal maths (S03)
import { type SpecSitFinalMeta, type FinalCounts } from '@/lib/special-sit-final';
import { computeDealAnalytics, milestoneFor, rankEstablished, effectiveEventType, type DealAnalytics } from '@/lib/special-sit-analytics';
import { finalListOf, evidenceOf, applyEvidenceFilter } from '@/components/special-situations/final-set';

const MultibaggerRadar = dynamic(() => import('@/components/special-situations/MultibaggerRadar'), {
  loading: () => <p role="status">Loading catalysts…</p>,
});

// zzz1066: next-milestone estimates moved to lib/special-sit-analytics.ts (milestoneFor), anchored to the event date.

/** PATCH 0259 — Decay color for the age chip based on event-specific
 *  half-life. Tender offers decay fastest, mergers slowest. */
function ageColorFor(eventType: string, ageHours: number): string {
  const halfLifeDays: Record<string, number> = {
    TENDER_OFFER: 15, BUYBACK_TENDER: 15, OPEN_OFFER: 21, GOING_PRIVATE: 30,
    MERGER_DEFINITIVE: 60, ACQUISITION_PUBLIC: 60,
    SPIN_OFF: 45, DEMERGER_INDIA: 45, IPO_SUBSIDIARY: 30,
    BUYBACK: 30, NCLT_RESOLUTION: 30, INDEX_INCLUSION: 14,
    PREFERENTIAL_ALLOTMENT: 30, PROMOTER_STAKE_UP: 60,
  };
  const hl = (halfLifeDays[eventType] || 30) * 24;
  const ratio = ageHours / hl;
  if (ratio < 0.3) return '#10B981';  // fresh
  if (ratio < 0.7) return '#22D3EE';  // warm
  if (ratio < 1.0) return '#F59E0B';  // aging
  return '#EF4444';                    // expired
}

/** PATCH 0260 — India-specific sub-category refinement from headline. */
function inferIndiaSubcategory(title: string, eventType: string): string | null {
  const t = (title || '').toLowerCase();
  if (/preferential\s+allotment|preferential\s+issue/.test(t)) return 'Preferential allotment';
  if (/warrant.*convert|warrants?\s+conversion/.test(t)) return 'Warrants conversion';
  if (/\bofs\b|offer for sale/.test(t)) return 'OFS (offer for sale)';
  if (/promoter.*(stake|holding).*(increase|up|hike|rise)|promoter\s+buy/.test(t)) return 'Promoter stake hike';
  if (/(nclt|insolvency|resolution\s+plan|cirp)/.test(t)) return 'NCLT / CIRP';
  if (/delist(ing)?/.test(t)) return 'Delisting attempt';
  if (/sme\s+(migration|to\s+main)/.test(t)) return 'SME → Main Board';
  if (/(index\s+inclusion|added to|joining\s+nifty|joining\s+bse)/.test(t)) return 'Index inclusion';
  if (/(index\s+exclusion|removed from)/.test(t)) return 'Index exclusion';
  if (/holding\s+company|hold\s*co|holdco/.test(t)) return 'HoldCo discount';
  if (/sum.?of.?parts|sotp/.test(t)) return 'SoP arbitrage';
  if (/qip|qualified\s+institutional/.test(t)) return 'QIP';
  if (/rights\s+issue/.test(t)) return 'Rights issue';
  return null;
}

/** PATCH 0254 — Map an event_type to its likely institutional alpha source.
 *  Surfaced as a single inline tag so users know WHY this event is tradable
 *  before reading the full card. */
function expectedAlphaFor(eventType: string): { label: string; tone: { solid: string; bg: string; border: string }; typicalIRR?: string } | null {
  // AUDIT_100 #74 — surface historical typical-IRR per event_type for
  // institutional benchmarking. Numbers are static lookups from common
  // arbitrage research (p25/p50/p75 of net IRR after close); not live.
  const yellow = { solid: '#F59E0B', bg: '#F59E0B15', border: '#F59E0B40' };
  const cyan   = { solid: '#22D3EE', bg: '#22D3EE15', border: '#22D3EE40' };
  const green  = { solid: '#10B981', bg: '#10B98115', border: '#10B98140' };
  const violet = { solid: '#A78BFA', bg: '#A78BFA15', border: '#A78BFA40' };
  const map: Record<string, { label: string; tone: typeof yellow; typicalIRR?: string }> = {
    OPEN_OFFER:           { label: 'Spread capture',         tone: cyan,   typicalIRR: '6-12-20% (p25-p50-p75)' },
    TENDER_OFFER:         { label: 'Spread capture',         tone: cyan,   typicalIRR: '5-10-18%' },
    BUYBACK_TENDER:       { label: 'Spread + odd-lot capture', tone: cyan, typicalIRR: '4-9-16%' },
    BUYBACK:              { label: 'Float reduction',        tone: green,  typicalIRR: '2-5-12% over 60-90d' },
    GOING_PRIVATE:        { label: 'Spread + forced exit',   tone: cyan,   typicalIRR: '8-15-25%' },
    MERGER_DEFINITIVE:    { label: 'Spread capture',         tone: cyan,   typicalIRR: '4-8-15%' },
    ACQUISITION_PUBLIC:   { label: 'Spread capture',         tone: cyan,   typicalIRR: '5-10-18%' },
    SPIN_OFF:             { label: 'SoP unlock + re-rating', tone: violet, typicalIRR: '12-25-45% over 6-12mo' },
    DEMERGER_INDIA:       { label: 'HoldCo discount → SoP',  tone: violet, typicalIRR: '10-20-40% over 6-12mo' },
    IPO_SUBSIDIARY:       { label: 'SoP unlock',             tone: violet, typicalIRR: '8-15-30%' },
    PREFERENTIAL_ALLOTMENT: { label: 'Conviction signal · float +', tone: yellow, typicalIRR: '5-15-35% over 12mo' },
    PROMOTER_STAKE_UP:    { label: 'Insider conviction',     tone: yellow, typicalIRR: '8-18-30% over 12mo' },
    INDEX_INCLUSION:      { label: 'Forced buying',          tone: green,  typicalIRR: '3-8-15% in 30d window' },
    INDEX_EXCLUSION:      { label: 'Forced selling',         tone: green,  typicalIRR: '-12 to -5 to -2% in 30d (mean-revert after)' },
    DELISTING:            { label: 'Forced delisting price', tone: cyan,   typicalIRR: '10-25-50% over 6-18mo' },
    NCLT_RESOLUTION:      { label: 'Distressed re-rating',   tone: violet, typicalIRR: '-50 to 30 to 150% (wide variance)' },
    REVERSE_MERGER:       { label: 'Backdoor listing',       tone: violet, typicalIRR: '10-30-70% wide variance' },
  };
  return map[eventType] || null;
}

// ═══════════════════════════════════════════════════════════════════════════
// PATCH 0167 — Rejected Reasons (persistent per-event notes)
// localStorage backed.  Survives every "Refresh" / "Clear" action.  Only
// removable via the explicit delete (✕) icon on the rejection chip.
// ═══════════════════════════════════════════════════════════════════════════
const REJECTED_LS_KEY = 'mc:specsit:rejected:v1';
interface RejectionRecord { reason: string; ts: number; }
type RejectionMap = Record<string, RejectionRecord>;

// PATCH 0453 P1-20 — Audit found this rejection map grew unbounded — over
// a year of usage it could blow past the 5MB localStorage cap. Prune
// entries older than 365 days on load so the user's reject decisions
// auto-expire when the event is long-gone.
const REJECTION_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
function loadRejections(): RejectionMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(REJECTED_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as RejectionMap;
    const now = Date.now();
    const pruned: RejectionMap = {};
    let prunedAny = false;
    for (const [k, v] of Object.entries(parsed)) {
      if (v?.ts && now - v.ts < REJECTION_MAX_AGE_MS) pruned[k] = v;
      else prunedAny = true;
    }
    // Persist the pruned map so the prune happens at most once per session.
    if (prunedAny) {
      try { window.localStorage.setItem(REJECTED_LS_KEY, JSON.stringify(pruned)); } catch {}
    }
    return pruned;
  } catch { return {}; }
}
function saveRejections(map: RejectionMap) {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(REJECTED_LS_KEY, JSON.stringify(map)); } catch {}
}

// ═══════════════════════════════════════════════════════════════════════════
// LIVE FEED — single source of truth
// ═══════════════════════════════════════════════════════════════════════════

// PATCH 0532 — Added CAPEX (Capacity Expansion / New Ventures) and CONCALL
// (First Presentation / Concall) categories. Mirrors backend.
// zzz1057: DISTRESS (NCLT / IBC / OTS) split from TURN (operating turnaround). Mirrors backend.
type Category = 'SPIN' | 'MA' | 'TURN' | 'DISTRESS' | 'CAP' | 'CAPEX' | 'CONCALL';

interface LiveFeedItem {
  id: string;
  title: string;
  link: string;
  source: string;
  region: 'IN' | 'US' | 'GLOBAL';
  pub_date: string;
  age_hours: number;
  category: Category;
  category_label: string;
  tickers: string[];
  description?: string;
}

// PATCH 0105: canonical event from event-intelligence pipeline
interface CanonicalEvent {
  event_id: string;
  event_type: string;
  category: Category;
  target_name?: string;
  primary_filing: LiveFeedItem;
  amendments: LiveFeedItem[];
  amendment_count: number;
  filings: LiveFeedItem[];
  catalyst_score: { raw_score: number; decay_score: number; components: Array<{ label: string; pts: number }> };
  is_tradable: boolean;
  tier: 'TIER_1' | 'TIER_2' | 'WATCHLIST' | 'NOISE';
  tradability_rationale: string;
  why_tradable: { what_happened: string; what_matters: string; what_to_watch: string; what_breaks_thesis: string };
  lifecycle: 'rumor' | 'announced' | 'amended' | 'approved' | 'closed' | 'unknown';
  region: 'IN' | 'US' | 'GLOBAL';
  tickers: string[];
  is_fund: boolean;
  primary_source: boolean;
  age_hours: number;
  /** zzz1066: present on final events (identity, evidence, provenance, roles, sourced terms, missing fields, last checked) */
  final?: SpecSitFinalMeta;
  legacy_event_id?: string;
  quarantine_reason?: string | null;
  merged_into?: string | null;
}

interface LiveFeedResp {
  last_updated: string;
  total: number;
  by_category: Record<Category, LiveFeedItem[]>;
  source_status: Array<{ name: string; ok: boolean; items?: number }>;
  cached?: boolean;
  cache_age_min?: number;
  // PATCH 0105
  events?: CanonicalEvent[];
  by_tier?: Record<'TIER_1' | 'TIER_2' | 'WATCHLIST' | 'NOISE', number>;
  // zzz1066 — the one final set (S01)
  final_contract?: string;
  final_events?: CanonicalEvent[];
  final_event_ids?: string[];
  final_counts?: FinalCounts | null;
}

// PATCH 0437 BUG-029 — localStorage cache prime so the page doesn't flash
// all-zeros on cold load. We store the last successful feed payload and
// serve it as initialData; React Query then refetches in background.
const SPECSIT_LS_KEY = 'mc:specsit:lastfeed:v1';

function useLiveFeed(enabled: boolean) {
  const cached = useMemo((): { data?: LiveFeedResp; ts?: number } | undefined => {
    if (!enabled || typeof window === 'undefined') return undefined;
    try {
      const saved = JSON.parse(localStorage.getItem(SPECSIT_LS_KEY) ?? 'null');
      if (saved?.data && Number.isFinite(saved.ts) && Date.now() - saved.ts < 6 * 3600_000) return saved;
    } catch { /* The next feed request can replace an unusable copy. */ }
    return undefined;
  }, [enabled]);
  return useQuery<LiveFeedResp>({
    queryKey: ['special-situations', 'live-feed'],
    enabled,
    queryFn: async ({ signal }) => {
      const { data } = await api.get('/special-situations/feed', { signal });
      // Prime LS cache for next cold load
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(SPECSIT_LS_KEY, JSON.stringify({ data, ts: Date.now() }));
        }
      } catch {}
      return data;
    },
    initialData: cached?.data,
    initialDataUpdatedAt: cached?.ts,
    staleTime: 30 * 60_000,
    refetchInterval: 30 * 60_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

const CAT_META: Record<Category, { label: string; color: string; icon: string }> = {
  SPIN:    { label: 'Spin-off / Demerger',                color: '#22D3EE', icon: '🔀' },
  MA:      { label: 'M&A / Open Offer / Acquisition',     color: '#FBBF24', icon: '🤝' },
  TURN:    { label: 'Operating Turnaround',               color: '#10B981', icon: '↩️' },
  DISTRESS:{ label: 'Insolvency / Distressed (NCLT · IBC)', color: '#F87171', icon: '⚖' },
  CAP:     { label: 'Capital Allocation / Fund Raising',  color: '#A78BFA', icon: '💰' },
  // PATCH 0532 — new categories
  CAPEX:   { label: 'Capacity Expansion / New Venture',   color: '#F97316', icon: '🏭' },
  CONCALL: { label: 'First Presentation / Concall',       color: '#60A5FA', icon: '🎙' },
};

// ═══════════════════════════════════════════════════════════════════════════
// PAGE
// ═══════════════════════════════════════════════════════════════════════════

type Tab = 'demand' | 'radar' | 'all' | 'analytics' | 'timing' | 'playbook' | 'math' | 'discover';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'demand',    label: 'Demand Research' },
  { id: 'radar',     label: 'Event Radar' },
  { id: 'all',       label: 'Event List' },
  // PATCH 0584 — Special Situations Analytics (mirrors Multibagger Analytics).
  // Wraps the existing merger-arb / deal-probability / playbook libs into a
  // single ranked dashboard: best risk/reward, break-risk flags, catalyst
  // timeline, category distribution, source-tier mix, position sizing.
  { id: 'analytics', label: 'Deal Analytics' },
  { id: 'timing',    label: 'Timing guide' },
  { id: 'playbook',  label: 'Event playbook' },
  { id: 'math',      label: 'Deal calculators' },
  { id: 'discover',  label: 'Source headlines' },
];

export default function SpecialSituationsPage() {
  const searchParams = useSearchParams();
  const tab = searchParams?.get('tab');
  const active = TABS.find(t => t.id === tab)?.id ?? (searchParams?.has('event') ? 'all' : 'demand');
  const demandView = active === 'demand';
  const eventView = ['radar', 'all', 'analytics', 'discover'].includes(active);
  const primaryTabs = TABS.slice(0, 4);
  const tools = TABS.slice(4).filter(t => t.id !== 'discover');
  const activeTool = TABS.slice(4).find(t => t.id === active);

  function selectTab(next: Tab) {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    if (next !== 'all') {
      url.searchParams.delete('issuer');
      url.searchParams.delete('event');
    }
    window.history.pushState(null, '', url);
  }
  const [region, setRegion] = useState<'ALL' | 'IN' | 'US' | 'GLOBAL'>('ALL');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'TIER_1' | 'TIER_2' | 'WATCHLIST'>('ALL');
  // AUDIT_100 #32 — show-only-monitored toggle so users can review what they
  // previously flagged-for-monitor without restoring each one. Pure UI filter,
  // reads from the same REJECTED_LS_KEY localStorage map the card uses.
  const [monitoredOnly, setMonitoredOnly] = useState<boolean>(false);
  const [monitoredMapTick, setMonitoredMapTick] = useState<number>(0);
  // Re-read rejections on tick so child-card "restore" propagates here too.
  const monitoredMap = useMemo<Record<string, { reason?: string; ts: number }>>(() => {
    void monitoredMapTick;
    if (typeof window === 'undefined') return {};
    try { return JSON.parse(window.localStorage.getItem(REJECTED_LS_KEY) || '{}') as any; } catch { return {}; }
  }, [monitoredMapTick]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === REJECTED_LS_KEY) setMonitoredMapTick(t => t + 1); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const monitoredCount = useMemo(() => Object.keys(monitoredMap || {}).length, [monitoredMap]);
  const [catFilterSet, setCatFilterSet] = useState<Set<Category>>(new Set());
  const toggleCat = (c: Category) => setCatFilterSet(prev => {
    const next = new Set(prev);
    if (next.has(c)) next.delete(c); else next.add(c);
    return next;
  });
  const anyFilterActive = tierFilter !== 'ALL' || catFilterSet.size > 0 || monitoredOnly;

  const { data: feed, isLoading, error, refetch, isFetching } = useLiveFeed(eventView);

  // PATCH 0105: PRIMARY data source is now feed.events (canonical events with
  // catalyst scoring, tradability filter, why_tradable blocks).  Old by_category
  // FeedItems are still produced for back-compat + the Discover tab.
  // zzz1066 (audit S01 / S04): the list is the server's ONE final set (`final_events`). No client-side regrouping: the old
  // grouping keyed on (name | type | a date field the feed never had), so every CEAT story of 90 days became "×381 sources".
  // Older cached payloads without final_events fall back to the events that are neither held back nor merged copies.
  const canonicalEvents: CanonicalEvent[] = useMemo(() => finalListOf(feed as any, region) as CanonicalEvent[], [feed, region]);

  const focusEventId = active === 'all' ? searchParams?.get('event') || null : null;
  const issuerFilter = active === 'all' ? searchParams?.get('issuer')?.toUpperCase() || null : null;
  const issuerMarket = searchParams?.get('market');
  const focusEvent = focusEventId ? (finalListOf(feed) as CanonicalEvent[]).find(event => event.event_id === focusEventId) : undefined;
  const matchesIssuer = useCallback((event: CanonicalEvent) => {
    const issuer = event.final?.issuer;
    return !issuerFilter || (issuer?.state === 'RESOLVED' && issuer.ticker === issuerFilter
      && (!issuerMarket || issuer.market === issuerMarket));
  }, [issuerFilter, issuerMarket]);
  const confirmed = useMemo(() => applyEvidenceFilter(canonicalEvents, 'CONFIRMED').filter(e => e.tier !== 'NOISE'), [canonicalEvents]);
  const confirmedIds = useMemo(() => new Set(confirmed.map(e => e.event_id)), [confirmed]);
  const filteredCanonicalEvents: CanonicalEvent[] = useMemo(() => {
    return confirmed.filter(e => {
      if (!matchesIssuer(e)) return false;
      if (tierFilter !== 'ALL' && e.tier !== tierFilter) return false;
      if (catFilterSet.size > 0 && !catFilterSet.has(e.category as Category)) return false;
      // AUDIT_100 #32 — when toggled, render ONLY events the user previously
      // moved to MONITOR. Event id matches the localStorage key used by the card.
      if (monitoredOnly) {
        if (!monitoredMap[e.event_id] && !(e.final?.legacy_ids || []).some((x: string) => monitoredMap[x])) return false;
      }
      return true;
    });
  }, [confirmed, matchesIssuer, tierFilter, catFilterSet, monitoredOnly, monitoredMap]);

  // zzz855: memoised so the All tab (and its risk/reward board) is not rebuilt on every unrelated render
  const { tier1Canonical, tier2Canonical, watchlistCanonical } = useMemo(() => ({
    tier1Canonical: filteredCanonicalEvents.filter((e) => e.tier === 'TIER_1'),
    tier2Canonical: filteredCanonicalEvents.filter((e) => e.tier === 'TIER_2'),
    watchlistCanonical: filteredCanonicalEvents.filter((e) => e.tier === 'WATCHLIST'),
  }), [filteredCanonicalEvents]);

  return (
    <div className={pageStyles.shell}>
      <header className={pageStyles.header}>
        <h1>Special Situations</h1>
        <nav className={pageStyles.tabs} aria-label="Special Situations views">
          {primaryTabs.map(({ id, label }) => (
            <button type="button" key={id} aria-pressed={id === active} onClick={() => selectTab(id)}>{label}</button>
          ))}
          <details className={pageStyles.tools}>
            <summary>{activeTool?.label ?? 'Research tools'}</summary>
            <div className={pageStyles.toolMenu}>
              {tools.map(({ id, label }) => (
                <button type="button" key={id} aria-pressed={id === active} onClick={event => {
                  event.currentTarget.closest('details')?.removeAttribute('open');
                  selectTab(id);
                }}>{label}</button>
              ))}
            </div>
          </details>
        </nav>
      </header>
      <div className={pageStyles.body}>
        {eventView && (
          <div className={pageStyles.eventBar}>
            {!focusEventId && <label>Market
              <select value={region} onChange={event => setRegion(event.target.value as typeof region)}>
                <option value="ALL">All markets</option>
                <option value="IN">India</option>
                <option value="US">United States</option>
                <option value="GLOBAL">Global</option>
              </select>
            </label>}
            {issuerFilter && <button type="button" onClick={() => {
              const url = new URL(window.location.href);
              url.searchParams.delete('issuer');
              window.history.replaceState(null, '', url);
            }}>Clear {issuerFilter} filter ×</button>}
            {focusEventId && <button type="button" onClick={() => {
              const url = new URL(window.location.href);
              url.searchParams.delete('event');
              url.searchParams.set('tab', 'all');
              window.history.replaceState(null, '', url);
            }}>Back to confirmed events</button>}
            {active === 'all' && !focusEventId && <details className={pageStyles.filters}>
              <summary>Event filters{anyFilterActive ? ' · on' : ''}</summary>
              <div className={pageStyles.filterBody}>
                <label>Priority
                  <select value={tierFilter} onChange={event => setTierFilter(event.target.value as typeof tierFilter)}>
                    <option value="ALL">All priorities</option>
                    <option value="TIER_1">Hard catalyst</option>
                    <option value="TIER_2">Potential catalyst</option>
                    <option value="WATCHLIST">Watchlist</option>
                  </select>
                </label>
                <fieldset><legend>Event types</legend>
                  {(Object.keys(CAT_META) as Category[]).map(c => <label key={c}>
                    <input type="checkbox" checked={catFilterSet.has(c)} onChange={() => toggleCat(c)} /> {CAT_META[c].label}
                  </label>)}
                </fieldset>
                {monitoredCount > 0 && <label><input type="checkbox" checked={monitoredOnly} onChange={() => setMonitoredOnly(v => !v)} /> Monitored only</label>}
                <button type="button" onClick={() => { setTierFilter('ALL'); setCatFilterSet(new Set()); setMonitoredOnly(false); }}>Reset filters</button>
              </div>
            </details>}
            <button type="button" className={pageStyles.refresh} disabled={isFetching} onClick={() => void refetch()}>
              {isFetching ? 'Refreshing…' : 'Refresh events'}
            </button>
          </div>
        )}
        {demandView && <DemandResearch />}
        {active === 'radar' && (
          <MultibaggerRadar events={canonicalEvents} region={region} isLoading={isLoading} error={error} confirmedIds={confirmedIds} />
        )}
        {active === 'all' && (
          focusEvent
            ? <CanonicalEventCard key={focusEvent.event_id} ev={focusEvent} />
            : <AllSituationsCanonical isLoading={isLoading} error={error} tier1={focusEventId ? [] : tier1Canonical}
                tier2={focusEventId ? [] : tier2Canonical} watchlist={focusEventId ? [] : watchlistCanonical} linked={!!focusEventId} />
        )}
        {active === 'analytics' && (
          <SpecsitAnalytics events={confirmed} isLoading={isLoading} />
        )}
        {active === 'timing' && <TimingRules />}
        {active === 'playbook' && <Playbook />}
        {active === 'math' && <MathPanels />}
        {active === 'discover' && <DiscoverScanner feed={feed} isLoading={isLoading} error={error} refetch={refetch} isFetching={isFetching} region={region} setRegion={setRegion} />}
      </div>
    </div>
  );
}

const TIER_COLOR = { TIER_1: '#EF4444', TIER_2: '#F59E0B', WATCHLIST: '#94A3B8' };
const TIER_LABEL = { TIER_1: 'Hard catalysts', TIER_2: 'Potential catalysts', WATCHLIST: 'Watchlist' };

const EVENT_TYPE_META: Record<string, { icon: string; color: string }> = {
  TENDER_OFFER:           { icon: '🤝', color: '#FBBF24' },
  GOING_PRIVATE:          { icon: '🔒', color: '#FBBF24' },
  MERGER_RECOMMENDATION:  { icon: '✉️', color: '#FBBF24' },
  MERGER_DEFINITIVE:      { icon: '🤝', color: '#FBBF24' },
  SPIN_OFF:               { icon: '🔀', color: '#22D3EE' },
  OPEN_OFFER:             { icon: '🤝', color: '#FBBF24' },
  BUYBACK_TENDER:         { icon: '💰', color: '#A78BFA' },
  BUYBACK_OPEN_MARKET:    { icon: '💰', color: '#A78BFA' },
  BONUS_ISSUE:            { icon: '🎁', color: '#A78BFA' },
  STOCK_SPLIT:            { icon: '✂️', color: '#A78BFA' },
  DIVIDEND_HIKE:          { icon: '💵', color: '#A78BFA' },
  RIGHTS_ISSUE:           { icon: '📜', color: '#A78BFA' },
  QIP_PLACEMENT:          { icon: '🏦', color: '#A78BFA' },
  DEMERGER_INDIA:         { icon: '🇮🇳', color: '#22D3EE' },
  IPO_SUBSIDIARY:         { icon: '🚀', color: '#22D3EE' },
  TURNAROUND_OPERATING:   { icon: '↩️', color: '#10B981' },
  TURNAROUND_NARRATIVE:   { icon: '↩️', color: '#94A3B8' },
  STAKE_SALE:             { icon: '🤝', color: '#FBBF24' },
  ACQUISITION_PUBLIC:     { icon: '🤝', color: '#FBBF24' },
  NEWS_RUMOR:             { icon: '❓', color: '#94A3B8' },
  UNCLASSIFIED:           { icon: '·',  color: '#6B7A8D' },
};

// ═══════════════════════════════════════════════════════════════════════════
// PATCH 0353 — BEST RISK/REWARD LEADERBOARD
//
// Top 5 events ranked by EV score (probability-weighted annualized IRR for
// arb events; catalyst decay-score fallback otherwise). Shows the same
// chip strip the per-row cards show (spread / IRR / prob / days / state)
// so the user can scan the top opportunities at a glance without scrolling
// the full feed.
// ═══════════════════════════════════════════════════════════════════════════

function BestRiskRewardBoard({ events }: { events: CanonicalEvent[] }) {
  // zzz1066 (S03): only events with ALL inputs established (live price, stated per-share consideration, stated completion date,
  // downside assumption) are ranked. Playbook spreads × heuristic probabilities are no longer shown as a deal's return.
  const ranked = useMemo(() => rankEstablished(events.map((ev) => ({ item: ev, a: computeDealAnalytics(dealInputOf(ev)) }))).slice(0, 5), [events]);
  if (ranked.length === 0) return null;
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 900, color: 'var(--mc-warn)', letterSpacing: '0.5px', marginBottom: 8 }}>🏆 RISK / REWARD — established terms only</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
        {ranked.map(({ item: ev, a }, idx) => (
          <div key={ev.event_id} style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderRadius: 8, padding: '10px 12px', fontSize: 11 }}>
            <div style={{ fontWeight: 800, color: 'var(--mc-text-1)' }}>#{idx + 1} {ev.final?.issuer.ticker || ev.final?.issuer.name || ev.primary_filing.title}</div>
            <div style={{ color: 'var(--mc-text-3)', marginTop: 4 }}>
              If completed: {a.live!.successPayoffPct.toFixed(1)}% in {a.live!.daysRemaining}d · if it fails: {a.live!.failurePayoffPct.toFixed(1)}% · break-even completion odds {a.live!.breakEvenProbabilityPct.toFixed(0)}%
            </div>
            <div style={{ color: 'var(--mc-text-4)', marginTop: 4, fontSize: 10 }}>Assumes: {a.live!.assumptions.join('; ')}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** zzz1066 — the deal-maths input of an event: sourced terms from the final record, never the playbook. */
function dealInputOf(ev: CanonicalEvent) {
  return {
    event_type: ev.event_type, title: ev.primary_filing?.title, description: ev.primary_filing?.description,
    event_date: ev.final?.event_date || ev.primary_filing?.pub_date || null, region: ev.region,
    terms_fields: ev.final?.terms_fields || null, terms_kind: ev.final?.terms_kind || null,
    sec_form: /\bSC\s*TO-I\b/i.test(ev.primary_filing?.title || '') ? 'SC TO-I' : null,
  };
}

// Issuer identity, reported terms, and the original source for each event.
const MARKET_FLAG: Record<string, string> = { IN: '🇮🇳 IN', US: '🇺🇸 US' };
function IdentityChip({ id }: { id: SpecSitFinalMeta['issuer'] }) {
  const resolved = id.state === 'RESOLVED' && !!id.ticker;
  return (
    <span data-ss-identity={id.state} title={`${resolved ? 'Listed security' : 'Unresolved issuer'} — ${id.basis}`}
      style={{ fontSize: 11, fontWeight: 700, padding: '1px 6px', borderRadius: 3, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        color: resolved ? '#38A9E8' : 'var(--mc-text-3)', border: resolved ? '1px solid color-mix(in srgb, var(--mc-accent) 25%, transparent)' : '1px dashed var(--mc-bg-4)',
        backgroundColor: resolved ? 'color-mix(in srgb, var(--mc-accent) 13%, transparent)' : 'transparent' }}>
      {resolved ? id.ticker : 'UNRESOLVED'}{id.market ? ` · ${MARKET_FLAG[id.market]}` : ''}{!resolved && id.name ? ` · ${id.name}` : ''}
    </span>
  );
}
function EvidenceChips({ meta, evidence }: { meta?: SpecSitFinalMeta; evidence: ReturnType<typeof evidenceOf> }) {
  const conf = evidence === 'CONFIRMED';
  const filed = meta?.provenance === 'FILED';
  return (
    <>
      <span data-ss-evidence={evidence}
        style={{ fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 3, letterSpacing: 0.3, color: conf ? 'var(--mc-bullish)' : 'var(--mc-warn)', border: `1px solid ${conf ? 'color-mix(in srgb, var(--mc-bullish) 35%, transparent)' : 'color-mix(in srgb, var(--mc-warn) 35%, transparent)'}` }}>
        {conf ? 'Confirmed' : 'Source unverified'}
      </span>
      {meta && <span data-ss-provenance={meta.provenance} title={meta.provenance_basis}
        style={{ fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 3, letterSpacing: 0.3, color: filed ? 'var(--mc-bullish)' : 'var(--mc-state-persistent)', border: '1px solid var(--mc-bg-4)' }}>
        {meta.provenance}
      </span>}
    </>
  );
}
function EvidenceBlock({ meta }: { meta: SpecSitFinalMeta }) {
  const row = { display: 'flex', gap: 6, flexWrap: 'wrap' as const, alignItems: 'baseline' };
  return (
    <div data-ss-evidence-block onClick={(e) => e.stopPropagation()} style={{ marginTop: 6, fontSize: 11, color: 'var(--mc-text-3)', display: 'flex', flexDirection: 'column', gap: 3, cursor: 'default' }}>
      <div style={row}>
        <span style={{ color: 'var(--mc-text-4)' }}>Issuer:</span><strong style={{ color: 'var(--mc-text-1)' }}>{meta.issuer.name || 'not identified'}</strong>
        {meta.roles.acquirer && <><span style={{ color: 'var(--mc-text-4)' }}>· Acquirer:</span><span>{meta.roles.acquirer}</span></>}
        {meta.roles.target && <><span style={{ color: 'var(--mc-text-4)' }}>· Target:</span><span>{meta.roles.target}</span></>}
      </div>
      <div style={row}>
        <span style={{ color: 'var(--mc-text-4)' }}>Reported terms:</span>
        {meta.reported_terms.length ? meta.reported_terms.map((t) => <span key={t.field} title={t.value}>{t.label}: <strong style={{ color: 'var(--mc-text-1)' }}>{t.value.length > 60 ? `${t.value.slice(0, 60)}…` : t.value}</strong></span>) : <span style={{ fontStyle: 'italic' }}>none stated in the source</span>}
      </div>
      {meta.missing_fields.length > 0 && (
        <div style={row}><span style={{ color: 'var(--mc-text-4)' }}>Not stated:</span><span>{meta.missing_fields.join(' · ')}</span></div>
      )}
      <div style={row}>
        <span style={{ color: 'var(--mc-text-4)' }}>Source:</span>
        {meta.source_url ? <a href={meta.source_url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--mc-cyan)' }}>{meta.provenance === 'FILED' ? 'filing document' : meta.source_label || 'news report'} ↗</a> : <span>—</span>}
      </div>
    </div>
  );
}
function MilestoneLine({ m }: { m: NonNullable<DealAnalytics['milestone']> }) {
  const d = new Date(`${m.date}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return (
    <div data-ss-milestone={m.overdue ? 'overdue' : m.kind} style={{ marginTop: 4, marginBottom: 6, fontSize: 11, color: 'var(--mc-text-3)', fontFamily: 'ui-monospace, monospace' }}>
      <span style={{ color: m.overdue ? 'var(--mc-bearish)' : 'var(--mc-cyan)', fontWeight: 700, marginRight: 6 }}>→</span>
      <span>{m.label}: {d}</span>
      {m.overdue ? <span style={{ marginLeft: 8, color: 'var(--mc-bearish)', fontWeight: 700 }}>OVERDUE · {-m.daysOut}d past{m.kind === 'ESTIMATE' ? ' the typical date' : ''}</span>
        : <span style={{ marginLeft: 8, fontSize: 10, color: 'var(--mc-text-4)' }}>· in {m.daysOut}d</span>}
    </div>
  );
}
function DealMathsStrip({ deal, cmp, currency }: { deal: DealAnalytics; cmp: number | null; currency: string }) {
  const t = deal.sourced;
  const chip = { padding: '1px 6px', borderRadius: 3, border: '1px solid var(--mc-bg-4)' } as const;
  return (
    <div data-ss-deal-maths style={{ marginTop: 6, display: 'flex', gap: 6, fontSize: 10, flexWrap: 'wrap', alignItems: 'center', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: 'var(--mc-text-3)' }}>
      {t.perShare && <span style={chip} title="Stated by the source">Per share (stated): <strong style={{ color: 'var(--mc-text-1)' }}>{t.perShare.text}</strong></span>}
      {t.programmeSize && <span style={chip} title="Total size of the programme — not a per-share price">Programme size: <strong style={{ color: 'var(--mc-text-1)' }}>{t.programmeSize}</strong></span>}
      {t.totalConsideration && <span style={chip}>Total value: <strong style={{ color: 'var(--mc-text-1)' }}>{t.totalConsideration}</strong></span>}
      {t.acquiredStake && <span style={chip}>Stake: <strong style={{ color: 'var(--mc-text-1)' }}>{t.acquiredStake}</strong></span>}
      {cmp != null && <span style={chip}>Price now: <strong style={{ color: 'var(--mc-text-1)' }}>{currency}{cmp.toLocaleString()}</strong></span>}
      {deal.grossSpreadPct != null && <span style={chip} title="Stated per-share consideration vs price now, before costs">Gross spread: <strong style={{ color: deal.grossSpreadPct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{deal.grossSpreadPct >= 0 ? '+' : ''}{deal.grossSpreadPct.toFixed(2)}%</strong></span>}
      {deal.live ? (
        <span style={{ ...chip, color: 'var(--mc-warn)' }} title={`Assumes: ${deal.live.assumptions.join('; ')}`}>
          If completed {deal.live.successPayoffPct.toFixed(1)}% · if it fails {deal.live.failurePayoffPct.toFixed(1)}% · break-even odds {deal.live.breakEvenProbabilityPct.toFixed(0)}%
        </span>
      ) : deal.notEstablished.length > 0 && !deal.notEstablished[0].startsWith('not a spread trade') ? (
        <span data-ss-not-established style={{ ...chip, borderStyle: 'dashed' }} title="A live return needs all of: price now, stated per-share consideration, stated completion date, downside if the deal fails">
          Return: Not established — missing {deal.notEstablished.join(', ')}
        </span>
      ) : null}
      {deal.illustrative && (
        <span style={{ ...chip, borderStyle: 'dotted', color: 'var(--mc-text-4)' }} title={deal.prior?.source || ''}>
          Illustration (typical deal, not this one): spread {deal.illustrative.spreadPct}% over ~{deal.illustrative.closeDays}d
        </span>
      )}
      {deal.prior && (
        <span style={{ ...chip, color: 'var(--mc-text-4)' }} title={deal.prior.source}>
          Prior (event type): {deal.prior.successRatePct}% completed · ~{deal.prior.avgCloseDays}d
        </span>
      )}
    </div>
  );
}

function AllSituationsCanonical({ isLoading, error, tier1, tier2, watchlist, linked }: {
  isLoading: boolean; error: unknown; tier1: CanonicalEvent[]; tier2: CanonicalEvent[]; watchlist: CanonicalEvent[]; linked: boolean;
}) {
  if (isLoading) return <p role="status">Loading events…</p>;
  if (error && !tier1.length && !tier2.length && !watchlist.length) return <p role="alert">Events could not be loaded. Use Refresh events to try again.</p>;
  if (!tier1.length && !tier2.length && !watchlist.length) {
    return <p role="status">{linked ? 'This event is no longer available.' : 'No confirmed events match these filters.'}</p>;
  }
  return (
    <>
      {/* PATCH 0353 — Top-of-feed leaderboard. Combines Tier 1 + Tier 2 so
          the best risk/reward events surface regardless of which tier the
          classifier landed them in. */}
      <BestRiskRewardBoard events={[...tier1, ...tier2]} />
      {tier1.length > 0 && <CanonicalSection label={TIER_LABEL.TIER_1} color={TIER_COLOR.TIER_1} events={tier1} defaultExpanded />}
      {tier2.length > 0 && <CanonicalSection label={TIER_LABEL.TIER_2} color={TIER_COLOR.TIER_2} events={tier2} defaultExpanded />}
      {watchlist.length > 0 && <CanonicalSection label={TIER_LABEL.WATCHLIST} color={TIER_COLOR.WATCHLIST} events={watchlist} defaultExpanded={false} />}
    </>
  );
}

function CanonicalSection({ label, color, events, defaultExpanded }: { label: string; color: string; events: CanonicalEvent[]; defaultExpanded?: boolean }) {
  const [collapsed, setCollapsed] = useState(!defaultExpanded);
  const [limit, setLimit] = useState(30); // zzz855: 30 cards, then "Show 30 more" (was a dead end at 30)
  return (
    <div>
      <button onClick={() => setCollapsed(!collapsed)} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', borderLeft: `3px solid ${color}`, paddingLeft: 12, marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color, letterSpacing: '0.4px' }}>{collapsed ? '▸' : '▾'} {label}</div>
      </button>
      {!collapsed && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {events.slice(0, limit).map((e) => <CanonicalEventCard key={e.event_id} ev={e} />)}
          <ShowMoreBar shown={Math.min(limit, events.length)} total={events.length} step={30} color="var(--mc-text-4)" onMore={() => setLimit((l) => l + 30)} onAll={() => setLimit(events.length)} />
        </div>
      )}
    </div>
  );
}

// PATCH 0128 — fetch a single quote for the first ticker on an event card.
// Reuses the same /market/quotes endpoint other tabs use.  Returns null
// when no ticker / no live quote available.
function useDealQuote(ticker: string | undefined) {
  return useQuery<{ price: number | null }>({
    queryKey: ['spec-sit', 'quote', ticker || ''],
    queryFn: async () => {
      if (!ticker) return { price: null };
      try {
        const { data } = await api.post('/market/quotes', { symbols: [ticker] });
        const px = Array.isArray(data) ? data[0]?.price : data?.[ticker]?.price ?? data?.price;
        const n = Number(px);
        return { price: Number.isFinite(n) && n > 0 ? n : null };
      } catch { return { price: null }; }
    },
    enabled: !!ticker,
    staleTime: 5 * 60_000,
    retry: 0,
  });
}

function CanonicalEventCard({ ev }: { ev: CanonicalEvent }) {
  const [expanded, setExpanded] = useState(false);
  const meta = EVENT_TYPE_META[ev.event_type] || EVENT_TYPE_META.UNCLASSIFIED;
  const ageLabel = ev.age_hours < 24 ? `${ev.age_hours}h` : `${Math.round(ev.age_hours / 24)}d`;
  // PATCH 0259 — decay color, 0258 — next catalyst, 0260 — india subcat
  const ageColor = ageColorFor(ev.event_type, ev.age_hours);
  const indiaSubcat = ev.region === 'IN' ? inferIndiaSubcategory(ev.primary_filing?.title || '', ev.event_type) : null;
  // PATCH 0167 — Rejected reason persistence
  const [rejection, setRejection] = useState<RejectionRecord | null>(null);
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [draftReason, setDraftReason] = useState('');
  // zzz1066: notes saved against the pre-canonical id still show (legacy_ids)
  const legacyIds = ev.final?.legacy_ids || (ev.legacy_event_id ? [ev.legacy_event_id] : []);
  useEffect(() => {
    const all = loadRejections();
    setRejection(all[ev.event_id] || legacyIds.map((x) => all[x]).find(Boolean) || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev.event_id]);
  const saveRejection = () => {
    const txt = draftReason.trim();
    if (!txt) return;
    const all = loadRejections();
    all[ev.event_id] = { reason: txt, ts: Date.now() };
    saveRejections(all);
    setRejection(all[ev.event_id]);
    setShowRejectInput(false);
    setDraftReason('');
  };
  const deleteRejection = () => {
    const all = loadRejections();
    delete all[ev.event_id];
    for (const x of legacyIds) delete all[x];
    saveRejections(all);
    setRejection(null);
  };
  // zzz1066 (audit S03): deal maths from SOURCED terms only. The card used to read "$10M" from a headline as a per-share
  // offer, fill missing spreads / durations from the playbook, and multiply by a heuristic probability. Now: a live price
  // is fetched only for a resolved issuer; spread / return show only when price, per-share consideration, completion date and
  // a downside assumption all exist; the playbook appears as a labelled illustration + historical prior.
  const identity = ev.final?.issuer || null;
  const primaryTicker = identity && identity.state === 'RESOLVED' ? identity.ticker || undefined : undefined;
  const dealIn = useMemo(() => ({
    event_type: ev.event_type, title: ev.primary_filing?.title, description: ev.primary_filing?.description,
    event_date: ev.final?.event_date || ev.primary_filing?.pub_date || null, region: ev.region,
    terms_fields: ev.final?.terms_fields || null, terms_kind: ev.final?.terms_kind || null,
    sec_form: /\bSC\s*TO-I\b/i.test(ev.primary_filing?.title || '') ? 'SC TO-I' : null,
  }), [ev]);
  const isArbType = ['OPEN_OFFER', 'TENDER_OFFER', 'GOING_PRIVATE', 'MERGER_DEFINITIVE', 'ACQUISITION_PUBLIC', 'BUYBACK_TENDER'].includes(effectiveEventType(dealIn));
  const { data: dealQuote } = useDealQuote(isArbType && (ev.tier === 'TIER_1' || ev.tier === 'TIER_2') ? primaryTicker : undefined);
  const cmp = dealQuote?.price ?? null;
  const deal = useMemo(() => computeDealAnalytics(dealIn, { cmp }), [dealIn, cmp]);
  const alphaType = effectiveEventType(dealIn);
  return (
    <div style={{
      backgroundColor: rejection ? '#1A0E10' : 'var(--mc-bg-1)',
      border: `1px solid ${rejection ? 'color-mix(in srgb, var(--mc-bearish) 25%, transparent)' : 'var(--mc-border-1)'}`,
      borderLeft: `3px solid ${rejection ? 'var(--mc-bearish)' : meta.color}`,
      borderRadius: 10,
      opacity: rejection ? 0.85 : 1,
    }}>
      {/* PATCH 0167/0254 — 'MONITOR' chip (was 'REJECTED' — softer, institutional). */}
      {rejection && (
        <div style={{ padding: '8px 16px 0', display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
          <span style={{ color: 'var(--mc-text-3)', fontWeight: 800, letterSpacing: '0.4px' }}>◯ MONITOR</span>
          <span style={{ color: 'var(--mc-text-2)', flex: 1, fontStyle: 'italic' }}>{rejection.reason}</span>
          <span style={{ color: 'var(--mc-text-4)', fontSize: 10 }}>{new Date(rejection.ts).toLocaleDateString('en-IN')}</span>
          <button onClick={(e) => { e.stopPropagation(); deleteRejection(); }}
            title="Remove monitor flag"
            style={{ padding: '2px 6px', borderRadius: 3, border: '1px solid color-mix(in srgb, var(--mc-text-3) 38%, transparent)', background: 'transparent', color: 'var(--mc-text-3)', cursor: 'pointer', fontWeight: 700, fontSize: 11 }}>
            ✕
          </button>
        </div>
      )}
      {showRejectInput && (
        <div onClick={(e) => e.stopPropagation()} style={{ padding: '8px 16px 0', display: 'flex', gap: 6, alignItems: 'center' }}>
          <input autoFocus value={draftReason} onChange={(e) => setDraftReason(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') saveRejection(); if (e.key === 'Escape') setShowRejectInput(false); }}
            placeholder="Reason for monitoring (e.g. await filing, no spread, low confidence)…  Enter to save, Esc to cancel"
            style={{ flex: 1, padding: '4px 8px', backgroundColor: 'var(--mc-bg-1)', border: '1px solid color-mix(in srgb, var(--mc-text-3) 25%, transparent)', borderRadius: 4, color: 'var(--mc-text-1)', fontSize: 11, outline: 'none' }} />
          <button onClick={saveRejection} style={{ padding: '4px 10px', borderRadius: 4, border: '1px solid color-mix(in srgb, var(--mc-text-3) 38%, transparent)', background: 'color-mix(in srgb, var(--mc-text-3) 8%, transparent)', color: 'var(--mc-text-3)', fontSize: 11, cursor: 'pointer', fontWeight: 700 }}>Save</button>
        </div>
      )}
      <button onClick={() => setExpanded((s) => !s)} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: '12px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 800, color: meta.color, padding: '2px 8px', borderRadius: 4, backgroundColor: `${meta.color}18`, border: `1px solid ${meta.color}40` }}>
            {meta.icon} {ev.event_type.replace(/_/g, ' ')}
          </span>
          <span style={{ fontSize: 11, fontWeight: 700, color: ev.region === 'IN' ? 'var(--mc-warn)' : 'var(--mc-cyan)' }}>
            {ev.region === 'IN' ? '🇮🇳' : ev.region === 'US' ? '🇺🇸' : '🌐'}
          </span>
          {ev.target_name && (
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--mc-text-1)' }}>{ev.target_name}</span>
          )}
          {/* zzz1066 (S02): issuer identity confirmed in a security list, or said to be unresolved — never a headline token */}
          {identity ? <IdentityChip id={identity} /> : ev.tickers.slice(0, 4).map((t) => (
            <span key={t} title="Ticker from the feed (older payload, not checked against a security list)" style={{ fontSize: 11, fontWeight: 700, color: 'var(--mc-text-3)', border: '1px dashed var(--mc-bg-4)', padding: '1px 6px', borderRadius: 3, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
              {t}?
            </span>
          ))}
          <EvidenceChips meta={ev.final} evidence={evidenceOf(ev)} />
          {ev.amendment_count > 0 && (
            <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--mc-warn)', padding: '1px 7px', borderRadius: 3, backgroundColor: 'color-mix(in srgb, var(--mc-warn) 9%, transparent)', border: '1px solid color-mix(in srgb, var(--mc-warn) 25%, transparent)' }}>
              + {ev.amendment_count} amendment{ev.amendment_count > 1 ? 's' : ''}
            </span>
          )}
          {ev.lifecycle && ev.lifecycle !== 'unknown' && (
            <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--mc-text-3)', padding: '1px 6px', borderRadius: 3, backgroundColor: 'var(--mc-bg-4)' }}>
              {ev.lifecycle}
            </span>
          )}
          {/* PATCH 0254 — Expected-alpha tag derived from event_type. Tells the
              user WHAT KIND of trade this is before they read the full card. */}
          {(() => {
            // zzz1066: a buyback is "spread + odd-lot capture" only when the source says it is a tender
            const alpha = expectedAlphaFor(alphaType === 'BUYBACK_OPEN_MARKET' ? 'BUYBACK' : alphaType);
            if (!alpha) return null;
            // AUDIT_100 #74 — tooltip surfaces historical p25-p50-p75 IRR
            const tip = alpha.typicalIRR
              ? `Usual source of return for this event type: ${alpha.label}. Historical prior (not this deal): ${alpha.typicalIRR}`
              : 'Expected source of alpha for this event type';
            return (
              <span title={tip}
                style={{ fontSize: 10, fontWeight: 700,
                  color: alpha.tone.solid, backgroundColor: alpha.tone.bg,
                  border: `1px solid ${alpha.tone.border}`,
                  padding: '1px 7px', borderRadius: 3, cursor: 'help',
                }}>
                α {alpha.label}
              </span>
            );
          })()}
          {/* PATCH 0260 — India sub-category tag */}
          {indiaSubcat && (
            <span title="India-specific event sub-type inferred from headline keywords"
              style={{ fontSize: 10, fontWeight: 700, color: 'var(--mc-warn)', padding: '1px 7px', borderRadius: 3, backgroundColor: 'color-mix(in srgb, var(--mc-warn) 9%, transparent)', border: '1px solid color-mix(in srgb, var(--mc-warn) 25%, transparent)' }}>
              🇮🇳 {indiaSubcat}
            </span>
          )}
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--mc-text-4)' }}>
            <span title="Catalyst score (decay-adjusted)">Score {ev.catalyst_score.decay_score.toFixed(0)}</span>
            {/* PATCH 0254 — Source-tier badge (PRIMARY/SPECIALIST/SECONDARY/AGGREGATOR) */}
            {(() => {
              const src = ev.primary_filing.source || '';
              const url = (ev.primary_filing as any).url || '';
              const tier = classifySource(src, url);
              const v = TIER_VISUAL[tier];
              return (
                <span title={`${v.label} source — ${v.description}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 3,
                    fontSize: 9, fontWeight: 700, fontFamily: 'ui-monospace, monospace',
                    color: v.tone.solid, backgroundColor: v.tone.bg,
                    border: `1px solid ${v.tone.border}`,
                    padding: '1px 5px', borderRadius: 3, letterSpacing: '0.3px',
                  }}>{v.glyph} {v.label}</span>
              );
            })()}
            {/* PATCH 0259 — Decay-color age chip */}
            <span title={`Age vs typical half-life for ${ev.event_type}`}
              style={{ fontFamily: 'ui-monospace, monospace', color: ageColor, fontWeight: 700 }}>
              {ageLabel}
            </span>
            <span>{ev.primary_filing.source}</span>
            <ExternalLink style={{ width: 11, height: 11 }} />
          </span>
        </div>
        {/* zzz1066 (S03): next milestone — a stated date, or an estimate anchored to the EVENT date; overdue says overdue */}
        {deal.milestone && <MilestoneLine m={deal.milestone} />}
        <div style={{ display: 'none' }}>{/* placeholder to keep JSX shape from previous code */}
        </div>
        <div style={{ fontSize: 13, color: 'var(--mc-text-1)', fontWeight: 500, lineHeight: 1.4 }}>{ev.primary_filing.title}</div>
        {ev.final && <EvidenceBlock meta={ev.final} />}
        <DealMathsStrip deal={deal} cmp={cmp} currency={deal.sourced.perShare?.currency || (identity?.market === 'IN' || ev.region === 'IN' ? '₹' : '$')} />
        {!expanded && (
          <div style={{ fontSize: 11, color: 'var(--mc-text-3)', marginTop: 4, fontStyle: 'italic', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1 }}>{ev.tradability_rationale}</span>
            {!rejection && !showRejectInput && (
              <span
                role="button"
                onClick={(e) => { e.stopPropagation(); setShowRejectInput(true); }}
                title="Mark as Monitor — defers acting on this event without deleting it"
                style={{ fontSize: 10, padding: '1px 7px', borderRadius: 3, border: '1px solid color-mix(in srgb, var(--mc-text-3) 38%, transparent)', color: 'var(--mc-text-3)', cursor: 'pointer', fontWeight: 700, letterSpacing: '0.4px' }}>
                ◯ MONITOR
              </span>
            )}
          </div>
        )}
      </button>
      {expanded && (
        <div style={{ padding: '0 16px 14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* PATCH 0328 — Playbook intelligence: institutional priors for
              this event type (avg close, success rate, typical spread,
              dominant failure modes, retail-overhang flag). */}
          {(() => {
            const pb = getPlaybook(alphaType);
            if (!pb) return null;
            return (
              <div style={{ backgroundColor: 'var(--mc-bg-0)', border: '1px solid var(--mc-bg-4)', borderLeft: '3px solid var(--mc-state-persistent)', borderRadius: 6, padding: '10px 14px' }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--mc-state-persistent)', letterSpacing: '0.4px', marginBottom: 8 }}>
                  📐 HISTORICAL PRIOR — {pb.label} (event type, not this deal)
                </div>
                <div style={{ fontSize: 10, color: 'var(--mc-text-4)', marginBottom: 8, lineHeight: 1.4 }}>{deal.prior?.source}</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 8 }}>
                  <div style={{ backgroundColor: 'var(--mc-bg-1)', padding: '6px 10px', borderRadius: 4 }}>
                    <div style={{ fontSize: 9, color: 'var(--mc-text-4)', fontWeight: 700, letterSpacing: '0.5px' }}>AVG CLOSE</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--mc-text-1)' }}>{pb.avg_close_days}d</div>
                    <div style={{ fontSize: 9, color: 'var(--mc-text-4)' }}>p25–p75: {pb.close_days_range[0]}–{pb.close_days_range[1]}d</div>
                  </div>
                  <div style={{ backgroundColor: 'var(--mc-bg-1)', padding: '6px 10px', borderRadius: 4 }}>
                    <div style={{ fontSize: 9, color: 'var(--mc-text-4)', fontWeight: 700, letterSpacing: '0.5px' }}>SUCCESS RATE</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: pb.success_rate_pct >= 90 ? 'var(--mc-bullish)' : pb.success_rate_pct >= 75 ? 'var(--mc-warn)' : 'var(--mc-bearish)' }}>
                      {pb.success_rate_pct}%
                    </div>
                  </div>
                  <div style={{ backgroundColor: 'var(--mc-bg-1)', padding: '6px 10px', borderRadius: 4 }}>
                    <div style={{ fontSize: 9, color: 'var(--mc-text-4)', fontWeight: 700, letterSpacing: '0.5px' }}>TYPICAL SPREAD</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--mc-cyan)' }}>{pb.typical_spread_pct >= 0 ? '+' : ''}{pb.typical_spread_pct}%</div>
                  </div>
                  <div style={{ backgroundColor: 'var(--mc-bg-1)', padding: '6px 10px', borderRadius: 4 }}>
                    <div style={{ fontSize: 9, color: 'var(--mc-text-4)', fontWeight: 700, letterSpacing: '0.5px' }}>RETAIL OVERHANG</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: pb.retail_overhang === 'YES' ? 'var(--mc-bullish)' : pb.retail_overhang === 'SOMETIMES' ? 'var(--mc-warn)' : 'var(--mc-text-4)' }}>
                      {pb.retail_overhang === 'YES' ? 'YES — arb capture' : pb.retail_overhang}
                    </div>
                  </div>
                </div>
                <div style={{ fontSize: 11, color: 'var(--mc-text-2)', lineHeight: 1.5, marginBottom: 6 }}>
                  <strong style={{ color: 'var(--mc-cyan)' }}>Tactics:</strong> {pb.tactics}
                </div>
                {pb.failure_modes.length > 0 && (
                  <div style={{ fontSize: 10, color: 'var(--mc-text-3)', lineHeight: 1.5 }}>
                    <strong style={{ color: 'var(--mc-bearish)' }}>Failure modes:</strong> {pb.failure_modes.join(' · ')}
                  </div>
                )}
              </div>
            );
          })()}
          {/* Why tradable */}
          <div style={{ backgroundColor: 'var(--mc-bg-0)', border: '1px solid var(--mc-bg-4)', borderRadius: 6, padding: '10px 14px' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--mc-cyan)', letterSpacing: '0.4px', marginBottom: 6 }}>WHY TRADABLE</div>
            <div style={{ fontSize: 11.5, color: 'var(--mc-text-2)', lineHeight: 1.6 }}>
              <p style={{ margin: '0 0 6px' }}><strong style={{ color: 'var(--mc-bullish)' }}>What happened:</strong> {ev.why_tradable.what_happened}</p>
              <p style={{ margin: '0 0 6px' }}><strong style={{ color: 'var(--mc-warn)' }}>What matters:</strong> {ev.why_tradable.what_matters}</p>
              <p style={{ margin: '0 0 6px' }}><strong style={{ color: 'var(--mc-cyan)' }}>What to watch:</strong> {ev.why_tradable.what_to_watch}</p>
              <p style={{ margin: 0 }}><strong style={{ color: 'var(--mc-bearish)' }}>What breaks thesis:</strong> {ev.why_tradable.what_breaks_thesis}</p>
            </div>
          </div>
          {/* Catalyst score breakdown */}
          <div style={{ backgroundColor: 'var(--mc-bg-0)', border: '1px solid var(--mc-bg-4)', borderRadius: 6, padding: '10px 14px' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--mc-cyan)', letterSpacing: '0.4px', marginBottom: 6 }}>
              CATALYST SCORE — raw {ev.catalyst_score.raw_score} · decay-adjusted {ev.catalyst_score.decay_score.toFixed(1)}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
              {/* AUDIT_100 #8 — stable key (label) instead of array index. */}
              {ev.catalyst_score.components.map((c) => (
                <div key={`${c.label}-${c.pts}`} style={{ color: c.pts > 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{c.label}</div>
              ))}
            </div>
          </div>
          {/* Filings list */}
          {ev.filings.length > 1 && (
            <div style={{ backgroundColor: 'var(--mc-bg-0)', border: '1px solid var(--mc-bg-4)', borderRadius: 6, padding: '10px 14px' }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--mc-text-3)', letterSpacing: '0.4px', marginBottom: 6 }}>ALL FILINGS ({ev.filings.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {ev.filings.map((f, i) => (
                  <a key={f.id} href={f.link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11, color: 'var(--mc-text-2)', textDecoration: 'none', display: 'flex', gap: 6, alignItems: 'baseline' }}>
                    <span style={{ color: 'var(--mc-text-4)', minWidth: 16 }}>{i + 1}.</span>
                    <span style={{ flex: 1 }}>{f.title}</span>
                    <span style={{ color: 'var(--mc-text-4)', fontSize: 10 }}>{f.source} · {f.age_hours < 24 ? `${f.age_hours}h` : `${Math.round(f.age_hours / 24)}d`}</span>
                    <ExternalLink style={{ width: 10, height: 10, color: 'var(--mc-text-4)' }} />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// TIMING RULES (universal investing logic, not per-company)
// ═══════════════════════════════════════════════════════════════════════════

function TimingRules() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <RuleCard title="🔴 DEMERGERS / SPIN-OFFS — Buy BEFORE Record Date" color="#EF4444" entries={[
        { phase: 'PRE-EVENT (Best)', text: 'Buy before record date — you receive the spin-off shares FREE. This is the highest-return entry. You buy the bundle, then separate the winners.' },
        { phase: 'RISK of Pre-Buy', text: 'You receive ALL entities including weak ones. You must be prepared to sell the weak ones on listing. Without an exit plan for weak entities, pre-buying is dangerous.' },
        { phase: 'POST-EVENT Alternative', text: 'If you missed record date: wait 3-6 months. Forced institutional selling creates better risk/reward in the entity that matters. BUT: you miss the initial pop on quality entities.' },
        { phase: 'RULE', text: 'Clean balance sheet on key entity + growing industry → BUY BEFORE. Major entity is debt-heavy → consider buying AFTER listing when weak entity prices reflect leverage.' },
      ]} />
      <RuleCard title="🟡 TENDER BUYBACKS — Buy BEFORE Record Date" color="#F59E0B" entries={[
        { phase: 'HOW IT WORKS', text: 'Tender buybacks set a record date. Shareholders on record can tender shares at premium. You must OWN shares on record date to participate.' },
        { phase: 'SMALL HOLDER RULE', text: 'In India: position ≤ ₹2 lakh = RESERVED category (15% of buyback). 40-50% acceptance vs 5-7% for large holders. Position size matters enormously.' },
        { phase: 'AFTER TENDER', text: 'Non-accepted shares return at market. If the stock has intrinsic value below buyback price, the unaccepted portion is not a loss — you simply hold at a price you found attractive.' },
        { phase: 'RULE', text: 'Always check promoter participation. If promoters participate → public pool shrinks dramatically. Size to small-shareholder limit to access reserved category.' },
      ]} />
      <RuleCard title="🟡 OPEN-MARKET BUYBACKS — Buy When Stock Undervalued" color="#94A3B8" entries={[
        { phase: 'NO DEADLINE', text: 'Open-market buybacks have no record date. Company buys gradually over months. Edge is valuation, not event mechanics.' },
        { phase: 'WHEN TO BUY', text: 'Buy when: (1) stock below 15x forward P/E AND below historical average; (2) FCF growing; (3) management is NOT selling in the open market simultaneously.' },
        { phase: 'RULE', text: 'Hold 12-36 months. Return = EPS accretion (fewer shares) × earnings growth. Not a 2-month trade.' },
      ]} />
      <RuleCard title="🔴 MERGER ARB (OPEN OFFERS) — Buy When Spread is Positive" color="#EF4444" entries={[
        { phase: 'FIXED CASH DEALS', text: 'Buy below offer price, tender, capture spread. Annualize by dividing by expected deal completion months. Example: 8.4% spread over 2 months = ~50% annualised.' },
        { phase: 'FLOATING DEALS (Stock+Cash)', text: 'ALWAYS recalculate effective consideration using CURRENT acquirer stock price, not deal announcement price. Effective = (Cash%) × offer + (Stock%) × (acquirer shares × current acquirer price). Recalculate daily.' },
        { phase: 'RULE', text: 'Only enter when CURRENT effective spread ≥ +2% AND risk/reward ≥ 2:1 (potential gain vs deal-break loss). Never enter negative spread.' },
      ]} />
    </div>
  );
}

function RuleCard({ title, color, entries }: { title: string; color: string; entries: Array<{ phase: string; text: string }> }) {
  return (
    <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: `3px solid ${color}`, borderRadius: 12, padding: '14px 18px' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color, letterSpacing: '0.4px', marginBottom: 12 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {entries.map((e, i) => (
          <div key={i} style={{ backgroundColor: 'var(--mc-bg-0)', border: '1px solid var(--mc-bg-4)', borderRadius: 6, padding: '10px 14px' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--mc-warn)', letterSpacing: '0.4px', marginBottom: 4 }}>{e.phase}</div>
            <div style={{ fontSize: 12, color: 'var(--mc-text-2)', lineHeight: 1.55 }}>{e.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// PLAYBOOK (universal J-curve + signals)
// ═══════════════════════════════════════════════════════════════════════════

function Playbook() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: '3px solid var(--mc-cyan)', borderRadius: 12, padding: '14px 18px' }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--mc-cyan)', letterSpacing: '0.4px', marginBottom: 14 }}>Universal J-Curve — All Spin-offs / Demergers</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
          <JCell phase="Day 1 – Month 3"  ret="−8 to −15%"        note="Forced selling · Index exclusion · ETF dumps" color="#EF4444" />
          <JCell phase="Month 3 – 9"      ret="Recovery"           note="Management refocuses · Cost cuts visible · Analyst coverage starts" color="#F59E0B" />
          <JCell phase="Month 9 – 24"     ret="+12 to +29%"        note="Above-market performance · Institutional buildup" color="#10B981" />
          <JCell phase="Month 24 – 36"    ret="+28% above market"  note="Peak rerating · M&A premium possible" color="#10B981" />
          <JCell phase="Month 36+"        ret="Diverges"           note="Winners compound · Losers plateau · Review thesis" color="#94A3B8" />
        </div>
        <div style={{ marginTop: 10, fontSize: 11, color: 'var(--mc-text-4)', lineHeight: 1.5 }}>
          Source: Purdue 36-year spin-off study (1965-2000) + 2007-2017 replication study (249 spin-offs). Average spin-off outperforms parent +22% Y1, +28.5% Y3. But 38% deliver negative returns Y1 — selection matters.
        </div>
      </div>

      <PGrid title="Demerger — HOLD signals (don't sell these)" color="#10B981" items={[
        { sym: '✓', label: 'Debt-free entity in growing sector',          text: 'Hold 18-24 months. Pure-play with clean balance sheet → multiple expansion.' },
        { sym: '✓', label: 'World-class asset now independently valued',   text: 'Asset that was buried inside the conglomerate can re-rate to global peers.' },
        { sym: '✓', label: 'Management bought shares in new entity',        text: 'CEO/CFO open-market buys in first 6 months → very strong hold signal.' },
        { sym: '✓', label: 'First standalone earnings beat expectations',   text: 'Market is still applying conglomerate discount in early estimates — beats mean re-rating is coming.' },
      ]} />

      <PGrid title="Demerger — SELL signals (exit these)" color="#EF4444" items={[
        { sym: '✗', label: 'Net Debt/EBITDA > 3.5x AND declining revenue', text: 'Leverage spikes if EBITDA drops. Sell on any listing pop above +20%.' },
        { sym: '✗', label: 'Cyclical business with thin equity buffer',     text: 'One bad season wipes out equity. Sell within first month of listing.' },
        { sym: '✗', label: 'Spin-off is the "junk" parent wanted to dump',  text: 'Parent kept the best assets, spun the low-margin / declining business. Sell immediately.' },
        { sym: '✗', label: 'Management selling within 6 months of listing', text: 'CEO/insiders sell >10% of personal stake in first 6 months → exit immediately.' },
      ]} />

      <PGrid title="After Buyback Tender — Unaccepted Shares" color="#FBBF24" items={[
        { sym: '✓', label: 'If company is genuinely undervalued', text: 'HOLD unaccepted shares. The tender was just a bonus — the unaccepted portion appreciates as fundamentals recover.' },
        { sym: '✗', label: 'If buyback was PR not value',          text: 'SELL unaccepted shares over 3-6 months after buyback completes. Premium reverses if business is weak.' },
      ]} />
    </div>
  );
}

function JCell({ phase, ret, note, color }: { phase: string; ret: string; note: string; color: string }) {
  return (
    <div style={{ backgroundColor: 'var(--mc-bg-0)', border: `1px solid ${color}40`, borderRadius: 6, padding: '10px 12px' }}>
      <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--mc-warn)', letterSpacing: '0.4px', marginBottom: 4 }}>{phase}</div>
      <div style={{ fontSize: 14, fontWeight: 800, color, marginBottom: 4 }}>{ret}</div>
      <div style={{ fontSize: 10.5, color: 'var(--mc-text-4)', lineHeight: 1.45 }}>{note}</div>
    </div>
  );
}

function PGrid({ title, color, items }: { title: string; color: string; items: Array<{ sym: string; label: string; text: string }> }) {
  return (
    <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: `3px solid ${color}`, borderRadius: 12, padding: '14px 18px' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color, letterSpacing: '0.4px', marginBottom: 12 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {items.map((it, i) => (
          <div key={i} style={{ backgroundColor: 'var(--mc-bg-0)', border: '1px solid var(--mc-bg-4)', borderRadius: 6, padding: '10px 14px' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
              <span style={{ color, fontWeight: 800, fontSize: 14 }}>{it.sym}</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--mc-text-1)' }}>{it.label}</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--mc-text-3)', lineHeight: 1.55, paddingLeft: 22 }}>{it.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// MATH — pure-formula calculators (acceptance ratio + floating deal)
// ═══════════════════════════════════════════════════════════════════════════

interface AcceptanceMath {
  totalTendered: number;
  generalPoolAcceptancePct: number;
  smallHolderAcceptancePct: number;
  largeHolder: { investment: number; sharesAccepted: number; premiumGain: number; returnPct: number; annualized: number };
  smallHolder: { investment: number; sharesAccepted: number; premiumGain: number; returnPct: number; annualized: number };
}

function computeAcceptance(args: { totalShares: number; buybackShares: number; smallReservePct: number; buybackPrice: number; cmp: number; promoterStakePct: number; promoterPct: number; publicPct: number; smallPositionINR: number; largePositionINR: number; monthsToComplete: number }): AcceptanceMath {
  const promoterShares = args.totalShares * (args.promoterStakePct / 100);
  const publicShares = args.totalShares - promoterShares;
  const promoterTendered = promoterShares * (args.promoterPct / 100);
  const publicTendered = publicShares * (args.publicPct / 100);
  const totalTendered = promoterTendered + publicTendered;

  const reservedShares = args.buybackShares * (args.smallReservePct / 100);
  const generalPoolShares = args.buybackShares - reservedShares;
  const generalPoolAcceptancePct = (generalPoolShares / Math.max(1, totalTendered)) * 100;

  const smallSharesEach = Math.floor(args.smallPositionINR / args.cmp);
  const eligibleHolders = 1500000;
  const smallTotalTendered = smallSharesEach * eligibleHolders;
  const smallHolderAcceptancePct = Math.min(100, (reservedShares / Math.max(1, smallTotalTendered)) * 100);

  const premium = args.buybackPrice - args.cmp;
  const largeShares = Math.floor(args.largePositionINR / args.cmp);
  const largeAccepted = (largeShares * generalPoolAcceptancePct) / 100;
  const largeGain = largeAccepted * premium;
  const largeReturn = (largeGain / args.largePositionINR) * 100;

  const smallAccepted = (smallSharesEach * smallHolderAcceptancePct) / 100;
  const smallGain = smallAccepted * premium;
  const smallReturn = (smallGain / args.smallPositionINR) * 100;

  const ann = (r: number) => (r / args.monthsToComplete) * 12;

  return {
    totalTendered, generalPoolAcceptancePct, smallHolderAcceptancePct,
    largeHolder: { investment: args.largePositionINR, sharesAccepted: largeAccepted, premiumGain: largeGain, returnPct: largeReturn, annualized: ann(largeReturn) },
    smallHolder: { investment: args.smallPositionINR, sharesAccepted: smallAccepted, premiumGain: smallGain, returnPct: smallReturn, annualized: ann(smallReturn) },
  };
}

function computeFloating(args: { statedPrice: number; cashPct: number; stockSharesPerTarget: number; acquirerCmp: number; targetCmp: number }) {
  const cashComponent = (args.cashPct / 100) * args.statedPrice;
  const stockComponent = args.stockSharesPerTarget * args.acquirerCmp;
  const stockPct = (100 - args.cashPct) / 100;
  const effectiveValue = cashComponent + stockPct * stockComponent;
  const spreadAbsolute = effectiveValue - args.targetCmp;
  const spreadPct = (spreadAbsolute / args.targetCmp) * 100;
  const breakEvenAcquirerPrice = (args.targetCmp - cashComponent) / (stockPct * args.stockSharesPerTarget);
  return { cashComponent, stockComponent, effectiveValue, spreadAbsolute, spreadPct, breakEvenAcquirerPrice };
}

function MathPanels() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <SimpleArbCalc />
      <AcceptanceCalc />
      <FloatingCalc />
    </div>
  );
}

// PATCH 0305 — Simple merger-arb calculator. Wraps lib/merger-arb.ts so
// the institutional "offer / spot / close date → IRR" math has a visible
// surface inside Special Situations. Complements the existing tender-
// buyback and floating-deal calculators.
function SimpleArbCalc() {
  const [offerPrice, setOfferPrice] = useState(250);
  const [spotPrice, setSpotPrice] = useState(240);
  const [closeDate, setCloseDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 45);
    return d.toISOString().slice(0, 10);
  });
  const [probability, setProbability] = useState(85);
  const m = useMemo(() => computeMergerArb({
    offerPrice, spotPrice, expectedCloseDate: closeDate,
    probability: probability / 100,
  }), [offerPrice, spotPrice, closeDate, probability]);
  return (
    <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: '3px solid var(--mc-cyan)', borderRadius: 12, padding: '14px 18px' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--mc-cyan)', letterSpacing: '0.4px', marginBottom: 12 }}>📐 SIMPLE MERGER-ARB CALCULATOR</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8, marginBottom: 14 }}>
        <NumIn label="Offer price" value={offerPrice} onChange={setOfferPrice} step={1} />
        <NumIn label="Spot price (CMP)" value={spotPrice} onChange={setSpotPrice} step={1} />
        <div>
          <div style={{ fontSize: 10, color: 'var(--mc-text-4)', fontWeight: 700, letterSpacing: '0.5px', marginBottom: 4 }}>EXPECTED CLOSE</div>
          <input
            type="date"
            value={closeDate}
            onChange={(e) => setCloseDate(e.target.value)}
            style={{ width: '100%', padding: '6px 8px', borderRadius: 4, border: '1px solid var(--mc-border-1)', backgroundColor: '#060E1A', color: 'var(--mc-text-1)', fontSize: 13 }}
          />
        </div>
        <NumIn label="Probability %" value={probability} onChange={setProbability} step={5} />
      </div>
      {m ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
          <KV label="Spread (abs)" value={`${m.spreadAbs >= 0 ? '+' : ''}${m.spreadAbs.toFixed(2)}`} />
          <KV label="Spread (%)" value={fmtPct(m.spreadPct)} color={m.tightnessColor} highlight />
          <KV label="Days to close" value={`${m.daysToClose}d`} />
          <KV label="Annualized IRR" value={fmtPct(m.annualizedIRR)} color={m.annualizedIRR && m.annualizedIRR >= 15 ? '#10B981' : '#F59E0B'} highlight />
          <KV label="Expected IRR (prob-weighted)" value={fmtPct(m.expectedIRR)} hint={`@ ${probability}% probability`} />
          <KV label="Tightness" value={m.tightness} color={m.tightnessColor} />
        </div>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--mc-text-4)' }}>Provide valid offer, spot, and close date.</div>
      )}
    </div>
  );
}

function AcceptanceCalc() {
  const [totalShares, setTotalShares] = useState(10472085808);
  const [buybackShares, setBuybackShares] = useState(600000000);
  const [smallReservePct, setSmallReservePct] = useState(15);
  const [buybackPrice, setBuybackPrice] = useState(250);
  const [cmp, setCmp] = useState(210);
  const [promoterStakePct, setPromoterStakePct] = useState(72.63);
  const [promoterPct, setPromoterPct] = useState(80);
  const [publicPct, setPublicPct] = useState(50);
  const [monthsToComplete, setMonthsToComplete] = useState(2);
  const [smallPositionINR, setSmallPositionINR] = useState(200000);
  const [largePositionINR, setLargePositionINR] = useState(2100000);

  const m = useMemo(() => computeAcceptance({ totalShares, buybackShares, smallReservePct, buybackPrice, cmp, promoterStakePct, promoterPct, publicPct, smallPositionINR, largePositionINR, monthsToComplete }), [totalShares, buybackShares, smallReservePct, buybackPrice, cmp, promoterStakePct, promoterPct, publicPct, smallPositionINR, largePositionINR, monthsToComplete]);

  return (
    <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: '3px solid var(--mc-warn)', borderRadius: 12, padding: '14px 18px' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--mc-warn)', letterSpacing: '0.4px', marginBottom: 12 }}>📊 INDIAN TENDER BUYBACK CALCULATOR</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8, marginBottom: 14 }}>
        <NumIn label="Total shares outstanding" value={totalShares} onChange={setTotalShares} />
        <NumIn label="Buyback shares" value={buybackShares} onChange={setBuybackShares} />
        <NumIn label="Small reserve %" value={smallReservePct} onChange={setSmallReservePct} step={1} />
        <NumIn label="Buyback price" value={buybackPrice} onChange={setBuybackPrice} step={1} />
        <NumIn label="CMP" value={cmp} onChange={setCmp} step={1} />
        <NumIn label="Promoter stake %" value={promoterStakePct} onChange={setPromoterStakePct} step={0.1} />
        <NumIn label="Promoter tender %" value={promoterPct} onChange={setPromoterPct} step={5} />
        <NumIn label="Public tender %" value={publicPct} onChange={setPublicPct} step={5} />
        <NumIn label="Months to complete" value={monthsToComplete} onChange={setMonthsToComplete} step={1} />
        <NumIn label="Small position (₹)" value={smallPositionINR} onChange={setSmallPositionINR} step={10000} />
        <NumIn label="Large position (₹)" value={largePositionINR} onChange={setLargePositionINR} step={50000} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <ResultCard title="Large Holder (general pool)" color="#EF4444" rows={[
          ['Acceptance ratio', `${m.generalPoolAcceptancePct.toFixed(2)}%`],
          ['Shares accepted',  `${m.largeHolder.sharesAccepted.toFixed(0)}`],
          ['Premium captured', `₹${m.largeHolder.premiumGain.toFixed(0)}`],
          ['Return',           `+${m.largeHolder.returnPct.toFixed(2)}%`],
          ['Annualised',       `${m.largeHolder.annualized.toFixed(1)}%`],
        ]} />
        <ResultCard title="Small Holder (≤₹2L reserved)" color="#10B981" rows={[
          ['Acceptance ratio', `${m.smallHolderAcceptancePct.toFixed(0)}%`],
          ['Shares accepted',  `${m.smallHolder.sharesAccepted.toFixed(0)}`],
          ['Premium captured', `₹${m.smallHolder.premiumGain.toFixed(0)}`],
          ['Return',           `+${m.smallHolder.returnPct.toFixed(2)}%`],
          ['Annualised',       `${m.smallHolder.annualized.toFixed(1)}%`],
        ]} />
      </div>
    </div>
  );
}

function FloatingCalc() {
  const [statedPrice, setStatedPrice] = useState(505);
  const [cashPct, setCashPct] = useState(45);
  const [stockSharesPerTarget, setStockSharesPerTarget] = useState(20.2);
  const [acquirerCmp, setAcquirerCmp] = useState(22.23);
  const [targetCmp, setTargetCmp] = useState(489);
  const m = useMemo(() => computeFloating({ statedPrice, cashPct, stockSharesPerTarget, acquirerCmp, targetCmp }), [statedPrice, cashPct, stockSharesPerTarget, acquirerCmp, targetCmp]);
  return (
    <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: '3px solid var(--mc-warn)', borderRadius: 12, padding: '14px 18px' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--mc-warn)', letterSpacing: '0.4px', marginBottom: 12 }}>💰 FLOATING-DEAL CALCULATOR (Stock + Cash Merger Arb)</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 8, marginBottom: 14 }}>
        <NumIn label="Stated price ($)" value={statedPrice} onChange={setStatedPrice} step={1} />
        <NumIn label="Cash %" value={cashPct} onChange={setCashPct} step={5} />
        <NumIn label="Acquirer shares / target" value={stockSharesPerTarget} onChange={setStockSharesPerTarget} step={0.1} />
        <NumIn label="Acquirer CMP ($)" value={acquirerCmp} onChange={setAcquirerCmp} step={0.1} />
        <NumIn label="Target CMP ($)" value={targetCmp} onChange={setTargetCmp} step={1} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
        <KV label="Cash component" value={`$${m.cashComponent.toFixed(2)}`} />
        <KV label="Stock component" value={`$${m.stockComponent.toFixed(2)}`} />
        <KV label="Effective consideration" value={`$${m.effectiveValue.toFixed(2)}`} highlight />
        <KV label="Spread vs target CMP" value={`${m.spreadAbsolute >= 0 ? '+' : ''}$${m.spreadAbsolute.toFixed(2)} (${m.spreadPct >= 0 ? '+' : ''}${m.spreadPct.toFixed(2)}%)`} color={m.spreadPct >= 2 ? '#10B981' : m.spreadPct < 0 ? '#EF4444' : '#F59E0B'} highlight />
        <KV label="Break-even acquirer price" value={`$${m.breakEvenAcquirerPrice.toFixed(2)}`} hint="Spread = 0" />
      </div>
    </div>
  );
}

function NumIn({ label, value, onChange, step }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <div>
      <div style={{ fontSize: 10, color: 'var(--mc-text-4)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: 3 }}>{label}</div>
      <input type="number" value={value} step={step ?? 'any'} onChange={(e) => onChange(Number(e.target.value))} style={{ width: '100%', padding: '6px 10px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-0)', color: 'var(--mc-text-1)', borderRadius: 4, outline: 'none' }} />
    </div>
  );
}

function ResultCard({ title, color, rows }: { title: string; color: string; rows: Array<[string, string]> }) {
  return (
    <div style={{ backgroundColor: 'var(--mc-bg-0)', border: `1px solid ${color}40`, borderLeft: `3px solid ${color}`, borderRadius: 8, padding: '10px 14px' }}>
      <div style={{ fontSize: 12, fontWeight: 800, color, letterSpacing: '0.4px', marginBottom: 8 }}>{title}</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
        <tbody>
          {rows.map(([k, v]) => (
            // AUDIT_100 #8 — stable key (label) so React doesn't snap state across rows
            <tr key={String(k)} style={{ borderTop: '1px solid var(--mc-bg-4)' }}>
              <td style={{ padding: '5px 0', color: 'var(--mc-text-3)' }}>{k}</td>
              <td style={{ padding: '5px 0', color: 'var(--mc-text-1)', textAlign: 'right', fontWeight: 700, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function KV({ label, value, hint, color, highlight }: { label: string; value: string; hint?: string; color?: string; highlight?: boolean }) {
  const c = color || '#E6EDF3';
  return (
    <div style={{ backgroundColor: 'var(--mc-bg-0)', border: highlight ? '1px solid color-mix(in srgb, var(--mc-warn) 25%, transparent)' : '1px solid var(--mc-bg-4)', borderRadius: 6, padding: '8px 12px' }}>
      <div style={{ fontSize: 10, color: 'var(--mc-text-4)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{label}</div>
      <div style={{ fontSize: 14, color: c, fontWeight: 800, marginTop: 3, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{value}</div>
      {hint && <div style={{ fontSize: 10, color: 'var(--mc-text-4)', marginTop: 2, fontStyle: 'italic' }}>{hint}</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// DISCOVER — raw RSS scanner with source-health diagnostics
// ═══════════════════════════════════════════════════════════════════════════

function DiscoverScanner({ feed, isLoading, error, refetch, isFetching, region, setRegion }: { feed?: LiveFeedResp; isLoading: boolean; error: any; refetch: () => any; isFetching: boolean; region: 'ALL'|'IN'|'US'|'GLOBAL'; setRegion: (r: 'ALL'|'IN'|'US'|'GLOBAL') => void }) {
  if (isLoading) return <div style={{ color: 'var(--mc-text-4)', fontSize: 12, padding: 14 }}>Loading…</div>;
  if (error)     return <div style={{ color: 'var(--mc-bearish)', fontSize: 12, padding: 14 }}>Failed to load.</div>;
  if (!feed)     return null;

  const filterReg = (items: LiveFeedItem[]) =>
    region === 'ALL' ? items : items.filter((i) => i.region === region);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: '3px solid var(--mc-cyan)', borderRadius: 12, padding: '14px 18px' }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--mc-cyan)', letterSpacing: '0.4px', marginBottom: 8 }}>🔴 LIVE FEED — Raw Discovery</div>
        <div style={{ fontSize: 11, color: 'var(--mc-text-4)', lineHeight: 1.55, marginBottom: 8 }}>
          14 RSS feeds (ET / Livemint / BS / NDTV / Reuters / MarketWatch / SeekingAlpha / CNBC / Yahoo) hit directly with corporate-action classifiers. {feed.total} matches · {feed.source_status.filter((s)=>s.ok).length}/{feed.source_status.length} sources OK.
        </div>
        <button onClick={() => refetch()} disabled={isFetching} style={{ padding: '4px 12px', fontSize: 11, fontWeight: 700, borderRadius: 6, border: '1px solid var(--mc-bg-4)', backgroundColor: 'transparent', color: 'var(--mc-text-3)', cursor: isFetching ? 'not-allowed' : 'pointer' }}>
          {isFetching ? 'Refreshing…' : '↻ Refresh now'}
        </button>
      </div>

      {/* PATCH 0532 — include CAPEX (Capacity Expansion / New Ventures) and
          CONCALL (First Presentation / Concall) so those event types show up. */}
      {(['SPIN','MA','TURN','DISTRESS','CAP','CAPEX','CONCALL'] as Category[]).map((cat) => {
        const items = filterReg(feed.by_category[cat] || []);
        const meta = CAT_META[cat];
        return (
          <div key={cat} style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderLeft: `3px solid ${meta.color}`, borderRadius: 12, padding: '12px 16px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: meta.color, letterSpacing: '0.4px', marginBottom: 8 }}>{meta.icon} {meta.label} · {items.length}</div>
            {items.length === 0 ? (
              <div style={{ fontSize: 11, color: 'var(--mc-text-4)' }}>No matches{region !== 'ALL' && <> for {region}</>}.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {items.slice(0, 12).map((it) => (
                  <a key={it.id} href={it.link} target="_blank" rel="noopener noreferrer" style={{ display: 'block', backgroundColor: 'var(--mc-bg-0)', border: '1px solid var(--mc-bg-4)', borderRadius: 6, padding: '8px 12px', textDecoration: 'none', color: 'inherit' }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                      <span style={{ fontSize: 10 }}>{it.region === 'IN' ? '🇮🇳' : it.region === 'US' ? '🇺🇸' : '🌐'}</span>
                      {it.tickers.slice(0, 4).map((t) => (
                        <span key={t} style={{ fontSize: 10, fontWeight: 700, color: '#38A9E8', backgroundColor: 'color-mix(in srgb, var(--mc-accent) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--mc-accent) 25%, transparent)', padding: '1px 6px', borderRadius: 3, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{t}</span>
                      ))}
                      <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--mc-text-4)' }}>{it.source} · {it.age_hours < 24 ? `${it.age_hours}h` : `${Math.round(it.age_hours/24)}d`}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--mc-text-1)', lineHeight: 1.45 }}>{it.title}</div>
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Source health */}
      <div style={{ backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderRadius: 12, padding: '10px 14px' }}>
        <div style={{ fontSize: 11, color: 'var(--mc-text-4)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: 6 }}>RSS source health</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {feed.source_status.map((s) => (
            <span key={s.name} title={s.ok ? `${s.items ?? 0} items` : 'Failed'} style={{ fontSize: 10, padding: '2px 8px', borderRadius: 3, color: s.ok ? 'var(--mc-bullish)' : 'var(--mc-bearish)', backgroundColor: s.ok ? 'color-mix(in srgb, var(--mc-bullish) 8%, transparent)' : 'color-mix(in srgb, var(--mc-bearish) 8%, transparent)', border: `1px solid ${s.ok ? 'color-mix(in srgb, var(--mc-bullish) 25%, transparent)' : 'color-mix(in srgb, var(--mc-bearish) 25%, transparent)'}` }}>
              {s.ok ? '✓' : '✗'} {s.name}{s.ok && s.items != null ? ` (${s.items})` : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function SpecsitAnalytics({ events, isLoading }: { events: CanonicalEvent[]; isLoading: boolean }) {
  // Map raw event_type to a coarse filing-tier for the deal-probability engine.
  const filingTierFor = (ev: CanonicalEvent): FilingTier => {
    const t = (ev.event_type || '').toUpperCase();
    if (t.includes('MERGER_DEFINITIVE') || t.includes('TENDER_OFFER') || t.includes('OPEN_OFFER') || t.includes('BUYBACK_TENDER')) return 'BINDING_AGREEMENT';
    if (t.includes('ACQUISITION_PUBLIC') || t.includes('SPIN_OFF') || t.includes('DEMERGER_INDIA') || t.includes('GOING_PRIVATE')) return 'BOARD_APPROVED';
    if (t.includes('IPO_SUBSIDIARY') || t.includes('PREFERENTIAL_ALLOTMENT')) return 'PRELIMINARY_OFFER';
    if (t.includes('RUMOR') || ev.lifecycle === 'rumor') return 'RUMOR';
    return 'EXPLORATORY';
  };

  // Regulatory hurdles inferred from event_type.
  const hurdlesFor = (ev: CanonicalEvent) => {
    const t = (ev.event_type || '').toUpperCase();
    const region = ev.region;
    return {
      cci:  region === 'IN' && (t.includes('MERGER') || t.includes('ACQUISITION') || t.includes('DEMERGER')),
      sebi: region === 'IN' && (t.includes('OPEN_OFFER') || t.includes('BUYBACK_TENDER') || t.includes('PREFERENTIAL')),
      nclt: region === 'IN' && (t.includes('DEMERGER') || t.includes('NCLT') || t.includes('MERGER')),
      cross_border: t.includes('ACQUISITION_PUBLIC') && region !== 'IN',
      sectoral: t.includes('BANK') || t.includes('INSURANCE'),
    };
  };

  // Enrich every event with the libs' outputs once, then operate on the enriched set.
  const enriched = useMemo(() => events.map((ev) => {
    const tier = filingTierFor(ev);
    const prob = computeDealProbability({
      filingTier: tier,
      daysSinceAnnounced: Math.round(ev.age_hours / 24),
      hurdles: hurdlesFor(ev),
      friendliness: 'FRIENDLY',
    });
    // zzz1066 (S03): milestone anchored to the event date (overdue = no countdown), never rolled forward to today
    const ms = milestoneFor(dealInputOf(ev));
    const catalyst = ms ? { label: ms.label, daysOut: ms.overdue ? null : ms.daysOut, overdue: ms.overdue, estimated: ms.kind === 'ESTIMATE' } : null;
    const lifecycleMeta = LIFECYCLE_CONFIG[ev.lifecycle as LifecycleState] || null;
    const sourceTier = classifySource(ev.primary_filing?.source || '');
    return { ev, tier, prob, catalyst, lifecycleMeta, sourceTier };
  }), [events]);

  // Rank by the event classifier’s catalyst score.
  const ranked = useMemo(() => [...enriched].map((e) => ({ ...e, evScore: e.ev.catalyst_score?.decay_score ?? 0 })).sort((a, b) => b.evScore - a.evScore), [enriched]);

  // ── BREAK-RISK FLAGS ────────────────────────────────────────────────────
  const breakRisk = useMemo(() => enriched
    .filter(e => e.ev.lifecycle !== 'closed' && (e.tier === 'BINDING_AGREEMENT' || e.tier === 'BOARD_APPROVED'))
    .filter((e) => e.prob.label === 'LOW' || e.prob.label === 'VERY_LOW' || (e.ev.age_hours / 24) > 90)
    .sort((a, b) => a.prob.score - b.prob.score)
    .slice(0, 8),
  [enriched]);

  // ── CATALYST TIMELINE — bucket by days-to-catalyst ──────────────────────
  const timeline = useMemo(() => {
    const within = (lo: number, hi: number) => enriched.filter((e) => {
      const d = e.catalyst?.daysOut;
      return typeof d === 'number' && d >= lo && d <= hi;
    }).sort((a, b) => (a.catalyst?.daysOut ?? 0) - (b.catalyst?.daysOut ?? 0));
    return {
      next30: within(0, 30),
      next60: within(31, 60),
      next90: within(61, 90),
    };
  }, [enriched]);

  const cardStyle: React.CSSProperties = {
    backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-2)',
    borderRadius: 6, padding: '12px 14px',
  };
  if (isLoading && !enriched.length) return <p role="status">Loading deal analytics…</p>;
  if (!enriched.length) return <p role="status">No confirmed events in this market.</p>;

  // Per-row card builder used everywhere.
  const EventRow = ({ e, accent, extra }: { e: typeof enriched[number]; accent: string; extra?: React.ReactNode }) => {
    const primaryTicker = e.ev.tickers[0] || '';
    // PATCH 1086 — market flag bug. The canonical event's `region` field was
    // missing/defaulted on most analytics rows, so every card fell through to
    // 🇺🇸 US. Derive the flag from the ticker exchange suffix first
    // (NSE: / BSE: / .NS / .BO → 🇮🇳 IN) and only fall back to ev.region if
    // no ticker hint exists. This matches the user-visible rule:
    // NSE/BSE → 🇮🇳 IN, else 🇺🇸 US.
    const tickerStr = e.ev.tickers.join(' ').toUpperCase();
    const isIndianTicker = /\b(NSE|BSE):/.test(tickerStr) || /\.(NS|BO)\b/.test(tickerStr);
    const market = e.ev.final?.issuer.market ?? (isIndianTicker ? 'IN' : e.ev.region);
    const marketFlag = MARKET_FLAG[market] ?? '🌐';
    return (
      <a
        href={e.ev.primary_filing?.link || '#'}
        target="_blank"
        rel="noopener noreferrer"
        style={{
          display: 'flex', flexDirection: 'column', gap: 3, padding: '7px 10px', borderRadius: 4,
          border: `1px solid ${accent}30`, background: `${accent}08`, textDecoration: 'none',
        }}
        title={[
          `Filing tier: ${e.tier}`,
          `Completion prior: ${e.prob.score}/100 (${e.prob.label}) — event-type heuristic, not this deal`,
          e.catalyst ? `Catalyst: ${e.catalyst.label}` : '',
          e.lifecycleMeta ? `Lifecycle: ${e.lifecycleMeta.label}` : '',
          `Source: ${e.ev.primary_filing?.source || '—'} (${e.sourceTier || 'UNK'})`,
          `Market: ${market}`,
        ].filter(Boolean).join('\n')}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11 }} title={`Market: ${market}`}>{marketFlag}</span>
          <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--mc-text-1)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
            {primaryTicker || (e.ev.target_name || '—')}
          </span>
          <span style={{ fontSize: 9, color: 'var(--mc-text-3)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {e.ev.target_name || ''}
          </span>
          <span style={{
            fontSize: 9, fontWeight: 800,
            color: e.prob.color, background: `${e.prob.color}20`,
            border: `1px solid ${e.prob.color}40`, padding: '1px 5px', borderRadius: 3,
          }}>
            prior {e.prob.score}
          </span>
          {extra}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9, color: 'var(--mc-text-3)' }}>
          <span>{e.ev.event_type?.replace(/_/g, ' ')}</span>
          <span style={{ color: 'var(--mc-bg-4)' }}>·</span>
          <span>{e.tier}</span>
          {e.catalyst && (
            <>
              <span style={{ color: 'var(--mc-bg-4)' }}>·</span>
              <span style={{ color: 'var(--mc-warn)' }}>{e.catalyst.overdue ? 'Overdue' : `${e.catalyst.estimated ? 'Est. ' : ''}${e.catalyst.daysOut}d`}</span>
            </>
          )}
          <span style={{ color: 'var(--mc-bg-4)' }}>·</span>
          <span style={{ color: (e.sourceTier && TIER_VISUAL[e.sourceTier]?.tone.solid) || 'var(--mc-text-4)' }}>{e.sourceTier || 'UNK'}</span>
        </div>
      </a>
    );
  };

  return (
    <div style={{ padding: 4, display: 'flex', flexDirection: 'column', gap: 18 }}>

      {/* ── 🎯 BEST RISK/REWARD ─────────────────────────────────────────── */}
      <div style={{ ...cardStyle, borderColor: 'color-mix(in srgb, var(--mc-warn) 25%, transparent)', background: 'linear-gradient(180deg, color-mix(in srgb, var(--mc-warn) 6%, transparent) 0%, transparent 100%)' }}>
        <h2 style={{ fontSize: 15, margin: '0 0 8px' }}>Leading catalysts</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(310px, 100%), 1fr))', gap: 6 }}>
          {ranked.slice(0, 6).map(e => <EventRow key={e.ev.event_id} e={e} accent="#F59E0B" />)}
        </div>
      </div>

      {/* ── ⚠ BREAK-RISK FLAGS ──────────────────────────────────────────── */}
      {breakRisk.length > 0 && (
        <div style={{ ...cardStyle, borderColor: 'color-mix(in srgb, var(--mc-bearish) 25%, transparent)' }}>
          <div style={{ fontSize: 13, color: 'var(--mc-bearish)', fontWeight: 800, letterSpacing: '0.4px', marginBottom: 4 }}>
            Deals to check for delays or approval risk
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(310px, 100%), 1fr))', gap: 6 }}>
            {breakRisk.map((e, i) => (
              <EventRow key={e.ev.event_id + i} e={e} accent="#EF4444" extra={
                <span style={{ fontSize: 9, color: 'var(--mc-bearish)', fontWeight: 800 }}>{e.prob.label}</span>
              } />
            ))}
          </div>
        </div>
      )}

      {/* ── 🕒 CATALYST TIMELINE ───────────────────────────────────────── */}
      {(timeline.next30.length > 0 || timeline.next60.length > 0 || timeline.next90.length > 0) && <div style={cardStyle}>
        <h2 style={{ fontSize: 15, margin: '0 0 8px' }}>Upcoming milestones</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(290px, 100%), 1fr))', gap: 12 }}>
          {([
            { key: 'next30', label: 'NEXT 30 DAYS',     color: '#EF4444', items: timeline.next30 },
            { key: 'next60', label: 'NEXT 31-60 DAYS',  color: '#F59E0B', items: timeline.next60 },
            { key: 'next90', label: 'NEXT 61-90 DAYS',  color: '#22D3EE', items: timeline.next90 },
          ] as const).filter(b => b.items.length > 0).map(b => (
            <div key={b.key} style={{ border: '1px solid var(--mc-bg-4)', borderRadius: 4, padding: '8px 10px' }}>
              <div style={{ fontSize: 11, color: b.color, fontWeight: 800, marginBottom: 6 }}>{b.label} ({b.items.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {b.items.slice(0, 6).map(e => <EventRow key={e.ev.event_id} e={e} accent={b.color} />)}
              </div>
            </div>
          ))}
        </div>
      </div>}
    </div>
  );
}

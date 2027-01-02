'use client';
import {DecisionStrip} from '@/components/research/DecisionStrip';
import {compactText,focusRows} from '@/lib/research-decisions';
import {changeLabel} from '@/lib/rotation-decisions';
import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import { useRotationScope } from '@/components/useAskScope';
import { rotationSymbols } from '@/lib/ask-themes';
// ═══════════════════════════════════════════════════════════════════════════
// THEME ROTATION TAB — US + India  (zzz480 → zzz795 overhaul)
//
// One primary view instead of five that repeated each other. Top to bottom:
//   1. Summary strip — market condition, what changed this week, early
//      rotation, risk flags (breakdown / short-term break / crowded), and any
//      rotation between themes.
//   2. The ranked theme table — ordered by research priority (quality and
//      materiality of evidence, never by % price change), sortable on every
//      column, filterable, with an evidence panel per theme.
//   3. The rotation map (RRG) — the one chart, because it shows the path.
//   4. Names on your lists by theme — collapsed; holdings kept separate.
//
// Seven evidence layers are read separately for every theme (strength,
// breadth, capital-flow proxy, earnings, catalysts, valuation, price). No
// 0–100 score is shown anywhere: a tier word and a "Why:" line instead.
// The pure logic lives in src/lib/theme-rotation/* and is unit-tested.
// ═══════════════════════════════════════════════════════════════════════════
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Market, PrintInput } from '@/lib/theme-rotation/types';
import { buildViewModel, overlayFromView, type ThemeView } from '@/lib/theme-rotation/view-model';
import { membershipFrom, catalystsByTheme, themesForTicker, sanitizeTicker, earningsFromBench, earningsFromGraded } from '@/lib/theme-rotation/evidence-inputs';
import { buildListEntries, bestSupported, holdingsExposure, listOrder, isCashLine, unmatchedReason, type ListEntry } from '@/lib/theme-rotation/lists';
import { filterViews, sortViews, emptyFilter, type SortDir, type SortKey, type TableFilter } from '@/lib/theme-rotation/table';
import { isoWeek, changeLog } from '@/lib/theme-rotation/history';
import { heatmapRows, clusterGroups, exposureModel, smallMidBeneficiaries, type Candidate } from '@/lib/theme-rotation/analytics';
import { splitPrints } from '@/lib/theme-rotation/layers';
import { classifyThemeDetailed, type ClassifyResult } from '@/lib/theme-classify';
import { themesForRegion, drillSymbolsFor, sizeClass } from '@/lib/theme-universe';
import { tvExport } from '@/lib/rotation-engine/view';
import { useBoard, useHistory, useDrill, useClientLists, useNseIndustry, useCatalysts, useGradedHistory, useUsProfiles, useHoldingQuotes, postOverlay, CATALYST_WINDOW_DAYS } from './theme-rotation/useThemeRotationData';
import { BreadthHeatmap, ChangeLogPanel, ClusterPanel, ExposurePanel } from './theme-rotation/AnalyticsPanels';
import { SummaryStrip } from './theme-rotation/SummaryStrip';
import { CyclePanel } from './theme-rotation/CyclePanel';
import { Overview } from './theme-rotation/Overview';
import { useThemeRotationModel } from './theme-rotation/useThemeModel';
import { ThemeTable, THEME_ROTATION_CSS } from './theme-rotation/ThemeTable';
import { EvidencePanel } from './theme-rotation/EvidencePanel';
import { RrgMap } from './theme-rotation/RrgMap';
import { ListsByTheme } from './theme-rotation/ListsByTheme';
import { card } from './theme-rotation/ui';
import { T, tint } from './theme-rotation/tokens';

/** zzz1424 — inside Rotation & Leadership the page owns the market: it is passed in, and this tab hides its own switch. */
export default function ThemeRotationTab({ market, onMarket,reload=0 }: { reload?:number;market?: Market; onMarket?: (m: Market) => void } = {}) {
  // zzz1316 — the market comes from the address (?region=india) or the last one used, read before the first fetch
  const [own, setRegionState] = useState<Market>(() => {
    try {
      const r = new URLSearchParams(window.location.search).get('region');
      if (r === 'india' || r === 'us') return r;
      const saved = localStorage.getItem('mc:theme-rotation:region:v1');
      if (saved === 'india' || saved === 'us') return saved;
    } catch { /* server render */ }
    return 'us';
  });
  const region = market ?? own;
  const setRegion = useCallback((r: Market) => { if (onMarket) { onMarket(r); return; } setRegionState(r); try { localStorage.setItem('mc:theme-rotation:region:v1', r); const u = new URL(window.location.href); u.searchParams.set('region', r); window.history.replaceState(null, '', u.toString()); } catch { /* ignore */ } }, [onMarket]);
  type Section = 'board' | 'cycle' | 'map' | 'names' | 'history';
  const [section, setSectionState] = useState<Section>(() => { try { const s = localStorage.getItem('mc:theme-rotation:section:v1'); if (s === 'board' || s === 'cycle' || s === 'map' || s === 'names' || s === 'history') return s; } catch { /* ignore */ } return 'board'; });
  const setSection = useCallback((s: Section) => { setSectionState(s); try { localStorage.setItem('mc:theme-rotation:section:v1', s); } catch { /* ignore */ } }, []);
  const [reloadKey, setReloadKey] = useState(0);
  const { drill, loadingKey, loadDrill, reset: resetDrill } = useDrill(region);
  const { board, history, lists, catalysts, nse, nsePending, payload, entries, secMap, graded, earningsSource, benchLoaded, capOf, extraFor, currentWeek, vm } = useThemeRotationModel(region, reloadKey);

  // ── write this week's evidence overlay (once per market per session) ──
  const posted = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!vm || !vm.themes.length || !history.loaded || !catalysts.loaded || !graded.loaded || (region === 'us' && !lists.benchReady)) return;
    const key = `${region}:${currentWeek}`;
    if (posted.current.has(key)) return;
    const mine = history.snapshots.find((s) => s.week === currentWeek);
    const fresh = mine?.overlayAt && Date.now() - new Date(mine.overlayAt).getTime() < 6 * 3600_000;
    posted.current.add(key);
    if (fresh) return;
    void postOverlay(region, currentWeek, overlayFromView(vm));
  }, [vm, history.loaded, history.snapshots, catalysts.loaded, graded.loaded, lists.benchReady, region, currentWeek]);

  // ── table state ────────────────────────────────────────────────────────
  const [sortKey, setSortKey] = useState<SortKey>('rank');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [filter, setFilter] = useState<TableFilter>(emptyFilter);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => { setExpanded(new Set()); }, [region]);

  const gate = useTrendGate(region === 'india' ? 'IN' : 'US','rotation');
  const matching = useMemo(()=>entries.filter(e=>gate.pass(e.ticker)),[entries,gate.pass]);
  const groups = useMemo(() => {
    const byTheme = new Map<string, ListEntry[]>();
    for (const e of entries) if (e.theme) (byTheme.get(e.theme) || byTheme.set(e.theme, []).get(e.theme)!).push(e);
    for (const arr of byTheme.values()) arr.sort(listOrder);
    return byTheme;
  }, [entries]);
  const yours = useCallback((id: string) => groups.get(id)?.length || 0, [groups]);
  const heldIn = useCallback((id: string) => groups.get(id)?.filter((e) => e.held).length || 0, [groups]);

  const shown = useMemo(() => (vm ? sortViews(filterViews(vm.themes, filter, yours), sortKey, sortDir, yours) : []), [vm, filter, sortKey, sortDir, yours]);
  const nameOf = useCallback((id: string) => { const v = vm?.byId.get(id); return v ? `${v.row.emoji} ${v.row.name}` : id; }, [vm]);

  const toggle = useCallback((id: string) => {
    setExpanded((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }, []);
  const shownIds = useMemo(() => new Set(shown.map((v) => v.row.id)), [shown]);
  useRotationScope(region, () => {
    if (section === 'names') return { label: 'Theme evidence · My lists', symbols: matching.map(e => e.ticker) };
    const active = section === 'board' ? [...expanded].filter(id => shownIds.has(id)) : [];
    const ids = active.length ? active : section === 'board' ? [...shownIds] : (vm?.themes || []).map(v => v.row.id);
    return {
      label: 'Theme evidence · ' + (active.length === 1 ? nameOf(active[0]) : section + ' · ' + ids.length + ' themes'),
      symbols: rotationSymbols(region === 'india' ? 'IN' : 'US', ids).filter(t=>section!=='board'||gate.pass(t)),
    };
  });
  const pick = useCallback((id: string) => {
    // Clear filters only if they are hiding the theme that was asked for.
    if (!shownIds.has(id)) setFilter(emptyFilter());
    setSection('board');
    setExpanded((cur) => new Set(cur).add(id));
    setTimeout(() => { try { document.getElementById(`trt-row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* ignore */ } }, 60);
  }, [shownIds, setSection]);
  const expandAll = useCallback(() => {
    const ids = shown.map((v) => v.row.id);
    setExpanded(new Set(ids));
  }, [shown]);

  // Refresh open rows when the market snapshot or company selection changes.
  // Limit parallel lookups even when the user expands every theme.
  const drillPlan = JSON.stringify(section==='board'
    ? [...expanded].filter(id=>shownIds.has(id)).map(id=>[id,extraFor(id)]) : []);
  useEffect(()=>{
    const queue=JSON.parse(drillPlan) as [string,string[]][];
    let cancelled=false;
    const read=async()=>{
      while(!cancelled&&queue.length){
        const [id,extra]=queue.shift()!;
        await loadDrill(id,false,extra);
      }
    };
    void read(); void read();
    return ()=>{cancelled=true};
  },[drillPlan,loadDrill,board.loadedAt,reloadKey]);

  // ── holdings, best-supported names ─────────────────────────────────────
  const favoured = useMemo(() => new Set((vm?.themes || []).filter((v) => (v.row.verdict === 'BUY' || v.row.verdict === 'EARLY BUY') && !v.a.flags.some((f) => f.kind === 'breakdown')).map((v) => v.row.id)), [vm]);
  const risky = useMemo(() => new Set((vm?.themes || []).filter((v) => v.row.verdict === 'TRIM' || v.row.verdict === 'AVOID' || v.a.flags.some((f) => f.kind === 'breakdown')).map((v) => v.row.id)), [vm]);
  const crowded = useMemo(() => new Set(vm?.summary.crowded || []), [vm]);
  // Cash / currency lines and non-US listings are held but have no theme:
  // left out of the counts, and listed with the reason.
  const excludedHeld = useMemo(() => {
    const m = new Map<string, string>(lists.nonUs);
    for (const t of lists.held) if (isCashLine(t)) m.set(t, 'cash / currency line');
    return m;
  }, [lists.nonUs, lists.held]);
  const holdings = useMemo(() => holdingsExposure(entries, favoured, risky, crowded, excludedHeld), [entries, favoured, risky, crowded, excludedHeld]);
  const countedHeld = useMemo(() => entries.filter((e) => e.held && !excludedHeld.has(e.ticker)).map((e) => e.ticker), [entries, excludedHeld]);
  const quotes = useHoldingQuotes(region, countedHeld.slice(0, 80), reloadKey);
  const exposure = useMemo(() => (vm ? exposureModel(
    entries, vm.byId,
    (t) => lists.values.get(t) ?? (lists.qty.get(t) && quotes[t]?.price ? lists.qty.get(t)! * quotes[t].price! : null),
    (t) => quotes[t] ?? null,
    (e) => unmatchedReason(e, region, { profile: secMap[e.ticker] || null, industry: region === 'india' ? nse[e.ticker] || null : null }),
    excludedHeld,
  ) : null), [vm, entries, lists.values, lists.qty, quotes, region, secMap, nse, excludedHeld]);
  const heatRows = useMemo(() => (vm ? heatmapRows(vm.themes) : []), [vm]);
  const clusters = useMemo(() => (vm && payload ? clusterGroups(vm.themes, payload.clusters) : []), [vm, payload]);
  const log = useMemo(() => changeLog(history.snapshots), [history.snapshots]);
  const best = useMemo(() => bestSupported(matching, favoured, new Date().toISOString()), [matching, favoured]);

  // ── TradingView export (grouped by print tier × verdict) ───────────────
  const [tvScope, setTvScope] = useState<'combo' | 'hold' | 'all'>('combo');
  const [tvBusy, setTvBusy] = useState(false);
  const [tvDone, setTvDone] = useState(false);
  const tvGroups = useMemo(() => {
    const verdicts = tvScope === 'combo' ? ['BUY', 'EARLY BUY'] : tvScope === 'hold' ? ['BUY', 'EARLY BUY', 'HOLD'] : ['BUY', 'EARLY BUY', 'HOLD', 'WATCH', 'TRIM', 'AVOID'];
    const out = new Map<string, string[]>();
    for (const e of matching) {
      const v = e.theme ? vm?.byId.get(e.theme)?.row.verdict : undefined;
      if (!v || !verdicts.includes(v)) continue;
      const tier = /BLOCK/i.test(e.benchTier || '') ? 'BB' : /STRONG/i.test(e.benchTier || '') ? 'STRONG' : '';
      if (tvScope !== 'all' && !tier) continue;
      const label = tvScope === 'all' ? v : `${tier} · ${v}`;
      (out.get(label) || out.set(label, []).get(label)!).push(e.ticker);
    }
    const rank = (k: string) => { const [a, b] = k.includes(' · ') ? k.split(' · ') : ['', k]; return (a === 'BB' ? 0 : a === 'STRONG' ? 1 : 2) * 10 + Math.max(0, ['BUY', 'EARLY BUY', 'HOLD', 'WATCH', 'TRIM', 'AVOID'].indexOf(b)); };
    const ordered = [...out.entries()].sort((x, y) => rank(x[0]) - rank(y[0]));
    return { ordered, total: ordered.reduce((a, [, v]) => a + v.length, 0) };
  }, [matching, vm, tvScope]);
  const copyTv = useCallback(async () => {
    setTvBusy(true);
    try {
      const all = tvGroups.ordered.flatMap(([, v]) => v);
      if (!all.length) return;
      let venues: Record<string, string | null> = {};
      if (region === 'us') {
        try { const r = await fetch(`/api/v1/us/exchange?tickers=${encodeURIComponent(all.slice(0, 600).join(','))}`, { cache: 'no-store' }); venues = (await r.json())?.map || {}; } catch { /* bare ticker still imports */ }
      }
      const out = tvExport(tvGroups.ordered.map(([label, list]) => ({
        label: `${region === 'us' ? 'US' : 'IN'} ${label}`,
        rows: list.map((t) => ({ ticker: t, exchange: region === 'us' ? (venues[t] ?? null) : null })),
      })), region === 'us' ? 'US' : 'IN');
      if (!out.count) return;
      try { await navigator.clipboard.writeText(out.text); setTvDone(true); setTimeout(() => setTvDone(false), 2500); }
      catch {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([out.text], { type: 'text/plain' }));
        a.download = `theme-rotation-${region}-tradingview.txt`; a.click(); URL.revokeObjectURL(a.href);
      }
    } finally { setTvBusy(false); }
  }, [tvGroups, region]);

  const refresh = useCallback(() => {
    resetDrill();
    setReloadKey((k) => k + 1);
    void board.load(region, true);
  }, [board, region, resetDrill]);

  const lastReload=useRef(reload);
  useEffect(()=>{
    if(lastReload.current===reload)return;
    lastReload.current=reload;
    refresh();
  },[reload,refresh]);
  const benchName = payload?.benchmark?.name || (region === 'us' ? 'S&P 500' : 'Nifty 500');
  const flowsFor = (id: string) => (vm?.flows || []).filter((f) => f.from === id || f.to === id);
  const clusterPeers = (v: ThemeView) => (v.row.cluster == null || !vm ? [] : vm.themes.filter((o) => o.row.id !== v.row.id && o.row.cluster === v.row.cluster).map((o) => o.row.id));
  const highlight = useMemo(() => new Set([...(vm?.summary.early || []), ...(vm?.summary.breakdown || [])]), [vm]);
  const listGroups = useMemo(() => (vm ? vm.themes.filter((v) => groups.has(v.row.id)).map((v) => ({ v, names: groups.get(v.row.id)!.filter(e=>gate.pass(e.ticker)) })).filter(g=>g.names.length) : []), [vm, groups, gate.pass]);
  const unclassified = useMemo(() => matching.filter((e) => !e.theme).sort(listOrder), [matching]);
  const asOf = payload?.asOf ? new Date(payload.asOf) : null;

  return (
    <div className="trt-root" style={{ background: T.bg, borderRadius: 12, padding: 14, color: T.text, minHeight: 400 }}>
      <style>{THEME_ROTATION_CSS}</style>
      {/* Header */}
      <div className="trt-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 900 }}>Theme Rotation</div>
          <div style={{ fontSize: 11.5, color: T.faint, marginTop: 2, lineHeight: 1.4 }}>
            Which themes deserve research first — ranked by the quality of the evidence, not by how far the price moved. Measured against {benchName}.
            {asOf ? <> Updated {asOf.toLocaleString()}.</> : null}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {market ? null : <div role="group" aria-label="Market" style={{ display: 'flex', background: T.card, border: `1px solid ${T.border}`, borderRadius: 8, overflow: 'hidden' }}>
            {(['us', 'india'] as Market[]).map((r) => (
              <button key={r} type="button" onClick={() => setRegion(r)} aria-pressed={region === r}
                style={{ padding: '6px 14px', border: 'none', cursor: 'pointer', background: region === r ? tint(T.accent, 22) : 'transparent', color: region === r ? T.text : T.faint, fontSize: 12.5, fontWeight: 800 }}>
                {r === 'us' ? 'USA' : 'India'}
              </button>
            ))}
          </div>}
          <button type="button" onClick={refresh} disabled={board.loading} title="Rebuild from live prices (skips the cache) and re-read your lists, filings and news"
            style={{ fontSize: 11.5, fontWeight: 800, padding: '6px 11px', borderRadius: 7, cursor: board.loading ? 'wait' : 'pointer', border: `1px solid ${tint(T.up, 45)}`, background: 'transparent', color: T.up }}>
            {board.loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Loading / error / empty */}
      {board.loading && !board.payload ? <div style={{ ...card, color: T.faint, fontSize: 12.5, textAlign: 'center', padding: 28 }}>Scoring every theme on live prices… the first build of the day can take up to a minute.</div> : null}
      {board.error ? (
        <div style={{ ...card, borderColor: tint(T.down, 45), color: T.down, fontSize: 12.5, marginBottom: 10 }}>
          {board.error} {payload ? 'Showing the last good board.' : ''}{' '}
          <button type="button" onClick={refresh} style={{ background: 'none', border: `1px solid ${T.border2}`, color: T.dim, borderRadius: 6, cursor: 'pointer', fontSize: 11.5, padding: '2px 8px' }}>Try again</button>
        </div>
      ) : null}
      {payload && !payload.themes.length ? <div style={{ ...card, color: T.faint, fontSize: 12.5 }}>No themes could be priced right now. Try Refresh in a few minutes.</div> : null}

      {vm && vm.themes.length > 0 && (
        <>
          {/* zzz1316 — sections instead of one very long page */}
          <div role="tablist" aria-label="Theme Rotation sections" className="trt-sections" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12, borderBottom: `1px solid ${T.border}`, paddingBottom: 8 }}>
            {([
              ['board', '📊 Board', 'Overview tiles, what changed, and the ranked theme table'],
              ['cycle', '🔄 Cycle & leadership', 'Past falls, who led after them, and the next-cycle watchlist'],
              ['map', '🧭 Rotation map', 'Rotation map, breadth heat map and theme clusters'],
              ['names', '📋 My names', 'Your holdings and lists by theme, exposure and TradingView export'],
              ['history', '🗓 Changes', 'Week-by-week change log'],
            ] as const).map(([k, l, hint]) => (
              <button key={k} type="button" role="tab" aria-selected={section === k} title={hint} onClick={() => setSection(k)}
                style={{ fontSize: 12.5, fontWeight: 800, padding: '7px 14px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${section === k ? T.accent : T.border2}`, background: section === k ? tint(T.accent, 20) : T.card, color: section === k ? T.text : T.dim }}>
                {l}{k === 'names' && holdings.total ? <span style={{ marginLeft: 6, fontSize: 10.5, color: T.accent }}>{holdings.total}</span> : null}
              </button>
            ))}
          </div>

          {(section === 'board' || section === 'names') && <>
            <TrendControl gate={gate} symbols={section==='names' ? entries.map(e=>e.ticker) : rotationSymbols(region==='india'?'IN':'US',[...shownIds])}/>
            <div style={{fontSize:12}}>The EMA filter applies to company lists. Theme metrics and portfolio exposure include all names.</div>
          </>}
          {section==='board'&&<DecisionStrip title="Theme checks" scope={shown.length+' shown · '+benchName+' comparison'}
            cards={focusRows(shown.map(v=>({
              name:v.row.name,label:v.row.verdict||'No price verdict',
              numbers:'3M vs market '+changeLabel(v.row.excess3m)+' · '+v.a.improving.length+' improving · '+v.a.weakening.length+' weakening',
              risk:v.row.fallingLeader||v.a.flags.some(f=>f.kind==='breakdown'),check:compactText(v.a.relation.text||v.a.why),onClick:()=>pick(v.row.id)
            })))} empty="No themes match these filters."/>}
          {section==='map'&&<DecisionStrip title="Breadth behind rotation" scope="Company count above moving averages · highest 50-day participation first"
            cards={heatRows.filter(x=>x.p50!=null).slice().sort((a,b)=>b.p50!-a.p50!).slice(0,3).map(x=>({
              name:nameOf(x.id),label:x.lowConfidence?'Small sample':'Breadth',numbers:x.n+' measured · 50D '+x.p50+'% · 200D '+(x.p200==null?'—':x.p200+'%'),
              check:'New highs minus new lows · '+(x.hiLo??'—'),risk:x.lowConfidence,onClick:()=>pick(x.id)
            }))} empty="No companies measured for 50-day breadth."/>}
          {section==='names'&&exposure&&<DecisionStrip title="Exposure to weaker themes" scope={exposure.atRisk.length+' flagged · '+exposure.unmatched.length+' unclassified · all holdings before EMA'}
            cards={exposure.atRisk.slice(0,3).map(x=>({name:x.ticker,label:x.verdict||'Theme under pressure',numbers:nameOf(x.theme),check:compactText(x.reason),risk:true,onClick:()=>pick(x.theme)}))}
            empty={exposure.total?'No theme alerts for classified holdings.':'No mapped holdings for this market.'}/>}
          {section==='history'&&<DecisionStrip title="Changes since the last snapshot" scope={log[0]?log[0].previousWeek+' → '+log[0].week:history.snapshots.length+' weeks stored'}
            cards={focusRows((log[0]?.changes||[]).map(x=>({name:nameOf(x.id),label:x.kind+' change',numbers:x.from+' → '+x.to,check:'Check the current theme evidence.',risk:x.dir==='down',onClick:()=>pick(x.id)})))}
            empty={history.error||(!history.loaded?'Reading history…':!log[0]?'Two snapshots needed for a comparison.':'No changes recorded.')}/>}
          {section === 'board' && <>
          <details style={{marginBottom:12}}><summary style={{cursor:'pointer',fontWeight:700}}>Market indicators and theme overview</summary>
          <Overview vm={vm} benchName={benchName} onPick={pick} yours={yours} holdingsTotal={holdings.total} heldThemes={new Set(entries.filter((e) => e.held && e.theme).map((e) => e.theme)).size} />
          <SummaryStrip vm={vm} benchName={benchName} nameOf={nameOf} onPick={pick} holdings={holdings.total ? holdings : null} historyLoaded={history.loaded} />

          </details>

          <ThemeTable
            rows={shown} total={vm.themes.length}
            sortKey={sortKey} sortDir={sortDir} onSort={(k, d) => { setSortKey(k); setSortDir(d); }}
            filter={filter} onFilter={setFilter}
            expanded={expanded} onToggle={toggle} onExpandAll={expandAll} onCollapseAll={() => setExpanded(new Set())}
            yours={yours} heldIn={heldIn}
            renderPanel={(v) => (
              <EvidencePanel pass={gate.pass} v={v} drill={drill[`${region}:${v.row.id}`]} drillLoading={loadingKey === `${region}:${v.row.id}`}
                onRetryDrill={() => void loadDrill(v.row.id, true, extraFor(v.row.id))}
                listNames={(groups.get(v.row.id) || []).filter(e=>gate.pass(e.ticker))} flows={flowsFor(v.row.id)} clusterPeers={clusterPeers(v)}
                snapshots={history.snapshots} nameOf={nameOf} onPick={pick} region={region} capOf={capOf} />
            )}
          />

          </>}

          {section === 'cycle' && <CyclePanel region={region} payload={payload!} views={vm.themes} nameOf={nameOf} onPick={pick} benchName={benchName} />}

          {section === 'names' && exposure ? <ExposurePanel model={exposure} nameOf={nameOf} onPick={pick} source={lists.holdingsSource} /> : null}
          {section === 'map' && <BreadthHeatmap rows={heatRows} nameOf={nameOf} onPick={pick} />}
          {section === 'map' && <ClusterPanel groups={clusters} nameOf={nameOf} onPick={pick} />}
          {section === 'history' && <ChangeLogPanel weeks={log} stored={history.snapshots.length} nameOf={nameOf} onPick={pick} />}

          {/* The one chart */}
          {section === 'map' && <div className="trt-rrg-split" style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 420px) 1fr', gap: 12, alignItems: 'start', marginTop: 14 }}>
            <div style={card}>
              <div style={{ fontSize: 12.5, fontWeight: 900, color: T.text }}>Rotation map</div>
              <div style={{ fontSize: 10.5, color: T.faint, margin: '2px 0 6px', lineHeight: 1.45 }}>Relative strength (→) against its momentum (↑) with an 8-week tail. Themes travel clockwise. Ringed dots crossed a quadrant this week or carry an early-rotation / breakdown flag. Click a dot to open its evidence.</div>
              <RrgMap themes={vm.themes.map((v) => v.row)} hover={hover} setHover={setHover} onPick={pick} highlight={highlight} />
            </div>
            <div style={{ ...card, fontSize: 11.5, color: T.dim, lineHeight: 1.55 }}>
              <div style={{ fontSize: 12.5, fontWeight: 900, color: T.text, marginBottom: 4 }}>How to read this page</div>
              <p style={{ margin: '0 0 6px' }}><b>Priority</b> ranks themes by the quality of the evidence. <b>Research first</b> needs at least three genuinely improving layers including earnings or catalysts, or an early-rotation signal. <b>Worth a look</b> needs a real earnings / catalyst improvement, or improving participation (breadth / volume). Price and relative strength alone stay at <b>Monitor</b>. A breakdown drops a theme to <b>Low priority</b>.</p>
              <p style={{ margin: '0 0 6px' }}><b>Verdict</b> (BUY · EARLY BUY · HOLD · WATCH · TRIM · AVOID) is the price call from price and relative strength. Priority and verdict answer different questions; where they disagree the row says so (≠ price verdict) — e.g. "fundamentals improving, price not confirming yet". A short-term break (1M ≤ −7%, or 1W ≤ −4% with 1M ≤ −3%, while below the 20-day line) blocks a BUY; a crowded move is flagged, not turned into a sell. <b>Falling less (defensive)</b> = down less than the benchmark: defence, not strength.</p>
              <p style={{ margin: '0 0 6px' }}><b>Evidence badges</b>: STR strength · BRD breadth · FLW volume flow (a proxy, not fund-flow data) · ERN graded earnings · CAT dated filings / news · VAL valuation (level only) · PRC price. ▲ improving · ● steady · ▼ weakening · ◆ level only (data now, no earlier period to compare — never counted as improving) · ○ no data (never read as negative). Earnings compare the share of a theme's reporters printing strong, this quarter vs last; breadth on fewer than 5 stocks is low confidence.</p>
              <p style={{ margin: 0, color: T.faint }}>
                Data: prices and volume from Yahoo Finance{region === 'india' ? ' and NSE published index closes' : ''}; breadth from each theme's constituent stocks{payload?.coverage?.breadthSkipped ? ` (${payload.coverage.breadthSkipped} themes not reached this build — shown as no data)` : ''}; earnings from {earningsSource === 'graded' ? `the India graded results history (${graded.coverage?.withData ?? '?'} sessions on file${graded.coverage?.oldest ? ` since ${graded.coverage.oldest}` : ''}${graded.coverage?.pending ? `; ${graded.coverage.pending} older sessions still being read — until they are, the quarter before may read as "level only"` : ''})` : `your ${region === 'us' ? 'US' : 'India'} Conviction bench${benchLoaded ? '' : ' (not loaded on this device)'}`}; catalysts from {catalysts.sources.length ? catalysts.sources.join(' and ') : 'no feed this visit'} — last {CATALYST_WINDOW_DAYS} days vs the {CATALYST_WINDOW_DAYS} before (the feed reaches back {Math.round(catalysts.coverageDays)} days); P/E from graded bench rows{region === 'us' ? '; US holdings placed by SEC industry code where no sector is on file' : ''}. Educational, not investment advice.
              </p>
            </div>
          </div>}

          {section === 'names' && <ListsByTheme
            region={region} entries={matching} groups={listGroups} unclassified={unclassified}
            holdings={holdings} holdingsSource={lists.holdingsSource} holdingsNote={lists.holdingsNote}
            best={best} nameOf={nameOf} onPick={pick} resolving={nsePending}
            tv={{ busy: tvBusy, done: tvDone, count: tvGroups.total, onCopy: copyTv, scope: tvScope, setScope: setTvScope }}
          />}
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// US PORTFOLIO CATALYSTS — WHAT CHANGED IN THE US NAMES YOU OWN.      (zzz790)
//
// The India page's engine, unchanged, over SEC evidence:
//   thesis ledger A / B / F / G · the same statuses (THESIS NOT SET, a
//   nearest fit is PROVISIONAL → at most CONFIRMATION REQUIRED) · silence is
//   NOT DISCLOSED, never a pass · level ≠ trend · target ≠ achieved ·
//   historical ≠ current · output ≠ mechanism · headroom ≠ runway ·
//   commissioned ≠ earning · counts reconcile · Special Focus + near misses.
//
// Evidence: 10-Q / 10-K MD&A and the 8-K Item 2.02 earnings release (EX-99.1)
// from SEC EDGAR, read on click into the US ledger (us-evidence:ledger:v1:*).
// Output figures (revenue / earnings / margin / cash conversion) come from
// the company's XBRL filings, deterministically, with no model.
//
// zzz793: the company's own fiscal periods and SEC wording on every card
// (lib/us-thesis/display), $M never crore, a provisional type for every
// holding with SEC data, Conviction Beats (US) on the bench, reads that
// always end, no ranking number on screen.
//
// NO PRICE IS READ ON THIS PAGE OR IN ITS ENGINE. The book is read through
// its price-free projection (/api/v1/us-book?view=universe).
// ═══════════════════════════════════════════════════════════════════════════

'use client';

import { exchangeToday, exchangeClock, CURRENCY } from '@/lib/catalyst/exchange-time';
import { useUrlParam } from '@/lib/use-url-param';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useUsBook, US_CB_SOURCE } from '@/lib/us-thesis/use-us-book';
import { usDisplayer } from '@/lib/us-thesis/display';
import { usExportLine, usWhyLine, usBatchLine } from '@/lib/us-thesis/page-words';
import { usNoTypeReason } from '@/lib/us-thesis/us-type';
import { usdWords } from '@/lib/us-thesis/xbrl';
import { usTickerKey } from '@/lib/us-thesis/sanitize';
import { usFiguresSettled } from '@/lib/us-thesis/assess';
import { usFiguresCounts, usFiguresLine, usCardFiguresWords, usPcView } from '@/lib/us-thesis/page-words';
import { ThesisCard } from '@/components/thesis-card';
import { PersistentStrip } from '@/components/special-focus-panel';
import { usDetect } from '@/lib/us-thesis/persist-us';
import { UsSpecialFocusPanel } from '@/components/us-special-focus-panel';
import { STATUS_META, type ThesisStatus } from '@/lib/thesis/status';
import { evidenceCounts, universeCounts, researchPriorityEligible, researchPriorityTitle } from '@/lib/thesis/evidence-counts';
import NewCatalystsTab from '@/components/catalyst/new-catalysts-tab';
import { buildRecentCatalysts, rawFromLedger, rawFromPersistent, localToday, windowRange, countInRange, nameMapOf, normUrl, type RawEvent, type ThesisCtx, type WindowSpan } from '@/lib/catalyst/recent-events';
import { rawFromUsFilings, type UsFilingMeta } from '@/lib/catalyst/us-filings';
import { useFilingReads } from '@/components/catalyst/use-filing-reads';
import { nextWindow, PC_PAGE_STEP, readScope, otherBenchLabel, cbCriteriaLine } from '@/lib/thesis/pc-bench';
import BookCheckPanel from '@/components/BookCheckPanel';
import { usCbReconcile } from '@/lib/conviction-beats-us';
import { decodeHTMLEntities } from '@/lib/html-decode';
import { buildBookCheck } from '@/lib/thesis/book-membership';
import { aiReadPlan, aiReadStatus, aiSourcesExplainer } from '@/lib/thesis/ai-read';
import { pcCountsReconciled } from '@/lib/thesis/evidence-counts';
import { aiTypePlan, confirmationBreakdown } from '@/lib/thesis/ai-type';
import { useAiTypeResolver } from '@/lib/thesis/use-ai-type';
import { AiResolveBar, ProvisionalBanner } from '@/components/thesis-ai-resolve';

const C = {
  bg: 'var(--mc-bg-1)', border: 'var(--mc-bg-4)', text: 'var(--tc-text, #F1F5F9)',
  dim: 'var(--tc-dim, #D5DEE9)', faint: 'var(--tc-faint, #AEBBCB)', amber: 'var(--mc-verdict-warn, #FBBF24)', green: 'var(--mc-verdict-up, #34D399)', cyan: 'var(--tc-accent, #22D3EE)',
};

const ORDER: ThesisStatus[] = [
  'BROKEN', 'WEAKENING', 'NEGATIVE_EXPECTATION_GAP', 'POSITIVE_EXPECTATION_GAP',
  'EVIDENCE_INCOMPLETE', 'CONFIRMATION_REQUIRED', 'ON_TRACK', 'STRENGTHENING', 'NEUTRAL', 'THESIS_NOT_SET',
];
const CONSTRUCTIVE = ['STRENGTHENING', 'ON_TRACK', 'CONFIRMATION_REQUIRED', 'POSITIVE_EXPECTATION_GAP'];

const pill = (on: boolean, color = C.cyan): React.CSSProperties => ({
  fontSize: 13.5, fontWeight: 700, padding: '4px 11px', borderRadius: 999, cursor: 'pointer',
  border: `1px solid ${on ? color : C.border}`, color: on ? color : C.dim, background: on ? `color-mix(in srgb, ${color} 14%, transparent)` : C.bg,
});

export default function UsPortfolioCatalystsPage() {
  const { rows, excluded, universeError, loading, evidenceLoading, batch, priorBatch, checkBatch, readFiling, readAll, checkAll, readPriorPeriods, stop, thesisTypes, thesisAi, applyAiType, setThesisType, needsPrior, cbCriteria, cbPassing, cbExtras, retryFigures, detBatch, usBook } = useUsBook();
  const [filterRaw, setFilterRaw] = useUrlParam<string>('st', '');
  const filter = (filterRaw || null) as ThesisStatus | null;
  const setFilter = (v: ThesisStatus | null) => setFilterRaw(v || '');
  const [source, setSource] = useUrlParam<'all' | 'book' | 'bench' | 'cb'>('src', 'all', ['all', 'book', 'bench', 'cb']);
  const [loadedAt, setLoadedAt] = useState<string>('');
  const [stale, setStale] = useState(false);
  useEffect(() => { if (!loading && !evidenceLoading) { setLoadedAt(exchangeClock('US')); setStale(false); const id = setTimeout(() => setStale(true), 30 * 60_000); return () => clearTimeout(id); } return undefined; }, [loading, evidenceLoading]);
  const [copied, setCopied] = useState<string | null>(null);
  // zzz808: the catalyst board, or "New · last 10 days".
  const [view, setView] = useState<'board' | 'new'>('board');

  // zzz811: the bench is the US Conviction Beats list selected by his US
  // Conviction Beats criteria; names missing them are one chip away.
  const [showFailing, setShowFailing] = useState(false);
  const all0 = useMemo(() => Object.values(rows), [rows]);
  const failingBench = useMemo(() => all0.filter((r) => r.origin === 'bench' && r.preset?.state === 'fail'), [all0]);
  // zzz837: one label per number, and a sentence that adds up (lib/thesis/evidence-counts pcCountsReconciled).
  const pcc = useMemo(() => cbCriteria ? pcCountsReconciled({
    heldMeet: cbCriteria.heldPassing, benchMeet: Math.max(0, cbCriteria.passing - cbCriteria.heldPassing),
    heldMiss: Math.max(0, cbCriteria.failing - failingBench.length), benchMiss: failingBench.length,
  }) : null, [cbCriteria, failingBench.length]);
  // zzz823: the Book check — My US book = the US Portfolio Book's saved
  // holdings, nothing else; a non-US listing is saved but not assessed (no SEC).
  const bookCheck = useMemo(() => {
    if (!usBook || loading) return null;
    const held = usBook.universe.filter((u) => u.origin !== 'bench');
    const ownBench = usBook.universe.filter((u) => u.origin !== 'book').length;
    return buildBookCheck({
      saved: held.map((u) => ({ symbol: u.ticker, key: usTickerKey(u.ticker), sources: ['server' as const], merged: [] })),
      rows: all0 as any,
      keyOf: usTickerKey,
      savedElsewhere: held.filter((u) => u.listing !== 'US').map((u) => ({ symbol: u.ticker, reason: `saved, but not assessed here: ${u.excludedReason || 'not a US listing'} — no SEC filings (listed at the bottom of the page)` })),
      sources: [
        { label: 'US Portfolio Book — saved holdings (server)', count: held.length, used: true, note: `used${usBook.updatedAt ? ` · saved ${String(usBook.updatedAt).slice(0, 10)}` : ''} · the only source of My US book` },
        { label: 'US Portfolio Book — your own bench list', count: ownBench, used: true, note: 'bench only (never a holding)' },
        { label: 'US Conviction Beats list', count: cbCriteria?.listTotal ?? null, used: true, note: `bench only (never a holding) · ${cbCriteria?.source || 'loading'}` },
      ],
      rule: 'My US book = the holdings saved on the US Portfolio Book page (server), one row per ticker (BRK.B = BRK-B = BRK B). Never filtered by Conviction Beats criteria or size. The bench is your own US bench list plus US Conviction Beats names you do not hold.',
    });
  }, [usBook, loading, all0, cbCriteria]);
  const cbOnPageCount = useMemo(() => { const p = new Set(cbPassing); return all0.filter((r) => p.has(usTickerKey(r.symbol))).length; }, [all0, cbPassing]);
  // zzz828: the whole US Conviction Beats list as a view — held names included.
  const cbKeys = useMemo(() => new Set(cbPassing), [cbPassing]);
  const cbHeldOnPage = useMemo(() => all0.filter((r) => cbKeys.has(usTickerKey(r.symbol)) && r.origin !== 'bench').length, [all0, cbKeys]);
  // zzz828: name for name against the US Conviction Beats page (should be none off).
  const cbRecon = useMemo(() => {
    if (loading || !cbCriteria) return null;
    const here = all0.filter((r) => cbKeys.has(usTickerKey(r.symbol))).map((r) => usTickerKey(r.symbol));
    const excl = new Map(excluded.map((e) => [usTickerKey(e.ticker), e] as const));
    return usCbReconcile(cbPassing, here, (t) => {
      const x = excl.get(t);
      if (x) return `saved in your book on a non-US venue (${x.exchange || 'venue not stated'}) — no SEC filer, so it is listed at the bottom instead of assessed`;
      if (!/^[A-Z0-9][A-Z0-9-]{0,11}$/.test(t)) return 'its ticker spelling cannot be read on SEC EDGAR';
      return 'not loaded on this page yet — reload';
    });
  }, [loading, cbCriteria, all0, cbKeys, cbPassing, excluded]);
  // zzz811: a held name is shown once, in My US book — "US bench" is the
  // names you do not hold, so All = book + bench exactly (the chip counts).
  // zzz815: one pure rule for what is shown (lib/us-thesis/page-words usPcView).
  const view0 = useMemo(() => usPcView(all0, { source, showFailing, filter, order: ORDER, cbKeys, keyOf: usTickerKey }), [all0, source, showFailing, filter, cbKeys]);
  const all = view0.all;
  const inSource = view0.inSource;
  const uc = useMemo(() => universeCounts(all as any, all as any, CONSTRUCTIVE, { market: 'US' }), [all]);
  const ucView = useMemo(() => universeCounts(all as any, inSource as any, CONSTRUCTIVE, { market: 'US' }), [all, inSource]);
  const ec = useMemo(() => evidenceCounts(inSource as any), [inSource]);
  // zzz815: where every name's SEC figures stand (loading / in / retrying / failed).
  const figs = useMemo(() => usFiguresCounts(all), [all]);
  const list = view0.list;
  // zzz811: progressive rendering — the bench can run to hundreds of cards.
  const [shownN, setShownN] = useState(PC_PAGE_STEP);
  const moreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { setShownN(PC_PAGE_STEP); }, [source, filter, showFailing]);
  useEffect(() => {
    const el = moreRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setShownN((n) => nextWindow(n, list.length)); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [list.length, shownN]);
  const visible = useMemo(() => list.slice(0, shownN), [list, shownN]);
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const jumpTo = (t: string) => { setFilter(null); setPendingJump(t); };
  useEffect(() => {
    if (!pendingJump) return;
    const idx = list.findIndex((r) => r.symbol === pendingJump);
    if (idx < 0) { if (source !== 'all') { setSource('all'); return; } setPendingJump(null); return; }
    if (idx >= shownN) { setShownN(idx + PC_PAGE_STEP); return; }
    const t = pendingJump;
    setPendingJump(null);
    setTimeout(() => document.getElementById(`uspc-${t}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }, [pendingJump, list, shownN, source]);
  // Detection runs on the engine's rows (period keys intact); what is PRINTED
  // goes through the US wording (the company's own fiscal periods, $M).
  const displayerBySymbol = useMemo(() => new Map(all.map((r) => [r.symbol, usDisplayer(r)] as const)), [all]);
  const displayBySymbol = useMemo(() => new Map(visible.map((r) => [r.symbol, (displayerBySymbol.get(r.symbol) || ((x: any) => x))(r)] as const)), [visible, displayerBySymbol]);
  const persistBySymbol = useMemo(() => new Map(visible.map((r) => [r.symbol, (displayerBySymbol.get(r.symbol) || ((x: any) => x))(usDetect(r as any))] as const)), [visible, displayerBySymbol]);
  // zzz797: bench names that came from US Conviction Beats, and CB names you already hold.
  const cbOnPage = all.filter((r) => r.origin === 'bench' && r.benchSource === US_CB_SOURCE).length;
  const needsIt = (r: typeof inSource[number]) => !r.summary || r.freshness?.state === 'NEW_EVIDENCE_AVAILABLE' || r.freshness?.state === 'STALE'
    || ['NEW_EVIDENCE_AVAILABLE', 'STALE', 'RETRIEVAL_FAILED', 'SOURCE_UNAVAILABLE'].includes(String(r.freshness?.evidence_state || ''));
  // zzz811: bulk reads cover the US book + bench names meeting your US
  // Conviction Beats criteria; the rest of the bench is its own manual button.
  const scope = readScope(inSource, 'US');
  const needRead = scope.primary.filter(needsIt);
  const needReadOther = scope.otherBench.filter(needsIt);
  const primarySyms = scope.primary.map((r) => r.symbol);
  // zzz830: who has no AI read yet (never read / incomplete / read by rules only).
  const aiPlan = useMemo(() => aiReadPlan(list as any), [list]);
  const aiPage = useMemo(() => aiReadPlan(inSource as any), [inSource]);
  const [aiPick, setAiPick] = useState<'all' | 'incomplete' | 'withoutAi' | 'withGaps'>('all');
  // zzz837: let AI choose the types (and fill the missing details) — one click each, never automatic.
  const live = useRef<any>({});
  live.current = { rows, list, aiPlan };
  const aiType = useAiTypeResolver({ market: 'US', getRow: (sym) => (live.current.rows as any)?.[sym] || (live.current.list as any[])?.find((x) => x.symbol === sym) || null, applyAiType });
  const aiTypePl = useMemo(() => aiTypePlan(list as any, thesisTypes as any, thesisAi as any), [list, thesisTypes, thesisAi]);
  const crBreak = useMemo(() => confirmationBreakdown(inSource as any), [inSource]);
  const resolveAll = () => aiType.resolveAll({
    typeSyms: aiTypePl.names,
    gapSyms: () => (live.current.aiPlan?.withGaps as string[]) || [],
    fillGaps: (syms) => readAll(syms, { reprocess: true }),
    gapsOf: (sym) => { const r = (live.current.list as any[])?.find((x) => x.symbol === sym); return r ? aiReadStatus(r).gaps : 0; },
    stillIncomplete: () => { const pl = aiReadPlan((live.current.list as any[]) || []); return new Set([...pl.withGaps, ...pl.incomplete]).size; },
  });
  const aiSyms = aiPick === 'incomplete' ? aiPlan.incomplete : aiPick === 'withoutAi' ? aiPlan.withoutAi : aiPick === 'withGaps' ? aiPlan.withGaps : aiPlan.all;
  const needPrior = list.filter((r) => needsPrior(r));
  const anyRunning = batch.running || priorBatch.running || checkBatch.running;
  const excludedBook = excluded.filter((e) => e.origin !== 'bench').length;
  const excludedBench = excluded.length - excludedBook;

  // ── NEW IN THE LAST 10 DAYS. (zzz808) Every dated SEC filing (8-K, 10-Q,
  // 10-K, 20-F, 6-K) and extracted event already on file for the US names on
  // screen (book + bench), plus the persistent-catalyst items.
  // zzz813: every 8-K in the window is opened (EX-99.1 + the 8-K body) and read deterministically.
  const today = useMemo(() => exchangeToday('US'), []);
  // zzz825: every SEC filing of the names on screen in the window, by metadata (form + 8-K items) — an officer
  // change, a closing, an offering the ledger never files. Fetched once the page is in; never blocks the tab.
  const [secRows, setSecRows] = useState<{ rows: UsFilingMeta[]; failed: number; error: string | null } | null>(null);
  const secKey = useMemo(() => (loading || evidenceLoading ? '' : all.map((r) => r.symbol).sort().join(',')), [all, loading, evidenceLoading]);
  useEffect(() => {
    if (!secKey) return;
    let dead = false;
    (async () => {
      const tickers = secKey.split(',').filter(Boolean);
      const rows: UsFilingMeta[] = [];
      let failed = 0; let error: string | null = null;
      // zzz883 speed: two 60-name slices at a time (was one after another); the server keeps SEC's rate limit per call
      const one = async (i: number) => {
        try {
          const r = await fetch('/api/v1/catalyst/us-filings', { method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ tickers: tickers.slice(i, i + 60), days: 10 }) });
          if (!r.ok) { error = `the SEC filing list answered HTTP ${r.status}`; failed += Math.min(60, tickers.length - i); return; }
          const j = await r.json();
          rows.push(...(Array.isArray(j?.filings) ? j.filings : []));
          failed += (Array.isArray(j?.failed) ? j.failed.filter((f: any) => !/not an SEC filer/.test(String(f?.error || ''))).length : 0);
        } catch (e: any) { error = `the SEC filing list could not be reached (${String(e?.message || e).slice(0, 80)})`; failed += Math.min(60, tickers.length - i); }
      };
      for (let i = 0; i < tickers.length && !dead; i += 120) {
        await Promise.all([one(i), ...(i + 60 < tickers.length ? [one(i + 60)] : [])]);
        if (!dead) setSecRows({ rows: [...rows], failed, error });
      }
    })();
    return () => { dead = true; };
  }, [secKey]);
  // zzz825: company names the page already holds (SEC / graded rows, US Conviction Beats)
  const nameMap = useMemo(() => nameMapOf(all.map((r) => {
    const co = r.sec?.company || r.graded?.company || cbExtras?.companies[usTickerKey(r.symbol)] || null;
    return { ticker: r.symbol, company: co ? decodeHTMLEntities(String(co)) : null };
  })), [all, cbExtras]);
  const recentRaws = useMemo(() => {
    if (loading || evidenceLoading) return null;
    const raws: RawEvent[] = [];
    const ctxBy = new Map<string, ThesisCtx>();
    for (const r of all) {
      const co00 = r.sec?.company || r.graded?.company || null;
      const co0 = co00 ? decodeHTMLEntities(String(co00)) : null;
      const co = co0 && String(co0).toUpperCase() !== r.symbol.toUpperCase() ? String(co0) : null;
      const set = thesisTypes[r.symbol.toUpperCase()];
      const ctx: ThesisCtx = set ? { pattern: String(set), fit: 'exact', assessment: r.assessment }
        : r.pattern?.pattern ? { pattern: String(r.pattern.pattern), fit: r.pattern.fit === 'nearest' ? 'provisional' : 'exact', assessment: r.assessment }
        : { pattern: null, assessment: r.assessment };
      raws.push(...rawFromLedger(r.symbol, co, r.ledger, r.assessment, ctx));
      let pcs: any[] = [];
      try { pcs = usDetect(r as any); } catch { pcs = []; }
      raws.push(...rawFromPersistent(r.symbol, co, pcs, r.assessment, ctx));
      ctxBy.set(r.symbol.toUpperCase(), ctx);
    }
    raws.push(...rawFromUsFilings(secRows?.rows, { companyOf: (t) => nameMap[t.toUpperCase()] || null, ctxOf: (t) => ctxBy.get(t.toUpperCase()) || null, knownUrls: raws.map((x) => x.url) }));
    return raws;
  }, [all, loading, evidenceLoading, thesisTypes, secRows, nameMap]);
  // zzz825 (§34): Material + Notable read first; known-Minor documents only when the owner opens Minor / clicks
  const [wantedReads, setWantedReads] = useState<Set<string>>(() => new Set());
  const addWanted = (urls: string[]) => setWantedReads((prev) => { const n = new Set(prev); for (const u of urls) n.add(normUrl(u)); return n; });
  const readQueue = useMemo(() => (recentRaws ? buildRecentCatalysts(recentRaws, today, { market: 'US', names: nameMap }).toRead.filter((q) => q.tier !== 'minor' || wantedReads.has(normUrl(q.url))) : []), [recentRaws, today, nameMap, wantedReads]);
  const { reads: filingReads, progress: readProgress } = useFilingReads(readQueue, 'US', !!recentRaws);
  // zzz829: each name's SEC XBRL quarter — a results 8-K's year-ago comparison and materiality by company size
  const factsMap = useMemo(() => Object.fromEntries(all.filter((r) => r.graded).map((r) => [r.symbol.toUpperCase(), r.graded])), [all]);
  const recentNew = useMemo(() => (recentRaws ? buildRecentCatalysts(recentRaws, today, { market: 'US', reads: filingReads, names: nameMap, facts: factsMap }) : null), [recentRaws, today, filingReads, nameMap, factsMap]);
  // zzz814: the selected days (Today · 3d · 5d · 10d, stepped / jumped) — the tab label counts the same window.
  const [newWin, setNewWin] = useState<{ span: WindowSpan; anchor: string | null }>({ span: 10, anchor: null });
  const newLabel = useMemo(() => {
    if (!recentNew) return 'New \u00B7 last 10 days (\u2026)';
    const r = windowRange(today, newWin.span, newWin.anchor, recentNew.window.days);
    const words = newWin.anchor ? (r.from === r.to ? r.to : `${r.from} to ${r.to}`) : newWin.span === 1 ? 'today' : `last ${newWin.span} days`;
    return `New \u00B7 ${words} (${countInRange(recentNew.items, r, today)})`;
  }, [recentNew, newWin, today]);
  const recentNotes = useMemo(() => {
    const n: string[] = [];
    const ecs = evidenceCounts(all as any);
    if (ecs.source_unavailable > 0) n.push(`${ecs.source_unavailable} name${ecs.source_unavailable === 1 ? '' : 's'}: SEC EDGAR could not be reached on the last check, so a new filing may be missing.`);
    if (ecs.retrieval_failed > 0) n.push(`${ecs.retrieval_failed} name${ecs.retrieval_failed === 1 ? '' : 's'}: filings were found but could not be downloaded or read.`);
    const never = all.filter((r) => !r.ledger).length;
    if (never > 0) n.push(`${never} name${never === 1 ? ' has' : 's have'} never been checked on EDGAR, so nothing new can show for ${never === 1 ? 'it' : 'them'} yet.`);
    if (excluded.length > 0) n.push(`${excluded.length} non-US listing${excluded.length === 1 ? ' is' : 's are'} not covered (no SEC filer).`);
    if (secRows?.error) n.push(`${secRows.error} — officer changes, closings and offerings may be missing.`);
    else if (secRows && secRows.failed > 0) n.push(`${secRows.failed} name${secRows.failed === 1 ? '' : 's'}: the SEC filing list could not be read this time, so an 8-K or offering may be missing.`);
    return n;
  }, [all, excluded.length, secRows]);

  if (universeError) {
    return <div style={{ padding: 24, color: C.dim, fontSize: 15 }}><h1 style={{ fontSize: 20, fontWeight: 800, color: C.text }}>US Portfolio Catalysts</h1>
      The US book could not be read — the server answered: <i>{universeError}</i>. This is not the same as an empty book; nothing has been assessed.</div>;
  }
  if (!loading && !all.length && !excluded.length) {
    return <div style={{ padding: 24, color: C.dim, fontSize: 15, lineHeight: 1.6 }}><h1 style={{ fontSize: 20, fontWeight: 800, color: C.text }}>US Portfolio Catalysts</h1>
      Your US book is empty. Import it on the <a href="/us-portfolio-book" style={{ color: C.cyan }}>US Portfolio Book</a> page (CSV or an IBKR positions paste) and every US-listed holding will appear here with its thesis ledger.</div>;
  }

  // TradingView spells share classes with a dot (NYSE:MOG.A) and lists NYSE American / Arca as AMEX.
  const tvPrefix = (x: string | undefined): string => {
    const v = String(x || '').toUpperCase();
    if (/^NYSE$|NEW YORK/.test(v)) return 'NYSE';
    if (/AMEX|AMERICAN|MKT|ARCA/.test(v)) return 'AMEX';
    if (/NASDAQ|NMS|NGS|NGM|NCM|ISLAND/.test(v)) return 'NASDAQ';
    return '';
  };
  const copyTv = async (names: typeof all, label: string) => {
    const tv = names.map((r) => { const x = tvPrefix(r.exchange); const t = r.symbol.replace(/-/g, '.'); return x ? `${x}:${t}` : t; }).join(',');
    try { await navigator.clipboard.writeText(tv); setCopied(`Copied ${names.length} ${label}`); } catch { setCopied('Clipboard write failed'); }
    setTimeout(() => setCopied(null), 3000);
  };

  const constructive = inSource.filter((r) => CONSTRUCTIVE.includes(String(r.assessment?.status)));

  return (
    <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <h1 style={{ fontSize: 20, fontWeight: 800, color: C.text, margin: 0 }}>🇺🇸 US Portfolio Catalysts</h1>
        {/* zzz834: currency + exchange clock, so the currency is never guessed and the age of the data is visible */}
        <span data-testid="pc-currency-badge" title={CURRENCY.US.note} style={{ fontSize: 12, fontWeight: 800, color: C.dim, border: `1px solid ${C.border}`, borderRadius: 999, padding: '2px 10px', alignSelf: 'center' }}>{CURRENCY.US.symbol} {CURRENCY.US.code} · {CURRENCY.US.note}</span>
        {loadedAt && <span data-testid="pc-asof" style={{ fontSize: 12, color: C.faint, alignSelf: 'center' }}>data loaded {loadedAt}{stale ? ' · older than 30 min — reload' : ''}</span>}
        {/* zzz1343 — the explanation folds away so the board starts near the top of the page */}
        <details style={{ marginTop: 6 }}>
        <summary style={{ cursor: 'pointer', fontSize: 13.5, color: C.dim, fontWeight: 600 }}>ℹ How this page works · no price is read · AI reads only when you click</summary>
        <div style={{ fontSize: 14, color: C.dim, marginTop: 4, lineHeight: 1.55, maxWidth: 860 }}>
          The same thesis engine as India Portfolio Catalysts, over <b style={{ color: C.text }}>SEC evidence</b>: every US holding carries a thesis ledger (A · B · F · G) checked against its
          10-Q / 10-K and 8-K earnings release. Revenue, earnings, margin and cash conversion come from the company&apos;s XBRL filings (no model), quarter against the same quarter a year earlier, in the company&apos;s own fiscal calendar.
          Backlog, capacity, utilization, capex and guidance come from the filings, read on click. <b style={{ color: C.text }}>No price is read anywhere in this engine.</b>{' '}
          Separate from the India book and ledgers. <a href="/portfolio-catalysts" style={{ color: C.cyan }}>India Portfolio Catalysts →</a>
        </div>
        <div data-testid="ai-sources-explainer" style={{ fontSize: 13.5, color: C.dim, marginTop: 4, lineHeight: 1.55, maxWidth: 860 }}>
          <b style={{ color: C.text }}>Is it all from AI? No.</b> {aiSourcesExplainer('US')}
        </div>
        </details>
      </div>

      {/* ── THE VIEWS. (zzz808) The catalyst board, or what is new. ─────── */}
      <div className="mc-wrap-mobile" role="tablist" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {([['board', 'Catalyst board'], ['new', newLabel]] as Array<[typeof view, string]>).map(([k, label]) => {
          const on = view === k;
          return <button key={k} role="tab" aria-selected={on} onClick={() => setView(k)} style={{ ...pill(on), fontSize: 14, fontWeight: 900, padding: '6px 14px', borderRadius: 8 }}>{label}</button>;
        })}
      </div>

      {view === 'new' ? (
        <NewCatalystsTab result={recentNew} loading={loading || evidenceLoading} names={all.length} sourceNotes={recentNotes} market="US" progress={readProgress} win={newWin} onWin={setNewWin}
          onRead={addWanted} wanted={wantedReads}
          holdingOf={(t) => { const r = all.find((x) => x.symbol.toUpperCase() === t.toUpperCase()); return r ? (r.origin === 'bench' ? 'bench' : 'book') : null; }}
          onJump={(t) => { setView('board'); setSource('all'); jumpTo(t); }} />
      ) : (<>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {([['all', `All US-listed ${uc.shown}`], ['book', `📗 My US book ${uc.book}`], ['bench', `Bench ${pcc ? pcc.byId.bench.n : uc.bench}${cbOnPage ? ` (${cbOnPage} Conviction Beats names you do not hold${uc.bench > cbOnPage ? ` + ${uc.bench - cbOnPage} from your own bench list` : ''})` : ''}`], ['cb', `🏆 Conviction Beats (${cbCriteria ? cbCriteria.passing : '…'})`]] as Array<[typeof source, string]>).map(([k, label]) => (
          <button key={k} data-testid={`us-source-${k}`} onClick={() => setSource(k)} style={pill(source === k)}
            title={k === 'cb' ? 'Every name the US Conviction Beats page shows under your saved criteria — the ones you hold (tagged “📗 also in My book”) and the ones you do not.' : undefined}>{label}</button>
        ))}
        {(failingBench.length > 0 || showFailing) && (
          <button data-testid="us-show-failing-chip" onClick={() => setShowFailing((v) => !v)} style={pill(showFailing, C.amber)}
            title="US Conviction Beats names you do not hold that miss your US Conviction Beats criteria. Off by default; each card says which criteria it misses.">
            {showFailing ? '✓ ' : ''}Also show bench names failing your criteria ({pcc ? pcc.byId.benchMiss.n : failingBench.length})
          </button>
        )}
        {excluded.length > 0 && <span style={{ fontSize: 13, color: C.amber }}>{excluded.length} non-US listing{excluded.length === 1 ? '' : 's'} excluded (no SEC coverage) — listed below</span>}
      </div>
      {!loading && (
        <div data-testid="us-cb-criteria-line" style={{ fontSize: 13, lineHeight: 1.5, color: cbCriteria && cbOnPageCount !== cbCriteria.passing ? C.amber : C.dim }}>
          <b style={{ color: cbCriteria && cbOnPageCount !== cbCriteria.passing ? C.amber : C.text }}>{cbCriteriaLine(cbCriteria, cbOnPageCount, showFailing).replace(/ \u00b7 \d+ of the \d+ on the list miss your criteria[^\u00b7]*/, '')}</b>{pcc && <div data-testid="pc-counts-sentence" style={{ color: C.dim }}>{pcc.sentence}{' '}{showFailing ? '(Names failing your criteria are shown, labelled.)' : '(Names failing your criteria are hidden \u2014 use the chip to show them.)'}{pcc.consistent ? '' : ' \u26a0 these figures do not add up \u2014 the list is still loading or changed.'}</div>}
          {cbRecon && (
            <div data-testid="us-cb-reconciliation" style={{ fontSize: 12.5, color: cbRecon.matches ? C.faint : C.amber }}>
              {cbRecon.line}{cbCriteria ? ` 🏆 ${cbCriteria.passing} = ${cbHeldOnPage} you hold + ${cbCriteria.passing - cbHeldOnPage} on the bench.` : ''}
              {cbExtras && cbExtras.staleEngine > 0 ? ` ${cbExtras.staleEngine} of the list's names are still on an older grading engine — open US Conviction Beats to re-grade them (it runs by itself).` : ''}
              {' '}<a href="/us-conviction-beats" style={{ color: C.cyan }}>Why names are hidden →</a>
            </div>
          )}
          <div data-testid="us-preset-note" style={{ fontSize: 12.5, color: C.faint }}>
            The bench is selected by your Conviction Beats criteria, which may read price (50- and 200-day averages) to choose names. The thesis engine on this page reads no price.
          </div>
        </div>
      )}

      {!loading && <BookCheckPanel check={bookCheck} market="US" />}

      {!loading && cbCriteria && cbCriteria.listTotal === 0 && (
        <div data-testid="us-cb-empty" style={{ fontSize: 13.5, color: C.dim, border: `1px solid ${C.amber}`, borderRadius: 8, padding: '8px 12px', lineHeight: 1.5 }}>
          <b style={{ color: C.amber }}>🏆 US bench is empty.</b> The US Conviction Beats list is empty{cbCriteria.error ? ` (${cbCriteria.error})` : ''} — open US Conviction Beats once to fill it; the server list fills itself after the nightly US grading runs.{' '}
          <a href="/us-conviction-beats" style={{ color: C.cyan }}>US Conviction Beats →</a>
        </div>
      )}

      {!loading && !evidenceLoading && (
        <div data-testid="us-universe-reconciliation" style={{ fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
          <b style={{ color: C.text }}>
            {uc.shown + excluded.length} names in the US book + bench = {uc.shown} US-listed (assessed) + {excluded.length} non-US listed (excluded{excluded.length ? `: ${excludedBook} book, ${excludedBench} bench` : ''})
            {' '}· {uc.shown} = {uc.book} book + {uc.bench} bench
          </b>
          {' '}· status buckets {ORDER.filter((s) => uc.byStatus[s]).map((s) => uc.byStatus[s]).join(' + ') || 0}{uc.notAssessed ? ` + ${uc.notAssessed} not yet assessed` : ''} = {uc.statusSum + uc.notAssessed} shown
          {' '}· {uc.thesisNotSet} thesis not set · {uc.provisional} provisional (nearest-fit)
          {source !== 'all' && <span style={{ color: C.faint }}> · view {source}: {ucView.shown} shown, buckets {ucView.statusSum}{ucView.notAssessed ? ` + ${ucView.notAssessed} not yet assessed` : ''}</span>}
        </div>
      )}
      {evidenceLoading && !loading && (
        <div role="status" style={{ fontSize: 13.5, fontWeight: 700, color: C.cyan, padding: '8px 12px', border: `1px solid ${C.border}`, borderRadius: 8, background: C.bg }}>
          {usFiguresLine(figs, true)} Cards fill in as each batch lands (your book first, then the bench); statuses and counts appear when the first pass is in. No AI is used.
        </div>
      )}
      {!evidenceLoading && !loading && (figs.loading + figs.retrying + figs.failed > 0 || detBatch.running) && (
        <div role="status" data-testid="us-figures-progress" style={{ fontSize: 13, color: figs.failed ? C.amber : C.dim, padding: '6px 12px', border: `1px dashed ${C.border}`, borderRadius: 8, lineHeight: 1.5 }}>
          {figs.loading + figs.retrying + figs.failed > 0 && <>{usFiguresLine(figs, false)}{figs.failed > 0 && <> <button onClick={() => retryFigures(all.filter((r) => r.figures?.state === 'failed').map((r) => r.symbol))} style={{ ...pill(false, C.amber), fontSize: 12.5 }}>Retry {figs.failed}</button></>}</>}
          {detBatch.running && <div>Reading SEC documents <b>without AI</b> (earnings release + 10-Q) for backlog, bookings, awards, facilities and guidance: {detBatch.done} of {detBatch.total} · {detBatch.found} with statements found{detBatch.failed ? ` · ${detBatch.failed} could not be downloaded (retried later)` : ''} — your book first, then the bench.</div>}
        </div>
      )}

      <div className="mc-grid-2-mobile" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', opacity: evidenceLoading ? 0.35 : 1, pointerEvents: evidenceLoading ? 'none' : undefined }}>
        {ORDER.map((s) => {
          const m = STATUS_META[s];
          const on = filter === s;
          return (
            <button key={s} data-testid={`pc-status-${s}`} onClick={() => { setFilter(on ? null : s); if (!on && typeof window !== 'undefined') setTimeout(() => document.getElementById('pc-cards-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }} title={`${m.meaning}${(ucView.byStatus[s] || 0) === 0 ? ' — none in this view' : ''}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 7, padding: '6px 12px', borderRadius: 8, cursor: 'pointer', border: `${on ? 2 : 1}px solid ${on ? m.color : C.border}`, background: on ? `${m.color}30` : C.bg, opacity: !on && !evidenceLoading && (ucView.byStatus[s] || 0) === 0 ? 0.55 : 1 }}>
              <span style={{ fontSize: 19, fontWeight: 900, color: `color-mix(in srgb, ${m.color} 65%, var(--tc-text, #F1F5F9))` }}>{evidenceLoading ? '…' : (ucView.byStatus[s] || 0)}</span>
              <span style={{ fontSize: 12.5, fontWeight: 800, color: C.dim }}>{m.dot} {m.label}</span>
              {s === 'CONFIRMATION_REQUIRED' && !evidenceLoading && crBreak.total > 0 && (
                <span data-testid="pc-cr-breakdown" style={{ flexBasis: '100%', fontSize: 11.5, fontWeight: 700, color: C.faint, textAlign: 'left' }}>{crBreak.line}</span>
              )}
            </button>
          );
        })}
      </div>

      {!evidenceLoading && constructive.length > 0 && (
        <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 12px', background: C.bg, fontSize: 13, color: C.dim }}>
          <b style={{ color: C.text }}>📋 TradingView · US — {constructive.length} eligible for research export</b> · {usExportLine(inSource as any, (s) => STATUS_META[s as ThesisStatus]?.label || s).line}
          <button onClick={() => copyTv(constructive, 'US names')} style={{ ...pill(false), marginLeft: 8, fontSize: 12.5 }}>Copy for TradingView</button>
          {copied && <span style={{ marginLeft: 8, color: C.green }}>{copied}</span>}
        </div>
      )}

      <UsSpecialFocusPanel rows={inSource as any} lookup={all0 as any} ready={!evidenceLoading && !loading}
        display={(t, x) => (displayerBySymbol.get(String(t).toUpperCase()) || displayerBySymbol.get(t) || ((y: any) => y))(x)}
        onReadPrior={(t) => readPriorPeriods(t)} priorRunning={priorBatch.running}
        thesisLabel={(r: any) => {
          const set = thesisTypes[String(r.symbol).toUpperCase()];
          if (set) return thesisAi[String(r.symbol).toUpperCase()]?.type === set ? `${set} (chosen by AI — you can change it)` : `${set} (set by you)`;
          if (!usFiguresSettled(r)) return r.figures?.state === 'loading' ? 'loading SEC figures…' : 'SEC figures not in yet (request failed — retrying)';
          if (r.pattern?.pattern) return r.pattern.fit === 'nearest' ? `${r.pattern.pattern} (provisional — confirm it)` : `${r.pattern.pattern} (auto)`;
          return 'Not set';
        }}
        onJump={(t) => jumpTo(t)} />

      {!evidenceLoading && (() => {
        const ranked = inSource.filter((r) => r.assessment?.catalystRank && researchPriorityEligible(r.assessment.status))
          .sort((a, b) => b.assessment!.catalystRank!.score - a.assessment!.catalystRank!.score);
        if (!ranked.length) return null;
        return (
          <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '10px 12px', background: C.bg }}>
            <div style={{ fontSize: 15, fontWeight: 900, color: C.text, marginBottom: 4 }}>🏁 {researchPriorityTitle(ranked.length)}</div>
            <div style={{ fontSize: 12.5, color: C.faint, marginBottom: 6 }}>Only 🟢 strengthening / 🔵 on-track theses are eligible, ordered by how firmly the filings evidence the catalyst. Research order, not a buy list — no price used.</div>
            {ranked.slice(0, 15).map((r, i) => (
              <div key={r.symbol} style={{ fontSize: 13, color: C.dim, padding: '3px 0', borderTop: `1px solid ${C.border}` }}>
                <b style={{ color: C.text }}>{i + 1}. {r.symbol}</b> · {STATUS_META[r.assessment!.status].label}
                <div style={{ color: C.faint }}>{usWhyLine((displayBySymbol.get(r.symbol) || (displayerBySymbol.get(r.symbol) || ((x: any) => x))(r))?.assessment?.catalystRank || r.assessment!.catalystRank)}</div>
              </div>
            ))}
          </div>
        );
      })()}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13.5, color: C.faint }}>
          {visible.length} of {list.length} card{list.length === 1 ? '' : 's'} shown{filter ? ` (filter: ${STATUS_META[filter].label})` : ''} · {ec.held} held · {ec.bench} bench ·{' '}
          {evidenceLoading ? <b style={{ color: C.text }}>loading…</b> : <><b style={{ color: C.text }}>{ec.evidence_read} of {inSource.length} have SEC evidence read</b> · {ec.documents_read} documents read</>}
          {!evidenceLoading && ec.incomplete > 0 && <> · {ec.incomplete} evidence incomplete</>}
          {ec.new_evidence > 0 && <> · <b style={{ color: C.amber }}>{ec.new_evidence} with a newer SEC filing unread</b></>}
          {!evidenceLoading && ec.stale > 0 && <> · {ec.stale} stale</>}
          {ec.source_unavailable > 0 && <> · {ec.source_unavailable} source unavailable</>}
          {!evidenceLoading && ec.retrieval_failed > 0 && <> · {ec.retrieval_failed} retrieval failed</>}
        </span>
        {!evidenceLoading && !batch.running && (
          <button onClick={() => readAll(primarySyms)} disabled={!needRead.length} title="Your US book plus bench names meeting your Conviction Beats criteria. Reads and persists the SEC evidence of each name that needs it — never read, failed, or with a newer filing. Current names are skipped without a model call. Two at a time; a failed read is retried once."
            style={pill(!!needRead.length)}>{needRead.length ? `\u2728 Read SEC evidence for ${needRead.length} that need it (uses AI) — book + bench meeting your criteria` : 'Evidence up to date (latest filings on file)'}</button>
        )}
        {/* ── ✨ READ WITH AI — THE NAMES WITH NO AI READ. Click only. (zzz830)
            Always here while any US name in view is never read, incomplete,
            or read only by rules (no AI). One model call per name, two at a
            time, a failed read retried once, Stop works. */}
        {!evidenceLoading && !batch.running && aiPlan.total > 0 && (
          <span data-testid="ai-read-bulk" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <button data-testid="ai-read-bulk-go" onClick={() => readAll(aiSyms, { reprocess: true })}
              disabled={!aiSyms.length || priorBatch.running || checkBatch.running}
              title={`${aiPlan.breakdown}. Reads each name's latest SEC filings with AI and saves the facts (the no-AI rows stay). An incomplete name already read by AI is read again. Two at a time; Stop works. Never started automatically.`}
              style={{ ...pill(true), fontWeight: 800 }}>{aiPick === 'all' ? aiPlan.label : `\u2728 Read with AI — ${aiSyms.length} name${aiSyms.length === 1 ? '' : 's'} (uses AI · ${aiSyms.length} call${aiSyms.length === 1 ? '' : 's'}, only on click)`}</button>
            <select aria-label="Which names to read with AI" value={aiPick} onChange={(e) => setAiPick(e.target.value as any)}
              style={{ fontSize: 12.5, fontWeight: 700, padding: '2px 4px', borderRadius: 6, background: 'transparent', color: C.dim, border: `1px solid ${C.border}`, cursor: 'pointer' }}>
              <option value="all">everything that needs it ({aiPlan.total})</option>
              <option value="incomplete">{aiPlan.incompleteLabel}</option>
              <option value="withoutAi">{aiPlan.withoutAiLabel}</option>
              <option value="withGaps">{aiPlan.withGapsLabel}</option>
            </select>
            <span style={{ fontSize: 12.5, color: C.faint }}>{aiPlan.breakdown}</span>
          </span>
        )}
        {/* ── ✨ LET AI CHOOSE THE TYPES, AND RESOLVE EVERYTHING. Click only. (zzz837) */}
        {(!evidenceLoading && !batch.running && !checkBatch.running && !priorBatch.running) || aiType.run.running || aiType.run.summary ? (
          <AiResolveBar typePlan={aiTypePl} gapCount={aiPlan.withGaps.length} run={aiType.run}
            detailsBatch={batch} disabled={batch.running || priorBatch.running || checkBatch.running}
            onTypes={() => void aiType.runTypes(aiTypePl.names)} onAll={() => void resolveAll()}
            onStop={() => { aiType.stop(); stop(); }} />
        ) : null}
        {!evidenceLoading && !batch.running && needReadOther.length > 0 && (
          <button data-testid="us-read-other-bench" onClick={() => readAll(needReadOther.map((r) => r.symbol))}
            title="US bench names that miss your Conviction Beats criteria (shown with the chip). Manual only — never started automatically. Two at a time; Stop works."
            style={pill(false)}>{otherBenchLabel(needReadOther.length)}</button>
        )}
        {batch.running && <><span style={{ fontSize: 13.5, fontWeight: 700, color: C.cyan }}>{usBatchLine(batch)}</span><button onClick={stop} style={pill(true, C.amber)}>Stop</button></>}
        {!batch.running && usBatchLine(batch) && <span style={{ fontSize: 13, color: C.amber }}>{usBatchLine(batch)}</span>}
        {!anyRunning && !evidenceLoading && (
          <button onClick={() => checkAll(list.map((r) => r.symbol))} title="Asks EDGAR for 10-Q / 10-K / 8-K Item 2.02 filings not yet on file. Discovery only — no AI, nothing is read." style={pill(false)}>&#8635; Check EDGAR for new filings (no AI)</button>
        )}
        {checkBatch.running && <><span style={{ fontSize: 13.5, fontWeight: 700, color: C.cyan }}>Checking {checkBatch.done} of {checkBatch.total}… {checkBatch.found} with new filings</span><button onClick={stop} style={pill(true, C.amber)}>Stop</button></>}
        {!checkBatch.running && checkBatch.total > 0 && <span style={{ fontSize: 13, color: C.faint }}>Last check: {checkBatch.done} of {checkBatch.total} · {checkBatch.found} with new filings (no AI used)</span>}
        {!anyRunning && !evidenceLoading && needPrior.length > 0 && (
          <button onClick={() => readPriorPeriods(needPrior.map((r) => r.symbol))} title="For names with only one quarter on file, reads the quarter before (its 10-Q and earnings release) so every variable gets a before → after." style={pill(true)}>
            &#8635; Read prior quarter for {needPrior.length} (uses AI · enables before → after)
          </button>
        )}
        {priorBatch.running && <><span style={{ fontSize: 13.5, fontWeight: 800, color: C.cyan }}>{usBatchLine(priorBatch, 'Reading prior quarter')}</span><button onClick={stop} style={pill(true, C.amber)}>Stop</button></>}
        <a href="/us-portfolio-book" style={{ marginLeft: 'auto', fontSize: 13.5, fontWeight: 700, padding: '4px 11px', borderRadius: 999, border: `1px solid ${C.border}`, color: C.dim, textDecoration: 'none' }}>US Portfolio Book →</a>
      </div>

      {!evidenceLoading && !loading && (
        <div data-testid="ai-page-line" style={{ fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
          <b style={{ color: C.text }}>{aiPage.pageLine}</b> Figures are filed numbers (SEC XBRL — no AI); each card says whether its evidence was read by rules or by AI.
        </div>
      )}

      {source !== 'all' && (
        <div data-testid="us-view-note" style={{ fontSize: 13, color: C.dim }}>
          View: <b style={{ color: C.text }}>{source === 'book' ? `📗 My US book only — ${uc.bench} bench name${uc.bench === 1 ? ' is' : 's are'} not in this view` : source === 'cb' ? `🏆 US Conviction Beats — ${inSource.length} name${inSource.length === 1 ? '' : 's'} (${cbHeldOnPage} also in My book + ${inSource.length - cbHeldOnPage} on the bench), the same list as the US Conviction Beats page` : `Bench only — ${uc.book} held name${uc.book === 1 ? ' is' : 's are'} not in this view`}</b>{' '}
          <button onClick={() => setSource('all')} style={{ ...pill(false), fontSize: 12.5 }}>Show all {uc.shown}</button>
        </div>
      )}

      {!loading && !batch.running && !batch.stopped && (batch.resumable || 0) > 0 && (
        <div style={{ fontSize: 14, color: C.dim, border: `1px solid ${C.cyan}`, borderRadius: 8, padding: '9px 13px' }}>
          <b style={{ color: C.text }}>Last batch: {batch.done} processed · {batch.resumable} remaining</b> — persisted; nothing was lost on reload.{' '}
          <button onClick={() => readAll(primarySyms)} title="Resumes over your US book + bench meeting your criteria." style={pill(true)}>Resume</button>
        </div>
      )}

      {!loading && !evidenceLoading && ec.evidence_read < inSource.length && (
        <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, border: `1px solid ${C.amber}`, borderRadius: 8, padding: '10px 13px' }}>
          <b style={{ color: C.text }}>{inSource.length - ec.evidence_read} of {inSource.length} US names have no SEC evidence read.</b>{' '}
          Revenue, earnings, margin and cash conversion are already on the cards from XBRL. <b style={{ color: C.text }}>Backlog, capacity, utilization, capex and guidance are not complete</b> — they live in the MD&amp;A and the release, and until read those names sit at <b style={{ color: C.text }}>EVIDENCE INCOMPLETE</b>: silence is NOT DISCLOSED, never a pass.
          {' '}What can be read without AI already is: backlog, bookings, awards, new facilities and guidance statements from the earnings release and 10-Q, and inventories from XBRL — each row marked <b style={{ color: C.text }}>read without AI</b> ({inSource.filter((r) => !r.summary && r.det?.state === 'EVIDENCE_FOUND').length} of these names have such rows so far). The AI read stays on click.
        </div>
      )}

      {(() => {
        // zzz815: only names whose figures are IN can be "thesis not set";
        // a name still loading (or whose SEC request failed) is not yet assessed.
        const untyped = list.filter((r) => !r.pattern && usFiguresSettled(r) && !thesisTypes[r.symbol.toUpperCase()]);
        const nearest = list.filter((r) => r.pattern?.fit === 'nearest' && !thesisTypes[r.symbol.toUpperCase()]);
        return untyped.length || nearest.length ? (
          <div style={{ fontSize: 13, color: C.dim, border: `1px dashed ${C.border}`, borderRadius: 8, padding: '8px 12px', lineHeight: 1.5 }}>
            {untyped.length > 0 && <><b style={{ color: '#A78BFA' }}>◇ Thesis not set — {untyped.length}.</b> There is nothing in the SEC data to fit a type from, so they sit in <b>THESIS NOT SET</b> — not intact, not weakening. Set why you hold each with the <b>thesis</b> picker on its card.
              {untyped.map((r) => <div key={r.symbol} style={{ fontSize: 12, color: C.faint, marginTop: 2 }}><b style={{ color: C.dim }}>{r.symbol}</b> — {usNoTypeReason(r.sec, r.gradedWhy)}</div>)}</>}
            {nearest.length > 0 && <div style={{ marginTop: untyped.length ? 6 : 0 }}><ProvisionalBanner nearest={nearest.length} weak={0} breakdown={crBreak} symbols={nearest.map((r) => `${r.symbol} (provisional ${r.pattern!.pattern})`)} /></div>}
          </div>
        ) : null;
      })()}

      {loading && <div style={{ fontSize: 14, color: C.dim }}>Reading your US book…</div>}

      <div id="pc-cards-top" data-testid="pc-cards-top" style={{ scrollMarginTop: 70 }} />
      {filter && !loading && (
        <div data-testid="pc-filter-bar" style={{ fontSize: 14, fontWeight: 800, color: C.text, border: `1px solid ${STATUS_META[filter].color}`, borderRadius: 8, padding: '8px 12px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>Showing only {STATUS_META[filter].dot} {STATUS_META[filter].label}: {list.length} card{list.length === 1 ? '' : 's'} in this view</span>
          {list.length === 0 && <span style={{ color: C.dim, fontWeight: 700 }}>None in “{source === 'all' ? 'All' : source}”. {source !== 'all' ? 'Try All.' : 'No name has this status.'}</span>}
          <button onClick={() => setFilter(null)} style={pill(false)}>✕ Clear filter</button>
        </div>
      )}
      {visible.map((r0) => { const r = displayBySymbol.get(r0.symbol) || r0; return (
        <div key={r0.symbol} id={`uspc-${r0.symbol}`} data-testid="us-card-block" style={{ scrollMarginTop: 70, border: `1px solid ${C.border}`, borderRadius: 10, padding: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {/* zzz793: ONE block per company, top to bottom — the company's
              own line, then ITS persistent-catalyst strip (named), then ITS
              card. The strip used to sit above a fiscal line and read as the
              previous company's card (RELL's order book under NTNX). */}
          <div style={{ fontSize: 12, color: C.faint, padding: '2px 4px', lineHeight: 1.5 }}>
            <b style={{ color: C.text }}>{r0.symbol}</b>{' · '}
            {r0.graded?.period
              ? <>SEC XBRL figures: <b style={{ color: C.dim }}>{String(r0.graded.period)}</b> vs the same quarter a year earlier{r0.graded.xbrl_derived ? ` · ${String(r0.graded.xbrl_derived)}` : ''}{r0.graded.currency && r0.graded.currency !== 'USD' ? ` · reported in ${String(r0.graded.currency)} (growth rates only)` : ''}{r0.graded.xbrl_behind ? <b data-testid="us-xbrl-behind" style={{ color: C.amber }}> · ⚠ not the latest quarter: {String(r0.graded.xbrl_behind)}</b> : null}</>
              : <span data-testid="us-card-figures-line" style={{ color: r0.figures && (r0.figures.state === 'retrying' || r0.figures.state === 'failed') ? C.amber : undefined }}>{usCardFiguresWords(r0)}</span>}
            {r0.sec?.forms_line ? ` · ${r0.sec.forms_line}` : ''}
            {(r0.graded?.rpo || r0.sec?.rpo) ? <> · order backlog (RPO, SEC XBRL) <b style={{ color: C.dim }}>{usdWords((r0.graded?.rpo || r0.sec?.rpo).cur.value)}</b>{(r0.graded?.rpo || r0.sec?.rpo).pct != null ? ` (${(r0.graded?.rpo || r0.sec?.rpo).pct >= 0 ? '+' : ''}${(r0.graded?.rpo || r0.sec?.rpo).pct}% on a year earlier)` : ''}</> : null}
            {r0.benchSource ? <> · on the bench from <b style={{ color: C.dim }}>{r0.benchSource}</b></> : null}
            {!r0.summary && r0.det ? <> · <span data-testid="us-det-label" style={{ color: C.dim }}>SEC documents <b>read without AI</b>: {r0.det.note}</span></> : null}
            {r0.origin === 'bench' && r0.preset ? <> · <b data-testid="us-bench-criteria-label" style={{ color: r0.preset.state === 'pass' ? C.green : r0.preset.state === 'fail' ? C.amber : C.dim }}>{r0.preset.state === 'pass' ? '✅ ' : r0.preset.state === 'fail' ? '✖ ' : '◌ '}{r0.preset.text}</b></> : null}
            {r0.origin !== 'bench' && cbKeys.has(usTickerKey(r0.symbol)) ? <> · <b data-testid="us-cb-held-label" style={{ color: C.green }}>🏆 on US Conviction Beats · 📗 also in My book</b>{r0.preset?.state === 'unknown' ? <span style={{ color: C.dim }}> ({r0.preset.text})</span> : null}</> : null}
            {cbExtras?.nowTier[usTickerKey(r0.symbol)] ? <> · <b data-testid="us-cb-now-tier" style={{ color: C.amber }}>{cbExtras.nowTier[usTickerKey(r0.symbol)]}</b></> : null}
          </div>
          {!evidenceLoading && <PersistentStrip ticker={r0.symbol} pcs={persistBySymbol.get(r0.symbol) || []} onOpenFocus={() => document.getElementById('us-special-focus')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />}
          {!usFiguresSettled(r0) ? (
            <div data-testid="us-card-pending" style={{ fontSize: 13.5, color: r0.figures?.state === 'loading' ? C.dim : C.amber, padding: '10px 12px', border: `1px dashed ${C.border}`, borderRadius: 8, lineHeight: 1.5 }}>
              <b>{r0.symbol}</b> — {usCardFiguresWords(r0)}. Not assessed yet: no status, no thesis type and no “not disclosed” until the SEC figures are in.
              {r0.ledger?.latest_period ? ` SEC evidence on file for ${r0.ledger.latest_period}.` : ''}
              {r0.figures?.state === 'failed' && <> <button onClick={() => retryFigures([r0.symbol])} style={{ ...pill(true, C.amber), fontSize: 12.5, marginLeft: 6 }}>Retry SEC figures</button></>}
            </div>
          ) : <ThesisCard
            aiType={thesisAi[r.symbol.toUpperCase()] || null}
            onAiType={() => void aiType.one(r.symbol, true)}
            aiTypeBusy={!!aiType.busy[r.symbol]}
            aiTypeError={aiType.errors[r.symbol] || null}
            thesisType={(thesisTypes[r.symbol.toUpperCase()] as any) || null}
            onThesisType={(t) => setThesisType(r.symbol, t)}
            symbol={r.symbol} market="US" tier={r.tier} pattern={r.pattern}
            radarScore={null} assessment={r.assessment} capex={r.capex} origin={r.origin}
            documentsRead={r.documentsRead} discoveryAttempts={r.discoveryAttempts} discoveryState={r.discoveryState} documentOutcomes={r.documentOutcomes}
            needsRead={!r.summary && r.state !== 'loading'} reading={r.state === 'loading'}
            onRead={() => readFiling(r.symbol, aiReadStatus(r as any).mode === 'force' ? 'force' : r.summary ? 'incremental' : 'read')}
            onCheck={() => readFiling(r.symbol, 'check')}
            onReread={() => readFiling(r.symbol, 'force')}
            aiRead={evidenceLoading ? null : aiReadStatus(r as any)}
            error={r.error} ledger={r.ledger} freshness={r.freshness} reportingPeriod={r.reportingPeriod}
            changed={r.changed} changedFrom={r.changedFrom} persisted={r.persisted} readNote={r.readNote}
            promiseNote={r.state === 'done' ? r.promiseNote : null}
            dataSource={r.dataSource} dataPeriod={r.graded?.period || null}
            sources={r.sourceUrl ? [{ label: 'SEC filing', url: r.sourceUrl }] : []}
          />}
        </div>
      ); })}
      {list.length > visible.length && (
        <div ref={moreRef} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '6px 2px' }}>
          <span style={{ fontSize: 13.5, color: C.faint }}>Showing {visible.length} of {list.length} US cards — more load as you scroll.</span>
          <button onClick={() => setShownN((n) => nextWindow(n, list.length))} style={pill(true)}>Show {Math.min(PC_PAGE_STEP, list.length - visible.length)} more</button>
          <button onClick={() => setShownN(list.length)} style={pill(false)}>Show all {list.length}</button>
        </div>
      )}

      {excluded.length > 0 && (
        <div data-testid="us-excluded" style={{ border: `1px solid ${C.amber}`, borderRadius: 8, padding: '10px 12px', background: C.bg }}>
          <div style={{ fontSize: 14, fontWeight: 900, color: C.amber }}>Excluded from US catalyst evidence — {excluded.length} non-US listing{excluded.length === 1 ? '' : 's'}</div>
          <div style={{ fontSize: 12.5, color: C.faint, marginBottom: 4 }}>These are in your US book but trade on a non-US venue (e.g. Frankfurt FWB2, EUR). They have no SEC filer, so there is no 10-Q / 10-K / 8-K to read. They are not assessed and not counted in any status — said here rather than dropped.</div>
          {excluded.map((e) => (
            <div key={e.ticker} style={{ fontSize: 13, color: C.dim, borderTop: `1px solid ${C.border}`, padding: '3px 0' }}>
              <b style={{ color: C.text }}>{e.ticker}</b> <span style={{ color: C.faint }}>· {e.origin === 'bench' ? 'bench' : 'book'} · {e.exchange || 'venue not stated'}</span> — {e.excludedReason}
            </div>
          ))}
        </div>
      )}
      </>)}
    </div>
  );
}

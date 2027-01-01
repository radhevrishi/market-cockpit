// zzz1310e — INTELLIGENCE TAB, server side: one ranking that reads EVERY hub's stock source.
// Built on the Daily Best Picks collector (lib/best-picks/run collectBase: regime, screener snapshot, earnings, guidance,
// Transformational Gainers, Transformation Radar, Options Ideas, book, results) plus the sources below, scored by the SAME
// scorer (lib/best-picks/score — family caps, vetoes, quality, confluence). The daily email is unchanged: its collector never adds
// the extra families. No AI, no new scraping: stored data, the internal cached routes, and NSE's last-session large-deal list.
// Each source has its own clock; a failed source adds nothing and is listed in the coverage panel with its error.
import { kvGet, kvSet } from '@/lib/kv';
import { getUserState } from '@/lib/user-state-store';
import { vaultValue } from '@/lib/owner-briefs/common';
import { collectBase, finalizeCandidates, source, bare, day, type RunOpts } from '@/lib/best-picks/run';
import { scoreCandidate, type Mkt, type Scored } from '@/lib/best-picks/score';
import type { SourceStatus } from '@/lib/best-picks/render';
import { rsEvidence, techEvidence, techWarnings, screenEvidence, dealEvidence, specsitEvidence, filingEvidence, signalEvidence, inflectionEvidence, chokeEvidence, themeRotationEvidence, capexEvidence, pgelEvidence, BEARISH_SCREEN_RE, type Deal } from './evidence';
import { compareBuilds, type BuildChanges } from './movement';
import { toRows, trimRows, evidenceIds, type IntelRow } from './rank';
import { SOURCES } from './inventory';
import { THEME_ROTATION_KEY } from '../theme-rotation/cache-key';

export const INTEL_VERSION = 'intel-1';
export const INTEL_KEY = 'intelligence-tab:v1:latest';
const TTL_S = 14 * 86_400;

export interface IntelPayload {
  v: string; at: string; tookMs: number; today: string;
  regimes: Record<Mkt, any>; sources: SourceStatus[];
  changes?: BuildChanges;
  rows: IntelRow[]; counts: Record<string, number>;
  /** evidence ids per name, to mark NEW on the next run */
  ids: Record<string, string[]>;
  rsPast: Record<Mkt, string | null>;
}

const within = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timed out after ${Math.round(ms / 1000)} s`)), ms))]);

export async function runIntelligence(o: RunOpts): Promise<IntelPayload> {
  const x = await collectBase(o, { allSetups: true });
  const { today, sources, cand, add, cands, hdr } = x;
  const extraWarn = new Map<string, string[]>();
  const rsPast: Record<Mkt, string | null> = { IN: null, US: null };

  // ── relative strength (RS Scanner) ─────────────────────────────────────────
  await Promise.all((['IN', 'US'] as Mkt[]).map((m) => source(sources, `rs-${m}`, `RS Scanner ${m === 'IN' ? 'India' : 'USA'}`, 25_000, async () => {
    const { rsScan } = await import('@/lib/rs-scanner/server');
    const s = await rsScan(m);
    if (!s) throw new Error('no snapshot built');
    rsPast[m] = s.past.note;
    let k = 0, rsl = 0;
    for (const r of s.rows) {
      if (r.rslD != null) rsl++;
      if (r.large) continue;
      const ev = rsEvidence(r, m, today);
      if (!ev.length) continue;
      const c = cand(m, r.t, r.n); for (const e of ev) add(c, e); k++;
    }
    return { v: true, asOf: s.builtAt, count: k, note: `${rsl} of ${s.rows.length} companies have an RS line so far · ${s.past.note}` };
  })));

  // ── technicals: patterns, trend template, entries, volume, movers; your screens ──
  await Promise.all((['IN', 'US'] as Mkt[]).map((m) => source(sources, `tech-${m}`, `Technicals + your screens ${m === 'IN' ? 'India' : 'USA'}`, 30_000, async () => {
    const { getSnapshot } = await import('@/lib/screener/snapshot-cache');
    const { BUILT_IN_SCREENS, passes } = await import('@/lib/screener/filters');
    const s = await getSnapshot(m);
    if (!s) throw new Error('no snapshot built');
    const large = m === 'IN' ? 30_000 : 10_000;
    let k = 0;
    const screens = BUILT_IN_SCREENS.filter((sc) => sc.market === m && !BEARISH_SCREEN_RE.test(sc.name) && sc.filters.some((f: any) => !f.off));
    const now = new Date();
    for (const r of s.rows as any[]) {
      const t = bare(r.t); if (!t) continue;
      const key = `${m}:${t}`;
      const ev = techEvidence(r, m, today);
      const pts = ev.reduce((a, e) => a + e.points, 0);
      const exists = cands.has(key);
      const isLarge = typeof r.mc === 'number' && r.mc > large;
      // a technical reading opens a new name only when it is strong (≥ 10 points) and the company is small / mid
      if (ev.length && (exists || (!isLarge && pts >= 10))) { const c = cand(m, t, r.n); for (const e of ev) add(c, e); k++; }
      const w = techWarnings(r); if (w.length) extraWarn.set(key, w);
      if (cands.has(key) && screens.length) {
        const passed = screens.filter((sc) => sc.filters.every((f: any) => f.off || passes(r, f, now))).map((sc) => sc.name);
        for (const e of screenEvidence(t, m, passed, today)) add(cands.get(key)!, e);
      }
    }
    return { v: true, asOf: s.builtAt, count: k, note: `${screens.length} of your screens checked` };
  })));

  // ── special situations ─────────────────────────────────────────────────────
  await source(sources, 'specsit', 'Special Situations', 30_000, async () => {
    const r = await fetch(`${o.base}/api/v1/special-situations/feed`, { headers: hdr, cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    let k = 0;
    for (const ev of (Array.isArray(j?.events) ? j.events : [])) for (const x2 of specsitEvidence(ev, today)) { add(cand(x2.market, x2.ticker), x2.e); k++; }
    return { v: true, asOf: j?.last_updated ?? null, count: k, note: j?.cache_age_min != null ? `feed ${j.cache_age_min} min old` : null };
  });

  // ── exchange filings: orders received, rating upgrades (India) ──────────────
  await source(sources, 'filings', 'Order book + rating actions', 25_000, async () => {
    const { detectRatingAction } = await import('@/lib/rating-agency-detector');
    const r = await fetch(`${o.base}/api/v1/concall-intel/live-feed?days=7&cacheOnly=1`, { headers: hdr, cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const list: any[] = Array.isArray(j?.filings) ? j.filings : [];
    if (!list.length && j?.CACHE_WARMING) throw new Error('filing feed cache is still warming');
    let k = 0;
    for (const f of list) {
      if (f.filing_type !== 'ORDER_RECEIPT' && f.filing_type !== 'RATING_ACTION') continue;
      const ra = f.filing_type === 'RATING_ACTION' ? detectRatingAction(`${f.subject || ''} ${f.detail || ''}`) : null;
      const e = filingEvidence(f, ra);
      if (e) { add(cand('IN', f.symbol, f.company_name), e); k++; }
    }
    return { v: true, asOf: j?.generated_at ?? null, count: k, staleAfterH: 48 };
  });

  // ── Signals (stored compute) ───────────────────────────────────────────────
  await source(sources, 'signals', 'Signals', 15_000, async () => {
    const st = await kvGet<any>('intelligence:signals');   // app/api/market/intelligence/compute PROD_SIGNALS_KEY
    if (!st) throw new Error('no stored Signals run');
    let k = 0;
    for (const s of [...(st.signals || []), ...(st.notable || [])]) { const e = signalEvidence(s); if (e) { add(cand('IN', s.symbol, s.company), e); k++; } }
    return { v: true, asOf: st.computedAt ?? st.generatedAt ?? null, count: k, staleAfterH: 72 };
  });

  // ── smart money: bulk / block deals (India, last session) ───────────────────
  await source(sources, 'deals', 'Smart money (bulk / block deals)', 20_000, async () => {
    const { fetchNseLargeDeals } = await import('@/lib/nse');
    const { roundTripDealKeys, dealPartyKey } = await import('@/lib/deal-round-trip');
    const d = await within(fetchNseLargeDeals(), 15_000);
    const raw = [...d.bulk.data.map((r: any) => ({ ...r, type: 'bulk' })), ...d.block.data.map((r: any) => ({ ...r, type: 'block' }))];
    const rt = roundTripDealKeys(raw.map((r: any) => ({ symbol: r.symbol, clientName: r.clientName, dealDate: r.dealDate, type: r.type, buySell: r.buyOrSell, quantity: Number(r.quantity) })));
    const deals: Deal[] = raw.filter((r: any) => !rt.has(dealPartyKey({ symbol: r.symbol, clientName: r.clientName, dealDate: r.dealDate, type: r.type })))
      .map((r: any) => ({ symbol: String(r.symbol || ''), clientName: String(r.clientName || ''), buySell: String(r.buyOrSell || ''), qty: Number(r.quantity), price: Number(r.tradePrice), date: day(r.dealDate), kind: r.type }));
    const by = dealEvidence(deals, today);
    for (const [sym, e] of by) add(cand('IN', sym), e);
    return { v: true, asOf: d.asOf, count: by.size, note: `${raw.length} deals read, ${rt.size} same-day round trips left out (USA: no deal data)` };
  });

  // ── themes: Inflection Radar, Choke-Point Themes, Theme Rotation ────────────
  await Promise.all((['IN', 'US'] as Mkt[]).map((m) => source(sources, `inflection-${m}`, `Inflection Radar ${m === 'IN' ? 'India' : 'USA'}`, 15_000, async () => {
    const { KEY } = await import('@/lib/inflection/server');
    const d = await kvGet<any>(`${KEY}:${m}`);   // stored only: a missing map is never rebuilt here (that is a news pass)
    if (!d?.industries) throw new Error('no stored radar (built by the inflection-radar job)');
    let k = 0;
    for (const ind of d.industries) for (const co of ind.companies || []) { const e = inflectionEvidence(ind, co, m, today); if (e) { add(cand(m, co.ticker, co.name), e); k++; } }
    return { v: true, asOf: d.builtAt ?? null, count: k, staleAfterH: 48 };
  })));
  await source(sources, 'choke', 'Choke-Point Themes', 15_000, async () => {
    const { loadChoke } = await import('@/lib/choke-themes/run');
    const r = await loadChoke();
    if (!r) throw new Error('no stored report');
    let k = 0;
    for (const reg of r.regions || []) for (const th of reg.themes || []) for (const c of th.candidates || []) {
      const e = chokeEvidence(th, c, reg.region, today); if (e) { add(cand(reg.region, c.ticker, c.name), e); k++; }
    }
    return { v: true, asOf: r.generatedAt, count: k, staleAfterH: 24 * 9 };
  });
  await Promise.all((['IN', 'US'] as Mkt[]).map((m) => source(sources, `themes-${m}`, `Theme Rotation ${m === 'IN' ? 'India' : 'USA'}`, 15_000, async () => {
    const region = m === 'IN' ? 'india' : 'us';
    const p = await kvGet<any>(THEME_ROTATION_KEY(region));
    if (!p?.themes) throw new Error('no stored board (open Theme Rotation once, or wait for its refresh)');
    const { themesForRegion, drillSymbolsFor } = await import('@/lib/theme-universe');
    const defs = new Map(themesForRegion(region).map((t) => [t.id, t]));
    let k = 0;
    for (const th of p.themes) {
      const def = defs.get(th.id); if (!def) continue;
      for (const sym of drillSymbolsFor(def)) {
        const t = bare(sym);
        if (!cands.has(`${m}:${t}`)) continue;   // theme membership alone does not open a name — it confirms one
        const e = themeRotationEvidence(th, t, m, today); if (e) { add(cands.get(`${m}:${t}`)!, e); k++; }
      }
    }
    return { v: true, asOf: p.generatedAt ?? p.asOf ?? null, count: k, staleAfterH: 24 };
  })));

  // ── watchlist marks ────────────────────────────────────────────────────────
  const watchSet = new Set<string>();
  await source(sources, 'watch', 'Watchlist', 10_000, async () => {
    const w = await getUserState('mc_watchlist_tickers').catch(() => null);
    const v = vaultValue(w?.value);
    const arr: any[] = Array.isArray(v) ? v : [];
    for (const it of arr) { const t = bare(typeof it === 'string' ? it : it?.ticker ?? it?.symbol); if (t) { watchSet.add(`IN:${t}`); watchSet.add(`US:${t}`); } }
    return { v: true, asOf: w?.updatedAt ?? null, count: arr.length };
  });

  // ── zzz1310 — capex ranking (Capex Tracker, PGEL-pattern score) ─────────────
  await Promise.all((['IN', 'US'] as Mkt[]).map((m) => source(sources, `capex-${m}`, `Capex Tracker ${m === 'IN' ? 'India' : 'USA'}`, 20_000, async () => {
    const { capexBoard } = await import('@/lib/capex/server');
    const b = await capexBoard(m, 180);
    let k = 0;
    for (const p of b.projects) { const e = capexEvidence(p as any, today); if (e) { add(cand(m, p.ticker, p.company), e); k++; } }
    return { v: true, asOf: b.lastRun?.at ?? b.generatedAt, count: k, note: `${b.projects.length} projects on file · history from ${b.history.oldest ?? '—'}` };
  })));

  // ── zzz1310 — Next PGEL score (Transformational Gainers board companies already on the list) ──
  await source(sources, 'next-pgel', 'Next PGEL score', 30_000, async () => {
    const { loadReviewed } = await import('@/lib/transformational/reviewed');
    const { buildBoard } = await import('@/lib/transformational/core');
    const { nextPgelForItems } = await import('@/lib/transformational/next-pgel-server');
    const board = buildBoard(await loadReviewed(52), today, 60);
    const items = board.items.filter((x) => cands.has(`${x.market}:${bare(x.ticker)}`));
    const pg = await nextPgelForItems(items);
    let k = 0;
    for (const [key, p] of Object.entries(pg)) { if (p.na) continue; const [m, t] = key.split(':'); const c = cands.get(`${m}:${bare(t)}`); const e = c && pgelEvidence(bare(t), { score: p.score, stage: p.stageLabel, known: p.known, total: 10 }, today); if (c && e) { add(c, e); k++; } }
    return { v: true, asOf: board.to, count: k, note: `${Object.keys(pg).length} board companies on the list read` };
  });

  // Company Lab forensic + anchored VWAP: forensic is worked out per company in Company Lab (not market-wide); the Earnings
  // VWAP comes in through the screener rows (a warning when price is below it since results).
  for (const s of SOURCES.filter((q) => q.kind === 'placeholder')) sources.push({ id: s.id, label: s.label, state: 'ok', asOf: null, note: s.what, count: null });

  // ── score + rank ───────────────────────────────────────────────────────────
  finalizeCandidates(x);
  const scored: Scored[] = [...cands.values()].filter((c) => c.evidence.length).map((c) => scoreCandidate(c, today));
  const prev = await kvGet<IntelPayload>(INTEL_KEY).catch(() => null);
  const rows = trimRows(toRows(scored, watchSet, prev?.ids ?? null, extraWarn));
  const counts: Record<string, number> = { candidates: scored.length, shown: rows.length };
  for (const r of rows) counts[r.list] = (counts[r.list] || 0) + 1;
  counts.failedSources = sources.filter((s) => s.state === 'failed').length;
  const out: IntelPayload = { v: INTEL_VERSION, changes: compareBuilds(rows,x.now.toISOString(),prev,sources), at: x.now.toISOString(), tookMs: Date.now() - x.t0, today, regimes: x.regimes, sources, rows, counts, ids: evidenceIds(scored), rsPast };
  await kvSet(INTEL_KEY, out, TTL_S).catch(() => undefined);
  return out;
}

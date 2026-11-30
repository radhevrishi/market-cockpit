// zzz1310c — CAPEX TRACKER server side: collect sightings from the app's existing feeds (no new scraper, no AI) and build the
// ranked board. Server-only.
//
// Why the Capex tab had no news: the page was an UPLOAD-ONLY engine (screener.in workbooks + transcripts dropped in by hand,
// kept in this browser). Nothing on the server ever looked for capex announcements for it, and the one filing classifier that
// knew the word (classifyFiling → CAPEX_ANNOUNCE) only fed the concall live feed, which drops everything that is not a concall
// document. This file is the missing collector + store + ranking.
import type { CapexEvent, ScoredProject, CompanyFacts } from './core';
import { groupProjects, scoreProject, rankProjects } from './core';
import type { CapexMarket } from './extract';
import { filingToEvent, newsToEvents, gainersToEvent, signalToEvent, radarToEvents, filingSignals, nameKey, type FilingLike } from './sources';
import { saveEvents, loadEvents, knownIds, historyInfo } from './store';

const BACKFILL_KEY = 'capex:v1:backfilled';
const LAST_RUN_KEY = 'capex:v1:last-run';
const SIDE_KEY = (m: CapexMarket) => `capex:v1:side:${m}`;   // order wins + equity raises seen in filings, per ticker
const RADAR_KEY = 'swr:transform-screener:swr:v11:90:1';
const PDF_READS_PER_RUN = 12;

type Side = Record<string, { o?: string[]; e?: string[] }>;
const isoDaysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function snapshotRows(m: CapexMarket): Promise<any[]> {
  try {
    const { getSnapshot } = await import('../screener/snapshot-cache');
    const s: any = await Promise.race([getSnapshot(m), new Promise((r) => setTimeout(() => r(null), 8_000))]);
    return Array.isArray(s?.rows) ? s.rows : [];
  } catch { return []; }
}
async function usdInrCrPerM(): Promise<number> {
  try { const { getUsdInr } = await import('../fx'); const r = await getUsdInr(); return r.usdInr / 10; } catch { return 9.6; }
}

export interface CollectReport {
  ok: boolean; days: number; saved: number; bySource: Record<string, number>; notes: string[]; at: string; history?: Record<string, { oldest: string | null; count: number }>;
}

/** Read every source once and save the capex sightings. `days` = the filing window (first run backfills 120 days). */
export async function collectCapex(opts: { days?: number; budgetMs?: number } = {}): Promise<CollectReport> {
  const t0 = Date.now();
  const budget = opts.budgetMs ?? 7 * 60_000;
  const left = () => budget - (Date.now() - t0);
  const notes: string[] = [];
  const bySource: Record<string, number> = {};
  const { kvGet, kvSet } = await import('../kv');
  const backfilled = !!(await kvGet(BACKFILL_KEY).catch(() => null));
  const days = Math.max(2, Math.min(180, opts.days ?? (backfilled ? 7 : 120)));
  const usdInr = await usdInrCrPerM();

  const [inRows, usRows] = await Promise.all([snapshotRows('IN'), snapshotRows('US')]);
  const inByName = new Map<string, string>(); const inSet = new Set<string>(); const usSet = new Set<string>();
  const nameIN = new Map<string, string>(); const nameUS = new Map<string, string>();
  for (const r of inRows) { const t = String(r.t || '').toUpperCase(); if (!t) continue; inSet.add(t); nameIN.set(t, r.n || t); const k = nameKey(r.n); if (k && !inByName.has(k)) inByName.set(k, t); }
  for (const r of usRows) { const t = String(r.t || '').toUpperCase(); if (!t) continue; usSet.add(t); nameUS.set(t, r.n || t); }
  if (!inRows.length) notes.push('India stock-screener snapshot not ready — BSE filings keep their scrip code');

  const events: CapexEvent[] = [];
  const push = (src: string, list: Array<CapexEvent | null>) => { const ok = list.filter((e): e is CapexEvent => !!e); events.push(...ok); bySource[src] = (bySource[src] || 0) + ok.length; };

  // 1 · NSE + BSE filings (the concall feed's windows: reused when stored, never overwritten by this job)
  const side: Side = ((await kvGet<Side>(SIDE_KEY('IN')).catch(() => null)) || {}) as Side;
  try {
    const { loadConcallWindow } = await import('../concall-feed');
    const { fetchNSEAnnouncements, fetchBSEAnnouncements } = await import('../nse-bse-feed');
    const store = { get: (k: string) => kvGet<any>(k), set: async () => { /* read-only: the live feed owns these keys */ } };
    const win = await loadConcallWindow(days, {
      store,
      fetchNSE: (f, t) => fetchNSEAnnouncements({ signal: AbortSignal.timeout(15_000), fromIso: f, toIso: t }),
      fetchBSE: (f, t) => fetchBSEAnnouncements({ signal: AbortSignal.timeout(15_000), fromIso: f, toIso: t, pages: Math.min(12, Math.max(2, Math.ceil(days / 15))) }),
    });
    notes.push(`filings ${win.from_iso} → ${win.to_iso}: ${win.filings.length} announcements · NSE ${win.nse} · BSE ${win.bse}${win.nse_reason ? ` (${win.nse_reason})` : ''}`);
    const bseToNse = (f: FilingLike) => inByName.get(nameKey(f.company_name)) || null;
    const cands: FilingLike[] = [];
    for (const f of win.filings as FilingLike[]) {
      const tk = f.exchange === 'NSE' ? f.symbol : (bseToNse(f) || f.symbol);
      const sig = filingSignals(f);
      const d = String(f.filing_datetime).slice(0, 10);
      if (sig.order || sig.equity) {
        const s = (side[tk] ||= {});
        if (sig.order) s.o = [...new Set([...(s.o || []), d])];
        if (sig.equity) s.e = [...new Set([...(s.e || []), d])];
      }
      const e = filingToEvent(f, bseToNse, null, usdInr);
      if (e) cands.push(f);
    }
    // the attached PDF is read (once per filing, no AI) when the exchange's own words give no amount
    const known = await knownIds(cands.map((f) => filingToEvent(f, bseToNse, null, usdInr)!.id));
    let reads = 0;
    const { extractFirstPdf } = await import('../pdf-text-extractor');
    for (const f of cands) {
      const base = filingToEvent(f, bseToNse, null, usdInr)!;
      let ev: CapexEvent | null = base;
      if (!known.has(base.id) && base.facts.amount == null && f.attachment_urls.length && reads < PDF_READS_PER_RUN && left() > 90_000) {
        reads++;
        const pdf = await Promise.race([extractFirstPdf(f.attachment_urls).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 30_000))]);
        if (pdf?.text) ev = filingToEvent(f, bseToNse, pdf.text, usdInr) || base;
      }
      push(f.exchange, [ev]);
    }
    if (reads) notes.push(`${reads} filing PDFs read for amounts`);
    if (!backfilled && win.nse === 'OK' && days >= 90) await kvSet(BACKFILL_KEY, { at: new Date().toISOString(), days }, 400 * 86_400).catch(() => undefined);
  } catch (e: any) { notes.push(`filings not read: ${String(e?.message || e).slice(0, 120)}`); }
  // keep order / equity dates 400 days
  const cut = isoDaysAgo(400);
  for (const k of Object.keys(side)) { const s = side[k]; s.o = (s.o || []).filter((d) => d >= cut); s.e = (s.e || []).filter((d) => d >= cut); if (!s.o.length && !s.e.length) delete side[k]; }
  await kvSet(SIDE_KEY('IN'), side, 420 * 86_400).catch(() => undefined);

  // 2 · news archive (both markets)
  if (left() > 30_000) {
    try {
      const { loadNews } = await import('../news/archive');
      const news = await loadNews(Math.max(days, backfilled ? 14 : 180));
      const marketOf = (t: string, region: string | null): CapexMarket | null => {
        const T = t.toUpperCase(); const r = String(region || '').toUpperCase();
        if (r === 'IN' || r === 'INDIA') return 'IN';
        if (r === 'US' || r === 'USA') return 'US';
        if (inSet.has(T) && !usSet.has(T)) return 'IN';
        if (usSet.has(T) && !inSet.has(T)) return 'US';
        return null;
      };
      const nameOf = (m: CapexMarket, t: string) => (m === 'IN' ? nameIN : nameUS).get(t.toUpperCase()) || null;
      push('NEWS', news.flatMap((n) => newsToEvents(n, marketOf, nameOf, usdInr)));
    } catch (e: any) { notes.push(`news not read: ${String(e?.message || e).slice(0, 120)}`); }
  }

  // 3 · Transformational Gainers CAPACITY events (both markets)
  try {
    const { loadItems } = await import('../transformational/store');
    push('GAINERS', (await loadItems(Math.max(days, backfilled ? 14 : 90))).map((x) => gainersToEvent(x, usdInr)));
  } catch (e: any) { notes.push(`gainers events not read: ${String(e?.message || e).slice(0, 120)}`); }

  // 4 · Signals (intelligence compute) Capex/Expansion
  try {
    const sig: any = await kvGet('intelligence:signals');
    const all = [...(sig?.signals || []), ...(sig?.notable || []), ...(sig?.observations || []), ...(sig?.top3 || [])];
    push('SIGNALS', all.map((s) => signalToEvent(s, usdInr)));
  } catch (e: any) { notes.push(`signals not read: ${String(e?.message || e).slice(0, 120)}`); }

  // 5 · Transformation Radar management sentences about capacity
  try {
    const env: any = await kvGet(RADAR_KEY);
    const entries: any[] = env?.value?.payload?.entries || [];
    push('CONCALL', entries.flatMap((r) => radarToEvents(r, usdInr)));
    if (!entries.length) notes.push('Transformation Radar scan not in the store yet');
  } catch (e: any) { notes.push(`radar not read: ${String(e?.message || e).slice(0, 120)}`); }

  // one id once (a run can meet the same filing twice)
  const uniq = [...new Map(events.map((e) => [e.id, e])).values()];
  const saved = await saveEvents(uniq);
  const report: CollectReport = { ok: true, days, saved, bySource, notes, at: new Date().toISOString() };
  report.history = { IN: await historyInfo('IN'), US: await historyInfo('US') };
  await kvSet(LAST_RUN_KEY, report, 30 * 86_400).catch(() => undefined);
  BOARD_MEMO.clear();
  return report;
}

// ── the board ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const BOARD_MEMO = new Map<string, { at: number; v: any }>();
const MEMO_MS = 5 * 60_000;

async function indiaFundamentals(tickers: string[]): Promise<Map<string, any>> {
  const out = new Map<string, any>();
  if (!tickers.length) return out;
  try {
    const { dbQuery } = await import('../db');
    const rows = await dbQuery<{ ticker: string; payload: any }>(`SELECT ticker, payload FROM screener_store WHERE market = 'IN' AND kind = 'fund' AND split_part(ticker, ':', 1) = ANY($1::text[])`, [tickers]);
    for (const r of rows) if (r.payload?.raw) out.set(String(r.ticker).toUpperCase().split(':')[0], r.payload.raw);
  } catch { /* no fixed-asset history: those factors say "not known" */ }
  return out;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

async function companyFacts(market: CapexMarket, tickers: string[]): Promise<Map<string, CompanyFacts>> {
  const rows = await snapshotRows(market);
  const byT = new Map<string, any>(rows.map((r) => [String(r.t || '').toUpperCase(), r]));
  const { rsRanks } = await import('../screener/rs-rank');
  const rs = rsRanks(rows);
  const raws = market === 'IN' ? await indiaFundamentals(tickers) : new Map<string, any>();
  const { screenerInColumns } = await import('../screener/screenerin-columns');
  const { kvGet } = await import('../kv');
  const side = ((await kvGet<Side>(SIDE_KEY('IN')).catch(() => null)) || {}) as Side;
  // order / customer events from the gainers board (both markets)
  const orders = new Map<string, number>();
  try {
    const { loadItems } = await import('../transformational/store');
    for (const x of await loadItems(180, market)) if (x.kind === 'ORDERS') orders.set(x.ticker.toUpperCase(), (orders.get(x.ticker.toUpperCase()) || 0) + 1);
  } catch { /* none */ }
  const since6m = isoDaysAgo(183), since12m = isoDaysAgo(365);
  const out = new Map<string, CompanyFacts>();
  for (const t of tickers) {
    const r = byT.get(t);
    const f: CompanyFacts = {};
    if (r) {
      f.mcap = fin(r.mc) ? r.mc : null;
      f.sales = fin(r.mc) && fin(r.ps) && r.ps > 0 ? r.mc / r.ps : null;
      f.de = fin(r.de) ? r.de : fin(r.deFY) ? r.deFY : null;
      f.p3m = fin(r.perf3M) ? r.perf3M : null; f.p1y = fin(r.perf1Y) ? r.perf1Y : null;
      f.rs = fin(r.rsR) ? r.rsR : rs.get(t) ?? null;
      f.sector = r.tvSec || r.sec || null; f.industry = r.ind || null;
      if (market === 'US' && fin(r.niFY) && fin(r.roeFY) && r.roeFY > 0 && r.niFY > 0) f.netWorth = r.niFY / (r.roeFY / 100);
      const raw = raws.get(t);
      if (raw) {
        try {
          const c: any = screenerInColumns(raw, r, null);
          f.netBlock = fin(c['Net block']) ? c['Net block'] : null;
          f.netBlock3y = fin(c['Net block 3Years back']) ? c['Net block 3Years back'] : null;
          f.cwip = fin(c['Capital work in progress']) ? c['Capital work in progress'] : null;
          f.salesCagr3y = fin(c['Sales growth 3Years']) ? c['Sales growth 3Years'] : null;
          const bv = c['Book value'], px = c['Current Price'];
          if (fin(bv) && fin(px) && px > 0 && fin(r.mc)) f.netWorth = bv * (r.mc / px);
        } catch { /* figures stay unknown */ }
      }
    }
    const s = side[t];
    f.orderEvents = (orders.get(t) || 0) + (market === 'IN' ? (s?.o || []).filter((d) => d >= since6m).length : 0);
    f.equityRaise = market === 'IN' ? (s?.e || []).some((d) => d >= since12m) : false;
    out.set(t, f);
  }
  return out;
}

export interface CapexBoard {
  ok: boolean; market: CapexMarket; days: number; generatedAt: string;
  projects: ScoredProject[];
  events: number;
  history: { oldest: string | null; count: number };
  lastRun: CollectReport | null;
  sectors: string[];
}

/** The ranked board of one market: every project seen in the last `days` (default 365). */
export async function capexBoard(market: CapexMarket, days = 365): Promise<CapexBoard> {
  const key = `${market}:${days}`;
  const hit = BOARD_MEMO.get(key);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.v;
  const events = await loadEvents(market, days);
  const projects = groupProjects(events);
  const tickers = [...new Set(projects.map((p) => p.ticker))];
  const facts = await companyFacts(market, tickers);
  const scored = rankProjects(projects.map((p) => scoreProject(p, facts.get(p.ticker) || {})));
  const { kvGet } = await import('../kv');
  const v: CapexBoard = {
    ok: true, market, days, generatedAt: new Date().toISOString(),
    projects: scored.map((p) => ({ ...p, events: p.events.slice(0, 12) })),
    events: events.length,
    history: await historyInfo(market),
    lastRun: (await kvGet<CollectReport>(LAST_RUN_KEY).catch(() => null)) || null,
    sectors: [...new Set(scored.map((p) => p.facts.sector).filter((s): s is string => !!s))].sort(),
  };
  BOARD_MEMO.set(key, { at: Date.now(), v });
  return v;
}

/** One company's capex journey: every project and sighting on file, oldest project first. */
export async function capexJourney(market: CapexMarket, ticker: string): Promise<{ ok: boolean; ticker: string; projects: ScoredProject[] }> {
  const t = ticker.toUpperCase();
  const events = await loadEvents(market, 3650, t);
  const facts = await companyFacts(market, [t]);
  const projects = groupProjects(events).map((p) => scoreProject(p, facts.get(t) || {})).sort((a, b) => a.firstDate.localeCompare(b.firstDate));
  return { ok: true, ticker: t, projects };
}

// zzz1443 — server part of lib/list-record: which names are on each list today, and the prices afterwards. Runs in a nightly job.
import { addDay, LR_HORIZONS, lrKey, moveFromNextOpen, type LrMarket, type LrRow, type LrStore } from './list-record';
import { mbTopOf, type MbTop } from './command-center/control';
import { TRACK_INDEX } from './transformational/track';
import { ROUND_TRIP_COST } from './screener/strong-history';

type Get = (path: string) => Promise<any | null>;
const LARGE: Record<LrMarket, number> = { IN: 30_000, US: 10_000 };   // ₹ crore / $ million
const nap = () => new Promise<void>((r) => setImmediate(r));

/** zzz1446 — the grade of EVERY company on the Multibagger list, for the company page. Same calculation as the page and the list record. */
export interface MbGrades { at: string; by: Record<string, [grade: string, score: number | null]>; /** zzz1477: small and mid caps, best first */ top?: MbTop }
export const mbGradesKey = (m: LrMarket) => `mb-grades:v1:${m}`;
async function keepGrades(m: LrMarket, ranked: ReadonlyArray<{ symbol: string; grade: string; score?: number }>): Promise<MbGrades> {
  const g: MbGrades = { at: new Date().toISOString(), by: {}, top: mbTopOf(ranked, m) };
  for (const r of ranked) g.by[r.symbol.toUpperCase()] = [r.grade, typeof r.score === 'number' ? r.score : null];
  if (ranked.length) { const { kvSet } = await import('./kv'); await kvSet(mbGradesKey(m), g, 10 * 86_400).catch(() => undefined); }
  return g;
}
const gradesRun = new Map<LrMarket, Promise<MbGrades>>();
/** For the first day only (the nightly job keeps the grades afterwards). One calculation at a time per market. */
export function buildMbGrades(m: LrMarket): Promise<MbGrades> {
  const running = gradesRun.get(m); if (running) return running;
  const p = rankedNow(m).then((r) => keepGrades(m, r)).finally(() => gradesRun.delete(m));
  gradesRun.set(m, p); return p;
}

async function rankedNow(m: LrMarket): Promise<Array<{ symbol: string; grade: string; score?: number }>> {
  const XLSX = await import('xlsx');
  const { SYNC_ROUTING } = await import('./screener-data-loader');
  const { buildTvFile } = await import('./screener/tv-replacement-server');
  const records = (csv: string) => { const wb = XLSX.read(csv, { type: 'string' }); return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '' }); };
  const by = new Map<string, any>();
  if (m === 'US') {
    const { parseUSARow } = await import('../app/(dashboard)/multibagger/usa-parse');
    const { scoreUSARow, applyUSARanking } = await import('./multibagger-usa-scoring');
    for (const f of SYNC_ROUTING.multibaggerUsa) {
      const x = await buildTvFile(f); if (!x?.text || x.source !== 'own-screener') continue;
      for (const r of records(x.text)) { const p = parseUSARow(r); if (p && !by.has(p.symbol)) by.set(p.symbol, p); }
      await nap();
    }
    return applyUSARanking([...by.values()].map((p) => scoreUSARow(p)));
  }
  const { buildColMap, rawRowToExcelRow } = await import('../app/(dashboard)/multibagger/column-map');
  const { scoreExcelRow, applyForcedRanking } = await import('./multibagger-india-scoring');
  const { buildScreenerInFiles } = await import('./screener/screenerin-server');
  const built = (await buildScreenerInFiles()).built, csvs: string[] = [];
  for (const f of SYNC_ROUTING.multibaggerIndia) { const b = built.get(f.replace(/\.csv$/, '')); if (b?.csv) csvs.push(b.csv); }
  for (const f of SYNC_ROUTING.multibaggerIndiaTV) { const x = await buildTvFile(f); if (x?.text && x.source === 'own-screener') csvs.push(x.text); }
  for (const c of csvs) {
    const rs = records(c); if (!rs.length) continue;
    const map = buildColMap(rs[0]);
    for (const r of rs) { const p = rawRowToExcelRow(r, map); if (p && !by.has(p.symbol)) by.set(p.symbol, p); }
    await nap();
  }
  return applyForcedRanking([...by.values()].map((p) => scoreExcelRow(p)));
}

async function multibagger(m: LrMarket, mc: Map<string, number>): Promise<Record<string, string[]>> {
  const ranked = await rankedNow(m);
  await keepGrades(m, ranked);
  const small = ranked.filter((r) => { const v = mc.get(r.symbol.toUpperCase()); return v != null && v <= LARGE[m]; });
  return { 'mb:top': small.filter((r) => r.grade === 'A+' || r.grade === 'A').map((r) => r.symbol), 'mb:low': small.filter((r) => r.grade === 'D').map((r) => r.symbol) };
}

/** Names on every list now. A source that fails is left out and named; it is never stored as an empty list. */
export async function listsNow(m: LrMarket, get: Get): Promise<{ lists: Record<string, string[]>; failed: string[] }> {
  const lists: Record<string, string[]> = {}, failed: string[] = [];
  const { getSnapshot } = await import('./screener/snapshot-cache');
  const snap = await getSnapshot(m).catch(() => null);
  const rows: any[] = snap?.rows || [];
  if (!rows.length) return { lists, failed: ['stock screener data'] };
  const mc = new Map<string, number>();
  for (const r of rows) if (typeof r.mc === 'number') mc.set(String(r.t).toUpperCase(), r.mc);
  const small = (t: string) => { const v = mc.get(t.toUpperCase()); return v != null && v <= LARGE[m]; };
  const part = async (name: string, f: () => Promise<Record<string, string[]>>) => { try { Object.assign(lists, await f()); } catch (e: any) { failed.push(`${name}: ${String(e?.message || e).slice(0, 80)}`); } await nap(); };

  await part('J-Curve', async () => {
    const { runScreen } = await import('./screener/filters');
    const { screenById } = await import('./screener/tv-replacement');
    const { trendScreenId } = await import('./screener/fresh-trends');
    const { J_CURVE_ID } = await import('./screener/j-curve');
    const s = screenById(trendScreenId(J_CURVE_ID, m)); if (!s) throw new Error('screen not found');
    return { jcurve: runScreen(rows, s.filters, new Date()).map((r: any) => String(r.t)).filter(small) };
  });
  await part('AI Screeners', async () => {
    const { getAiScreeners } = await import('./ai-screeners/server');
    const a = await getAiScreeners(m, true), out: Record<string, string[]> = {};
    if (!a.universe) throw new Error('nothing scored');
    for (const [id, l] of Object.entries(a.lists)) out[`ai:${id}`] = l.filter((r) => r.res[id as keyof typeof a.lists].pass).map((r) => r.t);
    out['ai:CV'] = a.convergence.map((r) => r.t);
    return out;
  });
  await part('Multibagger', () => multibagger(m, mc));
  await part('Inflection', async () => {
    const { inflectionRadar } = await import('./inflection/server');
    const d = await inflectionRadar(false, m);
    return { infl: d.industries.filter((i) => i.top >= 70).flatMap((i) => i.companies.filter((c) => !c.large && !c.rewarded && c.inUniverse).map((c) => c.ticker)).filter(small) };
  });
  if (m === 'IN') await part('Warrants', async () => {
    const j = await get('/api/v1/concall-intel/warrant-feed?days=180&threshold=0');
    if (!Array.isArray(j?.filings)) throw new Error('feed not read');
    const { buildWarrantRegister } = await import('./warrant-register');
    const w = buildWarrantRegister(j.filings);
    return { 'wr:good': w.filter((x) => x.verdict === 'STRONG' || x.verdict === 'GOOD').map((x) => x.symbol).filter(small), 'wr:risk': w.filter((x) => x.verdict === 'RISK').map((x) => x.symbol).filter(small) };
  });
  await part('Multibagger Bets', async () => {
    const b = await (await import('./bets-server')).readBets(m), { lastCompletedSession } = await import('./exchange-calendar');
    if (!b || b.session !== lastCompletedSession(m, new Date())) throw new Error('not built for this session yet');
    const list = b.bets, of = (f: (x: (typeof list)[number]) => boolean) => list.filter(f).map((x) => x.t);
    return { 'bet:buy': of((x) => x.g === 'buy' || x.g === 'proof'), 'bet:watch': of((x) => x.co === 'pass'), 'bet:ignore': of((x) => x.g === 'ignore') };
  });
  await part('Action list', async () => {
    const a = await (await import('./action-list-server')).getActionList({ fresh: true });
    // an incomplete list is not a record of what the rules said
    const gap = a.failed.filter((f) => !f.startsWith('sell rule of') || a.checked < a.holdings * 0.9); if (gap.length) throw new Error(`not read: ${gap.map((f) => f.replace(/\d+/g, 'some')).join(', ')}`);
    const of = (x: readonly string[]) => [...a.rows, ...a.watch].filter((r) => r.m === m && !r.old && x.includes(r.act)).map((r) => r.t);
    return { 'act:buy': of(['BUY', 'ADD']), 'act:sell': of(['SELL', 'TRIM']) };
  });
  return { lists, failed };
}

/** Nightly: store today's names once a session, then fill the results that are finished. */
export async function runListRecord(m: LrMarket, get: Get, deadline: number, now = new Date()): Promise<{ day: string; added: number; filled: number; open: number; failed: string[] }> {
  const [{ kvGet, kvSet }, { getDailySeries }, { lastCompletedSession }] = await Promise.all([import('./kv'), import('./chart-data'), import('./exchange-calendar')]);
  const day = lastCompletedSession(m, now);
  const old = await kvGet<LrStore>(lrKey(m));
  const s: LrStore = { market: m, at: old?.at || '', lastDay: old?.lastDay ?? null, lists: { ...(old?.lists || {}) } };
  let added = 0, failed: string[] = [];
  if (s.lastDay !== day) {
    const x = await listsNow(m, get); failed = x.failed;
    for (const [id, names] of Object.entries(x.lists)) { const before = s.lists[id]?.length || 0; s.lists[id] = addDay(s.lists[id] || [], names, day); added += Math.max(0, s.lists[id].length - before); }
    // a source that failed keeps the day open: the retry adds only what is missing (a name counts once in 60 days)
    if (Object.keys(x.lists).length) { if (!failed.length) s.lastDay = day; s.at = now.toISOString(); await kvSet(lrKey(m), s, 800 * 86_400); }
  }
  const bench = (await getDailySeries(m, TRACK_INDEX[m].ticker, '2y').catch(() => null))?.bars;
  if (!bench?.length) return { day, added, filled: 0, open: 0, failed: [...failed, 'index prices'] };
  const due = new Map<string, LrRow[]>();
  for (const l of Object.values(s.lists)) for (const r of l) if (r.r.some((v, k) => v == null && moveFromNextOpen(bench, r.d, LR_HORIZONS[k], day) != null)) due.set(r.t, [...(due.get(r.t) || []), r]);
  const names = [...due.keys()]; let i = 0, filled = 0;
  const work = async () => {
    while (i < names.length && Date.now() < deadline) {
      const t = names[i++], bars = (await getDailySeries(m, t, '2y').catch(() => null))?.bars;
      if (!bars?.length) continue;
      for (const r of due.get(t)!) LR_HORIZONS.forEach((n, k) => {
        if (r.r[k] != null) return;
        const a = moveFromNextOpen(bars, r.d, n, day), b = moveFromNextOpen(bench, r.d, n, day);
        if (a != null && b != null) { r.r[k] = Math.round((a - b - ROUND_TRIP_COST[m]) * 10) / 10; filled++; }
      });
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  if (filled) { s.at = now.toISOString(); await kvSet(lrKey(m), s, 800 * 86_400); }
  return { day, added, filled, open: Math.max(0, names.length - i), failed };
}

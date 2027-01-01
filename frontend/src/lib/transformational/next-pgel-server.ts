// zzz1310b — the data behind the Next PGEL score, looked up once per board call: the stock-screener snapshot (both markets),
// India's stored screener.in pages (one query for every India company on the board — no live screener.in request) and
// guidance raises / cuts from the guidance archive (one query). Each lookup has its own time limit; a missing source leaves
// those tests NOT KNOWN. No AI. Server-only.
import { companyChanges, holdingChanges, ratingChange, type CompanyChanges, type CreditChange } from './company-changes';
import type { TgItem, TgMarket } from './core';
import { pgelForBoard, pgelInputFrom, promHistoryFromInRaw, yearsFromInRaw, type NextPgel, type PgelInput, type PgelSnap, type PgelYear } from './next-pgel';
import { nextCupidOf, quartersFromInRaw, type CupidCapex, type CupidGuide, type CupidQuarter, type NextCupid } from './next-cupid';

const race = <T,>(p: Promise<T>, ms: number, fb: T): Promise<T> => Promise.race([p.catch(() => fb), new Promise<T>((r) => setTimeout(() => r(fb), ms))]);
const SNAP_KEYS: Array<keyof PgelSnap> = ['ps', 'pe', 'de', 'revAYoY', 'revTTMYoY', 'revQYoY', 'epsTTMYoY', 'epsQYoY', 'opmTTM', 'opmFY', 'roceFY', 'roceP', 'fcfmTTM', 'fcfPsG', 'debtEbitdaA', 'netDebt', 'cash', 'bb', 'prom', 'perf3M', 'perf1Y', 'ebitdaTTMYoY', 'nmTTM'];

async function snapRows(m: TgMarket): Promise<Map<string, PgelSnap>> {
  const out = new Map<string, PgelSnap>();
  try {
    const { getSnapshot } = await import('../screener/snapshot-cache');
    const snap: any = await race(getSnapshot(m), 4_000, null);
    for (const r of (snap?.rows || [])) {
      if (!r?.t) continue;
      const s: PgelSnap = {};
      for (const k of SNAP_KEYS) { const v = r[k]; if (typeof v === 'number' && Number.isFinite(v)) (s as any)[k] = v; }
      if (typeof r.q === 'string') (s as any).q = r.q;   // zzz1341 — the quarter the figures describe (score history)
      for (const k of ['mc', 'n', 'ind', 'perf3M', 'rs', 'adv', 'advV', 'px'] as const) if (r[k] != null && (s as any)[k] == null) (s as any)[k] = r[k];
      out.set(String(r.t).toUpperCase(), s);
    }
  } catch { /* tests that need figures stay not known */ }
  return out;
}

async function indiaPages(tickers: string[]): Promise<Map<string, { years: PgelYear[]; prom: number[]; quarters: CupidQuarter[]; holdings:CompanyChanges['holdings'] }>> {
  const out = new Map<string, { years: PgelYear[]; prom: number[]; quarters: CupidQuarter[]; holdings:CompanyChanges['holdings'] }>();
  if (!tickers.length) return out;
  try {
    const { dbAvailable, dbQuery } = await import('../db');
    if (!dbAvailable()) return out;
    const rows = await race(dbQuery<{ ticker: string; payload: any }>(`SELECT ticker, payload FROM screener_store WHERE market = 'IN' AND kind = 'fund' AND ticker = ANY($1)`, [tickers]), tickers.length > 1500 ? 30_000 : 6_000, [] as Array<{ ticker: string; payload: any }>);
    for (const r of rows) { const raw = r?.payload?.raw; if (raw) out.set(String(r.ticker).toUpperCase(), { years: yearsFromInRaw(raw), prom: promHistoryFromInRaw(raw), quarters: quartersFromInRaw(raw), holdings:holdingChanges(raw.shpQ) }); }
  } catch { /* figures not known */ }
  return out;
}

async function guidance(tickers: string[]): Promise<Map<string, { raised: string | null; cut: string | null }>> {
  const out = new Map<string, { raised: string | null; cut: string | null }>();
  if (!tickers.length) return out;
  try {
    const { dbAvailable, dbQuery } = await import('../db');
    if (!dbAvailable()) return out;
    const rows = await race(dbQuery<{ market: string; ticker: string; event_type: string; d: string | null }>(
      `SELECT market, ticker, event_type, COALESCE(event_date, last_seen::date)::text AS d FROM intel_event
        WHERE ticker = ANY($1) AND event_type IN ('GUIDANCE_FORMAL_UPGRADE','GUIDANCE_DOWNGRADE') AND status = 'CARD'
          AND COALESCE(event_date, last_seen::date) >= (current_date - 180)`, [tickers]), 5_000, [] as any[]);
    for (const r of rows) {
      const k = `${String(r.market).toUpperCase() === 'US' ? 'US' : 'IN'}:${String(r.ticker).toUpperCase()}`;
      const g = out.get(k) || { raised: null, cut: null };
      const d = r.d ? String(r.d).slice(0, 10) : null;
      if (r.event_type === 'GUIDANCE_DOWNGRADE') { if (d && (!g.cut || d > g.cut)) g.cut = d; } else if (d && (!g.raised || d > g.raised)) g.raised = d;
      out.set(k, g);
    }
  } catch { /* not known */ }
  return out;
}

// zzz1341 — the extra data the Next Cupid read uses: guidance points (growth-guidance ledger), capex-news sightings and other
// official headlines (guidance cards), each with its own time limit.
async function guidesFor(m: TgMarket, tickers: string[]): Promise<Map<string, CupidGuide[]>> {
  const out = new Map<string, CupidGuide[]>();
  if (!tickers.length) return out;
  try {
    const { readGgLedgers } = await import('../growth-guidance-ledger');
    const since = new Date(Date.now() - 550 * 86_400_000).toISOString().slice(0, 10);
    for (let i = 0; i < tickers.length; i += 300) {
      const got = await race(readGgLedgers(tickers.slice(i, i + 300), m), 8_000, new Map());
      for (const [t, es] of got as Map<string, any[]>) out.set(t, es.filter((e) => String(e?.date || '') >= since).map((e) => ({ date: String(e.date).slice(0, 10), metric: String(e.metric || ''), period: String(e.period || ''), low: e.low ?? null, high: e.high ?? null, absLow: e.absLow ?? null, revision: e.revision ?? null, outcome: e.outcome ?? null, withdrawn: !!e.withdrawn, statement: e.statement || '', url:e.sourceUrl })));
    }
  } catch { /* not known */ }
  return out;
}
async function capexFor(m: TgMarket, tickers: Set<string>): Promise<Map<string, CupidCapex[]>> {
  const out = new Map<string, CupidCapex[]>();
  try {
    const { loadEvents } = await import('../capex/store');
    const evs = await race(loadEvents(m, 550), 8_000, [] as any[]);
    for (const e of evs) {
      const t = String(e?.ticker || '').toUpperCase(); if (!tickers.has(t)) continue;
      const list = out.get(t) || []; if (list.length >= 12) continue;
      list.push({ date: e.date, url:e.url, headline: String(e.headline || ''), text: String(e.text || '').slice(0, 500), capRatio: e.facts?.planned ? null : (e.facts?.capRatio ?? null), stage: e.facts?.stage ?? null });
      out.set(t, list);
    }
  } catch { /* not known */ }
  return out;
}
async function officialHeadlines(tickers: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!tickers.length) return out;
  try {
    const { dbAvailable, dbQuery } = await import('../db');
    if (!dbAvailable()) return out;
    const rows = await race(dbQuery<{ market: string; ticker: string; headline: string | null }>(
      `SELECT market, ticker, headline FROM intel_event WHERE ticker = ANY($1) AND status = 'CARD' AND headline IS NOT NULL
         AND COALESCE(event_date, last_seen::date) >= (current_date - 365) ORDER BY COALESCE(event_date, last_seen::date) DESC LIMIT 20000`, [tickers]), 8_000, [] as any[]);
    for (const r of rows) { const k = `${String(r.market).toUpperCase() === 'US' ? 'US' : 'IN'}:${String(r.ticker).toUpperCase()}`; const a = out.get(k) || []; if (a.length < 15) a.push(String(r.headline)); out.set(k, a); }
  } catch { /* not known */ }
  return out;
}

// zzz1341c — India filing text for every company (not only those on the board): the filing archive (each NSE announcement's
// subject + the exchange's summary line, 365 days) and the Transformation Radar's management lines (concall transcripts /
// presentations). Without these the text traits (exports, orders, new engine, approvals, distribution) were blind for 9 in 10.
const ORDER_FILING_RE = /bagging\s*\/\s*receiving|receiving\s+of\s+orders|receipt\s+of\s+orders?|letter\s+of\s+(?:award|intent)|\bwork\s+orders?|\borders?\s+(?:received|win|worth|from|for)|bagged|awarded/i;
async function filingTexts(tickers: string[]): Promise<Map<string, { texts: string[]; orders: number; rating?:CreditChange }>> {
  const out = new Map<string, { texts: string[]; orders: number; rating?:CreditChange }>();
  if (!tickers.length) return out;
  try {
    const { dbAvailable, dbQuery } = await import('../db');
    if (!dbAvailable()) return out;
    const rows = await race(dbQuery<{ symbol: string; title: string | null; text: string | null; kind: string | null; day:string; url:string|null }>(
      `SELECT symbol, title, text, kind, d::text AS day, url FROM filing_archive WHERE market = 'IN' AND symbol = ANY($1) AND d >= (current_date - 365) AND d <= current_date AND importance >= 1 ORDER BY at DESC LIMIT 60000`, [tickers]), 12_000, [] as any[]);
    for (const r of rows) {
      const t = String(r.symbol).toUpperCase();
      const o = out.get(t) || { texts: [] as string[], orders: 0, rating:undefined };
      const line = [r.title, r.text].filter(Boolean).join(': ').replace(/\s+/g, ' ').trim();
      if (!line) continue;
      if (!o.rating && /rating/i.test(line)) o.rating=ratingChange(r.day,line,r.url)??undefined;
      if (ORDER_FILING_RE.test(line)) o.orders++;
      if (o.texts.length < 30) o.texts.push(line.slice(0, 320));
      out.set(t, o);
    }
  } catch { /* not known */ }
  return out;
}
// zzz1351 — the US scan had no filing text at all (Next Cupid read only figures for US companies). Source: each company's own
// SEC 8-K press releases (Item 2.02 results / 7.01 / 8.01, the EX-99.1 exhibit), last ~200 days, newest 3. A filing's useful
// sentences are kept in KV for 120 days (a filing never changes), the company's filing list for a day, so a nightly scan fetches
// only what is new; each run has a time budget and fills the rest on later nights. SEC requests go through the shared helpers
// (same client name, pacing and retries as the rest of the app).
const US_TEXT_RE = /\b(?:guid(?:ance|e)|outlook|expects?|raised?|record|backlog|orders?|bookings?|contract|award|capacity|expan(?:d|sion)|new (?:facility|plant|product|segment|market)|launch|international|export|customers?|demand|grew|growth|increased?)\b/i;
export function usPressLines(text: string, cap = 30): string[] {
  const out: string[] = [];
  const sentences = String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z“"(])/);
  for (const sn of sentences) {
    const t = sn.trim();
    if (t.length < 40 || t.length > 600) continue;
    if (/forward[- ]looking statements?|safe harbou?r|risks? and uncertainties|non-gaap|reconciliation/i.test(t)) continue;
    if (!US_TEXT_RE.test(t)) continue;
    out.push(t.slice(0, 320));
    if (out.length >= cap) break;
  }
  return out;
}
const US_8K_ITEMS = /\b(?:2\.02|7\.01|8\.01)\b/;
let usTextDeadline = 0;
async function usFilingTexts(tickers: string[], budgetMs = 4 * 60_000): Promise<Map<string, { texts: string[]; orders: number }>> {
  const out = new Map<string, { texts: string[]; orders: number }>();
  if (!tickers.length) return out;
  try {
    const [{ fetchEdgarResearch, fetchEdgarText }, { kvGet, kvSet }, { createHash }] = await Promise.all([import('../ai-gainers/edgar-research'), import('../kv'), import('crypto')]);
    if (!usTextDeadline || Date.now() > usTextDeadline + 30 * 60_000) usTextDeadline = Date.now() + budgetMs;   // one budget per scan run
    const h = (u: string) => createHash('sha1').update(u).digest('hex').slice(0, 20);
    let i = 0;
    const worker = async () => {
      while (i < tickers.length) {
        const t = tickers[i++];
        const listKey = `cupid-us-8k:list:v1:${t}`;
        let urls = await race(kvGet<string[]>(listKey), 3_000, null);
        if (!urls) {
          if (Date.now() > usTextDeadline) continue;
          const r = await race(fetchEdgarResearch(t, 200, new Date(), { timeoutMs: 10_000 }), 25_000, null as any);
          if (!r || r.failure) continue;
          urls = (r.recentFilings || []).filter((f: any) => /^8-K/.test(String(f.form)) && (f.items || []).some((x: string) => US_8K_ITEMS.test(String(x)))).slice(0, 3).map((f: any) => String(f.url));
          kvSet(listKey, urls, 86_400).catch(() => null);
        }
        const o = { texts: [] as string[], orders: 0 };
        for (const u of urls || []) {
          const key = `cupid-us-8k:doc:v1:${h(u)}`;
          let lines = await race(kvGet<string[]>(key), 3_000, null);
          if (!lines) {
            if (Date.now() > usTextDeadline) continue;
            const text = await race(fetchEdgarText(u, 12_000), 25_000, '');
            if (!text) continue;
            lines = usPressLines(text);
            kvSet(key, lines, 120 * 86_400).catch(() => null);
          }
          for (const l of lines) { if (o.texts.length < 30) o.texts.push(l); if (ORDER_FILING_RE.test(l)) o.orders++; }
        }
        if (o.texts.length) out.set(t, o);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  } catch { /* not known */ }
  return out;
}
/** the 8-K sentences already in our store (the nightly Next Cupid scan fetches them) */
async function usStoredTexts(tickers: string[]): Promise<Map<string, { texts: string[]; orders: number }>> {
  const out = new Map<string, { texts: string[]; orders: number }>();
  try {
    const [{ kvMGet }, { createHash }] = await Promise.all([import('../kv'), import('crypto')]);
    const h = (u: string) => createHash('sha1').update(u).digest('hex').slice(0, 20);
    for (let i = 0; i < tickers.length; i += 300) {
      const part = tickers.slice(i, i + 300);
      const lists = await race(kvMGet<string[]>(part.map((t) => `cupid-us-8k:list:v1:${t}`)), 15_000, [] as Array<string[] | null>);
      const want = part.flatMap((t, k) => (lists[k] ?? []).map((u) => ({ t, u })));
      if (!want.length) continue;
      const docs = await race(kvMGet<string[]>(want.map((x) => `cupid-us-8k:doc:v1:${h(x.u)}`)), 20_000, [] as Array<string[] | null>);
      want.forEach((x, k) => {
        const o = out.get(x.t) || { texts: [], orders: 0 };
        for (const l of docs[k] ?? []) { if (o.texts.length < 40) o.texts.push(l); if (ORDER_FILING_RE.test(l)) o.orders++; }
        if (o.texts.length) out.set(x.t, o);
      });
    }
  } catch { /* not known */ }
  return out;
}
let radarMemo: { at: number; v: Map<string, string[]> } | null = null;
async function radarLines(): Promise<Map<string, string[]>> {
  if (radarMemo && Date.now() - radarMemo.at < 30 * 60_000) return radarMemo.v;
  const out = new Map<string, string[]>();
  try {
    const { kvGet } = await import('../kv');
    for (const key of ['swr:transform-screener:swr:v11:90:1', 'swr:transform-screener:swr:v10:90:1']) {
      const env: any = await race(kvGet(key), 8_000, null);
      const entries: any[] = env?.value?.payload?.entries || [];
      if (!entries.length) continue;
      for (const r of entries) {
        const t = String(r?.symbol || '').toUpperCase(); if (!t) continue;
        const a = out.get(t) || [];
        for (const l of [r.evidence_quote, ...(Array.isArray(r.change_lines) ? r.change_lines : [])]) if (typeof l === 'string' && l.length > 20 && a.length < 16) a.push(l.replace(/\s+/g, ' ').trim().slice(0, 320));
        out.set(t, a);
      }
      break;
    }
  } catch { /* not known */ }
  radarMemo = { at: Date.now(), v: out };
  return out;
}

export interface PatternReads { changes?: Record<string,CompanyChanges>; pgel: Record<string, NextPgel>; cupid: Record<string, NextCupid>; hist: Record<string, PatternHist> }
export interface PatternPoint { q: string; s: number; at: string }
export interface PatternHist { p: PatternPoint[]; c: PatternPoint[] }

/** Next PGEL and Next Cupid for every company in `items` (key `${market}:${ticker}`), plus each company's score after every
 *  reported quarter. Never throws. */
export async function patternReadsForItems(items: TgItem[]): Promise<PatternReads> {
  const empty: PatternReads = { pgel: {}, cupid: {}, hist: {} };
  try {
    const markets = [...new Set(items.map((x) => x.market))];
    const inTickers = [...new Set(items.filter((x) => x.market === 'IN').map((x) => x.ticker))];
    const allTickers = [...new Set(items.map((x) => x.ticker))];
    const byM = (mm: TgMarket) => [...new Set(items.filter((x) => x.market === mm).map((x) => x.ticker))];
    const [snaps, pages, guide, gIN, gUS, cIN, cUS, heads, fIN, radar] = await Promise.all([
      Promise.all(markets.map(async (m) => [m, await snapRows(m)] as const)).then((a) => new Map(a)),
      indiaPages(inTickers), guidance(allTickers),
      guidesFor('IN', byM('IN')), guidesFor('US', byM('US')),
      capexFor('IN', new Set(byM('IN'))), capexFor('US', new Set(byM('US'))), officialHeadlines(allTickers),
      filingTexts(inTickers), radarLines(),
    ]);
    const extra = (m: TgMarket, t: string) => {
      const p = m === 'IN' ? pages.get(t) : undefined;
      return { snap: snaps.get(m)?.get(t) ?? null, years: p?.years ?? [], promHistory: p?.prom ?? [], guidance: guide.get(`${m}:${t}`) ?? { raised: null, cut: null } };
    };
    const pgel = pgelForBoard(items, extra);
    const by = new Map<string, TgItem[]>();
    for (const x of items) { const k = `${x.market}:${x.ticker}`; by.set(k, [...(by.get(k) || []), x]); }
    const cupid: Record<string, NextCupid> = {};
    const changes:Record<string,CompanyChanges>={}, today=new Date().toISOString().slice(0,10);
    for (const [k, arr] of by) {
      arr.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
      const m = arr[0].market, t = arr[0].ticker;
      try {
        changes[k]=companyChanges(today,m==='IN'?pages.get(t)?.holdings??null:null,m==='IN'?fIN.get(t)?.rating??null:null,
          (m==='IN'?gIN:gUS).get(t)??[],(m==='IN'?cIN:cUS).get(t)??[]);
        const base = pgelInputFrom(arr, extra(m, t));
        cupid[k] = nextCupidOf({ base, quarters: m === 'IN' ? pages.get(t)?.quarters ?? [] : [], guides: (m === 'IN' ? gIN : gUS).get(t) ?? [], capex: (m === 'IN' ? cIN : cUS).get(t) ?? [], extraTexts: [...(heads.get(k) ?? []), ...(m === 'IN' ? [...(fIN.get(t)?.texts ?? []), ...(radar.get(t) ?? [])] : [])], rewarded: rewardedOf(snaps.get(m)?.get(t)), labels: arr.flatMap((i) => (i.signals || []) as string[]) });
        if (m === 'IN') { const fo = fIN.get(t)?.orders ?? 0; if (fo > base.orderEvents) base.orderEvents = fo; }
      } catch { /* shown without a read */ }
    }
    const hist = await recordHistory(pgel, cupid);
    return { pgel, cupid, hist, changes };
  } catch { return empty; }
}
/** Kept for older callers. */
export async function nextPgelForItems(items: TgItem[]): Promise<Record<string, NextPgel>> { return (await patternReadsForItems(items)).pgel; }

function rewardedOf(s: any): { rewarded: boolean; why: string } | null {
  if (!s) return null;
  const p3 = s.perf3M, p1 = s.perf1Y;
  if (typeof p3 !== 'number') return null;
  const rebound = typeof p1 === 'number' && p1 <= 0;
  if (p3 >= 40 && !rebound) return { rewarded: true, why: `up ${Math.round(p3)}% in 3 months` };
  if (typeof p1 === 'number' && p1 >= 200) return { rewarded: true, why: `up ${Math.round(p1)}% in a year` };
  return { rewarded: false, why: '' };
}

// ── score history: one point per company per reported quarter, so a read is re-scored after each result and the change shows ──
const HIST_KEY = 'tg-pattern-hist:v1';
const HIST_MAX = 8;
let histMemo: { at: number; v: Record<string, PatternHist> } | null = null;
export function mergeHistory(cur: Record<string, PatternHist>, pgel: Record<string, { score: number; q?: string | null }>, cupid: Record<string, { score: number; quarter: string | null }>, now: string): { next: Record<string, PatternHist>; changed: boolean } {
  const next: Record<string, PatternHist> = { ...cur };
  let changed = false;
  const put = (k: string, which: 'p' | 'c', q: string | null | undefined, s: number) => {
    if (!q) return;
    const h = next[k] ? { p: [...next[k].p], c: [...next[k].c] } : { p: [], c: [] };
    const list = h[which];
    const last = list[list.length - 1];
    if (last && last.q === q) { if (last.s === s) return; list[list.length - 1] = { q, s, at: now }; }   // same quarter: keep the latest read of it
    else list.push({ q, s, at: now });
    h[which] = list.slice(-HIST_MAX);
    next[k] = h; changed = true;
  };
  for (const [k, r] of Object.entries(cupid)) put(k, 'c', r.quarter, r.score);
  for (const [k, r] of Object.entries(pgel)) put(k, 'p', r.q ?? cupid[k]?.quarter, r.score);
  return { next, changed };
}
async function recordHistory(pgel: Record<string, NextPgel>, cupid: Record<string, NextCupid>): Promise<Record<string, PatternHist>> {
  try {
    const { kvGet, kvSet } = await import('../kv');
    const cur = histMemo && Date.now() - histMemo.at < 10 * 60_000 ? histMemo.v : ((await race(kvGet<Record<string, PatternHist>>(HIST_KEY), 4_000, null)) || {});
    const { next, changed } = mergeHistory(cur, pgel as any, cupid, new Date().toISOString());
    histMemo = { at: Date.now(), v: next };
    if (changed) await race(kvSet(HIST_KEY, next, 3 * 365 * 86_400), 4_000, false as any);
    const out: Record<string, PatternHist> = {};
    for (const k of new Set([...Object.keys(pgel), ...Object.keys(cupid)])) if (next[k]) out[k] = next[k];
    return out;
  } catch { return {}; }
}

/** Inputs for the whole-market scan (companies not on the board): base facts from the snapshot, pages and other sources. */
export async function scanInputs(m: TgMarket, tickers: string[], boardItems: TgItem[]) {
  const set = new Set(tickers);
  const [snaps, pages, guide, guides, capex, heads, files, radar] = await Promise.all([
    snapRows(m), m === 'IN' ? indiaPages(tickers) : Promise.resolve(new Map()), guidance(tickers), guidesFor(m, tickers), capexFor(m, set), officialHeadlines(tickers),
    m === 'IN' ? filingTexts(tickers) : usFilingTexts(tickers), m === 'IN' ? radarLines() : Promise.resolve(new Map<string, string[]>()),
  ]);
  const boardBy = new Map<string, TgItem[]>();
  for (const x of boardItems) if (x.market === m && set.has(x.ticker)) boardBy.set(x.ticker, [...(boardBy.get(x.ticker) || []), x]);
  return tickers.map((t) => {
    const snap: any = snaps.get(t) ?? null;
    const p: any = (pages as Map<string, any>).get(t);
    const ex = { snap, years: p?.years ?? [], promHistory: p?.prom ?? [], guidance: guide.get(`${m}:${t}`) ?? { raised: null, cut: null } };
    const arr = (boardBy.get(t) || []).sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
    const base: PgelInput = arr.length ? pgelInputFrom(arr, ex) : {
      market: m, ticker: t, company: snap?.n || t, marketCap: typeof snap?.mc === 'number' ? snap.mc : null, theme: null, industry: snap?.ind ?? null,
      texts: [], kinds: [], official: false, durationYears: false, orderToRevenuePct: null, orderEvents: 0, dilution: false,
      facts: { revenueYoY: null, patYoY: null, marginNow: null, marginPrior: null, cfoToPat: null }, ...ex,
    };
    const fo = files.get(t);
    if (fo && fo.orders > base.orderEvents) base.orderEvents = fo.orders;
    return { key: `${m}:${t}`, input: { base, quarters: p?.quarters ?? [], guides: guides.get(t) ?? [], capex: capex.get(t) ?? [], extraTexts: [...(heads.get(`${m}:${t}`) ?? []), ...(fo?.texts ?? []), ...(radar.get(t) ?? [])], rewarded: rewardedOf(snap) }, snap };
  });
}

/** zzz1409b — the same text evidence for many companies at once (lib/ai-screeners/text-store): stored sources only, no SEC request. */
export async function bulkTextEvidence(m: TgMarket, tickers: string[]) {
  const [radar, files, guides, cards, capex, heads] = await Promise.all([
    m === 'IN' ? radarLines() : Promise.resolve(new Map<string, string[]>()), m === 'IN' ? filingTexts(tickers) : usStoredTexts(tickers),
    guidesFor(m, tickers), guidance(tickers), capexFor(m, new Set(tickers)), officialHeadlines(tickers)]);
  const out = new Map<string, { radar: string[]; filings: string[]; orders: number; guides: Array<{ date: string; line: string }>; raised: string | null; cut: string | null; capex: Array<{ date: string; line: string }>; headlines: string[] }>();
  for (const t of tickers) {
    const r = radar.get(t) ?? [], f = files.get(t), g = guides.get(t) ?? [], gc = cards.get(`${m}:${t}`), cx = capex.get(t) ?? [], hl = heads.get(`${m}:${t}`) ?? [];
    if (!r.length && !f && !g.length && !gc && !cx.length && !hl.length) continue;
    out.set(t, { radar: r, filings: f?.texts ?? [], orders: f?.orders ?? 0, ...guideParts(g, gc ?? null), capex: capexParts(cx), headlines: hl });
  }
  return out;
}
const guideParts = (gl: CupidGuide[], gc: { raised: string | null; cut: string | null } | null) => ({
  guides: gl.filter((g) => !g.withdrawn && g.statement).slice(-6).map((g) => ({ date: g.date, line: `${g.metric} ${g.period}: ${g.statement}`.slice(0, 300) })),
  raised: gc?.raised ?? null, cut: gc?.cut ?? null });
const capexParts = (cx: CupidCapex[]) => cx.map((c) => ({ date: c.date, line: c.headline || c.text })).filter((c) => c.line);

/** zzz1405 — one company's own text evidence for the Command Center brief (the TI ladder / transformations / Story → Evidence):
 *  Transformation Radar management lines, filing-archive subjects, guidance ledger + guidance cards, capex sightings and
 *  official headlines. Each source has its own time limit; a missing source is simply empty. */
export async function companyTextEvidence(m: TgMarket, ticker: string): Promise<{ radar: string[]; filings: string[]; orders: number; guides: Array<{ date: string; line: string }>; raised: string | null; cut: string | null; capex: Array<{ date: string; line: string }>; headlines: string[]; docs: Array<{ date: string; line: string }> }> {
  const t = ticker.toUpperCase();
  // zzz1405c — the company's stored concall transcripts / presentations (guidance-relevant passages kept by the docs store)
  const docLines = (async () => {
    const { kvGet } = await import('../kv');
    const { DOCS_INDEX_KEY, getDoc } = await import('../guidance-docs-store');
    const idx: any = await race(kvGet(DOCS_INDEX_KEY), 6_000, null);
    const rows = (Array.isArray(idx?.rows) ? idx.rows : []).filter((r: any) => String(r?.ticker || '').toUpperCase() === t && r?.market === m && r?.textBytes !== 0)
      .sort((a: any, b: any) => String(b.filedAt).localeCompare(String(a.filedAt))).slice(0, 3);
    const out: Array<{ date: string; line: string }> = [];
    for (const r of rows) {
      const d = await race(getDoc(String(r.docId)), 5_000, null);
      for (const sen of String(d?.text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z"])/)) {
        if (sen.length < 40 || sen.length > 360) continue;
        out.push({ date: String(r.filedAt).slice(0, 10), line: sen.trim() });
        if (out.length >= 80) break;
      }
    }
    return out;
  })().catch(() => [] as Array<{ date: string; line: string }>);
  const [radar, files, gl, gc, cx, hl, docs] = await Promise.all([
    m === 'IN' ? radarLines().then((r) => r.get(t) ?? []).catch(() => [] as string[]) : Promise.resolve([] as string[]),
    (m === 'IN' ? filingTexts([t]) : usFilingTexts([t], 20_000)).then((r) => r.get(t) ?? null).catch(() => null),
    guidesFor(m, [t]).then((r) => r.get(t) ?? []).catch(() => [] as CupidGuide[]),
    guidance([t]).then((r) => r.get(`${m}:${t}`) ?? null).catch(() => null),
    capexFor(m, new Set([t])).then((r) => r.get(t) ?? []).catch(() => [] as CupidCapex[]),
    officialHeadlines([t]).then((r) => r.get(`${m}:${t}`) ?? []).catch(() => [] as string[]),
    docLines,
  ]);
  return {
    radar, filings: files?.texts ?? [], orders: files?.orders ?? 0,
    ...guideParts(gl, gc), capex: capexParts(cx),
    headlines: hl, docs,
  };
}

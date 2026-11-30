// zzz1310b — the data behind the Next PGEL score, looked up once per board call: the stock-screener snapshot (both markets),
// India's stored screener.in pages (one query for every India company on the board — no live screener.in request) and
// guidance raises / cuts from the guidance archive (one query). Each lookup has its own time limit; a missing source leaves
// those tests NOT KNOWN. No AI. Server-only.
import type { TgItem, TgMarket } from './core';
import { pgelForBoard, promHistoryFromInRaw, yearsFromInRaw, type NextPgel, type PgelSnap, type PgelYear } from './next-pgel';

const race = <T,>(p: Promise<T>, ms: number, fb: T): Promise<T> => Promise.race([p.catch(() => fb), new Promise<T>((r) => setTimeout(() => r(fb), ms))]);
const SNAP_KEYS: Array<keyof PgelSnap> = ['ps', 'pe', 'de', 'revAYoY', 'revTTMYoY', 'revQYoY', 'epsTTMYoY', 'epsQYoY', 'opmTTM', 'opmFY', 'roceFY', 'roceP', 'fcfmTTM', 'fcfPsG', 'debtEbitdaA', 'netDebt', 'cash', 'bb', 'prom', 'perf3M', 'perf1Y', 'ebitdaTTMYoY'];

async function snapRows(m: TgMarket): Promise<Map<string, PgelSnap>> {
  const out = new Map<string, PgelSnap>();
  try {
    const { getSnapshot } = await import('../screener/snapshot-cache');
    const snap: any = await race(getSnapshot(m), 4_000, null);
    for (const r of (snap?.rows || [])) {
      if (!r?.t) continue;
      const s: PgelSnap = {};
      for (const k of SNAP_KEYS) { const v = r[k]; if (typeof v === 'number' && Number.isFinite(v)) (s as any)[k] = v; }
      out.set(String(r.t).toUpperCase(), s);
    }
  } catch { /* tests that need figures stay not known */ }
  return out;
}

async function indiaPages(tickers: string[]): Promise<Map<string, { years: PgelYear[]; prom: number[] }>> {
  const out = new Map<string, { years: PgelYear[]; prom: number[] }>();
  if (!tickers.length) return out;
  try {
    const { dbAvailable, dbQuery } = await import('../db');
    if (!dbAvailable()) return out;
    const rows = await race(dbQuery<{ ticker: string; payload: any }>(`SELECT ticker, payload FROM screener_store WHERE market = 'IN' AND kind = 'fund' AND ticker = ANY($1)`, [tickers]), 6_000, [] as Array<{ ticker: string; payload: any }>);
    for (const r of rows) { const raw = r?.payload?.raw; if (raw) out.set(String(r.ticker).toUpperCase(), { years: yearsFromInRaw(raw), prom: promHistoryFromInRaw(raw) }); }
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

/** The Next PGEL read for every company in `items` (key `${market}:${ticker}`). Never throws. */
export async function nextPgelForItems(items: TgItem[]): Promise<Record<string, NextPgel>> {
  try {
    const markets = [...new Set(items.map((x) => x.market))];
    const inTickers = [...new Set(items.filter((x) => x.market === 'IN').map((x) => x.ticker))];
    const allTickers = [...new Set(items.map((x) => x.ticker))];
    const [snaps, pages, guide] = await Promise.all([
      Promise.all(markets.map(async (m) => [m, await snapRows(m)] as const)).then((a) => new Map(a)),
      indiaPages(inTickers), guidance(allTickers),
    ]);
    return pgelForBoard(items, (m, t) => {
      const p = m === 'IN' ? pages.get(t) : undefined;
      return { snap: snaps.get(m)?.get(t) ?? null, years: p?.years ?? [], promHistory: p?.prom ?? [], guidance: guide.get(`${m}:${t}`) ?? { raised: null, cut: null } };
    });
  } catch { return {}; }
}

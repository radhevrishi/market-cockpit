// zzz1310f — fetches the macro data (server only). FRED: JSON API when FRED_API_KEY is set, the public CSV download
// otherwise (and as the fallback when the API call fails). Yahoo: lib/theme-cycle/server dailyHistory (query1 → query2 →
// Cloudflare relay). Two caches (lib/swr-cache): FRED 6 hours (the series update once a day or less), market 30 minutes.
// A series that cannot be fetched is left out — never filled with an old typed-in number.
import { swrGet } from '@/lib/swr-cache';
import { dailyHistory } from '@/lib/theme-cycle/server';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { buildMarket, LR_VERSION, type MarketPayload } from '@/lib/market-leadership/server';
import { FRED_SERIES, YAHOO_SERIES } from './catalog';
import { parseFredCsv, parseFredJson, toWeekly, isoDay, addMonths, type Series } from './series';
import { buildPayload, type Caps, type Ext, type MacroPayload, type SeriesMap } from './build';
import { THEMES } from './playbook';

const UA = 'Mozilla/5.0 (compatible; MarketCockpit/1.0)';
export const FRED_FAILS = new Map<string, string>();

async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
  return out;
}

export async function fredSeries(id: string, fromYear: number): Promise<Series | null> {
  const start = `${fromYear}-01-01`;
  const key = (process.env.FRED_API_KEY || '').trim();
  const why: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    if (key) {
      try {
        const r = await fetch(`https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(id)}&api_key=${encodeURIComponent(key)}&file_type=json&observation_start=${start}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000), cache: 'no-store' });
        if (r.ok) { const s = parseFredJson(id, await r.json()); if (s) { FRED_FAILS.delete(id); return s; } why.push('api empty'); } else why.push(`api ${r.status}`);
      } catch (e: any) { why.push(`api ${String(e?.name || e).slice(0, 24)}`); }
    }
    try {
      const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(id)}&cosd=${start}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25_000), cache: 'no-store' });
      if (r.ok) { const s = parseFredCsv(id, await r.text()); if (s) { FRED_FAILS.delete(id); return s; } why.push('csv empty'); } else why.push(`csv ${r.status}`);
    } catch (e: any) { why.push(`csv ${String(e?.name || e).slice(0, 24)}`); }
    await new Promise((res) => setTimeout(res, 1500));
  }
  FRED_FAILS.set(id, why.slice(-3).join(', '));
  return null;
}

export interface FredPack { at: string; series: Record<string, Series | null>; fails: Record<string, string> }
export interface MarketPack { at: string; series: Record<string, Series | null>; fails: string[] }

export async function buildFredPack(): Promise<FredPack> {
  const got = await pool(FRED_SERIES, 4, async (f) => {
    const s = await fredSeries(f.id, f.from);
    return [f.id, s && f.freq === 'D' ? toWeeklyKeepRecent(s) : s] as const;
  });
  const series: Record<string, Series | null> = {};
  for (const [k, s] of got) series[k] = s;
  return { at: new Date().toISOString(), series, fails: Object.fromEntries(FRED_FAILS) };
}

/** Daily FRED series: weekly before the last 120 days (smaller cache), daily after (1-month changes stay exact). */
function toWeeklyKeepRecent(s: Series): Series {
  const cut = isoDay(Date.parse(`${s.d[s.d.length - 1]}T00:00:00Z`) - 120 * 86_400_000);
  const i = s.d.findIndex((d) => d >= cut);
  if (i <= 0) return s;
  const old = toWeekly({ id: s.id, d: s.d.slice(0, i), v: s.v.slice(0, i) });
  return { id: s.id, d: [...old.d, ...s.d.slice(i)], v: [...old.v, ...s.v.slice(i)] };
}

export async function buildMarketPack(): Promise<MarketPack> {
  const from = Math.floor(Date.parse(`${addMonths(isoDay(Date.now()), -26)}T00:00:00Z`) / 1000);
  const fails: string[] = [];
  const got = await pool(YAHOO_SERIES, 3, async (y) => {
    const h = await dailyHistory(y.sym, from);
    if (!h) fails.push(y.sym);
    return [y.key, h ? { id: y.key, d: h.d, v: h.c } : null] as const;
  });
  const series: Record<string, Series | null> = {};
  for (const [k, s] of got) series[k] = s;
  return { at: new Date().toISOString(), series, fails };
}

async function extFromLeadership(): Promise<Ext> {
  try {
    const r = await swrGet<MarketPayload>({ key: `leadership-risk:v${LR_VERSION}:US`, freshMs: 30 * 60_000, maxStaleMs: 3 * 86_400_000, waitMs: 6_000, build: () => buildMarket('US'), isUsable: (v) => !!v && !!v.regime });
    const p = r.value;
    const hist = p.breadthHistory || [];
    const monthAgo = hist.length ? (() => { const target = addMonths(hist[hist.length - 1].d, -1); let best: number | null = null; for (const h of hist) if (h.d <= target && h.a200 != null) best = h.a200; return best; })() : null;
    return { equity: { regime: p.regime.regime, label: p.regime.label, reasons: p.regime.reasons || [], ageMin: Math.round(r.ageMs / 60000) }, breadth200: p.breadth?.a200 ?? null, breadth50: p.breadth?.a50 ?? null, breadth200MonthAgo: monthAgo };
  } catch {
    return { equity: null, breadth200: null, breadth50: null, breadth200MonthAgo: null };
  }
}

async function capsForThemes(): Promise<Caps | null> {
  try {
    const want = { US: new Set(THEMES.flatMap((t) => t.us)), IN: new Set(THEMES.flatMap((t) => t.india || [])) };
    const [us, inn] = await Promise.all([getSnapshot('US'), getSnapshot('IN')]);
    const map = (snap: any, w: Set<string>) => { const m = new Map<string, { mc: number | null; n: string }>(); for (const r of snap?.rows || []) if (w.has(r.t)) m.set(r.t, { mc: typeof r.mc === 'number' ? r.mc : null, n: r.n }); return m; };
    return { US: map(us, want.US), IN: map(inn, want.IN) };
  } catch { return null; }
}

export const MACRO_KEYS = { fred: 'macro:fred:v1', market: 'macro:mkt:v1' };

export async function getMacro(force = false): Promise<MacroPayload & { cache: { fred: string; market: string; fredAgeMin: number; marketAgeMin: number } }> {
  const [fr, mk, ext, caps] = await Promise.all([
    swrGet<FredPack>({ key: MACRO_KEYS.fred, freshMs: 6 * 3_600_000, maxStaleMs: 14 * 86_400_000, force, waitMs: 50_000, build: buildFredPack, isUsable: (v) => !!v && Object.values(v.series).filter(Boolean).length >= 10 }),
    swrGet<MarketPack>({ key: MACRO_KEYS.market, freshMs: 30 * 60_000, maxStaleMs: 3 * 86_400_000, force, waitMs: 45_000, build: buildMarketPack, isUsable: (v) => !!v && Object.values(v.series).filter(Boolean).length >= 4 }),
    extFromLeadership(),
    capsForThemes(),
  ]);
  const p = buildPayload(fr.value.series as SeriesMap, mk.value.series as SeriesMap, ext, caps, { fredAt: fr.value.at, marketAt: mk.value.at });
  return { ...p, cache: { fred: fr.state, market: mk.state, fredAgeMin: Math.round(fr.ageMs / 60000), marketAgeMin: Math.round(mk.ageMs / 60000) } };
}

// zzz1442 — AI Daily Gainers: what happened AFTER the big up-day? Every name of every stored session is kept with its label on
// that day, and its move after 5 and 20 sessions is measured against a small-cap index over the same days. Free daily prices, no AI.
// The label is the one of the day (first time it is stored), never re-worked with later knowledge.
import type { Bar } from './chart-math';
import { TRACK_INDEX } from './transformational/track';
import { ROUND_TRIP_COST } from './screener/strong-history';

export type GaMarket = 'IN' | 'US';
/** NEWS = a verified, material event · SMALL = something real but small, or not verified · NONE = no event found · BAD = negative news. */
export type GaGroup = 'NEWS' | 'SMALL' | 'NONE' | 'BAD';
export const GA_HORIZONS = [5, 20] as const;
export const GA_KEEP_DAYS = 200;
/** The same company is counted once in this many days: one move is one case. */
export const GA_COOLDOWN_DAYS = 28;
export const GA_MIN = 30;
export const gaKey = (m: GaMarket) => `gainers-after:v1:${m}`;

/** ticker · session · group on that day · move minus index after 5 and 20 sessions (null = not finished or no price) */
export interface GaRow { t: string; d: string; g: GaGroup; r: [number | null, number | null] }
export interface GaStat { n: number; excess: number | null; beat: number | null }
export interface GaGroupStat { g: GaGroup; h: [GaStat, GaStat] }
export interface GaRecord { market: GaMarket; at: string; index: string; costPct: number; from: string | null; to: string | null; all: [GaStat, GaStat]; groups: GaGroupStat[]; rows: GaRow[] }

const DAY = 86_400_000;
const isoOf = (t: number) => new Date(t < 1e11 ? t * 1000 : t).toISOString().slice(0, 10);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;

/** The day's group of a research item; null = not judged (new listing, sources failed). */
export function groupOf(it: { eventClass?: string | null }): GaGroup | null {
  switch (it?.eventClass) {
    case 'CONFIRMED_MATERIAL': return 'NEWS';
    case 'CONFIRMED_LOW_MATERIALITY': case 'POTENTIAL_UNVERIFIED': return 'SMALL';
    case 'NO_CATALYST': case 'MARKET_MOVE_ONLY': return 'NONE';
    case 'NEGATIVE': return 'BAD';
    default: return null;
  }
}

/** Adds a session's names. A company counted in the last 28 days is not counted again; stored rows are never changed. */
export function addSession(rows: GaRow[], items: ReadonlyArray<{ ticker?: string; eventClass?: string | null }>, d: string): GaRow[] {
  const out = [...rows];
  for (const it of items) {
    const t = String(it.ticker || '').toUpperCase(), g = groupOf(it);
    if (!t || !g || out.some((r) => r.t === t && daysApart(r.d, d) < GA_COOLDOWN_DAYS)) continue;
    out.push({ t, d, g, r: [null, null] });
  }
  return out.filter((r) => daysApart(r.d, d) <= GA_KEEP_DAYS || r.d > d).sort((a, b) => a.d.localeCompare(b.d) || a.t.localeCompare(b.t));
}

/** Move in % from the close of session `d` to the close `n` sessions later; null while not finished or when `d` is not in the series. */
export function moveAfter(bars: ReadonlyArray<Bar>, d: string, n: number, lastDone: string): number | null {
  const ok = bars.filter((b) => b.c > 0 && isoOf(b.t) <= lastDone);
  const i = ok.findIndex((b) => isoOf(b.t) === d);
  if (i < 0 || i + n >= ok.length) return null;
  return ((ok[i + n].c - ok[i].c) / ok[i].c) * 100;
}

const statOf = (a: number[]): GaStat => {
  if (!a.length) return { n: 0, excess: null, beat: null };
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return { n: a.length, excess: Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10, beat: Math.round((100 * a.filter((v) => v > 0).length) / a.length) };
};
export function recordOf(market: GaMarket, rows: GaRow[], at: string): GaRecord {
  const two = (f: (r: GaRow) => boolean) => ([0, 1] as const).map((k) => statOf(rows.filter(f).map((r) => r.r[k]).filter((v): v is number => v != null))) as [GaStat, GaStat];
  return { market, at, index: TRACK_INDEX[market].name, costPct: ROUND_TRIP_COST[market], from: rows[0]?.d ?? null, to: rows[rows.length - 1]?.d ?? null,
    all: two(() => true), groups: (['NEWS', 'SMALL', 'NONE', 'BAD'] as const).map((g) => ({ g, h: two((r) => r.g === g) })), rows };
}

/** One plain sentence. Nothing is claimed from fewer than 30 finished cases. */
export function verdictOfRecord(r: Pick<GaRecord, 'all' | 'groups' | 'index'>): string {
  const k = r.all[1].n >= GA_MIN ? 1 : 0, s = r.all[k];
  if (s.n < GA_MIN || s.excess == null) return `Too early to judge: ${s.n} finished cases, ${GA_MIN} are needed.`;
  const lead = s.excess <= -1 ? `The typical name lagged the ${r.index} after its big day. Buying the day itself did not pay.`
    : s.excess >= 1 ? `The typical name beat the ${r.index} after its big day.` : `The typical name moved about like the ${r.index} after its big day.`;
  const of = (g: GaGroup) => r.groups.find((x) => x.g === g)!.h[k];
  const a = of('NEWS'), b = of('NONE');
  if (a.n < 15 || b.n < 15 || a.excess == null || b.excess == null) return `${lead} Too few names with and without news to compare them.`;
  const gap = a.excess - b.excess;
  return `${lead} ${gap >= 2 ? 'Names with verified news did better than names without.' : gap <= -2 ? 'Names with verified news did WORSE than names without.' : 'Verified news made no clear difference.'}`;
}

/** Stores the names of one session (called when the day's research is archived). */
export async function rememberSession(market: GaMarket, date: string, items: ReadonlyArray<{ ticker?: string; eventClass?: string | null }>): Promise<void> {
  if (!items.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const { kvGet, kvSet } = await import('./kv');
  const old = await kvGet<GaRecord>(gaKey(market));
  const rows = addSession(old?.rows || [], items, date);
  if (rows.length === (old?.rows || []).length) return;
  await kvSet(gaKey(market), { ...recordOf(market, rows, old?.at || ''), at: old?.at || '' }, 400 * 86_400);
}

/** Fills the finished moves (nightly job). `lastDone` = the newest session that has closed. */
export async function fillAfter(market: GaMarket, deadline: number): Promise<GaRecord | null> {
  const [{ kvGet, kvSet }, { getDailySeries }, { lastCompletedSession }] = await Promise.all([import('./kv'), import('./chart-data'), import('./exchange-calendar')]);
  const rec = await kvGet<GaRecord>(gaKey(market));
  if (!rec?.rows?.length) return null;
  const lastDone = lastCompletedSession(market, new Date());
  const bench = (await getDailySeries(market, TRACK_INDEX[market].ticker, '2y').catch(() => null))?.bars;
  if (!bench?.length) return rec;
  const rows = rec.rows.map((r) => ({ ...r, r: [...r.r] as GaRow['r'] }));
  const open = rows.filter((r) => r.r.some((v, k) => v == null && moveAfter(bench, r.d, GA_HORIZONS[k], lastDone) != null));
  let i = 0;
  const work = async () => {
    while (i < open.length && Date.now() < deadline) {
      const r = open[i++];
      const bars = (await getDailySeries(market, r.t, '2y').catch(() => null))?.bars;
      if (!bars?.length) continue;
      GA_HORIZONS.forEach((n, k) => {
        if (r.r[k] != null) return;
        const a = moveAfter(bars, r.d, n, lastDone), b = moveAfter(bench, r.d, n, lastDone);
        if (a != null && b != null) r.r[k] = Math.round((a - b - ROUND_TRIP_COST[market]) * 10) / 10;
      });
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  const out = recordOf(market, rows, new Date().toISOString());
  await kvSet(gaKey(market), out, 400 * 86_400);
  return out;
}

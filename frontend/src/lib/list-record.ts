// zzz1443 — every list keeps its own record. After each session the names on a list are stored; later their move is measured from the
// NEXT session's opening price (the first price somebody could have paid) against the small-cap index over the same days. Pure part.
// A name counts once per list in 60 days. The list of the day is never re-worked with later knowledge. Free daily prices, no AI.
import type { Bar } from './chart-math';
import { TRACK_INDEX } from './transformational/track';
import { ROUND_TRIP_COST } from './screener/strong-history';
import { gapInterval, statusOf, type Case } from './signal-stats';
import type { LrListStat, LrMarket, LrStat, LrView } from './list-record-text';
export { LR_HORIZONS, sentenceOf, type LrListStat, type LrMarket, type LrStat, type LrView } from './list-record-text';

export const LR_COOLDOWN_DAYS = 60;
export const LR_KEEP_DAYS = 760;
/** `warn` = a list of names to stay away from: there a fall against the index is the success. */
export const LR_LISTS: Record<string, { name: string; warn?: boolean }> = {
  jcurve: { name: 'Potential J-Curve' },
  'ai:TI': { name: 'Transformation' }, 'ai:EPS': { name: '5-Bagger Path' }, 'ai:HB': { name: '100-Bagger' }, 'ai:EM': { name: 'Earnings Momentum Leader' },
  'ai:RC': { name: 'Rotation & Smart Money' }, 'ai:BB': { name: 'Base to Breakout' }, 'ai:CV': { name: 'On two or more AI screens' },
  'mb:top': { name: 'Multibagger grade A+ or A' }, 'mb:low': { name: 'Multibagger grade D', warn: true },
  'wr:good': { name: 'Warrants: Strong or Good' }, 'wr:risk': { name: 'Warrants: Red flag', warn: true },
  infl: { name: 'Companies in industries with a strong signal' },
  'act:buy': { name: 'Daily action list: buy or add' }, 'act:sell': { name: 'Daily action list: sell or trim', warn: true },   // zzz1474
  'bet:buy': { name: 'Multibagger Bets: every rule met, or entry signal with proof open' }, 'bet:watch': { name: 'Multibagger Bets: company passes' }, 'bet:ignore': { name: 'Multibagger Bets: leave alone', warn: true },   // zzz1490
};
export const lrKey = (m: LrMarket) => `list-record:v1:${m}`;

/** ticker · session it was on the list · points against the index after 5, 20, 60 sessions (null = not finished, or no price) */
export interface LrRow { t: string; d: string; r: [number | null, number | null, number | null] }
export interface LrStore { market: LrMarket; at: string; lastDay: string | null; lists: Record<string, LrRow[]> }

const DAY = 86_400_000;
const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
const isoOf = (t: number) => new Date(t < 1e11 ? t * 1000 : t).toISOString().slice(0, 10);

export function addDay(rows: readonly LrRow[], tickers: readonly string[], d: string): LrRow[] {
  const last = new Map<string, string>();
  for (const r of rows) if ((last.get(r.t) ?? '') < r.d) last.set(r.t, r.d);
  const out = rows.filter((r) => apart(r.d, d) <= LR_KEEP_DAYS);
  for (const t of new Set(tickers.map((x) => x.toUpperCase()).filter(Boolean))) {
    const p = last.get(t);
    if (p && apart(p, d) < LR_COOLDOWN_DAYS) continue;
    out.push({ t, d, r: [null, null, null] });
  }
  return out;
}

/** Points gained from the open of the session after `d` to the close `n` sessions after `d`; null while not finished. */
export function moveFromNextOpen(bars: ReadonlyArray<Bar>, d: string, n: number, lastDone: string): number | null {
  const ok = bars.filter((b) => b.c > 0 && isoOf(b.t) <= lastDone);
  const i = ok.findIndex((b) => isoOf(b.t) === d);
  if (i < 0 || i + n >= ok.length) return null;
  const buy = ok[i + 1].o > 0 ? ok[i + 1].o : ok[i + 1].c;
  return ((ok[i + n].c - buy) / buy) * 100;
}

function stat(rows: readonly LrRow[], k: 0 | 1 | 2, warn: boolean): LrStat {
  const cs: Case[] = rows.filter((r) => r.r[k] != null).map((r) => [Math.floor(Date.parse(r.d) / DAY), r.r[k] as number]);
  if (!cs.length) return { n: 0, median: null, ahead: null, range: null, status: 'EARLY' };
  const v = cs.map((c) => c[1]).sort((a, b) => a - b), m = v.length >> 1;
  const range = gapInterval(cs, null);
  // statusOf reads "positive = helped"; for a warning list the sign is turned
  const forStatus = range && warn ? { lo: -range.hi, hi: -range.lo, blocks: range.blocks } : range;
  return { n: v.length, median: Math.round((v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2) * 10) / 10, ahead: Math.round((100 * v.filter((x) => x > 0).length) / v.length), range, status: statusOf(v.length, forStatus) };
}
export function viewOf(s: LrStore | null, market: LrMarket): LrView {
  const lists = Object.entries(LR_LISTS).filter(([id]) => s?.lists[id]?.length).map(([id, L]) => {
    const rows = s!.lists[id];
    return { id, name: L.name, warn: !!L.warn, names: rows.length, from: rows.reduce<string | null>((a, r) => (!a || r.d < a ? r.d : a), null),
      h: ([0, 1, 2] as const).map((k) => stat(rows, k, !!L.warn)) as LrListStat['h'] };
  });
  return { market, at: s?.at || null, index: TRACK_INDEX[market].name, costPct: ROUND_TRIP_COST[market], lists };
}

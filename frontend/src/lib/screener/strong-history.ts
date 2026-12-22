// zzz1414 — did the Home "Strong closes" rule work? The same rule replayed over the last two years of daily prices, for every
// company, while the screener build has the bars in memory (no extra downloads, no AI). Pure: no fetch, no storage.
//
// One case = one company on one completed session that met every rule of lib/screener/strong-close.ts AS KNOWN THAT EVENING:
//   up 4%+, DCR above 80, the 20-session average traded value, the minimum price, and Stage 2 / 2A read from the weeks completed
//   by that close. Bought at the NEXT session's open (the list exists only after the close), sold at the close 5 / 20 / 60
//   sessions after the signal. The result is the share's move minus the index over the same sessions, minus a round-trip cost.
// Comparison group: the same companies on ordinary days (every 10th index session) when they were liquid and in Stage 2 / 2A but
//   had no strong close. Only the gap between the two groups says something about the RULE; the rest is Stage 2 itself.
// Limits, always shown: only companies listed today (failed ones are missing), one market phase, today's rules.
import type { DailyBars } from './tech';
import type { ScreenMarket, ScreenRow } from './types';
import { STRONG_RULES, dailyClosingRange, passesStrongClose, strongStage, type StrongStage } from './strong-close';
import { STAGE_RULES, stageAnalysis, weeklyBars, weekKey } from '../stage-analysis';
import { addDays, isTradingDay } from '../exchange-calendar';
import { gapInterval, halfLife, medianOf, statusOf, walkBrier, type Case, type Interval, type SignalStatus } from '../signal-stats';

export const STRONG_HISTORY_VERSION = 1;
export const SH_SESSIONS = 504;            // two years
export const SH_HORIZONS = [5, 20, 60] as const;
/** After a case, the same company is not counted again for this many sessions (one move is one case). */
export const SH_COOLDOWN = 20;
export const SH_GRID = 10;
/** Assumed cost of buying and selling once, % (taxes, fees and the spread). India: securities tax 0.1% on each side plus stamp duty, fees and spread. */
export const ROUND_TRIP_COST: Record<ScreenMarket, number> = { IN: 0.4, US: 0.2 };

/** [session (days since 1970), stage 2 = '2' / 1 = '2A', result after 5, 20, 60 sessions] — null = not finished yet. */
export type ShCase = [number, 1 | 2, number | null, number | null, number | null];
export interface StrongHistory { shV?: number; shE?: ShCase[]; shB?: ShCase[] }

const DAY = 86_400_000;
const dayNo = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** `done` = completed sessions only, oldest first. `bench` = the index's daily closes by date. */
export function strongHistory(done: DailyBars, market: ScreenMarket, bench: ReadonlyMap<string, number>, benchWk: ReadonlyMap<string, number> | null): StrongHistory {
  const out: StrongHistory = { shV: STRONG_HISTORY_VERSION };
  const from0 = Math.max(0, done.c.length - (SH_SESSIONS + 560));   // ~2 more years so averages and stages are formed
  const b: DailyBars = { d: done.d.slice(from0), o: done.o.slice(from0), h: done.h.slice(from0), l: done.l.slice(from0), c: done.c.slice(from0), v: done.v.slice(from0) };
  const N = b.c.length;
  if (N < 200 || !bench.size) return out;
  const idx = [...bench.keys()].sort();
  const idxAt = new Map(idx.map((d, i) => [d, i]));
  const weeks = weeklyBars(b);
  const read = stageAnalysis(weeks, benchWk).weeks;
  const wkAt = new Map(weeks.map((w, i) => [w.wk, i]));
  const k = STAGE_RULES.slopeWeeks;
  // running sums: 50-session closes, 20-session traded value
  const cum = [0], val = [0];
  for (let i = 0; i < N; i++) { cum.push(cum[i] + (b.c[i] > 0 ? b.c[i] : 0)); val.push(val[i] + (b.c[i] > 0 && b.v[i] > 0 ? b.c[i] * b.v[i] : 0)); }
  const unit = market === 'US' ? 1e6 : 1e7;
  const wcum = [0]; for (let i = 0; i < weeks.length; i++) wcum.push(wcum[i] + weeks[i].c);

  const rowAt = (i: number): ScreenRow | null => {
    const c = b.c[i], prev = b.c[i - 1];
    if (!(c > 0) || !(prev > 0) || i < 50) return null;
    const w = wkAt.get(weekKey(b.d[i]));
    if (w == null || w < 30 + k) return null;
    // the week in progress counts with this day's close; stages come from completed weeks (this week only after its last session)
    let more = false;
    for (let d = addDays(b.d[i], 1); weekKey(d) === weekKey(b.d[i]); d = addDays(d, 1)) if (isTradingDay(market, d)) { more = true; break; }
    const lastOfWeek = !more;
    const st = read[lastOfWeek ? w : w - 1];
    const now = (wcum[w] - wcum[w - 29] + c) / 30, was = (wcum[w + 1 - k] - wcum[w + 1 - k - 30]) / 30;
    if (!(now > 0) || !(was > 0)) return null;
    const dcr = dailyClosingRange(b.h[i], b.l[i], c, prev);
    return { sesC: c, sesChg: (c / prev - 1) * 100, dcr: dcr ?? undefined, 'adv$': (val[i + 1] - val[i - 19]) / 20 / unit,
      sma50: (cum[i + 1] - cum[i - 49]) / 50, ma30P: (c / now - 1) * 100, ma30S: (now / was - 1) * 100, twSt: st?.stage ?? null } as unknown as ScreenRow;
  };
  const resultAt = (i: number, h: number): number | null => {
    if (i + 1 >= N || i + h >= N) return null;
    const buy = b.o[i + 1] > 0 ? b.o[i + 1] : b.c[i + 1], sell = b.c[i + h];
    const a = idxAt.get(b.d[i]), z = idxAt.get(b.d[i + h]);
    if (!(buy > 0) || !(sell > 0) || a == null || z == null) return null;
    // a long trading halt (many index sessions for few of the share's own) is not a 20-session result
    if (z - a > h * 1.3 + 2) return null;
    const x = (sell / buy - 1) * 100 - ((bench.get(b.d[i + h]) as number) / (bench.get(b.d[i]) as number) - 1) * 100 - ROUND_TRIP_COST[market];
    return Number.isFinite(x) && Math.abs(x) < 400 ? r1(x) : null;
  };
  const caseOf = (i: number, st: StrongStage): ShCase => [dayNo(b.d[i]), st === '2' ? 2 : 1, resultAt(i, 5), resultAt(i, 20), resultAt(i, 60)];
  const E: ShCase[] = [], B: ShCase[] = [];
  let quiet = -1;
  for (let i = Math.max(51, N - SH_SESSIONS); i < N; i++) {
    const grid = (idxAt.get(b.d[i]) ?? 1) % SH_GRID === 0;
    const c = b.c[i], prev = b.c[i - 1];
    const maybe = i > quiet && c > 0 && prev > 0 && (c / prev - 1) * 100 >= STRONG_RULES.chg;
    if (!maybe && !grid) continue;
    if (!isTradingDay(market, b.d[i])) continue;
    const r = rowAt(i);
    if (!r) continue;
    const st = strongStage(r);
    if (!st) continue;
    if (passesStrongClose(r, market)) { if (i > quiet) { E.push(caseOf(i, st)); quiet = i + SH_COOLDOWN; } }
    else if (grid && (r['adv$'] as number) >= STRONG_RULES.adv[market] && (r.sesC as number) >= STRONG_RULES.px[market]) B.push(caseOf(i, st));
  }
  if (E.length) out.shE = E;
  if (B.length) out.shB = B;
  return out;
}

export interface ShCell { n: number; days: number; median: number | null; mean: number | null; beat: number | null }
export interface ShSummary {
  v: number; market: ScreenMarket; at: string; companies: number; read: number; from: string | null; to: string | null; cost: number;
  strong: Record<string, ShCell>; stage2: Record<string, ShCell>; stage2A: Record<string, ShCell>; ordinary: Record<string, ShCell>;
  halves: Array<{ from: string; to: string; strong: ShCell; ordinary: ShCell }>;
  verdict: string;
}
const cellOf = (cs: ReadonlyArray<ShCase>, k: 2 | 3 | 4): ShCell => {
  const got = cs.filter((c) => c[k] != null);
  const x = got.map((c) => c[k] as number).sort((a, b) => a - b), n = x.length;
  if (!n) return { n: 0, days: 0, median: null, mean: null, beat: null };
  const m = n >> 1;
  return { n, days: new Set(got.map((c) => c[0])).size, median: r1(n % 2 ? x[m] : (x[m - 1] + x[m]) / 2), mean: r1(x.reduce((a, b) => a + b, 0) / n), beat: Math.round((100 * x.filter((v) => v > 0).length) / n) };
};
const cells = (cs: ReadonlyArray<ShCase>) => Object.fromEntries(SH_HORIZONS.map((h, i) => [String(h), cellOf(cs, (i + 2) as 2 | 3 | 4)]));
const isoOf = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
const sg = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;

/** Plain words. "Better" needs 2+ points on the middle case after 20 sessions AND the same direction in both halves of the period. */
export function shVerdict(s: ShCell, o: ShCell, halves: ShSummary['halves']): string {
  if (s.n < 100 || o.n < 100 || s.median == null || o.median == null) return `Too few finished cases to judge (${s.n}).`;
  const gap = s.median - o.median;
  const each = halves.map((h) => (h.strong.median != null && h.ordinary.median != null && h.strong.n >= 40 ? h.strong.median - h.ordinary.median : null));
  const same = each.length === 2 && each.every((g) => g != null && Math.sign(g) === Math.sign(gap));
  const lead = Math.abs(gap) < 2 || !same ? 'A strong close did not lead to clearly different results than an ordinary day in the same kind of stock'
    : gap > 0 ? 'A strong close did better than an ordinary day in the same kind of stock' : 'A strong close did WORSE than an ordinary day in the same kind of stock';
  return `${lead} (${sg(s.median)} against ${sg(o.median)} points).${s.median < 0 ? ' The typical name lagged the index: use the list to find names, not as a reason to buy.' : ''}`;
}
export function strongSummary(m: ScreenMarket, all: ReadonlyArray<StrongHistory>, companies: number, at: string): ShSummary | null {
  const read = all.filter((h) => h.shV === STRONG_HISTORY_VERSION);
  const E = read.flatMap((h) => h.shE || []), B = read.flatMap((h) => h.shB || []);
  if (!E.length) return null;
  const days = [...E, ...B].map((c) => c[0]);
  let lo = Infinity, hi = -Infinity;
  for (const d of days) { if (d < lo) lo = d; if (d > hi) hi = d; }
  const midDay = Math.floor((lo + hi) / 2);
  const halves = [[lo, midDay], [midDay + 1, hi]].map(([a, z]) => ({ from: isoOf(a), to: isoOf(z), strong: cellOf(E.filter((c) => c[0] >= a && c[0] <= z), 3), ordinary: cellOf(B.filter((c) => c[0] >= a && c[0] <= z), 3) }));
  const strong = cells(E), ordinary = cells(B);
  return { v: STRONG_HISTORY_VERSION, market: m, at, companies, read: read.length, from: isoOf(lo), to: isoOf(hi), cost: ROUND_TRIP_COST[m],
    strong, stage2: cells(E.filter((c) => c[1] === 2)), stage2A: cells(E.filter((c) => c[1] === 1)), ordinary, halves, verdict: shVerdict(strong['20'], ordinary['20'], halves) };
}
export const STRONG_HISTORY_KV = (m: ScreenMarket) => `strong-history:v1:${m}`;

/** zzz1416 — is the gap to an ordinary day more than luck? 90% interval over 4-week blocks, hit-rate check, fading time. */
export interface ShJudge { n: number; edge: number | null; interval: Interval | null; status: SignalStatus; brier: ReturnType<typeof walkBrier>; halfLife: number | null }
export function strongJudge(all: ReadonlyArray<StrongHistory>): ShJudge | null {
  const read = all.filter((h) => h.shV === STRONG_HISTORY_VERSION), E = read.flatMap((h) => h.shE || []), B = read.flatMap((h) => h.shB || []);
  const col = (cs: ShCase[], k: 2 | 3 | 4): Case[] => cs.filter((c) => c[k] != null).map((c) => [c[0], c[k] as number]);
  const edge = (k: 2 | 3 | 4) => { const a = medianOf(col(E, k).map((c) => c[1])), b = medianOf(col(B, k).map((c) => c[1])); return a == null || b == null ? null : r1(a - b); };
  const e = col(E, 3); if (!e.length) return null;
  const interval = gapInterval(e, col(B, 3)), status = statusOf(e.length, interval);
  return { n: e.length, edge: edge(3), interval, status, brier: walkBrier(e, (v) => v > 0), halfLife: halfLife({ 5: edge(2), 20: edge(3), 60: edge(4) }, status === 'WORKS') };
}

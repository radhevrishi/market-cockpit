// zzz1416 — did the owner's sell rule (lib/exit-rule) help? The same rule replayed over two years for every liquid company while the
// screener build has the daily bars in memory (no downloads, no AI). Pure.
//
// One case = a company on the day its sell signal fired, from the close the rule sells at. Result = what HOLDING ON did afterwards:
//   the share minus the index over 5 / 20 / 60 sessions, plus the share's own move over 20 sessions (for the euro figure).
//   A negative result means selling helped. No trading cost: holding on costs nothing.
// Comparison group: the same companies on every 40th index session, when no sell signal was standing. Only the gap between the two
//   groups says something about the RULE.
// Limits, always shown: companies listed today only (the ones that failed are missing, which makes selling look worse than it was),
//   one market phase, today's rule.
import type { DailyBars } from './tech';
import type { ScreenMarket } from './types';
import { exitRule } from '../exit-rule';
import type { ShJudge } from './strong-history';
import { gapInterval, halfLife, medianOf, quantile, statusOf, walkBrier, type Case, type Interval, type SignalStatus } from '../signal-stats';

export const SELL_HISTORY_VERSION = 1;
export const SX_SESSIONS = 504;
export const SX_GRID = 40;
export const SX_MIN_VALUE: Record<ScreenMarket, number> = { IN: 1e7, US: 1e6 };   // ₹1 Cr / $1M traded a day (20-session average)
/** [days since 1970, line 1 = 50-day / 2 = 200-day / 0 = ordinary day, against the index after 5, 20, 60, own move after 20] */
export type SxCase = [number, 0 | 1 | 2, number | null, number | null, number | null, number | null];
export interface SellHistory { sxV?: number; sxE?: SxCase[]; sxB?: SxCase[] }

const DAY = 86_400_000;
const r1 = (v: number) => Math.round(v * 10) / 10;
const dayNo = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

/** `done` = completed sessions only, oldest first, already adjusted. `bench` = index closes by date. */
export function sellHistory(done: DailyBars, market: ScreenMarket, bench: ReadonlyMap<string, number>): SellHistory {
  const out: SellHistory = { sxV: SELL_HISTORY_VERSION };
  const from = Math.max(0, done.c.length - (SX_SESSIONS + 420));   // the 200-day EMA needs a run-in
  const keep: number[] = [];
  for (let i = from; i < done.c.length; i++) if (done.o[i] > 0 && done.h[i] > 0 && done.l[i] > 0 && done.c[i] > 0) keep.push(i);
  const N = keep.length;
  if (N < 230 || !bench.size) return out;
  const d = keep.map((i) => done.d[i]), c = keep.map((i) => done.c[i]);
  const val = [0]; keep.forEach((i, k) => val.push(val[k] + c[k] * (done.v[i] > 0 ? done.v[i] : 0)));
  const idx = [...bench.keys()].sort(), idxAt = new Map(idx.map((x, i) => [x, i]));
  const read = exitRule(keep.map((i) => ({ t: Date.parse(`${done.d[i]}T00:00:00Z`), o: done.o[i], h: done.h[i], l: done.l[i], c: done.c[i] })));
  const pos = new Map(d.map((x, i) => [x, i]));
  const move = (i: number, h: number): [number, number] | null => {
    if (i + h >= N) return null;
    const a = idxAt.get(d[i]), z = idxAt.get(d[i + h]);
    if (a == null || z == null || z - a > h * 1.3 + 2) return null;   // a long trading halt is not a 20-session result
    const own = (c[i + h] / c[i] - 1) * 100, ix = (bench.get(d[i + h])! / bench.get(d[i])! - 1) * 100;
    return Number.isFinite(own - ix) && Math.abs(own) < 400 ? [r1(own - ix), r1(own)] : null;
  };
  const liquid = (i: number) => i >= 20 && (val[i + 1] - val[i - 19]) / 20 >= SX_MIN_VALUE[market];
  const caseOf = (i: number, ref: 0 | 1 | 2): SxCase => { const m = move(i, 20); return [dayNo(d[i]), ref, move(i, 5)?.[0] ?? null, m?.[0] ?? null, move(i, 60)?.[0] ?? null, m?.[1] ?? null]; };
  const start = Math.max(210, N - SX_SESSIONS), E: SxCase[] = [], B: SxCase[] = [], fired = new Set<number>();
  for (const e of read.history) { const i = pos.get(e.date); if (i == null) continue; for (let k = i; k <= i + 20; k++) fired.add(k); if (i >= start && liquid(i)) E.push(caseOf(i, e.ref === 'EMA50' ? 1 : 2)); }
  for (let i = start; i < N; i++) if (!fired.has(i) && (idxAt.get(d[i]) ?? 1) % SX_GRID === 0 && liquid(i)) B.push(caseOf(i, 0));
  if (E.length) out.sxE = E;
  if (B.length) out.sxB = B;
  return out;
}

export interface SxCell { n: number; signal: number | null; ordinary: number | null; edge: number | null }
export interface SxSummary {
  v: number; market: ScreenMarket; at: string; companies: number; read: number; from: string; to: string;
  /** by horizon: middle result of holding on after a signal, of an ordinary day, and edge = ordinary − signal (positive = selling helped) */
  h: Record<'5' | '20' | '60', SxCell>;
  lagged: number | null;                       // % of signals after which the share lagged the index (20 sessions)
  interval: Interval | null; status: SignalStatus; halfLife: number | null;
  brier: { p: number; brier: number; n: number } | null;
  /** own move 20 sessions after a signal, %: middle case, its 90% interval, and the range 9 of 10 cases fell in */
  move: { mid: number; lo: number; hi: number; p5: number; p95: number; /** % of later cases inside the range set by the earlier ones */ held: number | null; year: number | null } | null;
  verdict: string;
  /** the Home strong-close rule judged the same way, worked out in the same run */
  strong?: ShJudge | null;
}
const sg = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
const iso = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);

export function sellSummary(m: ScreenMarket, all: ReadonlyArray<SellHistory>, companies: number, at: string): SxSummary | null {
  const got = all.filter((x) => x.sxV === SELL_HISTORY_VERSION);
  const E: SxCase[] = [], B: SxCase[] = [];
  for (const x of got) { if (x.sxE) for (const c of x.sxE) E.push(c); if (x.sxB) for (const c of x.sxB) B.push(c); }
  if (!E.length || !B.length) return null;
  let lo = Infinity, hi = -Infinity; for (const c of E) { lo = Math.min(lo, c[0]); hi = Math.max(hi, c[0]); }
  const col = (cs: SxCase[], k: 2 | 3 | 4 | 5): Case[] => cs.filter((c) => c[k] != null).map((c) => [c[0], c[k] as number]);
  const cell = (k: 2 | 3 | 4): SxCell => { const a = col(E, k).map((c) => c[1]), b = col(B, k).map((c) => c[1]), x = medianOf(a), y = medianOf(b); return { n: a.length, signal: x == null ? null : r1(x), ordinary: y == null ? null : r1(y), edge: x == null || y == null ? null : r1(y - x) }; };
  const h = { 5: cell(2), 20: cell(3), 60: cell(4) };
  const e20 = col(E, 3), b20 = col(B, 3), iv = gapInterval(b20, e20);
  const own = iv ? { ...iv, blocks: new Set(e20.map((c) => Math.floor(c[0] / 28))).size } : null;
  const status = statusOf(e20.length, own);
  const mv = col(E, 5), mvals = mv.map((c) => c[1]); let move: SxSummary['move'] = null;
  if (mv.length >= 100) {
    const mid = (lo + hi) / 2, a = mv.filter((c) => c[0] <= mid - 30).map((c) => c[1]), b = mv.filter((c) => c[0] > mid).map((c) => c[1]);
    const held = a.length >= 50 && b.length >= 50 ? Math.round((100 * b.filter((x) => x >= quantile(a, 0.05)! && x <= quantile(a, 0.95)!).length) / b.length) : null;
    const mi = gapInterval(mv, null), yr = medianOf(mv.filter((c) => c[0] > hi - 365).map((c) => c[1]));
    if (mi) move = { mid: r1(medianOf(mvals)!), lo: mi.lo, hi: mi.hi, p5: r1(quantile(mvals, 0.05)!), p95: r1(quantile(mvals, 0.95)!), held, year: yr == null ? null : r1(yr) };
  }
  const s = h[20];
  const lead = status === 'EARLY' ? `Too few separate periods to judge (${e20.length} signals).`
    : status === 'WORKS' ? 'Selling on the signal helped: afterwards these shares did worse than the same kind of share on an ordinary day.'
      : status === 'RETIRED' ? 'Selling on the signal did harm: afterwards these shares did better than on an ordinary day.'
        : 'Selling on the signal made no proven difference to the return.';
  return { v: SELL_HISTORY_VERSION, market: m, at, companies, read: got.length, from: iso(lo), to: iso(hi), h, status, interval: own,
    lagged: e20.length ? Math.round((100 * e20.filter((c) => c[1] < 0).length) / e20.length) : null,
    halfLife: halfLife({ 5: h[5].edge, 20: h[20].edge, 60: h[60].edge }, status === 'WORKS'),
    brier: walkBrier(e20, (v) => v < 0), move,
    verdict: s.signal == null || s.ordinary == null ? lead : `${lead} Middle case after 20 sessions: ${sg(s.signal)} points against the index after a signal, ${sg(s.ordinary)} on an ordinary day.` };
}
export const SELL_HISTORY_KV = (m: ScreenMarket) => `sell-history:v1:${m}`;

/** Expected effect of still holding for 20 sessions, in the holding's money. Hidden when the range did not hold on later cases
 *  (the audit's stop rule: 90% range containing under 80% of later results). */
export function waitingRisk(value: number | null | undefined, s: SxSummary | null | undefined): { mid: number; lo: number; hi: number } | null {
  if (!(Number(value) > 0) || !s?.move || s.move.held == null || s.move.held < 80) return null;
  const f = (p: number) => (value! * p) / 100;
  return { mid: f(s.move.mid), lo: f(s.move.p5), hi: f(s.move.p95) };
}

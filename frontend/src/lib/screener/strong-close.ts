// zzz1409 — STRONG CLOSES: "liquid stocks in Stage 2 / 2A that closed up 4%+ with a DCR above 80%, most liquid first" (Home, both
// markets, and Command Center screen 11). Pure: no fetch, no storage, client-safe.
//
// Every figure describes ONE completed session (never a bar that is still trading):
//   sesD    the session, days since 1970          sesC   its close
//   sesChg  close ÷ previous close − 1, %          sesV   close × shares traded that day (US $ million, India ₹ crore)
//   dcr     daily closing range = (close − low) ÷ (high − low) × 100: 100 = closed on the high, 0 = on the low.
//           A day with one single price (locked at a circuit limit) has no range: 100 when up, 0 when down, else no reading.
//   ma30P   close vs the 30-week average, %        ma30S  that average against 5 weeks earlier, %  (this week's last close counts)
//
// Stage: '2'  = confirmed weekly Stage 2 (lib/stage-analysis, completed weeks), price above a 30-week average that is not falling.
//        '2A' = early: the weekly reading is still Stage 1 (base) but price already trades above the 50-day average and above a
//               30-week average that is not falling — the breakout has not had its two confirming weekly closes yet.
//        Stage 3 / 4 never pass. "Not falling" = the same −1% over 5 weeks band the Stage Analysis uses.
import type { DailyBars } from './tech';
import type { ScreenMarket, ScreenRow } from './types';
import { STAGE_RULES, weeklyBars } from '../stage-analysis';

export const STRONG_CLOSE_VERSION = 2;  // completed EMA reclaim and next-session inputs
export interface StrongCloseFigures extends Pick<ScreenRow, 'reclaimClose' | 'reclaimSeed'> {
  sesD?: number; sesC?: number; sesChg?: number; sesV?: number; sesSh?: number; dcr?: number; ma30P?: number; ma30S?: number; sesVer?: number;
}
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const sig = (v: number, n = 6) => Number(v.toPrecision(n));
const DAY = 86_400_000;

/** Daily closing range, 0–100 (null = cannot be read). */
export function dailyClosingRange(h: number, l: number, c: number, prev: number): number | null {
  if (![h, l, c].every((x) => fin(x) && x > 0) || h < l) return null;
  if (h === l) return fin(prev) && prev > 0 && c !== prev ? (c > prev ? 100 : 0) : null;
  return Math.max(0, Math.min(100, ((c - l) / (h - l)) * 100));
}

/** The figures of the last bar. `done` must hold completed sessions only. */
export function strongCloseFigures(done: DailyBars, market: ScreenMarket): StrongCloseFigures {
  const out: StrongCloseFigures = { sesVer: STRONG_CLOSE_VERSION };
  const L = done.c.length - 1;
  if (L < 1 || !(done.c[L] > 0) || !(done.c[L - 1] > 0)) return out;
  const c = done.c[L], prev = done.c[L - 1];
  out.sesD = Math.floor(Date.parse(`${done.d[L]}T00:00:00Z`) / DAY);
  out.sesC = sig(c, 8);
  out.sesChg = sig((c / prev - 1) * 100);
  if (fin(done.v[L]) && done.v[L] > 0) { out.sesSh = done.v[L]; out.sesV = sig((c * done.v[L]) / (market === 'US' ? 1e6 : 1e7)); }
  const r = dailyClosingRange(done.h[L], done.l[L], c, prev);
  if (r != null) out.dcr = sig(r);
  // 30-week average with this week's last close, and its 5-week slope
  const from = Math.max(0, L - 260);
  const w = weeklyBars({ d: done.d.slice(from), c: done.c.slice(from) }).map((x) => x.c);
  const k = STAGE_RULES.slopeWeeks;
  if (w.length >= 30 + k) {
    const ma = (end: number) => { let s = 0; for (let i = end - 30; i < end; i++) s += w[i]; return s / 30; };
    const now = ma(w.length), was = ma(w.length - k);
    if (now > 0 && was > 0) { out.ma30P = sig((c / now - 1) * 100); out.ma30S = sig((now / was - 1) * 100); }
  }
  return out;
}

/** Version 1 has identical basic figures. Keep the existing Strong Closes list whole during a rolling refill. */
export function strongCloseRowFields(tf: StrongCloseFigures | undefined | null): Partial<ScreenRow> {
  if (!tf || (tf.sesVer !== 1 && tf.sesVer !== STRONG_CLOSE_VERSION) || tf.sesD == null) return {};
  const o: Partial<ScreenRow> = {};
  if (tf.sesVer === STRONG_CLOSE_VERSION && tf.reclaimSeed) o.reclaimSeed = tf.reclaimSeed;
  if (tf.sesVer === STRONG_CLOSE_VERSION && tf.reclaimClose) o.reclaimClose = tf.reclaimClose;
  for (const k of ['sesD', 'sesC', 'sesChg', 'sesV', 'dcr', 'ma30P', 'ma30S'] as const) if (fin(tf[k])) o[k] = tf[k];
  return o;
}

export type StrongStage = '2' | '2A';
export function strongStage(r: ScreenRow): StrongStage | null {
  if (!fin(r.ma30P) || r.ma30P <= 0 || !fin(r.ma30S) || r.ma30S < -STAGE_RULES.flatPct) return null;
  if (r.twSt === 2) return '2';
  return r.twSt === 1 && fin(r.sesC) && fin(r.sma50) && r.sesC > r.sma50 ? '2A' : null;
}

export const STRONG_RULES = {
  chg: 4, dcr: 80,
  /** average traded value, 20 sessions: US $ million, India ₹ crore */
  adv: { US: 50, IN: 20 } as Record<ScreenMarket, number>,
  px: { US: 5, IN: 20 } as Record<ScreenMarket, number>,
} as const;
export const STRONG_LIQ_TEXT: Record<ScreenMarket, string> = { US: '$50M+ traded a day on average', IN: '₹20 Cr+ traded a day on average' };

/** The rule for one company. `minAdv` lets a caller use its own liquidity line. */
export function passesStrongClose(r: ScreenRow, m: ScreenMarket, minAdv: number = STRONG_RULES.adv[m]): boolean {
  const adv = r['adv$'];
  return fin(r.sesChg) && r.sesChg >= STRONG_RULES.chg && fin(r.dcr) && r.dcr > STRONG_RULES.dcr
    && fin(r.sesC) && r.sesC >= STRONG_RULES.px[m] && fin(adv) && adv >= minAdv && strongStage(r) != null;
}

/** The newest session that at least half of the read companies have (a handful of early or late reads never decides the day). */
export function sessionOfRows(rows: readonly ScreenRow[]): { sesD: number; have: number; of: number } | null {
  const n = new Map<number, number>();
  let of = 0;
  for (const r of rows) if (fin(r?.sesD)) { of++; n.set(r.sesD, (n.get(r.sesD) || 0) + 1); }
  if (!of) return null;
  const days = [...n.keys()].sort((a, b) => b - a);
  const best = days.find((d) => (n.get(d) as number) >= of / 2) ?? days.reduce((a, b) => ((n.get(b) as number) > (n.get(a) as number) ? b : a));
  return { sesD: best, have: n.get(best) as number, of };
}

export interface StrongCloseRow { t: string; n: string; stage: StrongStage; weeks: number | null; px: number; chg: number; dcr: number; value: number; adv: number; vsMa30: number; rs: number | null; mc: number | null; ind: string | null }
export interface StrongCloseList { session: string | null; have: number; of: number; universe: number; rows: StrongCloseRow[] }
/** The list for one market: one session, most traded that day first. */
export function strongCloseList(rows: readonly ScreenRow[], m: ScreenMarket): StrongCloseList {
  const s = sessionOfRows(rows);
  if (!s) return { session: null, have: 0, of: 0, universe: rows.length, rows: [] };
  const out = rows.filter((r) => r?.sesD === s.sesD && fin(r.sesV) && passesStrongClose(r, m)).map((r): StrongCloseRow => ({
    t: r.t, n: r.n, stage: strongStage(r) as StrongStage, weeks: r.twWk ?? null, px: r.sesC as number, chg: r.sesChg as number, dcr: r.dcr as number,
    value: r.sesV as number, adv: r['adv$'] as number, vsMa30: r.ma30P as number, rs: r.rsR ?? null, mc: r.mc, ind: r.ind,
  })).sort((a, b) => b.value - a.value || (a.t < b.t ? -1 : 1));
  return { session: new Date(s.sesD * DAY).toISOString().slice(0, 10), have: s.have, of: s.of, universe: rows.length, rows: out };
}

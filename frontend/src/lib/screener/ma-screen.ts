// zzz1501 — the owner's TradingView "MA Screener" (picture of 29 Dec 2026): a strong, large company resting just above its 20-day average.
// Pure. The figures come from the daily bars the screener builds already hold.
import { pxFull, smaOf, type DailyBars } from './tech';

export const MA_SCREEN_ID = 'ma-screener';
export const MA_SCREEN_NAME = 'MA Screener · 20 / 200 day';
/** cap: $ million / ₹ crore */
export const MA_SCREEN_RULES = { above20: 3, above200: 3, rsiM: 55, year: 25, rs: 80, cap: { US: 10_000, IN: 10_000 } } as const;
export const YEAR_PERF_NOTE = 'Performance this year starts again at zero on 1 January, so from January to June the last 12 months are used instead.';

export interface MaFigures { at: string; /** 20-day average, the running day included (as TradingView shows it) */ s20: number | null; /** last full session's volume ÷ the 50 sessions before */ rv: number | null }

export function maFigures(b: DailyBars, session: string): MaFigures | null {
  if (!b.c.length) return null;
  const s20 = smaOf(b.c, 20), i = b.d.lastIndexOf(session);
  let rv: number | null = null;
  if (i >= 50 && b.v[i] > 0) {
    let s = 0;
    for (let k = i - 50; k < i; k++) s += b.v[k];
    if (s > 0) rv = Math.round((b.v[i] / (s / 50)) * 100) / 100;
  }
  return { at: b.d[b.d.length - 1], s20: s20 == null ? null : pxFull(s20), rv };
}

/** January to June: 12 months. July to December: since 1 January. */
export function yearPerf(session: string, ytd: number | null | undefined, year: number | null | undefined): number | null {
  const v = Number(session.slice(5, 7)) <= 6 ? year : ytd;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function maRowFields(t: { ma?: MaFigures | null; sma200?: number | null; perfYTD?: number | null; perf1Y?: number | null } | undefined, session: string, cutoff: string, px?: number | null) {
  if (!t?.ma || t.ma.at < cutoff) return {};
  const yr = yearPerf(t.ma.at, t.perfYTD, t.perf1Y), s20 = t.ma.s20, pct = (a: number, b: number) => Math.round((a / b - 1) * 1e4) / 100;
  const ok = typeof px === 'number' && px > 0;
  return {
    ...(s20 ? { sma20: s20, ...(ok ? { maG20: pct(px, s20) } : {}) } : {}),
    ...(ok && t.sma200 ? { maG200: pct(px, t.sma200) } : {}),
    ...(yr != null ? { yrP: yr } : {}), ...(t.ma.rv != null ? { rvS: t.ma.rv } : {}),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// US PORTFOLIO BOOK — MARKET LENS.                                   (zzz1388)
//
// Pure: book rows + the US stock-screener's slim figures per ticker + the
// S&P 500 day change in, per-holding trend figures and book-level summaries
// out. Value-weighted by each holding's market value in US dollars. A figure
// the screener does not have stays null ("—") and is never counted as 0.
// Description only — no advice.
// ═══════════════════════════════════════════════════════════════════════════

import type { UsBookRow } from './analytics';

export interface SlimFigures {
  px?: number; sma50?: number; sma200?: number; hi52?: number;
  perf3M?: number; perf1Y?: number; rs?: number; twSt?: number; twH?: number; chg?: number;
}

export interface LensRow {
  key: string; ticker: string; name: string | null; mvUsd: number | null; weightPct: number | null;
  dayPct: number | null; pnlPct: number | null;
  perf3M: number | null; perf1Y: number | null; rs: number | null; stage: number | null;
  vs50: number | null; vs200: number | null; offHigh: number | null;
  /** short plain reading of the trend */
  trend: 'strong' | 'ok' | 'weak' | 'broken' | 'unknown';
  inData: boolean;
}

export interface LensSummary {
  covered: number; total: number;
  wDay: number | null; spDay: number | null; vsSp: number | null;
  w3M: number | null; w1Y: number | null; wRs: number | null;
  above50Pct: number | null; above200Pct: number | null;
  stage2Pct: number | null; stage4Pct: number | null;
  nearHighPct: number | null; deepOffHighPct: number | null;
  trendValue: Record<LensRow['trend'], number>;
  notes: string[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
const rel = (a: number | null, b: number | null) => (a != null && b != null && b > 0 ? (a / b - 1) * 100 : null);

export function trendOf(stage: number | null, vs50: number | null, vs200: number | null): LensRow['trend'] {
  if (stage == null && vs200 == null) return 'unknown';
  if (stage === 4 || (vs200 != null && vs200 < -10)) return 'broken';
  if (stage === 2 && (vs50 == null || vs50 >= 0) && (vs200 == null || vs200 >= 0)) return 'strong';
  if ((vs200 != null && vs200 < 0) || stage === 3) return 'weak';
  return 'ok';
}

export function lensRows(rows: UsBookRow[], slim: Record<string, SlimFigures>): LensRow[] {
  return rows.map((r) => {
    const f = r.listing === 'US' ? slim[r.ticker.toUpperCase()] : undefined;
    const px = r.price ?? num(f?.px);
    const sma50 = num(f?.sma50), sma200 = num(f?.sma200), hi = num(f?.hi52);
    const vs50 = r1(rel(px, sma50)), vs200 = r1(rel(px, sma200));
    const offHigh = hi != null && px != null && hi > 0 ? r1(Math.min(0, (px / hi - 1) * 100)) : null;
    const stage = num(f?.twSt);
    return {
      key: r.key, ticker: r.ticker, name: r.name, mvUsd: r.mvUsd, weightPct: r.weightPct,
      dayPct: r.dayChangePct, pnlPct: r.pnlPct,
      perf3M: r1(num(f?.perf3M)), perf1Y: r1(num(f?.perf1Y)), rs: num(f?.rs), stage,
      vs50, vs200, offHigh, trend: trendOf(stage, vs50, vs200), inData: !!f,
    };
  });
}

/** value-weighted average over rows that have the figure */
function wAvg(rows: LensRow[], f: (r: LensRow) => number | null): number | null {
  let s = 0, w = 0;
  for (const r of rows) { const v = f(r); if (v == null || r.mvUsd == null || r.mvUsd <= 0) continue; s += v * r.mvUsd; w += r.mvUsd; }
  return w > 0 ? Math.round((s / w) * 100) / 100 : null;
}
/** The book's own move today: gain in dollars ÷ what the same shares were worth at the last close, as at the top of the page (zzz1447;
 *  weighting by today's value counted the winners too much, so one page showed two figures). */
function bookDay(rows: LensRow[]): number | null {
  let now = 0, before = 0;
  for (const r of rows) { if (r.dayPct == null || r.dayPct <= -100 || r.mvUsd == null || r.mvUsd <= 0) continue; now += r.mvUsd; before += r.mvUsd / (1 + r.dayPct / 100); }
  return before > 0 ? Math.round((now / before - 1) * 10000) / 100 : null;
}
/** share of value (among rows where the test is known) that passes */
function wShare(rows: LensRow[], test: (r: LensRow) => boolean | null): number | null {
  let yes = 0, all = 0;
  for (const r of rows) { const t = test(r); if (t == null || r.mvUsd == null || r.mvUsd <= 0) continue; all += r.mvUsd; if (t) yes += r.mvUsd; }
  return all > 0 ? Math.round((yes / all) * 1000) / 10 : null;
}

export function lensSummary(rows: LensRow[], spDay: number | null): LensSummary {
  const valued = rows.filter((r) => r.mvUsd != null && r.mvUsd > 0);
  const wDay = bookDay(valued);
  const trendValue = { strong: 0, ok: 0, weak: 0, broken: 0, unknown: 0 } as Record<LensRow['trend'], number>;
  for (const r of valued) trendValue[r.trend] += r.mvUsd as number;
  const s: LensSummary = {
    covered: valued.filter((r) => r.inData).length, total: valued.length,
    wDay, spDay, vsSp: wDay != null && spDay != null ? Math.round((wDay - spDay) * 100) / 100 : null,
    w3M: wAvg(valued, (r) => r.perf3M), w1Y: wAvg(valued, (r) => r.perf1Y), wRs: wAvg(valued, (r) => r.rs),
    above50Pct: wShare(valued, (r) => (r.vs50 == null ? null : r.vs50 >= 0)),
    above200Pct: wShare(valued, (r) => (r.vs200 == null ? null : r.vs200 >= 0)),
    stage2Pct: wShare(valued, (r) => (r.stage == null ? null : r.stage === 2)),
    stage4Pct: wShare(valued, (r) => (r.stage == null ? null : r.stage === 4)),
    nearHighPct: wShare(valued, (r) => (r.offHigh == null ? null : r.offHigh >= -10)),
    deepOffHighPct: wShare(valued, (r) => (r.offHigh == null ? null : r.offHigh <= -30)),
    trendValue, notes: [],
  };
  const broken = valued.filter((r) => r.trend === 'broken').sort((a, b) => (b.mvUsd as number) - (a.mvUsd as number));
  if (broken.length) s.notes.push(`${broken.length} holding${broken.length === 1 ? '' : 's'} in a broken trend (Stage 4 or 10%+ under the 200-day): ${broken.slice(0, 6).map((r) => r.ticker).join(', ')}.`);
  const weakRs = valued.filter((r) => r.rs != null && r.rs < 30);
  if (weakRs.length) s.notes.push(`${weakRs.length} holding${weakRs.length === 1 ? '' : 's'} with RS rank under 30 (weaker than 70% of US stocks): ${weakRs.slice(0, 6).map((r) => r.ticker).join(', ')}.`);
  const lagWin = valued.filter((r) => (r.pnlPct ?? 0) > 20 && r.trend === 'broken');
  if (lagWin.length) s.notes.push(`Still in profit but trend broken: ${lagWin.map((r) => r.ticker).join(', ')} — gains at risk.`);
  const missing = valued.filter((r) => !r.inData).map((r) => r.ticker);
  if (missing.length) s.notes.push(`Not in our US screener data (non-US listing or too new): ${missing.join(', ')}.`);
  return s;
}

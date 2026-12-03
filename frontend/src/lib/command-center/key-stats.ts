// zzz1321 — the Command Center's key-numbers strip for the chosen stock: what a decision needs at a glance (TradingView shows these
// in its data window / symbol info). All from the screener snapshot row (live price laid over while the market is open). Pure.
import type { ScreenRow } from '@/lib/screener/types';
import { ruleOf40Usable } from '@/lib/screener/pine';

export interface KeyStat { k: string; v: string; tone?: 'good' | 'bad' | 'warn'; tip?: string; /** zzz1325 — 'fund' = fundamentals row */ g?: 'fund' }
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pct = (v: number, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}%`;
const DAY = 86_400_000;

function money(v: number, m: 'US' | 'IN'): string {   // $ million / ₹ crore
  if (m === 'US') return v >= 1000 ? `$${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}B` : `$${Math.round(v)}M`;
  return `₹${Math.round(v).toLocaleString('en-IN')} Cr`;
}
function dayText(d: number): string {
  return new Date(d * DAY).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
}
const STAGE: Record<number, string> = { 1: '1 · base', 2: '2 · uptrend', 3: '3 · topping', 4: '4 · downtrend' };

export function keyStats(r: ScreenRow, m: 'US' | 'IN', rs: number | null, now: Date = new Date()): KeyStat[] {
  const a = r as any;
  const out: KeyStat[] = [];
  if (fin(r.chg)) out.push({ k: 'Today', v: pct(r.chg, 2), tone: r.chg >= 0 ? 'good' : 'bad' });
  if (fin(r.px) && fin(a.hi52) && a.hi52 > 0) {
    const off = (r.px / a.hi52 - 1) * 100;
    out.push({ k: 'From 52w high', v: off >= -0.5 ? 'at high' : pct(off), tone: off >= -10 ? 'good' : off <= -30 ? 'bad' : undefined, tip: `52-week high ${a.hi52}` });
  }
  const ma = (k: string, v: unknown) => {
    if (!fin(r.px) || !fin(v) || v <= 0) return;
    const d = (r.px / v - 1) * 100;
    out.push({ k, v: pct(d), tone: d >= 0 ? (d > 25 ? 'warn' : 'good') : 'bad', tip: d > 25 ? 'Stretched far above the line' : undefined });
  };
  ma('vs 50-day', r.sma50);
  ma('vs 200-day', r.sma200);
  if (rs != null) out.push({ k: 'RS rank', v: String(rs), tone: rs >= 80 ? 'good' : rs < 40 ? 'bad' : undefined, tip: 'Relative strength 1–99 within this market' });
  const st = fin(a.twSt) ? a.twSt : fin(a.stage) ? a.stage : null;
  if (!fin(a.twSt)) out.push({ k: 'Weekly stage', v: 'Unknown', tone: 'warn', tip: 'No confirmed weekly Stage 2 reading; excluded from strict Screen 03' });
  if (st) out.push({ k: 'Stage', v: STAGE[st] || String(st), tone: st === 2 ? (a.twH === 0 ? 'warn' : 'good') : st === 4 ? 'bad' : st === 3 ? 'warn' : undefined, tip: a.twH === 0 ? 'Stage 2 but weakening' : fin(a.twWk) ? `${a.twWk} weeks in stage` : undefined });
  if (fin(a.rvol)) out.push({ k: 'Rel. volume', v: `${a.rvol.toFixed(2)}×`, tone: a.rvol >= 1.5 ? 'good' : undefined, tip: 'Last session volume ÷ 50-session average (low during the session)' });
  if (fin(a['adv$'])) out.push({ k: 'Traded / day', v: money(a['adv$'], m), tone: (m === 'US' ? a['adv$'] < 3 : a['adv$'] < 3) ? 'warn' : undefined, tip: 'Average daily traded value, 20 sessions' });
  if (fin(a.adrP)) out.push({ k: 'ADR', v: `${a.adrP.toFixed(1)}%`, tip: 'Average daily range, 20 sessions — size the stop with it' });
  if (fin(a.rsi)) out.push({ k: 'RSI', v: a.rsi.toFixed(0), tone: a.rsi >= 75 ? 'warn' : a.rsi <= 30 ? 'bad' : undefined });
  if (fin(r.mc)) out.push({ k: 'Mkt cap', v: money(r.mc, m) });
  // zzz1325 — fundamentals are ALWAYS shown (in their own row, `g: 'fund'`): a blank says "—" with why, so a missing figure is
  // never mistaken for a figure the strip forgot. Growth first, then margins / returns, then valuation and balance sheet.
  const F = (k: string, v: string | null, tone?: KeyStat['tone'], tip?: string) =>
    out.push({ k, v: v ?? '—', tone: v == null ? undefined : tone, tip: v == null ? `${tip ? tip + ' — ' : ''}not in our data for this company` : tip, g: 'fund' });
  const gr = (k: string, v: unknown, good: number, tip: string) => F(k, fin(v) ? pct(v, 0) : null, fin(v) ? (v >= good ? 'good' : v < 0 ? 'bad' : undefined) : undefined, tip);
  const mg = (k: string, v: unknown, good: number, bad: number, tip: string) => F(k, fin(v) ? `${v.toFixed(0)}%` : null, fin(v) ? (v >= good ? 'good' : v < bad ? 'bad' : undefined) : undefined, tip);
  gr('Sales Q YoY', r.revQYoY, 20, 'Revenue, latest quarter vs the same quarter a year ago');
  gr('Sales TTM YoY', a.revTTMYoY, 20, 'Revenue, last 4 quarters vs the 4 before');
  gr('Gross profit Q YoY', a.gpQYoY, 20, 'Gross profit, latest quarter vs a year ago');
  gr('Gross profit FY YoY', a.gpAYoY, 20, 'Gross profit, latest full year vs the year before');
  if (fin(r.ebitdaAYoY) || !fin(a.ebitdaTTMYoY)) gr('EBITDA FY YoY', r.ebitdaAYoY, 20, 'EBITDA, latest full year vs the year before');
  else gr('EBITDA TTM YoY', a.ebitdaTTMYoY, 20, 'EBITDA, last 4 quarters vs the 4 before');
  gr('EPS Q YoY', r.epsQYoY, 25, 'Diluted EPS, latest quarter vs a year ago');
  gr('EPS TTM YoY', a.epsTTMYoY, 25, 'Diluted EPS, last 4 quarters vs the 4 before');
  mg('Gross margin', a.gmFY, 40, 15, 'Gross margin, latest full year');
  const opm = fin(r.opmTTM) ? r.opmTTM : a.opmFY;
  const opmMove = fin(r.opmTTM) && fin(a.opmFY) ? r.opmTTM - a.opmFY : null;
  F('OPM', fin(opm) ? `${opm.toFixed(0)}%${opmMove != null && Math.abs(opmMove) >= 0.5 ? ` (${opmMove > 0 ? '+' : ''}${opmMove.toFixed(1)} pt)` : ''}` : null,
    fin(opm) ? (opmMove != null && opmMove <= -1 ? 'warn' : opm >= 15 ? 'good' : opm < 0 ? 'bad' : undefined) : undefined,
    fin(r.opmTTM) ? 'Operating margin, last 4 quarters (change vs the last full year in brackets)' : 'Operating margin, latest full year');
  // Require a known, reasonably recent fiscal end before showing a cash-flow figure.
  // Never combine a current revenue growth rate with an obsolete FCF margin.
  const recent = (end: unknown) => {
    if (typeof end !== 'string') return false;
    const t = Date.parse(end);
    return Number.isFinite(t) && t <= now.getTime() && now.getTime() - t <= 456 * DAY;
  };
  const ttmFcf = fin(a.fcfmT) && recent(a.fcfmTAt);
  const fyFcf = fin(a.fcfmTTM) && recent(a.fcfmAt);
  const fcf = ttmFcf ? a.fcfmT : fyFcf ? a.fcfmTTM : null;
  mg('FCF margin', fcf, 10, 0, ttmFcf ? 'FCF margin, trailing 12 months' : fyFcf ? 'FCF margin, latest full year' : 'FCF unavailable or fiscal period stale');
  mg('ROCE', fin(a.roceTTM) ? a.roceTTM : a.roceFY, 20, 8, 'Return on capital employed');
  mg('ROE', fin(a.roeTTM) ? a.roeTTM : a.roeFY, 18, 5, 'Return on equity');
  const r40 = fin(fcf) && fin(r.revQYoY) && ruleOf40Usable(r.revQYoY, fcf) ? fcf + r.revQYoY : null;
  F('Rule of 40', r40 != null ? r40.toFixed(0) : null, r40 != null ? (r40 >= 40 ? 'good' : r40 < 20 ? 'bad' : undefined) : undefined, 'Quarterly revenue growth + FCF margin');
  F('P/E', fin(a.pe) ? a.pe.toFixed(0) : null, fin(a.pe) && a.pe > 80 ? 'warn' : undefined, 'Price ÷ last 4 quarters\' earnings (none for loss-makers)');
  F('P/S', fin(r.ps) ? r.ps.toFixed(1) : null, fin(r.ps) && r.ps > 15 ? 'warn' : undefined, 'Price ÷ last 4 quarters\' sales');
  F('Debt / equity', fin(r.de) ? (r.de >= 50 ? 'n/m' : r.de.toFixed(2)) : null, fin(r.de) ? (r.de > 1 ? 'bad' : r.de <= 0.3 ? 'good' : undefined) : undefined, 'Latest quarter');
  if (m === 'IN') F('Promoter', fin(a.prom) ? `${a.prom.toFixed(0)}%` : null, fin(a.prom) && a.prom < 30 ? 'warn' : undefined, 'Promoter holding, latest quarter');
  if (fin(a.earnD)) {
    const ago = Math.round(now.getTime() / DAY - a.earnD);
    out.push({ k: 'Last results', v: ago <= 0 ? 'today' : `${dayText(a.earnD)} (${ago}d)`, tip: 'Most recent results date — next one is usually about 91 days later' });
  }
  if (fin(r.ipoD) && now.getTime() / DAY - r.ipoD < 730) out.push({ k: 'Listed', v: dayText(r.ipoD), tip: 'First trading day' });
  const ind = r.ind || r.sec;
  if (ind) out.push({ k: 'Industry', v: ind.length > 26 ? `${ind.slice(0, 25)}…` : ind, tip: ind });
  return out;
}

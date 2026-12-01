// zzz1321 — the Command Center's key-numbers strip for the chosen stock: what a decision needs at a glance (TradingView shows these
// in its data window / symbol info). All from the screener snapshot row (live price laid over while the market is open). Pure.
import type { ScreenRow } from '@/lib/screener/types';

export interface KeyStat { k: string; v: string; tone?: 'good' | 'bad' | 'warn'; tip?: string }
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
  if (st) out.push({ k: 'Stage', v: STAGE[st] || String(st), tone: st === 2 ? (a.twH === 0 ? 'warn' : 'good') : st === 4 ? 'bad' : st === 3 ? 'warn' : undefined, tip: a.twH === 0 ? 'Stage 2 but weakening' : fin(a.twWk) ? `${a.twWk} weeks in stage` : undefined });
  if (fin(a.rvol)) out.push({ k: 'Rel. volume', v: `${a.rvol.toFixed(2)}×`, tone: a.rvol >= 1.5 ? 'good' : undefined, tip: 'Last session volume ÷ 50-session average (low during the session)' });
  if (fin(a['adv$'])) out.push({ k: 'Traded / day', v: money(a['adv$'], m), tone: (m === 'US' ? a['adv$'] < 3 : a['adv$'] < 3) ? 'warn' : undefined, tip: 'Average daily traded value, 20 sessions' });
  if (fin(a.adrP)) out.push({ k: 'ADR', v: `${a.adrP.toFixed(1)}%`, tip: 'Average daily range, 20 sessions — size the stop with it' });
  if (fin(a.rsi)) out.push({ k: 'RSI', v: a.rsi.toFixed(0), tone: a.rsi >= 75 ? 'warn' : a.rsi <= 30 ? 'bad' : undefined });
  if (fin(r.mc)) out.push({ k: 'Mkt cap', v: money(r.mc, m) });
  const pc = (k: string, v: unknown, good: number, bad: number, tip?: string) => { if (fin(v)) out.push({ k, v: `${v.toFixed(0)}%`, tone: v >= good ? 'good' : v < bad ? 'bad' : undefined, tip }); };
  pc('Gross margin', a.gmFY, 40, 15, 'Gross margin, latest full year');
  pc('OPM', fin(r.opmTTM) ? r.opmTTM : a.opmFY, 15, 0, fin(r.opmTTM) ? 'Operating margin, last 4 quarters' : 'Operating margin, latest full year');
  pc('FCF margin', fin(a.fcfmT) ? a.fcfmT : a.fcfmTTM, 10, 0, fin(a.fcfmT) ? 'FCF margin, trailing 12 months' : 'FCF margin, latest full year');
  pc('ROCE', fin(a.roceTTM) ? a.roceTTM : a.roceFY, 20, 8);
  if (fin(a.r40)) out.push({ k: 'Rule of 40', v: a.r40.toFixed(0), tone: a.r40 >= 40 ? 'good' : a.r40 < 20 ? 'bad' : undefined, tip: 'Quarterly revenue growth + FCF margin' });
  if (fin(a.pe)) out.push({ k: 'P/E', v: a.pe.toFixed(0), tone: a.pe > 80 ? 'warn' : undefined });
  if (fin(r.de)) out.push({ k: 'Debt / equity', v: r.de >= 50 ? 'n/m' : r.de.toFixed(2), tone: r.de > 1 ? 'bad' : r.de <= 0.3 ? 'good' : undefined });
  if (m === 'IN' && fin(a.prom)) out.push({ k: 'Promoter', v: `${a.prom.toFixed(0)}%`, tone: a.prom < 30 ? 'warn' : undefined });
  if (fin(r.revQYoY)) out.push({ k: 'Sales Q YoY', v: pct(r.revQYoY, 0), tone: r.revQYoY >= 20 ? 'good' : r.revQYoY < 0 ? 'bad' : undefined });
  if (fin(r.epsQYoY)) out.push({ k: 'EPS Q YoY', v: pct(r.epsQYoY, 0), tone: r.epsQYoY >= 25 ? 'good' : r.epsQYoY < 0 ? 'bad' : undefined });
  if (fin(a.revTTMYoY)) out.push({ k: 'Sales TTM YoY', v: pct(a.revTTMYoY, 0), tone: a.revTTMYoY >= 20 ? 'good' : a.revTTMYoY < 0 ? 'bad' : undefined });
  if (fin(a.gpQYoY)) out.push({ k: 'Gross profit Q YoY', v: pct(a.gpQYoY, 0), tone: a.gpQYoY >= 20 ? 'good' : a.gpQYoY < 0 ? 'bad' : undefined });
  if (fin(a.earnD)) {
    const ago = Math.round(now.getTime() / DAY - a.earnD);
    out.push({ k: 'Last results', v: ago <= 0 ? 'today' : `${dayText(a.earnD)} (${ago}d)`, tip: 'Most recent results date — next one is usually about 91 days later' });
  }
  if (fin(r.ipoD) && now.getTime() / DAY - r.ipoD < 730) out.push({ k: 'Listed', v: dayText(r.ipoD), tip: 'First trading day' });
  const ind = r.ind || r.sec;
  if (ind) out.push({ k: 'Industry', v: ind.length > 26 ? `${ind.slice(0, 25)}…` : ind, tip: ind });
  return out;
}

// zzz948 — price-based figures for the screener, from daily bars (open / high / low / close / volume, oldest first). Pure, no
// network: the builds (us-build.ts / in-build.ts) download the bars and keep only the numbers worked out here.
//
// The formulas follow TradingView's, checked against its screener on NVDA / RELIANCE (7 Oct 2026):
//   • RSI 14 = Wilder's RSI (averages started with a plain mean of the first 14 moves, then smoothed 13/14 + 1/14);
//     weekly / monthly RSI use one close per week / month (the current, unfinished week / month counts with today's close);
//   • ATR % 14 = Wilder-smoothed true range ÷ today's close × 100 (zzz1044b: lib/atr.ts, TradingView's ta.atr — first bar's
//     true range = high − low, the same ATR the chart and the trader setups use);
//   • average day range % = mean over 20 days of (high ÷ low − 1) × 100;
//   • EMA = exponential average started from a plain mean of the first n closes;
//   • performance = today's close against the OPEN of the last session on or before 7 / 30 / 90 / 180 / 365 / 1825 days ago;
//     YTD against the open of this year's first session; All against the first open in the data (5 years at most here);
//   • change 1W = against the close of the last day of the previous calendar week (Mon–Sun week);
//   • average volume n days = mean of the last n daily volumes (today included); volume 1W = this calendar week's volume so far.

import { atrLast } from '../atr';
import { marketDate, phaseAt, sessionCloseUtc } from '../exchange-calendar';

export interface DailyBars {
  d: string[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[];
  /** Dates whose high or low was synthesized or clamped by the chart parser. */
  missingRanges?: string[];
  /** A daily bar from quote metadata, with its source timestamp (zero if unavailable). */
  quoteTime?: { date: string; ms: number };
}

export interface TechFigures {
  d: string | null;                 // date of the last bar
  sma21: number | null; sma50: number | null; sma100: number | null; sma150: number | null; sma200: number | null;
  ema10: number | null; ema21: number | null; ema50: number | null;
  /** zzz1048b — EMA 200 (the TradingView files carried it; USA Multibagger / Fundamentals read it) */
  ema200?: number | null;
  rsi: number | null; rsiW: number | null; rsiM: number | null;
  atrP: number | null; adrP: number | null; chgOpen: number | null;
  chg1W: number | null; perf1W: number | null; perf1M: number | null; perf3M: number | null; perf6M: number | null;
  perfYTD: number | null; perf1Y: number | null; perf5Y: number | null; perfAll: number | null;
  avgVol10: number | null; avgVol30: number | null; avgVol60: number | null; vol1W: number | null;
  hi52: number | null;
  /** zzz1238 — screener.in query fields: 52-week low, highest high in the history held (≤ 5 years), average volume over the last
   *  week / month / year (5 / 21 / 250 sessions), and yesterday's 50 / 200-day averages (golden cross) */
  lo52?: number | null; hiAll?: number | null; avgVol5?: number | null; avgVol21?: number | null; avgVol250?: number | null;
  sma50P?: number | null; sma200P?: number | null;
  /** zzz969 — last bar's close; change over the last 5 trading sessions (not 7 calendar days) */
  close?: number | null; perf5D?: number | null;
  /** zzz996 — the previous bar's close (to tell a quote that is a session behind) */
  prevClose?: number | null;
  prevD?: string | null; // actual preceding daily candle date, for point-in-time return tracking
  /** zzz998 — the close two bars back: with prevClose it gives the PREVIOUS session's change, the evidence that a quote is a
   *  session behind (its change % matches that session's, not today's). 6 significant digits, like prevClose. */
  prev2Close?: number | null;
}

/** zzz969 / zzz998 — the US regular session (Mon–Fri 9:30–16:00 New York time; holidays not checked — a holiday build simply has no
 *  live price). Pure; lives here (not in us-build) so the client-safe pine.ts can use it. */
export function usSessionOpen(now = new Date()): boolean {
  // zzz1107 (deep audit N05) — the exchange calendar: holidays, the 13:00 early closes and New York summer time
  return phaseAt('US', now) === 'regular';
}

/** zzz1003 (PS-03) — is a daily bar dated `lastDate` today's UNFINISHED session at `now`? True when `lastDate` is the market's
 *  local date of `now` and that session's regular close has not happened yet. zzz1107 (deep audit N05): the close comes from the
 *  exchange calendar (lib/exchange-calendar sessionCloseUtc) — 16:00 New York, 13:00 on an early close (27 Nov 2026), 15:30 IST —
 *  so a completed early-close day is no longer held back as "live". A bar dated a day the calendar has no session for keeps the
 *  ordinary close time. This is the exchange clock only; a provider's own "partial" flag is checked separately (pine techEntry).
 *  Pure; client-safe. */
export function liveSessionBar(lastDate: string | null | undefined, market: 'US' | 'IN', now = new Date()): boolean {
  if (!lastDate) return false;
  if (marketDate(market, now) !== lastDate) return false;
  const close = sessionCloseUtc(market, lastDate);
  if (close != null) return now.getTime() < close;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: market === 'US' ? 'America/New_York' : 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now).map((x) => [x.type, x.value]));
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const m = (Number(p.hour) % 24) * 60 + Number(p.minute);
  return m < (market === 'US' ? 960 : 930);
}

/** zzz1003 (PS-07) — the history every price figure, the daily and the weekly pattern scans read: the last 5 years + 25 days (what
 *  the build used to download). The download is now ~10 years for the monthly scan; these readings are unchanged. */
export const TECH_FIGURE_DAYS = 5 * 365 + 25;
/** zzz1003 — the bars dated within `days` calendar days of the LAST bar (oldest first; the same arrays when nothing is cut). */
export function recentBars(b: DailyBars, days: number): DailyBars {
  const n = b.d.length;
  if (!n) return b;
  const t = new Date(`${b.d[n - 1]}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - days);
  const from = t.toISOString().slice(0, 10);
  let i = 0;
  while (i < n && b.d[i] < from) i++;
  return i === 0 ? b : { ...b, d: b.d.slice(i), o: b.o.slice(i), h: b.h.slice(i), l: b.l.slice(i), c: b.c.slice(i), v: b.v.slice(i) };
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r2 = (v: number) => Math.round(v * 100) / 100;

export function smaOf(c: readonly number[], n: number): number | null {
  if (c.length < n || n <= 0) return null;
  let s = 0;
  for (let i = c.length - n; i < c.length; i++) s += c[i];
  return s / n;
}
export function emaOf(c: readonly number[], n: number): number | null {
  if (c.length < n || n <= 0) return null;
  let e = 0;
  for (let i = 0; i < n; i++) e += c[i];
  e /= n;
  const k = 2 / (n + 1);
  for (let i = n; i < c.length; i++) e = c[i] * k + e * (1 - k);
  return e;
}
/** Wilder's RSI over closes (needs n + 1 closes). */
export function rsiOf(c: readonly number[], n = 14): number | null {
  if (c.length < n + 1) return null;
  let up = 0, dn = 0;
  for (let i = 1; i <= n; i++) { const ch = c[i] - c[i - 1]; if (ch > 0) up += ch; else dn -= ch; }
  up /= n; dn /= n;
  for (let i = n + 1; i < c.length; i++) {
    const ch = c[i] - c[i - 1];
    up = (up * (n - 1) + (ch > 0 ? ch : 0)) / n;
    dn = (dn * (n - 1) + (ch < 0 ? -ch : 0)) / n;
  }
  if (dn === 0) return up === 0 ? 50 : 100;
  return 100 - 100 / (1 + up / dn);
}
/** Wilder-smoothed true range (TradingView's ta.atr, first bar = high − low) as % of the last close.
 *  zzz1044b (F05): the shared lib/atr.ts implementation — the same ATR the chart and the trader setups show. */
export function atrPctOf(h: readonly number[], l: readonly number[], c: readonly number[], n = 14): number | null {
  const len = c.length;
  if (len < n) return null;
  const atr = atrLast(h, l, c, n);
  const last = c[len - 1];
  return Number.isFinite(atr) && last > 0 ? (atr / last) * 100 : null;
}
export function adrPctOf(h: readonly number[], l: readonly number[], n = 20): number | null {
  if (h.length < n) return null;
  let s = 0;
  for (let i = h.length - n; i < h.length; i++) { if (!(l[i] > 0)) return null; s += h[i] / l[i] - 1; }
  return (s / n) * 100;
}

/** Index of the last bar dated on or before `iso` (bars are oldest first), or -1. */
function lastOnOrBefore(d: readonly string[], iso: string): number {
  let lo = 0, hi = d.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] <= iso) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}
const isoShift = (iso: string, days: number, months = 0, years = 0): string => {
  const t = new Date(`${iso}T00:00:00Z`);
  if (years) t.setUTCFullYear(t.getUTCFullYear() - years);
  if (months) t.setUTCMonth(t.getUTCMonth() - months);
  if (days) t.setUTCDate(t.getUTCDate() - days);
  return t.toISOString().slice(0, 10);
};
/** Monday of the ISO week holding `iso`. */
export function weekStart(iso: string): string {
  const t = new Date(`${iso}T00:00:00Z`);
  const wd = (t.getUTCDay() + 6) % 7;   // Mon = 0
  t.setUTCDate(t.getUTCDate() - wd);
  return t.toISOString().slice(0, 10);
}
/** One close per period (the last close in each week / month). */
export function periodCloses(d: readonly string[], c: readonly number[], by: 'W' | 'M'): number[] {
  const out: number[] = [];
  let key = '';
  for (let i = 0; i < d.length; i++) {
    const k = by === 'W' ? weekStart(d[i]) : d[i].slice(0, 7);
    if (k !== key) { out.push(c[i]); key = k; } else out[out.length - 1] = c[i];
  }
  return out;
}

/** zzz1106 (deep audit N02) — price-LEVEL figures (moving averages, 52-week high, close) are kept at full precision (12 significant
 *  digits, only float noise removed): rounding them to 2 decimals made SMA 50 100.0002 and SMA 200 100.00005 both "100.00", so
 *  "SMA 50 above SMA 200" turned false. Percentages keep 2 decimals. TECH_FIGURES_VERSION marks entries read with this rule; an
 *  older entry keeps being used until its company is read again (tech-fetch re-reads them after the due ones). */
export const TECH_FIGURES_VERSION = 4;   // zzz1238: + lo52, hiAll, avgVol5/21/250, sma50P/sma200P · zzz1310d: + IPO / Earnings VWAP
export const PRICE_LEVEL_KEYS: readonly string[] = ['sma20', 'sma21', 'sma50', 'sma100', 'sma150', 'sma200', 'ema10', 'ema21', 'ema50', 'ema200', 'hi52', 'close', 'px', 'prevClose', 'prev2Close', 'avwapIpo', 'avwapErn'];
export const pxFull = (v: number) => Number(v.toPrecision(12));

const pct = (a: number, b: number | null | undefined) => (fin(b) && b > 0 ? r2((a / b - 1) * 100) : null);

export function techFigures(b: DailyBars): TechFigures {
  const n = b.c.length;
  const out: TechFigures = {
    d: n ? b.d[n - 1] : null, sma21: null, sma50: null, sma100: null, sma150: null, sma200: null, ema10: null, ema21: null, ema50: null, ema200: null,
    rsi: null, rsiW: null, rsiM: null, atrP: null, adrP: null, chgOpen: null, chg1W: null, perf1W: null, perf1M: null, perf3M: null, perf6M: null,
    perfYTD: null, perf1Y: null, perf5Y: null, perfAll: null, avgVol10: null, avgVol30: null, avgVol60: null, vol1W: null, hi52: null,
    close: null, perf5D: null,
  };
  if (!n) return out;
  const c = b.c, last = c[n - 1], today = b.d[n - 1];
  const rr = (v: number | null) => (v == null ? null : r2(v));
  const pf = (v: number | null) => (v == null || !Number.isFinite(v) ? null : pxFull(v));   // zzz1106 — price levels: full precision
  out.sma21 = pf(smaOf(c, 21)); out.sma50 = pf(smaOf(c, 50)); out.sma100 = pf(smaOf(c, 100)); out.sma150 = pf(smaOf(c, 150)); out.sma200 = pf(smaOf(c, 200));
  out.ema10 = pf(emaOf(c, 10)); out.ema21 = pf(emaOf(c, 21)); out.ema50 = pf(emaOf(c, 50)); out.ema200 = c.length >= 200 ? pf(emaOf(c, 200)) : null;
  out.rsi = rr(rsiOf(c)); out.rsiW = rr(rsiOf(periodCloses(b.d, c, 'W'))); out.rsiM = rr(rsiOf(periodCloses(b.d, c, 'M')));
  out.atrP = rr(atrPctOf(b.h, b.l, c)); out.adrP = rr(adrPctOf(b.h, b.l));
  out.chgOpen = b.o[n - 1] > 0 ? r2((last / b.o[n - 1] - 1) * 100) : null;
  const ws = weekStart(today);
  const prevWeekEnd = lastOnOrBefore(b.d, isoShift(ws, 1));
  out.chg1W = prevWeekEnd >= 0 ? pct(last, c[prevWeekEnd]) : null;
  // TradingView: today's close against the OPEN of the last session on or before today − 7 / 30 / 90 / 180 / 365 / 1825 days
  // (a company listed after that date: since its first session, as TradingView does)
  const perfDays = (days: number) => {
    const target = isoShift(today, days);
    const i = Math.max(0, lastOnOrBefore(b.d, target));
    return i >= 0 && i < n - 1 ? pct(last, b.o[i]) : null;
  };
  out.perf1W = perfDays(7); out.perf1M = perfDays(30); out.perf3M = perfDays(90); out.perf6M = perfDays(180);
  out.perf1Y = perfDays(365); out.perf5Y = perfDays(1825);
  const ys = lastOnOrBefore(b.d, `${Number(today.slice(0, 4)) - 1}-12-31`) + 1;   // first session of this year
  out.perfYTD = ys >= 0 && ys < n ? pct(last, b.o[ys]) : null;   // a listing this year: since its first available session
  out.perfAll = n > 1 ? pct(last, b.o[0]) : null;
  const avg = (k: number) => (n >= k ? Math.round(b.v.slice(n - k).reduce((a, x) => a + x, 0) / k) : null);
  out.avgVol10 = avg(10); out.avgVol30 = avg(30); out.avgVol60 = avg(60);
  let wv = 0;
  for (let i = n - 1; i >= 0 && b.d[i] >= ws; i--) wv += b.v[i];
  out.vol1W = wv;
  const from = isoShift(today, 0, 0, 1);
  let hi = -Infinity;
  for (let i = n - 1; i >= 0 && b.d[i] > from; i--) hi = Math.max(hi, b.h[i]);
  out.hi52 = Number.isFinite(hi) ? pxFull(hi) : null;
  // zzz1238
  let lo = Infinity;
  for (let i = n - 1; i >= 0 && b.d[i] > from; i--) if (b.l[i] > 0) lo = Math.min(lo, b.l[i]);
  out.lo52 = Number.isFinite(lo) ? pxFull(lo) : null;
  let ha = -Infinity;
  for (let i = 0; i < n; i++) ha = Math.max(ha, b.h[i]);
  out.hiAll = Number.isFinite(ha) ? pxFull(ha) : null;
  out.avgVol5 = avg(5); out.avgVol21 = avg(21); out.avgVol250 = avg(250);
  out.sma50P = n > 50 ? pf(smaOf(c.slice(0, -1), 50)) : null;
  out.sma200P = n > 200 ? pf(smaOf(c.slice(0, -1), 200)) : null;
  out.close = pxFull(last);
  const p6 = (v: number) => (fin(v) ? Number(v.toPrecision(6)) : null);
  out.prevClose = n > 1 ? p6(c[n - 2]) : null;
  out.prevD = n > 1 ? b.d[n-2] : null;
  out.prev2Close = n > 2 ? p6(c[n - 3]) : null;
  out.perf5D = n > 5 ? pct(last, c[n - 6]) : null;
  return out;
}

/** zzz969 — the price figures as of the last COMPLETED session, for a history whose last bar is today's unfinished session. */
export function closedFigures(b: DailyBars): Record<string, number | null> | null {
  const n = b.c.length;
  if (n < 3) return null;
  const cut: DailyBars = { d: b.d.slice(0, -1), o: b.o.slice(0, -1), h: b.h.slice(0, -1), l: b.l.slice(0, -1), c: b.c.slice(0, -1), v: b.v.slice(0, -1) };
  const f = techFigures(cut);
  const out: Record<string, number | null> = {};
  for (const k of ['sma21', 'sma50', 'sma100', 'sma150', 'sma200', 'ema10', 'ema21', 'ema50', 'ema200', 'rsi', 'atrP', 'adrP', 'chgOpen', 'chg1W', 'perf1W', 'perf1M', 'perf3M', 'perf6M', 'perfYTD', 'perf1Y', 'perf5D', 'avgVol10', 'avgVol30', 'avgVol60', 'hi52'] as const) out[k] = (f as any)[k] ?? null;
  out.px = f.close ?? null;
  out.chg = cut.c.length > 1 ? r2((cut.c[cut.c.length - 1] / cut.c[cut.c.length - 2] - 1) * 100) : null;
  out.vol = cut.v[cut.v.length - 1] ?? null;
  return out;
}

/** One NSE daily price file for one company: [close, previous close, volume, open, high, low, delivery %] (open/high/low may be
 *  missing in files saved before zzz948). zzz1046a — delivery % (DELIV_PER) is appended at index 6 so nothing before it moves; when
 *  the file has a delivery % but no open / high / low, those three are null (positions kept). Files saved before zzz1046a have no
 *  index 6. */
export type NseDay = [number, number, number, (number | null)?, (number | null)?, (number | null)?, (number | null)?];
/** How far back a session missing from Yahoo's list is filled from NSE's file (calendar days). */
const GAP_FILL_DAYS = 10;
/** India: Yahoo's history with NSE's own figures laid over it for the days we hold NSE's daily price files. NSE's close is the
 *  official closing price (an average of the last half hour) — what TradingView uses — while Yahoo keeps the last trade; volumes
 *  differ too. A day whose NSE close is more than 3% from Yahoo's is left alone (Yahoo has adjusted it for a later split or bonus). */
export function overlayNse(b: DailyBars, days: ReadonlyArray<{ date: string; day: NseDay | undefined }>): DailyBars {
  const idx = new Map<string, number>();
  b.d.forEach((d, i) => idx.set(d, i));
  const out: DailyBars = { ...b, d: b.d.slice(), o: b.o.slice(), h: b.h.slice(), l: b.l.slice(), c: b.c.slice(), v: b.v.slice() };
  const extra: Array<{ d: string; o: number; h: number; l: number; c: number; v: number }> = [];
  const gaps: typeof extra = [];
  const lastD = b.d[b.d.length - 1] || '';
  for (const { date, day } of days) {
    if (!day || !fin(day[0]) || day[0] <= 0) continue;
    const [c, , v, o, h, l] = day;
    const ohl = fin(o) && o > 0 && fin(h) && h > 0 && fin(l) && l > 0;
    const bar = { o: ohl ? (o as number) : c, h: ohl ? Math.max(h as number, c) : c, l: ohl ? Math.min(l as number, c) : c, c, v: fin(v) ? v : 0 };
    const i = idx.get(date);
    if (i != null) {
      if (Math.abs(c / out.c[i] - 1) > 0.03) continue;
      // A replacement range is usable only if the official close lies inside it.
      // Keep the chart's existing clamping behavior separate from the alert's inputs.
      if ((ohl && (h < c || l > c)) || (!ohl && (out.h[i] < c || out.l[i] > c))) {
        out.missingRanges = [...(out.missingRanges ?? []), date];
      } else if (ohl) {
        if (out.quoteTime?.date === date) delete out.quoteTime;
        if (out.missingRanges?.includes(date)) out.missingRanges = out.missingRanges.filter(d => d !== date);
      }
      if (ohl) { out.o[i] = bar.o; out.h[i] = bar.h; out.l[i] = bar.l; } else { out.h[i] = Math.max(out.h[i], c); out.l[i] = Math.min(out.l[i], c); }
      out.c[i] = bar.c; out.v[i] = bar.v;
    } else if (ohl && date > lastD && (!b.c.length || Math.abs(c / b.c[b.c.length - 1] - 1) < 0.25)) {
      if (h < c || l > c) out.missingRanges = [...(out.missingRanges ?? []), date];
      extra.push({ d: date, ...bar });   // a day Yahoo has not published yet
    } else if (ohl && date < lastD && Date.parse(lastD) - Date.parse(date) <= GAP_FILL_DAYS * 86_400_000) gaps.push({ d: date, ...bar });
  }
  // zzz1414e — a recent session missing INSIDE Yahoo's list: in Indian trading hours it already prints today's bar while most
  // companies still have no bar for the session before (22 Dec 2026: 21 Dec missing for 1,709 of 2,576). NSE's own day goes in,
  // when it sits on the same price basis as the bars on both sides.
  gaps.sort((x, y) => (x.d < y.d ? -1 : 1));
  for (const g of gaps) {
    const at = out.d.findIndex((d) => d > g.d);
    if (at < 1 || Math.abs(g.c / out.c[at - 1] - 1) >= 0.25 || Math.abs(out.c[at] / g.c - 1) >= 0.25) continue;
    for (const k of ['d', 'o', 'h', 'l', 'c', 'v'] as const) (out[k] as Array<string | number>).splice(at, 0, g[k]);
  }
  extra.sort((x, y) => (x.d < y.d ? -1 : 1));
  for (const e of extra) { out.d.push(e.d); out.o.push(e.o); out.h.push(e.h); out.l.push(e.l); out.c.push(e.c); out.v.push(e.v); }
  return out;
}

/** zzz1457 — the finished day that was taken from the quote ([day, open, high, low, close, volume]). It is kept with the company's figures:
 *  Yahoo's daily list can still lack that day during the next session, when the quote already belongs to the new day. */
export type QuoteBar = [string, number, number, number, number, number];
/** Puts a kept day back when the list has the days around it but not the day itself (never across a price jump of 60%). */
export function restoreQuoteBar(b: DailyBars, q: QuoteBar | undefined): DailyBars {
  if (!q || !b.d.length || b.d.includes(q[0])) return b;
  const at = b.d.findIndex((d) => d > q[0]), k = at < 0 ? b.d.length : at;
  if (k < 1 || Math.abs(q[4] / b.c[k - 1] - 1) > 0.6 || (k < b.c.length && Math.abs(b.c[k] / q[4] - 1) > 0.6)) return b;
  if (Date.parse(q[0]) - Date.parse(b.d[k - 1]) > 5 * 86_400_000) return b;
  const out: DailyBars = { ...b, d: b.d.slice(), o: b.o.slice(), h: b.h.slice(), l: b.l.slice(), c: b.c.slice(), v: b.v.slice() };
  if (k === b.d.length) out.quoteTime = { date: q[0], ms: 0 };
  (['d', 'o', 'h', 'l', 'c', 'v'] as const).forEach((f, i) => (out[f] as Array<string | number>).splice(k, 0, q[i]));
  return out;
}

/** Yahoo v8 chart JSON → daily bars (sessions with no close dropped; a missing open / high / low falls back to the close). */
export function barsFromYahoo(j: any): { bars: DailyBars; firstTrade: number | null; exchange: string | null; partial?: boolean; quoteBar?: QuoteBar } | null {
  const r = j?.chart?.result?.[0];
  if (!r) return null;
  const ts: number[] = r.timestamp || [];
  const q = r.indicators?.quote?.[0] || {};
  const off: number = r.meta?.gmtoffset || 0;
  const bars: DailyBars = { d: [], o: [], h: [], l: [], c: [], v: [] };
  const missingRanges = new Set<string>();
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i];
    if (!fin(c) || c <= 0) continue;
    const d = new Date((ts[i] + off) * 1000).toISOString().slice(0, 10);
    if (bars.d.length && bars.d[bars.d.length - 1] === d) { bars.d.pop(); bars.o.pop(); bars.h.pop(); bars.l.pop(); bars.c.pop(); bars.v.pop(); }
    if (!fin(q.high?.[i]) || q.high[i] < c || !fin(q.low?.[i]) || q.low[i] <= 0 || q.low[i] > c) missingRanges.add(d);
    else missingRanges.delete(d);
    bars.d.push(d);
    bars.o.push(fin(q.open?.[i]) && q.open[i] > 0 ? q.open[i] : c);
    bars.h.push(fin(q.high?.[i]) && q.high[i] > 0 ? Math.max(q.high[i], c) : c);
    bars.l.push(fin(q.low?.[i]) && q.low[i] > 0 ? Math.min(q.low[i], c) : c);
    bars.c.push(c);
    bars.v.push(fin(q.volume?.[i]) ? q.volume[i] : 0);
  }
  if (!bars.c.length) return null;
  const ft = r.meta?.firstTradeDate;
  // zzz969 — is the last bar today's session, still trading?
  const reg = r.meta?.currentTradingPeriod?.regular;
  const nowS = Date.now() / 1000;
  // zzz1447 — after the close Yahoo can leave the day's bar without a close for hours (22 Dec 2026: 4,098 of 4,265 US companies at 02:45
  // UTC), so every US list stayed one session behind. The same answer holds the finished day in its quote; it is added, as the chart
  // does (chart-data zzz957). Only with a day high, low and volume, never during trading, and never from an older day.
  const live = !!reg && fin(reg.start) && fin(reg.end) && nowS >= reg.start && nowS < reg.end;
  const m = r.meta || {};
  let quoteBar: QuoteBar | undefined;
  if (!live && fin(m.regularMarketPrice) && m.regularMarketPrice > 0 && fin(m.regularMarketTime) && fin(m.regularMarketDayHigh) && fin(m.regularMarketDayLow) && m.regularMarketDayLow > 0 && fin(m.regularMarketVolume) && m.regularMarketVolume > 0) {
    const d = new Date((m.regularMarketTime + off) * 1000).toISOString().slice(0, 10);
    if (d > bars.d[bars.d.length - 1]) {
      const c = m.regularMarketPrice as number, i = ts.length - 1;
      const own = i >= 0 && new Date((ts[i] + off) * 1000).toISOString().slice(0, 10) === d && fin(q.open?.[i]) && q.open[i] > 0 ? (q.open[i] as number) : null;
      const o = own ?? bars.c[bars.c.length - 1];
      bars.d.push(d); bars.o.push(o); bars.c.push(c); bars.v.push(m.regularMarketVolume);
      bars.quoteTime = { date: d, ms: m.regularMarketTime * 1000 };
      if (m.regularMarketDayHigh < Math.max(c, own ?? c) || m.regularMarketDayLow > Math.min(c, own ?? c)) missingRanges.add(d);
      // an open taken from the previous close is not part of the day's range
      bars.h.push(Math.max(m.regularMarketDayHigh, c, own ?? c)); bars.l.push(Math.min(m.regularMarketDayLow, c, own ?? c));
      const e = bars.d.length - 1;
      quoteBar = [d, bars.o[e], bars.h[e], bars.l[e], c, bars.v[e]];
    }
  }
  if (missingRanges.size) bars.missingRanges = [...missingRanges];
  const partial = !!reg && fin(reg.start) && fin(reg.end) && nowS >= reg.start && nowS < reg.end
    && bars.d[bars.d.length - 1] === new Date((reg.start + off) * 1000).toISOString().slice(0, 10);
  return { bars, firstTrade: fin(ft) ? ft : null, exchange: typeof r.meta?.fullExchangeName === 'string' ? r.meta.fullExchangeName : null, partial, ...(quoteBar ? { quoteBar } : {}) };
}

/** zzz1336 — India: Yahoo's history is sometimes NOT adjusted for a split / bonus / demerger (HEGAM 728 → 260 on 7 Sep 2026,
 *  CLCIND −97% on 30 Jan 2026). Indian stocks cannot move 30% in a session (circuit limits ≤ 20%), so an overnight jump of
 *  30%+ is a corporate action: earlier prices are scaled by open ÷ previous close (volumes left as they are). Same rule as
 *  lib/exit-rule adjustIndiaGaps; returns the dates adjusted. Without it every moving average, cross, stage and high was wrong. */
export const IN_CORP_GAP = 0.30;
export const IN_ADJ_VERSION = 3;   // zzz1500: 3 = read again without the closed days NSE filled with the day before
export function adjustIndiaGapsDaily(b: DailyBars): { bars: DailyBars; adjusted: string[] } {
  const out: DailyBars = { ...b, d: b.d.slice(), o: b.o.slice(), h: b.h.slice(), l: b.l.slice(), c: b.c.slice(), v: b.v.slice() };
  const adjusted: string[] = [];
  for (let i = out.c.length - 1; i > 0; i--) {
    const prev = out.c[i - 1], open = out.o[i];
    if (!(prev > 0) || !(open > 0)) continue;
    const r = open / prev;
    if (Math.abs(r - 1) < IN_CORP_GAP) continue;
    for (let j = 0; j < i; j++) { out.o[j] *= r; out.h[j] *= r; out.l[j] *= r; out.c[j] *= r; }
    adjusted.push(out.d[i]);
  }
  return { bars: out, adjusted: adjusted.reverse() };
}

// zzz1457 — a finished session that the price feed's DAILY list leaves empty (22 Dec 2026: every US company and index still had no
// close for the day in the middle of the next session). Charts then compared "today" with the day before the missing one, and the
// market state had no index to read. The feed's own 15-minute bars do hold the day, so the daily bar is built from them.
import { isTradingDay, marketDate, type Market } from './exchange-calendar';
import { parseYahooIntraday, type IBar } from './intraday';

const DAY = 86_400_000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export interface DayBar { d: string; o: number; h: number; l: number; c: number; v: number }
export interface RecentDays { bars: IBar[]; prevClose: number | null; quoteDay: string | null }

/** Trading days before the newest bar that the list lacks, last week only (the 15-minute history asked for covers 5 sessions). */
export function missingDays(market: Market, days: string[]): string[] {
  const have = new Set(days), last = days[days.length - 1];
  if (!last || days.length < 5) return [];
  const out: string[] = [];
  for (let t = Date.parse(`${last}T00:00:00Z`) - 6 * DAY; t < Date.parse(`${last}T00:00:00Z`); t += DAY) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d > days[0] && !have.has(d) && isTradingDay(market, d)) out.push(d);
  }
  return out;
}

/** The daily bar of `day` from 15-minute bars. `before` = the last daily bar in front of it: 15-minute volumes leave out part of the
 *  closing auction, so the sum is scaled by what the day before shows (daily volume ÷ its own 15-minute sum, between 1 and 3).
 *  The official close is used when the feed gives it (the quote's previous close, when `day` is the session before the quote). */
export function dayFromBars(r: RecentDays, day: string, before: { d: string; c: number; v: number } | null, isPrevSession: boolean): DayBar | null {
  const own = r.bars.filter((b) => b.s === day);
  if (!own.length) return null;
  const close = isPrevSession && r.prevClose ? r.prevClose : own[own.length - 1].c;
  // another price basis (a split in between) or a wrong day is never written into a chart
  if (before && Math.abs(own[0].o / before.c - 1) > 0.6) return null;
  if (Math.abs(close / own[own.length - 1].c - 1) > 0.05) return null;
  const sum = (d: string) => r.bars.reduce((a, b) => a + (b.s === d ? b.v : 0), 0);
  const ref = before ? sum(before.d) : 0;
  const k = before && ref > 0 && before.v > 0 ? Math.min(3, Math.max(1, before.v / ref)) : 1;
  return { d: day, o: own[0].o, h: Math.max(close, ...own.map((b) => b.h)), l: Math.min(close, ...own.map((b) => b.l)), c: close, v: Math.round(sum(day) * k) };
}

const kept = new Map<string, { at: number; p: Promise<RecentDays | null> }>();
let running = 0;
const waiting: Array<() => void> = [];
/** 15-minute bars of the last 5 sessions; six requests at a time, kept 30 minutes (2 when the feed did not answer). */
export function recentDays(symbol: string, market: Market): Promise<RecentDays | null> {
  const hit = kept.get(symbol);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.p;
  const p = (async () => {
    if (running >= 6) await new Promise<void>((r) => waiting.push(r));
    running++;
    try { return await read(symbol, market); } finally { running--; waiting.shift()?.(); }
  })();
  kept.set(symbol, { at: Date.now(), p });
  if (kept.size > 400) { const k = kept.keys().next().value; if (k) kept.delete(k); }
  void p.then((x) => { if (!x) { const e = kept.get(symbol); if (e?.p === p) e.at = Date.now() - 28 * 60_000; } });
  return p;
}
async function read(symbol: string, market: Market): Promise<RecentDays | null> {
  const path = `finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=15m&includePrePost=false`;
  const urls = [`https://query1.${path}`, `https://query2.${path}`];
  const relay = (process.env.PROXY_URL || '').replace(/\/$/, ''), secret = process.env.PROXY_SECRET || '';
  if (relay && secret) urls.push(`${relay}/proxy?url=${encodeURIComponent(urls[0])}&secret=${encodeURIComponent(secret)}`);
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, cache: 'no-store', signal: AbortSignal.timeout(5_000) });
      if (!res.ok) continue;
      const j = await res.json(), s = parseYahooIntraday(j, '15m', Date.now(), market), m = j?.chart?.result?.[0]?.meta;
      if (!s || (s.granularity && s.granularity !== '15m')) continue;
      return { bars: s.bars, prevClose: Number(m?.previousClose) > 0 ? Number(m.previousClose) : null, quoteDay: Number(m?.regularMarketTime) > 0 ? marketDate(market, new Date(m.regularMarketTime * 1000)) : null };
    } catch { /* next address */ }
  }
  return null;
}

/** True when `day` is the last trading session before `quoteDay` (then the quote's "previous close" is that day's official close). */
export function isSessionBefore(market: Market, day: string, quoteDay: string | null): boolean {
  if (!quoteDay || day >= quoteDay) return false;
  for (let t = Date.parse(`${day}T00:00:00Z`) + DAY; t < Date.parse(`${quoteDay}T00:00:00Z`); t += DAY) if (isTradingDay(market, new Date(t).toISOString().slice(0, 10))) return false;
  return true;
}

/** One missing session as a daily bar (null = the feed has nothing for it). */
export async function missingDayBar(symbol: string, market: Market, day: string, before: { d: string; c: number; v: number } | null): Promise<DayBar | null> {
  const r = await recentDays(symbol, market).catch(() => null);
  return r ? dayFromBars(r, day, before, isSessionBefore(market, day, r.quoteDay)) : null;
}

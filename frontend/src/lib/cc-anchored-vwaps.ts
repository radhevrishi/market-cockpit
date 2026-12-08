// zzz1369 — the Command Center chart's ANCHORED VWAPs (pure, tested). Four lines, each the volume-weighted average price paid by
// everyone who bought since a moment that matters, so price above the line = those buyers are in profit, below = under water:
//   • Results  — from the session that reacted to the latest results (same anchor as the /charts Earnings VWAP);
//   • Catalyst — from the latest positive / neutral company catalyst in the official filing feed (order, capacity, deal, rating,
//                guidance, fund raise, buyback / bonus / split, large insider buy or 13D stake) in the last 12 months;
//   • 52W high — from the bar that made the 52-week high (buyers since the top);
//   • IPO      — from the listing day (or the first bar of the data, said so, when the history starts later).
// Maths: lib/anchored-vwap anchoredVwapSeries (TradingView's anchored VWAP, hlc3).
import { anchoredVwapSeries } from './anchored-vwap';
import type { FeedEvent } from './command-center/event-feed';

export type CcVwapKey = 'res' | 'cat' | 'hi' | 'ipo';
export const CC_VWAP_KEYS: readonly CcVwapKey[] = ['res', 'cat', 'hi', 'ipo'];
export const CC_VWAP_META: Record<CcVwapKey, { label: string; short: string; color: string; hint: string }> = {
  res: { label: 'Results VWAP', short: 'Results', color: '#FF6D00', hint: 'Average price paid by everyone who bought since the latest results day' },
  cat: { label: 'Catalyst VWAP', short: 'Catalyst', color: '#C2185B', hint: 'Average price paid since the latest company catalyst (order, capacity, deal, rating, guidance, fund raise, buyback / bonus / split, large insider buy or 13D stake) in the last 12 months' },
  hi: { label: '52W-high VWAP', short: '52W high', color: '#00897B', hint: 'Average price paid since the day of the 52-week high: price above it = buyers since the top are back in profit' },
  ipo: { label: 'IPO VWAP', short: 'IPO', color: '#7E57C2', hint: 'Average price paid by every buyer since the listing day' },
};

/** Filing kinds that count as a catalyst (results have their own line). */
export const CATALYST_KINDS: ReadonlySet<FeedEvent['kind']> = new Set(['GUIDANCE', 'ORDER', 'CAPACITY', 'RATING', 'DEAL', 'FUNDRAISE', 'INSIDER', 'CORP_ACTION']);

const DAY = 86_400_000;
const dayNum = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);

/** The latest notable (importance 2+), not negative, catalyst filed on or before `today` and at most `maxDays` before it. */
export function pickCatalyst(events: readonly FeedEvent[], today: string, maxDays = 365): FeedEvent | null {
  let best: FeedEvent | null = null;
  const t = dayNum(today);
  for (const e of events) {
    if (!e?.date || !CATALYST_KINDS.has(e.kind) || e.importance < (e.kind === 'INSIDER' ? 3 : 2) || e.tone === 'neg') continue;   // insider buys only when large (₹5 Cr+)
    const d = dayNum(e.date);
    if (!Number.isFinite(d) || d > t || t - d > maxDays) continue;
    if (!best || e.date > best.date || (e.date === best.date && String(e.at || '') > String(best.at || ''))) best = e;
  }
  return best;
}

/** Index of the last bar that starts at or before `t` (-1 = none). Bars ascending by time. */
export function barAtOrBefore(ts: readonly number[], t: number): number {
  let lo = 0, hi = ts.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ts[m] <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}

/** The bar that made the 52-week high (highest high within 365 days of the last bar; the newest on a tie). */
export function high52Index(bars: ReadonlyArray<{ t: number; h: number }>): number {
  const n = bars.length;
  if (!n) return -1;
  const from = bars[n - 1].t - 365 * DAY;
  let best = -1;
  for (let i = n - 1; i >= 0 && bars[i].t >= from; i--) {
    const h = bars[i].h;
    if (Number.isFinite(h) && (best < 0 || h > bars[best].h)) best = i;
  }
  return best;
}

export interface VBar { t: number; h: number; l: number; c: number; v: number }
/** Anchored VWAP from bar `i` on (null before it). */
export function vwapFrom(bars: readonly VBar[], i: number): (number | null)[] {
  if (i < 0 || i >= bars.length) return bars.map(() => null);
  return anchoredVwapSeries({ h: bars.map((b) => b.h), l: bars.map((b) => b.l), c: bars.map((b) => b.c), v: bars.map((b) => b.v) }, i).vwap;
}

/** Values computed on one bar series (e.g. the full history for the IPO VWAP) carried onto another (the bars on screen): each
 *  shown bar takes the value of the last source bar at or before it; null before the source's anchor. */
export function carryOnto(srcT: readonly number[], srcV: readonly (number | null)[], dstT: readonly number[]): (number | null)[] {
  return dstT.map((t) => { const k = barAtOrBefore(srcT, t); return k < 0 ? null : srcV[k] ?? null; });
}

/** Price vs a VWAP, % (1 decimal). */
export const pctVs = (px: number | null | undefined, vw: number | null | undefined): number | null =>
  typeof px === 'number' && typeof vw === 'number' && px > 0 && vw > 0 ? Math.round((px / vw - 1) * 1000) / 10 : null;

/** One plain line for the info row: "Results VWAP 1,234.50 (from 12 Nov) · price +5.2% — buyers since are in profit". */
export function vwapVerdict(p: number | null): string {
  if (p == null) return '';
  if (Math.abs(p) < 0.5) return 'price at the line — buyers since are about even';
  return p > 0 ? 'buyers since are in profit' : 'buyers since are under water';
}

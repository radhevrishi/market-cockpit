// zzz1375 — the Transformational Gainers board's default filters, in one place (moved from the page so Home uses the same
// rules): "Strong only" (a Transformational event or High multibagger potential), "Small & mid only" (India under ₹25,000 Cr,
// USA under $10B; unknown size stays) and "US quality" (lib/transformational/core usQualityGate fails). Plus the Home pick:
// one row per company, ranked like the board's default sort (multibagger potential, rules + AI, highest first; newest first on a tie).
import { cleanFilingLine } from '../filing-text';
import { lastCompletedSession, marketDate } from '../exchange-calendar';
import { chanceOf, latestTgSession, priceRoomFailed, type MbLabel, type TgItem } from './core';

export const isStrong = (x: TgItem) => x.strength === 'TRANSFORMATIONAL' || chanceOf(x).label === 'HIGH';
export const usFails = (x: TgItem) => x.market === 'US' && (x.usGate?.fails.length ?? 0) > 0;
export const isSmallMid = (x: TgItem) => x.marketCap != null && (x.market === 'IN' ? x.marketCap < 25_000 : x.marketCap < 10_000);
/** The board's default view (Strong only + Small & mid only + US quality all on). */
export const inDefaultBoard = (x: TgItem) => (isSmallMid(x) || x.marketCap == null) && isStrong(x) && !usFails(x);

export function compareTgPriority(a: TgItem, b: TgItem, descending = true): number {
  const price = Number(priceRoomFailed(a)) - Number(priceRoomFailed(b));
  const score = chanceOf(b).score - chanceOf(a).score;
  return price || (descending ? score : -score);
}

export function tgLatestCompleted(now: Date): Record<TgItem['market'], string> {
  return { IN: lastCompletedSession('IN', now), US: lastCompletedSession('US', now) };
}

/** Local exchange date when the archived or subsequently verified event could first be tracked. */
export function tgTrackingDay(x: Pick<TgItem, 'market' | 'firstSeenAt'> & { verify?: { verdict: string; at: string } | null }): string | null {
  if (!x.firstSeenAt) return null;
  const seen = new Date(x.firstSeenAt);
  if (!Number.isFinite(seen.getTime())) return null;
  const first = marketDate(x.market, seen);
  const verified = x.verify?.verdict === 'ACCEPTED' ? x.verify.at.slice(0, 10) : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(verified) && verified > first ? verified : first;
}

export function tgTrackingDays(items: ReadonlyArray<TgItem>): Map<string, string> {
  const days = new Map<string, string>();
  for (const x of items) {
    const on = tgTrackingDay(x);
    const key = `${x.market}:${x.ticker}`;
    const first = days.get(key);
    if (on && (!first || on < first)) days.set(key, on);
  }
  return days;
}

export function summarizeTracked(returns: number[]) {
  if (!returns.length) return null;
  const p = [...returns].sort((a, b) => a - b);
  const n = p.length;
  const middle = Math.floor(n / 2);
  const median = n % 2 ? p[middle] : Math.round((p[middle - 1] + p[middle]) * 5) / 10;
  return { n, up: p.filter(x => x > 0).length, median };
}

export interface TgBestRow {
  key: string; market: 'IN' | 'US'; ticker: string; company: string; theme: string; strength: string;
  chance: { score: number; label: MbLabel; from: string };
  headline: string; whatChanged: string | null; kind: string; durationYears: number | null;
  latestSession: string; firstSession: string; latestEventSession: string;
  trackingDay: string | null; priceStretched: boolean; events: number; marketCap: number | null;
  pgel: number | null; cupid: number | null;
}

export function pickTgBest(items: ReadonlyArray<TgItem>, reads: { pgel?: Record<string, any>; cupid?: Record<string, any> } = {}, max = 25): { rows: TgBestRow[]; companies: number } {
  const g = new Map<string, { items: TgItem[]; best: TgItem }>();
  const tracking = tgTrackingDays(items);
  for (const x of items) {
    if (!inDefaultBoard(x)) continue;
    const k = `${x.market}:${x.ticker}`;
    const cur = g.get(k) || { items: [], best: x };
    cur.items.push(x);
    if (compareTgPriority(x, cur.best) < 0) cur.best = x;
    g.set(k, cur);
  }
  const groups = [...g.entries()].map(([key, v]) => {
    const dates = v.items.map((x) => x.sessionDate).sort();
    const latest = v.items.map(latestTgSession).sort().at(-1)!;
    return { key, v, latest, first: dates[0], latestEvent: dates[dates.length - 1] };
  });
  groups.sort((a, b) => compareTgPriority(a.v.best, b.v.best) || b.latest.localeCompare(a.latest) || a.key.localeCompare(b.key));
  const sc = (r: any) => (r && !r.na && typeof r.score === 'number' ? r.score : null);
  const rows = groups.slice(0, max).map(({ key, v, latest, first, latestEvent }) => {
    const b = v.best;
    const c = chanceOf(b);
    return {
      key, market: b.market, ticker: b.ticker, company: b.company, theme: b.theme, strength: b.strength,
      chance: { score: c.score, label: c.label, from: c.from },
      headline: cleanFilingLine(String(b.headline || '')).slice(0, 200), whatChanged: (b as any).whatChanged ? cleanFilingLine(String((b as any).whatChanged)).slice(0, 220) || null : null,
      kind: String(b.kind || ''), durationYears: typeof (b as any).durationYears === 'number' ? (b as any).durationYears : null,
      latestSession: latest, firstSession: first, latestEventSession: latestEvent,
      trackingDay: tracking.get(key) ?? null, priceStretched: priceRoomFailed(b),
      events: v.items.length, marketCap: b.marketCap ?? null,
      pgel: sc(reads.pgel?.[key]), cupid: sc(reads.cupid?.[key]),
    } as TgBestRow;
  });
  return { rows, companies: groups.length };
}

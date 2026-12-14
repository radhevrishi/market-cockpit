// zzz1375 — the Transformational Gainers board's default filters, in one place (moved from the page so Home uses the same
// rules): "Strong only" (a Transformational event or High multibagger potential), "Small & mid only" (India under ₹25,000 Cr,
// USA under $10B; unknown size stays) and "US quality" (lib/transformational/core usQualityGate fails). Plus the Home pick:
// one row per company, ranked like the board's default sort (multibagger potential, rules + AI, highest first; newest first on a tie).
import { cleanFilingLine } from '../filing-text';
import { chanceOf, type MbLabel, type TgItem } from './core';

export const isStrong = (x: TgItem) => x.strength === 'TRANSFORMATIONAL' || chanceOf(x).label === 'HIGH';
export const usFails = (x: TgItem) => x.market === 'US' && (x.usGate?.fails.length ?? 0) > 0;
export const isSmallMid = (x: TgItem) => x.marketCap != null && (x.market === 'IN' ? x.marketCap < 25_000 : x.marketCap < 10_000);
/** The board's default view (Strong only + Small & mid only + US quality all on). */
export const inDefaultBoard = (x: TgItem) => (isSmallMid(x) || x.marketCap == null) && isStrong(x) && !usFails(x);

export interface TgBestRow {
  key: string; market: 'IN' | 'US'; ticker: string; company: string; theme: string; strength: string;
  chance: { score: number; label: MbLabel; from: string };
  headline: string; whatChanged: string | null; kind: string; durationYears: number | null;
  latestSession: string; firstSession: string; events: number; marketCap: number | null;
  pgel: number | null; cupid: number | null;
}

export function pickTgBest(items: ReadonlyArray<TgItem>, reads: { pgel?: Record<string, any>; cupid?: Record<string, any> } = {}, max = 25): { rows: TgBestRow[]; companies: number } {
  const g = new Map<string, { items: TgItem[]; best: TgItem }>();
  for (const x of items) {
    if (!inDefaultBoard(x)) continue;
    const k = `${x.market}:${x.ticker}`;
    const cur = g.get(k) || { items: [], best: x };
    cur.items.push(x);
    if (chanceOf(x).score > chanceOf(cur.best).score) cur.best = x;
    g.set(k, cur);
  }
  const groups = [...g.entries()].map(([key, v]) => {
    const dates = v.items.map((x) => x.sessionDate).sort();
    return { key, v, latest: dates[dates.length - 1], first: dates[0] };
  });
  groups.sort((a, b) => chanceOf(b.v.best).score - chanceOf(a.v.best).score || b.latest.localeCompare(a.latest));
  const sc = (r: any) => (r && !r.na && typeof r.score === 'number' ? r.score : null);
  const rows = groups.slice(0, max).map(({ key, v, latest, first }) => {
    const b = v.best;
    const c = chanceOf(b);
    return {
      key, market: b.market, ticker: b.ticker, company: b.company, theme: b.theme, strength: b.strength,
      chance: { score: c.score, label: c.label, from: c.from },
      headline: cleanFilingLine(String(b.headline || '')).slice(0, 200), whatChanged: (b as any).whatChanged ? cleanFilingLine(String((b as any).whatChanged)).slice(0, 220) || null : null,
      kind: String(b.kind || ''), durationYears: typeof (b as any).durationYears === 'number' ? (b as any).durationYears : null,
      latestSession: latest, firstSession: first, events: v.items.length, marketCap: b.marketCap ?? null,
      pgel: sc(reads.pgel?.[key]), cupid: sc(reads.cupid?.[key]),
    } as TgBestRow;
  });
  return { rows, companies: groups.length };
}

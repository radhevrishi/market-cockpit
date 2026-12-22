// zzz1410 — does the board's score separate winners from losers? Every company's move since the close of its first session on the
// board, against a small-cap index over the same days, by score band. Free daily prices, no AI. A record, not a promise:
// one market phase, today's rules applied to the stored events, and the price already jumped on the day a company joined.
import type { SinceAdded } from './since-added';
import type { TgItem, TgMarket } from './core';
import { chanceOf } from './core';

export const TRACK_INDEX: Record<TgMarket, { ticker: string; name: string }> = {
  IN: { ticker: 'HDFCSML250', name: 'Nifty Smallcap 250' },
  US: { ticker: 'IWM', name: 'Russell 2000' },
};
import { ROUND_TRIP_COST } from '../screener/strong-history';

export const TRACK_MIN_SESSIONS = 10;
export const TRACK_KV = 'tg-track:v1';

export interface TrackBand { band: 'HIGH' | 'MEDIUM' | 'LOW'; n: number; excess: number | null; beat: number | null }
export interface MarketTrack { market: TgMarket; index: string; n: number; sessions: number | null; median: number | null; excess: number | null; beat: number | null; bands: TrackBand[]; verdict: string; /** round-trip cost taken off (absent before zzz1414) */ costPct?: number }
export interface BoardTrack { at: string; markets: MarketTrack[] }
export interface TrackRow { market: TgMarket; score: number; pct: number; index: number; sessions: number }

const mid = (a: number[]): number | null => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; const v = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; return Math.round(v * 10) / 10; };
const beatOf = (a: number[]) => (a.length ? Math.round((100 * a.filter((v) => v > 0).length) / a.length) : null);

/** One row per company: its first event on the board. */
export function firstEvents(items: ReadonlyArray<TgItem>): TgItem[] {
  const m = new Map<string, TgItem>();
  for (const x of items) { const k = `${x.market}:${x.ticker}`; const c = m.get(k); if (!c || x.sessionDate < c.sessionDate) m.set(k, x); }
  return [...m.values()];
}
export const trackKeys = (first: ReadonlyArray<TgItem>): string[] =>
  [...new Set(first.flatMap((x) => [`${x.market}:${x.ticker}:${x.sessionDate}`, `${x.market}:${TRACK_INDEX[x.market].ticker}:${x.sessionDate}`]))];

export function trackRows(first: ReadonlyArray<TgItem>, moves: Record<string, SinceAdded | null>): TrackRow[] {
  const out: TrackRow[] = [];
  for (const x of first) {
    const s = moves[`${x.market}:${x.ticker}:${x.sessionDate}`], b = moves[`${x.market}:${TRACK_INDEX[x.market].ticker}:${x.sessionDate}`];
    if (!s || !b || s.sessions < TRACK_MIN_SESSIONS) continue;
    out.push({ market: x.market, score: chanceOf(x).score, pct: Math.round((s.pct - ROUND_TRIP_COST[x.market]) * 10) / 10, index: b.pct, sessions: s.sessions });
  }
  return out;
}

export function verdictOf(t: Pick<MarketTrack, 'n' | 'excess' | 'beat' | 'bands'>): string {
  if (t.n < 30 || t.excess == null || t.beat == null) return `Too few companies to judge (${t.n}).`;
  const hi = t.bands.find((b) => b.band === 'HIGH'), lo = t.bands.find((b) => b.band === 'LOW');
  const enough = !!hi && !!lo && hi.n >= 15 && lo.n >= 15 && hi.excess != null && lo.excess != null;
  const sorts = !enough ? 'Not enough High and Low names to say if the score sorts them.'
    : hi!.excess! - lo!.excess! >= 3 ? 'High scores did better than low ones.'
      : lo!.excess! - hi!.excess! >= 3 ? 'High scores did WORSE than low ones — do not pick by the score alone.'
        : 'High and low scores did about the same.';
  const lead = t.excess <= -3 ? `Buying on the day a company appears would have lagged the index: wait for a pullback or a new base.`
    : t.excess >= 3 ? 'The typical company beat the index after it appeared.' : 'The typical company moved about like the index.';
  return `${lead} ${sorts}`;
}

export function boardTrackOf(rows: ReadonlyArray<TrackRow>, at: string): BoardTrack {
  const markets = (['IN', 'US'] as const).map((market): MarketTrack => {
    const r = rows.filter((x) => x.market === market); const ex = (a: ReadonlyArray<TrackRow>) => a.map((x) => x.pct - x.index);
    const band = (b: TrackBand['band'], f: (s: number) => boolean): TrackBand => { const a = ex(r.filter((x) => f(x.score))); return { band: b, n: a.length, excess: mid(a), beat: beatOf(a) }; };
    const t = { market, index: TRACK_INDEX[market].name, n: r.length, sessions: mid(r.map((x) => x.sessions)), median: mid(r.map((x) => x.pct)), excess: mid(ex(r)), beat: beatOf(ex(r)),
      bands: [band('HIGH', (s) => s >= 65), band('MEDIUM', (s) => s >= 45 && s < 65), band('LOW', (s) => s < 45)] };
    return { ...t, verdict: verdictOf(t), costPct: ROUND_TRIP_COST[market] };
  });
  return { at, markets };
}

/** Works the record out and stores it (nightly job). */
export async function buildBoardTrack(): Promise<BoardTrack> {
  const [{ loadReviewed }, { sinceAddedMany }, { kvSet }] = await Promise.all([import('./reviewed'), import('./since-added'), import('../kv')]);
  const first = firstEvents((await loadReviewed(67)).filter((x) => !x.needsCheck));
  const t = boardTrackOf(trackRows(first, await sinceAddedMany(trackKeys(first))), new Date().toISOString());
  if (t.markets.some((m) => m.n > 0)) await kvSet(TRACK_KV, t, 60 * 86_400);
  return t;
}

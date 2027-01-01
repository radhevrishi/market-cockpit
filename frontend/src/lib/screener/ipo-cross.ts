import { addDays, isTradingDay, lastCompletedSession, marketDate, prevTradingDay } from '../exchange-calendar';
import type { ScreenMarket, ScreenRow } from './types';

export type IpoCrossEvidence = {
  anchor: string;
  anchorSource?: 'Nasdaq IPO calendar' | 'Stock Analysis IPO date';
  anchorDeal?: string;
  idleSessions?: number; // reported zero-turnover sessions between the two trades
  previous: string;
  previousClose: number;
  previousVwap: number;
  day: string;
  close: number;
  vwap: number;
  lastClose: number;
  lastVwap: number;
  crossings: number;
  source: 'Yahoo daily' | 'Yahoo daily + NSE' | 'NSE daily' | 'Nasdaq daily + Yahoo';
};
export type IpoCrossReading = {
  session: string;
  state: 'checked' | 'noAnchor' | 'incomplete';
  hit?: IpoCrossEvidence;
  reason?: 'listing' | 'truncated' | 'basis' | 'gap' | 'volume' | 'bar' | 'latest';
};
export type IpoCrossHit = IpoCrossEvidence & {
  t: string;
  session: string;
  ageDays: number;
  pct: number;
};

// Exceptional sessions with dated exchange equity files, outside the regular
// calendar used by weekly indicators. Do not infer a session from a weekend quote.
export const NSE_IPO_SPECIAL = ['2026-11-08'] as const;
export function previousIpoSession(market: ScreenMarket, day: string) {
  const prior = prevTradingDay(market, day);
  return market === 'IN' ? NSE_IPO_SPECIAL.reduce<string>((p,d) => d > p && d < day ? d : p, prior) : prior;
}
export const ipoWindowStart = (session: string) => addDays(session, -29);
const positive = (v: number) => Number.isFinite(v) && v > 0;
const dateOnly = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && addDays(d, 0) === d;

// After a confirmed no-trade interval the proof still points to the last
// traded close. Never let a cached hit jump over unaccounted trading days.
function priorTrade(h: IpoCrossEvidence, market: ScreenMarket) {
  const count = h.idleSessions ?? 0;
  if (!Number.isInteger(count) || count < 0 || count > 31 || (count && market !== 'US')) return false;
  let d = previousIpoSession(market, h.day);
  for (let n = 0; n < count; n++) d = previousIpoSession(market, d);
  return h.previous === d;
}

function validHit(h: IpoCrossEvidence, market: ScreenMarket, from: string, session: string) {
  return dateOnly(h.anchor) && dateOnly(h.day) && h.anchor <= h.previous && h.day >= from && h.day <= session
    && (isTradingDay(market, h.day) || (market === 'IN' && NSE_IPO_SPECIAL.some(d => d === h.day))) && priorTrade(h, market)
    && [h.previousClose, h.previousVwap, h.close, h.vwap, h.lastClose, h.lastVwap].every(positive)
    && h.previousClose <= h.previousVwap && h.close > h.vwap
    && (h.day !== session || (h.close === h.lastClose && h.vwap === h.lastVwap))
    && Number.isInteger(h.crossings) && h.crossings > 0 && h.crossings <= 15
    && (h.source === 'Yahoo daily' || (market === 'US' && h.source === 'Nasdaq daily + Yahoo') || (market === 'IN' && (h.source === 'Yahoo daily + NSE' || h.source === 'NSE daily')));
}

/** Only the supplied Command Center rows can match. Never promote stale, partial or conflicting evidence to a signal. */
export function ipoCrossScan(
  rows: readonly Pick<ScreenRow, 't' | 'ipoCross' | 'pxConflict'>[],
  market: ScreenMarket,
  now = new Date(),
  audit?: Map<string,string>,
) {
  const session = lastCompletedSession(market, now);
  // A holiday or a weekend must not extend an expired signal. A stored daily
  // scan can still be valid for that session while its latest reclaim ages out.
  const today = marketDate(market, now);
  const from = ipoWindowStart(today);
  const storedFrom = ipoWindowStart(session);
  const matched: IpoCrossHit[] = [];
  let checked = 0, pending = 0, stale = 0, noAnchor = 0, incomplete = 0;
  const seen = new Set<string>();
  for (const { t, ipoCross: r, pxConflict } of rows) {
    if (!t || seen.has(t)) continue;
    seen.add(t);
    if (!r) { audit?.set(t, 'Pending scan'); pending++; continue; }
    if (r.session !== session) { audit?.set(t, 'Stale history'); stale++; continue; }
    if (r.state === 'noAnchor') { audit?.set(t, r.reason === 'truncated' ? 'Missing listing history' : 'Unverified listing date'); noAnchor++; continue; }
    const h = r.hit;
    if (pxConflict || r.state !== 'checked' || (h && !validHit(h, market, storedFrom, session))) { audit?.set(t, pxConflict ? 'Conflicting prices' : ({ basis:'Incompatible prices or volume', gap:'Missing sessions', volume:'Unverified turnover', latest:'No usable latest close', bar:'Invalid daily bar' } as Record<string,string>)[r.reason ?? ''] ?? 'Incomplete evidence'); incomplete++; continue; }
    checked++;
    audit?.set(t,!h ? 'No recent cross' : h.day < from ? 'Expired cross' : h.lastClose <= h.lastVwap ? 'Back at or below VWAP' : 'Active reclaim');
    if (!h || h.day < from || h.lastClose <= h.lastVwap) continue;
    const ageDays = (Date.parse(today) - Date.parse(h.day)) / 86_400_000;
    matched.push({ ...h, t, session, ageDays, pct: (h.lastClose / h.lastVwap - 1) * 100 });
  }
  matched.sort((a, b) => b.day.localeCompare(a.day) || b.pct - a.pct || a.t.localeCompare(b.t));
  return { session, from, total: seen.size, checked, pending, stale, noAnchor, incomplete, matched };
}

export function ipoCoverageNote(rows: readonly ScreenRow[], market: ScreenMarket) {
  const s = ipoCrossScan(rows, market);
  return `IPO VWAP reclaims through ${s.session} · ${s.matched.length} active reclaims among ${s.checked} of ${s.total} stocks checked · ${s.pending} pending, ${s.noAnchor} without a verified anchor, ${s.incomplete} incomplete, ${s.stale} stale`;
}

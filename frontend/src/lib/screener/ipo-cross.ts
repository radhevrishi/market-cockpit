import { earlierTrading } from './ipo-listing-review';
import { addDays, isTradingDay, lastCompletedSession, marketDate, prevTradingDay } from '../exchange-calendar';
import type { ScreenMarket, ScreenRow } from './types';

export type IpoCrossEvidence = {
  transition?: {kind:'shell'|'control'|'combination';date:string;filed:string;url:string};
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
  /** Validated level for non-crossing stocks. Gap marker survives the
   * snapshot's null-pruning serializer and prevents legacy fallbacks. */
  levelGap?: 1;
  latest?: { anchor: string; close: number; vwap: number; transition?: IpoCrossEvidence['transition'] };
  /** Seeded only from complete first-to-last daily closes, never VWAP sums. */
  shortEMA?: { n: number; ema50: number };
  priorReclaim?: string;
  reason?: 'earlier' | 'listing' | 'truncated' | 'basis' | 'gap' | 'volume' | 'bar' | 'latest';
};
export type IpoCrossHit = IpoCrossEvidence & {
  t: string;
  session: string;
  ageDays: number;
  pct: number;
};

// Exceptional sessions with dated exchange equity files, outside the regular
// calendar used by weekly indicators. Do not infer a session from a weekend quote.
export const NSE_IPO_SPECIAL = ['2023-11-12', '2024-01-20', '2024-03-02', '2024-05-18', '2025-02-01', '2026-02-01', '2026-11-08'] as const;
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
  rows: readonly Pick<ScreenRow, 't' | 'ipoCross' | 'pxConflict' | 'ipoD'>[],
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
  const transitions = new Map<string, NonNullable<IpoCrossEvidence['transition']>>();
  const excludedDates = new Map<string,string>();
  const matched: IpoCrossHit[] = [];
  let checked = 0, pending = 0, stale = 0, noAnchor = 0, incomplete = 0;
  const seen = new Set<string>();
  for (const { t, ipoCross: r, pxConflict, ipoD } of rows) {
    if (!t || seen.has(t)) continue;
    seen.add(t);
    if (!r) { audit?.set(t, 'Pending scan'); pending++; continue; }
    if (r.session !== session) { audit?.set(t, 'Stale history'); stale++; continue; }
    if (market==='IN' && (r.reason==='earlier' || earlierTrading(t,r.hit?.anchor,ipoD))) {
      audit?.set(t,'Earlier trading · listing history unresolved'); noAnchor++; continue;
    }
    const change=r.hit?.transition;
    if (market==='US' && change && r.hit && change.date>r.hit.anchor && change.filed<=session) {
      if (audit) transitions.set(t,change);
      if (change.kind!=='control') {
        audit?.set(t,'Predecessor history · '+change.date); noAnchor++; continue;
      }
    }
    if (r.state === 'noAnchor') { audit?.set(t, r.reason === 'truncated' ? 'Missing listing history' : 'Unverified listing date'); noAnchor++; continue; }
    const h = r.hit;
    if (pxConflict || r.state !== 'checked' || (h && !validHit(h, market, storedFrom, session))) { audit?.set(t, pxConflict ? 'Conflicting prices' : ({ basis:'Incompatible prices or volume', gap:'Missing sessions', volume:'Unverified turnover', latest:'No usable latest close', bar:'Invalid daily bar' } as Record<string,string>)[r.reason ?? ''] ?? 'Incomplete evidence'); incomplete++; continue; }
    checked++;
    if (audit) {
      const day = h?.day ?? r.priorReclaim;
      if (day && day < from && dateOnly(day)) excludedDates.set(t, day);
    }
    audit?.set(t,!h ? 'No recent cross' : h.day < from ? 'Expired cross' : h.lastClose <= h.lastVwap ? 'Back at or below VWAP' : 'Active reclaim');
    if (!h || h.day < from || h.lastClose <= h.lastVwap) continue;
    const ageDays = (Date.parse(today) - Date.parse(h.day)) / 86_400_000;
    matched.push({ ...h, t, session, ageDays, pct: (h.lastClose / h.lastVwap - 1) * 100 });
  }
  matched.sort((a, b) => b.day.localeCompare(a.day) || b.pct - a.pct || a.t.localeCompare(b.t));
  return { session, from, total: seen.size, checked, pending, stale, noAnchor, incomplete, matched, excludedDates, transitions };
}

export function ipoCoverageNote(rows: readonly ScreenRow[], market: ScreenMarket) {
  const s = ipoCrossScan(rows, market);
  return `IPO VWAP reclaims through ${s.session} · ${s.matched.length} active reclaims among ${s.checked} of ${s.total} stocks checked · ${s.pending} pending, ${s.noAnchor} without a verified anchor, ${s.incomplete} incomplete, ${s.stale} stale`;
}

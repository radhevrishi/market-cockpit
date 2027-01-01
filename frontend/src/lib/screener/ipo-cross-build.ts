import { addDays, isTradingDay } from '../exchange-calendar';
import { NSE_IPO_SPECIAL, previousIpoSession, ipoWindowStart, type IpoCrossEvidence, type IpoCrossReading } from './ipo-cross';
import type { DailyBars, NseDay } from './tech';
import type { ScreenMarket } from './types';

const DAY = 86_400_000;
const positive = (n: number) => Number.isFinite(n) && n > 0;
const epoch = (s: string) => Date.parse(s) / DAY;
const iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

/** Private to the existing technical store. Keep only the sums and one overlapping bar,
 * so subsequent ten-year reads can verify the split basis before resuming the VWAP. */
type Prefix = { anchor: string; through: string; pv: number; volume: number; h: number; l: number; c: number; v: number;
  /** Optional, independently accumulated daily EMA, not derived from VWAP. */
  ema50?: number; observed?: number };
export type IpoCache = {
  ipoCross?: IpoCrossReading;
  ipoPrefix?: Prefix;
  ipoListed?: string;
  ipoNasdaq?: boolean;
  ipoRetryAfter?: string;
};

export function listingDate(market: ScreenMarket, official: string | undefined, firstTrade: number | null, year?: number | null) {
  // Yahoo's firstTradeDate on some Indian shares is its data start (often 1 Jan 1996).
  // NSE's listing is authoritative. Never use 1 January inferred from a Nasdaq year.
  if (market === 'IN') return official;
  if (firstTrade == null || !positive(firstTrade) || firstTrade > 1e10) return undefined;
  const anchor = iso(Math.floor(firstTrade / 86_400));
  return year && Number(anchor.slice(0, 4)) !== year ? undefined : anchor;
}

/** One daily request per stock. Extend only when the normal window cannot cover the
 * listing or a validated checkpoint. An unknown new US symbol gets a single full read.
 * Daily epoch bounds avoid the monthly resampling that range=max can return. */
export function ipoHistoryDays(market: ScreenMarket, session: string, normal: number,
  old: (IpoCache & { ipoD: number | null }) | undefined, official?: string) {
  const start = epoch(session) - normal + 12;
  const listing = market === 'IN' ? official : old?.ipoListed;
  const day = listing ? epoch(listing) : market === 'US' ? old?.ipoD : null;
  const prefix = old?.ipoPrefix;
  if (day != null && (!Number.isFinite(day) || day <= 0 || day >= start)) return normal;
  if (day == null && (market === 'IN' || old)) return normal;
  if (prefix && prefix.anchor === listing && epoch(prefix.through) >= start) return normal;
  if ((market !== 'IN' || old?.ipoCross?.reason) && old?.ipoRetryAfter && old.ipoRetryAfter > session && listing === old.ipoListed) return normal;
  return Math.max(normal, epoch(session) - (day ?? 0) + 12);
}

/** Keep all existing screens on the same history budget, even on a cold IPO read. */
export function barsFromDate(b: DailyBars, from: string): DailyBars {
  if (!b.d.length || b.d[0] >= from) return b;
  const i = b.d.findIndex(d => d >= from);
  const k = i < 0 ? b.d.length : i;
  return { ...b, d: b.d.slice(k), o: b.o.slice(k), h: b.h.slice(k), l: b.l.slice(k), c: b.c.slice(k), v: b.v.slice(k) };
}

// The exchange calendar is identical across a market batch. Bound the cache to one window per market.
const calendars = new Map<ScreenMarket, { session: string; from: string; prior: Map<string, string> }>();
function calendar(market: ScreenMarket, session: string) {
  const cached = calendars.get(market);
  if (cached?.session === session) return cached;
  const from = ipoWindowStart(session);
  const prior = new Map<string, string>();
  let d = session;
  while (d >= from) {
    const p = previousIpoSession(market, d);
    prior.set(d, p);
    d = p;
  }
  const value = { session, from, prior };
  calendars.set(market, value);
  return value;
}

// Weekday closures from dated NSE equity files, 21 Aug 2023 to Dec 2025.
// Later years use the registered market calendar. Missing history must not
// flip a winner merely because the missing volume predates the 30-day window.
const closures = new Set(['2023-09-19', '2023-10-02', '2023-10-24', '2023-11-14', '2023-11-27', '2023-12-25', '2024-01-22', '2024-01-26', '2024-03-08', '2024-03-25', '2024-03-29', '2024-04-11', '2024-04-17', '2024-05-01', '2024-05-20', '2024-06-17', '2024-07-17', '2024-08-15', '2024-10-02', '2024-11-15', '2024-11-20', '2024-12-25', '2025-02-26', '2025-03-14', '2025-03-31', '2025-04-10', '2025-04-14', '2025-04-18', '2025-05-01', '2025-08-15', '2025-08-27', '2025-10-02', '2025-10-22', '2025-11-05', '2025-12-25']);
const knownSessions = new Map<string,string>();
function priorRequired(market:ScreenMarket, date:string) {
  const key=market+date;
  let p=knownSessions.get(key);
  if (!p) {
    p=addDays(date,-1);
    while (!(market==='IN' && NSE_IPO_SPECIAL.some(x=>x===p)) &&
      !isTradingDay(market,p,market==='IN'&&p<'2026-01-01' ? day=>closures.has(day) : undefined)) p=addDays(p,-1);
    if(knownSessions.size>50000)knownSessions.clear();
    knownSessions.set(key,p);
  }
  return p;
}

// Include missing special sessions in the IPO series only. An existing adjusted
// bar wins. The exchange previous close must agree with the historical price basis.
export function includeIpoSessions(b: DailyBars, t: string, extra: readonly {date:string; px:Record<string,NseDay>; basis?:Record<string,NseDay>}[]) {
  let out = b;
  for (const {date, px, basis} of extra) {
    const day = px[t];
    if (!day || date <= out.d[0] || date >= out.d[out.d.length - 1] || out.d.includes(date)) continue;
    const i = out.d.findIndex(d => d > date);
    const [c, prior, v, o, h, l] = day;
    if (i < 1 || out.d[i-1] !== previousIpoSession('IN', date) || !positive(prior) ||
        !o || !h || !l || !positive(v)) return null;
    // A later split can put the vendor and raw exchange file on different
    // bases. Confirm high, low, close AND inverse volume on the prior bar.
    let scale = 1;
    if (Math.abs(prior / out.c[i-1] - 1) > 0.0005) {
      const ref=basis?.[t];
      scale=prior / out.c[i-1];
      if (!ref || ref[0]!==prior || !positive(scale) || !ref[4] || !ref[5] ||
          Math.abs(ref[4]/out.h[i-1]/scale-1)>0.00001 || Math.abs(ref[5]/out.l[i-1]/scale-1)>0.00001 ||
          !positive(ref[2]) || Math.abs(ref[2]*scale-out.v[i-1])>=1) return null;
    }
    const insert = <T>(a: T[], x: T) => [...a.slice(0,i), x, ...a.slice(i)];
    out = { d: insert(out.d,date), o: insert(out.o,o/scale), h: insert(out.h,h/scale), l: insert(out.l,l/scale),
      c: insert(out.c,c/scale), v: insert(out.v,v*scale) };
  }
  return out;
}

/** The shared chart parser normalizes absent volume to zero. Inspect the original
 * daily candles before treating any zero as proof that no shares changed hands.
 * A null, a range, an absent timestamp, or an adjusted zero must never bridge a gap. */
export function verifiedIdleDays(raw: any): ReadonlyMap<string,number> {
  const r = raw?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  const idle = new Map<string,number>();
  if (r?.meta?.dataGranularity !== '1d' || !Array.isArray(r.timestamp) || !q) return idle;
  const offset = Number(r.meta.gmtoffset ?? 0);
  const seen = new Set<number>();
  for (let i = 0; i < r.timestamp.length; i++) {
    const time = r.timestamp[i] + offset;
    if (!Number.isFinite(time) || Math.abs(time) >= 1e10) continue;
    const day = Math.floor(time / 86400);
    if (seen.has(day)) { idle.delete(iso(day)); continue; }
    seen.add(day);
    const c = q.close?.[i];
    if (q.volume?.[i] !== 0 || !positive(c) || c !== q.high?.[i] || c !== q.low?.[i] || c !== q.open?.[i]) continue;
    idle.set(iso(day), c);
  }
  return idle;
}

// Keep the normal path cheap. Only the small set missing turnover or calendar
// continuity needs a pass over original candles to verify zero-volume periods.
export function recoverIpoCross(b: DailyBars, market: ScreenMarket, session: string, anchor: string | undefined,
  old: IpoCache | undefined, fullRead: boolean, raw: unknown): IpoCache {
  const ordinary = buildIpoCross(b, market, session, anchor, old, fullRead);
  const reason = ordinary.ipoCross?.reason;
  if (market !== 'US' || (reason !== 'volume' && reason !== 'gap') || !b.v.includes(0)) return ordinary;
  const idle = verifiedIdleDays(raw);
  return idle.size ? buildIpoCross(b, market, session, anchor, old, fullRead, idle) : ordinary;
}

/** One pass over completed daily HLC3 × volume. Each close is compared against
 * that day's own running line, including its own volume. No live price is read. */
export function buildIpoCross(b: DailyBars, market: ScreenMarket, session: string, anchor: string | undefined,
  old?: IpoCache, fullRead = false, idle?: ReadonlyMap<string,number>): IpoCache {
  const out: IpoCache = { ipoCross: { session, state: 'noAnchor', reason: 'listing' } };
  if (!anchor || !/^\d{4}-\d{2}-\d{2}$/.test(anchor) || !positive(epoch(anchor)) || iso(epoch(anchor)) !== anchor || anchor > session) return out;
  out.ipoListed = anchor;
  out.ipoCross = { session, state: 'noAnchor', reason: 'truncated' };
  const first = b.d.indexOf(anchor);
  let i = first, pv = 0, volume = 0;
  if (i < 0) {
    const p = old?.ipoPrefix;
    if (!p || p.anchor !== anchor || !positive(p.pv) || !positive(p.volume) || p.through < anchor || p.through >= ipoWindowStart(session)) {
      // A verified, but truncated, full download is retried monthly, not on every refresh.
      if (fullRead) out.ipoRetryAfter = addDays(session, 30);
      else if (old?.ipoListed === anchor && old.ipoRetryAfter) out.ipoRetryAfter = old.ipoRetryAfter;
      return out;
    }
    const j = b.d.indexOf(p.through);
    out.ipoCross = { session, state: 'incomplete', reason: 'basis' };
    if (j < 0 || b.c[j] !== p.c || b.h[j] !== p.h || b.l[j] !== p.l || b.v[j] !== p.v) return out;
    pv = p.pv;
    volume = p.volume;
    i = j + 1;
    out.ipoPrefix = p;
  }
  out.ipoCross = { session, state: 'incomplete', reason: 'bar' };
  const failed = (reason: IpoCrossReading['reason']) => {
    out.ipoCross = { session, state: 'incomplete', reason };
    return out;
  };
  const { from, prior } = calendar(market, session);
  const saveThrough = addDays(session, -8 * 365);
  let previous = out.ipoPrefix?.through ?? '', previousClose = out.ipoPrefix?.c ?? 0, previousVwap = volume ? pv / volume : 0, crossings = 0;
  const auditStart = Math.max(0,i-1);
  const start = i;
  let observed = previous, noTrades = 0, firstIndication = 0;
  let priorReclaim: string | null = null;
  let priorSession = "";
  let hit: IpoCrossEvidence | undefined;
  for (; i < b.d.length && b.d[i] <= session; i++) {
    const d = b.d[i], h = b.h[i], l = b.l[i], c = b.c[i], v = b.v[i];
    if (d <= observed || !Number.isFinite(v) || v < 0) return out;
    if (observed && d.slice(0, 7) !== observed.slice(0, 7) && epoch(d) - epoch(observed) > 31) return failed('gap');
    if (v === 0) {
      if (d === session) return failed('latest');
      // Keep genuine zero-turnover rows in the calendar only. An indicative
      // listing price cannot count as a prior trade or start a reclaim.
      // Keep short pre-window pauses on the ordinary path. Only bridge
      // long gaps if the entire run has original, uninterrupted proof.
      if (idle && previous && !noTrades && d < from) {
        let next = i + 1;
        while (next < b.d.length && b.v[next] === 0 && b.d[next] < from && next-i < 32) next++;
        if (next < b.d.length && b.d[next] < from && b.v[next] > 0 && epoch(b.d[next])-epoch(previous) <= 31) continue;
      }
      if (market === 'US' && idle?.get(d) === c && positive(c) && h === c && l === c && b.o[i] === c &&
          (!observed || previousIpoSession(market, d) === observed) &&
          (previous ? previousClose === c : !firstIndication || firstIndication === c)) {
        if (!previous) firstIndication = c;
        observed = d;
        noTrades++;
        continue;
      }
      if (idle || !previous || noTrades || d >= from) return failed('volume');
      continue;
    }
    if (!positive(c) || !positive(l) || !positive(h) || l > c || h < c) return out;
    if (d !== anchor && (d >= from || noTrades) && (!observed ||
        (prior.get(d) ?? previousIpoSession(market, d)) !== observed)) return failed('gap');
    pv += (h + l + c) / 3 * v;
    volume += v;
    if (!positive(pv) || !positive(volume)) return out;
    if (d <= saveThrough && (!b.d[i + 1] || b.d[i + 1] > saveThrough)) {
      out.ipoPrefix = { anchor, through: d, pv, volume, h, l, c, v };
    }
    // A mathematical tie must not become a cross through floating-point roundoff.
    const mean = pv / volume;
    const vwap = Math.abs(mean - c) <= 1e-12 * c ? c : mean;
    // Retain a diagnostic date for rejected names. A history gap cannot
    // establish a crossing, and the diagnostic never creates a signal.
    if (d < from && previous && previousClose <= previousVwap && c > vwap) {
      priorReclaim = d;
      priorSession = previous;
    }
    if (d >= from && previous && previousClose <= previousVwap && c > vwap) {
      if (noTrades > 31) return failed('gap');
      hit = { anchor, previous, ...(noTrades ? { idleSessions: noTrades } : {}), previousClose, previousVwap, day: d, close: c, vwap, lastClose: c, lastVwap: vwap,
        crossings: ++crossings, source: market === 'IN' ? 'Yahoo daily + NSE' : 'Yahoo daily' };
    }
    observed = d;
    noTrades = 0;
    previous = d;
    previousClose = c;
    previousVwap = vwap;
  }
  if (previous !== session || anchor === session) return failed('latest');
  // The above-level screen also needs stocks that did not cross recently.
  // Reuse the full-history audit and accumulator. A gap on a non-candidate
  // withholds the level without changing the existing winner classification.
  let continuous = true;
  for (let k = i - 1; k > auditStart; k--) {
    const date = b.d[k];
    if ((market === 'IN' && date <= '2023-08-21') || (market === 'US' && date < '1990-01-01') || date <= anchor) break;
    if (b.d[k - 1] < priorRequired(market, date)) {
      if (hit && previousClose > previousVwap) return failed('gap');
      continuous = false;
      break;
    }
  }
  if (priorReclaim && previousIpoSession(market, priorReclaim) !== priorSession) priorReclaim = null;
  out.ipoCross = { session, state: 'checked', ...(hit ? { hit: { ...hit, lastClose: previousClose, lastVwap: previousVwap } } : priorReclaim ? { priorReclaim } : {}) };
  if (!continuous) out.ipoCross.levelGap = 1;
  else if (!hit) out.ipoCross.latest = { anchor, close: previousClose, vwap: previousVwap };
  // The overlap is evidence, not an extra observation. Resume on the
  // *next* candle and count every actual trading session, including Muhurat.
  // Never infer an EMA from VWAP sums or a shortened vendor series.
  const seed = first < 0 && market === 'IN' ? old?.ipoPrefix : undefined;
  let n = first >= 0 ? 0 : seed?.observed ?? 0;
  let ema50 = seed?.ema50 ?? 0;
  if (continuous && (first >= 0 || (Number.isInteger(n) && n > 0 && positive(ema50))) &&
      n + i - start >= 50 && n + i - start < 200) {
    for (let k = start; k < i; k++) {
      if (!positive(b.v[k]) || !positive(b.c[k])) { n = 0; break; }
      n++;
      ema50 += (b.c[k] - ema50) * (n <= 50 ? 1 / n : 2 / 51);
    }
    if (n >= 50 && positive(ema50)) out.ipoCross.shortEMA = { n, ema50 };
  }
  return out;
}

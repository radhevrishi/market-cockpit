import { addDays } from '../exchange-calendar';
import { previousIpoSession, ipoWindowStart, type IpoCrossEvidence, type IpoCrossReading } from './ipo-cross';
import type { DailyBars, NseDay } from './tech';
import type { ScreenMarket } from './types';

const DAY = 86_400_000;
const positive = (n: number) => Number.isFinite(n) && n > 0;
const epoch = (s: string) => Date.parse(s) / DAY;
const iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

/** Private to the existing technical store. Keep only the sums and one overlapping bar,
 * so subsequent ten-year reads can verify the split basis before resuming the VWAP. */
type Prefix = { anchor: string; through: string; pv: number; volume: number; h: number; l: number; c: number; v: number };
export type IpoCache = {
  ipoCross?: IpoCrossReading;
  ipoPrefix?: Prefix;
  ipoListed?: string;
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
  if (old?.ipoRetryAfter && old.ipoRetryAfter > session && listing === old.ipoListed) return normal;
  return Math.max(normal, epoch(session) - (day ?? 0) + 12);
}

/** Keep all existing screens on the same history budget, even on a cold IPO read. */
export function barsFromDate(b: DailyBars, from: string): DailyBars {
  if (!b.d.length || b.d[0] >= from) return b;
  const i = b.d.findIndex(d => d >= from);
  const k = i < 0 ? b.d.length : i;
  return { d: b.d.slice(k), o: b.o.slice(k), h: b.h.slice(k), l: b.l.slice(k), c: b.c.slice(k), v: b.v.slice(k) };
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

// Include missing special sessions in the IPO series only. An existing adjusted
// bar wins. The exchange previous close must agree with the historical price basis.
export function includeIpoSessions(b: DailyBars, t: string, extra: readonly {date:string; px:Record<string,NseDay>}[]) {
  let out = b;
  for (const {date, px} of extra) {
    const day = px[t];
    if (!day || date <= out.d[0] || date >= out.d[out.d.length - 1] || out.d.includes(date)) continue;
    const i = out.d.findIndex(d => d > date);
    const [c, prior, v, o, h, l] = day;
    if (i < 1 || out.d[i-1] !== previousIpoSession('IN', date) || !positive(prior) ||
        Math.abs(prior / out.c[i-1] - 1) > 0.0005 || !o || !h || !l || !positive(v)) return null;
    const insert = <T>(a: T[], x: T) => [...a.slice(0,i), x, ...a.slice(i)];
    out = { d: insert(out.d,date), o: insert(out.o,o), h: insert(out.h,h), l: insert(out.l,l),
      c: insert(out.c,c), v: insert(out.v,v) };
  }
  return out;
}

/** One pass over completed daily HLC3 × volume. Each close is compared against
 * that day's own running line, including its own volume. No live price is read. */
export function buildIpoCross(b: DailyBars, market: ScreenMarket, session: string, anchor: string | undefined,
  old?: IpoCache, fullRead = false): IpoCache {
  const out: IpoCache = { ipoCross: { session, state: 'noAnchor' } };
  if (!anchor || !/^\d{4}-\d{2}-\d{2}$/.test(anchor) || !positive(epoch(anchor)) || iso(epoch(anchor)) !== anchor || anchor > session) return out;
  out.ipoListed = anchor;
  let i = b.d.indexOf(anchor), pv = 0, volume = 0;
  if (i < 0) {
    const p = old?.ipoPrefix;
    if (!p || p.anchor !== anchor || !positive(p.pv) || !positive(p.volume) || p.through < anchor || p.through >= ipoWindowStart(session)) {
      // A verified, but truncated, full download is retried monthly, not on every refresh.
      if (fullRead) out.ipoRetryAfter = addDays(session, 30);
      else if (old?.ipoListed === anchor && old.ipoRetryAfter) out.ipoRetryAfter = old.ipoRetryAfter;
      return out;
    }
    const j = b.d.indexOf(p.through);
    out.ipoCross = { session, state: 'incomplete' };
    if (j < 0 || b.c[j] !== p.c || b.h[j] !== p.h || b.l[j] !== p.l || b.v[j] !== p.v) return out;
    pv = p.pv;
    volume = p.volume;
    i = j + 1;
    out.ipoPrefix = p;
  }
  out.ipoCross = { session, state: 'incomplete' };
  const { from, prior } = calendar(market, session);
  const saveThrough = addDays(session, -8 * 365);
  let previous = out.ipoPrefix?.through ?? '', previousClose = 0, previousVwap = 0, crossings = 0;
  let hit: IpoCrossEvidence | undefined;
  for (; i < b.d.length && b.d[i] <= session; i++) {
    const d = b.d[i], h = b.h[i], l = b.l[i], c = b.c[i], v = b.v[i];
    if (d <= previous || !Number.isFinite(v) || v < 0) return out;
    // A long missing stretch can conceal a material part of the listing volume.
    if (previous && d.slice(0, 7) !== previous.slice(0, 7) && epoch(d) - epoch(previous) > 31) return out;
    if (v === 0) {
      // A zero-turnover placeholder contributes nothing and cannot establish a cross.
      if (d === anchor || d === session) return out;
      continue;
    }
    if (!positive(c) || !positive(l) || !positive(h) || l > c || h < c) return out;
    if (d >= from && d !== anchor && (!previous || prior.get(d) !== previous)) return out;
    pv += (h + l + c) / 3 * v;
    volume += v;
    if (!positive(pv) || !positive(volume)) return out;
    if (d <= saveThrough && (!b.d[i + 1] || b.d[i + 1] > saveThrough)) {
      out.ipoPrefix = { anchor, through: d, pv, volume, h, l, c, v };
    }
    // A mathematical tie must not become a cross through floating-point roundoff.
    const mean = pv / volume;
    const vwap = Math.abs(mean - c) <= 1e-12 * c ? c : mean;
    if (d >= from && previous && previousClose <= previousVwap && c > vwap) {
      hit = { anchor, previous, previousClose, previousVwap, day: d, close: c, vwap, lastClose: c, lastVwap: vwap,
        crossings: ++crossings, source: market === 'IN' ? 'Yahoo daily + NSE' : 'Yahoo daily' };
    }
    previous = d;
    previousClose = c;
    previousVwap = vwap;
  }
  if (previous !== session || anchor === session) return out;
  out.ipoCross = { session, state: 'checked', ...(hit ? { hit: { ...hit, lastClose: previousClose, lastVwap: previousVwap } } : {}) };
  return out;
}

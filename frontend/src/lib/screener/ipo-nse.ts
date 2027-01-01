import { addDays } from '../exchange-calendar';
import { previousIpoSession } from './ipo-cross';
import { barsFromDate, type IpoCache } from './ipo-cross-build';
import type { DailyBars, NseDay } from './tech';
import seed from './ipo-nse-archive.json';

type Prefix = NonNullable<IpoCache['ipoPrefix']>;
export type NsePrefix = Prefix & { isin: string; firstTrade?: string };
export type NsePrefixes = Record<string, NsePrefix>;
type Day = {date: string; px: Record<string, NseDay>};

// Only derived sums and one actual boundary bar per security are shipped.
// See scripts/nse-ipo-checkpoints.py for sources, checks and regeneration.
export const archivedNse: NsePrefixes = seed.checkpoints;
export const archivedJoins: NsePrefixes = seed.joins;

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const same = (a: number, b: number) => positive(a) && positive(b) && Math.abs(a / b - 1) < 0.000002;
function usable(p: NsePrefix | undefined, listed?: string, isin?: string): p is NsePrefix {
  return !!p && !!listed && !!isin && /^IN[A-Z0-9]{10}$/.test(isin) && p.anchor === listed && p.isin === isin && p.through >= listed &&
    /^\d{4}-\d{2}-\d{2}$/.test(p.through) && [p.pv,p.volume,p.c,p.h,p.l,p.v].every(positive) &&
    p.h >= p.c && p.c >= p.l && p.volume >= p.v && p.pv >= p.l * p.v;
}

/** An older NSE prefix can precede a split-adjusted vendor series only when the
 * overlap bar confirms the SAME adjustment to H/L/C and inverse volume. The
 * weighted numerator is invariant under that change of units. Never splice by
 * ticker or a guessed split inferred only from the opening price. */
export function joinNsePrefix(p: NsePrefix | undefined, bars: DailyBars, listed?: string, isin?: string): Prefix | undefined {
  if (!usable(p, listed, isin) || !bars.d.length || bars.d[0] <= p.anchor) return;
  const j = bars.d.indexOf(p.through);
  if (j < 0) return;
  const h = bars.h[j], l = bars.l[j], c = bars.c[j], v = bars.v[j];
  if (!positive(v) || !positive(c)) return;
  let scale = v / p.v;
  if (!same(h * scale, p.h) || !same(l * scale, p.l) || !same(c * scale, p.c)) {
    // A vendor can round a fractional split-adjusted volume to a whole share.
    // In that case the adjustment must agree across all three prices and
    // account for the original turnover to strictly less than one share.
    scale = p.c / c;
    if (same(scale, 1) || !same(h * scale, p.h) || !same(l * scale, p.l) || Math.abs(v - p.v * scale) >= 1) return;
  }
  return { anchor:p.anchor, through:p.through, pv:p.pv, volume:p.volume * scale, h,l,c,v };
}

/** Some vendors prefill all dates up to their first observed trading day
 * with zeroes, including a listing day with real exchange turnover. Prefer
 * actual exchange history only when the boundary is independently confirmed. */
export function nseIpoHistory(p: NsePrefix | undefined, bars: DailyBars, listed?: string, isin?: string) {
  if (!usable(p, listed, isin) || !bars.d.length || bars.d[0] > p.anchor) return bars;
  const j = bars.d.indexOf(p.through);
  if (j < 1) return bars;
  for (let i=0; i<j; i++) {
    if (bars.d[i] >= p.anchor && bars.v[i] !== 0) return bars;
  }
  const clipped = barsFromDate(bars, p.through);
  return joinNsePrefix(p, clipped, listed, isin) ? clipped : bars;
}

/** Feed only consecutive daily exchange bars, oldest first. Require an exact
 * exchange reference close to carry volume through a change in share basis.
 * A gap, corporate action or a corrupt cached bar stops the chain. */
function advance(t: string, prefix: NsePrefix | undefined, days: Day[], anchor: string, isin: string) {
  let p = prefix;
  let start = days.findIndex(x => x.date === (p?.through ?? anchor));
  if (start < 0) return;
  if (p) {
    const d = days[start].px[t];
    if (!d || d[0] !== p.c || d[2] !== p.v || d[4] !== p.h || d[5] !== p.l) return;
    start++;
  }
  for (let i=start;i<days.length;i++) {
    const {date, px} = days[i];
    const day = px[t];
    if (!day) return;
    const [c,prev,v,o,h,l] = day;
    if (!positive(c) || !positive(o) || !positive(h) || !positive(l) || !positive(v) || h<c || c<l) return;
    if (p && (p.through !== previousIpoSession('IN',date) || p.c !== prev || Math.abs(o / prev - 1) >= 0.30)) return;
    p = {
      anchor, isin, ...(p?.firstTrade ? {firstTrade:p.firstTrade} : {}), through:date, h,l,c,v,
      pv:(p?.pv ?? 0) + (h+l+c) / 3 * v,
      volume:(p?.volume ?? 0) + v,
    };
  }
  return p;
}

/** Keep the checkpoint strictly before the 30-day signal window. As the
 * exchange's 50-day cache rolls forward, carry the same sums to the next
 * overlapping completed session. Newly listed companies enter automatically. */
export function rollNsePrefixes(
  newestFirst: readonly Day[], listings: Record<string,string>, isins: Record<string,string>,
  stored: NsePrefixes, initial: NsePrefixes = archivedNse,
) {
  if (!newestFirst.length) return { prefixes: {} as NsePrefixes, updated: 0, through: undefined };
  const cutoff = addDays(newestFirst[0].date, -33);
  const days = newestFirst.filter(x => x.date <= cutoff).reverse();
  const through = days[days.length-1]?.date;
  let updated = 0;
  const prefixes: NsePrefixes = {};
  if (!through) return { prefixes, updated, through };
  for (const [t, anchor] of Object.entries(listings)) {
    const isin = isins[t];
    if (!isin || !anchor || anchor > through) continue;
    const base = [stored[t], initial[t]].filter((p): p is NsePrefix =>
      usable(p, anchor, isin) && p.through <= through).sort((a,b) => b.through.localeCompare(a.through))[0];
    if (!base && anchor < days[0].date) continue;
    const next = advance(t, base, days, anchor, isin);
    if (!next) continue;
    prefixes[t] = next;
    if (stored[t]?.through !== next.through || stored[t]?.isin !== next.isin) updated++;
  }
  return { prefixes, updated, through };
}

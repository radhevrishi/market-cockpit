// zzz1463 — the owner's exit rule for one ticker from the stored daily bars (moved out of /api/v1/exit-rule unchanged): the route and the
// check before a buy read the same line.
import { getDailySeries } from './chart-data';
import { exitRule, adjustIndiaGaps, type ExitRead } from './exit-rule';
import { marketDate, sessionCloseUtc } from './exchange-calendar';
import { fillIndiaFromBhav } from './india-bhav-fill';
import { deadMoney, type DeadMoneyRead } from './dead-money';
import type { Market } from './chart-math';

export type ExitFull = ExitRead & { live: number | null; liveAt: string | null; src: string | null; adjusted: string[]; dead: DeadMoneyRead; /** zzz1477: move of the newest session (a running one: so far) */ move: { pct: number; d: string } | null };
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Is today's session still running (or just closed)? The rule counts completed closes only. */
export function sessionState(market: Market, now = new Date()): { today: string; unfinished: boolean } {
  const today = marketDate(market, now), closeAt = sessionCloseUtc(market, today);
  return { today, unfinished: closeAt != null && now.getTime() < closeAt + 20 * 60_000 };
}
/** null = no usable price history. */
export async function exitReadOf(market: Market, t: string, { today, unfinished } = sessionState(market)): Promise<ExitFull | null> {
  // zzz1397 — 5 years: the dead-money check needs 3 years + the 40-week average; the exit rule still reads only the last 2 years
  let s = await getDailySeries(market, t, '5y').catch(() => null);
  // zzz1334b — a company that moved from BSE to NSE has a short NSE history (FREDUN: 75 vs 494 BSE sessions): take the longer one
  if (market === 'IN' && (!s || s.bars.length < 210)) {
    const bse = await getDailySeries(market, t, '5y', 'BSE').catch(() => null);
    if (bse && bse.bars.length > (s?.bars.length ?? 0)) s = bse;
  }
  if (!s || s.bars.length < 2) return null;
  let bars = s.bars;
  if (market === 'IN') bars = (await fillIndiaFromBhav(bars, t)).bars;   // zzz1336 — a session Yahoo left out (NELCAST 7 Dec)
  let live: number | null = null, liveAt: string | null = null;
  const last = bars[bars.length - 1];
  if (unfinished && day(last.t) === today) { live = last.c; liveAt = today; bars = bars.slice(0, -1); }
  let adjusted: string[] = [];
  if (market === 'IN') { const a = adjustIndiaGaps(bars); bars = a.bars; adjusted = a.adjusted; }
  const px = live ?? bars[bars.length - 1]?.c, was = live != null ? bars[bars.length - 1]?.c : bars[bars.length - 2]?.c;
  const move = px > 0 && was != null && was > 0 ? { pct: (px / was - 1) * 100, d: liveAt ?? day(bars[bars.length - 1].t) } : null;
  const twoYearsAgo = Date.now() - 2 * 365.25 * 86_400_000;
  const read = exitRule(bars.filter((b) => b.t >= twoYearsAgo)), dead = deadMoney(bars);
  if (adjusted.length) read.note = `${read.note} (Old prices adjusted for a corporate action on ${adjusted.join(', ')}.)`;
  return { ...read, live, liveAt, src: s.symbol || null, adjusted, dead, move };
}

import { lastCompletedSession } from '../exchange-calendar';

/** A stable execution signature does not imply a current valuation. Allow
 * a publication delay, and back off if the feed is still behind. */
export function valuationDue(
  data: { priceDate: string | null; builtAt: string; tradeCount: number },
  now = new Date(),
) {
  if (!data.tradeCount || !Number.isFinite(Date.parse(data.builtAt))) return false;
  const published = new Date(now.valueOf() - 45 * 60_000);
  const session = lastCompletedSession('IN', published);
  const built = Date.parse(data.builtAt);
  // An intraday execution can advance priceDate before the exchange close.
  const builtThrough = lastCompletedSession('IN', new Date(built));
  return session > builtThrough || ((!data.priceDate || session > data.priceDate) && now.valueOf() - built >= 4 * 3600_000);
}

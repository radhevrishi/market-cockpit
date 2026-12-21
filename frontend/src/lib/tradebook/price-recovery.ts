import { readPublicTvDaily } from '../public-tv-daily';

const DAY = 86_400_000;
const INDEX = 'NSE:CNXSMALLCAP';
export const SMALLCAP_INDEX_SYMBOL = INDEX;
export interface CloseMark { t: number; c: number }

export function providerCloses(rows: unknown): CloseMark[] {
  if (!Array.isArray(rows)) return [];
  const closes = new Map<number, CloseMark>();
  for (const row of rows) {
    if (!Array.isArray(row?.v)) continue;
    const [ts, , , , close] = row.v;
    if (!Number.isFinite(ts) || ts <= 0 || ts >= 1e11 || !Number.isFinite(close) || close <= 0) continue;
    const t = Math.floor((ts * 1000 + 330 * 60_000) / DAY) * DAY;
    closes.set(t, { t, c: close });
  }
  return [...closes.values()].sort((a, b) => a.t - b.t);
}

export function verifiedProviderSymbol(requested: string, resolved: unknown) {
  return typeof resolved === 'string' && resolved.replace(/^(NSE|BSE)_DLY:/, '$1:') === requested;
}

/** Combine price histories only after checking that overlapping days use the same share scale.
 * Prefer the established series on dates where both providers have a close. */
export function fillMissingCloses(primary: readonly CloseMark[], donor: readonly CloseMark[], tolerance = .025): CloseMark[] {
  if (!primary.length) return [...donor];
  const known = new Map(primary.map(x => [x.t, x]));
  const common = donor.filter(x => known.has(x.t));
  if (common.length < Math.min(5, primary.length) ||
      common.some(x => Math.abs(x.c / known.get(x.t)!.c - 1) > tolerance)) return [...primary];
  for (const x of donor) if (!known.has(x.t)) known.set(x.t, x);
  return [...known.values()].sort((a, b) => a.t - b.t);
}

export function recoverProviderCloses(symbols: readonly string[]): Promise<Map<string, CloseMark[]>> {
  return readPublicTvDaily(symbols, 1800, providerCloses, verifiedProviderSymbol);
}

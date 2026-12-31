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

// A thinly traded listing can finish several percent away from the other
// exchange on a single day. Require a long, consistent overlap before allowing
// any such noise. A scale change or a run of bad observations fails closed.
function sameScale(differences: number[], tolerance: number, equity: boolean) {
  let run = 0, outliers = 0;
  for (const diff of differences) {
    if (!Number.isFinite(diff)) return false;
    if (diff <= tolerance) { run = 0; continue; }
    run++;
    outliers++;
    if (!equity || diff > .06 || run >= 3) return false;
  }
  if (!outliers) return true;
  return differences.length >= 20 && outliers * 10 <= differences.length &&
    differences.sort((a, b) => a - b)[Math.floor(differences.length / 2)] <= .01;
}

/** Preserve every primary close. Index series always require exact tolerance. */
export function fillMissingCloses(primary: readonly CloseMark[], donor: readonly CloseMark[], tolerance = .025, equity = false): CloseMark[] {
  const clean = new Map<number, CloseMark>();
  for (const x of donor) if (Number.isFinite(x.t) && Number.isFinite(x.c) && x.c > 0) clean.set(x.t, x);
  const rows = [...clean.values()].sort((a, b) => a.t - b.t);
  if (!primary.length) return rows;
  const known = new Map(primary.map(x => [x.t, x]));
  const common = rows.filter(x => known.has(x.t));
  if (common.length < Math.min(5, primary.length) ||
      !sameScale(common.map(x => Math.abs(x.c / known.get(x.t)!.c - 1)), tolerance, equity)) return [...primary];
  for (const x of rows) if (!known.has(x.t)) known.set(x.t, x);
  return [...known.values()].sort((a, b) => a.t - b.t);
}

/** Restore events for the portion which predates the primary listing. Never
 * combine two venues' reports of the same event in the overlapping period. */
export function earlierEvents<T extends {t: number}>(primary: T[] | undefined, donor: T[] | undefined, from: number, until: number) {
  const earlier = donor?.filter(x => x.t >= from && x.t < until && !primary?.some(y => x.t === y.t));
  return earlier?.length ? [...earlier, ...(primary ?? [])].sort((a,b) => a.t - b.t) : primary;
}

/** Boundaries shared by a completed year and the following year's opening.
 * Also check trailing-period openings so an interior gap triggers repair. */
export function valuationBoundaries(first: number, last: number): number[] {
  const end = new Date(last), year = end.getUTCFullYear();
  const bounds = new Set<number>();
  for (let y = new Date(first).getUTCFullYear(); y <= year; y++) {
    for (const t of [Date.UTC(y, 2, 31), Date.UTC(y, 11, 31)]) if (t >= first && t <= last) bounds.add(t);
  }
  for (const n of [1, 3]) {
    const t = Date.UTC(year - n, end.getUTCMonth(), end.getUTCDate());
    if (t >= first) bounds.add(t);
  }
  return [...bounds].sort((a,b) => a - b);
}

export function recoverProviderCloses(symbols: readonly string[]): Promise<Map<string, CloseMark[]>> {
  return readPublicTvDaily(symbols, 1800, providerCloses, verifiedProviderSymbol);
}

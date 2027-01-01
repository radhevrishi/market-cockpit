// zzz1423 — a new row field stayed empty until the market's next build: up to 12 hours for the USA (longer over a weekend). Every
// publication now records which fields its code writes; the hourly 'screener-fill-us' job rebuilds the USA once when the stored
// snapshot is older than the code. India rebuilds every 20 minutes anyway.
/** Raise this whenever a build starts writing a new field (or a field changes meaning). */
// IPO prior-reclaim dates, continuity checks and SEC transition evidence.
export const SCREENER_ROWS_V = 1479;

/** Pure: was the stored snapshot written by older code? No snapshot at all is the first-visit build's job, not this one's. */
export function rowsOutdated(meta: { rowsV?: unknown } | null | undefined, code = SCREENER_ROWS_V): boolean {
  if (!meta) return false;
  return !(typeof meta.rowsV === 'number' && meta.rowsV >= code);
}
export async function snapshotOutdated(market: 'IN' | 'US'): Promise<boolean> {
  const { dbQuery } = await import('../db');
  const [row] = await dbQuery<{ meta: any }>('SELECT meta FROM screener_snapshot WHERE market = $1', [market]);
  return !!row && rowsOutdated(row.meta ?? {});
}

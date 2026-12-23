// zzz1447 — one holding, listed twice (pure).
// Found on 23 Dec 2026 in the owner's book: the exchange moved Kabra Extrusion to the trade-for-trade series, so Zerodha named it
// KABRAEXTRU-BE. The sync looked for that exact name, did not find it and added a second row next to KABRAEXTRU: 166 shares counted
// as 332. A series suffix is part of the exchange's label, never another company.

/** The symbol without NSE's series suffix (KABRAEXTRU-BE → KABRAEXTRU). */
export const seriesBase = (symbol: unknown): string => String(symbol ?? '').trim().toUpperCase().replace(/-(BE|BZ|SM|ST|EQ)$/, '');

/** The same purchase under two labels: one company, the same number of shares (above 0) and the same cost within 0.5%. */
export function isSeriesTwin(a: { symbol?: unknown; quantity?: unknown; entryPrice?: unknown }, b: typeof a): boolean {
  const qa = Number(a?.quantity), qb = Number(b?.quantity), pa = Number(a?.entryPrice), pb = Number(b?.entryPrice);
  return seriesBase(a?.symbol) !== '' && seriesBase(a?.symbol) === seriesBase(b?.symbol) && String(a?.symbol).toUpperCase() !== String(b?.symbol).toUpperCase()
    && qa > 0 && qa === qb && pa > 0 && pb > 0 && Math.abs(pa / pb - 1) <= 0.005;
}

/** The list with every twin counted once. The first row stays (it carries the notes and the date). Rows that differ in shares or cost are
 *  left alone: they can be two real positions. Returns the same array when there is nothing to do. */
export function dropSeriesTwins<T extends { symbol?: unknown; quantity?: unknown; entryPrice?: unknown }>(rows: T[]): T[] {
  if (!Array.isArray(rows)) return rows;
  const kept: T[] = [];
  for (const h of rows) if (!kept.some((k) => isSeriesTwin(k, h))) kept.push(h);
  return kept.length === rows.length ? rows : kept;
}

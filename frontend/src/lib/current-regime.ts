// zzz1478 — one market state on the whole page. Home used to prefer the state stored with the Intelligence run (hours old),
// so it said "BULL, buy at normal size" above an action list that already worked with "CORRECTION, half size".

/** Sent when a page has read /api/market/regime, so the header pills show the same state as the page. */
export const REGIME_EVENT = 'mc:regime';

interface LiveRegime { kind?: string; note?: string | null; drawdownPct?: number | null }

/** The live state wins; the stored one fills VIX and breadth, and stands in when the live one could not be read. */
export function currentRegime<S extends { kind?: string; note?: string | null; drawdownPct?: number | null }>(live: LiveRegime | null | undefined, stored: S | null | undefined, indexName: string): any | null {
  const known = !!live?.kind && live.kind !== 'UNKNOWN';
  if (!known) return stored ?? null;
  return { indexName, ...(stored ?? {}), kind: live!.kind, note: live!.note ?? null, drawdownPct: live!.drawdownPct ?? null };
}

// zzz1367 — ticker → market value ($ million) from the US stock-screener snapshot, kept 10 minutes. See us-mcap-repair.ts.
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { repairAdsMarketCap, repairUsMarketCap } from '@/lib/us-mcap-repair';

let memo: { built: string; at: number; map: Map<string, number> } | null = null;

export async function usSnapshotCaps(): Promise<Map<string, number>> {
  if (memo && Date.now() - memo.at < 10 * 60_000) return memo.map;
  const snap = await Promise.race([getSnapshot('US'), new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
  if (!snap) return memo?.map || new Map();
  if (memo && memo.built === snap.builtAt) { memo.at = Date.now(); return memo.map; }
  const map = new Map<string, number>();
  for (const row of snap.rows) if (row?.t && row.mc != null && row.mc > 0) map.set(String(row.t).toUpperCase(), row.mc);
  memo = { built: snap.builtAt, at: Date.now(), map };
  return map;
}

/** Repairs every row in place; returns how many changed. Never throws. */
export async function repairUsMarketCaps(rows: any[]): Promise<number> {
  try {
    const mc = await usSnapshotCaps();
    let n = 0;
    for (const r of rows || []) {
      if (!r?.ticker) continue;
      const own = mc.get(String(r.ticker).toUpperCase());
      if (own ? repairUsMarketCap(r, own) : repairAdsMarketCap(r)) n++;
    }
    return n;
  } catch { return 0; }
}

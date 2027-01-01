// zzz1430 — server side of lib/gu-peer-value: one fitted line per market, refitted when the screener's table is rebuilt. Memory only.
import { fitPeers, type PeerMarket, type PeerModel } from './gu-peer-value';
import { getSnapshot } from './screener/snapshot-cache';

type Row = Record<string, any>;
const mem = new Map<PeerMarket, { at: string; model: PeerModel | null; rows: Map<string, Row> }>();
export async function peersOf(m: PeerMarket): Promise<{ builtAt: string | null; model: PeerModel | null; row: (t: string) => Row | null }> {
  const s = await getSnapshot(m); let c = mem.get(m);
  if (s && c?.at !== s.builtAt) { c = { at: s.builtAt, model: fitPeers(m, s.rows as Row[] as never), rows: new Map((s.rows as Row[]).map((r) => [String(r.t).toUpperCase(), r])) }; mem.set(m, c); }
  return { builtAt:c?.at??null, model: c?.model ?? null, row: (t) => c?.rows.get(t.toUpperCase()) ?? null };
}

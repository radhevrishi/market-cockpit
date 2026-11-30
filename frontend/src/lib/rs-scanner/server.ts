// zzz1310e — RS scanner, server side: the daily RS record (KV) and the scan built from the stock-screener snapshot.
//   rs-hist:v1:<M>:<YYYY-MM-DD>   { ticker: rank }    one record per market session (written by the app job "rs-history")
//   rs-hist:v1:<M>:days           the dates kept (newest last, ≤ 90)
// The scan itself is worked out in memory once per snapshot build (lib/rs-scanner/core).
import { kvGet, kvSet } from '@/lib/kv';
import { marketDate } from '@/lib/exchange-calendar';
import { buildRsScan, type RsMarket, type RsScan } from './core';

const DAYS_KEEP = 90;
const TTL_S = 120 * 86_400;
const dayKey = (m: RsMarket, d: string) => `rs-hist:v1:${m}:${d}`;
const daysKey = (m: RsMarket) => `rs-hist:v1:${m}:days`;

async function snapshot(m: RsMarket) {
  const { getSnapshot } = await import('@/lib/screener/snapshot-cache');
  return getSnapshot(m);
}

/** Store today's RS ranks for one market (one record per market session; a later run the same day overwrites it). */
export async function recordRsHistory(m: RsMarket): Promise<{ ok: boolean; date: string | null; count: number; days: number; error?: string }> {
  const s = await snapshot(m);
  if (!s?.rows?.length) return { ok: false, date: null, count: 0, days: 0, error: 'no snapshot' };
  const { rsRanks } = await import('@/lib/screener/rs-rank');
  const ranks = rsRanks(s.rows);
  const date = marketDate(m, new Date(s.builtAt));
  const rec: Record<string, number> = {};
  for (const [t, v] of ranks) rec[t] = v;
  await kvSet(dayKey(m, date), rec, TTL_S);
  const days = ((await kvGet<string[]>(daysKey(m)).catch(() => null)) || []).filter((d) => typeof d === 'string' && d !== date);
  days.push(date); days.sort();
  const kept = days.slice(-DAYS_KEEP);
  await kvSet(daysKey(m), kept, TTL_S);
  return { ok: true, date, count: ranks.size, days: kept.length };
}

/** The stored record nearest to `sessionsAgo` sessions back (counting stored days), or null. */
async function histAgo(m: RsMarket, days: string[], sessionsAgo: number): Promise<Map<string, number> | null> {
  if (days.length <= sessionsAgo) return null;
  const d = days[days.length - 1 - sessionsAgo];
  const rec = await kvGet<Record<string, number>>(dayKey(m, d)).catch(() => null);
  return rec ? new Map(Object.entries(rec)) : null;
}

const MEMO: Map<RsMarket, { builtAt: string; at: number; scan: RsScan }> = (globalThis as any).__MC_RS_SCAN__ || new Map();
(globalThis as any).__MC_RS_SCAN__ = MEMO;

/** The RS scan for a market (worked out once per snapshot build; the stored record is re-read at most every 30 min). */
export async function rsScan(m: RsMarket): Promise<RsScan | null> {
  const s = await snapshot(m);
  if (!s?.rows?.length) return null;
  const hit = MEMO.get(m);
  if (hit && hit.builtAt === s.builtAt && Date.now() - hit.at < 30 * 60_000) return hit.scan;
  const days = ((await kvGet<string[]>(daysKey(m)).catch(() => null)) || []).filter((d) => typeof d === 'string').sort();
  const [w1, w4] = await Promise.all([histAgo(m, days, 5), histAgo(m, days, 20)]);
  const scan = buildRsScan(m, s.rows, s.builtAt, { w1, w4, days: days.length });
  MEMO.set(m, { builtAt: s.builtAt, at: Date.now(), scan });
  return scan;
}

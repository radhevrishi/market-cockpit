// zzz1442 — job + reader for us-final-grades.ts. Newer cards are kept in one KV record and laid over stored days and the bench when
// they are served, so no stored session is rewritten.
import { kvGet, kvSet } from '@/lib/kv';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { applyFinals, applyFinalsToDay, commonTicker, finalCard, finalKey, wantsFinal, type Finals, type UsRow } from '@/lib/us-final-grades';

const KEY = 'us-final-grades:v1';
const KEEP_DAYS = 130;
const today = () => new Date().toISOString().slice(0, 10);

let memo: { at: number; v: Finals } | null = null;
async function finals(): Promise<Finals> {
  if (memo && Date.now() - memo.at < 5 * 60_000) return memo.v;
  try { memo = { at: Date.now(), v: (await kvGet<Finals>(KEY)) || {} }; } catch { return memo?.v || {}; }
  return memo.v;
}
let names: { built: string; map: Map<string, string> } | null = null;
async function listed(): Promise<Map<string, string>> {
  const snap = await Promise.race([getSnapshot('US'), new Promise<null>((r) => setTimeout(() => r(null), 4000))]).catch(() => null);
  if (!snap) return names?.map || new Map();
  if (names?.built !== snap.builtAt) names = { built: snap.builtAt, map: new Map(snap.rows.map((r: any) => [String(r.t).toUpperCase(), String(r.n || '')])) };
  return names!.map;
}

export async function withFinalDay(payload: any): Promise<any> { try { return applyFinalsToDay(payload, await finals(), today()); } catch { return payload; } }
/** Bench entries with their newer card; a name whose full report no longer grades BLOCKBUSTER / STRONG leaves the bench. */
export async function withFinalBench(entries: UsRow[]): Promise<UsRow[]> {
  try { const next = applyFinals(entries, await finals(), today()); return next === entries ? entries : next.filter((r) => r.tier === 'BLOCKBUSTER' || r.tier === 'STRONG'); } catch { return entries; }
}
/** New filings: the common share instead of a note / preferred symbol. */
export async function toCommonTickers(filings: Array<{ ticker?: string | null; company?: string }>): Promise<number> {
  try { const map = await listed(); let n = 0; for (const f of filings) { const c = commonTicker(f.ticker, f.company, map); if (c) { f.ticker = c; n++; } } return n; } catch { return 0; }
}

type Call = (path: string) => Promise<any>;
/** Grades preliminary and wrongly listed cards of the last `sessions` weekdays again. SEC data only, no AI. */
export async function refreshFinals(call: Call, o: { sessions?: number; max?: number; budgetMs?: number } = {}): Promise<{ looked: number; wanted: number; updated: string[] }> {
  const { sessions = 60, max = 60, budgetMs = 15 * 60_000 } = o, t0 = Date.now(), now = today(), map = await listed();
  const store: Finals = { ...((await kvGet<Finals>(KEY)) || {}) };
  const want = new Map<string, { old: UsRow; as: string }>();
  const take = (rows: UsRow[]) => { for (const r of rows) {
    if (!r?.ticker || !r.filing_date || store[finalKey(r)]) continue;
    const common = commonTicker(r.ticker, r.company, map);
    if (common || wantsFinal(r, now)) want.set(finalKey(r), { old: r, as: common || String(r.ticker) });
  } };
  take((await kvGet<any>('bench:us:server:v1'))?.entries || []);
  let looked = 0;
  for (let i = 1; looked < sessions && i < sessions * 1.5 && Date.now() - t0 < budgetMs / 2; i++) {
    const d = new Date(Date.now() - i * 86_400_000); if (d.getUTCDay() % 6 === 0) continue;
    looked++;
    const p = await call(`/api/v1/earnings/graded-us?date=${d.toISOString().slice(0, 10)}&days=1&cache_only=1`).catch(() => null);
    if (p?.by_tier) take((Object.values(p.by_tier) as UsRow[][]).flat());
  }
  const list = [...want.values()].slice(0, max), updated: string[] = [];
  for (let i = 0; i < list.length && Date.now() - t0 < budgetMs; i += 4) {
    const part = list.slice(i, i + 4);
    const p = await call(`/api/v1/earnings/graded-us?tickers=${part.map((x) => encodeURIComponent(x.as)).join(',')}`).catch(() => null);
    const fresh = new Map<string, UsRow>((Object.values(p?.by_tier || {}) as UsRow[][]).flat().map((r) => [String(r.ticker), r]));
    for (const x of part) { const f = finalCard(x.old, fresh.get(x.as)); if (f) { store[finalKey(x.old)] = f; updated.push(`${x.old.ticker} ${x.old.tier} → ${f.ticker} ${f.tier}`); } }
  }
  if (updated.length) {
    for (const k of Object.keys(store)) if (Date.parse(now) - Date.parse(k.split('|')[1]) > KEEP_DAYS * 86_400_000) delete store[k];
    await kvSet(KEY, store, KEEP_DAYS * 86_400); memo = null;
  }
  return { looked, wanted: want.size, updated };
}

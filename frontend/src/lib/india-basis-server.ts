// zzz1441 — reads the stored company pages and repairs graded days that used parent-only figures (see india-basis.ts). No outside calls, no AI.
import { dbQuery } from '@/lib/db';
import { kvGet, kvSet } from '@/lib/kv';
import { GRADED_CACHE_VERSION, gradedKey } from '@/lib/graded-cache-key';
import { clearGradedSessionMemo, istSessionDaysBack } from '@/lib/graded-session-index';
import { regradeIndiaCard } from '@/lib/india-regrade';
import { BENCH_KEY, BENCH_TTL_S } from '@/lib/server-bench-upsert';
import { yieldToServer } from '@/lib/screener/yield';
import { repairBench, repairDay, type BasisRef } from '@/lib/india-basis';

/** The quarterly tables of the stored group pages. A failed read is an empty map: nothing is judged. */
export async function groupRefs(tickers: string[], query: typeof dbQuery = dbQuery): Promise<Map<string, BasisRef>> {
  const out = new Map<string, BasisRef>();
  const want = Array.from(new Set(tickers.map((t) => String(t).toUpperCase()).filter(Boolean)));
  for (let i = 0; i < want.length; i += 300) {
    // zzz1447 — dbQuery answers with the rows themselves. This read `.rows`, so nothing was ever found and no card was corrected.
    const r = await query<{ ticker: string; q: BasisRef['q']; basis: string | null }>(`SELECT ticker, payload->'raw'->'T'->'q' AS q, payload->>'basis' AS basis FROM screener_store WHERE market = 'IN' AND kind = 'fund' AND ticker = ANY($1)`, [want.slice(i, i + 300)]).catch(() => []);
    for (const x of r) if (x.q) out.set(String(x.ticker).toUpperCase(), { q: x.q, basis: x.basis });
    await yieldToServer();
  }
  return out;
}

export async function repairIndiaBasis(days = 80): Promise<{ sessions: number; changed: any[]; bench: { replaced: number; removed: number } }> {
  const changed: any[] = []; const cards: any[] = []; let sessions = 0;
  for (const d of istSessionDaysBack(Math.ceil(days * 5 / 7)).slice(0, days)) {
    const key = gradedKey(d);
    const p: any = await kvGet<any>(key).catch(() => null);
    if (!p?.by_tier) continue;
    sessions++;
    const rows = Object.values(p.by_tier).flat() as any[];
    const refs = await groupRefs(rows.map((r) => r?.ticker));
    const fixed = repairDay(p, refs, (c) => regradeIndiaCard(c, GRADED_CACHE_VERSION));
    if (fixed) {
      await kvSet(key, fixed.payload, 365 * 24 * 3600);
      cards.push(...fixed.cards); for (const c of fixed.changed) changed.push({ d, ...c });
    }
    await yieldToServer();
  }
  let bench = { replaced: 0, removed: 0 };
  if (cards.length) {
    clearGradedSessionMemo();
    const doc: any = await kvGet<any>(BENCH_KEY).catch(() => null);
    if (Array.isArray(doc?.entries)) {
      const r = repairBench(doc.entries, cards);
      if (r.replaced || r.removed) await kvSet(BENCH_KEY, { ...doc, entries: r.entries, count: r.entries.length, updatedAt: new Date().toISOString() }, BENCH_TTL_S);
      bench = { replaced: r.replaced, removed: r.removed };
    }
  }
  return { sessions, changed, bench };
}

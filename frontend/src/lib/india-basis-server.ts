// zzz1441 — reads the stored company pages and repairs graded days that used parent-only figures (see india-basis.ts). No outside calls, no AI.
import { dbQuery } from '@/lib/db';
import { kvGet, kvSet } from '@/lib/kv';
import { GRADED_CACHE_VERSION, gradedKey } from '@/lib/graded-cache-key';
import { clearGradedSessionMemo, istSessionDaysBack } from '@/lib/graded-session-index';
import { regradeIndiaCard } from '@/lib/india-regrade';
import { BENCH_KEY, BENCH_TTL_S } from '@/lib/server-bench-upsert';
import { yieldToServer } from '@/lib/screener/yield';
import { forgetCachedRoute } from '@/lib/server-memo';
import { swrForget } from '@/lib/swr-cache';
import { countOk, newCount, repairBench, repairDay, type BasisChange, type BasisCount, type BasisRef } from '@/lib/india-basis';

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

/** zzz1454 — the last run: how many cards were compared, which were corrected, which could not be judged (earnings/coverage?summary=1 → basis). */
export const BASIS_REPORT_KEY = 'india-basis:v1';
export interface BasisReport { at: string; ok: boolean; sessions: number; count: BasisCount; changed: Array<BasisChange & { d: string }>; bench: { replaced: number; removed: number }; /** the last corrections, newest run first */ log?: Array<BasisChange & { d: string; at: string }> }
export async function readBasisReport(): Promise<BasisReport | null> { return kvGet<BasisReport>(BASIS_REPORT_KEY).catch(() => null); }

export async function repairIndiaBasis(days = 80): Promise<BasisReport> {
  const count = newCount();
  const changed: BasisReport['changed'] = []; const cards: any[] = []; let sessions = 0;
  for (const d of istSessionDaysBack(Math.ceil(days * 5 / 7)).slice(0, days)) {
    const key = gradedKey(d);
    const p: any = await kvGet<any>(key).catch(() => null);
    if (!p?.by_tier) continue;
    sessions++;
    const rows = Object.values(p.by_tier).flat() as any[];
    const refs = await groupRefs(rows.map((r) => r?.ticker));
    const fixed = repairDay(p, refs, (c) => regradeIndiaCard(c, GRADED_CACHE_VERSION), count);
    if (fixed) {
      await kvSet(key, fixed.payload, 365 * 24 * 3600);
      await swrForget(`graded-swr:${key}`); forgetCachedRoute(`graded|${key}`);   // the page keeps its own copies of a day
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
  const at = new Date().toISOString(), old = await readBasisReport();
  const report: BasisReport = { at, ok: sessions > 0 && countOk(count), sessions, count, changed, bench, log: [...changed.map((c) => ({ ...c, at })), ...(old?.log || [])].slice(0, 200) };
  await kvSet(BASIS_REPORT_KEY, report, 120 * 86_400);
  return report;
}

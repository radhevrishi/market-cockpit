// zzz1332 — server side of lib/gu-us-quarters: one US company's quarterly / yearly sales and net income from its SEC company-facts
// file, kept 24 h per ticker in KV (a miss 2 h), so the guidance focus list can check year-to-date delivery. Bounded: callers pass
// a deadline; names not reached simply have no series yet and are read on the next visit.
import { kvGet, kvSet } from '@/lib/kv';
import { tickerToCik, companyFacts } from '@/lib/us-edgar';
import { usDeliverySeries, US_DELIVERY_VERSION, type UsDeliverySeries } from '@/lib/gu-us-quarters';

const key = (t: string) => `gu-us-delivery:v${US_DELIVERY_VERSION}:${t.toUpperCase()}`;
type Stored = { s: UsDeliverySeries | null; at: number };

export async function usDeliveryFor(tickers: string[], deadlineAt: number, concurrency = 3): Promise<Record<string, UsDeliverySeries>> {
  const out: Record<string, UsDeliverySeries> = {};
  const hits = await Promise.all(tickers.map((t) => kvGet<Stored>(key(t)).catch(() => null)));
  const todo: string[] = [];
  tickers.forEach((t, i) => { const h = hits[i]; if (h && typeof h.at === 'number') { if (h.s) out[t] = h.s; } else todo.push(t); });
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const t = todo[i++];
      if (Date.now() > deadlineAt - 4_000) return;
      let s: UsDeliverySeries | null = null;
      try {
        const cik = await tickerToCik(t);
        const f = cik ? await Promise.race([companyFacts(cik), new Promise<null>((r) => setTimeout(() => r(null), Math.max(1_000, deadlineAt - Date.now() - 2_000)))]) : null;
        if (!f) { if (cik) continue; }   // not reached in time: leave unstored, read again next visit
        else s = usDeliverySeries(f);
      } catch { continue; }
      if (s) out[t] = s;
      await kvSet(key(t), { s, at: Date.now() } as Stored, s ? 24 * 3600 : 2 * 3600).catch(() => null);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  return out;
}

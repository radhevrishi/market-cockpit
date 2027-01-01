// zzz1280 — "Since added": how the share has done from the close of the session it joined the Transformational Gainers board
// to the latest close. Prices come from the free daily chart series the app already uses (Yahoo / NSE, cached) — no AI, no paid API.
import type { Bar } from '../chart-math';

export interface SinceAdded { base: number; baseDate: string; last: number; lastDate: string; pct: number; sessions: number }

const isoOf = (t: number) => new Date(t < 1e11 ? t * 1000 : t).toISOString().slice(0, 10);

/** Pure: close on the added session (or the first session after it) → latest close. Null when the series does not cover it. */
export function sinceAdded(bars: Bar[], sessionDate: string): SinceAdded | null {
  const ok = (bars || []).filter((b) => Number.isFinite(b.c) && b.c > 0);
  if (!ok.length) return null;
  const i = ok.findIndex((b) => isoOf(b.t) >= sessionDate);
  if (i < 0) return null;
  // the added session must be in the series (within 4 days), else the base would be a different day's price
  const baseDate = isoOf(ok[i].t);
  if ((Date.parse(`${baseDate}T00:00:00Z`) - Date.parse(`${sessionDate}T00:00:00Z`)) / 86_400_000 > 4) return null;
  const last = ok[ok.length - 1];
  const pct = Math.round(((last.c - ok[i].c) / ok[i].c) * 1000) / 10;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { base: r2(ok[i].c), baseDate, last: r2(last.c), lastDate: isoOf(last.t), pct, sessions: ok.length - 1 - i };
}

type LoadBars = (market: 'IN' | 'US', ticker: string) => Promise<Bar[] | null>;

/** Multiple signals on the same share need a single adjusted chart, even
 * across overlapping reads. Keep moves by date and market, never the bars. */
export function createSinceLookup(load: LoadBars) {
  const memo = new Map<string, { until: number; value: SinceAdded | null }>();
  const pending = new Map<string, Promise<Bar[] | null>>();
  return async (keys: string[]): Promise<Record<string, SinceAdded | null>> => {
    const out: Record<string, SinceAdded | null> = {};
    const dates = new Map<string, string[]>();
    for (const key of new Set(keys)) {
      if (!/^(IN|US):[A-Z0-9&.\-]{1,20}:\d{4}-\d{2}-\d{2}$/.test(key)) continue;
      const hit = memo.get(key);
      if (hit && Date.now() < hit.until) { out[key] = hit.value; continue; }
      const symbol = key.slice(0, -11);
      const group = dates.get(symbol) ?? [];
      group.push(key);
      dates.set(symbol, group);
    }
    const work = dates.entries();
    const worker = async () => {
      for (const [symbol, group] of work) {
        let task = pending.get(symbol);
        if (!task) {
          task = Promise.resolve().then(() => load(symbol.slice(0, 2) as 'IN' | 'US', symbol.slice(3)))
            .catch(() => null).finally(() => pending.delete(symbol));
          pending.set(symbol, task);
        }
        const bars = await task;
        for (const key of group) {
          let value: SinceAdded | null = null;
          try { if (bars) value = sinceAdded(bars, key.slice(-10)); } catch { /* malformed price series */ }
          memo.delete(key);
          memo.set(key, { value, until: Date.now() + (value ? 30 * 60_000 : 15_000) });
          if (memo.size > 3000) memo.delete(memo.keys().next().value!);
          out[key] = value;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, dates.size) }, worker));
    return out;
  };
}

export const sinceAddedMany = createSinceLookup(async (market, ticker) => {
  const { getDailySeries } = await import('../chart-data');
  return (await getDailySeries(market, ticker, '2y'))?.bars ?? null;
});

// Price performance from a tracking date, using the existing daily chart series.
import type { Bar } from '../chart-math';
import { lastCompletedSession } from '../exchange-calendar';

export interface SinceAdded {
  base: number; baseDate: string; last: number; lastDate: string; pct: number; sessions: number;
  forward?: { 5: number | null; 20: number | null };
}

const isoOf = (t: number) => new Date(t < 1e11 ? t * 1000 : t).toISOString().slice(0, 10);

/** From the first eligible close. Tracking mode starts after the tracking date and records fixed session horizons. */
export function sinceAdded(bars: Bar[], sessionDate: string, options: { afterSession?: boolean; through?: string } = {}): SinceAdded | null {
  const start = Date.parse(`${sessionDate}T00:00:00Z`);
  if (!Number.isFinite(start)) return null;
  const ok = (bars || []).filter((b) => Number.isFinite(b.t) && Number.isFinite(b.c) && b.c > 0
    && (!options.through || isoOf(b.t) <= options.through)).sort((a, b) => a.t - b.t);
  if (!ok.length) return null;
  const i = ok.findIndex((b) => options.afterSession ? isoOf(b.t) > sessionDate : isoOf(b.t) >= sessionDate);
  if (i < 0) return null;
  // the added session must be in the series (within 4 days), else the base would be a different day's price
  const baseDate = isoOf(ok[i].t);
  if ((Date.parse(`${baseDate}T00:00:00Z`) - start) / 86_400_000 > (options.afterSession ? 7 : 4)) return null;
  const last = ok[ok.length - 1];
  const returnTo = (b: Bar) => Math.round(((b.c - ok[i].c) / ok[i].c) * 1000) / 10;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const result: SinceAdded = { base: r2(ok[i].c), baseDate, last: r2(last.c), lastDate: isoOf(last.t), pct: returnTo(last), sessions: ok.length - 1 - i };
  if (options.afterSession) result.forward = { 5: ok[i + 5] ? returnTo(ok[i + 5]) : null, 20: ok[i + 20] ? returnTo(ok[i + 20]) : null };
  return result;
}

const MEMO = new Map<string, { at: number; through?: string; v: SinceAdded | null }>();
const TTL_MS = 30 * 60_000;

/** For each "market:ticker:date", the since-added move. Uses the shared chart cache; 6 at a time; memoised 30 min. */
export async function sinceAddedMany(keys: string[], afterSession = false): Promise<Record<string, SinceAdded | null>> {
  const { getDailySeries } = await import('../chart-data');
  const out: Record<string, SinceAdded | null> = {};
  const todo = [...new Set(keys)].filter((k) => /^(IN|US):[A-Z0-9&.\-]{1,20}:\d{4}-\d{2}-\d{2}$/.test(k));
  const now = new Date();
  const completed = afterSession ? { IN: lastCompletedSession('IN', now), US: lastCompletedSession('US', now) } : null;
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const k = todo[i++];
      const [m, t, d] = k.split(':');
      const market = m as 'IN' | 'US';
      const through = completed?.[market];
      const cacheKey = afterSession ? `${k}:after` : k;
      const hit = MEMO.get(cacheKey);
      if (hit && hit.through === through && now.getTime() - hit.at < TTL_MS) { out[k] = hit.v; continue; }
      let v: SinceAdded | null = null;
      try { const s = await getDailySeries(market, t, '2y'); v = s ? sinceAdded(s.bars, d, { afterSession, through }) : null; } catch { v = null; }
      MEMO.set(cacheKey, { at: Date.now(), through, v });
      out[k] = v;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (MEMO.size > 3000) for (const k of [...MEMO.keys()].slice(0, MEMO.size - 3000)) MEMO.delete(k);
  return out;
}

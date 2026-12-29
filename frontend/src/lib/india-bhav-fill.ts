// zzz1336 — Yahoo sometimes leaves out a whole recent session for some Indian stocks (NELCAST / HMAAGRO: 4 Dec then 8 Dec,
// no 7 Dec), so a daily rule ran one session behind and the averages had a hole. NSE's own daily price files (stored by the
// India screener build: sec_frame_cache 'nse-bhav:<date>') fill those days. Server only. Last 12 weekdays, memo 10 minutes.
import type { Bar } from './chart-math';
import { isNseSession } from './nse-day-file';

type NseDayArr = [number, number?, number?, number?, number?, number?, ...unknown[]];   // [close, ?, volume, open, high, low, …]
type Memo = { at: number; days: { date: string; px: Record<string, NseDayArr> }[] };
let memo: Memo | null = null;
let inflight: Promise<Memo> | null = null;

async function recentBhav(): Promise<Memo> {
  if (memo && Date.now() - memo.at < 10 * 60_000) return memo;
  if (inflight) return inflight;
  inflight = (async () => {
    const keys: string[] = [];
    for (let k = 0; keys.length < 12 && k < 20; k++) {
      const d = new Date(Date.now() - k * 86_400_000).toISOString().slice(0, 10);
      if (isNseSession(d)) keys.push(`nse-bhav:${d}`);   // zzz1500: a holiday's file repeats the day before
    }
    let m: Memo;
    try {
      const { dbQuery } = await import('./db');
      const rows = await dbQuery<{ key: string; data: any }>(`SELECT key, data FROM sec_frame_cache WHERE key = ANY($1)`, [keys]);
      m = { at: Date.now(), days: rows.map((r) => ({ date: r.key.slice(9), px: (r.data?.px ?? r.data ?? {}) as Record<string, NseDayArr> })).filter((d) => d.px && typeof d.px === 'object') };
    } catch { m = { at: Date.now(), days: [] }; }
    memo = m;
    return m;
  })().finally(() => { inflight = null; });
  return inflight;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Adds NSE's bar for any of the last 12 weekdays that Yahoo is missing (and lies after the first bar). Returns how many were added. */
export async function fillIndiaFromBhav<T extends Bar>(bars: T[], symbol: string): Promise<{ bars: T[]; added: string[] }> {
  if (!bars.length) return { bars, added: [] };
  const m = await recentBhav();
  if (!m?.days.length) return { bars, added: [] };
  const sym = symbol.toUpperCase();
  const have = new Set(bars.map((b) => new Date(b.t).toISOString().slice(0, 10)));
  const firstDay = new Date(bars[0].t).toISOString().slice(0, 10);
  const lastC = bars[bars.length - 1].c;
  const add: T[] = [];
  for (const d of m.days) {
    if (have.has(d.date) || d.date < firstDay) continue;
    const day = d.px[sym];
    if (!Array.isArray(day) || !fin(day[0])) continue;
    const [c, , v, o, h, l] = day as number[];
    if (lastC > 0 && Math.abs(c / lastC - 1) > 0.5) continue;   // a different instrument / a corporate action we cannot place — leave it
    const ohl = fin(o) && fin(h) && fin(l);
    add.push({ ...(bars[0] as T), t: Date.parse(`${d.date}T00:00:00Z`), o: ohl ? o : c, h: ohl ? Math.max(h, c) : c, l: ohl ? Math.min(l, c) : c, c, v: fin(v) ? v : 0 });
  }
  if (!add.length) return { bars, added: [] };
  const out = [...bars, ...add].sort((a, b) => a.t - b.t);
  return { bars: out, added: add.map((b) => new Date(b.t).toISOString().slice(0, 10)).sort() };
}

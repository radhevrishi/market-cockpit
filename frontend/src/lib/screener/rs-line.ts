// zzz1310e — RS LINE (stock ÷ index) and past relative-strength scores, from the same daily bars as the price figures.
// Pure, no network. Kept apart from tech.ts on purpose (other patches change tech.ts): tech-fetch adds these few figures to the
// stored entry and marks them with RSL_VERSION, so an entry without them is read again after the due ones.
//
//   rslD  — sessions since the RS line made its 52-week high (0 = today is the high). Absent = no index data.
//   rslG  — % the RS line is under that high now (0 at the high).
//   rsl1M — RS line change over 21 sessions, %.
//   rsS5 / rsS20 — the weighted relative-strength SCORE (3M 40% · 6M 30% · 1Y 30%, as lib/screener/rs-rank) as it stood
//          5 and 20 sessions ago. Ranked across a snapshot they give the RS rank one and four weeks ago without stored history.
import type { DailyBars } from './tech';

export const RSL_VERSION = 1;
export const RSL_WINDOW = 252;   // sessions in a year

export interface RsLineFigures {
  rslD: number | null; rslG: number | null; rsl1M: number | null; rsS5: number | null; rsS20: number | null;
}
export const RSL_ROW_KEYS = ['rslD', 'rslG', 'rsl1M', 'rsS5', 'rsS20'] as const;

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** date → index close, from the index's daily bars. */
export function benchDailyMap(d: readonly string[], c: readonly number[]): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < d.length; i++) if (fin(c[i]) && c[i] > 0) m.set(d[i], c[i]);
  return m;
}

function isoShift(iso: string, days: number): string {
  const t = Date.parse(iso + 'T00:00:00Z') - days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
/** last index i ≤ hi with d[i] ≤ iso, or -1 */
function lastOnOrBefore(d: readonly string[], iso: string, hi: number): number {
  let lo = 0, h = hi, ans = -1;
  while (lo <= h) { const mid = (lo + h) >> 1; if (d[mid] <= iso) { ans = mid; lo = mid + 1; } else h = mid - 1; }
  return ans;
}

/** The weighted RS score as it stood at bar `end` (performance = close against the OPEN of the session on/before 90 / 180 / 365
 *  days earlier, the screener's own rule). Needs the 3-month window plus one more, like rs-rank's rsScore. */
export function rsScoreAt(b: DailyBars, end: number): number | null {
  if (end < 1 || end >= b.c.length) return null;
  const last = b.c[end], day = b.d[end];
  const perf = (days: number): number | null => {
    const i = lastOnOrBefore(b.d, isoShift(day, days), end);
    if (i < 0 || i >= end) return null;
    // the window must really be covered: the first bar must be on/before the target date
    if (b.d[0] > isoShift(day, days)) return null;
    const o = b.o[i];
    return fin(o) && o > 0 && fin(last) ? (last / o - 1) * 100 : null;
  };
  const p3 = perf(90); if (p3 == null) return null;
  const parts: Array<[number, number]> = [[p3, 0.4]];
  const p6 = perf(180), p1 = perf(365);
  if (p6 != null) parts.push([p6, 0.3]);
  if (p1 != null) parts.push([p1, 0.3]);
  if (parts.length < 2) return null;
  let w = 0, s = 0;
  for (const [v, k] of parts) { s += v * k; w += k; }
  return r2(s / w);
}

/** RS line figures for one company. `bench` empty / missing → the RS-line fields are null (unknown), the past scores still count. */
export function rsLineFigures(b: DailyBars, bench: Map<string, number> | null | undefined): RsLineFigures {
  const n = b.c.length;
  const out: RsLineFigures = { rslD: null, rslG: null, rsl1M: null, rsS5: null, rsS20: null };
  if (n < 2) return out;
  out.rsS5 = n > 6 ? rsScoreAt(b, n - 6) : null;
  out.rsS20 = n > 21 ? rsScoreAt(b, n - 21) : null;
  if (!bench || !bench.size) return out;
  // ratio per bar; a day the index did not trade uses the index's last close before it (looked up once, in order)
  const dates = [...bench.keys()].sort();
  const from = Math.max(0, n - RSL_WINDOW);
  const ratio: Array<number | null> = new Array(n - from).fill(null);
  let j = 0, lastB: number | null = null;
  for (let i = 0; i < n; i++) {
    while (j < dates.length && dates[j] <= b.d[i]) { lastB = bench.get(dates[j]) ?? lastB; j++; }
    if (i < from) continue;
    // the index's last close must be recent (≤ 7 days old), else the ratio is not comparable
    const bd = j > 0 ? dates[j - 1] : null;
    const fresh = bd != null && Date.parse(b.d[i] + 'T00:00:00Z') - Date.parse(bd + 'T00:00:00Z') <= 7 * 86_400_000;
    ratio[i - from] = fresh && lastB && fin(b.c[i]) && b.c[i] > 0 ? b.c[i] / lastB : null;
  }
  const L = ratio.length;
  const now = ratio[L - 1];
  if (now == null) return out;
  const known = ratio.filter((x) => x != null).length;
  if (known < 60) return out;   // under ~3 months of RS line: no "52-week" high to speak of
  let maxI = -1, maxV = -Infinity;
  for (let i = 0; i < L; i++) { const v = ratio[i]; if (v != null && v >= maxV) { maxV = v; maxI = i; } }   // ≥: the latest equal high wins
  out.rslD = L - 1 - maxI;
  out.rslG = r2((now / maxV - 1) * 100);
  const back = ratio[L - 22];
  out.rsl1M = back != null && back > 0 ? r2((now / back - 1) * 100) : null;
  return out;
}

/** Copy the stored RS-line figures onto the snapshot rows (both builds call this after assembling the rows). */
export function applyRsLine(rows: Array<Record<string, any>>, entryOf: (t: string) => (Partial<RsLineFigures> & { rslV?: number }) | undefined): void {
  for (const r of rows) {
    const e = entryOf(r.t);
    if (!e || e.rslV !== RSL_VERSION) continue;
    for (const k of RSL_ROW_KEYS) if (fin(e[k])) r[k] = e[k];
  }
}

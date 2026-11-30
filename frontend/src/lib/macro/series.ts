// zzz1310f — RADHEV MACRO port: plain time-series helpers (pure, no I/O).
// A Series is dates (YYYY-MM-DD, ascending) + values. Missing data is never invented: every helper returns null when it
// cannot answer from the data it was given.

export interface Series { id: string; d: string[]; v: number[] }

export const DAY_MS = 86_400_000;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addMonths = (day: string, n: number): string => {
  const t = new Date(`${day}T00:00:00Z`);
  const y = t.getUTCFullYear(), m = t.getUTCMonth() + n, dd = t.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return isoDay(Date.UTC(y, m, Math.min(dd, last)));
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

export const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Index of the last observation on or before `day`, or -1. */
export function idxOnOrBefore(s: Series, day: string): number {
  let lo = 0, hi = s.d.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (s.d[mid] <= day) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

export function latest(s: Series | null | undefined): { d: string; v: number } | null {
  if (!s || !s.v.length) return null;
  return { d: s.d[s.d.length - 1], v: s.v[s.v.length - 1] };
}

/** The value `months` before the series' own last date (at or before that day). Null when the history does not reach back. */
export function monthsAgo(s: Series | null | undefined, months: number): number | null {
  const l = latest(s); if (!s || !l) return null;
  const i = idxOnOrBefore(s, addMonths(l.d, -months));
  return i >= 0 ? s.v[i] : null;
}

/** Latest minus the value `months` earlier (same units). */
export function change(s: Series | null | undefined, months: number): number | null {
  const l = latest(s), p = monthsAgo(s, months);
  return l && num(p) ? l.v - p : null;
}

/** Percent change over `months` (for price / index levels). */
export function pctChange(s: Series | null | undefined, months: number): number | null {
  const l = latest(s), p = monthsAgo(s, months);
  return l && num(p) && p !== 0 ? (l.v / p - 1) * 100 : null;
}

/** Year-on-year % of an index series (CPI, PCE …). */
export const yoy = (s: Series | null | undefined) => pctChange(s, 12);

/** Annualised % change over the last `months` (for inflation momentum: 3-month annualised core PCE …). */
export function annualised(s: Series | null | undefined, months: number): number | null {
  const l = latest(s), p = monthsAgo(s, months);
  if (!l || !num(p) || p <= 0) return null;
  return (Math.pow(l.v / p, 12 / months) - 1) * 100;
}

/** Min / max over the last `months` (inclusive of the latest value). */
export function rangeOver(s: Series | null | undefined, months: number): { min: number; max: number; minD: string; maxD: string } | null {
  const l = latest(s); if (!s || !l) return null;
  const from = addMonths(l.d, -months);
  let min = Infinity, max = -Infinity, minD = '', maxD = '';
  for (let i = s.d.length - 1; i >= 0 && s.d[i] >= from; i--) {
    if (s.v[i] < min) { min = s.v[i]; minD = s.d[i]; }
    if (s.v[i] > max) { max = s.v[i]; maxD = s.d[i]; }
  }
  return isFinite(min) ? { min, max, minD, maxD } : null;
}

/** Simple moving average of the last n observations. */
export function sma(s: Series | null | undefined, n: number): number | null {
  if (!s || s.v.length < n) return null;
  let t = 0; for (let i = s.v.length - n; i < s.v.length; i++) t += s.v[i];
  return t / n;
}

/** Z-score of the latest value against the last `years` of history (needs ≥ 20 points). */
export function zScore(s: Series | null | undefined, years = 5): number | null {
  const l = latest(s); if (!s || !l) return null;
  const from = addMonths(l.d, -12 * years);
  const xs: number[] = [];
  for (let i = s.d.length - 1; i >= 0 && s.d[i] >= from; i--) xs.push(s.v[i]);
  if (xs.length < 20) return null;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
  return sd > 0 ? (l.v - m) / sd : null;
}

/** Keep the last observation of each ISO week (and always the final observation). Daily → weekly to keep payloads small. */
export function toWeekly(s: Series): Series {
  if (s.d.length < 2) return s;
  const out: Series = { id: s.id, d: [], v: [] };
  const wk = (d: string) => { const t = Date.parse(`${d}T00:00:00Z`); const day = (new Date(t).getUTCDay() + 6) % 7; return isoDay(t - day * DAY_MS); };
  for (let i = 0; i < s.d.length; i++) {
    const last = i === s.d.length - 1 || wk(s.d[i + 1]) !== wk(s.d[i]);
    if (last) { out.d.push(s.d[i]); out.v.push(s.v[i]); }
  }
  return out;
}

/** Series made from two series on their common dates (a − b, a ÷ b …). */
export function combine(a: Series | null | undefined, b: Series | null | undefined, id: string, f: (x: number, y: number) => number | null): Series | null {
  if (!a || !b || !a.v.length || !b.v.length) return null;
  const out: Series = { id, d: [], v: [] };
  for (let i = 0; i < a.d.length; i++) {
    const j = idxOnOrBefore(b, a.d[i]);
    if (j < 0 || daysBetween(b.d[j], a.d[i]) > 10) continue;
    const r = f(a.v[i], b.v[j]);
    if (num(r)) { out.d.push(a.d[i]); out.v.push(r); }
  }
  return out.v.length ? out : null;
}

/** YoY % series of an index series (monthly). */
export function yoySeries(s: Series | null | undefined, id: string): Series | null {
  if (!s) return null;
  const out: Series = { id, d: [], v: [] };
  for (let i = 0; i < s.d.length; i++) {
    const j = idxOnOrBefore(s, addMonths(s.d[i], -12));
    if (j < 0 || daysBetween(s.d[j], addMonths(s.d[i], -12)) > 20) continue;
    out.d.push(s.d[i]); out.v.push((s.v[i] / s.v[j] - 1) * 100);
  }
  return out.v.length ? out : null;
}

/** The last `months` of a series, at most `maxPts` points (evenly thinned, last point kept) — for sparklines. */
export function tail(s: Series | null | undefined, months: number, maxPts = 120): { d: string[]; v: number[] } {
  const l = latest(s); if (!s || !l) return { d: [], v: [] };
  const from = addMonths(l.d, -months);
  let i0 = s.d.length; while (i0 > 0 && s.d[i0 - 1] >= from) i0--;
  const d = s.d.slice(i0), v = s.v.slice(i0);
  if (d.length <= maxPts) return { d, v };
  const step = (d.length - 1) / (maxPts - 1);
  const od: string[] = [], ov: number[] = [];
  for (let k = 0; k < maxPts; k++) { const i = Math.round(k * step); od.push(d[i]); ov.push(v[i]); }
  return { d: od, v: ov };
}

/** Parse FRED's public CSV (observation_date,ID) — "." and blanks are missing values, skipped. */
export function parseFredCsv(id: string, csv: string): Series | null {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2 || !/^(observation_date|DATE)/i.test(lines[0])) return null;
  const out: Series = { id, d: [], v: [] };
  for (let i = 1; i < lines.length; i++) {
    const [d, raw] = lines[i].split(',');
    const v = Number(raw);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '') || raw == null || raw.trim() === '' || raw.trim() === '.' || !Number.isFinite(v)) continue;
    out.d.push(d); out.v.push(v);
  }
  return out.v.length ? out : null;
}

/** Parse FRED's JSON API answer (series/observations). */
export function parseFredJson(id: string, j: any): Series | null {
  const obs: any[] = Array.isArray(j?.observations) ? j.observations : [];
  const out: Series = { id, d: [], v: [] };
  for (const o of obs) { const v = Number(o?.value); if (o?.value === '.' || !Number.isFinite(v) || !/^\d{4}-\d{2}-\d{2}$/.test(o?.date || '')) continue; out.d.push(o.date); out.v.push(v); }
  return out.v.length ? out : null;
}

// zzz1441 — group (consolidated) figures against parent-only (standalone) figures (pure).
// Found on 22 Dec 2026: BLS International was graded BLOCKBUSTER on "sales ₹87 Cr, +89%". Those are the parent company's figures. The
// group sold ₹973 Cr (+32%). On the filing day screener.in often has the new quarter on the parent page first; the group page follows
// hours later, and a graded day is never read again. The company page kept for the stock screener holds the group's quarters, so a
// card can be checked against it: the same quarter (or, before that is known, the year-ago quarter) must agree.
type Tab = { headers: string[]; rows: Record<string, (number | null)[]> } | null | undefined;
export interface BasisRef { q: Tab; basis?: string | null }

const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** '2026-09-30' → 'Sep 2026'; minusYears 1 → 'Sep 2025' */
export function quarterHeader(iso: string | null | undefined, minusYears = 0): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(String(iso || ''));
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${M[+m[2] - 1]} ${+m[1] - minusYears}` : null;
}
/** zzz1454 — a table line by its label. The stored pages print "Sales", "Net Profit", "EPS in Rs"; this looked for 'sales' and never found one, so
 *  no card was ever corrected (the test data had small letters). Capitals and spacing do not matter any more. */
const label = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
export const rowOf = (t: Tab, ...names: string[]): (number | null)[] | null => {
  for (const n of names) { const k = Object.keys(t?.rows || {}).find((x) => label(x) === n); if (k) return t!.rows[k]; }
  return null;
};
const yoy = (a: number | null, b: number | null): number | null => (fin(a) && fin(b) && b > 0 ? Math.round((a / b - 1) * 1000) / 10 : null);

export interface GroupQuarter { sales: number; salesPrev: number | null; op: number | null; opPrev: number | null; pat: number | null; patPrev: number | null; eps: number | null; epsPrev: number | null; qs: number[]; qp: number[]; qe: number[] }
/** The group's figures for the quarter that ends on `iso`, from the stored company page; null when the page does not have it. */
export function groupQuarter(ref: BasisRef | null | undefined, iso: string | null | undefined): GroupQuarter | null {
  const t = ref?.q; const cur = quarterHeader(iso), prev = quarterHeader(iso, 1);
  if (!t || !cur) return null;
  const i = t.headers.indexOf(cur); if (i < 0) return null;
  const j = prev ? t.headers.indexOf(prev) : -1;
  const s = rowOf(t, 'sales', 'revenue'), o = rowOf(t, 'operating profit', 'financing profit'), p = rowOf(t, 'net profit'), e = rowOf(t, 'eps in rs');
  const at = (r: (number | null)[] | null, k: number) => (r && k >= 0 && fin(r[k]) ? (r[k] as number) : null);
  const sales = at(s, i); if (!fin(sales) || sales <= 0) return null;
  const last = (r: (number | null)[] | null) => (r ? r.slice(Math.max(0, i - 12), i + 1).filter(fin) : []);
  return { sales, salesPrev: at(s, j), op: at(o, i), opPrev: at(o, j), pat: at(p, i), patPrev: at(p, j), eps: at(e, i), epsPrev: at(e, j), qs: last(s), qp: last(p), qe: last(e) };
}

export type BasisVerdict = 'SAME' | 'DIFFERENT' | 'YEAR_AGO_DIFFERENT' | 'HALF_YEAR' | 'UNKNOWN';
/** zzz1454 — the card's "quarter" is really two quarters: some group pages only print half-years (Prakash Industries ₹1,928 Cr, Gulshan Polyols). */
function isHalfYear(row: { latest_quarter_end_iso?: string | null; sales_curr_cr?: number | null }, ref: BasisRef): boolean {
  const m = /^(\d{4})-(\d{2})/.exec(String(row.latest_quarter_end_iso || '')), s = row.sales_curr_cr; if (!m || !fin(s) || s <= 0) return false;
  const k = +m[1] * 12 + +m[2] - 1, at = (n: number) => ref.q?.headers.indexOf(`${M[n % 12]} ${Math.floor(n / 12)}`) ?? -1;
  const i = at(k), j = at(k - 3), v = rowOf(ref.q, 'sales', 'revenue'), a = v?.[i], b = v?.[j];
  return i >= 0 && j >= 0 && fin(a) && fin(b) && a > 0 && b > 0 && s / a > 1.3 && Math.abs(s - a - b) <= Math.max(1, (a + b) * 0.03);
}
/** Do a card's sales describe the same company as the group page? Small gaps are rounding or a restatement, not another basis. */
export function basisVerdict(row: { latest_quarter_end_iso?: string | null; sales_curr_cr?: number | null; sales_prev_cr?: number | null } | null | undefined, ref: BasisRef | null | undefined): BasisVerdict {
  if (!row || !ref?.q) return 'UNKNOWN';
  if (isHalfYear(row, ref)) return 'HALF_YEAR';
  if (ref.basis !== 'consolidated') return 'UNKNOWN';
  const off = (a: number, b: number, lim: number) => (Math.abs(a - b) > 3 && (a / b > lim || b / a > lim));
  const g = groupQuarter(ref, row.latest_quarter_end_iso);
  if (g && fin(row.sales_curr_cr) && row.sales_curr_cr > 0) return off(row.sales_curr_cr, g.sales, 1.1) ? 'DIFFERENT' : 'SAME';
  const h = quarterHeader(row.latest_quarter_end_iso, 1); const j = h ? ref.q.headers.indexOf(h) : -1;
  const p = j >= 0 ? rowOf(ref.q, 'sales', 'revenue')?.[j] : null;
  if (fin(p) && p > 0 && fin(row.sales_prev_cr) && row.sales_prev_cr > 0) return off(row.sales_prev_cr, p, 1.25) ? 'YEAR_AGO_DIFFERENT' : 'SAME';
  return 'UNKNOWN';
}

export const PARENT_ONLY_NOTE = 'Parent company figures only: the group accounts were not available when this was read, so it is not graded above MIXED';
/** The grader's input with the group's quarter in place of the parent's. Null when nothing has to change. */
export function withGroupFigures<T extends Record<string, any>>(row: T, ref: BasisRef | null | undefined): T | null {
  const v = basisVerdict(row, ref); if (v !== 'DIFFERENT' && v !== 'HALF_YEAR') return null;
  const g = groupQuarter(ref, row.latest_quarter_end_iso); if (!g) return null;
  return ref?.basis === 'consolidated' ? withQuarter(row, g) : { ...withQuarter(row, g), financials_source: 'screener-stored', basis_fixed: null };
}
/** The grader's figures of one stored quarter put into a row. */
export function withQuarter<T extends Record<string, any>>(row: T, g: GroupQuarter): T {
  const opm = (o: number | null, s: number | null) => (fin(o) && fin(s) && s > 0 ? Math.round((o / s) * 1000) / 10 : null);
  return {
    ...row, sales_curr_cr: g.sales, sales_prev_cr: g.salesPrev, sales_yoy_pct: yoy(g.sales, g.salesPrev),
    pat_curr_cr: g.pat, pat_prev_cr: g.patPrev, pat_yoy_pct: yoy(g.pat, g.patPrev),
    eps_curr: g.eps, eps_prev: g.epsPrev, eps_yoy_pct: yoy(g.eps, g.epsPrev),
    opm_pct: opm(g.op, g.sales), opm_prev_pct: opm(g.opPrev, g.salesPrev), op_profit_yoy_pct: yoy(g.op, g.opPrev),
    quarters_sales: g.qs, quarters_pat: g.qp, quarters_eps: g.qe, num_quarters: g.qs.length,
    financials_source: 'screener-group', basis_fixed: true, basis_note: null,
  };
}

const TIERS = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'] as const;
export interface BasisChange { ticker: string; from: string; to: string; salesFrom: number | null; salesTo: number | null; why: BasisVerdict }
/** What a run could and could not judge, so "nothing changed" is never mistaken for "all correct". */
export interface BasisCount { cards: number; same: number; fixed: number; capped: number; noInput: number; noPage: number; parentPage: number; noQuarter: number; failed: string[] }
export const newCount = (): BasisCount => ({ cards: 0, same: 0, fixed: 0, capped: 0, noInput: 0, noPage: 0, parentPage: 0, noQuarter: 0, failed: [] });
/** A check that found cards and could judge none of them did not work. */
export const countOk = (n: BasisCount): boolean => n.cards > 0 && (n.cards < 50 || n.same + n.fixed + n.capped > n.cards * 0.2) && n.failed.length <= Math.max(3, n.fixed);

/** One stored day: cards that were graded on parent figures (or on a half-year) are graded again on the group's quarter; a card whose year-ago
 *  quarter shows parent figures while the group's new quarter is not out is capped with a note. Pure; `regrade` is the grader. */
export function repairDay(payload: any, refs: Map<string, BasisRef>, regrade: (card: any) => any | null, count: BasisCount = newCount()): { payload: any; changed: BasisChange[]; cards: any[] } | null {
  if (!payload?.by_tier) return null;
  const changed: BasisChange[] = []; const cards: any[] = [];
  const by: Record<string, any[]> = { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] };
  for (const t of TIERS) for (const c of payload.by_tier[t] || []) {
    count.cards++;
    const gi = c?.grade_input, ref = refs.get(String(c?.ticker || '').toUpperCase());
    const v = gi ? basisVerdict(gi, ref) : 'UNKNOWN';
    if (!gi) count.noInput++; else if (!ref) count.noPage++; else if (v === 'SAME') count.same++; else if (v === 'UNKNOWN') { if (ref.basis !== 'consolidated') count.parentPage++; else count.noQuarter++; }
    if (v === 'YEAR_AGO_DIFFERENT' && gi.basis_note) count.capped++;
    const fixed = v === 'DIFFERENT' || v === 'HALF_YEAR' ? withGroupFigures(gi, ref) : v === 'YEAR_AGO_DIFFERENT' && !gi.basis_note ? { ...gi, basis_note: PARENT_ONLY_NOTE } : null;
    if (!fixed) { by[t].push(c); continue; }
    const next = regrade({ ...c, grade_input: fixed });
    if (!next || !by[next.tier]) { by[t].push(c); count.failed.push(String(c.ticker)); continue; }
    next.grade_input = fixed;
    if (v === 'YEAR_AGO_DIFFERENT') count.capped++; else { count.fixed++; next.source = fixed.financials_source; next.basis_fixed = true; }
    by[next.tier].push(next); cards.push(next);
    changed.push({ ticker: c.ticker, from: c.tier, to: next.tier, salesFrom: gi.sales_curr_cr ?? null, salesTo: fixed.sales_curr_cr ?? null, why: v });
  }
  if (!changed.length) return null;
  for (const t of TIERS) by[t].sort((a, b) => (Number(b.composite_score) || 0) - (Number(a.composite_score) || 0));
  return { payload: { ...payload, by_tier: { ...payload.by_tier, ...by }, basis_repaired_at: new Date().toISOString() }, changed, cards };
}

/** The bench with the repaired cards: same filing = replaced, no longer STRONG or better = taken off. */
export function repairBench(entries: any[], cards: any[]): { entries: any[]; replaced: number; removed: number } {
  const by = new Map(cards.map((c) => [`${String(c.ticker).toUpperCase()}|${String(c.filing_date || '').slice(0, 10)}`, c]));
  let replaced = 0, removed = 0; const out: any[] = [];
  for (const e of entries) {
    const c = by.get(`${String(e?.ticker).toUpperCase()}|${String(e?.filing_date || '').slice(0, 10)}`);
    if (!c) { out.push(e); continue; }
    if (c.tier === 'BLOCKBUSTER' || c.tier === 'STRONG') { out.push({ ...c, seen_date: e.seen_date ?? c.filing_date }); replaced++; } else removed++;
  }
  return { entries: out, replaced, removed };
}

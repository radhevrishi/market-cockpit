// zzz1424 — what the page does with the payload: filter, sort and export. Pure, so the browser table and the tests share it.
import { tvSymbol } from '../chart-watchlist';
import { buildTvExport } from '../us-tradingview';
import { SMALL_MID, type Mkt } from './config';
import { inGroup, quadShown } from './groups';
import type { GroupRow, Quad, StockRow } from './types';

export type SortKey = 's' | 'rs' | 'rs4' | 'x1' | 'x3' | 'x6' | 'x12' | 'dd' | 'ct' | 'chg' | 'mc' | 'rev' | 'eps' | 'dl' | 'udv' | 't';
export interface LeaderFilter { group: string | null; list: ReadonlySet<string> | null; smallMid: boolean; stage2: boolean; minScore: number; hideFlags: boolean; q: string }
export const NO_FILTER: LeaderFilter = { group: null, list: null, smallMid: true, stage2: false, minScore: 0, hideFlags: false, q: '' };

export function filterStocks(a: readonly StockRow[], f: LeaderFilter, m: Mkt): StockRow[] {
  const q = f.q.trim().toUpperCase();
  return a.filter((x) => (!f.group || inGroup(x, f.group))
    && (!f.list || f.list.has(x.t))
    && (!f.smallMid || x.mc <= SMALL_MID[m])
    && (!f.stage2 || x.st === 2)
    && (!f.minScore || (x.s ?? -1) >= f.minScore)
    && (!f.hideFlags || !x.fl.length)
    && (!q || x.t.toUpperCase().includes(q) || x.n.toUpperCase().includes(q) || (x.ind || '').toUpperCase().includes(q) || (x.sec || '').toUpperCase().includes(q)));
}
/** What the value of a column is; RS change over a month is worked out here. */
export const sortValue = (x: StockRow, k: SortKey): number | string | null => (k === 'rs4' ? (x.rs != null && x.rs4 != null ? x.rs - x.rs4 : null) : x[k]);
/** Unknown figures always go last, whichever way the column is sorted. */
export function sortStocks(a: readonly StockRow[], k: SortKey, dir: 1 | -1): StockRow[] {
  return [...a].sort((x, y) => {
    const p = sortValue(x, k), q = sortValue(y, k);
    if (p == null || q == null) return p == null ? (q == null ? x.t.localeCompare(y.t) : 1) : -1;
    const c = typeof p === 'string' ? p.localeCompare(String(q)) : p - (q as number);
    return c * dir || (y.s ?? -1) - (x.s ?? -1) || x.t.localeCompare(y.t);
  });
}

export const WINDOWS = { x1: '1M', x3: '3M', x6: '6M', x12: '12M' } as const;
export type MomentumWindow = keyof typeof WINDOWS;
export type GroupSort = 'rank' | MomentumWindow | 'st2' | 'a50' | 'vol' | 'dlv' | 'lead' | 'n' | 'name' | 'ew';
const QUAD_RANK: Record<Quad, number> = { Leading: 0, Improving: 1, Weakening: 2, Lagging: 3 };
/** Equal-weighted minus cap-weighted month: above zero = the smaller members lead, below = a few large ones carry the group. */
export const spread1m = (g: GroupRow): number | null => (g.e1 != null && g.c1 != null ? Math.round((g.e1 - g.c1) * 10) / 10 : null);
export function sortGroups(a: readonly GroupRow[], k: GroupSort, dir: 1 | -1): GroupRow[] {
  const v = (g: GroupRow): number | null => (k === 'ew' ? spread1m(g) : k === 'rank' || k === 'name' ? null : g[k] ?? null);
  return [...a].sort((x, y) => {
    if (k === 'name') return x.name.localeCompare(y.name) * dir;
    if (k === 'rank') {
      const p = quadShown(x), q = quadShown(y);
      if (!p || !q) return !p ? (!q ? x.name.localeCompare(y.name) : 1) : -1;
      if (p !== q) return (QUAD_RANK[p] - QUAD_RANK[q]) * dir;
      if (x.x3 == null || y.x3 == null) return x.x3 == null ? (y.x3 == null ? 0 : 1) : -1;
      return (y.x3 - x.x3) * dir;
    }
    const p = v(x), q = v(y);
    if (p == null || q == null) return p == null ? (q == null ? 0 : 1) : -1;
    return (p - q) * dir || x.name.localeCompare(y.name);
  });
}

/** TradingView text. India has its own symbol form (NSE:BAJAJ_AUTO, BSE codes); the USA rules live in us-tradingview. */
export function tvExport(groups: Array<{ label: string; rows: Array<{ ticker: string; exchange?: string | null }> }>, m: Mkt): { text: string; count: number } {
  if (m === 'US') return buildTvExport(groups.map((g) => ({ label: g.label, rows: g.rows.map((r) => ({ ticker: r.ticker, exchange: r.exchange ?? null })) })));
  const seen = new Set<string>(), parts: string[] = [];
  for (const g of groups) {
    const a = g.rows.map((r) => tvSymbol({ m: 'IN', t: r.ticker, x: /^\d+$/.test(r.ticker) || r.exchange === 'BSE' ? 'BSE' : 'NSE' })).filter((x) => !seen.has(x) && !!seen.add(x));
    if (a.length) parts.push(`###${g.label.replace(/[,\n\r]/g, ' ')}`, ...a);
  }
  return { text: parts.join(','), count: seen.size };
}
export const tvText = (rows: readonly StockRow[], label: string, m: Mkt): string => tvExport([{ label, rows: rows.map((x) => ({ ticker: x.t, exchange: x.ex })) }], m).text;

const cell = (v: unknown) => {
  if (v == null) return '';
  let s = String(v);
  // a text cell that starts like a formula is written as text (spreadsheets would run it)
  if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function csvText(rows: readonly StockRow[], groupName: (id: string | null) => string): string {
  const head = ['Ticker', 'Company', 'Theme', 'Industry', 'Sector', 'Score', 'Score coverage', 'Relative strength pts', 'Stage pts', 'Footprint pts', 'Base pts', 'Growth pts', 'Limit', 'RS rank', 'RS rank 4 weeks ago', 'vs index 1M', 'vs index 3M', 'vs index 6M', 'vs index 12M', 'Weekly stage', 'Accumulation grade', 'Up/down volume', 'Delivery % (10-day)', 'Delivery change', 'Below 52W high %', 'Base score', 'Sales YoY %', 'EPS YoY %', 'Market cap', 'Traded a day', 'Last session %', 'Flags'];
  const body = rows.map((x) => [x.t, x.n, groupName(x.th), groupName(x.ind), groupName(x.sec ?? null), x.s, x.cov, x.p.rs[0], x.p.stage[0], x.p.inst[0], x.p.base[0], x.p.growth[0], x.cap, x.rs, x.rs4, x.x1, x.x3, x.x6, x.x12, x.st, x.acc, x.udv, x.dl, x.dc, x.dd, x.ct, x.rev, x.eps, x.mc, x.adv, x.chg, x.fl.join(' ')]);
  return [head, ...body].map((r) => r.map(cell).join(',')).join('\n');
}

/** Rows to draw for a scrolled list of fixed-height rows. */
export function windowOf(total: number, top: number, height: number, rowH: number, over = 8): { from: number; to: number } {
  const from = Math.max(0, Math.min(total, Math.floor(top / rowH) - over));
  return { from, to: Math.min(total, Math.ceil((top + height) / rowH) + over) };
}

/** Distance to the buy point of a base. Negative = the price is already above it. */
export function pivotGap(pct: number): string {
  const n = Math.round(Math.abs(pct));
  return n === 0 ? 'at the pivot' : pct > 0 ? `${n}% to go` : `${n}% above pivot`;
}

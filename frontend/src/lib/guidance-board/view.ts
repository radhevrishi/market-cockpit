// zzz1429 — Guidance board: filters, order and CSV of the page. Pure, so the portal and the installed app always show the same rows.
import { BENCH } from './config';
import { showRange } from './normalise';
import type { GbKind, GbMarket, GbPayload, GbRow } from './types';

export interface GbFilter { market: 'ALL' | GbMarket; kind: 'RAISE' | 'CUT' | 'REST' | 'CHECK' | 'ALL'; cap: 'SMALL' | 'ALL'; sector: string; size: 0 | 5 | 10; days: 7 | 30 | 120; mine: boolean; fresh: boolean; q: string }
export const GB_DEFAULT: GbFilter = { market: 'ALL', kind: 'RAISE', cap: 'SMALL', sector: '', size: 0, days: 120, mine: false, fresh: false, q: '' };
export const KIND_WORD: Record<GbKind, string> = { RAISE: 'Raised', CUT: 'Cut', MIXED: 'Mixed', REAFFIRM: 'Repeated', INITIATE: 'First guidance', UNSURE: 'To check' };
/** market value in million euro, one unit for both markets */
export function eurM(r: Pick<GbRow, 'm' | 'mc'>, fx: GbPayload['fx']): number | null {
  if (r.mc == null || !fx.eurUsd) return null;
  return r.m === 'US' ? r.mc / fx.eurUsd : fx.usdInr ? (r.mc * 10) / fx.usdInr / fx.eurUsd : null;
}
export const eurText = (v: number | null) => (v == null ? '' : v >= 1000 ? `€${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}B` : `€${Math.round(v)}M`);
export const keyOf = (r: Pick<GbRow, 'm' | 't'>) => `${r.m}:${r.t}`;
export function filterRows(rows: readonly GbRow[], f: GbFilter, x: { now: string; held: ReadonlySet<string>; seenAt: string | null }): GbRow[] {
  const from = new Date(Date.parse(x.now) - f.days * 86_400_000).toISOString().slice(0, 10), q = f.q.trim().toUpperCase();
  return rows.filter((r) => {
    if (q) return r.t.includes(q) || r.n.toUpperCase().includes(q);   // a search looks through everything
    if (f.market !== 'ALL' && r.m !== f.market) return false;
    if (f.kind === 'RAISE' ? r.k !== 'RAISE' || !!r.newer : f.kind === 'CUT' ? r.k !== 'CUT' && r.k !== 'MIXED' : f.kind === 'CHECK' ? r.k !== 'UNSURE' : f.kind === 'REST' ? r.k !== 'REAFFIRM' && r.k !== 'INITIATE' : false) return false;
    if (f.cap === 'SMALL' && !(r.mc != null && r.mc <= BENCH[r.m].line)) return false;
    if (f.sector && r.sec !== f.sector) return false;
    if (f.size && !(Math.abs(r.ch[r.head]?.e ?? 0) >= f.size)) return false;
    if (f.mine && !x.held.has(keyOf(r))) return false;
    if (f.fresh && x.seenAt && !(r.first && r.first > x.seenAt)) return false;
    return r.d >= from;
  }).sort((a, b) => (f.kind === 'RAISE' && !q ? (b.sc?.now ?? -1) - (a.sc?.now ?? -1) : 0) || b.d.localeCompare(a.d) || (b.sc?.now ?? 0) - (a.sc?.now ?? 0) || a.t.localeCompare(b.t));
}
export const changeText = (r: GbRow, i = r.head) => { const c = r.ch[i]; return c ? `${c.name} ${c.per}: ${c.b ? `${showRange(c.b, c)} → ` : ''}${showRange(c.a, c)}` : r.also[0] ?? ''; };
const cellOf = (v: unknown) => { const s = v == null ? '' : String(v), t = /^[=+\-@]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export function boardCsv(rows: readonly GbRow[], fx: GbPayload['fx'], more?: { head: string[]; cells: (r: GbRow) => unknown[] }): string {
  const head = ['Market', 'Ticker', 'Company', 'Date', 'Type', 'Change', 'Change %', 'Effect on sales or profit %', 'Against beat', 'Against analysts %', 'EPS estimate since %', 'Two-day move %', 'Two-day move without index %', 'After 5 sessions %', 'After 20 sessions %', 'After 60 sessions %', 'Score today', 'Score low', 'Score high', 'Market value EUR M', 'Sector', 'Source'];
  return [[...head, ...(more?.head ?? [])], ...rows.map((r) => { const c = r.ch[r.head], e = eurM(r, fx); return [r.m, r.t, r.n, r.d, KIND_WORD[r.k], changeText(r), c?.d, c?.e, r.bc?.v, r.gap?.pct, r.est?.chg, r.px?.react, r.px?.reactA, r.px?.f[1], r.px?.f[2], r.px?.f[3], r.sc?.now, r.sc?.lo, r.sc?.hi, e == null ? null : Math.round(e), r.sec, r.src.u, ...(more?.cells(r) ?? [])]; })].map((l) => l.map(cellOf).join(',')).join('\n');
}

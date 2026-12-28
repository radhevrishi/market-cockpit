// zzz1431 — Command Center control panel (pure): one contract for every card, and the sums behind exposure, style and position size.
//   • Exposure   share of a group = its euro value ÷ value of all priced holdings. Effective names = 1 ÷ Σ share².
//   • Style      value-weighted over the holdings the figure is known for; under 60% known the figure is not shown.
//   • Size       shares = money at risk ÷ ((entry − stop) in euros), rounded down. Days to sell = shares × price ÷ (10% of the average day's trading).
import type { Mk } from '../home-risk';

export type Confidence = 'High' | 'Medium' | 'Low';
export interface CardItem { label: string; value: string; tone?: 'good' | 'bad' | 'warn'; href?: string; share?: number }
/** What every card shows: headline, date, how sure, at most three lines, and where the detail is. */
export interface CardData { headline: string; sub?: string; tone?: 'good' | 'bad' | 'warn'; asOf: string | null; confidence: Confidence; why: string; top: CardItem[]; note?: string }
export type CardState = { s: 'loading' } | { s: 'error'; error: string } | { s: 'empty'; text: string } | { s: 'ok'; data: CardData };

export interface Pos { sym: string; market: Mk; valueEur: number }
export type SnapRow = Record<string, any>;
export type RowOf = (p: Pos) => SnapRow | null;
export interface Slice { label: string; eur: number; pct: number; n: number }

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const SMALL_LINE: Record<Mk, number> = { IN: 30_000, US: 10_000 };   // the owner's small / mid line: ₹ Cr, $M
export const LIMITS = { name: 10, sector: 30, stale: 45 } as const;          // the amber lines: % of holdings in one name / sector, days for an uploaded list

export function slices(pos: readonly Pos[], keyOf: (p: Pos) => string): Slice[] {
  const total = pos.reduce((a, p) => a + p.valueEur, 0), m = new Map<string, Slice>(); if (!(total > 0)) return [];
  for (const p of pos) { const k = keyOf(p), s = m.get(k) ?? { label: k, eur: 0, pct: 0, n: 0 }; s.eur += p.valueEur; s.n++; m.set(k, s); }
  return [...m.values()].map((s) => ({ ...s, pct: (s.eur / total) * 100 })).sort((a, b) => b.eur - a.eur);
}
export const NO_SECTOR = 'Sector not known';
export interface Exposure { total: number; market: Slice[]; currency: Slice[]; sector: Slice[]; size: Slice[]; names: Slice[]; effective: number; knownPct: number }
export function exposure(pos: readonly Pos[], rowOf: RowOf): Exposure | null {
  const p = pos.filter((x) => x.valueEur > 0), names = slices(p, (x) => `${x.market}:${x.sym}`); if (!p.length) return null;
  const sector = slices(p, (x) => { const r = rowOf(x); return String(r?.sec || r?.ind || '') || NO_SECTOR; });
  return {
    total: p.reduce((a, x) => a + x.valueEur, 0), names, sector, market: slices(p, (x) => (x.market === 'IN' ? 'India' : 'USA')), currency: slices(p, (x) => (x.market === 'IN' ? 'Rupee' : 'Dollar')),
    size: slices(p, (x) => { const mc = rowOf(x)?.mc; return !fin(mc) ? 'Size not known' : mc <= SMALL_LINE[x.market] ? 'Small and mid' : 'Large'; }),
    effective: 1 / names.reduce((a, s) => a + (s.pct / 100) ** 2, 0), knownPct: 100 - (sector.find((s) => s.label === NO_SECTOR)?.pct ?? 0),
  };
}

export interface StyleLine { id: 'strength' | 'stage2' | 'stage4' | 'loss' | 'accounts' | 'growth'; label: string; value: number | null; knownPct: number }
export function style(pos: readonly Pos[], rowOf: RowOf): StyleLine[] {
  const total = pos.reduce((a, p) => a + p.valueEur, 0);
  const line = (id: StyleLine['id'], label: string, of: (r: SnapRow) => number | null): StyleLine => {
    let w = 0, s = 0; for (const p of pos) { const r = rowOf(p), v = r ? of(r) : null; if (v != null) { w += p.valueEur; s += p.valueEur * v; } }
    const known = total > 0 ? (w / total) * 100 : 0; return { id, label, value: known >= 60 ? s / w : null, knownPct: known };
  };
  const has = (v: unknown, t: (n: number) => boolean) => (fin(v) ? (t(v) ? 100 : 0) : null);
  return [
    line('strength', 'Strength rating, average', (r) => (fin(r.rsR) ? r.rsR : null)),
    line('growth', 'Sales growth, average', (r) => (fin(r.revTTMYoY) ? Math.max(-50, Math.min(100, r.revTTMYoY)) : null)),
    line('stage2', 'Money in Stage 2 (rising)', (r) => has(r.stage, (n) => n === 2)),
    line('stage4', 'Money in Stage 4 (falling)', (r) => has(r.stage, (n) => n === 4)),
    line('loss', 'Money in companies with a loss', (r) => has(r.nmTTM, (n) => n < 0)),
    line('accounts', 'Money in weak accounts (40 or less)', (r) => has(r.fsc, (n) => n <= 40)),
  ];
}

export interface SizeIn { entry: number; stop: number; bookEur: number; riskPct: number; /** local units per euro */ perEur: number; /** average day's trading, in millions ($) or crore (₹) */ adv: number | null; market: Mk }
export interface SizeOut { shares: number; valueEur: number; lossEur: number; bookPct: number; days: number | null; capped: boolean }
export function sizeOf(x: SizeIn): SizeOut | string {
  if (!(x.entry > 0) || !(x.stop > 0)) return 'Enter an entry price and a stop price.';
  if (x.stop >= x.entry) return 'The stop must be below the entry.';
  if (!(x.bookEur > 0) || !(x.perEur > 0)) return 'The value of the book is not known yet.';
  if (!(x.riskPct > 0) || x.riskPct > 5) return 'Risk must be above 0 and at most 5% of the book.';
  const risk = (x.bookEur * x.riskPct) / 100, byRisk = Math.floor((risk * x.perEur) / (x.entry - x.stop)), byBook = Math.floor((x.bookEur * LIMITS.name * x.perEur) / 100 / x.entry), shares = Math.min(byRisk, byBook);
  if (shares < 1) return 'One share already risks more than this.';
  const local = shares * x.entry, day = fin(x.adv) && x.adv > 0 ? x.adv * (x.market === 'IN' ? 1e7 : 1e6) : null;
  return { shares, valueEur: local / x.perEur, lossEur: (shares * (x.entry - x.stop)) / x.perEur, bookPct: (local / x.perEur / x.bookEur) * 100, days: day ? local / (day * 0.1) : null, capped: byBook < byRisk };
}

export interface MbLite { sym: string; name: string; market: Mk; score: number; grade: string; mcap: number | null }
/** The first few and how many there are. */
export interface MbTop { n: number; rows: MbLite[] }
export const mbTopOf = (ranked: readonly any[], market: Mk, keep = 5): MbTop => { const all = topMultibaggers(ranked, market); return { n: all.length, rows: all.slice(0, keep) }; };
const GRADES = ['A+', 'A', 'B+', 'B', 'C', 'D'];
/** zzz1447 — equal scores: the better grade first. */
const gradeRank = (g: string) => { const i = GRADES.indexOf(g); return i < 0 ? GRADES.length : i; };
/** A company known only by its BSE number is shown by name. */
export const mbLabel = (r: Pick<MbLite, 'sym' | 'name'>) => (/^BSE:\d+$/.test(r.sym) && r.name ? r.name : r.sym);
/** Top small and mid caps of the owner's uploaded Multibagger lists; a name without a market value is left out of a ranking that has a size line. */
export function topMultibaggers(rows: readonly any[], market: Mk): MbLite[] {
  return rows.map((r) => { const mc = market === 'IN' ? r?.marketCapCr : fin(r?.marketCapB) ? r.marketCapB * 1000 : null; return { sym: String(r?.symbol || r?.ticker || '').toUpperCase(), name: String(r?.company || r?.name || ''), market, score: Number(r?.score), grade: String(r?.grade || ''), mcap: fin(mc) ? mc : null }; })
    .filter((r) => r.sym && Number.isFinite(r.score) && r.mcap != null && r.mcap <= SMALL_LINE[market]).sort((a, b) => b.score - a.score || gradeRank(a.grade) - gradeRank(b.grade) || a.sym.localeCompare(b.sym));
}
export const ageDays = (iso: string | number | null | undefined, now = Date.now()): number | null => { const t = typeof iso === 'number' ? iso : Date.parse(String(iso || '')); return Number.isFinite(t) && t > 0 ? Math.floor((now - t) / 86_400_000) : null; };

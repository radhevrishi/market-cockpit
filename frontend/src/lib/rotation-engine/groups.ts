// zzz1424 — automatic grouping of every liquid stock. Three layers, no hand-kept list and no AI:
//   theme     the site's curated themes (lib/theme-classify: override → industry → sector → name), now with EVERY liquid member
//   industry  the exchange's own industry label; any label with 5+ liquid companies becomes a group by itself, so a new corner
//             of the market shows up without anybody adding it
import { classifyThemeDetailed } from '../theme-classify';
import { drillSymbolsFor, themesForRegion } from '../theme-universe';
import type { ScreenRow } from '../screener/types';
import { MIN_GROUP, SCORE_BANDS, type Mkt } from './config';
import { isNum, median } from './score';
import type { GroupRow, Quad, StockRow } from './types';

export const regionOf = (m: Mkt) => (m === 'IN' ? 'india' : 'us') as 'india' | 'us';
const VAGUE = /^(n\/?a|other|others|unknown|miscellaneous|diversified|blank checks?|shell compan(y|ies))$/i;
export const industryId = (ind: string | null | undefined): string | null => { const s = (ind || '').trim(); return s && !VAGUE.test(s) ? `ind:${s}` : null; };
export const sectorId = (name: string | null | undefined): string | null => industryId(name)?.replace(/^ind:/, 'sec:') ?? null;
/** Exchange labels the shared classifier files elsewhere ("Residential, Commercial Projects" is not consumer services). */
const IN_LABEL: ReadonlyArray<[RegExp, string]> = [[/^residential, commercial projects$|^real estate related services$/i, 'in-realty'], [/^civil construction$/i, 'in-infra']];
export function themeOf(r: Pick<ScreenRow, 't' | 'n' | 'ind' | 'sec'>, m: Mkt): string | null {
  const c = classifyThemeDetailed(r.sec, r.ind, regionOf(m), r.t, r.n);
  if (m === 'IN' && c?.via !== 'override') { const l = IN_LABEL.find(([re]) => re.test((r.ind || '').trim())); if (l) return l[1]; }
  // a match on the company name or ticker alone is a guess: fine for a tile, not for moving a group's figures
  return c && c.via !== 'name' && c.via !== 'ticker' ? c.theme : null;
}

/** Narrow themes (Cybersecurity, Cloud, Copper …) share an industry label with a wider one, so the classifier files nobody under
 *  them. They get their main names from the site's theme list; those companies stay in their wider theme as well. */
export function addMainNames(members: readonly Member[], m: Mkt): void {
  const count = new Map<string, number>(), by = new Map<string, Member>();
  for (const x of members) { by.set(x.s.t.toUpperCase(), x); if (x.s.th) count.set(x.s.th, (count.get(x.s.th) ?? 0) + 1); }
  for (const t of themesForRegion(regionOf(m))) {
    if ((count.get(t.id) ?? 0) >= MIN_GROUP) continue;
    for (const sym of drillSymbolsFor(t)) {
      const s = by.get(sym.toUpperCase().replace(/\.(NS|BO)$/, ''))?.s;
      if (s && s.th !== t.id && !s.also?.includes(t.id)) (s.also ??= []).push(t.id);
    }
  }
}
/** Does the company belong to this theme or industry? */
export const inGroup = (s: Pick<StockRow, 'th' | 'ind' | 'sec' | 'also'>, id: string): boolean => s.th === id || s.ind === id || s.sec === id || !!s.also?.includes(id);

export const quadOf = (x: number, y: number): Quad => (x >= 100 ? (y >= 100 ? 'Leading' : 'Weakening') : y >= 100 ? 'Improving' : 'Lagging');
const clip = (v: number, a: number) => Math.max(-a, Math.min(a, v));
const r1 = (v: number) => Math.round(v * 10) / 10;
/** Rotation read from the members: x = lead over the index in 3 months, y = last month against a third of that lead. */
export function estimate(x1: number | null, x3: number | null): GroupRow['est'] {
  if (x1 == null || x3 == null) return null;
  const x = r1(100 + clip(x3 / 2, 15)), y = r1(100 + clip(x1 - x3 / 3, 15));
  // Classify before rounding so a small benchmark deficit cannot look like leadership.
  return { x, y, quad: quadOf(100 + x3 / 2, 100 + x1 - x3 / 3) };
}

export interface Member { row: ScreenRow; s: StockRow }
const pctOf = (k: number, n: number) => (n ? Math.round((k / n) * 100) : null);
/** Cap-weighted return with the weights at the START of the window (today's caps would reward whatever already rose). */
export function capWeighted(a: ReadonlyArray<{ mc: number; ret: number }>): number | null {
  let w = 0, s = 0;
  for (const { mc, ret } of a) { if (!(mc > 0) || ret <= -100) continue; const start = mc / (1 + ret / 100); w += start; s += start * ret; }
  return w > 0 ? r1(s / w) : null;
}
const mean = (a: readonly number[]) => (a.length ? r1(a.reduce((x, y) => x + y, 0) / a.length) : null);
const mid = (a: readonly number[]) => { const v = median(a); return v == null ? null : r1(v); };

export function groupStats(id: string, name: string, emoji: string, kind: GroupRow['kind'], group: string, mem: readonly Member[], board: GroupRow['board']): GroupRow {
  const nums = (f: (x: Member) => number | null | undefined) => mem.map(f).filter(isNum);
  // Keep the denominator visible even when the measured subset is too small to rank.
  const minimum = Math.max(3, Math.ceil(mem.length * 0.6));
  const measuredMedian = (a: number[]) => a.length >= minimum ? mid(a) : null;
  const st = nums((x) => x.s.st), known50 = mem.filter((x) => isNum(x.s.v50));
  // yesterday's side of the line: yesterday's close against today's average, which moves by a hair in one day
  const prev = mem.map((x) => above50Before(x.row)).filter((v): v is boolean => v != null);
  const ret = (k: 'perf1M' | 'perf3M') => mem.filter((x) => isNum(x.row[k])).map((x) => ({ mc: x.s.mc, ret: x.row[k] as number }));
  const m1 = ret('perf1M'), m3 = ret('perf3M');
  const m = [nums(x => x.s.x1), nums(x => x.s.x3), nums(x => x.s.x6), nums(x => x.s.x12)];
  const [x1, x3, x6, x12] = m.map(measuredMedian);
  const paired = mem.filter(x => isNum(x.s.x1) && isNum(x.s.x3));
  const est = paired.length >= minimum ? estimate(mid(paired.map(x => x.s.x1!)), mid(paired.map(x => x.s.x3!))) : null;
  const coverage = { x1: m[0].length, x3: m[1].length, x6: m[2].length, x12: m[3].length, a50: known50.length, st2: st.length };
  const vols = mem.map((x) => (isNum(x.row.avgVol10) && isNum(x.row.avgVol60) && x.row.avgVol60 > 0 ? x.row.avgVol10 / x.row.avgVol60 : null)).filter(isNum);
  const v = vols.length >= minimum ? median(vols) : null;
  return {
    id, name, emoji, kind, group, n: mem.length, board, est, coverage, x6, x12,
    rs: measuredMedian(nums((x) => x.s.rs)), rs1: measuredMedian(nums((x) => x.s.rs1)), rs4: measuredMedian(nums((x) => x.s.rs4)), x1, x3,
    st2: st.length >= minimum ? pctOf(st.filter((x) => x === 2).length, st.length) : null,
    a50: known50.length >= minimum ? pctOf(known50.filter((x) => (x.s.v50 as number) > 0).length, known50.length) : null,
    a50p: prev.length >= minimum ? pctOf(prev.filter(Boolean).length, prev.length) : null,
    nh: mem.filter((x) => x.s.dd != null && x.s.dd <= 1).length,
    e1: m1.length >= minimum ? mean(m1.map((x) => x.ret)) : null, c1: m1.length >= minimum ? capWeighted(m1) : null,
    e3: m3.length >= minimum ? mean(m3.map((x) => x.ret)) : null, c3: m3.length >= minimum ? capWeighted(m3) : null,
    vol: v == null ? null : Math.round(v * 100) / 100, dlv: measuredMedian(nums((x) => x.s.dc)),
    lead: mem.filter((x) => (x.s.s ?? 0) >= SCORE_BANDS.strong).length, med: measuredMedian(nums((x) => x.s.s)),
  };
}

/** Was the stock above its 50-day line at the close before this session? null = cannot be told. */
export function above50Before(r: ScreenRow): boolean | null {
  const chg = r.sesChg ?? r.chg, avg = r.sma50;
  if (!isNum(chg) || chg <= -100 || !isNum(r.px) || !isNum(avg) || avg <= 0) return null;
  return r.px / (1 + chg / 100) > avg;
}

const QUADS = new Set(['Leading', 'Improving', 'Weakening', 'Lagging']);
export const asQuad = (q: unknown): Quad | null => (typeof q === 'string' && QUADS.has(q) ? (q as Quad) : null);
interface BoardTheme { id?: string; rsRatio?: number; rsMomentum?: number; quadrant?: string; trail?: Array<{ x: number; y: number }>; rotationVelocity?: number; quadrant1w?: string | null }
export function boardOf(t: BoardTheme | undefined): GroupRow['board'] {
  const quad = asQuad(t?.quadrant);
  if (!t || !quad || !isNum(t.rsRatio) || !isNum(t.rsMomentum)) return null;
  return { x: t.rsRatio, y: t.rsMomentum, quad, trail: (t.trail || []).filter((p) => isNum(p?.x) && isNum(p?.y)).slice(-8), vel: isNum(t.rotationVelocity) ? r1(t.rotationVelocity) : null, from: asQuad(t.quadrant1w) };
}

export function buildGroups(members: readonly Member[], m: Mkt, board: ReadonlyArray<BoardTheme> | null): GroupRow[] {
  const by = new Map<string, Member[]>();
  const put = (k: string | null, x: Member) => { if (!k) return; const a = by.get(k); if (a) a.push(x); else by.set(k, [x]); };
  for (const x of members) { put(x.s.th, x); put(x.s.ind, x); put(x.s.sec ?? null, x); for (const id of x.s.also || []) put(id, x); }
  const boards = new Map((board || []).map((t) => [t.id, t]));
  const out: GroupRow[] = [];
  for (const t of themesForRegion(regionOf(m))) {
    const mem = by.get(t.id) || [], b = boardOf(boards.get(t.id));
    if (!mem.length || (mem.length < 3 && !b)) continue;   // a theme without a single company has no leaders to show
    const g = groupStats(t.id, t.name, t.emoji, 'theme', t.group, mem, b);
    out.push(mem.some((x) => x.s.also?.includes(t.id)) ? { ...g, main: true } : g);
  }
  for (const [id, mem] of by) {
    if (mem.length < MIN_GROUP) continue;
    if (id.startsWith('ind:')) out.push(groupStats(id, id.slice(4), '', 'industry', 'Industry', mem, null));
    if (id.startsWith('sec:')) out.push(groupStats(id, id.slice(4), '', 'sector', 'Sector', mem, null));
  }
  return out;
}
/** The quadrant shown for a group: the board's price-based one, else the member read. */
export const quadShown = (g: Pick<GroupRow, 'board' | 'est'>): Quad | null => g.board?.quad ?? g.est?.quad ?? null;

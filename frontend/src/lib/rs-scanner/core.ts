// zzz1310e — RELATIVE STRENGTH SCANNER (India + USA). Pure: every figure comes from the stock-screener snapshot rows.
//
//   RS rank      1–99 inside one market (lib/screener/rs-rank: 3 months 40% · 6 months 30% · 1 year 30%).
//   RS line      close ÷ index close (S&P 500 / Nifty 50). "RS line at a new high before price" — the line makes a 52-week
//                high while the price is still 3%+ under its own 52-week high — is the classic early-leader signal.
//   RS change    rank now minus rank 1 week (5 sessions) / 4 weeks (20 sessions) ago. Past ranks come from the past RS scores
//                worked out from the same daily bars (rows rsS5 / rsS20), else from the stored daily RS record (history.ts).
//   Group RS     industry group = median RS rank of its members (3+ members); groups ranked 1 = strongest.
// A missing figure is "not known": it never passes a preset.
import { rsScore } from '../screener/rs-rank';

export type RsMarket = 'IN' | 'US';
export const LARGE_CAP: Record<RsMarket, number> = { IN: 30_000, US: 10_000 };     // ₹ Cr / $ million
export const MIN_TRADED: Record<RsMarket, number> = { IN: 1, US: 2 };            // ₹ Cr / $ million a day (default filter)
export const MIN_GROUP = 3;
/** zzz1312 — the RS line must still be near its high to count as "at a new high": a line that peaked 2 sessions ago and has
 *  since fallen 8% is no longer leading. Lead preset: within 3% of the high; 10-session preset: within 5%. */
export const RSL_NEAR_LEAD = 3;
export const RSL_NEAR_NEW = 5;
/** past ranks from the bars are used only when at least this share of ranked rows carries the past score */
export const PAST_COVERAGE_MIN = 0.8;

export interface RsRow {
  t: string; n: string | null; ind: string | null; mc: number | null; large: boolean;
  px: number | null; chg: number | null;
  rs: number | null;
  /** rank change over 1 week / 4 weeks (null = not known) */
  rs1w: number | null; rs4w: number | null;
  /** sessions since the RS line's 52-week high; % under it; change over 21 sessions */
  rslD: number | null; rslG: number | null; rsl1M: number | null;
  /** RS line at a 52-week high (last 2 sessions) while the price is 3%+ under its 52-week high */
  rslLead: boolean | null;
  /** % under the 52-week high (0 = at the high) */
  hiGap: number | null;
  stage: number | null; health: number | null; adr: number | null;
  /** traded value a day: ₹ Cr / $ million */
  traded: number | null;
  grpMed: number | null; grpRank: number | null; grpN: number | null;
}
export interface RsGroup { ind: string; n: number; med: number; rank: number; top: string[]; rising: number }
export interface RsScan {
  market: RsMarket; builtAt: string | null; rows: RsRow[]; groups: RsGroup[];
  past: { source: 'bars' | 'history' | 'none'; coverage: number; note: string };
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown): number | null => (fin(v) ? v : null);

/** values → rank 1–99 (equal values share the first rank), as rs-rank does. */
export function rankValues(pairs: Array<[string, number]>): Map<string, number> {
  const s = [...pairs].sort((a, b) => a[1] - b[1]);
  const out = new Map<string, number>();
  const n = s.length;
  for (let i = 0; i < n; i++) {
    let j = i; while (j > 0 && s[j - 1][1] === s[i][1]) j--;
    out.set(s[i][0], n < 20 ? 50 : Math.max(1, Math.min(99, Math.round((j / (n - 1)) * 98) + 1)));
  }
  return out;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Build the scan. `hist1w` / `hist4w`: stored ranks from about 1 / 4 weeks ago (fallback when the bars do not cover enough rows). */
export function buildRsScan(market: RsMarket, rows: ReadonlyArray<any>, builtAt: string | null, hist?: { w1?: Map<string, number> | null; w4?: Map<string, number> | null; days?: number }): RsScan {
  const now: Array<[string, number]> = [], p5: Array<[string, number]> = [], p20: Array<[string, number]> = [];
  for (const r of rows) {
    const t = String(r?.t || '').toUpperCase(); if (!t) continue;
    const s = rsScore(r); if (s == null) continue;
    now.push([t, s]);
    if (fin(r.rsS5)) p5.push([t, r.rsS5]);
    if (fin(r.rsS20)) p20.push([t, r.rsS20]);
  }
  const rsNow = rankValues(now);
  const cov = now.length ? Math.min(p5.length, p20.length) / now.length : 0;
  let past: RsScan['past'];
  let r5: Map<string, number> | null = null, r20: Map<string, number> | null = null;
  if (cov >= PAST_COVERAGE_MIN) {
    r5 = rankValues(p5); r20 = rankValues(p20);
    past = { source: 'bars', coverage: cov, note: `RS rank 1 and 4 weeks ago worked out from each company's own daily prices (${Math.round(cov * 100)}% of ranked companies).` };
  } else if (hist?.w1 || hist?.w4) {
    r5 = hist.w1 ?? null; r20 = hist.w4 ?? null;
    past = { source: 'history', coverage: cov, note: `RS rank change from the stored daily RS record (${hist.days ?? 0} day${hist.days === 1 ? '' : 's'} kept${!hist.w4 ? ' — 4-week change needs 20 sessions of record' : ''}).` };
  } else {
    past = { source: 'none', coverage: cov, note: `RS rank change not known yet: past scores are read for ${Math.round(cov * 100)}% of companies (needs ${Math.round(PAST_COVERAGE_MIN * 100)}%), and the daily RS record has ${hist?.days ?? 0} day${hist?.days === 1 ? '' : 's'}.` };
  }

  const out: RsRow[] = [];
  for (const r of rows) {
    const t = String(r?.t || '').toUpperCase(); if (!t) continue;
    const rs = rsNow.get(t) ?? null;
    const px = num(r.px ?? r.scanPx), vol = num(r.avgVol30), mc = num(r.mc), hi = num(r.hi52);
    const hiGap = px != null && hi != null && hi > 0 ? Math.max(0, Math.round((1 - px / hi) * 1000) / 10) : null;
    const rslD = num(r.rslD);
    const a5 = r5?.get(t), a20 = r20?.get(t);
    out.push({
      t, n: r.n ?? null, ind: r.ind ?? r.sec ?? null, mc, large: mc != null && mc > LARGE_CAP[market],
      px, chg: num(r.chg), rs,
      rs1w: rs != null && a5 != null ? rs - a5 : null, rs4w: rs != null && a20 != null ? rs - a20 : null,
      rslD, rslG: num(r.rslG), rsl1M: num(r.rsl1M),
      rslLead: rslD == null || hiGap == null || !fin(r.rslG) ? null : rslD >= 0 && rslD <= 2 && hiGap >= 3 && r.rslG >= -RSL_NEAR_LEAD,
      hiGap, stage: num(r.twSt), health: num(r.twH), adr: num(r.adrP),
      traded: px != null && vol != null ? Math.round((market === 'IN' ? px * vol / 1e7 : px * vol / 1e6) * 100) / 100 : null,
      grpMed: null, grpRank: null, grpN: null,
    });
  }
  // industry groups
  const by = new Map<string, RsRow[]>();
  for (const r of out) if (r.ind && r.rs != null) { const a = by.get(r.ind) || []; a.push(r); by.set(r.ind, a); }
  const groups: RsGroup[] = [];
  for (const [ind, m] of by) {
    if (m.length < MIN_GROUP) continue;
    const med = median(m.map((x) => x.rs as number))!;
    groups.push({ ind, n: m.length, med: Math.round(med), rank: 0, top: [...m].sort((a, b) => (b.rs as number) - (a.rs as number)).slice(0, 3).map((x) => x.t), rising: m.filter((x) => (x.rs4w ?? 0) >= 15).length });
  }
  groups.sort((a, b) => b.med - a.med || b.n - a.n || a.ind.localeCompare(b.ind));
  groups.forEach((g, i) => { g.rank = i + 1; });
  const gi = new Map(groups.map((g) => [g.ind, g]));
  for (const r of out) { const g = r.ind ? gi.get(r.ind) : undefined; if (g) { r.grpMed = g.med; r.grpRank = g.rank; r.grpN = groups.length; } }
  out.sort((a, b) => (b.rs ?? -1) - (a.rs ?? -1));
  return { market, builtAt, rows: out, groups, past };
}

// ── presets ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export type RsPreset = 'all' | 'rsl-lead' | 'rsl-new' | 'rising' | 'top-groups' | 'rs80-high-s2';
export const PRESETS: Array<{ id: RsPreset; label: string; hint: string }> = [
  { id: 'rsl-lead', label: 'RS line new high before price', hint: 'The stock ÷ index line made a 52-week high in the last 2 sessions and is still within 3% of it, while the price is 3% or more under its own 52-week high. Often an early sign of a new leader.' },
  { id: 'rsl-new', label: 'RS line new high (10 sessions)', hint: 'The RS line made a 52-week high in the last 10 sessions and is still within 5% of it.' },
  { id: 'rising', label: 'Rising RS (+15 ranks in 4 weeks)', hint: 'RS rank is up 15 or more over 4 weeks: money is moving in.' },
  { id: 'top-groups', label: 'Top RS in top groups', hint: 'RS 80+, not in Stage 4, and the industry group is in the top 20% of groups by median RS.' },
  { id: 'rs80-high-s2', label: 'RS 80+ near 52-week high, Stage 2', hint: 'RS 80 or more, within 10% of the 52-week high, weekly Stage 2.' },
  { id: 'all', label: 'All ranked', hint: 'Every company with an RS rank, strongest first.' },
];
export function inTopGroups(r: Pick<RsRow, 'grpRank' | 'grpN'>, share = 0.2): boolean {
  return r.grpRank != null && r.grpN != null && r.grpN > 0 && r.grpRank <= Math.max(1, Math.ceil(r.grpN * share));
}
export function matchesPreset(r: RsRow, p: RsPreset): boolean {
  switch (p) {
    case 'rsl-lead': return r.rslLead === true && r.stage !== 4;
    case 'rsl-new': return r.rslD != null && r.rslD >= 0 && r.rslD <= 10 && r.rslG != null && r.rslG >= -RSL_NEAR_NEW;
    case 'rising': return r.rs4w != null && r.rs4w >= 15;
    case 'top-groups': return r.rs != null && r.rs >= 80 && r.stage !== 4 && inTopGroups(r);
    case 'rs80-high-s2': return r.rs != null && r.rs >= 80 && r.hiGap != null && r.hiGap <= 10 && r.stage === 2;
    default: return r.rs != null;
  }
}
export interface RsFilter { preset: RsPreset; includeLarge: boolean; minTraded: number | null }
export function filterRows(rows: RsRow[], f: RsFilter): RsRow[] {
  return rows.filter((r) => (f.includeLarge || !r.large) && (f.minTraded == null || (r.traded != null && r.traded >= f.minTraded)) && matchesPreset(r, f.preset));
}

/** One plain line per row: why it is on the RS list (for the Intelligence tab and tooltips). */
export function rsWhy(r: RsRow): string[] {
  const w: string[] = [];
  if (r.rslLead) w.push(`RS line at a 52-week high while price is ${r.hiGap}% under its high`);
  else if (r.rslD != null && r.rslD >= 0 && r.rslD <= 10 && r.rslG != null && r.rslG >= -RSL_NEAR_NEW) w.push(`RS line made a 52-week high ${r.rslD === 0 ? 'today' : `${r.rslD} session${r.rslD === 1 ? '' : 's'} ago`}`);
  if (r.rs4w != null && r.rs4w >= 15) w.push(`RS rank up ${r.rs4w} in 4 weeks (now ${r.rs})`);
  if (r.rs != null && r.rs >= 80 && inTopGroups(r)) w.push(`RS ${r.rs} in a top group (${r.ind}, group #${r.grpRank} of ${r.grpN})`);
  return w;
}

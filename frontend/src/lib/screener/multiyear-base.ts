// zzz1501 — multi-year bases: a share that has stayed under the same ceiling for three years or more, read separately on daily, weekly
// and monthly closes. Pure, no network: the screener builds hand over the ~10 years of daily bars they already download (tech-fetch).
//
// One rule set, asked three times (once per timeframe, on that timeframe's own closes):
//   • ceiling  = the highest close of the base; the base starts when price FIRST came within 10% of that ceiling, and is three years or longer;
//   • depth    = the lowest close is at most 60% under the ceiling (a deeper fall is a collapse, not a consolidation);
//   • tests    = price came back to within 10% of the ceiling at least twice, on separate visits, once in each half of the base
//                and at least two of those visits closed within 5% of it, so the tail of an old fall is not taken for a ceiling
//                (a share that touched its high once and then slid for years fails here; so does a steady riser, whose ceiling is young).
// The list needs two of the three timeframes, and a price from 30% under to 30% over the ceiling.
// A break-out is the first DAILY close above the ceiling in the last 65 sessions; the base is then read up to the day before it, so the
// break-out itself cannot move the ceiling.
import type { DailyBars } from './tech';

export const MULTIYEAR_BASE_ID = 'multiyear-breakout';
export const MULTIYEAR_BASE_NAME = 'Multiyear Breakout';
export const MYB_VERSION = 1;
export const MYB_RULES = {
  years: 3, zone: 10, touch: 5, depth: 60, visitGapDays: 60, freshSessions: 65,
  /** within this % under the ceiling = close to the break-out */
  near: 8,
  /** further than this % above the ceiling the move is no longer near its base; further than this % under it the share is falling away */
  maxAbove: 30, maxBelow: 30,
} as const;

/** stage of the row: 1 inside the base · 2 close to the break-out · 3 broken out */
export type MybStage = 1 | 2 | 3;
export const MYB_STAGE_TEXT: Record<MybStage, string> = { 1: 'Inside base', 2: 'Close to breakout', 3: 'Broken out' };

export interface BaseRead { years: number; ceiling: number; depth: number; visits: number; start: number }
export interface MultiyearBase {
  v: number;
  /** last completed session the figures were read from (YYYY-MM-DD) */
  at: string;
  /** timeframes that show the base */
  D: boolean; W: boolean; M: boolean;
  years: number; ceiling: number; depth: number; visits: number;
  stage: MybStage;
  /** % from the ceiling to the last close (negative = under it) */
  gap: number;
  /** sessions since the break-out (0 = the last session) */
  brokeAgo?: number;
  /** volume of the break-out day ÷ the 50 sessions before it */
  brokeVol?: number;
  score: number;
  /** points by part, in the order of MYB_PARTS */
  parts: number[];
}
export const MYB_PARTS: ReadonlyArray<readonly [string, number]> = [
  ['Daily, weekly and monthly agree', 35], ['Length', 15], ['Tightness', 15], ['Tests of the ceiling', 10], ['Distance to the ceiling', 15], ['Quiet lately', 10],
];

const DAY = 86_400_000;
const YEAR = 365.25 * DAY;
const r1 = (v: number) => Math.round(v * 10) / 10;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** One timeframe: the longest base that ends with the last close given. `t` = time of each close (ms), oldest first. */
export function readBase(t: readonly number[], c: readonly number[], rules = MYB_RULES): BaseRead | null {
  const n = c.length;
  if (n < 30 || t[n - 1] - t[0] < rules.years * YEAR) return null;
  const zone = 1 - rules.zone / 100, floorShare = 1 - rules.depth / 100, need = rules.years * YEAR, gap = rules.visitGapDays * DAY;
  // how far back the closes stay inside one range of the allowed depth
  let first = n - 1, hi = c[n - 1], lo = c[n - 1];
  while (first > 0) {
    const nh = Math.max(hi, c[first - 1]), nl = Math.min(lo, c[first - 1]);
    if (nl < nh * floorShare) break;
    hi = nh; lo = nl; first--;
  }
  if (t[n - 1] - t[first] < need) return null;
  // A fall INTO the range leaves its own high at the left edge. Walk the start forward past such edges: every start worth trying is a
  // bar whose close is the highest from there to the end, because only those change the ceiling.
  const tops: number[] = [];
  let m = -Infinity;
  for (let i = n - 1; i >= first; i--) if (c[i] >= m) { m = c[i]; tops.push(i); }
  tops.reverse();                                   // oldest (highest) first
  for (let k = -1; k < tops.length; k++) {
    // k = -1: the whole range; otherwise start right after top k, so the ceiling falls to the next top
    const from = k < 0 ? first : tops[k] + 1;
    if (from >= n || t[n - 1] - t[from] < need) break;
    const top = tops.find((i) => i >= from);
    if (top === undefined) break;
    const ceiling = c[top], bar = ceiling * zone, tight = ceiling * (1 - rules.touch / 100);
    let start = -1, visits = 0, lastIn = -Infinity, low = Infinity, late = false, peak = 0, touches = 0;
    for (let i = from; i < n; i++) {
      if (start >= 0 && c[i] < low) low = c[i];
      if (c[i] < bar) continue;
      if (start < 0) {
        if (t[n - 1] - t[i] < need) break;          // the ceiling is younger than three years
        start = i; low = c[i];
      }
      if (t[i] - lastIn > gap) { visits++; if (peak >= tight) touches++; peak = 0; }
      if (c[i] > peak) peak = c[i];
      lastIn = t[i];
      if (t[i] - t[start] >= (t[n - 1] - t[start]) / 2) late = true;
    }
    if (peak >= tight) touches++;
    if (start < 0 || touches < 2 || !late) continue;
    return { years: (t[n - 1] - t[start]) / YEAR, ceiling, depth: (1 - low / ceiling) * 100, visits, start };
  }
  return null;
}

/** the last close of each calendar week (Monday to Sunday) or month */
function periodEnds(t: readonly number[], c: readonly number[], by: 'W' | 'M'): { t: number[]; c: number[] } {
  const out = { t: [] as number[], c: [] as number[] };
  let key = NaN;
  for (let i = 0; i < t.length; i++) {
    const d = new Date(t[i]);
    const k = by === 'W' ? Math.floor((t[i] / DAY + 3) / 7) : d.getUTCFullYear() * 12 + d.getUTCMonth();
    if (k !== key) { out.t.push(t[i]); out.c.push(c[i]); key = k; } else { out.t[out.t.length - 1] = t[i]; out.c[out.c.length - 1] = c[i]; }
  }
  return out;
}

/** the band that holds 80% of the closes, as % of the ceiling: how wide the base is most of the time (one crash does not count) */
function typicalWidth(c: readonly number[], ceiling: number): number {
  const s = [...c].sort((a, b) => a - b), q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return ((q(0.9) - q(0.1)) / ceiling) * 100;
}

/** The whole reading for one company, from completed sessions only (`session` = the last completed one). null = no multi-year base. */
export function multiyearBase(bars: DailyBars, session: string, rules = MYB_RULES): MultiyearBase | null {
  let n = bars.d.length;
  while (n > 0 && bars.d[n - 1] > session) n--;
  if (n < rules.years * 240) return null;
  const t: number[] = new Array(n), c = bars.c.slice(0, n);
  for (let i = 0; i < n; i++) t[i] = Date.parse(bars.d[i]);
  const last = c[n - 1];

  // the break-out: the first close of the last 65 sessions above everything in the three years before those sessions
  const cut = n - rules.freshSessions;
  let ref = 0;
  for (let i = cut - 1; i >= 0 && t[cut] - t[i] <= rules.years * YEAR; i--) if (c[i] > ref) ref = c[i];
  let out = -1;
  for (let i = cut; i < n; i++) if (c[i] > ref) { out = i; break; }

  const read = (end: number) => {
    const tt = t.slice(0, end), cc = c.slice(0, end), w = periodEnds(tt, cc, 'W'), m = periodEnds(tt, cc, 'M');
    return { D: readBase(tt, cc, rules), W: readBase(w.t, w.c, rules), M: readBase(m.t, m.c, rules), end };
  };
  const votes = (x: ReturnType<typeof read>) => Number(!!x.D) + Number(!!x.W) + Number(!!x.M);
  let got: ReturnType<typeof read> | null = null, broke = -1;
  if (out > 0) {
    const x = read(out), b = x.D ?? x.W;
    // still above the ceiling, and that day really was the first close over it
    if (b && votes(x) >= 2 && last > b.ceiling && c[out] > b.ceiling) { got = x; broke = out; }
  }
  if (!got) got = read(n);
  const tf = votes(got), base = got.D ?? got.W;
  if (!base || tf < 2) return null;
  const gap = (last / base.ceiling - 1) * 100;
  if (gap > rules.maxAbove || gap < -rules.maxBelow) return null;

  const inBase = c.slice(got.D ? base.start : c.findIndex((_, i) => t[i] >= t[got!.end - 1] - base.years * YEAR), got.end);
  const recent = inBase.slice(-60);
  const recentWidth = recent.length ? ((Math.max(...recent) - Math.min(...recent)) / base.ceiling) * 100 : 100;
  const width = typicalWidth(inBase, base.ceiling);
  const parts = [
    tf === 3 ? 35 : 15,
    5 + 10 * clamp01((base.years - 3) / 5),
    15 * clamp01((60 - width) / 45),
    base.visits >= 4 ? 10 : base.visits === 3 ? 7 : 4,
    // full points from 5% under to 5% over the ceiling, none at 30% under or at the far limit above
    15 * (gap <= 0 ? clamp01((rules.maxBelow + gap) / (rules.maxBelow - 5)) : clamp01((rules.maxAbove - gap) / (rules.maxAbove - 5))),
    10 * clamp01((30 - recentWidth) / 20),
  ].map((v) => Math.round(v));
  const stage: MybStage = broke >= 0 ? 3 : gap >= -rules.near ? 2 : 1;
  let brokeVol: number | undefined;
  if (broke >= 50) {
    let s = 0;
    for (let i = broke - 50; i < broke; i++) s += bars.v[i];
    if (s > 0) brokeVol = r1(bars.v[broke] / (s / 50));
  }
  return {
    v: MYB_VERSION, at: bars.d[n - 1], D: !!got.D, W: !!got.W, M: !!got.M, years: r1(base.years), ceiling: Number(base.ceiling.toPrecision(8)), depth: r1(base.depth),
    visits: base.visits, stage, gap: r1(gap), ...(broke >= 0 ? { brokeAgo: n - 1 - broke, ...(brokeVol != null ? { brokeVol } : {}) } : {}),
    score: parts.reduce((a, b) => a + b, 0), parts,
  };
}

export interface MybRowFields { mybS?: number; mybSt?: number; mybTf?: number; mybTfs?: string; mybY?: number; mybC?: number; mybG?: number; mybDp?: number; mybN?: number; mybBo?: number; mybBv?: number; mybP?: number[] }
/** what the screener row keeps */
export function mybRowFields(b: MultiyearBase | null | undefined): MybRowFields {
  if (!b || b.v !== MYB_VERSION) return {};
  return {
    mybS: b.score, mybSt: b.stage, mybTf: Number(b.D) + Number(b.W) + Number(b.M), mybTfs: `${b.D ? 'D' : ''}${b.W ? 'W' : ''}${b.M ? 'M' : ''}`,
    mybY: b.years, mybC: b.ceiling, mybG: b.gap, mybDp: b.depth, mybN: b.visits, mybP: b.parts,
    ...(b.brokeAgo != null ? { mybBo: b.brokeAgo } : {}), ...(b.brokeVol != null ? { mybBv: b.brokeVol } : {}),
  };
}
/** words for the row: "Broken out 4 sessions ago" · "Close to breakout" · "Inside base" */
export function mybStageText(stage: number | null | undefined, brokeAgo?: number | null): string {
  if (stage !== 1 && stage !== 2 && stage !== 3) return '—';
  if (stage === 3 && typeof brokeAgo === 'number') return brokeAgo === 0 ? 'Broke out in the last session' : `Broke out ${brokeAgo} session${brokeAgo === 1 ? '' : 's'} ago`;
  return MYB_STAGE_TEXT[stage];
}
export function mybTip(p: readonly number[] | undefined): string {
  return p ? MYB_PARTS.map(([name, max], i) => `${name}: ${p[i] ?? 0} of ${max}`).join('\n') : '';
}
/** short words for a cell; `px` = the latest price, which can already be over the ceiling before the session has closed there */
export function mybCell(r: MybRowFields & { px?: number | null }, key: string): string | null {
  if (key === 'mybSt') return r.mybSt !== 3 && r.mybSt != null && r.mybC != null && r.px != null && r.px > r.mybC ? 'Above the ceiling now, no close yet' : mybStageText(r.mybSt, r.mybBo);
  if (key === 'mybTf') return r.mybTfs ? [...r.mybTfs].join(' + ') : '—';
  if (key === 'mybY') return r.mybY == null ? '—' : r.mybY >= 9.9 ? '10+' : r.mybY.toFixed(1);
  return null;
}
/** What the test on past prices found (scripts/multiyear-proof/result.json, 29 Dec 2026; a test keeps these figures equal to that file). */
export const MYB_PROOF: Record<'US' | 'IN', string> = {
  IN: 'Tested on 282 Indian companies since 2010, against the middle share of the same week, after costs. 103 breakouts: 0.8 points better after 60 sessions, 6.3 better after 250; an ordinary new three-year high did much the same (1.5 and 4.8). Where all three charts agreed: 15.6 points better after 250 sessions, but that is only 61 cases. Shares still inside the base: 3.1 points worse after 250. Companies that failed since are missing from the test.',
  US: 'Tested on 346 US companies since 2010, against the middle share of the same week, after costs. 199 breakouts: 0.4 points worse after 60 sessions, 0.5 better after 250, so no proven gain. Where all three charts agreed: 2.4 points better after 250 sessions, still within chance. Shares still inside the base: 3.2 points worse after 250. Use the list to be ready, not as a reason to buy. Companies that failed since are missing from the test.',
};
/** A closed-end fund in the exchange list: no company figures, no employees, and a fund's name or industry. Its "base" says nothing about a business. */
export function fundLike(r: { n?: string | null; sec?: string | null; ind?: string | null; hasFigures: boolean; emp?: number | null }): boolean {
  if (r.hasFigures || r.emp || r.sec === 'Real Estate') return false;
  const ind = r.ind || '', n = r.n || '';
  // zzz1502: names only a fund has, whatever industry the exchange gives it ("Investment Bankers", "Other Consumer Services" or none)
  if (/\b(municipal|muni[A-Z]\w*|buy-write|tax-managed|term trust|income trust)\b/i.test(n) || /shares of beneficial interest/i.test(n)) return true;
  if (r.sec !== 'Finance' || /\bbanks?\b|saving|insur/i.test(ind)) return false;
  return /^(investment managers|trusts except|finance companies)/i.test(ind) || /\b(funds?|trust|municipal|muni\w*|income|dividend|opportunit\w*|acquisition)\b/i.test(n);
}

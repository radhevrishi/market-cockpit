// zzz1320 — the Command Center's numbered screens (the owner's TradingView setup, built on our own screener snapshot) + extras
// TradingView cannot do (Trend Template, Stage 2 early, pocket pivots, 3 weeks tight). Pure: no fetch, no storage.
//
// Lesson from the TradingView session: relative volume is LOW in the middle of a session (half the day = about half the volume),
// so the volume screens never ask for 1.5x+; "Volume Surge" asks for 0.8x of a full day, scaled down while the market is open.
import { EARLY_ID } from './early-view';
import { hiddenKey } from './hidden-view';
import { IPO_SCREEN, isIpoWinner } from '../screener/ipo-winner-route';
import { passesStrongClose } from '@/lib/screener/strong-close';
import type { ScreenRow } from '@/lib/screener/types';
import {dayWindows,marketParts} from '../exchange-calendar';

export type CcMarket = 'US' | 'IN';
export interface CcCtx { /** Interactive alternative to the default 200-day prefilter. Screen-specific tests still apply. */
  pricePass?:(ticker:string)=>boolean;
  market: CcMarket; now: Date; /** zzz1323 — liquid names only (default on) */ liquidOnly?: boolean; /** share of today's session gone, 0–1 (1 = closed / not trading) */ sessionDone: number; smallMid: boolean }
export interface CcScreen {
  id: string; num: string; name: string;
  /** one plain sentence: what the screen looks for */
  plain: string;
  /** uses today's move — re-checked with live prices while the market is open */
  live?: boolean;
  /** how to order the result (best first) */
  sortKey: keyof ScreenRow;
  test: (r: ScreenRow, c: CcCtx) => boolean;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const DAY = 86_400_000;
/** small + mid caps: US $300M–$10B, India ₹500 Cr–₹30,000 Cr (market cap is $ million / ₹ crore in the snapshot) */
export const CAP_BAND: Record<CcMarket, { lo: number; hi: number; text: string }> = {
  US: { lo: 300, hi: 10_000, text: '$300M – $10B' },
  IN: { lo: 500, hi: 30_000, text: '₹500 Cr – ₹30,000 Cr' },
};
/** liquid: US ≥ 1M shares a day (his TradingView rule) or ≥ $10M traded; India ≥ ₹5 Cr traded a day */
export const LIQ_TEXT: Record<CcMarket, string> = { US: '≥ 1M shares or $10M a day', IN: '≥ ₹5 Cr traded a day' };
export function liquid(r: ScreenRow, m: CcMarket): boolean {
  const adv = (r as any)['adv$'];
  if (m === 'US') return (fin(r.avgVol10) && r.avgVol10 >= 1_000_000) || (fin((r as any).avgVol30) && (r as any).avgVol30 >= 1_000_000) || (fin(adv) && adv >= 10);
  return fin(adv) ? adv >= 5 : fin(r.px) && fin(r.avgVol10) && (r.px * r.avgVol10) / 1e7 >= 5;
}
export function inCapBand(r: ScreenRow, m: CcMarket): boolean {
  const b = CAP_BAND[m];
  return fin(r.mc) && r.mc >= b.lo && r.mc <= b.hi;
}
const minPx = (m: CcMarket) => (m === 'US' ? 5 : 20);
const above = (a: unknown, b: unknown) => fin(a) && fin(b) && a > b;
const offHigh = (r: ScreenRow) => (fin(r.px) && fin((r as any).hi52) && (r as any).hi52 > 0 ? r.px / (r as any).hi52 : null);
/** the relative-volume bar for "Volume Surge": 0.8 of a full day, scaled by how much of the session has gone (never below 0.35) */
export const rvolBar = (sessionDone: number) => Math.max(0.35, 0.8 * Math.min(1, Math.max(0, sessionDone)));

/** zzz1327 — the weekly stage decides "Stage 2" (ADT / ALEC / BHC were weekly Stage 1, AXGN Stage 3 on the daily-only rule);
 *  Unknown weekly stage is unconfirmed and must not pass a strict Stage 2 screen. */
const weeklyStage2 = (r: ScreenRow) => (r as any).twSt === 2;
export const CC_SCREENS: readonly CcScreen[] = [
  { id: 'ipo-leaders', num: '01', name: 'IPO Leaders', sortKey: 'perf1M',
    plain: 'Listed in the last 12 months, above its 50-day average, up 20%+ in a month. A listing too young for a 200-day line stays, marked.',
    test: (r, c) => fin(r.ipoD) && (c.now.getTime() / DAY - r.ipoD) >= 0 && (c.now.getTime() / DAY - r.ipoD) <= 365 && above(r.px, r.sma50) && fin(r.perf1M) && r.perf1M >= 20 },
  { id: 'daily-gainers', num: '02', name: 'Daily Gainers (liquid)', sortKey: 'chg', live: true,
    plain: 'Up 5%+ today, liquid, price above its 50-day average. No relative-volume rule (it is low mid-session).',
    test: (r, c) => fin(r.chg) && r.chg >= 5 && fin(r.px) && r.px >= minPx(c.market) && liquid(r, c.market) && above(r.px, r.sma50) },
  { id: 'rs-stage2', num: '03', name: 'RS Leaders · Stage 2', sortKey: 'perf6M',
    plain: 'Within 10% of the 52-week high, above the 50 and 200-day averages, 50-day above 200-day, up 40%+ in 6 months, confirmed weekly Stage 2 (unknown weekly stage excluded).',
    test: (r) => { const h = offHigh(r); return h != null && h >= 0.9 && above(r.px, r.sma50) && above(r.px, r.sma200) && above(r.sma50, r.sma200) && fin(r.perf6M) && r.perf6M >= 40 && weeklyStage2(r); } },
  { id: 'volume-surge', num: '04', name: 'Volume Surge Breakouts', sortKey: 'rvol', live: true,
    plain: 'Up 3%+ today on relative volume 0.8x+ (scaled for time of day), above the 50-day, within 20% of the 52-week high.',
    test: (r, c) => { const h = offHigh(r); return fin(r.chg) && r.chg >= 3 && fin((r as any).rvol) && (r as any).rvol >= rvolBar(c.sessionDone) && above(r.px, r.sma50) && h != null && h >= 0.8; } },
  // ── extras (beyond the TradingView setup) ──
  { id: 'trend-template', num: '05', name: 'Trend Template + RS 80', sortKey: 'rsR',
    plain: 'All 6 Minervini trend-template rules pass and RS rating 80+.',
    test: (r) => (r as any).ttOk === 1 && fin((r as any).rsR) && (r as any).rsR >= 80 },
  { id: 'stage2-early', num: '06', name: 'Stage 2 — early & healthy', sortKey: 'rsR',
    plain: 'Confirmed Stage 2 for 8 weeks or less, health "healthy" (completed weeks only).',
    test: (r) => (r as any).twSt === 2 && fin((r as any).twWk) && (r as any).twWk <= 8 && (r as any).twH === 2 },
  { id: 'pocket-pivot', num: '07', name: 'Pocket pivots', sortKey: 'rsR',
    plain: 'A volume pocket pivot in the last 2 sessions, above the 50-day average, liquid.',
    test: (r, c) => fin((r as any).ppD) && (r as any).ppD <= 2 && above(r.px, r.sma50) && liquid(r, c.market) },
  { id: 'tight', num: '08', name: '3 weeks tight near pivot', sortKey: 'rsR',
    plain: '3+ tight weekly closes, price within 5% under or 2% over the pivot (the highest high of the tight weeks).',
    test: (r) => fin((r as any).wt3) && (r as any).wt3 >= 3 && fin((r as any).wt3P) && fin(r.px) && r.px >= (r as any).wt3P * 0.95 && r.px <= (r as any).wt3P * 1.02 },
  // zzz1336 — owner: golden cross like the other screens (and counted by Prime Setups as Trend evidence)
  { id: 'golden-cross', num: '09', name: 'Golden cross (fresh)', sortKey: 'rsR',
    plain: '50-day average crossed above the 200-day in the last 20 sessions, still above it, price above the 50-day, liquid. A gap under 0.5% is marked thin (can flip back).',
    test: (r, c) => fin(r.gcD) && r.gcD <= 19 && above(r.sma50, r.sma200) && above(r.px, r.sma50) && liquid(r, c.market) },
  // zzz1337 — Contraction (VCP) Score 65+ (B or A), 2+ contractions, within 10% under to 3% above the pivot, liquid
  { id: 'vcp', num: '10', name: 'VCP setups (score 65+)', sortKey: 'ctrS' as keyof ScreenRow,
    plain: 'Contraction (VCP) Score 65 or more: 2+ shrinking pullbacks, last one tight, volume drying up; price between 10% under and 3% over the pivot, liquid.',
    test: (r, c) => { const a = r as any; return fin(a.ctrS) && a.ctrS >= 65 && fin(a.ctrT) && a.ctrT >= 2 && fin(a.ctrTp) && a.ctrTp >= -10 && a.ctrTp <= 3 && liquid(r, c.market); } },
  // zzz1409 — the Home "Strong closes" list, with this page's own liquidity and size switches
  { id: 'strong-close', num: '11', name: 'Strong closes · Stage 2/2A', sortKey: 'sesV',
    plain: 'Last completed session: up 4%+, closed in the top fifth of the day\'s range (DCR above 80%), confirmed weekly Stage 2 or early Stage 2 (2A), above the 200-day. Most traded first.',
    test: (r, c) => passesStrongClose(r, c.market, 0) },
];

/** zzz1322 — owner rule: every screen except IPO Leaders needs the price above its 200-day EMA (SMA 200 when the EMA is missing;
 *  neither known = left out — a name without 200 sessions of history cannot pass). */
export function above200(r: ScreenRow): boolean {
  const e = (r as any).ema200;
  const line = fin(e) ? e : r.sma200;
  return fin(r.px) && fin(line) && r.px > line;
}
export const NO_200_RULE = new Set(['ipo-leaders']);

/** zzz1507 — the owner's two rules for EVERY list of the Command Center (his portfolios excepted, commodities have no such line):
 *  1. nothing below the 200-day EMA (SMA 200 when the EMA is missing). A new listing has no line yet: it is not below, it stays, marked.
 *  2. nothing far above BOTH the 50-day and the 200-day EMA. Far above only one of them stays.
 *  The two limits are round numbers, % above each line; they were not tested on later prices. Change them here only. */
export const STRETCH = { over50: 15, over200: 25 } as const;
export const STRETCH_TEXT = `more than ${STRETCH.over50}% above the 50-day and more than ${STRETCH.over200}% above the 200-day EMA`;
const lineOf = (r: ScreenRow, n: 50 | 200): number | null => {
  const a = r as any, e = a[`ema${n}`], s = a[`sma${n}`];
  return fin(e) && e > 0 ? e : fin(s) && s > 0 ? s : null;
};
/** % above (+) or below (−) the 50 / 200-day line; null = no line or no price */
export function gapTo(r: ScreenRow, n: 50 | 200): number | null {
  const l = lineOf(r, n);
  return l != null && fin(r.px) && r.px > 0 ? (r.px / l - 1) * 100 : null;
}
/** zzz1508 — his exception: the two short-selling screens look for weak shares, so rule 1 does not apply there */
export const SHORT_SCREENS = new Set(['ss:us-stage-short', 'ss:us-stage-ipo-shorts']);
export const has200 = (r: ScreenRow) => lineOf(r, 200) != null;
/** why the page leaves a company out, or null */
export function trendGate(r: ScreenRow): 'under' | 'stretched' | null {
  const g200 = gapTo(r, 200), g50 = gapTo(r, 50);
  if (g200 == null) return null;
  if (g200 <= 0) return 'under';
  return g50 != null && g50 > STRETCH.over50 && g200 > STRETCH.over200 ? 'stretched' : null;
}
/** the first `limit` companies that pass both rules; the ones left out stay in the answer so the page can count them */
export function firstPassing<T>(list: readonly T[], limit: number, rowOf: (x: T) => ScreenRow | undefined): T[] {
  let n = 0;
  return list.filter((x) => { const r = rowOf(x); return (r && trendGate(r)) ? true : n++ < limit; });
}

/** the common gates every screen shares: small + mid cap (when on) and a real price */
export function baseOk(r: ScreenRow, c: CcCtx): boolean {
  if (!r || !fin(r.px) || r.px <= 0) return false;
  if (c.liquidOnly !== false && !liquid(r, c.market)) return false;
  return !c.smallMid || inCapBand(r, c.market);
}

/** rules other than today's move — the pool whose live prices are fetched for a live screen */
export function poolForLive(rows: readonly ScreenRow[], s: CcScreen, c: CcCtx): ScreenRow[] {
  if (!s.live) return [];
  const loose = { ...c, sessionDone: 0 };   // lowest rvol bar
  return rows.filter((r) => baseOk(r, c) && (c.pricePass ? c.pricePass(r.t) : NO_200_RULE.has(s.id) ? trendGate(r) !== 'under' : above200(r)) && s.test({ ...r, chg: 99 } as ScreenRow, loose));
}

export interface LiveQuote { last: number | null; chgPct: number | null }
/** lays live prices over snapshot rows (price, today's change); rows without a live quote keep the snapshot's */
export function withLive(rows: readonly ScreenRow[], q: Record<string, LiveQuote>, m: CcMarket): ScreenRow[] {
  return rows.map((r) => {
    const x = q[`${m}:${r.t}`];
    return x && fin(x.last) ? { ...r, px: x.last, chg: fin(x.chgPct) ? x.chgPct : r.chg, _live: 1 } as ScreenRow : r;
  });
}

export function runCc(rows: readonly ScreenRow[], s: CcScreen, c: CcCtx): ScreenRow[] {
  const k = s.sortKey;
  const need200 = !NO_200_RULE.has(s.id);
  return rows.filter((r) => baseOk(r, c) && (c.pricePass ? c.pricePass(r.t) : need200 ? above200(r) : trendGate(r) !== 'under') && s.test(r, c))
    .sort((a, b) => (fin(b[k]) ? (b[k] as number) : -Infinity) - (fin(a[k]) ? (a[k] as number) : -Infinity));
}

/** share of the regular session gone (0 before the open, 1 after the close / weekends). US 9:30–16:00 New York, India 9:15–15:30. */
export function sessionDone(m: CcMarket, now: Date): number {
  const {date,minutes}=marketParts(m,now);
  const w=dayWindows(m,date);
  if(!w)return 1;
  const [o,cl]=w.regular;
  return minutes<o||minutes>=cl?1:(minutes-o)/(cl-o);
}
export const marketOpen = (m: CcMarket, now: Date) => sessionDone(m, now) < 1;

// ── saved layout (synced across devices) ──
export const CC_KEY = 'mc:command-center:v1';
export type CcTf = 'D' | 'W' | '60m' | '15m' | '5m' | 'M';
export interface SupportFilters { above200:boolean; bothEMA:boolean; salesOnly:boolean }
export const DEFAULT_SUPPORT: SupportFilters = {above200:true,bothEMA:true,salesOnly:true};
export interface CcLayout { support?:SupportFilters; v: 3; market: CcMarket; screen: string; smallMid: boolean; liquidOnly: boolean; charts: 1 | 2 | 4; tfs: CcTf[]; leftW: number; rightW: number; showList: boolean; sync: boolean }
export const DEFAULT_LAYOUT: CcLayout = { v: 3, market: 'US', screen: 'rs-stage2', smallMid: true, liquidOnly: true, charts: 1, tfs: ['D', 'W', '60m', '15m'], leftW: 640, rightW: 280, showList: false, sync: true };
const TFS: CcTf[] = ['D', 'W', 'M', '60m', '15m', '5m'];
const clamp = (v: unknown, lo: number, hi: number, d: number) => (fin(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
export function cleanLayout(x: any): CcLayout {
  const d = DEFAULT_LAYOUT;
  if (!x || typeof x !== 'object') return { ...d, tfs: [...d.tfs] };
  const tfs = Array.isArray(x.tfs) ? x.tfs.filter((t: unknown) => TFS.includes(t as CcTf)).slice(0, 4) : [];
  while (tfs.length < 4) tfs.push(d.tfs[tfs.length]);
  const old = x.v !== 2 && x.v !== 3;   // zzz1322 — layouts saved before: the list widened to fit the 1W / 1M / 3M columns (chart count kept)
  return {
    v: 3,
    market: x.market === 'IN' || (x.market !== 'US' && isIpoWinner(x.screen)) ? 'IN' : 'US',
    screen: x.market !== 'IN' && (hiddenKey(x.screen)||x.screen===EARLY_ID) ? d.screen : isIpoWinner(x.screen) ? IPO_SCREEN : typeof x.screen === 'string' && x.screen.length < 80 ? x.screen : d.screen,
    ...(x.support && typeof x.support === 'object' ? {support:{
      above200:x.support.above200 !== false, bothEMA:x.support.bothEMA !== false, salesOnly:x.support.salesOnly !== false,
    }} : {}),
    smallMid: x.smallMid !== false,
    liquidOnly: x.liquidOnly !== false,
    charts: x.charts === 1 || x.charts === 4 ? x.charts : x.charts === 2 || old ? 2 : 1,
    tfs, leftW: clamp(old ? Math.max(Number(x.leftW) || 0, 560) : x.leftW, 300, 1000, d.leftW), rightW: clamp(x.rightW, 220, 520, d.rightW),
    // zzz1327 — the watchlist panel is hidden unless the owner ticks it (layouts saved before v3 start hidden once)
    showList: x.v === 3 && x.showList === true, sync: x.sync !== false,
  };
}

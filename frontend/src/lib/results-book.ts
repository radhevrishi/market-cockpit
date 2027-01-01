import {retainedFigures} from './results-book-history';
import {withFilingPrecision,type FilingPrecision,type SalesEvidence} from './results-filing-precision';
import {printEvidence} from './call-evidence';
// zzz1455 — THE RESULTS BOOK: every graded result of the season in one list per market, kept up to date by the server.
//
// Before: Conviction Beats was collected by the BROWSER, one filing date at a time (45 requests per visit, and only dates that
// browser had opened were complete); the server list was rebuilt once a day, forgot results older than 60 days and kept names that
// had since been graded MIXED. Now the server holds one compact row per result (lib/results-book-server), re-reads a day the moment
// it is graded again, and Earnings Opportunities, Conviction Beats and the browser's own copy all read that one list.
//
// This file is PURE: row building, scores, status words, the change log. No fetch, no storage, no clock (callers pass the time).
import type { EntryState } from './entry-status';
import { decodeEntities } from './india-eo-card-data';   // zzz1475 — "T&amp;D" is stored that way and was shown that way
import { atrAt, entryLabel, type EntryNow } from './entry-timing';

export type BookMarket = 'IN' | 'US';
export type BookTier = 'BLOCKBUSTER' | 'STRONG' | 'MIXED' | 'AVOID';
export const BOOK_TIERS: readonly BookTier[] = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'];
/** calendar days of results kept: a whole season and the tail of the one before */
export const BOOK_DAYS = 130;
export const isTop = (t: string | null | undefined): boolean => t === 'BLOCKBUSTER' || t === 'STRONG';

/** Where the price stood around the result, from daily prices (immutable once the reaction session has closed). */
export interface Anchor {
  /** reaction session, YYYY-MM-DD */ d: string;
  /** last close before the result was known */ b: number;
  /** close of the reaction session */ c: number;
  /** move on the reaction session against the index, % */ x: number | null;
  /** close as % below the 52-week high at that time (0 = at the high) */ h: number | null;
  /** index close on the reaction session (small-cap or large-cap index) */ i: number | null;
  /** zzz1472, recent results only: high of the reaction session, average daily range the day before */ hi?: number | null; at?: number | null;
}

export interface ScorePart { id: string; label: string; text: string; pts: number | null }
export interface FollowScore { score: number | null; parts: ScorePart[] }

/** A missing YoY metric can be calculated only from corroborated, dated columns. */
export interface GrowthEvidence {
  period:string; prior:string; source:string; basis:string;
  sg?:number; pg?:number; profitHistory?:boolean; amounts?:boolean;
}

/** One graded result. Money: ₹ crore (India) or $ million (USA). */
export interface BookRow {
  precisionExcluded?:true;
  filingPrecision?:FilingPrecision;
  salesEvidence?:SalesEvidence;
  opmChange?:number;
  guidanceSource?:string;
  /** Dated prior quarter vs the same quarter a year earlier, on comparable sales. */
  prevSalesYoy?:number;
  prevSalesSource?:string;
  salesBasis?:'standalone'|'consolidated';
  callPrint?:import('./call-evidence').PrintEvidence;
  reportedSales?:number;
  reportedPat?:number;
  reportedEnd?:string;
  issuerQuarter?:string;
  cadence?:'quarterly'|'half-yearly'|'unverified';
  priorSales?:number;
  priorPat?:number;
  growthEvidence?:GrowthEvidence;
  reportedEps?:number;
  t: string; c: string; d: string; fd: string; tier: BookTier; q: string | null; sec: string | null; mc: number | null;
  sg: number | null; pg: number | null; eg: number | null;
  /** profit turned from loss to profit / is still a loss / fell into a loss */
  turn: 'profit' | 'loss' | 'toloss' | null;
  om: number | null; omp: number | null;
  /** last quarters, oldest first (at most 9) */
  sq: Array<number | null>; pq: Array<number | null>;
  cash: number | null; pe: number | null; fin: boolean; fc: number | null;
  /** operating-margin and gross-margin change against last year, points; surprise in profit (see profitSurprise) */
  gmx: number | null; sue: number | null; npm: number | null;
  tags: string[]; why: string | null; gd: 'raised' | 'lowered' | null; gl: string | null;
  /** price move on the result day as printed on the card (used only until the anchor is read) */
  url: string | null; tm: string | null;
  a?: Anchor | null;
  fs?: FollowScore;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown): number | null => (fin(v) ? v : null);
const r1 = (v: number) => Math.round(v * 10) / 10;
const n1 = (v: unknown): number | null => (fin(v) ? r1(v) : null);
const compactNum = (v: unknown): number | null => (fin(v) ? (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100) : null);
const lastQ = (a: unknown, n = 9): Array<number | null> => (Array.isArray(a) ? a.slice(-n).map(compactNum) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function turnOf(cur: number | null, prev: number | null): BookRow['turn'] {
  if (cur == null) return null;
  if (cur < 0) return prev != null && prev >= 0 ? 'toloss' : 'loss';
  return cur > 0 && prev != null && prev < 0 ? 'profit' : null;
}

/**
 * How far this quarter's yearly change in profit is above the company's own usual yearly change, in standard deviations of that
 * change (−6 … +6). Needs at least four earlier yearly changes (nine quarters). `xs` oldest first.
 */
export function profitSurprise(xs: ReadonlyArray<number | null>): number | null {
  const i = xs.length - 1;
  if (i < 4 || xs[i] == null || xs[i - 4] == null) return null;
  const d: number[] = [];
  for (let k = Math.max(4, i - 8); k < i; k++) if (xs[k] != null && xs[k - 4] != null) d.push((xs[k] as number) - (xs[k - 4] as number));
  if (d.length < 4) return null;
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / (d.length - 1));
  const recent = xs.slice(Math.max(0, i - 8)).filter((x): x is number => x != null).map(Math.abs);
  const floor = (recent.reduce((a, b) => a + b, 0) / recent.length) * 0.05;
  const v = ((xs[i] as number) - (xs[i - 4] as number) - mean) / Math.max(sd, floor, 1e-9);
  return Math.round(Math.max(-6, Math.min(6, v)) * 100) / 100;
}

// A market-season quarter label alone does not establish the length of
// an SME filing. A combined quarter + half-year announcement may contain
// both amounts, so keep its frequency open until dated columns agree.
function indiaCadence(e:any,g:any):BookRow['cadence']{
  if(/^H[12]\s*FY/i.test(e.quarter??'')||e.period_kind==='half-year')return 'half-yearly';
  const text=[g.announcement_text,g.headline,g.title,e.announcement_text,e.headline,e.title]
    .filter(v=>typeof v==='string').join(' ').replace(/[-_/]+/g,' ');
  const half=/\b(?:half\s*year(?:ly)?|(?:six|6)\s*months?)\s+(?:financial\s+)?(?:results?|end(?:ed|ing)?)\b/i.test(text);
  const quarter=/\b(?:quarter(?:ly)?|(?:three|3)\s*months?|Q[1-4])\b/i.test(text);
  if(half)return quarter?'unverified':'half-yearly';
  if(quarter)return 'quarterly';
  if(e.sales_yoy_pct==null||e.net_profit_yoy_pct==null)return 'unverified';
  return undefined;
}

/** An India graded card → row. `d` is the graded day it is stored under. */
export function rowFromIndia(e: any, tier: BookTier, d: string): BookRow | null {
  const t = String(e?.ticker || '').toUpperCase();
  if (!t) return null;
  const g = e.grade_input || {};
  const pat = num(e.pat_curr_cr) ?? num(g.pat_curr_cr), patP = num(e.pat_prev_cr) ?? num(g.pat_prev_cr), sales = num(e.sales_curr_cr) ?? num(g.sales_curr_cr);
  const salesP = num(e.sales_prev_cr) ?? num(g.sales_prev_cr);
  const end = str(g.latest_quarter_end_iso ?? e.latest_quarter_end_iso)?.slice(0,10);
  // Some preview cards estimate a PAT series from EPS. Only take genuine
  // history from the grade input, or a single reported current amount.
  const sq = lastQ(g.quarters_sales ?? e.quarters_sales), pq = lastQ(g.quarters_pat);
  if (!pq.length && pat!=null) pq.push(compactNum(pat));
  const basis = String(e.basis ?? g.basis ?? '').trim().toLowerCase();
  const row:BookRow = {
    ...(basis==='standalone'||basis==='consolidated'?{salesBasis:basis}:{}),
    cadence:indiaCadence(e,g),
    ...(end?{reportedEnd:end}:{}),
    ...(patP!=null?{priorPat:patP}:{}),
    ...(salesP!=null?{priorSales:salesP}:{}),
    ...(fin(e.opm_exp_pp)?{opmChange:e.opm_exp_pp}:{}),
    t, c: decodeEntities(str(e.company) || t), d, fd: String(e.filing_date || d).slice(0, 10), tier, q: str(e.quarter), sec: str(e.broad_industry) || str(e.sector), mc: compactNum(e.market_cap_cr),
    ...(sales!=null&&sales>=0?{reportedSales:sales}:{}),
    ...(pat!=null?{reportedPat:pat}:{}),
    ...(fin(e.eps_curr??g.eps_curr)?{reportedEps:e.eps_curr??g.eps_curr}:{}),
    sg: n1(e.sales_yoy_pct), pg: n1(e.net_profit_yoy_pct), eg: n1(e.eps_yoy_pct), turn: turnOf(pat, patP),
    om: n1(e.opm_pct), omp: n1(e.opm_prev_pct), sq, pq,
    cash: num(e.cfo_to_pat_ratio), pe: n1(e.pe), fin: !!e.fin_kind, fc: num(e.fund_composite),
    gmx: null, sue: null, npm: pat != null && sales != null && sales > 0 ? r1((pat / sales) * 100) : null,
    tags: Array.isArray(e.caveat_tags) ? e.caveat_tags.slice(0, 4).map(String) : [], why: str(e.tier_cap_reason),
    gd: /raised/i.test(String(e.guidance_status || '')) && !/not raised/i.test(String(e.guidance_status)) ? 'raised' : /lower|cut/i.test(String(e.guidance_status || '')) ? 'lowered' : null,
    gl: str(typeof e.guide_line === 'string' ? e.guide_line : e.guide_line?.text)?.slice(0, 220) ?? null,
    url: str(e.filing_url), tm: str(e.filing_time_iso),
  };
  // A grade date fallback cannot establish a specific filing. MENONBE uses the consolidated statement.
  if(!e.filing_date||(e.market&&!/^(IN|INDIA)$/i.test(String(e.market)))||(t==='MENONBE'&&/standalone/i.test(basis)))return {...row,precisionExcluded:true};
  const checked=withFilingPrecision(row,'IN');
  const facts=g.dated_results&&!g.basis_note&&!e.basis_note&&retainedFigures(checked,g.dated_results);
  return facts?{...checked,...facts}:checked;
}

/** A US graded card → row. */
export function rowFromUs(e: any, tier: BookTier, d: string): BookRow | null {
  const t = String(e?.ticker || '').toUpperCase();
  if (!t) return null;
  const s = e.series || {};
  const rev = Array.isArray(s.revenue) ? s.revenue : e.quarters_revenue, ni = Array.isArray(s.net_income) ? s.net_income : [];
  const gp = Array.isArray(s.gross_profit) ? s.gross_profit : [], i = (rev?.length || 0) - 1;
  const gm = (k: number) => (fin(gp[k]) && fin(rev?.[k]) && rev[k] > 0 ? (gp[k] / rev[k]) * 100 : null);
  const now = i >= 0 ? gm(i) : null, ago = i >= 4 ? gm(i - 4) : null;
  const pat = num(e.net_income_curr_musd), sales = num(e.revenue_curr_musd);
  const gv = String(e.guidance_verdict || e.guidance || '').toUpperCase();
  return {
    t, c: decodeEntities(str(e.company) || t), d, fd: String(e.filing_date || d).slice(0, 10), tier, q: str(e.quarter), sec: str(e.sector), mc: compactNum(e.market_cap_musd),
    ...(sales!=null&&sales>=0?{reportedSales:sales}:{}),
    ...(pat!=null?{reportedPat:pat}:{}),
    sg: n1(e.sales_yoy_pct ?? e.bank_revenue_yoy_pct), pg: n1(e.net_profit_yoy_pct), eg: n1(e.eps_yoy_pct), turn: turnOf(pat, num(e.net_income_prev_musd)),
    om: n1(e.opm_pct), omp: n1(e.opm_prev_pct), sq: lastQ(rev), pq: lastQ(ni),
    cash: num(e.cfo_to_pat_ratio), pe: n1(e.pe), fin: e.is_financial === true, fc: num(e.fund_composite),
    gmx: now != null && ago != null ? r1(now - ago) : null, sue: profitSurprise(ni.map(num)), npm: pat != null && sales != null && sales > 0 ? r1((pat / sales) * 100) : null,
    tags: Array.isArray(e.caveat_tags) ? e.caveat_tags.slice(0, 4).map(String) : [], why: null,
    gd: gv.includes('RAISED') ? 'raised' : /LOWER|CUT/.test(gv) ? 'lowered' : null,
    gl: str(typeof e.guide_line === 'string' ? e.guide_line : e.guide_line?.text)?.slice(0, 220) ?? null,
    url: str(e.filing_url), tm: null,
  };
}

export function rowsOfDay(market: BookMarket, payload: any, d: string): BookRow[] {
  const out: BookRow[] = [];
  for (const tier of BOOK_TIERS) for (const e of (Array.isArray(payload?.by_tier?.[tier]) ? payload.by_tier[tier] : [])) {
    const r = market === 'IN' ? rowFromIndia(e, tier, d) : rowFromUs(e, tier, d);
    if(r&&market==='US'){const print=printEvidence(e);if(print)r.callPrint=print}
    // a card without a single figure is a filing that has not been read yet: not a result
    if (r && (r.sg != null || r.pg != null || r.eg != null || r.om != null || r.sq.some(fin) || r.pq.some(fin) || r.reportedSales!=null || r.reportedPat!=null || r.turn)) out.push(r);
  }
  return out;
}

/** The newest result per company (newest filing first; on the same filing the newest graded day). */
export function newestPerCompany<T extends { t: string; fd: string; d: string }>(rows: readonly T[]): T[] {
  const m = new Map<string, T>();
  for (const r of rows) { const h = m.get(r.t); if (!h || r.fd > h.fd || (r.fd === h.fd && r.d > h.d)) m.set(r.t, r); }
  return [...m.values()].sort((a, b) => (a.fd === b.fd ? (a.t < b.t ? -1 : 1) : a.fd < b.fd ? 1 : -1));
}

// ── the follow-through score ────────────────────────────────────────────────────────────────────
//
// WHAT WAS TESTED (23 Dec 2026). Every graded result with a price history: India 3,831 results of three seasons (from May 2026,
// ≥ ₹300 Cr), USA 8,852 results Jan 2024 – Dec 2026 dated by their SEC 8-K. For each figure: did the shares ranked higher on it do
// better against the index over the next 20 / 40 / 60 sessions, bought at the close of the reaction session, costs taken off?
//   India: how good the growth was did NOT sort later moves (positive in one season, negative in the next). Three things did, in all
//   seasons: the first-day move against the index, how close the share was to its 52-week high, and the net profit margin.
//   USA: the first-day move did not matter. What did, in 2024-25 and again in 2025-26: profit above the company's own habit, a
//   wider operating margin and a wider gross margin. The effect is small.
// Limits: only companies listed today; three seasons for India; same data used to choose and (partly) to check.
// The tables below are the share of tested results below each value, so a score of 80 reads "better than 80% of past results".
const Q = [0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100];
const T: Record<string, number[]> = {
  react: [-20, -8.24, -6.23, -4.35, -3.11, -2.04, -1.16, -0.19, 1.01, 2.52, 5.29, 8.21, 20],
  high: [-90, -53.3, -46.5, -38.7, -33.4, -28.6, -24.3, -20.1, -16.1, -11.9, -6.4, -3.3, 0],
  npm: [-50, -4.6, 0.5, 2.8, 4.6, 6.3, 8.2, 10.7, 13.7, 17.9, 25.2, 39.7, 60],
  sue: [-6, -2.57, -1.67, -0.87, -0.46, -0.18, 0.07, 0.33, 0.65, 1.09, 1.92, 2.77, 6],
  opm: [-60, -28.3, -10.9, -3.9, -1.6, -0.4, 0.5, 1.6, 3.3, 6.7, 17.2, 45.5, 80],
  gm: [-20, -6.4, -3.6, -1.6, -0.7, -0.1, 0.35, 0.9, 1.6, 2.8, 5.5, 9.8, 25],
  avgIN: [0, 22, 27.5, 34.3, 39.9, 45.1, 49.9, 54.5, 60.1, 66.2, 74, 78.4, 100],
  avgUS: [0, 20, 24.4, 32.4, 39.5, 45.2, 50.7, 56.1, 61.8, 68.1, 75, 79.7, 100],
};
export function pctRank(table: keyof typeof T | string, v: number): number {
  const x = T[table];
  if (v <= x[0]) return 0;
  for (let i = 1; i < x.length; i++) if (v <= x[i]) return Q[i - 1] + ((v - x[i - 1]) / (x[i] - x[i - 1] || 1)) * (Q[i] - Q[i - 1]);
  return 100;
}
const sgn = (v: number, unit = '%') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(r1(v))}${unit}`;

export function followThrough(r: Pick<BookRow, 'a' | 'npm' | 'sue' | 'om' | 'omp' | 'gmx' | 'fin'>, m: BookMarket): FollowScore {
  const part = (id: string, label: string, table: string, v: number | null, text: string): ScorePart => ({ id, label, text: v == null ? 'not known' : text, pts: v == null ? null : Math.round(pctRank(table, v)) });
  const a = r.a || null, opx = r.om != null && r.omp != null && !r.fin ? r1(r.om - r.omp) : null;
  const parts = m === 'IN'
    ? [
      part('react', 'First day against the index', 'react', a?.x ?? null, sgn(a?.x ?? 0)),
      part('high', 'Distance from 52-week high', 'high', a?.h ?? null, a?.h != null && a.h > -0.5 ? 'at the high' : `${Math.abs(r1(a?.h ?? 0))}% below`),
      part('npm', 'Net profit margin', 'npm', r.npm, `${r.npm}%`),
    ]
    : [
      part('sue', 'Profit against its own habit', 'sue', r.sue, `${sgn(r.sue ?? 0, '')} × its usual swing`),
      part('opm', 'Operating margin, year on year', 'opm', opx, sgn(opx ?? 0, ' pts')),
      part('gm', 'Gross margin, year on year', 'gm', r.gmx, sgn(r.gmx ?? 0, ' pts')),
    ];
  if (parts.filter((p) => p.pts != null).length < 2) return { score: null, parts };
  const avg = parts.reduce((s, p) => s + (p.pts ?? 50), 0) / parts.length;
  return { score: Math.round(pctRank(m === 'IN' ? 'avgIN' : 'avgUS', avg)), parts };
}

/** What happened to past results by follow-through fifth (lowest first): number, typical (median) result against the index after costs, share that beat it. */
export interface EvidenceRow { fifth: string; n20: number; med20: number; beat20: number; n60: number; med60: number; beat60: number }
export const EVIDENCE: Record<BookMarket, { results: number; from: string; to: string; rows: EvidenceRow[] }> = {
  IN: { results: 3688, from: 'May 2026', to: 'December 2026', rows: [
    { fifth: '0–20', n20: 737, med20: -5.6, beat20: 28, n60: 329, med60: -7.6, beat60: 33 },
    { fifth: '20–40', n20: 738, med20: -4.5, beat20: 27, n60: 373, med60: -6.2, beat60: 33 },
    { fifth: '40–60', n20: 738, med20: -3.7, beat20: 34, n60: 390, med60: -3.7, beat60: 38 },
    { fifth: '60–80', n20: 737, med20: -2.0, beat20: 39, n60: 392, med60: -2.6, beat60: 41 },
    { fifth: '80–100', n20: 738, med20: -2.3, beat20: 42, n60: 383, med60: 0.1, beat60: 50 },
  ] },
  US: { results: 6811, from: 'January 2024', to: 'December 2026', rows: [
    { fifth: '0–20', n20: 1366, med20: -1.3, beat20: 44, n60: 1230, med60: -4.4, beat60: 40 },
    { fifth: '20–40', n20: 1357, med20: -0.8, beat20: 46, n60: 1234, med60: -3.9, beat60: 39 },
    { fifth: '40–60', n20: 1369, med20: -1.2, beat20: 44, n60: 1255, med60: -2.1, beat60: 44 },
    { fifth: '60–80', n20: 1356, med20: -0.3, beat20: 49, n60: 1238, med60: -2.1, beat60: 45 },
    { fifth: '80–100', n20: 1363, med20: -0.2, beat20: 49, n60: 1254, med60: -1.5, beat60: 46 },
  ] },
};

// ── today's picture of a company, laid over its row ───────────────────────────────────────────────
export interface Live {
  px: number | null; chg: number | null; st: number | null;
  en: EntryState; enl: string; enn: string; rdy: boolean;
  s50: number | null; s200: number | null; rs: number | null; de: number | null; roce: number | null; pl: number | null; fsc: number | null; fcfm: number | null;
  /** traded value a day, ₹ crore / $ million */ tv: number | null;
}
export type Phase = 'READY' | 'HOLD' | 'WAIT' | 'EXT' | 'FADE';
export const PHASE: Record<Phase, { label: string; note: string }> = {
  READY: { label: 'Near support', note: 'Weekly uptrend (Stage 2) and the price is just above its 21-day, 50-day or 200-day average.' },
  HOLD: { label: 'Trend intact', note: 'Weekly uptrend and not extended, but not next to an average today.' },
  WAIT: { label: 'No trend yet', note: 'Not in a confirmed weekly uptrend, and the result move has not been given back.' },
  EXT: { label: 'Extended', note: 'Too far above its averages. Wait for a pullback.' },
  FADE: { label: 'Fading', note: 'More than 3% below the price before the result, below its 200-day average, or in a weekly downtrend.' },
};
export interface ConvPart { id: 'result' | 'follow' | 'trend' | 'safety'; label: string; max: number; pts: number; lines: string[] }
export interface BookItem extends BookRow {
  l: Live | null; ph: Phase; pts: number; cp: ConvPart[];
  /** % since the reaction-day close, and against the index */ sn: number | null; sx: number | null;
  /** % against the price before the result */ sb: number | null;
  /** Quality Preset: met / missed / not all figures known, and what is missed */ ok: 'pass' | 'fail' | 'unknown' | null; miss: string[];
  /** zzz1472 — where the price stands against the entry prices of the result */ et?: EntryNow | null;
}

export function phaseOf(l: Live | null, sb: number | null): Phase {
  if (sb != null && sb < -3) return 'FADE';
  if (!l) return 'WAIT';
  if (l.en === 'EXTENDED') return 'EXT';
  if (l.st === 4 || l.st === 3 || (l.px != null && l.s200 != null && l.px < l.s200 * 0.99)) return 'FADE';
  if (l.st === 2 && l.en === 'ENTRY') return 'READY';
  if (l.st === 2) return 'HOLD';
  return 'WAIT';
}

/**
 * Conviction points, 0–100 = result 25 + follow-through 35 + trend now 20 + safety 20. The weights are a choice, not a fitted model:
 * follow-through carries most because it is the only part that was tested (EVIDENCE). A figure that is not known earns half.
 */
export function convictionParts(r: BookRow, l: Live | null, m: BookMarket): ConvPart[] {
  const rating=(v:unknown)=>fin(v)&&v>=0&&v<=100?v:null;
  const base = rating(r.fc) ?? ( r.tier === 'BLOCKBUSTER' ? 85 : r.tier === 'STRONG' ? 65 : r.tier === 'MIXED' ? 40 : 15);
  const f = rating(r.fs?.score),rs=rating(l?.rs);
  const result: ConvPart = { id: 'result', label: 'Result', max: 25, pts: r1(base * 0.25), lines: [`${rating(r.fc)==null?"Grade proxy · "+r.tier:"Fundamentals of the quarter"} ${Math.round(base)} of 100`] };
  const follow: ConvPart = { id: 'follow', label: 'Follow-through', max: 35, pts: r1((f ?? 50) * 0.35), lines: [f == null ? 'Not enough figures: half the points' : `Better than ${f}% of past results`] };
  const tl: string[] = []; let tp = 0;
  const up = l?.st === 2; tp += l?.st == null ? 4 : up ? 8 : l.st === 1 ? 3 : 0; tl.push(l?.st == null ? 'Weekly stage not known' : `Weekly Stage ${l.st}`);
  const above = fin(l?.px)&&l.px>0&&fin(l.s200)&&l.s200>0 ? l.px > l.s200 : null; tp += above == null ? 2 : above ? 4 : 0; tl.push(above == null ? '200-day average not known' : above ? 'Above the 200-day average' : 'Below the 200-day average');
  tp += rs == null ? 4 : (rs / 100) * 8; tl.push(rs == null ? 'Price strength not known' : `Price stronger than ${Math.round(rs)}% of shares`);
  const trend: ConvPart = { id: 'trend', label: 'Trend now', max: 20, pts: r1(tp), lines: tl };
  const sl: string[] = []; let sp = 0;
  const cash = r.fin || !fin(r.cash) ? null : r.cash; sp += cash == null ? 3 : cash >= 0.8 ? 6 : cash >= 0.5 ? 3 : 0;
  sl.push(r.fin ? 'Lender: cash and debt tests do not apply' : cash == null ? 'Cash conversion not known' : `Cash from operations ${Math.round(cash * 100) / 100}× profit`);
  const de = r.fin || !fin(l?.de) ? null : l.de;
  const invalidDebt = de != null && (de < 0 || (m === 'IN' && de === 99));
  sp += de == null ? 2.5 : invalidDebt ? 0 : de <= 0.5 ? 5 : de <= 1 ? 3 : 0;
  if (!r.fin) sl.push(de == null ? 'Debt not known' : invalidDebt ? 'Debt ratio unavailable · check equity' : `Debt ${de}× equity`);
  const fs = rating(l?.fsc); sp += fs == null ? 2.5 : fs >= 70 ? 5 : fs >= 50 ? 3 : 0; sl.push(fs == null ? 'Forensic score not known' : `Forensic score ${Math.round(fs)}`);
  if (m === 'IN') { const pl=rating(l?.pl); sp += pl==null ? 2 : pl===0 ? 4 : pl<=10 ? 2 : 0; sl.push(pl==null ? 'Promoter pledge unavailable · 2 of 4 neutral points' : pl===0 ? 'No promoter pledge reported' : `Promoter pledge ${r1(pl)}%`); }
  else { const c = l?.fcfm ?? null; sp += c == null ? 2 : c > 0 ? 4 : 0; sl.push(c == null ? 'Free cash flow not known' : c > 0 ? 'Free cash flow positive' : 'Free cash flow negative'); }
  return [result, follow, trend, { id: 'safety', label: 'Safety', max: 20, pts: r1(sp), lines: sl }];
}
export const sumPts = (p: readonly ConvPart[]): number => Math.round(p.reduce((s, x) => s + x.pts, 0));

/** Price now against the prices around the result. `ixNow` = the same index's close now. */
export function sinceResult(a: Anchor | null | undefined, px: number | null, ixNow: number | null): { sn: number | null; sx: number | null; sb: number | null } {
  if (!a || !fin(px) || !(px > 0) || !(a.c > 0)) return { sn: null, sx: null, sb: null };
  const sn = (px / a.c - 1) * 100, ix = a.i && ixNow ? (ixNow / a.i - 1) * 100 : null;
  return { sn: r1(sn), sx: ix == null ? null : r1(sn - ix), sb: a.b > 0 ? r1((px / a.b - 1) * 100) : null };
}

// ── what the market first saw ───────────────────────────────────────────────────────────────────────
export interface DayBar { d: string; h: number; c: number; l?: number }
/**
 * The session that first traded on the result. India: a result filed after the 15:30 close (10:00 UTC) moves the NEXT session; the
 * cards showed the filing day's own move, which for about half of all results is the day BEFORE the news. No filing time = next session.
 * USA: the exact hour is not stored, so the bracket is the close before the filing day → the close after it.
 */
export function reactionIndex(bars: readonly DayBar[], r: Pick<BookRow, 'fd' | 'tm'>, m: BookMarket): { pre: number; at: number } | null {
  let i = 0; while (i < bars.length && bars[i].d < r.fd) i++;         // first session on or after the filing day
  const onDay = i < bars.length && bars[i].d === r.fd;
  let at = i, pre = i - 1;
  if (m === 'IN') {
    const tm = r.tm?.trim();
    // Local exchange timestamps can arrive without a zone, with +05:30,
    // or in UTC. Require the converted time to belong to the filing date.
    const ms = tm && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(tm)
      ? Date.parse(/[Z+-][0-9:]*$/i.test(tm) ? tm : tm+'+05:30') : NaN;
    const ist = Number.isFinite(ms) ? new Date(ms+330*60_000).toISOString() : '';
    const inHours = onDay && ist.slice(0,10) === r.fd && ist.slice(11,16) < '15:30';
    if (onDay && !inHours) { at = i + 1; pre = i; }
  } else if (onDay) at = i + 1;
  if (pre < 0 || at >= bars.length) return null;
  if (Date.parse(bars[at].d) - Date.parse(r.fd) > 8 * 86_400_000) return null;
  return { pre, at };
}
export function anchorOf(bars: readonly DayBar[], index: ReadonlyMap<string, number>, r: Pick<BookRow, 'fd' | 'tm'>, m: BookMarket): Anchor | null {
  const k = reactionIndex(bars, r, m);
  if (!k || k.pre < 20) return null;
  const b = bars[k.pre].c, c = bars[k.at].c, i0 = index.get(bars[k.pre].d), i1 = index.get(bars[k.at].d);
  if (!(b > 0) || !(c > 0)) return null;
  const from = Math.max(0, k.at - 251); let hi = 0;
  for (let j = from; j <= k.at; j++) hi = Math.max(hi, bars[j].h || bars[j].c);
  const atr = bars[k.at].l != null ? atrAt(bars as Array<DayBar & { l: number }>, k.at - 1) : null, r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    ...(atr && bars[k.at].h > 0 ? { hi: r2(bars[k.at].h), at: r2(atr) } : {}),
    d: bars[k.at].d, b: Math.round(b * 100) / 100, c: Math.round(c * 100) / 100,
    x: i0 && i1 ? Math.round((c / b - i1 / i0) * 1000) / 10 : null, h: hi > 0 && k.at - from >= 120 ? r1((c / hi - 1) * 100) : null, i: i1 ?? null,
  };
}

// ── the change log ─────────────────────────────────────────────────────────────────────────────────
export type ChangeKind = 'added' | 'up' | 'down' | 'out';
export interface Change { at: string; t: string; c: string; k: ChangeKind; from: BookTier | null; to: BookTier | null; why: string }
export type BookState = Record<string, [tier: BookTier, fd: string]>;
export const stateOf = (rows: readonly BookRow[]): BookState => Object.fromEntries(rows.map((r) => [r.t, [r.tier, r.fd] as [BookTier, string]]));

const farApart = (a: string | undefined, b: string) => !a || Math.abs(Date.parse(b) - Date.parse(a)) > 40 * 86_400_000;
/** Lines a mass re-dating left in the log (dozens of "again" in one pass) are not news. */
export function withoutRedating(log: readonly Change[]): Change[] {
  const n = new Map<string, number>();
  for (const c of log) if (c.k === 'added' && c.from === c.to) n.set(c.at, (n.get(c.at) || 0) + 1);
  return log.filter((c) => !(c.k === 'added' && c.from === c.to && (n.get(c.at) || 0) > 60));
}
export function diffBook(prev: BookState, rows: readonly BookRow[], at: string): Change[] {
  const out: Change[] = [];
  for (const r of rows) {
    const p = prev[r.t], same = p && p[1] === r.fd, was = p?.[0] ?? null;
    // zzz1471 — the same result put on its right day (or read under two days for a moment) is not a new result: quarters are over 40 days apart
    if (was === r.tier) { if (!same && isTop(r.tier) && farApart(p?.[1], r.fd)) out.push({ at, t: r.t, c: r.c, k: 'added', from: was, to: r.tier, why: `new ${r.q || 'quarter'} result, again ${r.tier}` }); continue; }
    if (!isTop(was) && !isTop(r.tier)) continue;
    const kind: ChangeKind = !isTop(was) ? 'added' : !isTop(r.tier) ? 'out' : r.tier === 'BLOCKBUSTER' ? 'up' : 'down';
    const why = !same ? `new ${r.q || 'quarter'} result graded ${r.tier}` : `same result, now ${r.tier}${r.why ? `: ${r.why}` : r.tags.length && kind !== 'added' ? `: ${r.tags.slice(0, 2).join(', ')}` : ' after its figures were read again'}`;
    out.push({ at, t: r.t, c: r.c, k: kind, from: was, to: r.tier, why });
  }
  return out;
}

/** One row per graded day: how many results of each grade. */
export function dayCounts(rows: readonly BookRow[]): Array<{ d: string; n: [number, number, number, number] }> {
  const m = new Map<string, [number, number, number, number]>();
  for (const r of rows) { let v = m.get(r.fd); if (!v) m.set(r.fd, v = [0, 0, 0, 0]); v[BOOK_TIERS.indexOf(r.tier)]++; }
  return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, n]) => ({ d, n }));
}

// ── words built from the figures ─────────────────────────────────────────────────────────────────
export function growthText(v: number | null, turn: BookRow['turn'] = null): string {
  if (turn === 'profit') return 'loss → profit';
  if (turn === 'toloss') return 'profit → loss';
  if (turn === 'loss') return 'loss';
  return v == null ? '–' : Math.abs(v) >= 1000 ? `${v > 0 ? '×' : '−×'}${Math.round(Math.abs(v) / 100 + (v > 0 ? 1 : 0))}` : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}%`;
}

export interface Story { good: string[]; bad: string[]; exit: string[]; line: { px: number; label: string; risk: number; size: number } | null }
/** For, against and "what would change my mind": every sentence is made from a figure on the row. */
export function storyOf(x: BookItem, m: BookMarket): Story {
  const good: string[] = [], bad: string[] = [], exit: string[] = [], l = x.l, cur = m === 'IN' ? '₹' : '$';
  if (x.turn === 'profit') good.push('Turned a loss into a profit against last year.');
  else if (x.pg != null && x.sg != null && x.pg >= 20 && x.sg >= 10) good.push(`Sales ${growthText(x.sg)} and profit ${growthText(x.pg)} on last year.`);
  if (x.om != null && x.omp != null && !x.fin) { const d = r1(x.om - x.omp); if (d >= 1) good.push(`Operating margin up ${d} ${d === 1 ? 'point' : 'points'} to ${x.om}%.`); if (d <= -1) bad.push(`Operating margin down ${Math.abs(d)} ${d === -1 ? 'point' : 'points'} to ${x.om}%.`); }
  const max = x.pq.length >= 6 && x.pq.every(fin) ? Math.max(...x.pq.slice(0, -1)) : null, last = x.pq[x.pq.length - 1];
  if (max != null && last != null && last > 0 && last > max) good.push(`Highest quarterly profit of the last ${x.pq.length} quarters.`);
  if (x.gd === 'raised') good.push('Guidance raised.'); if (x.gd === 'lowered') bad.push('Guidance lowered.');
  if (x.a?.x != null && x.a.x >= 3) good.push(`The market liked it: ${sgn(x.a.x)} against the index on the first day.`);
  if (x.a?.x != null && x.a.x <= -3) bad.push(`The market sold it: ${sgn(x.a.x)} against the index on the first day.`);
  if (x.cash != null && !x.fin) { if (x.cash >= 0.8) good.push(`Profit is backed by cash (${Math.round(x.cash * 100) / 100}×).`); else if (x.cash < 0.5) bad.push(`Little cash behind the profit (${Math.round(x.cash * 100) / 100}×).`); }
  if (x.turn === 'loss') bad.push('Still loss-making this quarter.');
  if (x.turn === 'toloss') bad.push('Moved from profit to loss year on year.');
  if (fin(x.sg) && x.sg < 5) bad.push(x.sg === 0 ? 'Sales were flat.' : x.sg < 0 ? `Sales fell ${Math.abs(x.sg)}% year on year.` : `Sales barely grew (${x.sg}%).`);
  if (!x.fin && fin(l?.de) && (l.de < 0 || (m === 'IN' && l.de === 99))) bad.push('Debt ratio unavailable. Check equity before assessing leverage.');
  else if (fin(l?.de) && l.de > 1 && !x.fin) bad.push(`Debt is ${l.de}× equity.`);
  if (fin(l?.pl) && l.pl > 0 && l.pl <= 100) bad.push(`Promoters pledged ${r1(l.pl)}% of their shares.`);
  if (l?.fsc != null && l.fsc < 50) bad.push(`Low forensic score (${Math.round(l.fsc)}).`);
  if (x.ph === 'EXT' && l) bad.push(`Extended: ${l.enn}.`);
  if (x.ph === 'FADE') bad.push(x.sb != null && x.sb < -3 ? `The price is ${Math.abs(x.sb)}% below where it stood before the result.` : 'The price trend is down.');
  if (x.ph !== 'FADE' && x.sx != null && x.sx <= -5) bad.push(`Weaker than the index by ${Math.abs(x.sx)}% since the result.`);
  if (x.pe != null && x.pe > 60 && !(x.pg != null && x.pg > 0 && x.pe > x.pg * 2)) bad.push(`P/E of ${Math.round(x.pe)}: a lot is already expected.`);
  if (x.pe != null && x.pe > 0 && x.pg != null && x.pg > 0 && x.pe > 60 && x.pe > x.pg * 2) bad.push(`P/E of ${Math.round(x.pe)} needs much more growth than ${growthText(x.pg)}.`);
  // exit line: the higher of the pre-result close and the 200-day average that is still below the price; the 50-day when it is closer
  let line: Story['line'] = null;
  if (l?.px) {
    const c = [{ px: l.s50, label: 'the 50-day average' }, { px: x.a?.b ?? null, label: 'the price before the result' }, { px: l.s200, label: 'the 200-day average' }]
      .filter((y): y is { px: number; label: string } => fin(y.px) && y.px > 0 && y.px < (l.px as number) * 0.985).sort((p, q) => q.px - p.px)[0];
    if (c) { const risk = r1((1 - c.px / l.px) * 100); line = { ...c, risk, size: Math.min(10, r1(100 / risk)) }; }
  }
  if (line) exit.push(`A daily close below ${cur}${line.px >= 100 ? Math.round(line.px).toLocaleString(m === 'IN' ? 'en-IN' : 'en-US') : r1(line.px)} (${line.label}).`);
  if (x.sg != null && x.sg >= 10) exit.push(`Next quarter's sales growth below ${Math.round(x.sg / 2)}% (half of today's).`);
  if (x.om != null && x.omp != null && !x.fin && x.om > x.omp) exit.push(`Operating margin back at ${x.omp}% or lower.`);
  if (m === 'IN' && l?.pl===0) exit.push('A new promoter pledge.');
  if (x.gd === 'raised') exit.push('The raised guidance is cut or not repeated.');
  return { good: good.slice(0, 5), bad: bad.slice(0, 5), exit: exit.slice(0, 4), line };
}

// ── coming up ──────────────────────────────────────────────────────────────────────────────────────
export interface Upcoming { t: string; c: string; d: string; mc: number | null; last: BookTier | null; lx: number | null; sg: number | null; pg: number | null; st: number | null; en: EntryState | null; enl: string | null; rs: number | null; ok: number; of: number; checks: Array<[label: string, ok: boolean | null]> }
/** Four plain checks before a result. A checklist, not a tested score. */
export function setupChecks(b: Pick<BookItem, 'tier' | 'l'> | null, l: Live | null): Array<[string, boolean | null]> {
  return [
    ['Last result BLOCKBUSTER or STRONG', b ? isTop(b.tier) : null],
    ['Weekly uptrend (Stage 2)', l?.st == null ? null : l.st === 2],
    ['Price stronger than 70% of shares', l?.rs == null ? null : l.rs >= 70],
    ['Not extended', !l || l.en === 'UNKNOWN' ? null : l.en !== 'EXTENDED' && l.en !== 'NO'],
  ];
}

/** What a page's list needs of a row; everything else is asked for when a row is opened (?ticker=). Empty figures are left out. */
export interface ListItem {
  tm?:string; url?:string; precisionExcluded?:boolean; issuerQuarter?:string; cadence?:BookRow['cadence'];
  reportedSales?:number; reportedPat?:number; growthEvidence?:GrowthEvidence;
  fc?:number; why?:string; tags?:string[]; gl?:string;
  filingPrecision?:FilingPrecision;
  salesEvidence?:SalesEvidence;
  opmChange?:number;
  guidanceSource?:string;
  t: string; c: string; fd: string; tier: BookTier; q?: string; sec?: string; mc?: number; sg?: number; pg?: number; eg?: number; turn?: BookRow['turn']; om?: number; omp?: number; pe?: number; fin?: boolean;
  cash?:number; pq?: Array<number | null>; gd?: BookRow['gd'];
  fs?: number; x?: number; rd?: string; sn?: number; sx?: number; sb?: number;
  ph: Phase; pts: number; px?: number; chg?: number; st?: number; en?: EntryState; enl?: string; rs?: number; ok?: BookItem['ok']; miss?: string[];
  /** short entry label, only while it is a question */ el?: string; es?: EntryNow['step'];
}
export function listItem(x: BookItem): ListItem {
  const o: Record<string, unknown> = {
    tm:x.tm, url:x.url, precisionExcluded:x.precisionExcluded, issuerQuarter:x.issuerQuarter, cadence:x.cadence, growthEvidence:x.growthEvidence,
    reportedSales:x.sg==null?x.reportedSales:null, reportedPat:x.pg==null?x.reportedPat:null,
    filingPrecision:x.filingPrecision, salesEvidence:x.salesEvidence, opmChange:x.opmChange,
    fc:x.fc, why:x.why, tags:x.tags?.length?x.tags:null,
    guidanceSource:x.guidanceSource, gl:x.guidanceSource?x.gl:null,
    t: x.t, c: x.c, fd: x.fd, tier: x.tier, q: x.q, sec: x.sec, mc: x.mc, sg: x.sg, pg: x.pg, eg: x.eg, turn: x.turn, om: x.om, omp: x.omp, pe: x.pe, fin: x.fin || null, cash:x.fin?null:x.cash, gd: x.gd,
    pq: x.pq?.some(fin) ? x.pq.slice(-9) : null, fs: x.fs?.score, x: x.a?.x, rd: x.a?.d, sn: x.sn, sx: x.sx, sb: x.sb,
    ph: x.ph, pts: x.pts, px: x.l?.px, chg: x.l?.chg, st: x.l?.st, en: x.l?.en, enl: x.l?.enl, rs: x.l?.rs, ok: x.ok, miss: x.miss.length ? x.miss : null,
    ...(x.ph !== 'FADE' && entryLabel(x.et) ? { el: entryLabel(x.et), es: x.et!.step } : {}),
  };
  for (const k of Object.keys(o)) if (o[k] == null) delete o[k];
  return o as unknown as ListItem;
}
export type ListAnswer = Omit<BookAnswer, 'rows'> & { rows: ListItem[] };

export interface BookAnswer {
  ok: true; market: BookMarket; v: string; builtAt: string; pricesAt: string | null; season: string | null;
  rows: BookItem[]; days: Array<{ d: string; n: [number, number, number, number] }>; log: Change[]; since: string | null;
  anchors: { have: number; want: number }; unread: string[];
}

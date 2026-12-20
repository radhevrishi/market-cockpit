import { MIN_TRADED, isLender, tradedOf } from './core';
import { inFiguresFromRaw, type InRaw } from '../screener/in-assemble';
import { annualView, balanceSheetView, cashFlowView, ratiosView } from '../screener/in-tables-view';
import { STRUCTURAL_THEMES, themeOf } from '../transformational/core';
import { trackRecord } from '../gu-track-record';
import { parseFy } from '../gu-opportunity';
import type { GgStoredEntry } from '../growth-guidance';
import type { PeriodSeries } from '../gu-skygold-facts';
import type { IntelEvidence } from '../intelligence/rank';
import type { ScreenRow } from '../screener/types';

export const PAT_RUNWAY_LIMIT = 40;
export const PAT_START_MIN = 100;
export const PAT_START_MAX = 400;
export const PAT_GOAL = 1000;

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const rounded = (n: number) => Math.round(n * 10) / 10;
const formatted = (n: number | null, unit: string) => n == null ? 'Unknown' : `${rounded(n)}${unit}`;
const dated = (stamp: number, now: number, days: number) => Number.isFinite(stamp) && stamp <= now && now - stamp <= days * DAY;

function periodEnd(period: string | null) {
  const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(period || '');
  const month = m ? MONTHS.indexOf(m[1]) : -1;
  return m && month >= 0 ? Date.UTC(Number(m[2]), month + 1, 0) : NaN;
}

const PLATFORM = /\b(?:exchange and data platforms?|(?:stock|securities|commodity|energy|power) exchanges?|depositor(?:y|ies)|clearing corporat(?:ion|ions))\b/i;
const FINANCIAL = /\b(?:finance|financials?|banks?|brokerage|stockbroking|capital markets?|insurers?|investment companies)\b/i;
const CYCLE = /\b(?:steel|iron ore|mining|base metals|aluminium|cement|sugar|textiles?|paper|shipping|dredging|real estate|residential, commercial projects|oil (?:and|&) gas|refiner\w*|petrochem\w*|commodity chemicals?)\b/i;
const structuralIndustry = /\b(?:pharmaceuticals|hospitals?|heavy electrical equipment|other electrical equipment|industrial products|industrial machinery|electronic equipment|electronic components?)\b/i;

export function patEligible(r: Pick<ScreenRow, 't' | 'ind' | 'sec' | 'tvSec' | 'px' | 'scanPx' | 'avgVol30'>) {
  const industry = [r.ind, r.sec, r.tvSec].filter(Boolean).join(' ');
  return !!r.t && (tradedOf('IN', r) ?? 0) >= MIN_TRADED.IN
    && (PLATFORM.test(industry) || (!isLender(industry) && !FINANCIAL.test(industry)));
}

export interface PatFinancials {
  patCr: number; salesCr: number; quarter: string; basis: 'Consolidated' | 'Standalone' | 'Unspecified';
  salesGrowth: number | null; patCagr: number | null; margin: number; marginChange: number | null;
  cashRatio: number | null; cashYears: number; debtEquity: number | null; weakEquity: boolean; roce: number | null;
  concentratedProfit: boolean; years: PeriodSeries; fiscalEndMonth: number | null;
}

export function patFinancials(raw: InRaw, basis: string | null, now: number): PatFinancials | null {
  const f = inFiguresFromRaw(raw);
  const quarterEnd = periodEnd(f.q);
  if (!f.q || !dated(quarterEnd, now, 200) || f.npTTM == null || f.npTTM < PAT_START_MIN || f.npTTM > PAT_START_MAX
    || !finite(f.salesTTM) || f.salesTTM <= 0 || !finite(f.opmTTM) || f.opmTTM <= 0) return null;

  const annual = annualView(raw.T.a).filter(y => Number.isFinite(periodEnd(y.period)) && periodEnd(y.period) <= now)
    .sort((a, b) => periodEnd(b.period) - periodEnd(a.period));
  const last = annual[0], annualEnd = last ? periodEnd(last.period) : NaN;
  const fy = Number.isFinite(annualEnd) ? new Date(annualEnd) : null;
  const earlier = fy ? annual.find(y => periodEnd(y.period) === Date.UTC(fy.getUTCFullYear() - 3, fy.getUTCMonth() + 1, 0)) : null;
  const patCagr = dated(annualEnd, now, 550) && finite(last?.netProfit) && last.netProfit > 0
    && finite(earlier?.netProfit) && earlier.netProfit > 0 ? ((last.netProfit / earlier.netProfit) ** (1 / 3) - 1) * 100 : null;
  const flows = new Map(cashFlowView(raw.T.cf).map(c => [c.period, c.fromOperating]));
  const cash = annual.slice(0, 2).flatMap(y => {
    const cfo = flows.get(y.period);
    const end = periodEnd(y.period);
    return finite(cfo) && finite(y.netProfit) && y.netProfit > 0 && dated(end, now, 900) ? [{ cfo, pat: y.netProfit, end }] : [];
  });
  const cashRatio = cash.some(y => dated(y.end, now, 550))
    ? cash.reduce((n, y) => n + y.cfo, 0) / cash.reduce((n, y) => n + y.pat, 0) : null;
  const balance = balanceSheetView(raw.T.bs).filter(x => dated(periodEnd(x.period), now, 550))
    .sort((a, b) => periodEnd(b.period) - periodEnd(a.period))[0];
  const equity = finite(balance?.equityCapital) && finite(balance?.reserves) ? balance.equityCapital + balance.reserves : null;
  const debtEquity = equity != null && equity > 0 && finite(balance?.borrowings) && balance.borrowings >= 0 ? balance.borrowings / equity : null;
  const roce = ratiosView(raw.T.r).filter(r => dated(periodEnd(r.period), now, 550))
    .sort((a, b) => periodEnd(b.period) - periodEnd(a.period))[0]?.roce ?? null;
  const maxQuarter = Math.max(0, ...annualView(raw.T.q).filter(q => {
    const date = periodEnd(q.period);
    return dated(date, quarterEnd, 300);
  }).map(q => q.netProfit ?? 0));
  return {
    patCr: f.npTTM, salesCr: f.salesTTM, quarter: f.q,
    basis: basis === 'consolidated' ? 'Consolidated' : basis === 'standalone' ? 'Standalone' : 'Unspecified',
    salesGrowth: f.revTTMYoY, patCagr, margin: f.opmTTM,
    marginChange: dated(annualEnd, now, 550) && f.opmFY != null ? f.opmTTM - f.opmFY : null,
    cashRatio, cashYears: cash.length, debtEquity, weakEquity: equity !== null && equity <= 0, roce,
    concentratedProfit: maxQuarter > f.npTTM * 0.55,
    years: { labels: annual.map(y => y.period), sales: annual.map(y => y.sales), op: annual.map(y => y.operatingProfit), pat: annual.map(y => y.netProfit) },
    fiscalEndMonth: fy ? fy.getUTCMonth() + 1 : null,
  };
}

export interface PatEvidence { type: 'Filing' | 'Guidance' | 'Theme'; text: string; date: string; url: string | null }
export interface PatCandidate {
  ticker: string; company: string; theme: string; quarter: string; basis: PatFinancials['basis'];
  patCr: number; patCagr: number | null; needed3y: number; needed5y: number; salesAtGoalCr: number;
  pe: number | null; stretched: boolean; score: number; tier: 'Evidence-backed' | 'Review' | 'Cycle risk';
  checks: Array<{ label: string; detail: string; points: number; max: number }>;
  evidence: PatEvidence[]; next: string;
}

export interface PatResearch {
  market: 'IN'; view: 'PAT'; snapshot: string; intelAt: string | null; rows: PatCandidate[];
}

function httpsUrl(value: string | null) {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}

function supportingEvidence(evidence: ReadonlyArray<IntelEvidence>, now: number): PatEvidence[] {
  const picked = new Map<PatEvidence['type'], PatEvidence>();
  const sorted = [...evidence].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  for (const e of sorted) {
    if (!e.date || !e.line || !dated(Date.parse(e.date), now, 120)) continue;
    const url = httpsUrl(e.url);
    const weak = /\b(?:cancel\w*|delay\w*|proposed|preferred bidder|not binding|non.binding|mou|memorandum of understanding|letter of intent)\b/i.test(e.line);
    const type = e.family === 'THEME' && (e.tool === 'Choke-Point Themes' || (e.tool === 'Inflection Radar' && e.points >= 8)) ? 'Theme'
      : url && !weak && (e.tool === 'Order book' || (e.tool === 'Transformation Radar' && /^confirmed business change/i.test(e.line))) ? 'Filing'
      : url && !weak && e.tool === 'Guidance Upgrades' && /^verified guidance raise/i.test(e.line) ? 'Guidance' : null;
    if (type && !picked.has(type)) picked.set(type, { type, text: e.line.slice(0, 260), date: e.date, url });
  }
  return [...picked.values()];
}

function deliveredGuidance(guides: ReadonlyArray<GgStoredEntry>, f: PatFinancials, now: number) {
  const comparable = guides.filter(e => {
    if (e.verification !== 'VERIFIED' || e.kind !== 'MANAGEMENT_GUIDANCE' || e.periodKind !== 'FY' || e.unit !== '%'
      || (e.metric !== 'PAT' && e.metric !== 'REVENUE') || !dated(Date.parse(e.date), now, 730)) return false;
    const fy = parseFy(e.period);
    return fy.endYear != null && fy.span === 1 && !fy.part && Date.parse(e.date) <= Date.UTC(fy.endYear, f.fiscalEndMonth ?? 3, 0);
  });
  return trackRecord(comparable, f.years, f.fiscalEndMonth, new Date(now));
}

export function evaluatePatCandidate(
  row: Pick<ScreenRow, 't' | 'n' | 'ind' | 'sec' | 'mc' | 'perf3M'>,
  f: PatFinancials, intel: ReadonlyArray<IntelEvidence>, guides: ReadonlyArray<GgStoredEntry>, now: number,
): PatCandidate | null {
  if (f.weakEquity || (f.debtEquity != null && f.debtEquity > 1.5) || (f.cashRatio != null && f.cashRatio <= 0)) return null;
  const evidence = supportingEvidence(intel, now);
  const filing = evidence.find(e => e.type === 'Filing');
  const guidance = evidence.find(e => e.type === 'Guidance');
  const themeSignal = evidence.find(e => e.type === 'Theme');
  const industry = row.ind || row.sec || '';
  const classification = themeOf([], industry).theme;
  const platform = PLATFORM.test(industry);
  const cyclical = CYCLE.test(industry);
  const structural = platform || (!cyclical && (STRUCTURAL_THEMES.has(classification) || structuralIndustry.test(industry)));
  if (!structural && !themeSignal && !filing) return null;
  if ((f.salesGrowth ?? 0) < 10 && !filing) return null;

  const track = deliveredGuidance(guides, f, now);
  const delivered = track.met + track.beat;
  const trackRisk = track.missed > 0 || track.cut > 0;
  const healthyDebt = f.debtEquity != null && f.debtEquity <= 0.8;
  const cashBacked = f.cashRatio != null && f.cashRatio >= 0.8;
  const strongRoce = f.roce != null && f.roce >= 15;
  const needed = (years: number) => ((PAT_GOAL / f.patCr) ** (1 / years) - 1) * 100;
  const pe = finite(row.mc) && row.mc > 0 ? row.mc / f.patCr : null;
  const stretched = (pe != null && pe > 65) || (finite(row.perf3M) && row.perf3M > 60);
  const visibility = (filing ? 15 : 0) + (guidance ? 5 : 0);
  const checks: PatCandidate['checks'] = [
    { label: 'Sector tailwind', max: 20, points: (structural ? 10 : 0) + (themeSignal ? 10 : 0),
      detail: platform ? 'Exchange or market infrastructure · check volumes and regulation'
        : [structural ? classification : null, themeSignal?.text].filter(Boolean).join(' · ') || 'Verify sustained demand beyond the next results' },
    { label: 'Scalability', max: 25, points: ((f.salesGrowth ?? 0) >= 15 ? 10 : (f.salesGrowth ?? 0) >= 10 ? 5 : 0)
      + ((f.patCagr ?? 0) >= needed(5) ? 8 : (f.patCagr ?? 0) >= 20 ? 4 : 0)
      + (f.margin >= 12 || (f.margin >= 8 && (f.marginChange ?? 0) >= 2) ? 7 : 0),
      detail: `Trailing sales growth ${formatted(f.salesGrowth, '%')} · three-year FY PAT CAGR ${formatted(f.patCagr, '%')} · operating margin ${formatted(f.margin, '%')}` },
    { label: 'Balance sheet and cash', max: 25, points: (healthyDebt ? 8 : 0) + (cashBacked ? 10 : 0) + (strongRoce ? 7 : 0),
      detail: `Debt/equity ${formatted(f.debtEquity, '×')} · operating cash/PAT ${formatted(f.cashRatio, '×')}${f.cashRatio != null ? ` over ${f.cashYears} FY` : ''} · annual ROCE ${formatted(f.roce, '%')}` },
    { label: 'Earnings visibility', max: 20, points: visibility,
      detail: filing?.text ?? guidance?.text ?? 'Check executable orders, recurring demand or the timing of new capacity' },
    { label: 'Management delivery', max: 10, points: delivered && !trackRisk ? 10 : delivered > track.missed ? 4 : 0,
      detail: track.years.length || track.cut ? `${delivered}/${track.years.length} comparable annual targets met or beaten · ${track.cut} dated cuts`
        : 'No comparable verified management targets with reported outcomes' },
  ];
  const supported = structural && !!themeSignal && !!filing && (f.salesGrowth ?? 0) >= 15 && healthyDebt && cashBacked && strongRoce
    && !trackRisk && !f.concentratedProfit;
  const next = cyclical ? 'Estimate mid-cycle earnings and check how much of the PAT step-up survives lower pricing or utilisation.'
    : f.concentratedProfit ? 'Check for one-offs and seasonality. One quarter supplies more than 55% of trailing PAT.'
      : trackRisk ? 'Check the cause of the guidance misses or cuts and whether the next report confirms a recovery.'
        : stretched ? 'Check the current valuation against the earnings required. The price may already reflect much of the growth.'
          : !filing ? 'Verify the order book, contracted demand or milestones that can support the earnings path.'
            : !themeSignal ? 'Confirm that the theme can sustain demand for two to three years and estimate its share of revenue.'
              : 'Quantify the contribution from new orders or capacity, the cash needed and the next delivery milestone.';
  const score = Math.max(0, checks.reduce((sum, c) => sum + c.points, 0) - (stretched ? 8 : 0) - (cyclical ? 8 : 0));
  if (score < 35) return null;
  return {
    ticker: row.t.toUpperCase(), company: row.n, theme: themeSignal?.text.split(':')[0] || (platform ? 'Market infrastructure' : classification),
    quarter: f.quarter, basis: f.basis, patCr: f.patCr, patCagr: f.patCagr,
    needed3y: needed(3), needed5y: needed(5), salesAtGoalCr: PAT_GOAL * f.salesCr / f.patCr,
    pe, stretched, checks, evidence, next, score, tier: cyclical ? 'Cycle risk' : supported ? 'Evidence-backed' : 'Review',
  };
}

export function rankPatCandidates(rows: PatCandidate[]): PatCandidate[] {
  const order = { 'Evidence-backed': 0, Review: 1, 'Cycle risk': 2 };
  const sorted = [...rows].sort((a, b) => order[a.tier] - order[b.tier] || b.score - a.score
    || Number(a.stretched) - Number(b.stretched) || a.needed5y - b.needed5y || a.ticker.localeCompare(b.ticker));
  const list = new Map<string, PatCandidate>();
  for (const row of sorted) {
    if (!list.has(row.ticker)) list.set(row.ticker, row);
    if (list.size === PAT_RUNWAY_LIMIT) break;
  }
  return [...list.values()];
}

// zzz1430 — the growth a raised guide stands for. A raise in dollars ("sales $820–840M, before $600–620M") carries no growth rate, so Sky Gold,
// Multibagger and Opportunity had nothing to check it against and most of their parts stayed "not known" (107 of 118 raises had no Opportunity
// score). The company's own last full year gives the rate: guided figure ÷ last year − 1. Pure.
import type { FocusRow, RaiseDetail } from './gu-focus';
import { guidedRevenueInFactsUnit } from './gu-fair-value';
import { compactFiscalYears } from './guidance-fiscal';
import type { SkyFacts } from './gu-skygold-facts';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 86_400_000, r1 = (v: number) => Math.round(v * 10) / 10;
const SALES = new Set(['REVENUE', 'REVENUE_GROWTH', 'ORGANIC_GROWTH']);

/** 'FY27', 'FY2026', 'CY26', '2026' → 2027 / 2026; null for quarters, halves and ranges of years */
export function guidedYear(period: string | null | undefined, market?: 'IN' | 'US'): number | null {
  const raw=String(period??'').trim();
  const p=market==='IN'?compactFiscalYears(raw).trim():raw;
  const m=/^(?:(?:FY|CY|FISCAL(?: YEAR)?|FINANCIAL YEAR|YEAR)\s*['’]?(?:20)?(\d{2})|20(\d{2}))$/i.exec(p);
  return m ? 2000 + Number(m[1]??m[2]) : null;
}
/** Index of the full year BEFORE the guided one. Retailers call the year ending in January by the old or the new number, so the year must be
 *  the one that is running or has just ended on the day of the announcement. */
export function baseYearIndex(f: SkyFacts, year: number, date: string | null | undefined): number | null {
  const E = f.fyEndMonth ?? (f.market === 'IN' ? 3 : 12), at = Date.parse(String(date || '')); if (!f.years) return null;
  for (const y of f.market==='US' && E<=2 ? [year, year+1] : [year]) {
    const end = Date.UTC(y, E, 0);
    if (Number.isFinite(at) && !(end > at - 75 * DAY && end < at + 460 * DAY)) continue;
    const label=`${MON[E - 1]} ${y - 1}`;
    const i=f.years.labels.indexOf(label);
    if(i>=0)return f.years.labels.lastIndexOf(label)===i?i:null;
  }
  return null;
}
export interface GuideGrowth { growthPct: number; metric: string; period: string; derived: boolean; base: number | null; baseLabel: string | null; baseIdx: number | null; text: string }
const one = (d: RaiseDetail, r: Pick<FocusRow, 'market' | 'raiseDate'>, f: SkyFacts | null): GuideGrowth | null => {
  if (!fin(d.afterMid) || d.part || /MARGIN/i.test(d.metric)) return null;
  const y=guidedYear(d.period,r.market);
  if(!y || (f && f.market!==r.market) || /QUARTER|HALF|MULTI/i.test(d.periodKind??''))return null;
  const i = f && y ? baseYearIndex(f, y, r.raiseDate) : null, metric = SALES.has(d.metric) ? 'REVENUE' : d.metric.replace(/_GROWTH$/, '');
  if (d.isGrowthRate) return metric === 'OTHER' ? null : { growthPct: r1(d.afterMid), metric, period: d.period, derived: false, base: null, baseLabel: null, baseIdx: i, text: `guided by the company: ${r1(d.afterMid)}%` };
  if (!f || i == null || (metric !== 'REVENUE' && metric !== 'NET_PROFIT')) return null;
  const now=guidedRevenueInFactsUnit({value:d.afterMid,unit:d.unit??'',currency:d.currency??''},r.market);
  if(now==null)return null;
  const base = (metric === 'REVENUE' ? f.years!.sales : f.years!.pat)[i]; if (!fin(base) || base <= 0) return null;
  const g = (now / base - 1) * 100;
  // the running rate must agree: a guide for one division, or a year read wrongly, is not used
  if (metric === 'REVENUE' && fin(f.salesTtm) && f.salesTtm > 0 && !(now / f.salesTtm > 0.7 && now / f.salesTtm < 1.8)) return null;
  if (g < -60 || g > 200) return null;
  return { growthPct: r1(g), metric, period: d.period, derived: true, base, baseLabel: f.years!.labels[i], baseIdx: i, text: `guided ${metric === 'REVENUE' ? 'sales' : 'net profit'} against the year to ${f.years!.labels[i]}: ${g >= 0 ? '+' : ''}${r1(g)}%` };
};
/** Sales first, then profit. Null when the row states a growth itself or nothing can be compared. */
export function guideGrowth(r: FocusRow, f: SkyFacts | null): GuideGrowth | null {
  if (r.growthPct != null) return null;
  const all = (r.raiseGuides?.length ? r.raiseGuides : r.raiseDetail ? [r.raiseDetail] : []).map((d) => one(d, r, f)).filter((x): x is GuideGrowth => !!x);
  return all.find((x) => x.metric === 'REVENUE') ?? all[0] ?? null;
}
/** The row the scores read: the same row, with the growth of the raised guide when it states none. What the page prints stays the company's own words. */
export function scoreRow(r: FocusRow, f: SkyFacts | null): FocusRow {
  const g = guideGrowth(r, f); if (!g) return r;
  return { ...r, growthPct: g.growthPct, growthTrust: g.derived ? 'derived' : 'verified', growthType: g.derived ? 'DERIVED' : 'EXPLICIT', growthMetric: g.metric, growthMetrics: [g.metric], growthPeriod: g.period, growthCohort: 'ANNUAL', growthNote: g.text };
}
/** Figures for the older multiples estimate: when the guide is for one year, that growth belongs on the year before it, not on the latest quarter × 4. */
export function valuationFacts(r: FocusRow, f: SkyFacts | null): SkyFacts | null {
  if (!f?.years) return f;
  const y = guidedYear(r.growthPeriod || r.raiseDetail?.period,r.market), i = y && r.growthCohort !== 'MULTI_YEAR_CAGR' ? baseYearIndex(f, y, r.growthDate || r.raiseDate) : null;
  const sales = i == null ? null : f.years.sales[i]; if (i == null || !fin(sales) || sales <= 0) return f;
  return { ...f, salesBase: sales, patFy: f.years.pat[i] ?? null, opFy: f.market === 'IN' ? f.years.op[i] ?? null : f.opFy, baseLabel: f.years.labels[i] };
}

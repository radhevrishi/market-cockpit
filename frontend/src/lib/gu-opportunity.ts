// zzz929 — OPPORTUNITY SCORE for the Guidance Upgrades focus list (owner's review, 6 Oct): the Sky Gold score asks "can the business carry the plan?";
// this one asks "how much does the guidance change future profit, and is the setup supportive?". It is kept SEPARATE from the Sky Gold score.
// Pure: no fetch, no storage, NO AI, no paid data. Everything is built from what the focus list already holds:
//   • the focus row (guided growth, period, metric, the old → new figures of a raise),
//   • the company figures (gu-skygold-facts: India screener.in quarters / years / margins / profit / cash, US SEC + Yahoo EPS estimates),
//   • the fair value (gu-fair-value), and the Sky Gold red-flag figures (other income, new shares).
// The forward growth maths is gu-fair-value's (`statedGrowth`: verified / derived, capped at 100% a year) — it is not repeated here.
// A figure that is not known earns no points and says so; a part that cannot exist for the market (street view for India — no source) is left out of
// the maximum, but the coverage rule below still holds a thinly-known score down.
// NOT part of lib/thesis. Wording rule of the page: no trade words, no score out of a hundred.
import type { FocusRow, RaiseDetail } from './gu-focus';
import type { SkyFacts, PeriodSeries } from './gu-skygold-facts';
import { guidedYear } from './gu-guide-growth';
import { statedGrowth, projectionBlocked, growthClass, GROWTH_CAP_PCT, type FvResult } from './gu-fair-value';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r1 = (v: number) => Math.round(v * 10) / 10;
const sg = (v: number) => `${v >= 0 ? '+' : ''}${r1(v)}%`;

export type OppRow = Pick<FocusRow, 'market' | 'growthPct' | 'growthTrust' | 'growthType' | 'growthMetric' | 'growthMetrics' | 'growthCohort' | 'growthPeriod' | 'raised' | 'smallRaise' | 'raiseDetail' | 'cutDate'> & { growth?:string|null; growthLow?:number|null; growthHigh?:number|null; growthOpen?:boolean; growthVerification?:string|null };

// ── period words ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface FyInfo { endYear: number | null; span: number | null; part: boolean }
/** 'FY27' → ends 2027, span 1 · 'FY27-FY29' / 'FY2026-27' → ends 2029 / 2027, span 2 / 1 · 'Q2 FY27' / 'H1 FY27' → part of a year. */
export function parseFy(period: string | null | undefined): FyInfo {
  const p = String(period || '').toUpperCase();
  const part = /\bQ[1-4]\b|\bH[12]\b|QUARTER|HALF/.test(p);
  const yr = (s: string, ref?: number): number => { const n = Number(s); return s.length === 4 ? n : (ref ? Math.floor(ref / 100) * 100 : 2000) + n; };
  const range = /FY\s*'?(\d{2,4})\s*(?:-|–|—|TO)\s*(?:FY\s*)?'?(\d{2,4})/.exec(p);
  if (range) { const a = yr(range[1]), b = yr(range[2], a); return { endYear: b, span: b > a ? b - a : null, part }; }
  const one = /FY\s*'?(\d{2,4})/.exec(p);
  if (one) return { endYear: yr(one[1]), span: 1, part };
  return { endYear: null, span: null, part };
}

// ── duration (item 4) ──────────────────────────────────────────────────────────────────────────────────────────────────────
export type DurClass = 'short' | 'medium' | 'long';
export interface Duration { known: boolean; cls: DurClass | null; label: string; years: number | null; note: string }
export function durationOf(r: OppRow): Duration {
  const period = r.growthPeriod || r.raiseDetail?.period || '';
  const multi = r.growthCohort === 'MULTI_YEAR_CAGR' || r.raiseDetail?.periodKind === 'MULTI_YEAR_CAGR';
  const fy = parseFy(period);
  if (fy.part && !multi) return { known: true, cls: 'short', label: 'Short · one quarter or half-year', years: 0.5, note: `the guided period (${period}) is a part of a year` };
  if (multi) {
    let years: number | null = fin(r.raiseDetail?.periodYears) ? (r.raiseDetail!.periodYears as number) : fy.span;
    if (years == null) { const m = /(\d+)\s*(?:-|–|TO)?\s*(?:\d+)?\s*(?:YEARS?|YRS?)/i.exec(period); if (m) years = Number(m[1]); }
    if (years == null || years < 1) return { known: true, cls: 'medium', label: 'Multi-year · length not stated', years: null, note: 'a multi-year plan whose length the company did not state — treated as medium' };
    const cls: DurClass = years >= 3 ? 'long' : years === 2 ? 'medium' : 'short';
    return { known: true, cls, label: cls === 'long' ? 'Long · 3+ years' : cls === 'medium' ? 'Medium · 2 years' : 'Short · one year', years, note: `a yearly pace over about ${years} years (a span read from "${period}" is counted conservatively)` };
  }
  if (fy.endYear != null) return { known: true, cls: 'short', label: 'Short · one year', years: 1, note: `guidance for one fiscal year (${period || 'FY'})` };
  return { known: false, cls: null, label: 'Not known', years: null, note: 'the guided period was not read' };
}

// ── implied profit / EPS (item 1) ──────────────────────────────────────────────────────────────────────────────────────────
const METRIC_WORD: Record<string, string> = { REVENUE: 'sales', REVENUE_GROWTH: 'sales', ORGANIC_GROWTH: 'sales', EBITDA: 'EBITDA', EBIT: 'operating profit', EPS: 'EPS', ADJ_EPS: 'adjusted EPS', PAT: 'net profit', NET_PROFIT: 'net profit', FCF: 'free cash flow' };
export interface Incremental { text: string; oldPct: number | null; newPct: number | null; changePct: number | null }
export interface ImpliedEps {
  source?: 'eps-guidance' | 'profit-scenario' | 'sales-scenario' | 'operating-scenario';
  low?: number; high?: number;

  /** implied profit (EPS) growth, % — one year, or a yearly pace for a multi-year plan; null when it cannot be worked out */ pct: number | null;
  /** true = a rougher estimate (sales growth at today's margin, or EBITDA growth carried to profit) */ approx: boolean;
  basis: string; perYear: boolean; reason: string | null;
  incremental: Incremental | null;
}
// Only use endpoints that reconcile to the rate being modelled. A range in
// the source must not silently become an exact, issuer-stated point target.
export function statedRange(r:OppRow, rate:number):[number,number]|null {
  if(r.growthOpen)return null;
  const match=/^(?:Revenue|Sales|PAT|Net profit|EBITDA|EBIT|EPS|Adj\. EPS)\s+\+?(\d+(?:\.\d+)?)%?\s*(?:[-–—]|to)\s*\+?(\d+(?:\.\d+)?)%(?:\s+CAGR)?$/i.exec(r.growth?.trim()??'');
  const lo=r.growthLow??(match?Number(match[1]):null),hi=r.growthHigh??(match?Number(match[2]):null);
  return fin(lo)&&fin(hi)&&lo<hi&&lo>-100&&Math.abs((lo+hi)/2-rate)<0.051?[lo,hi]:null;
}
/** Distinguish issuer EPS guidance from a flat-share-count scenario. */
export function impliedEps(r: OppRow, f: SkyFacts | null): ImpliedEps {
  const d=r.raiseDetail, fallback=r.growthPct==null && d?.isGrowthRate && !d.part ? d : null;
  const perYear = r.growthCohort === 'MULTI_YEAR_CAGR' || fallback?.periodKind === 'MULTI_YEAR_CAGR';
  const out: ImpliedEps = { pct: null, approx: false, basis: '', perYear, reason: null, incremental: incrementalOf(r) };
  if(!r.growthOpen&&projectionBlocked(r)){out.reason='This guidance lacks current primary confirmation.';return out;}
  if(r.growthOpen){out.reason='An open-ended target cannot establish a single EPS growth rate.';return out;}
  const metric=fallback?.metric??r.growthMetric??'';
  const g=statedGrowth(fallback?{growthPct:fallback.afterMid,growthMetric:metric,growthTrust:'verified'}:r);
  if(!g||g.cls==='other'){
    out.reason=g?'The guided measure cannot be converted to EPS growth.':'no usable growth rate is guided';
    return out;
  }
  if((fallback && /QUARTER|HALF/i.test(fallback.periodKind??'')) || (!perYear && !guidedYear(fallback?.period??r.growthPeriod,r.market))){
    out.reason='The target is not a full-year growth rate.';return out;
  }
  if(f&&f.market!==r.market){out.reason='Company figures belong to a different market.';return out;}
  const direct=metric==='EPS'||metric==='ADJ_EPS',sales=g.cls==='revenue',operating=metric==='EBITDA'||metric==='EBIT';
  if(!direct&&(!f||!fin(f.patFy))){
    out.reason='Reported net profit is missing, so an EPS scenario cannot be estimated.';return out;
  }
  if(!direct && f && fin(f.patFy) && f.patFy<=0){
    out.reason='the company is loss-making today — a profit growth percent is not meaningful';return out;
  }
  if(sales&&(!f||!fin(f.salesBase)||f.salesBase<=0)){out.reason='Sales are missing for the margin calculation.';return out;}
  const derived=!fallback&&(r.growthTrust==='derived'||r.growthType==='DERIVED');
  const range=statedRange(r,g.raw);
  const rate=range?`${range[0]}–${range[1]}% (midpoint ${r1(g.raw)}%)`:`${r1(g.raw)}%`;
  out.pct=r1(g.base);out.perYear=perYear;
  if(range){out.low=Math.min(range[0],GROWTH_CAP_PCT);out.high=Math.min(range[1],GROWTH_CAP_PCT);}
  out.approx=sales||operating||g.capped;
  out.source=direct?'eps-guidance':sales?'sales-scenario':operating?'operating-scenario':'profit-scenario';
  out.basis=`${derived?'Calculated':'Guided'} ${METRIC_WORD[metric]??'profit'} growth of ${rate}${perYear?' per year':''}`;
  if(sales && f && fin(f.patFy) && fin(f.salesBase))out.basis+=` at a constant net margin of ${r1(f.patFy/f.salesBase*100)}%`;
  if(operating)out.basis+=' assuming net profit grows at the same rate';
  if(!direct)out.basis+=' and unchanged share count';
  if(g.capped)out.basis+=' (model capped at 100% a year)';
  return out;
}
/** The change from the OLD guidance to the NEW one, for a raise row. A percent change of a small-base EPS is never used. */
export function incrementalOf(r: OppRow): Incremental | null {
  const d: RaiseDetail | null | undefined = r.raiseDetail;
  if (!d || !r.raised || d.part || projectionBlocked(r)) return null;
  const cls = growthClass(d.metric);
  const word = METRIC_WORD[d.metric] || d.metric.toLowerCase();
  if (/MARGIN/i.test(d.metric) && fin(d.beforeMid) && fin(d.afterMid)) return { text: `margin guided ${r1(d.beforeMid)}% → ${r1(d.afterMid)}% (${d.afterMid - d.beforeMid >= 0 ? '+' : ''}${r1(d.afterMid - d.beforeMid)} points) — adds to profit beyond sales; not turned into an EPS figure`, oldPct: null, newPct: null, changePct: null };
  if (!fin(d.beforeMid) || !fin(d.afterMid) || d.beforeMid <= 0) return null;
  if (d.isGrowthRate && cls !== 'other') {
    const steady = cls === 'revenue' ? ' — at a steady margin the implied EPS growth moves the same way' : /EBIT/.test(d.metric) ? ' — operating earnings can diverge from EPS' : ' — the EPS scenario assumes unchanged share count';
    return { text: `${word} growth guided ${r1(d.beforeMid)}% → ${r1(d.afterMid)}% (${d.afterMid - d.beforeMid >= 0 ? '+' : ''}${r1(d.afterMid - d.beforeMid)} points)${steady}`, oldPct: r1(d.beforeMid), newPct: r1(d.afterMid), changePct: r1(d.afterMid - d.beforeMid) };
  }
  if (d.isGrowthRate) return null;
  if (r.smallRaise) return { text: `${word} ${r1(d.beforeMid)} → ${r1(d.afterMid)} — from a small base, so the percent change is not used`, oldPct: null, newPct: null, changePct: null };
  const ch = r1(((d.afterMid - d.beforeMid) / d.beforeMid) * 100);
  if (/EBIT/.test(d.metric))return { text: `${word} guidance ${r1(d.beforeMid)} → ${r1(d.afterMid)} (${sg(ch)}) versus the earlier operating target. EPS also depends on financing and taxes.`,oldPct:null,newPct:null,changePct:ch };
  if (cls === 'profit') return { text: `${word} guidance ${r1(d.beforeMid)} → ${r1(d.afterMid)} (${sg(ch)}) — the implied profit / EPS for the year rose by that much against the old guidance`, oldPct: null, newPct: null, changePct: ch };
  if (cls === 'revenue') return { text: `sales guidance ${r1(d.beforeMid)} → ${r1(d.afterMid)} (${sg(ch)}) — at a steady margin, profit rises by about the same`, oldPct: null, newPct: null, changePct: ch };
  return { text: `${word} guidance ${r1(d.beforeMid)} → ${r1(d.afterMid)} (${sg(ch)})`, oldPct: null, newPct: null, changePct: ch };
}

// ── raise quality tier (item 2) ────────────────────────────────────────────────────────────────────────────────────────────
export type TierNo = 1 | 2 | 3 | 4;
export interface Quality { tier: TierNo | null; label: string; detail: string }
export const TIER_LABEL: Record<TierNo, string> = { 1: 'Broad improvement', 2: 'Operating leverage', 3: 'Revenue only', 4: 'Low quality' };
/** Pure. Tier 4 first (the Sky Gold red-flag figures: other income, new shares, a cut, profit not from operations), then Tier 1, 2, 3. null = figures not read. */
export function qualityOf(r: OppRow, f: SkyFacts | null): Quality {
  if (!f) return { tier: null, label: 'Not rated', detail: 'company figures not read' };
  const rev = [f.salesYoyQ, f.salesGrowthFy].filter(fin);
  const revG = rev.length ? Math.max(...rev) : null;
  const profG = fin(f.patYoyQ) ? f.patYoyQ : fin(f.opGrowthFy) ? f.opGrowthFy : null;
  const dM = fin(f.opmNow) && fin(f.opmYearAgo) ? f.opmNow - f.opmYearAgo : null;
  const cash = fin(f.cfoToPat) ? f.cfoToPat >= 0.7 : fin(f.fcf) ? f.fcf >= 0 : null;
  const bad: string[] = [];
  if (fin(f.otherIncomePctOfPbt) && f.otherIncomePctOfPbt > 30) bad.push(`other income is ${f.otherIncomePctOfPbt}% of profit before tax`);
  if (fin(f.shareCountChange2y) && f.shareCountChange2y > 15) bad.push(`share count up ${Math.round(f.shareCountChange2y)}% in two years (new shares, or a bonus / split)`);
  if (r.cutDate) bad.push('the company also cut guidance in this window');
  if (fin(f.patYoyQ) && f.patYoyQ >= 20 && dM != null && dM <= -3) bad.push(`profit ${sg(f.patYoyQ)} while operating margin fell ${r1(Math.abs(dM))} points — not coming from operations`);
  if (bad.length) return { tier: 4, label: TIER_LABEL[4], detail: bad.join('; ') };
  const revUp = revG != null ? revG >= 10 : null, marginOk = dM != null ? dM >= -1 : null, profitUp = profG != null ? profG >= 0 : null;
  const facts = `sales ${revG != null ? sg(revG) : 'not known'} · operating margin ${dM != null ? `${dM >= 0 ? '+' : ''}${r1(dM)} pts` : 'not known'} · profit ${profG != null ? sg(profG) : 'not known'} · cash ${cash == null ? 'not known' : cash ? 'follows profit' : 'weak'}`;
  if (revUp && marginOk && profitUp && cash) return { tier: 1, label: TIER_LABEL[1], detail: `sales up, margin steady or up, profit up, cash following — ${facts}` };
  if (revG != null && revG > 0 && profG != null && profG > revG && marginOk !== false) return { tier: 2, label: TIER_LABEL[2], detail: `profit growing faster than sales — ${facts}` };
  if (revG == null && profG == null && dM == null) return { tier: null, label: 'Not rated', detail: 'sales, margin and profit figures not read' };
  return { tier: 3, label: TIER_LABEL[3], detail: `revenue-led; profit, margin or cash does not confirm yet — ${facts}` };
}

// ── growth still needed in the rest of the guided year (item 3) ─────────────────────────────────────────────────────────────
export interface Required {
  metric?: 'sales'|'pat'; unit?:string; remaining?:number; target?:number; ytd?:number;
  targetLow?:number; targetHigh?:number; needLowPct?:number; needHighPct?:number;

  /** zzz1430: sales or profit still needed per remaining quarter ÷ the last reported quarter */ runRate?: number | null;
  computed: boolean; reason: string | null;
  needPct: number | null; pacePct: number | null; quartersDone: number | null; far: boolean; text: string;
}
const MON: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
function plabel(l: string): { m: number; y: number } | null { const x = /([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(l || ''); const m = x ? MON[x[1].toUpperCase()] : 0; return x && m ? { m, y: Number(x[2]) } : null; }
// zzz1332: any fiscal-year end (India March = 3; a US company's own month). A quarter ending E+3 / E+6 / E+9 / E months after the year
// end is quarter 1 / 2 / 3 / 4; a month past E belongs to the fiscal year that ends next calendar year.
const fyOfMonth = (m: number, y: number, E = 3) => (m > E ? y + 1 : y);
const slotOf = (m: number, E = 3): number | null => { const a = (m - E + 12) % 12; return a === 0 ? 4 : a === 3 ? 1 : a === 6 ? 2 : a === 9 ? 3 : null; };
const noReq = (reason: string): Required => ({ computed: false, reason, needPct: null, pacePct: null, quartersDone: null, far: false, text: reason });
/** Pure. The quarters of the guided year reported so far against the same quarters a year earlier, and the growth the remaining quarters
 *  must show to reach last year's total grown at the guided rate. India: FY April–March (screener.in). USA (zzz1332): the company's own
 *  fiscal year from SEC filings (lib/gu-us-quarters), sales and net income only. */
export function requiredRemaining(r: OppRow, f: SkyFacts | null): Required {
  if (!f) return noReq('company figures not read');
  const us = f.market === 'US';
  if (us && (!f.quarters || !f.years || !f.fyEndMonth)) return noReq('USA: the SEC quarters are not read yet, so the year-to-date cannot be worked out');
  if(f.market!==r.market)return noReq('Company and guidance markets differ');
  const E = f.fyEndMonth??(us?12:3);
  if (r.growthCohort === 'MULTI_YEAR_CAGR') return noReq('a multi-year plan — no single year to check');
  if(!r.growthOpen&&projectionBlocked(r))return noReq('This guidance lacks current primary confirmation.');
  if(r.growthOpen)return noReq('An open-ended target has no exact midpoint.');
  const g = statedGrowth(r);
  if (!g || g.cls === 'other') return noReq('no sales or profit growth rate guided for a year');
  const endYear=guidedYear(r.growthPeriod,r.market);
  if(!endYear||(/^CY/i.test(r.growthPeriod??'')&&E!==12))return noReq('the guided period is not one full fiscal year');
  const metric = String(r.growthMetric || '');
  const key=/^(REVENUE|REVENUE_GROWTH)$/.test(metric)?'sales':/^(PAT|NET_PROFIT)$/.test(metric)?'pat':null;
  if (!key) return noReq(`${metric} guidance needs a matching quarterly series. Sales or net profit cannot substitute.`);
  const q: PeriodSeries | null = f.quarters, y: PeriodSeries | null = f.years;
  if (!q || !y) return noReq('quarterly figures not read');
  let duplicate=false,missing=false,finished=false;
  const seen=new Set<string>();
  const cur = new Map<number, number>(), prev = new Map<number, number>();
  q.labels.forEach((l, i) => {
    const p=plabel(l); if(!p)return;
    const slot=slotOf(p.m,E); if(slot==null)return;
    const fyq=fyOfMonth(p.m,p.y,E);
    if(fyq>endYear){finished=true;return;}
    if(fyq<endYear-1)return;
    const id=fyq+':'+slot;
    if(seen.has(id))duplicate=true;
    seen.add(id);
    const v=q[key][i];
    if(!fin(v)){if(fyq===endYear)missing=true;return;}
    (fyq===endYear?cur:prev).set(slot,v);
  });
  if(duplicate)return noReq('A quarterly period appears more than once.');
  if(finished||y.labels.some(l=>{const p=plabel(l);return p&&p.m===E&&p.y>=endYear;}))
    return noReq(`FY${String(endYear).slice(2)} has already ended in the reported figures.`);
  if(missing)return noReq('a reported quarter has no matching value');
  const n = cur.size;
  const reported=f.period?plabel(f.period):null;
  if(reported){
    const reportedYear=fyOfMonth(reported.m,reported.y,E);
    if(reportedYear>endYear || (reportedYear===endYear && (slotOf(reported.m,E)??0)>n))
      return noReq('Quarterly history is behind the latest reported period.');
  }
  if (n === 0) return noReq(`no quarter of FY${String(endYear).slice(2)} reported yet — the year has not started in the figures`);
  if (n >= 4) return noReq(`all four quarters of FY${String(endYear).slice(2)} are reported`);
  let ytd = 0, pytd = 0;
  for (let s = 1; s <= n; s++) { const a = cur.get(s), b = prev.get(s); if (!fin(a) || !fin(b)) return noReq('a quarter of the guided year or of the year before is missing from the figures'); ytd += a; pytd += b; }
  const annual=y.labels.filter(l=>{const p=plabel(l);return p&&p.m===E&&p.y===endYear-1;});
  if(annual.length>1)return noReq('The prior fiscal year appears more than once.');
  const yi=annual.length===1 ? y.labels.indexOf(annual[0]) : -1;
  const priorFy = yi >= 0 ? y[key][yi] : null;
  if (!fin(priorFy) || priorFy <= 0 || pytd <= 0) return noReq("last year's full-year figure is not read, or is zero or negative");
  if (priorFy - pytd <= 0) return noReq('the quarters left in last year had no figure to compare with');
  // Delivery must be checked against the actual guidance, not the valuation scenario cap.
  const targetGrowth = g.raw;
  const target = priorFy * (1 + targetGrowth / 100);
  const need = r1(((target - ytd) / (priorFy - pytd) - 1) * 100), pace = r1((ytd / pytd - 1) * 100);
  const left = 4 - n;
  // zzz1430 — what the rest of the year asks per quarter against the quarter just reported: a company whose last quarter already does it is not
  // behind, however steep the growth looks (Eton: +159% needed in Q4, but the last quarter was already above the amount)
  const last = cur.get(n) as number, runRate = last > 0 ? Math.round(((target - ytd) / left / last) * 100) / 100 : null;
  const far = need - pace > 15 && (pace <= 0 || need >= 1.4 * pace) && !(runRate != null && runRate <= 1.1);
  const word = key === 'sales' ? 'sales' : 'net profit';
  const range=statedRange(r,g.raw);
  const endpoint=(pct:number)=>priorFy*(1+pct/100);
  const required=(pct:number)=>r1(((endpoint(pct)-ytd)/(priorFy-pytd)-1)*100);
  const bounds=range?{targetLow:endpoint(range[0]),targetHigh:endpoint(range[1]),needLowPct:required(range[0]),needHighPct:required(range[1])}:{};
  return { computed: true, reason: null, needPct: need, pacePct: pace, quartersDone: n, far, runRate,
    metric:key,unit:us?'$M':'₹ Cr',remaining:Math.max(0,target-ytd),target,ytd,...bounds,
    text: ytd>=target ? `Reported ${word} already meet the full-year ${range?'midpoint':'target'} before the remaining ${left} quarter${left===1?'':'s'}.` : `Needs ${sg(need)} in the remaining ${left} quarter${left === 1 ? '' : 's'} to reach the ${range?'midpoint of the ':''}guided ${word} (${sg(targetGrowth)} for the year); so far ${sg(pace)} over ${n} quarter${n === 1 ? '' : 's'}${far ? ' — far above the current pace' : ''}${runRate != null ? `. That is ${runRate}× the last quarter${left > 1 ? ' in each quarter left' : ''}` : ''}` };
}

// ── guidance against the street (item 5, USA only) ────────────────────────────────────────────────────────────────────────
export type StreetVerdict = 'above' | 'in line' | 'below';
export interface Street { available: boolean; reason: string | null; verdict: StreetVerdict | null; guidedPct: number | null; streetPct: number | null; diffPts: number | null; text: string }
export const STREET_BAND_PTS = 5;
export function streetView(r: OppRow, eps: ImpliedEps, f: SkyFacts | null): Street {
  const no = (reason: string): Street => ({ available: false, reason, verdict: null, guidedPct: null, streetPct: null, diffPts: null, text: reason });
  if (r.market !== 'US') return no('India: no analyst-estimate source is read, so nothing is shown');
  if (!f || !fin(f.streetEpsGrowthPct)) return no('no analyst EPS estimate for the next year');
  if (eps.pct == null) return no('no implied EPS growth to compare');
  if(eps.perYear)return no('A multi-year average cannot be compared to one year of analyst EPS.');
  const fy = parseFy(r.growthPeriod || r.raiseDetail?.period);
  if (fy.endYear == null) return no("the guided year is not known, so it cannot be matched to the street's year");
  if (f.streetEpsEndYear == null || f.streetEpsEndYear !== fy.endYear) return no(`the guided year (FY${String(fy.endYear).slice(2)}) does not match the street's next fiscal year${f.streetEpsEndYear ? ` (ends ${f.streetEpsEndYear})` : ''}`);
  const diff = r1(eps.pct - f.streetEpsGrowthPct);
  const verdict: StreetVerdict = diff >= STREET_BAND_PTS ? 'above' : diff <= -STREET_BAND_PTS ? 'below' : 'in line';
  return { available: true, reason: null, verdict, guidedPct: eps.pct, streetPct: f.streetEpsGrowthPct, diffPts: diff,
    text: `${eps.source==='eps-guidance'?'Guided EPS growth':'EPS scenario'} ${sg(eps.pct)} vs the street's ${sg(f.streetEpsGrowthPct)} for the next fiscal year — ${verdict} street (${diff >= 0 ? '+' : ''}${diff} points)${eps.approx ? '; the guided figure is a rough estimate' : ''}` };
}

// ── the score ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type OppBand = 'HIGH' | 'GOOD' | 'MIXED' | 'LOW';
export const OPP_BAND_WORDS: Record<OppBand, string> = {
  HIGH: 'most parts known and strong — the guidance changes profit a lot and the setup supports it',
  GOOD: 'a solid setup with some parts weaker or not known',
  MIXED: 'half the picture — check the weak parts before leaning on it',
  LOW: 'the guidance does not change profit much, or too little is known',
};
export const oppBandOf = (s: number): OppBand => (s >= 75 ? 'HIGH' : s >= 60 ? 'GOOD' : s >= 40 ? 'MIXED' : 'LOW');
export const OPP_WEIGHTS = { eps: 25, quality: 20, feasibility: 15, valuation: 15, duration: 10, street: 15 } as const;
export const MIN_COVERAGE = 0.5;
export interface OppPart { id: string; label: string; max: number; points: number; status: 'known' | 'unknown' | 'na'; detail: string }
export interface Opportunity {
  score: number | null; band: OppBand | null; coverage: number; parts: OppPart[]; capNote: string | null; summary: string;
  implied: ImpliedEps; quality: Quality; required: Required; duration: Duration; street: Street;
}
const epsFrac = (p: number) => (p >= 50 ? 1 : p >= 30 ? 0.85 : p >= 20 ? 0.65 : p >= 10 ? 0.4 : p >= 0 ? 0.15 : 0);
const valFrac = (u: number) => (u >= 50 ? 1 : u >= 30 ? 0.8 : u >= 15 ? 0.6 : u >= 0 ? 0.3 : 0);
const TIER_FRAC: Record<TierNo, number> = { 1: 1, 2: 0.85, 3: 0.4, 4: 0.1 };
const DUR_FRAC: Record<DurClass, number> = { long: 1, medium: 0.75, short: 0.5 };

/** Pure: the opportunity score of one focus row. `fv` = gu-fair-value's result for the same row (null while not read). */
export function opportunityScore(r: OppRow, f: SkyFacts | null, fv: FvResult | null): Opportunity {
  const implied = impliedEps(r, f);
  const quality = qualityOf(r, f);
  const required = requiredRemaining(r, f);
  const duration = durationOf(r);
  const street = streetView(r, implied, f);
  const parts: OppPart[] = [];
  const W = OPP_WEIGHTS;
  const add = (id: string, label: string, max: number, frac: number | null, detail: string, na = false) =>
    parts.push({ id, label, max, points: frac == null ? 0 : Math.round(max * frac * 10) / 10, status: na ? 'na' : frac == null ? 'unknown' : 'known', detail });

  add('eps', 'Implied EPS growth', W.eps, implied.pct == null ? null : epsFrac(implied.pct) * (implied.approx ? 0.85 : 1),
    implied.pct == null ? `not known — ${implied.reason}` : `${sg(implied.pct)}${implied.perYear ? ' a year' : ''} — ${implied.basis}${implied.approx ? ' (rough: counts at 85%)' : ''}`);
  add('quality', 'Raise quality', W.quality, quality.tier == null ? null : TIER_FRAC[quality.tier], quality.tier == null ? `not rated — ${quality.detail}` : `Tier ${quality.tier} · ${quality.label} — ${quality.detail}`);
  // feasibility: growth still needed in the rest of the year; else the guided growth against the current pace
  {
    let frac: number | null = null, detail = '';
    if (required.computed && required.needPct != null && required.pacePct != null) {
      const diff = required.needPct - required.pacePct;
      frac = required.far ? 0.2 : diff <= 5 || (required.runRate != null && required.runRate <= 1.05) ? 1 : 0.7;
      detail = required.text;
    } else {
      // Show a matched historical pace, never the fastest available
      // number. A single quarter cannot measure a multi-year CAGR.
      const gd=statedGrowth(r),multi=r.growthCohort==='MULTI_YEAR_CAGR';
      const metric=r.growthMetric??'';
      const sales=/^(REVENUE|REVENUE_GROWTH)$/.test(metric),pat=/^(PAT|NET_PROFIT)$/.test(metric);
      // An observable sales pace remains comparable even when losses make
      // an EPS growth calculation undefined. Keep the two factors independent.
      const periodOk=multi||!!guidedYear(r.growthPeriod,r.market);
      const pace=!f||f.market!==r.market||!periodOk ? null : sales ? (multi?f.salesCagr3y:f.salesYoyQ) :
        pat ? (multi?f.profitCagr3y:f.patYoyQ) : null;
      if(gd&&fin(pace)){
        const diff=gd.raw-pace;
        frac=diff<=5?1:diff<=15?0.7:0.2;
        detail=`${multi?'Trailing three-year CAGR':'Latest quarter YoY'} for ${sales?'sales':'net profit'} ${sg(pace)} versus ${r1(gd.raw)}% target. Historical comparison only. ${required.reason}`;
      }else detail=`not known — ${required.reason || 'no comparable historical pace'}`;
    }
    add('feasibility', 'Requirement feasibility', W.feasibility, frac, detail);
  }
  // valuation: fair value upside, only when the estimate is not flagged "check"
  {
    const ok = !!fv && fv.ok && !!fv.base;
    if (ok && fv!.checks.length === 0) add('valuation', 'Valuation upside', W.valuation, valFrac(fv!.base!.upsidePct), `fair value ${sg(fv!.base!.upsidePct)} against the price (points stop growing at +50%)`);
    else add('valuation', 'Valuation upside', W.valuation, null, ok ? `fair value ${sg(fv!.base!.upsidePct)} is flagged "check" (${fv!.checks[0]}) — not counted` : `no fair value — ${fv?.reason || 'not read'}`);
  }
  add('duration', 'Duration', W.duration, duration.cls ? DUR_FRAC[duration.cls] : null, duration.known ? `${duration.label} — ${duration.note}` : duration.note);
  if (r.market === 'US') add('street', 'Guidance vs street', W.street, street.available ? (street.verdict === 'above' ? 1 : street.verdict === 'in line' ? 0.5 : 0) * (implied.approx ? 0.6 : 1) : null,
    street.available ? `${street.text}${implied.approx ? ' (rough: counts at 60%)' : ''}` : `not compared — ${street.reason}`);
  else add('street', 'Guidance vs street', 0, null, street.text, true);

  const live = parts.filter((p) => p.status !== 'na');
  const maxAll = live.reduce((s, p) => s + p.max, 0);
  const maxKnown = live.filter((p) => p.status === 'known').reduce((s, p) => s + p.max, 0);
  const got = live.reduce((s, p) => s + p.points, 0);
  const coverage = maxAll > 0 ? maxKnown / maxAll : 0;
  const knownN = live.filter((p) => p.status === 'known').length;
  const summary = `${knownN} of ${live.length} parts known${r.market === 'IN' ? ' (no street data for India)' : ''}`;
  const base = { parts, coverage: Math.round(coverage * 100) / 100, summary, implied, quality, required, duration, street };
  if (coverage < MIN_COVERAGE) return { score: null, band: null, capNote: `only ${Math.round(coverage * 100)}% of the parts have data`, ...base };
  let score = Math.round((got / maxAll) * 100);
  let cap = coverage >= 1 ? 100 : coverage >= 0.8 ? 89 : coverage >= 0.65 ? 74 : 59;
  let capNote: string | null = cap < 100 ? `${Math.round(coverage * 100)}% of the parts known — held at ${cap} or below` : null;
  if (quality.tier === 4 && cap > 59) { cap = 59; capNote = 'low-quality raise (profit not from operations, other income or new shares) — held at 59 or below'; }
  const strong = live.filter((p) => p.status === 'known' && p.points >= 0.7 * p.max).length;
  const eps = parts.find((p) => p.id === 'eps')!;
  if (cap > 74 && (strong < 3 || eps.status !== 'known' || eps.points < 0.65 * eps.max)) { cap = 74; capNote = 'a top band needs implied EPS growth of 20%+ and at least 3 strong parts — held at 74 or below'; }
  score = Math.max(0, Math.min(cap, score));
  return { score, band: oppBandOf(score), capNote, ...base };
}

/** Compact words for the "Implied EPS" column. */
export function impliedCell(o: Opportunity): { main: string; sub: string | null } {
  const e = o.implied;
  if (e.pct == null) return { main: '—', sub: null };
  const source=e.source==='sales-scenario'?'Flat margin':e.source==='operating-scenario'?'Operating proxy':e.source==='profit-scenario'?'Flat shares':e.source==='eps-guidance'?'EPS growth':null;
  const rate=fin(e.low)&&fin(e.high)&&e.low<e.high?`${e.low>=0?'+':''}${e.low}–${e.high}%`:sg(e.pct);
  return { main: `${e.approx || (e.source && e.source!=='eps-guidance') ? '~' : ''}${rate}${e.perYear ? ' /yr' : ''}`, sub: e.incremental?.changePct != null ? `vs old guide ${sg(e.incremental.changePct)}${e.incremental.oldPct != null ? ' pts' : ''}` : source };
}

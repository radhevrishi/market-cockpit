// zzz1332 — USA guidance delivery, year to date. Turns a company's SEC company-facts file into the same quarterly / yearly table
// India reads from screener.in (PeriodSeries: labels 'Mon YYYY', oldest first), plus the month its fiscal year ends, so
// lib/gu-opportunity requiredRemaining can work out "needs X% in the remaining quarters" for US companies too.
// Revenue and net income only: EBITDA is not a filed SEC figure, so EBITDA guidance stays "cannot be checked". Values in $ million.
// Quarter 4 is worked out as the full year minus nine months (lib/screener/fcf-ttm quartersFromFacts). Pure — no network.
import { quartersFromFacts, type SecFact, type CfQuarter } from '@/lib/screener/fcf-ttm';
import type { PeriodSeries } from '@/lib/gu-skygold-facts';

export const US_DELIVERY_VERSION = 1;
const REV_TAGS = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet', 'RevenuesNetOfInterestExpense'];
const NI_TAGS = ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'];
const FORMS = /^(10-Q|10-K|10-KT|10-QT)(\/A)?$/;
const DAY = 86_400_000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface UsDeliverySeries { v: number; quarters: PeriodSeries; years: PeriodSeries; fyEndMonth: number }

function factsOf(f: any, tag: string): SecFact[] {
  const arr: any[] = f?.facts?.['us-gaap']?.[tag]?.units?.USD || [];
  return arr.filter((x) => typeof x?.val === 'number' && Number.isFinite(x.val) && typeof x?.end === 'string' && (!x.form || FORMS.test(x.form)))
    .map((x) => ({ start: x.start, end: x.end, val: x.val, filed: x.filed, form: x.form, fy: x.fy, fp: x.fp }));
}
/** A period end as the calendar month it stands for: 52/53-week years end in the first days of the next month (Jan 3 = December). */
export function monthOfEnd(iso: string): { m: number; y: number } {
  const d = new Date(Date.parse(iso) - 7 * DAY);
  return { m: d.getUTCMonth() + 1, y: d.getUTCFullYear() };
}
const label = (iso: string) => { const { m, y } = monthOfEnd(iso); return `${MON[m - 1]} ${y}`; };
const days = (s?: string, e?: string) => (s && e ? (Date.parse(e) - Date.parse(s)) / DAY : NaN);

/** The tag whose newest quarter is the newest of all (companies switch revenue tags over time). */
function bestQuarters(f: any, tags: string[]): CfQuarter[] {
  let best: CfQuarter[] = [];
  for (const t of tags) {
    const q = quartersFromFacts(factsOf(f, t));
    if (q.length && (!best.length || q[q.length - 1].e > best[best.length - 1].e || (q[q.length - 1].e === best[best.length - 1].e && q.length > best.length))) best = q;
  }
  return best;
}
/** Full fiscal years (350–380 days) of the first tag that has the newest year; the latest filing wins for each year end. */
function bestYears(f: any, tags: string[]): Map<string, number> {
  let best = new Map<string, number>(), bestEnd = '';
  for (const t of tags) {
    const m = new Map<string, { v: number; filed: string }>();
    for (const x of factsOf(f, t)) {
      const d = days(x.start, x.end); if (!(d >= 350 && d <= 380)) continue;
      const cur = m.get(x.end); if (!cur || String(x.filed || '') > cur.filed) m.set(x.end, { v: x.val, filed: String(x.filed || '') });
    }
    const ends = Array.from(m.keys()).sort(); const last = ends[ends.length - 1] || '';
    if (last > bestEnd || (last === bestEnd && m.size > best.size)) { bestEnd = last; best = new Map(Array.from(m, ([e, v]) => [e, v.v])); }
  }
  return best;
}

/** Pure: SEC company facts → quarterly and yearly revenue / net income ($M) with 'Mon YYYY' labels, and the fiscal-year-end month.
 *  Null when the company files no full year or no quarters (a 20-F filer, a new listing). */
export function usDeliverySeries(facts: any): UsDeliverySeries | null {
  const revQ = bestQuarters(facts, REV_TAGS), niQ = bestQuarters(facts, NI_TAGS);
  const revY = bestYears(facts, REV_TAGS), niY = bestYears(facts, NI_TAGS);
  const yEnds = Array.from(new Set([...revY.keys()])).sort();
  if (!yEnds.length || !revQ.length) return null;
  const fyEndMonth = monthOfEnd(yEnds[yEnds.length - 1]).m;
  const M = (v: number | undefined) => (v == null ? null : Math.round(v / 1e4) / 100);
  // one row per labelled quarter; the newest 12
  const qMap = new Map<string, { e: string; rev?: number; ni?: number }>();
  for (const q of revQ) { const k = label(q.e); qMap.set(k, { ...(qMap.get(k) || { e: q.e }), e: q.e, rev: q.v }); }
  for (const q of niQ) { const k = label(q.e); const cur = qMap.get(k); if (cur) cur.ni = q.v; }
  const qs = Array.from(qMap.entries()).sort((a, b) => Date.parse(a[1].e) - Date.parse(b[1].e)).slice(-12);
  const ys = yEnds.slice(-5);
  const niYByLabel = new Map(Array.from(niY, ([e, v]) => [label(e), v]));
  return {
    v: US_DELIVERY_VERSION, fyEndMonth,
    quarters: { labels: qs.map(([k]) => k), sales: qs.map(([, x]) => M(x.rev)), op: qs.map(() => null), pat: qs.map(([, x]) => M(x.ni)) },
    years: { labels: ys.map(label), sales: ys.map((e) => M(revY.get(e))), op: ys.map(() => null), pat: ys.map((e) => M(niYByLabel.get(label(e)))) },
  };
}

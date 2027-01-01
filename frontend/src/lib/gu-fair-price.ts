// zzz1430 — the fair value the page shows. First choice: comparable companies (lib/gu-peer-value), the estimate that did better in the test.
// The older estimate from fixed multiples stays as the second opinion, with its base year corrected; it leads only when no comparison exists. Pure.
import { fairValue, fvGrowthOf, projectionBlocked, type FvResult } from './gu-fair-value';
import { guidedYear, valuationFacts } from './gu-guide-growth';
import type { FocusRow } from './gu-focus';
import type { SkyFacts } from './gu-skygold-facts';

const r2 = (v: number) => Math.round(v * 100) / 100;
export function fairPrice(r: FocusRow, f: SkyFacts | null): FvResult {
  const period=r.growthPeriod || r.raiseDetail?.period;
  const multi=r.growthCohort==='MULTI_YEAR_CAGR';
  const base=valuationFacts(r,f);
  const mismatch=!!period&&!multi&&(!guidedYear(period,r.market)||(!!f?.years && base===f));
  const g=mismatch ? null : fvGrowthOf(r);
  const old=fairValue(g?base:f, g, r.company), p = f?.peer ?? null, price = f?.price ?? null;
  old.priceDate=f?.priceDate??null; old.priceSource=f?.priceSource;
  if(mismatch || projectionBlocked(r))old.inputs.push('No verified comparable annual target. The model excludes this guidance.');
  if (!p || price == null || !Number.isFinite(price) || price <= 0 ||
      ![p.lowPct,p.gapPct,p.highPct,p.r2,p.n].every(Number.isFinite) || p.n<=0 ||
      p.lowPct<=-100 || p.lowPct>p.gapPct || p.gapPct>p.highPct) return old;
  const at = (pct: number) => ({ fair: r2(price * (1 + pct / 100)), upsidePct: pct }), second = old.ok && old.base ? old.base.upsidePct : null;
  const checks: string[] = [];
  if (second != null && Math.sign(second) !== Math.sign(p.gapPct) && Math.abs(second - p.gapPct) > 50) checks.push(`the second method points the other way (${second >= 0 ? '+' : ''}${Math.round(second)}%)`);
  if (p.gapPct > 150) checks.push('very far below its peers: often a reason the figures do not show (debt, a lawsuit, a shrinking product)');
  if ((f?.debtToEquity ?? 0) > 2) checks.push(`debt is ${f!.debtToEquity! >= 99 ? 'more than its assets cover' : `${f!.debtToEquity}× equity`}: part of the discount is debt`);
  return { ...old, ok: true, reason: null, price, base: at(p.gapPct), bear: at(p.lowPct), bull: at(p.highPct), checks, basis: 'peers', second, methods: [], growth: null,
    inputs: [p.line, `Compared with ${p.n.toLocaleString('en-US')} small and mid caps; the model explains ${Math.round(p.r2 * 100)}% of the variation in log price-to-sales multiples. The range spans one typical model error.`,
      second != null ? `Second method (fixed sector multiples${base!==f && g ? ' on the year before the guided one' : ''}): ${second >= 0 ? '+' : ''}${Math.round(second)}%.` : `Second method: no number (${old.reason}).`] };
}

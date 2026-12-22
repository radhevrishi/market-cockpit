// zzz1430 — the fair value the page shows. First choice: comparable companies (lib/gu-peer-value), the estimate that did better in the test.
// The older estimate from fixed multiples stays as the second opinion, with its base year corrected; it leads only when no comparison exists. Pure.
import { fairValue, fvGrowthOf, type FvResult } from './gu-fair-value';
import { valuationFacts } from './gu-guide-growth';
import type { FocusRow } from './gu-focus';
import type { SkyFacts } from './gu-skygold-facts';

const r2 = (v: number) => Math.round(v * 100) / 100;
export function fairPrice(r: FocusRow, f: SkyFacts | null): FvResult {
  const old = fairValue(valuationFacts(r, f), fvGrowthOf(r), r.company), p = f?.peer ?? null, price = f?.price ?? null;
  if (!p || price == null || price <= 0) return old;
  const at = (pct: number) => ({ fair: r2(price * (1 + pct / 100)), upsidePct: pct }), second = old.ok && old.base ? old.base.upsidePct : null;
  const checks: string[] = [];
  if (second != null && Math.sign(second) !== Math.sign(p.gapPct) && Math.abs(second - p.gapPct) > 50) checks.push(`the second method points the other way (${second >= 0 ? '+' : ''}${Math.round(second)}%)`);
  if (p.gapPct > 150) checks.push('very far below its peers: often a reason the figures do not show (debt, a lawsuit, a shrinking product)');
  if ((f?.debtToEquity ?? 0) > 2) checks.push(`debt is ${f!.debtToEquity! >= 99 ? 'more than its assets cover' : `${f!.debtToEquity}× equity`}: part of the discount is debt`);
  return { ...old, ok: true, reason: null, price, base: at(p.gapPct), bear: at(p.lowPct), bull: at(p.highPct), checks, basis: 'peers', second,
    inputs: [p.line, `Compared with ${p.n.toLocaleString('en-US')} small and mid caps; the line explains ${Math.round(p.r2 * 100)}% of the differences in price. Range = one typical error.`,
      second != null ? `Second method (fixed sector multiples${f?.years ? ' on the year before the guided one' : ''}): ${second >= 0 ? '+' : ''}${Math.round(second)}%.` : `Second method: no number (${old.reason}).`] };
}

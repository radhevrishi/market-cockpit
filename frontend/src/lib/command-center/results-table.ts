// ═══════════════════════════════════════════════════════════════════════════
// zzz1335 — RESULTS TABLE for Command Center (the owner's screenshot: Cupid Limited).
// Per quarter or per year: Sales, EBITDA, EBITDA %, PAT, EPS with YoY / QoQ, and the valuation at
// each period end: P/E, P/S, P/B, EV/EBITDA. Pure — the server gathers the inputs.
//
// Valuation at a past period end: market value then = market value now × (price then ÷ price now),
// with split-adjusted prices (India: also adjusted for unadjusted demergers, lib/exit-rule
// adjustIndiaGaps). Reported EPS is NOT split-adjusted, so a P/E from price ÷ EPS would jump at a
// split; market value ÷ profit does not. Ignores share issues since (said on the page).
//   P/E      = market value ÷ profit of the last 4 quarters (quarterly) or the year (yearly)
//   P/S      = market value ÷ sales of the same span
//   P/B      = market value ÷ shareholders' equity at the latest balance sheet on or before the period end
//   EV/EBITDA= (market value + debt − cash) ÷ EBITDA of the same span
// A loss or a missing figure gives no ratio (never a negative P/E).
// ═══════════════════════════════════════════════════════════════════════════

export interface PeriodIn { end: string; label: string; sales: number | null; ebitda: number | null; pat: number | null; eps: number | null }
export interface BalanceIn { end: string; equity: number | null; debt: number | null; cash: number | null }
export type Kind = 'Q' | 'Y';

export interface ResultRow {
  end: string; label: string;
  sales: number | null; salesYoY: number | null; salesQoQ: number | null;
  ebitda: number | null; ebitdaYoY: number | null; ebitdaQoQ: number | null; ebitdaM: number | null;
  pat: number | null; patYoY: number | null; patQoQ: number | null;
  eps: number | null; epsYoY: number | null; epsQoQ: number | null;
  pe: number | null; ps: number | null; pb: number | null; evEbitda: number | null;
  price: number | null;
}

const DAY = 86_400_000;
const dt = (s: string) => Date.parse(`${s}T00:00:00Z`);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Growth in %; none when the earlier figure is zero or negative (a loss → profit swing is not a %). */
export function growth(now: number | null, before: number | null): number | null {
  if (!fin(now) || !fin(before) || before <= 0) return null;
  return r1((now / before - 1) * 100);
}

function nearest<T extends { end: string }>(list: T[], target: number, tolDays: number): T | null {
  let best: T | null = null, bd = Infinity;
  for (const x of list) { const d = Math.abs(dt(x.end) - target); if (d <= tolDays * DAY && d < bd) { bd = d; best = x; } }
  return best;
}

function ratio(num: number | null, den: number | null): number | null {
  if (!fin(num) || !fin(den) || den <= 0 || num <= 0) return null;
  const v = num / den;
  return v > 5000 ? null : r1(v);
}

export function buildResults(periodsIn: PeriodIn[], kind: Kind, balances: BalanceIn[], priceAt: (end: string) => number | null,
  priceNow: number | null, mcapNow: number | null): ResultRow[] {
  const ps = [...periodsIn].filter((p) => fin(dt(p.end))).sort((a, b) => a.end.localeCompare(b.end));
  const bal = [...balances].sort((a, b) => a.end.localeCompare(b.end));
  const yoyGap = kind === 'Q' ? 365 : 365, tol = kind === 'Q' ? 25 : 40;
  return ps.map((p, i) => {
    const t = dt(p.end);
    const ya = nearest(ps.slice(0, i), t - yoyGap * DAY, tol);
    const qa = kind === 'Q' ? nearest(ps.slice(0, i), t - 91 * DAY, 25) : null;
    // the span the ratios use: the last 4 quarters, all present and back to back
    let span: PeriodIn[] | null = null;
    if (kind === 'Y') span = [p];
    else if (i >= 3) {
      const four = ps.slice(i - 3, i + 1);
      const ok = four.every((x, k) => k === 0 || Math.abs(dt(x.end) - dt(four[k - 1].end) - 91 * DAY) <= 25 * DAY);
      span = ok ? four : null;
    }
    const sum = (k: 'sales' | 'ebitda' | 'pat') => (span && span.every((x) => fin(x[k])) ? span.reduce((a, x) => a + (x[k] as number), 0) : null);
    const sSales = sum('sales'), sEbitda = sum('ebitda'), sPat = sum('pat');
    const px = priceAt(p.end);
    const mcap = fin(px) && fin(priceNow) && priceNow > 0 && fin(mcapNow) ? mcapNow * (px / priceNow) : null;
    const b = [...bal].reverse().find((x) => dt(x.end) <= t + 10 * DAY) ?? null;
    const ev = fin(mcap) && b && fin(b.debt) && fin(b.cash) ? mcap + b.debt - b.cash : fin(mcap) && b && fin(b.debt) ? mcap + b.debt : null;
    return {
      end: p.end, label: p.label,
      sales: p.sales, salesYoY: growth(p.sales, ya?.sales ?? null), salesQoQ: qa ? growth(p.sales, qa.sales) : null,
      ebitda: p.ebitda, ebitdaYoY: growth(p.ebitda, ya?.ebitda ?? null), ebitdaQoQ: qa ? growth(p.ebitda, qa.ebitda) : null,
      ebitdaM: fin(p.ebitda) && fin(p.sales) && p.sales > 0 ? r1((p.ebitda / p.sales) * 100) : null,
      pat: p.pat, patYoY: growth(p.pat, ya?.pat ?? null), patQoQ: qa ? growth(p.pat, qa.pat) : null,
      eps: p.eps, epsYoY: growth(p.eps, ya?.eps ?? null), epsQoQ: qa ? growth(p.eps, qa.eps) : null,
      pe: ratio(mcap, sPat), ps: ratio(mcap, sSales), pb: ratio(mcap, b?.equity ?? null), evEbitda: ratio(ev, sEbitda),
      price: fin(px) ? px : null,
    };
  }).reverse();   // newest first, as on the screenshot
}

/** "Mar 2026" → "Mar-26" (quarter label) / "FY26" style for years with a March end. */
export function shortLabel(end: string, kind: Kind, fyEndMonth: number | null): string {
  const d = new Date(`${end}T00:00:00Z`);
  const mon = d.toLocaleString('en', { month: 'short', timeZone: 'UTC' });
  const yy = String(d.getUTCFullYear()).slice(2);
  if (kind === 'Q') return `${mon}-${yy}`;
  return fyEndMonth === 12 ? `FY${d.getUTCFullYear()}` : `FY${yy} (${mon})`;
}

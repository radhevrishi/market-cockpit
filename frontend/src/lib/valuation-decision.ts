// ═══════════════════════════════════════════════════════════════════════════
// zzz1331 — VALUATION DECISION MATHS. Pure (no window, no fetch).
//
// The calculators answer "what could it be worth?". These answer "is it worth paying today's price?":
//   1. scenarioExpectedValue — bear / base / bull price with probabilities → probability-weighted value, expected
//      return and CAGR, chance of a loss, reward : risk and a plain verdict.
//   2. maxEntryPrice — target price in N years + the yearly return you want → the most you can pay today.
//   3. sensitivityGrid — growth × exit multiple → price and CAGR, for a P/E, P/S or EV/EBITDA driver.
//   4. footballField — several methods' bear / base / bull ranges → one blended value and how much the methods agree.
//
// Verdict words are plain ("Attractive / Fair / Stretched / Avoid"): this is maths on the user's own inputs, not advice.
// ═══════════════════════════════════════════════════════════════════════════

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Yearly compound rate that turns `from` into `to` over `years`. null when not defined (non-positive values, 0 years). */
export function cagrPct(from: number, to: number, years: number): number | null {
  if (!fin(from) || !fin(to) || from <= 0 || years <= 0) return null;
  if (to <= 0) return -100;
  return (Math.pow(to / from, 1 / years) - 1) * 100;
}

// ─── 1. Scenarios & expected value ───────────────────────────────────────
export interface Scenario { label: string; price: number; prob: number }
export type DecisionVerdict = 'ATTRACTIVE' | 'FAIR' | 'STRETCHED' | 'AVOID' | 'INCOMPLETE';

export interface ScenarioResult {
  /** sum of the probabilities as typed (percent); the maths always uses them rescaled to 100 */
  probTypedPct: number;
  probRescaled: boolean;
  rows: Array<Scenario & { probUsed: number; returnPct: number; cagrPct: number | null }>;
  expectedPrice: number;
  expectedReturnPct: number;
  expectedCagrPct: number | null;
  /** chance (0–100) that the price ends below today's */
  lossChancePct: number;
  /** worst scenario's return (negative = loss) */
  worstReturnPct: number;
  /** probability-weighted gain ÷ probability-weighted loss; null when no scenario loses money */
  rewardRisk: number | null;
  verdict: DecisionVerdict;
  why: string;
}

/**
 * Probability-weighted value of a set of scenarios. Probabilities are percentages; if they do not add up to 100 they
 * are rescaled (and `probRescaled` says so) so a typo never silently inflates the answer.
 * Reward : risk = Σ p·gain over winning scenarios ÷ Σ p·loss over losing ones (a downside-aware ratio, not bull ÷ bear).
 */
export function scenarioExpectedValue(scenarios: Scenario[], cmp: number, years: number, hurdlePct = 15): ScenarioResult {
  const valid = scenarios.filter((s) => fin(s.price) && s.price >= 0 && fin(s.prob) && s.prob > 0);
  const probTypedPct = valid.reduce((a, s) => a + s.prob, 0);
  const empty: ScenarioResult = {
    probTypedPct, probRescaled: false, rows: [], expectedPrice: NaN, expectedReturnPct: NaN, expectedCagrPct: null,
    lossChancePct: NaN, worstReturnPct: NaN, rewardRisk: null, verdict: 'INCOMPLETE', why: 'Enter today\'s price and at least one scenario with a price and a probability.',
  };
  if (!fin(cmp) || cmp <= 0 || valid.length === 0 || probTypedPct <= 0) return empty;
  if (!fin(years) || years <= 0) return { ...empty, why: 'Use a positive time to the target.' };
  const yrs = years;
  const rows = valid.map((s) => {
    const probUsed = (s.prob / probTypedPct) * 100;
    const returnPct = (s.price / cmp - 1) * 100;
    return { ...s, probUsed, returnPct, cagrPct: cagrPct(cmp, s.price, yrs) };
  });
  const expectedPrice = rows.reduce((a, r) => a + (r.probUsed / 100) * r.price, 0);
  const expectedReturnPct = (expectedPrice / cmp - 1) * 100;
  const expectedCagrPct = cagrPct(cmp, expectedPrice, yrs);
  const lossChancePct = rows.filter((r) => r.price < cmp).reduce((a, r) => a + r.probUsed, 0);
  const worstReturnPct = Math.min(...rows.map((r) => r.returnPct));
  const gain = rows.filter((r) => r.returnPct > 0).reduce((a, r) => a + (r.probUsed / 100) * r.returnPct, 0);
  const loss = rows.filter((r) => r.returnPct < 0).reduce((a, r) => a + (r.probUsed / 100) * -r.returnPct, 0);
  const rewardRisk = loss > 0 ? gain / loss : null;
  const rr = rewardRisk ?? Infinity;
  const ec = expectedCagrPct ?? -100;
  let verdict: DecisionVerdict;
  let why: string;
  if (ec >= hurdlePct && rr >= 2 && worstReturnPct > -40) {
    verdict = 'ATTRACTIVE'; why = `Expected ${ec.toFixed(1)}%/yr beats your ${hurdlePct}% hurdle and the upside is ${rr === Infinity ? 'not offset by any losing case' : `${rr.toFixed(1)}× the downside`}.`;
  } else if (ec >= hurdlePct * 0.6 && rr >= 1) {
    verdict = 'FAIR'; why = `Expected ${ec.toFixed(1)}%/yr is positive but ${ec < hurdlePct ? `below your ${hurdlePct}% hurdle` : `the downside is large (worst case ${worstReturnPct.toFixed(0)}%)`}. A lower entry improves it.`;
  } else if (expectedReturnPct > 0) {
    verdict = 'STRETCHED'; why = `Only ${ec.toFixed(1)}%/yr expected${rewardRisk != null ? ` and ${rr.toFixed(1)}× reward for each unit of risk` : ''} — the price already assumes most of the good case.`;
  } else {
    verdict = 'AVOID'; why = `The probability-weighted value (${expectedPrice.toFixed(0)}) is below today's price.`;
  }
  return { probTypedPct, probRescaled: Math.abs(probTypedPct - 100) > 0.5, rows, expectedPrice, expectedReturnPct, expectedCagrPct, lossChancePct, worstReturnPct, rewardRisk, verdict, why };
}

// ─── 2. Entry price for a target return ──────────────────────────────────
export interface EntryInput { targetPrice: number; years: number; hurdlePct: number; dividendPerYear?: number; cmp?: number }
export interface EntryResult {
  maxEntry: number;
  /** (maxEntry − cmp) ÷ maxEntry: positive = today's price is below the most you should pay */
  marginOfSafetyPct: number | null;
  /** the yearly return if bought at today's price (dividends added at the end, not reinvested — conservative) */
  cagrAtCmpPct: number | null;
  /** price levels for a few common hurdles, so the table shows how demanding each one is */
  ladder: Array<{ hurdlePct: number; maxEntry: number }>;
}

/** Present value of the target price (and of the yearly dividends) at the hurdle rate. */
export function maxEntryPrice(inp: EntryInput): EntryResult | null {
  const { targetPrice, years, hurdlePct } = inp;
  if (!fin(targetPrice) || targetPrice <= 0 || !fin(years) || years <= 0 || !fin(hurdlePct) || hurdlePct <= -100) return null;
  const div = fin(inp.dividendPerYear) && inp.dividendPerYear! > 0 ? inp.dividendPerYear! : 0;
  const pv = (h: number) => {
    const r = h / 100;
    let v = targetPrice / Math.pow(1 + r, years);
    // dividends paid at the end of each whole year; a part year at the end pays nothing
    for (let t = 1; t <= Math.floor(years); t++) v += div / Math.pow(1 + r, t);
    return v;
  };
  const maxEntry = pv(hurdlePct);
  const cmp = fin(inp.cmp) && inp.cmp! > 0 ? inp.cmp! : null;
  const ladder = [10, 12, 15, 18, 20, 25, 30].map((h) => ({ hurdlePct: h, maxEntry: pv(h) }));
  return {
    maxEntry,
    marginOfSafetyPct: cmp ? ((maxEntry - cmp) / maxEntry) * 100 : null,
    cagrAtCmpPct: cmp ? irrPct(cmp, targetPrice, years, div) : null,
    ladder,
  };
}

/** Yearly return (IRR, %) of paying `price` today for `div` at the end of each whole year and `target` after `years`. */
export function irrPct(price: number, target: number, years: number, div = 0): number | null {
  if (!(price > 0) || !(years > 0) || !(target >= 0)) return null;
  const pv = (r: number) => { let v = target / Math.pow(1 + r, years); for (let t = 1; t <= Math.floor(years); t++) v += div / Math.pow(1 + r, t); return v; };
  let lo = -0.99, hi = 10;
  if (pv(lo) < price) return -99;
  if (pv(hi) > price) return 1000;
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (pv(mid) > price) lo = mid; else hi = mid; }
  return ((lo + hi) / 2) * 100;
}

// ─── 3. Sensitivity grid ─────────────────────────────────────────────────
export interface GridInput {
  /** today's driver: PAT (P/E), revenue (P/S) or EBITDA (EV/EBITDA), ₹ Cr */
  driverNowCr: number;
  years: number;
  sharesCr: number;
  cmp: number;
  /** subtracted from the value for an EV multiple only (EV − net debt = equity) */
  netDebtCr?: number;
  isEv?: boolean;
  growthsPct: number[];
  multiples: number[];
}
export interface GridCell { growthPct: number; multiple: number; price: number; cagrPct: number | null; upsidePct: number }
export interface GridResult { cells: GridCell[][]; /** the cell nearest today's price: the growth × exit multiple at which you only get your money back (break-even) */ implied: { growthPct: number; multiple: number } | null }

export function sensitivityGrid(inp: GridInput): GridResult | null {
  const { driverNowCr, years, sharesCr, cmp } = inp;
  if (![driverNowCr, years, sharesCr, cmp].every(fin) || driverNowCr <= 0 || years <= 0 || sharesCr <= 0 || cmp <= 0) return null;
  const nd = inp.isEv && fin(inp.netDebtCr) ? inp.netDebtCr! : 0;
  let best: { d: number; growthPct: number; multiple: number } | null = null;
  const cells = inp.growthsPct.map((g) => inp.multiples.map((m) => {
    const driverN = driverNowCr * Math.pow(1 + g / 100, years);
    const equity = driverN * m - nd;
    const price = Math.max(0, equity / sharesCr);
    const d = Math.abs(price - cmp) / cmp;
    if (!best || d < best.d) best = { d, growthPct: g, multiple: m };
    return { growthPct: g, multiple: m, price, cagrPct: cagrPct(cmp, price, years), upsidePct: (price / cmp - 1) * 100 };
  }));
  const b = best as { d: number; growthPct: number; multiple: number } | null;
  return { cells, implied: b && b.d <= 0.15 ? { growthPct: b.growthPct, multiple: b.multiple } : null };
}

/** Five steps either side of a centre value, rounded, no duplicates, no negatives for multiples. */
export function axisAround(centre: number, step: number, n = 2, floor = -Infinity): number[] {
  const out: number[] = [];
  for (let i = -n; i <= n; i++) {
    const v = Math.round((centre + i * step) * 10) / 10;
    if (v >= floor && !out.includes(v)) out.push(v);
  }
  return out;
}

// ─── 4. Football field ───────────────────────────────────────────────────
export interface FieldRow { method: string; bear: number; base: number; bull: number; weight?: number; source?: string }
export interface FieldResult {
  rows: Array<FieldRow & { weightUsed: number }>;
  low: number; high: number;
  /** weighted mean of the base values */
  blended: number;
  /** median of the base values — robust to one wild method */
  medianBase: number;
  /** (highest base − lowest base) ÷ blended, % */
  spreadPct: number;
  agreement: 'HIGH' | 'MEDIUM' | 'LOW' | 'SINGLE';
  upsidePct: number | null;
  /** how many methods put base value above today's price */
  aboveCmp: number;
}

export function footballField(rows: FieldRow[], cmp?: number): FieldResult | null {
  const ok = rows
    .filter((r) => [r.bear, r.base, r.bull].every(fin) && r.base > 0)
    .map((r) => {
      const [bear, base, bull] = [r.bear, r.base, r.bull].sort((a, b) => a - b);   // a mis-ordered row is repaired, not dropped
      return { ...r, bear, base, bull, weightUsed: fin(r.weight) && r.weight! >= 0 ? r.weight! : 1 };
    });
  if (!ok.length) return null;
  const wSum = ok.reduce((a, r) => a + r.weightUsed, 0);
  const blended = wSum > 0 ? ok.reduce((a, r) => a + r.base * r.weightUsed, 0) / wSum : ok.reduce((a, r) => a + r.base, 0) / ok.length;
  const bases = ok.map((r) => r.base).sort((a, b) => a - b);
  const mid = Math.floor(bases.length / 2);
  const medianBase = bases.length % 2 ? bases[mid] : (bases[mid - 1] + bases[mid]) / 2;
  const spreadPct = blended > 0 ? ((bases[bases.length - 1] - bases[0]) / blended) * 100 : 0;
  const agreement = ok.length === 1 ? 'SINGLE' : spreadPct <= 20 ? 'HIGH' : spreadPct <= 45 ? 'MEDIUM' : 'LOW';
  const c = fin(cmp) && cmp! > 0 ? cmp! : null;
  return {
    rows: ok,
    low: Math.min(...ok.map((r) => r.bear)),
    high: Math.max(...ok.map((r) => r.bull)),
    blended, medianBase, spreadPct, agreement,
    upsidePct: c ? (blended / c - 1) * 100 : null,
    aboveCmp: c ? ok.filter((r) => r.base > c).length : 0,
  };
}

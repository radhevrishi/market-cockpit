// ═══════════════════════════════════════════════════════════════════════════
// VALUATION CALCULATORS (PATCH 0628)
//
// Pure-function institutional valuation helpers. Three calculator families:
//   1. P/S target           — best for growth / SaaS / capex-heavy
//   2. P/E target            — best for FMCG, quality compounders
//   3. EV/EBITDA target     — best for cyclicals, industrials, leveraged
//
// Each takes management guidance + a multiple range and returns market cap
// projection + implied upside annualized over the horizon. Bear / base /
// bull cases derive from a multiple band.
//
// All values in INR Crore unless noted. The /valuations page consumes these.
// ═══════════════════════════════════════════════════════════════════════════

export interface ValuationInput {
  ticker?: string;
  company?: string;
  currentMarketCapCr: number;
  horizonMonths: number; // typically 12, 18, 24
  // PATCH 0631 — auto-populated from /api/market/quotes when ticker is entered.
  // If present we also compute target stock price + upside in price space.
  currentPrice?: number;       // in rupees (or dollars for US)
  sharesOutstandingCr?: number; // in crores; derived as currentMarketCapCr / currentPrice when not provided
  currency?: '₹' | '$';        // display only
}

export interface PSInput extends ValuationInput {
  forwardRevenueCr: number;  // FY27 / FY28 guidance revenue
  bearPS: number;            // e.g. 8
  basePS: number;            // 5-year median, e.g. 11.4
  bullPS: number;            // e.g. 15
}

export interface PEInput extends ValuationInput {
  forwardPATCr: number;      // FY27 PAT
  bearPE: number;            // e.g. 20
  basePE: number;            // 3yr median, e.g. 25
  bullPE: number;            // e.g. 30
}

export interface EvEbitdaInput extends ValuationInput {
  forwardEBITDACr: number;
  bearMultiple: number;
  baseMultiple: number;
  bullMultiple: number;
  netDebtCr?: number;        // subtract from EV to get equity value
}

export interface CalculatorCase {
  label: 'BEAR' | 'BASE' | 'BULL';
  marketCapCr: number;
  upsidePct: number;
  annualizedPct: number;
  color: string;
  // PATCH 0631 — when input.currentPrice is supplied, populate target stock price.
  currentPrice?: number;
  targetPrice?: number;
  currency?: '₹' | '$';
}

export interface CalculatorResult {
  error?: string;
  ticker?: string;
  company?: string;
  cases: CalculatorCase[];
  baseSummary: string;       // one-liner
  inputs: any;
}

const annualize = (totalPct: number, months: number) => {
  if (months <= 0) return totalPct;
  // simple CAGR-style annualization
  const years = months / 12;
  const factor = 1 + totalPct / 100;
  if (factor <= 0) return totalPct;
  return (Math.pow(factor, 1 / years) - 1) * 100;
};

const colorFor = (pct: number) =>
  pct >= 50 ? '#10B981' : pct >= 25 ? '#22D3EE' : pct >= 0 ? '#F59E0B' : '#EF4444';

const buildCases = (
  label: 'BEAR' | 'BASE' | 'BULL',
  marketCapCr: number,
  current: number,
  months: number,
  opts?: { currentPrice?: number; sharesOutstandingCr?: number; currency?: '₹' | '$' },
): CalculatorCase => {
  const upsidePct = current > 0 ? ((marketCapCr - current) / current) * 100 : 0;  // zzz378 — current=0 (blank mkt-cap) → Infinity%/NaN% upside
  let targetPrice: number | undefined;
  if (opts?.currentPrice && opts?.sharesOutstandingCr && opts.sharesOutstandingCr > 0) {
    targetPrice = marketCapCr / opts.sharesOutstandingCr;  // both in Cr -> price in rupees/dollars
  }
  return {
    label,
    marketCapCr,
    upsidePct,
    annualizedPct: annualize(upsidePct, months),
    color: colorFor(upsidePct),
    currentPrice: opts?.currentPrice,
    targetPrice,
    currency: opts?.currency || '₹',
  };
};

/** Derive shares-outstanding-in-Cr from market-cap-in-Cr + price.
 *  marketCap (Cr) = price (₹) × shares (Cr) → shares = marketCap / price.
 */
function deriveShares(input: ValuationInput): number | undefined {
  // Both prices and percentage returns must use the same capitalization.
  const price = input.currentPrice;
  if (!price || !Number.isFinite(price) || price <= 0) return undefined;
  const implied = input.currentMarketCapCr / price;
  // Hide inconsistent legacy quotes rather than projecting from stale shares.
  if (input.sharesOutstandingCr != null && Math.abs(input.sharesOutstandingCr - implied) > implied * 0.001) return undefined;
  return implied;
}

function invalidScenario(input: ValuationInput, metric: number, band: number[], label: string, debt = 0): CalculatorResult | null {
  let error = '';
  if (!Number.isFinite(input.currentMarketCapCr) || input.currentMarketCapCr <= 0) error = 'Enter a positive current market cap.';
  else if (!Number.isInteger(input.horizonMonths) || input.horizonMonths < 1) error = 'Enter a positive whole number of months.';
  else if (!Number.isFinite(metric) || metric <= 0) error = label === 'PAT' ? 'P/E needs positive earnings. For a loss-making company consider P/S.' : 'Enter a positive forward ' + label + '.';
  else if (!band.every(n => Number.isFinite(n) && n > 0) || band[0] > band[1] || band[1] > band[2]) error = 'Use positive multiples in bear ≤ base ≤ bull order.';
  else if (!Number.isFinite(debt)) error = 'Enter net debt, or zero for no debt.';
  else if (band.some(n => !Number.isFinite(Math.pow(Math.max(0, n * metric - debt) / input.currentMarketCapCr, 12 / input.horizonMonths) * 100))) error = 'Check the scale of the inputs before calculating returns.';
  return error ? { ticker: input.ticker, inputs: input, cases: [], error, baseSummary: error } : null;
}

// ─── 1. P/S Calculator ──────────────────────────────────────────────────
export function calculatePS(input: PSInput): CalculatorResult {
  const { forwardRevenueCr, bearPS, basePS, bullPS, currentMarketCapCr, horizonMonths } = input;
  const invalid = invalidScenario(input, forwardRevenueCr, [bearPS, basePS, bullPS], 'revenue');
  if (invalid) return invalid;
  const shares = deriveShares(input);
  const opts = { currentPrice: input.currentPrice, sharesOutstandingCr: shares, currency: input.currency };
  const cases: CalculatorCase[] = [
    buildCases('BEAR', forwardRevenueCr * bearPS, currentMarketCapCr, horizonMonths, opts),
    buildCases('BASE', forwardRevenueCr * basePS, currentMarketCapCr, horizonMonths, opts),
    buildCases('BULL', forwardRevenueCr * bullPS, currentMarketCapCr, horizonMonths, opts),
  ];
  const base = cases.find(c => c.label === 'BASE')!;
  const baseSummary = `At base ${basePS.toFixed(1)}x P/S on ₹${forwardRevenueCr} Cr forward revenue → ₹${Math.round(base.marketCapCr).toLocaleString()} Cr market cap = ${base.upsidePct >= 0 ? '+' : ''}${base.upsidePct.toFixed(0)}% upside over ${horizonMonths} months (${base.annualizedPct >= 0 ? '+' : ''}${base.annualizedPct.toFixed(0)}% CAGR).`;
  return { ticker: input.ticker, company: input.company, cases, baseSummary, inputs: input };
}

// ─── 2. P/E Calculator ──────────────────────────────────────────────────
export function calculatePE(input: PEInput): CalculatorResult {
  const { forwardPATCr, bearPE, basePE, bullPE, currentMarketCapCr, horizonMonths } = input;
  const invalid = invalidScenario(input, forwardPATCr, [bearPE, basePE, bullPE], 'PAT');
  if (invalid) return invalid;
  const shares = deriveShares(input);
  const opts = { currentPrice: input.currentPrice, sharesOutstandingCr: shares, currency: input.currency };
  const cases: CalculatorCase[] = [
    buildCases('BEAR', forwardPATCr * bearPE, currentMarketCapCr, horizonMonths, opts),
    buildCases('BASE', forwardPATCr * basePE, currentMarketCapCr, horizonMonths, opts),
    buildCases('BULL', forwardPATCr * bullPE, currentMarketCapCr, horizonMonths, opts),
  ];
  const base = cases.find(c => c.label === 'BASE')!;
  const baseSummary = `At base ${basePE}x P/E on ₹${forwardPATCr} Cr forward PAT → ₹${Math.round(base.marketCapCr).toLocaleString()} Cr market cap = ${base.upsidePct >= 0 ? '+' : ''}${base.upsidePct.toFixed(0)}% upside over ${horizonMonths} months (${base.annualizedPct >= 0 ? '+' : ''}${base.annualizedPct.toFixed(0)}% CAGR).`;
  return { ticker: input.ticker, company: input.company, cases, baseSummary, inputs: input };
}

// ─── 3. EV/EBITDA Calculator ─────────────────────────────────────────────
export function calculateEvEbitda(input: EvEbitdaInput): CalculatorResult {
  const { forwardEBITDACr, bearMultiple, baseMultiple, bullMultiple, currentMarketCapCr, horizonMonths } = input;
  const invalid = invalidScenario(input, forwardEBITDACr, [bearMultiple, baseMultiple, bullMultiple], 'EBITDA', input.netDebtCr);
  if (invalid) return invalid;
  const netDebt = input.netDebtCr || 0;
  const shares = deriveShares(input);
  const opts = { currentPrice: input.currentPrice, sharesOutstandingCr: shares, currency: input.currency };
  const buildEv = (mult: number) => Math.max(0, forwardEBITDACr * mult - netDebt);
  const cases: CalculatorCase[] = [
    buildCases('BEAR', buildEv(bearMultiple), currentMarketCapCr, horizonMonths, opts),
    buildCases('BASE', buildEv(baseMultiple), currentMarketCapCr, horizonMonths, opts),
    buildCases('BULL', buildEv(bullMultiple), currentMarketCapCr, horizonMonths, opts),
  ];
  const base = cases.find(c => c.label === 'BASE')!;
  const baseSummary = `At base ${baseMultiple}x EV/EBITDA on ₹${forwardEBITDACr} Cr EBITDA${netDebt ? ` (net debt ₹${netDebt} Cr)` : ''} → equity value ₹${Math.round(base.marketCapCr).toLocaleString()} Cr = ${base.upsidePct >= 0 ? '+' : ''}${base.upsidePct.toFixed(0)}% upside over ${horizonMonths} months.`;
  return { ticker: input.ticker, company: input.company, cases, baseSummary, inputs: input };
}

// ─── Quote auto-fetch (PATCH 0631) ──────────────────────────────────────
/** Fetches current price + market cap for an India ticker via /api/market/quotes.
 *  Multiple fallbacks: stock-sheet enrich → user manual override.
 *  Returns null on failure; UI keeps the user's manual inputs intact. */
export interface QuoteAutoFill {
  ticker: string;
  company?: string;
  currentPrice?: number;
  currentMarketCapCr?: number;
  sharesOutstandingCr?: number;
  currency?: '₹' | '$';
  source?: string;
}

// ─── Saved Valuations (PATCH 0633) ──────────────────────────────────────
// Persists user's valuation runs in localStorage so they can come back,
// review, edit, or delete. Cross-tab sync via 'mc:valuations-updated'.
const SAVED_VAL_KEY = 'mc:saved-valuations:v1';

export interface SavedValuation {
  id: string;
  savedAt: string;            // ISO timestamp
  calcKind: 'PS' | 'PE' | 'EV_EBITDA';
  ticker?: string;
  company?: string;
  inputs: any;                // PSInput | PEInput | EvEbitdaInput at save time
  baseSummary: string;
  notes?: string;
}

export function loadSavedValuations(): SavedValuation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_VAL_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as SavedValuation[];
    if (!Array.isArray(arr)) return [];
    return arr.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  } catch { return []; }
}

export function saveValuation(v: Omit<SavedValuation, 'id' | 'savedAt'> & { id?: string }): SavedValuation {
  const full: SavedValuation = {
    ...v,
    id: v.id || `val-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    savedAt: new Date().toISOString(),
  };
  const all = loadSavedValuations();
  const filtered = all.filter(x => x.id !== full.id);
  filtered.unshift(full);
  // keep most-recent 100
  const trimmed = filtered.slice(0, 100);
  if (typeof window !== 'undefined') {
    localStorage.setItem(SAVED_VAL_KEY, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent('mc:valuations-updated'));
  }
  return full;
}

export function deleteValuation(id: string): void {
  const all = loadSavedValuations();
  const filtered = all.filter(x => x.id !== id);
  if (typeof window !== 'undefined') {
    localStorage.setItem(SAVED_VAL_KEY, JSON.stringify(filtered));
    window.dispatchEvent(new CustomEvent('mc:valuations-updated'));
  }
}

// PATCH 0636 — module-level cached universe for autocomplete.
// One fetch per session (5-min TTL) to avoid hammering /api/market/quotes
// every keystroke. Returns ticker + company + sector for typeahead.
let _universeCache: { ts: number; india: any[]; us: any[] } | null = null;
const UNIVERSE_TTL_MS = 5 * 60 * 1000;

export interface TickerHit {
  ticker: string;
  company?: string;
  sector?: string;
  price?: number;
  marketCap?: number;  // raw rupees from API
  market: 'india' | 'us';
}

export async function loadTickerUniverse(market: 'india' | 'us' = 'india'): Promise<TickerHit[]> {
  const now = Date.now();
  if (_universeCache && now - _universeCache.ts < UNIVERSE_TTL_MS) {
    return market === 'us' ? _universeCache.us : _universeCache.india;
  }
  try {
    const r = await fetch(`/api/market/quotes?market=${market}`, { cache: 'no-store' });
    if (!r.ok) return [];
    const j = await r.json();
    const stocks: any[] = j?.stocks || [];
    const hits: TickerHit[] = stocks.map(s => ({
      ticker: s.ticker || '',
      company: s.company,
      sector: s.sector,
      price: s.price,
      marketCap: s.marketCap,
      market,
    })).filter(h => h.ticker);
    // Cache both sides — for now we only fetch one but keep the structure
    if (!_universeCache) _universeCache = { ts: now, india: [], us: [] };
    if (market === 'us') _universeCache.us = hits;
    else _universeCache.india = hits;
    _universeCache.ts = now;
    return hits;
  } catch { return []; }
}

/** Filters cached universe by prefix or substring match on ticker/company. */
export function searchTickerUniverse(query: string, market: 'india' | 'us' = 'india', limit = 12): TickerHit[] {
  if (!_universeCache) return [];
  const arr = market === 'us' ? _universeCache.us : _universeCache.india;
  const q = query.trim().toUpperCase();
  if (!q) return [];
  // Score: exact ticker prefix > ticker substring > company prefix > company substring
  return arr
    .map(h => {
      const t = (h.ticker || '').toUpperCase();
      const c = (h.company || '').toUpperCase();
      let score = 0;
      if (t.startsWith(q)) score = 100 - (t.length - q.length);
      else if (t.includes(q)) score = 50;
      else if (c.startsWith(q)) score = 40;
      else if (c.includes(q)) score = 20;
      return { h, score };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.h);
}

// zzz1331g — the stock-screener snapshot (our own data) as the source of market cap when the live quote list has a price but
// no market cap (AEGISLOG: ₹1,408.6, cap 0), and of price + cap when the quote list misses the company altogether.
async function screenerFigures(t: string, market: 'india' | 'us'): Promise<{ mc?: number; px?: number; n?: string } | null> {
  try {
    const r = await fetch(`/api/v1/stock-screener?market=${market === 'us' ? 'US' : 'IN'}&tickers=${encodeURIComponent(t)}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const row = (await r.json())?.rows?.[0];
    return row ? { mc: row.mc > 0 ? row.mc : undefined, px: (row.px ?? row.scanPx) > 0 ? (row.px ?? row.scanPx) : undefined, n: row.n } : null;
  } catch { return null; }
}

export async function fetchQuoteAutofill(ticker: string, market: 'india' | 'us' = 'india'): Promise<QuoteAutoFill | null> {
  const q = await fetchQuoteAutofillLive(ticker, market);
  if (q?.currentPrice && q.currentMarketCapCr) return q;
  const t = (ticker || '').trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
  if (market === 'us') return q;
  const sc = t ? await screenerFigures(q?.ticker || t, market) : null;
  if (!sc?.mc) return q;
  const price = q?.currentPrice ?? sc.px;
  if (!price) return q;
  // the snapshot's cap is at the snapshot's price: rescale to today's price so shares stay right
  const mcNow = sc.px ? sc.mc * (price / sc.px) : sc.mc;
  return {
    ticker: q?.ticker || t, company: q?.company || sc.n, currentPrice: price,
    currentMarketCapCr: Math.round(mcNow), sharesOutstandingCr: mcNow / price,
    currency: q?.currency || '₹', source: q ? `${q.source} + market cap from our screener` : 'our screener snapshot',
  };
}

async function fetchQuoteAutofillLive(ticker: string, market: 'india' | 'us' = 'india'): Promise<QuoteAutoFill | null> {
  if (!ticker) return null;
  const t = ticker.trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
  const currency: '₹' | '$' = market === 'us' ? '$' : '₹';

  // Primary: /api/market/quotes
  // Fuzzy matches belong to the picker only. Never price a partial ticker.
  try {
    const r = await fetch(`/api/market/quotes?market=${market}&fields=ticker,company,price,marketCap`, { cache: 'no-store', signal: AbortSignal.timeout(30000) });
    if (r.ok) {
      const j = await r.json();
      const stocks: any[] = j?.stocks || [];
      const hit = stocks.find((s) => (s.ticker || '').toUpperCase().replace(/\.(NS|BO)$/, '') === t);
      if (hit && Number.isFinite(hit.price) && hit.price > 0) {
        const marketCapCr = (hit.marketCap || 0) / 1e7;
        return {
          ticker: hit.ticker || t,
          company: hit.company,
          currentPrice: hit.price,
          currentMarketCapCr: marketCapCr || undefined,
          sharesOutstandingCr: marketCapCr && hit.price ? marketCapCr / hit.price : undefined,
          currency,
          source: 'Market quotes' + (j.updatedAt && Number.isFinite(Date.parse(j.updatedAt)) ? ' · as of ' + new Date(j.updatedAt).toLocaleString() : ''),
        };
      }
    }
  } catch {}

  return null;
}

// ─── WORKED EXAMPLES (from user's case studies) ─────────────────────────
// Used as defaults / examples in the UI so the user can see realistic
// inputs and tweak from there.
export const WORKED_EXAMPLES = {
  rubicon: {
    label: 'Rubicon Research — P/S, 18m',
    type: 'PS' as const,
    input: {
      ticker: 'RUBICON', company: 'Rubicon Research',
      // PATCH 0639 — realistic ~₹2,100 Cr current mcap (was placeholder 21,000).
      // Forward revenue trimmed to realistic FY28 target proportional to base.
      currentMarketCapCr: 2130,
      horizonMonths: 18,
      forwardRevenueCr: 1200,    // realistic FY28 target on growth-stage formulator
      bearPS: 6, basePS: 9, bullPS: 13,
    },
  },
  bajajConsumer: {
    label: 'Bajaj Consumer — P/E, 12m (FMCG)',
    type: 'PE' as const,
    input: {
      ticker: 'BAJAJCON', company: 'Bajaj Consumer Care',
      currentMarketCapCr: 2400,    // BAJAJCON not in /api/market/quotes universe — manual default
      horizonMonths: 12,
      forwardPATCr: 190,
      bearPE: 20, basePE: 24, bullPE: 30,
      currentPrice: 167,           // approx — user can override
    },
  },
  tdPower: {
    label: 'TD Power — P/E on FY27, 18m',
    type: 'PE' as const,
    input: {
      ticker: 'TDPOWERSYS', company: 'TD Power Systems',
      currentMarketCapCr: 6500,    // realistic
      horizonMonths: 18,
      forwardPATCr: 400,
      bearPE: 30, basePE: 44.4, bullPE: 55,
    },
  },
  sterlite: {
    label: 'Sterlite — P/E with AI re-rating, 18m',
    type: 'PE' as const,
    input: {
      ticker: 'STRTECH', company: 'Sterlite Technologies',
      currentMarketCapCr: 5500,    // realistic
      horizonMonths: 18,
      forwardPATCr: 400,
      bearPE: 30, basePE: 48, bullPE: 60,
    },
  },
  aeroflex: {
    label: 'Aeroflex — P/E on FY27, 18m',
    type: 'PE' as const,
    input: {
      ticker: 'AEROFLEX', company: 'Aeroflex Industries',
      currentMarketCapCr: 5047,    // user-confirmed
      horizonMonths: 18,
      forwardPATCr: 95,
      bearPE: 45, basePE: 60, bullPE: 80,
    },
  },
  atlantaElectricals: {
    label: 'Atlanta Electricals — P/E on FY27, 18m',
    type: 'PE' as const,
    input: {
      ticker: 'ATLANTAELE', company: 'Atlanta Electricals',
      currentMarketCapCr: 2600,    // user-confirmed (was 12000 placeholder)
      horizonMonths: 18,
      forwardPATCr: 335,
      bearPE: 28, basePE: 36, bullPE: 50,
    },
  },
  deeDev: {
    label: 'DEE Development — P/E on FY27 management guidance',
    type: 'PE' as const,
    input: {
      ticker: 'DEEDEV', company: 'DEE Development Engineers',
      currentMarketCapCr: 3136,    // user-confirmed
      horizonMonths: 18,
      forwardPATCr: 100,
      bearPE: 25, basePE: 35, bullPE: 50,
    },
  },
};

// ─── Sector → recommended calculator + 5 institutional examples ────────
// Examples drawn from names actually discussed in the portal (Multibagger
// CSV, Critical Themes leaders, Conviction Beats, chat history). Quick
// pattern-match: pick the row that matches your name's sector → use the
// listed calculator → benchmark against the multiple hint range.
export const SECTOR_CALCULATOR_MAP: Record<string, { calc: 'PS' | 'PE' | 'EV_EBITDA'; multipleHint: string; examples: string[] }> = {
  'Industrials / Capital Goods':  { calc: 'PE',         multipleHint: 'PE 25-45x · cycle peaks compress to 18-22x',
                                    examples: ['DEEDEV (DEE Development)', 'TDPOWERSYS (TD Power)', 'AEROFLEX (Aeroflex Industries)', 'TRITURBINE (Triveni Turbine)', 'AXTEL (Axtel Industries)'] },
  'Defence':                      { calc: 'PE',         multipleHint: 'PE 30-50x · order-book backed',
                                    examples: ['HAL (Hindustan Aeronautics)', 'BEL (Bharat Electronics)', 'BDL (Bharat Dynamics)', 'MAZDOCK (Mazagon Dock)', 'SOLARINDS (Solar Industries)'] },
  'Power / Transmission':         { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 18-28x · capex cycle',
                                    examples: ['ATLANTAELE (Atlanta Electricals)', 'KEC (KEC International)', 'CGPOWER (CG Power)', 'POWERMECH (Power Mech)', 'STRTECH (Sterlite Tech)'] },
  'Pharmaceuticals':              { calc: 'PE',         multipleHint: 'PE 30-45x · USFDA premium',
                                    examples: ['RUBICON (Rubicon Research)', 'KPL (Kwality Pharma)', 'NEULAND (Neuland Labs)', 'DRREDDY (Dr Reddy\'s)', 'LUPIN (Lupin)'] },
  'Specialty Chemicals':          { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 20-30x · CDMO premium',
                                    examples: ['NITTAGELA (Nitta Gelatin)', 'AARTIIND (Aarti Industries)', 'NEOGEN (Neogen Chemicals)', 'PIIND (PI Industries)', 'SRF (SRF Ltd)'] },
  'Consumer Durables / FMCG':     { calc: 'PE',         multipleHint: 'PE 40-70x · quality moat',
                                    examples: ['TITAN (Titan Company)', 'BAJAJCON (Bajaj Consumer)', 'MAYURUNIQ (Mayur Uniquoters)', 'THANGAMAYL (Thangamayil)', 'SAFARI (Safari Industries)'] },
  'Auto Components':              { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 12-18x · cycle-midpoint',
                                    examples: ['CEAT (CEAT)', 'SANSERA (Sansera Engineering)', 'MOTHERSON (Samvardhana Motherson)', 'SCHAEFFLER (Schaeffler India)', 'BOSCHLTD (Bosch)'] },
  'Financial Services / NBFC':    { calc: 'PE',         multipleHint: 'PE 18-28x · ROE-linked',
                                    examples: ['HDFCAMC (HDFC AMC)', 'NIPPONLIFE (Nippon Life AMC)', 'BSE (BSE Ltd)', 'CDSL (Central Depository)', 'BAJFINANCE (Bajaj Finance)'] },
  'IT / Tech Services':           { calc: 'PE',         multipleHint: 'PE 20-35x · USD growth',
                                    examples: ['TCS (Tata Consultancy)', 'INFY (Infosys)', 'PERSISTENT (Persistent Systems)', 'COFORGE (Coforge)', 'MPHASIS (Mphasis)'] },
  'SaaS / Software (US)':         { calc: 'PS',         multipleHint: 'P/S 8-25x · Rule of 40',
                                    examples: ['PAYS (Paysign)', 'CRWD (CrowdStrike)', 'PLTR (Palantir)', 'NOW (ServiceNow)', 'MNDY (Monday.com)'] },
  'Pre-revenue / Growth':         { calc: 'PS',         multipleHint: 'P/S only — earnings noisy or negative',
                                    examples: ['CRDO (Credo Technology)', 'FLYW (Flywire)', 'UAN (CVR Partners)', 'ELA (Envela)', 'VMD (Viemed Healthcare)'] },

  // ─── NEW THEMES (P0632) — robotics, AI infra, EV, nuclear, etc. ─────
  'AI Compute & Infrastructure (US)': { calc: 'PS',     multipleHint: 'P/S 12-30x · capex-cycle premium',
                                    examples: ['NVDA (NVIDIA)', 'AVGO (Broadcom)', 'TSM (Taiwan Semi)', 'MU (Micron · HBM)', 'CDNS (Cadence)'] },
  'AI Infrastructure (India)':    { calc: 'PE',         multipleHint: 'PE 35-60x · ESDM premium',
                                    examples: ['KAYNES (Kaynes Technology)', 'NETWEB (Netweb Tech)', 'CYIENT (Cyient DLM)', 'TATAELXSI (Tata Elxsi)', 'PERSISTENT (Persistent Systems)'] },
  'Robotics & Automation':        { calc: 'PE',         multipleHint: 'PE 40-65x · industrial automation premium',
                                    examples: ['ABB (ABB India)', 'SIEMENS (Siemens India)', 'HONAUT (Honeywell Automation)', 'AJAXENGG (Ajax Engineering)', 'TIINDIA (Tube Investments)'] },
  'EV / Battery / Charging':      { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 18-30x · capex-heavy',
                                    examples: ['TATAPOWER (Tata Power)', 'EXIDEIND (Exide Industries)', 'AMARAJABAT (Amara Raja)', 'OLECTRA (Olectra Greentech)', 'JBMA (JBM Auto)'] },
  'Nuclear / Clean Energy (US)':  { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 18-30x · PPA-linked',
                                    examples: ['CEG (Constellation Energy)', 'VST (Vistra)', 'CCJ (Cameco)', 'NEE (NextEra Energy)', 'LEU (Centrus Energy)'] },
  'Rail / Metro / Mobility':      { calc: 'PE',         multipleHint: 'PE 25-40x · GoI-backed order book',
                                    examples: ['RVNL (Rail Vikas Nigam)', 'IRCON (IRCON International)', 'TITAGARH (Titagarh Rail)', 'BEML (BEML Ltd)', 'JWL (Jupiter Wagons)'] },
  'Critical Minerals / Rare Earth (US)': { calc: 'EV_EBITDA', multipleHint: 'EV/EBITDA 10-22x · supply-crunch optionality',
                                    examples: ['MP (MP Materials)', 'UUUU (Energy Fuels)', 'LYC (Lynas Rare Earths)', 'CCJ (Cameco)', 'URA (Global X Uranium ETF)'] },
  'GLP-1 / Healthcare (US)':      { calc: 'PE',         multipleHint: 'PE 30-50x · pricing-power-while-patent',
                                    examples: ['LLY (Eli Lilly)', 'NVO (Novo Nordisk)', 'VRTX (Vertex Pharma)', 'REGN (Regeneron)', 'ISRG (Intuitive Surgical)'] },
  'Cybersecurity (US)':           { calc: 'PS',         multipleHint: 'P/S 10-25x · cloud-native premium',
                                    examples: ['CRWD (CrowdStrike)', 'PANW (Palo Alto Networks)', 'ZS (Zscaler)', 'NET (Cloudflare)', 'OKTA (Okta)'] },
  'Quantum / Frontier Tech':      { calc: 'PS',         multipleHint: 'P/S volatile · narrative-driven',
                                    examples: ['IONQ (IonQ)', 'RGTI (Rigetti)', 'QBTS (D-Wave)', 'ARQQ (Arqit Quantum)', 'QUBT (Quantum Computing)'] },

  // ─── PATCH 0849 — 25 new India sectors covering most NSE-listed industries
  'Breweries / Distilleries':     { calc: 'PE',         multipleHint: 'PE 25-40x · brand-driven · regulated demand',
                                    examples: ['UNITDSPR (United Spirits)', 'RADICO (Radico Khaitan)', 'GLOBUSSPR (Globus Spirits)', 'ASSOCALC (Associated Alcohols)', 'TILAKNGR (Tilaknagar Industries)'] },
  'Cement':                       { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 10-15x · cycle-sensitive',
                                    examples: ['ULTRACEMCO (UltraTech)', 'SHREECEM (Shree Cement)', 'AMBUJACEM (Ambuja Cements)', 'ACC (ACC Ltd)', 'JKCEMENT (JK Cement)'] },
  'Hotels & Hospitality':         { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 18-28x · cyclical-RevPAR-driven',
                                    examples: ['INDHOTEL (Indian Hotels)', 'CHALET (Chalet Hotels)', 'LEMONTREE (Lemon Tree)', 'EIHOTEL (EIH)', 'TAJGVK (Taj GVK)'] },
  'Aviation':                     { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 6-12x · volatile-fuel-cycle',
                                    examples: ['INDIGO (InterGlobe Aviation)', 'SPICEJET (SpiceJet)'] },
  'Logistics & Warehousing':      { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 14-22x · asset-light premium',
                                    examples: ['CONCOR (Container Corp)', 'BLUEDART (Blue Dart)', 'TCIEXP (TCI Express)', 'MAHLOG (Mahindra Logistics)', 'DELHIVERY (Delhivery)'] },
  'Sugar / Agri Processing':      { calc: 'PE',         multipleHint: 'PE 10-20x · cyclical/MSP-driven',
                                    examples: ['BAJAJHIND (Bajaj Hindusthan)', 'DCMSHRIRAM (DCM Shriram)', 'TRIVENI (Triveni Engg)', 'BALRAMCHIN (Balrampur Chini)', 'DALMIASUG (Dalmia Bharat Sugar)'] },
  'Steel & Metals':               { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 5-8x · cycle-peak-compresses',
                                    examples: ['TATASTEEL (Tata Steel)', 'JSWSTEEL (JSW Steel)', 'SAIL (SAIL)', 'HINDALCO (Hindalco)', 'JINDALSTEL (Jindal Steel)'] },
  'Mining':                       { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 5-9x · commodity-cycle',
                                    examples: ['COALINDIA (Coal India)', 'NMDC (NMDC)', 'HINDZINC (Hindustan Zinc)', 'VEDL (Vedanta)', 'GMDCLTD (Gujarat Mineral Development)'] },
  'Textiles & Apparel':           { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 8-14x · margin-volatile',
                                    examples: ['PAGEIND (Page Industries)', 'KPRMILL (KPR Mill)', 'VARDHACRLC (Vardhman Textiles)', 'WELSPUNLIV (Welspun Living)', 'TRIDENT (Trident)'] },
  'Real Estate / Construction':   { calc: 'PE',         multipleHint: 'PE 22-35x · cyclical-bookings-driven',
                                    examples: ['DLF (DLF)', 'GODREJPROP (Godrej Properties)', 'OBEROIRLTY (Oberoi Realty)', 'PRESTIGE (Prestige Estates)', 'BRIGADE (Brigade Enterprises)'] },
  'Telecom':                      { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 8-12x · ARPU-driven',
                                    examples: ['BHARTIARTL (Bharti Airtel)', 'IDEA (Vodafone Idea)', 'INDUSTOWER (Indus Towers)', 'TATACOMM (Tata Communications)'] },
  'Hospitals / Healthcare Services': { calc: 'EV_EBITDA', multipleHint: 'EV/EBITDA 18-28x · ARPOB-led growth',
                                    examples: ['APOLLOHOSP (Apollo Hospitals)', 'FORTIS (Fortis Healthcare)', 'MAXHEALTH (Max Healthcare)', 'NH (Narayana Health)', 'KIMS (KIMS Hospitals)'] },
  'Diagnostics & Pathology':      { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 20-32x · scale-economics',
                                    examples: ['DRLAL (Dr Lal Pathlabs)', 'METROPOLIS (Metropolis Healthcare)', 'THYROCARE (Thyrocare)', 'VIJAYA (Vijaya Diagnostic)', 'KRSNAA (Krsnaa Diagnostics)'] },
  'Power Utility (Generation)':   { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 8-14x · PPA-linked',
                                    examples: ['NTPC (NTPC)', 'POWERGRID (Power Grid)', 'TATAPOWER (Tata Power)', 'JSWENERGY (JSW Energy)', 'NHPC (NHPC)'] },
  'Renewable Energy':             { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 15-25x · capex-cycle premium',
                                    examples: ['ADANIGREEN (Adani Green)', 'SUZLON (Suzlon)', 'INOXWIND (Inox Wind)', 'ORIENTGREEN (Orient Green)', 'WAAREE (Waaree Energies)'] },
  'Insurance':                    { calc: 'PE',         multipleHint: 'PE 30-50x · APE-growth-led',
                                    examples: ['SBILIFE (SBI Life)', 'HDFCLIFE (HDFC Life)', 'ICICIPRULI (ICICI Pru Life)', 'ICICIGI (ICICI Lombard)', 'STARHEALTH (Star Health)'] },
  'Oil & Gas — Upstream':         { calc: 'PE',         multipleHint: 'PE 6-12x · oil-cycle-sensitive',
                                    examples: ['ONGC (ONGC)', 'OIL (Oil India)'] },
  'Oil & Gas — Refining & Marketing': { calc: 'EV_EBITDA', multipleHint: 'EV/EBITDA 5-10x · GRM-driven',
                                    examples: ['RELIANCE (Reliance)', 'IOC (Indian Oil)', 'BPCL (BPCL)', 'HINDPETRO (HPCL)', 'CHENNPETRO (Chennai Petroleum)'] },
  'Gas Distribution / CGD':       { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 10-14x · regulated-volume-led',
                                    examples: ['IGL (Indraprastha Gas)', 'GUJGASLTD (Gujarat Gas)', 'MGL (Mahanagar Gas)', 'GAIL (GAIL)', 'PETRONET (Petronet LNG)'] },
  'Media / Print / Broadcasting': { calc: 'PE',         multipleHint: 'PE 10-20x · declining-print, digital-bet',
                                    examples: ['ZEEL (Zee Entertainment)', 'SUNTV (Sun TV)', 'DBCORP (D B Corp)', 'TVTODAY (TV Today)', 'JAGRAN (Jagran Prakashan)'] },
  'Tobacco / Cigarettes':         { calc: 'PE',         multipleHint: 'PE 22-30x · brand-pricing-power',
                                    examples: ['ITC (ITC)', 'GODFRYPHLP (Godfrey Phillips)', 'VST (VST Industries)'] },
  'Plantations / Tea / Coffee':   { calc: 'PE',         multipleHint: 'PE 15-25x · agri-volatile',
                                    examples: ['MCLEODRUSS (McLeod Russel)', 'HARRMALAYA (Harrisons Malayalam)', 'BOMDYEING (Bombay Dyeing)', 'CCL (CCL Products)'] },
  'Retail & E-Commerce':          { calc: 'PE',         multipleHint: 'PE 50-90x · SSSG-led growth premium',
                                    examples: ['DMART (Avenue Supermarts)', 'TRENT (Trent)', 'VMART (V-Mart)', 'SHOPERSTOP (Shoppers Stop)', 'ABFRL (Aditya Birla Fashion)'] },
  'Education / Edtech':           { calc: 'PE',         multipleHint: 'PE 25-40x · enrollment-led growth',
                                    examples: ['NIITLTD (NIIT)', 'CAREERP (Career Point)', 'CLEDUCATE (CL Educate)', 'NAVNETEDUL (Navneet Education)'] },
  'Agrochemicals & Crop Protection': { calc: 'EV_EBITDA', multipleHint: 'EV/EBITDA 12-18x · monsoon-sensitive',
                                    examples: ['UPL (UPL)', 'PIIND (PI Industries)', 'BAYERCROP (Bayer CropScience)', 'SUMICHEM (Sumitomo Chemical)', 'RALLIS (Rallis India)'] },
  'API / Bulk Drugs':             { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 14-22x · capacity-utilization-driven',
                                    examples: ['DIVISLAB (Divis Labs)', 'GRANULES (Granules India)', 'LAURUSLABS (Laurus Labs)', 'AARTIDRUGS (Aarti Drugs)', 'NEULAND (Neuland Labs)'] },
  // zzz931: contractors (roads, EPC, civil works) were valued on the property-developer band (P/E 22-35x) — they trade on EV/EBITDA near 8-12x
  'EPC / Civil Construction':     { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 8-12x · order-book execution, working-capital heavy',
                                    examples: ['KNRCON (KNR Constructions)', 'PNCINFRA (PNC Infratech)', 'HGINFRA (H.G. Infra)', 'JKIL (J.Kumar Infra)', 'GPTINFRA (GPT Infraprojects)'] },
  'Packaging':                    { calc: 'EV_EBITDA',  multipleHint: 'EV/EBITDA 7-11x · polymer-price and capacity cycle',
                                    examples: ['UFLEX (UFlex)', 'JINDALPOLY (Jindal Poly Films)', 'EPL (EPL)', 'POLYPLEX (Polyplex)', 'TCPLPACK (TCPL Packaging)'] },
};

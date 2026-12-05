import { dataCheck, homeTicker, lateCurve, type ChokeCandidate, type ChokeRegion, type ChokeReport, type ChokeTheme } from './choke-themes/core';
import { HB_FINANCIAL_RE, toCand, type Cand } from './screener/ai-candidates';
import { parseListSymbol, validFor } from './instrument-id';
import type { ScreenRow } from './screener/types';

export type DemandLane = 'research' | 'watch' | 'extended' | 'risk';

export const DEMAND_LANES: Record<DemandLane, string> = {
  research: 'Research first',
  watch: 'Needs proof',
  extended: 'Established or extended',
  risk: 'Thesis risk',
};

export interface DemandThesis {
  theme: string;
  exposure: ChokeCandidate['exposure'];
  stage: ChokeCandidate['jstage'];
  demand: string;
  supply: ChokeTheme['supply'];
  constraint: string;
  supplyEvidence: boolean;
  product: string;
  next: string;
  invalidation: string;
  fresh: boolean;
}

export interface DemandIdea {
  market: ChokeRegion;
  ticker: string;
  company: string;
  industry: string | null;
  exchange?: string;
  quarter: string | null;
  facts: Pick<Cand, 'mc' | 'revQ' | 'revA' | 'epsQ' | 'opm' | 'fcfm' | 'pe' | 'p1y'> & { p3m: number | null };
  acceleration: number | null;
  liquidity: number | null;
  peers: { accelerating: number; total: number } | null;
  lane: DemandLane;
  thesis: DemandThesis | null;
  reasons: string[];
  risks: string[];
}

export interface DemandBoard {
  market: ChokeRegion;
  snapshotAt: string | null;
  snapshotStale: boolean;
  researchAt: string | null;
  researchCurrent: boolean;
  covered: number;
  counts: Record<DemandLane, number>;
  ideas: DemandIdea[];
  lookup: DemandIdea | null;
}

const DAY = 86_400_000;
const SNAPSHOT_MAX_AGE = 5 * DAY;
const RESEARCH_MAX_AGE = 21 * DAY;
const QUARTER_MAX_AGE = 155 * DAY;
const MARKET_FLOORS = {
  US: { cap: 300, traded: 1_000_000 },
  IN: { cap: 500, traded: 10_000_000 },
};

const ageOf = (value: string | null | undefined, now: number) => value ? now - Date.parse(value) : Infinity;
const current = (value: string | null | undefined, max: number, now: number) => {
  const age = ageOf(value, now);
  return age >= -5 * 60_000 && age <= max;
};
const finite = (n: unknown): number | null => typeof n === 'number' && Number.isFinite(n) ? n : null;

function recentQuarter(label: string | null, now: number): boolean {
  // The US assembler emits calendar quarters. India uses the issuer's period-end month.
  const us = /^Q([1-4]) (\d{4})$/.exec(label ?? '');
  const inPeriod = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$/.test(label ?? '');
  const end = us ? Date.UTC(Number(us[2]), Number(us[1]) * 3, 0) : inPeriod ? Date.parse(`1 ${label} GMT`) : NaN;
  if (!Number.isFinite(end)) return false;
  const monthEnd = new Date(end);
  const age = now - Date.UTC(monthEnd.getUTCFullYear(), monthEnd.getUTCMonth() + 1, 0);
  return age >= 0 && age <= QUARTER_MAX_AGE;
}

function getThemes(report: ChokeReport | null, market: ChokeRegion, fresh: boolean) {
  const byTicker = new Map<string, DemandThesis>();
  if (report?.version !== 2 || !Array.isArray(report.regions)) return byTicker;
  for (const theme of report.regions.find(region => region.region === market)?.themes ?? []) {
    const candidates = [...(theme.candidates ?? []), ...(theme.late ?? []), ...(theme.reference ?? [])];
    for (const candidate of candidates) {
      if (typeof candidate?.ticker !== 'string') continue;
      const listing = parseListSymbol(candidate.ticker);
      if (listing.m && listing.m !== market) continue;
      const ticker = listing.m ? listing.t : homeTicker(candidate.ticker, market);
      if (!ticker || !validFor(market, ticker)) continue;
      const prior = byTicker.get(ticker);
      const direct = (exposure: ChokeCandidate['exposure']) => exposure === 'DIRECT' || exposure === 'ENABLER';
      if (prior && (direct(prior.exposure) || !direct(candidate.exposure))) continue;
      byTicker.set(ticker, {
        theme: theme.name,
        exposure: candidate.exposure,
        stage: candidate.jstage,
        demand: theme.why,
        supply: theme.supply || 'UNKNOWN',
        constraint: theme.tightness || theme.constraint,
        supplyEvidence: !!(theme.tightness?.trim() || theme.evidence?.trim()),
        product: candidate.product,
        next: candidate.milestone,
        invalidation: candidate.invalidation || theme.breakers,
        fresh,
      });
    }
  }
  return byTicker;
}

function gap(c: Cand): number | null {
  return c.revQ !== null && c.revA !== null ? c.revQ - c.revA : null;
}

function accelerating(c: Cand): boolean {
  return c.revQ !== null && c.revQ >= 15 && (gap(c) ?? -Infinity) >= 8;
}

export function buildDemandBoard(
  market: ChokeRegion,
  rows: readonly ScreenRow[],
  snapshotAt: string | null,
  report: ChokeReport | null,
  now = Date.now(),
  lookupTicker?: string,
): DemandBoard {
  const snapshotStale = !current(snapshotAt, SNAPSHOT_MAX_AGE, now);
  const researchAt = report?.generatedAt ?? null;
  const researchCurrent = report?.version === 2 && current(researchAt, RESEARCH_MAX_AGE, now)
    && current(report.asOfNews, RESEARCH_MAX_AGE, now) && !report.keptFromPrevious?.includes(market);
  const theses = getThemes(report, market, researchCurrent);
  const found = new Map<string, { row: ScreenRow; c: Cand }>();
  const peers = new Map<string, { total: number; accelerating: number }>();
  for (const row of rows) {
    const c = toCand(row);
    if (!c || !validFor(market, c.t) || found.has(c.t)) continue;
    found.set(c.t, { row, c });
    if (!c.ind || c.mc < MARKET_FLOORS[market].cap || gap(c) === null) continue;
    const tally = peers.get(c.ind) ?? { total: 0, accelerating: 0 };
    tally.total++;
    if (accelerating(c)) tally.accelerating++;
    peers.set(c.ind, tally);
  }

  const counts: DemandBoard['counts'] = { research: 0, watch: 0, extended: 0, risk: 0 };
  const shortlist: { idea: DemandIdea; strength: number }[] = [];
  let lookup: DemandIdea | null = null;
  for (const { row, c } of found.values()) {
    const isLookup = c.t === lookupTicker;
    const thesis = theses.get(c.t) ?? null;
    const companyType = c.ind || row.sec || '';
    const suitable = !HB_FINANCIAL_RE.test(companyType) && c.mc >= MARKET_FLOORS[market].cap;
    const growth = accelerating(c);
    // Thesis names remain visible when the numbers worsen. The broader screen
    // needs measurable acceleration plus operating profits to surface a company.
    const eligible = suitable && (!!thesis || (growth && (c.opm ?? 0) > 0));
    if (!eligible && !isLookup) continue;

    const acceleration = gap(c);
    const vol = finite(row.avgVol30) ?? finite(row.avgVol10);
    const px = finite(row.px);
    const liquidity = px !== null && px > 0 && vol !== null && vol > 0 ? finite(px * vol) : null;
    const liquid = liquidity !== null && liquidity >= MARKET_FLOORS[market].traded;
    const breadth = c.ind ? peers.get(c.ind) : undefined;
    const included = c.mc >= MARKET_FLOORS[market].cap && acceleration !== null ? 1 : 0;
    const peerEvidence = breadth && breadth.total - included >= 3
      ? { total: breadth.total - included, accelerating: breadth.accelerating - (growth ? included : 0) }
      : null;
    const opm = finite(row.opmTTM);
    const facts = { ...c, opm, cap: c.mc };
    const earnings = c.epsQ !== null && c.epsQ > 0 && opm !== null && opm > 0;
    const recent = recentQuarter(row.q, now);
    const supply = thesis?.supply === 'TIGHT' && thesis.supplyEvidence && thesis.fresh && (thesis.exposure === 'DIRECT' || thesis.exposure === 'ENABLER');
    const priceStretch = lateCurve(facts);
    const priceHistory = c.p3m != null || c.p6m != null || c.p1y != null;
    const risks: string[] = [];
    if (opm !== null && opm <= 0) risks.push('Trailing operating margin is zero or negative');
    if (c.epsQ !== null && c.epsQ < -15) risks.push('Quarterly EPS is down more than 15% year over year');
    if (c.fcfm !== null && c.fcfm < -10) risks.push('Free cash flow margin is below −10%');
    if (thesis?.fresh && thesis.stage === 'J5') risks.push('Theme research flags a weakening thesis');
    if (thesis?.fresh && (thesis.supply === 'EASING' || thesis.supply === 'AMPLE')) risks.push('Theme research flags easing or ample supply');
    if (thesis && c.revQ !== null && c.revQ < 0 && (c.revA ?? 0) < 5) risks.push('Quarterly sales are falling and annual growth is weak');
    const fundamentalRisk = risks.length > 0;
    if (liquidity !== null && !liquid) risks.push('Trading value is below the screen’s liquidity threshold');
    if (c.de !== null && c.de > 1.5) risks.push('Debt is more than 1.5 times book equity');
    if (c.pe !== null && c.pe > 45) risks.push('P/E exceeds 45×. Check the earnings implied by today’s valuation.');
    risks.push(...priceStretch);

    const supportive = thesis
      && (thesis.stage === 'J2' || thesis.stage === 'J3')
      && dataCheck({ jstage: thesis.stage, facts }) === 'CONFIRMS';
    const approx = row.approx?.some(field => ['revQYoY', 'revAYoY', 'epsQYoY', 'opmTTM'].includes(field));
    const lane: DemandLane = fundamentalRisk ? 'risk' : priceStretch.length || (thesis?.fresh && thesis.stage === 'J4') ? 'extended'
      : eligible && growth && earnings && recent && supply && supportive && liquid && priceHistory && !snapshotStale && !approx ? 'research' : 'watch';

    const reasons: string[] = [];
    if (snapshotStale) reasons.push('Refresh the screener snapshot before relying on these figures');
    if (!recent) reasons.push('Check the latest company results. The screen has an older or missing reporting period.');
    if (!growth) reasons.push('Quarterly sales growth and acceleration are below the screen threshold or incomplete');
    if (!earnings) reasons.push('Positive EPS growth and operating profitability still need confirmation');
    if (approx) reasons.push('The screener estimates one of the figures used to judge growth or profitability');
    if (!supply) reasons.push(thesis
      ? 'Find current issuer evidence that demand is outpacing supply for this product'
      : 'Find a product-level demand driver and a supply constraint');
    if (!priceHistory) reasons.push('Price history is too short to judge how much has been priced in');
    if (liquidity === null) reasons.push('Average trading value is unavailable');
    if (!suitable) reasons.push('Outside the operating-company screen or minimum market cap');
    if (thesis && !supportive) reasons.push('The current figures still need to confirm the stage of the theme thesis');
    if (lane === 'research') reasons.push('Sales are accelerating, profitability is positive, and theme research indicates tight supply');

    const idea: DemandIdea = {
      market, ticker: c.t, company: c.n, industry: c.ind,
      exchange: row.exch?.includes('NSE') ? 'NSE' : row.exch?.[0],
      quarter: row.q ?? null,
      facts: { mc: c.mc, revQ: c.revQ, revA: c.revA, epsQ: c.epsQ, opm, fcfm: c.fcfm, pe: c.pe, p3m: c.p3m ?? null, p1y: c.p1y },
      acceleration, liquidity, peers: peerEvidence, lane, thesis, reasons, risks,
    };
    if (isLookup) lookup = idea;
    if (!eligible) continue;
    counts[lane]++;
    const strength = Math.min(60, Math.max(-30, acceleration ?? 0)) +
      Math.min(25, Math.max(-15, c.revQ ?? 0) / 2) +
      (earnings ? 12 : 0) + (liquid ? 5 : 0) + (supply ? 15 : 0) -
      (peerEvidence ? 0 : 4) - risks.length * 3;
    shortlist.push({ idea, strength });
  }
  const laneOrder = Object.keys(DEMAND_LANES) as DemandLane[];
  shortlist.sort((a, b) => b.strength - a.strength || a.idea.ticker.localeCompare(b.idea.ticker));
  // Keep the research, watch, and deterioration views usable even when the
  // broad snapshot produces many rows in one group.
  const ideas = laneOrder.flatMap(lane => shortlist.filter(p => p.idea.lane === lane).slice(0, 18).map(p => p.idea));
  return { market, snapshotAt, snapshotStale, researchAt, researchCurrent, covered: found.size, counts, ideas, lookup };
}

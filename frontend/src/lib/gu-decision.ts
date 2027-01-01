// zzz1330 — THE GUIDANCE BET (pure). The focus list had three good parts (Sky Gold: can the business carry the plan; Opportunity: how
// much does it change profit; fair value) but every row still ended as "WATCH", and a guide from a document 4 months old ranked like
// a fresh one. A guidance investor asks five questions, in this order:
//   1. Is the guidance still CURRENT? (a newer results quarter has come out since the document → re-confirm before acting)
//   2. Is the company DELIVERING it? (the quarters reported since, against the guided rate: ahead / on track / behind)
//      — "ahead of its own guide" is the classic set-up before a raise; "behind" is the classic set-up before a cut.
//   3. Is the business good enough to carry it? (Sky Gold band)
//   4. What does the price already assume? (P/E ÷ guided EPS growth = PEG, and the model fair value)
//   5. So what do I do — and what would make me stop? (a plain plan: starter / add / exit, with the exact trigger)
// This module answers them from what the page already holds. It never reads a price for the business questions, and it says
// "not known" instead of guessing. The decision is a research priority, not advice.
import type { FocusRow } from './gu-focus';
import type { SkyFacts } from './gu-skygold-facts';
import type { SkyScore } from './gu-skygold-score';
import type { FvResult } from './gu-fair-value';
import { statedRange, type Opportunity } from './gu-opportunity';

import { guidedYear } from './gu-guide-growth';
import { overallScore } from './gu-overall';
import type { TrackRecord } from '@/lib/gu-track-record';
export type Delivery = 'AHEAD' | 'ON_TRACK' | 'BEHIND' | 'FAR_BEHIND' | 'UNKNOWN';
export type Decision = 'TOP' | 'GOOD_WAIT_PRICE' | 'RECHECK' | 'WATCH' | 'BEHIND_PLAN' | 'WEAK';
export interface GuDecision {
  /** zzz1332: guidance track record over 2 years (raised / repeated / cut, finished years delivered or missed); null when not read */ track?: TrackRecord | null;
  decision: Decision; conviction: number;
  delivery: Delivery; deliveryText: string;
  fresh: { docAgeDays: number | null; newerQuarter: string | null; text: string; stale: boolean };
  peg: number | null; pegText: string | null;
  plan: string; reasons: string[];
}
export const DECISION_META: Record<Decision, { label: string; color: string; order: number; help: string }> = {
  TOP: { label: '★ Top setup', color: 'var(--mc-bullish)', order: 0, help: 'current guidance, being delivered, a business that can carry it, a price that does not already assume it' },
  GOOD_WAIT_PRICE: { label: 'Good — price ahead', color: '#B7791F', order: 1, help: 'guidance and delivery good, but the price already assumes much of it' },
  RECHECK: { label: 'Re-confirm', color: 'var(--mc-cyan)', order: 2, help: 'Check the latest filing, target date and evidence before acting.' },
  WATCH: { label: 'Watch', color: 'var(--mc-text-2)', order: 3, help: 'interesting, but one of the five questions is open' },
  BEHIND_PLAN: { label: 'Behind plan', color: 'var(--mc-bearish)', order: 4, help: 'cumulative results are well behind the current guided rate' },
  WEAK: { label: 'Weak business', color: 'var(--mc-text-2)', order: 5, help: 'the business does not show it can carry the plan (Sky Gold weak)' },
};

const MON: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** 'Sep 2026' → the last day of that month (UTC ms). */
export function periodEndMs(p: string | null | undefined): number | null {
  const m = /^([A-Za-z]{3})[a-z]*\s+(\d{4})$/i.exec(p?.trim() || ''); if (!m) return null;
  const mo = MON[m[1].toLowerCase()]; if (mo == null) return null;
  return Date.UTC(+m[2], mo + 1, 0);
}
const r1 = (v: number) => Math.round(v * 10) / 10;
const sg = (v: number) => `${v >= 0 ? '+' : ''}${r1(v)}%`;
const multi = (r: FocusRow) => r.growthCohort === 'MULTI_YEAR_CAGR' || /\b(CAGR|multi[- ]?year|[2-9] years?)\b/i.test([r.growth, r.growthPeriod].join(' '));
const derived = (r: FocusRow) => r.growthType === 'DERIVED' || r.growthTrust === 'derived' || /^(Derived|Implied|Calculated)/i.test(r.growthWording ?? '');
const guideDate = (r: FocusRow) => r.growthDate || (r.growthPct == null ? r.raiseDate : null) || null;
const mismatched = (r: FocusRow, f: SkyFacts | null) => !!f && (r.market !== f.market || (!!r.ticker && !!f.ticker && r.ticker !== f.ticker));
const fiscalEnd = (r: FocusRow, f: SkyFacts | null): number | null => {
  const year = guidedYear(r.growthPeriod, r.market);
  const month = f?.fyEndMonth ?? (r.market === 'IN' ? 3 : null);
  if (!year || !month || month > 12 || month < 1 || !Number.isInteger(month) || multi(r)) return null;
  if (/^CY/i.test(r.growthPeriod?.trim() ?? '') && month !== 12) return null;
  return Date.UTC(year, month, 0);
};
const dayOf = (s?: string | null): number | null => {
  const t = Date.parse(s ?? '');
  return s && Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s.slice(0, 10) ? t : null;
};
const unknown = (text: string) => ({ d: 'UNKNOWN' as const, text });

/** A quarterly print alone does not establish progress towards a full-year guide.
 * Keep arithmetic visible even for dated guides. guDecision withholds their score. */
export function deliveryOf(r: FocusRow, f: SkyFacts | null, opp: Opportunity | null, docDate: string | null, now?: Date): { d: Delivery; text: string } {
  const G = r.growthPct;
  if (G == null || !Number.isFinite(G)) return unknown('No guided growth rate to check.');
  if (r.growthVerification === 'contradicted') return unknown('A newer filing contradicts this target. Check the original wording.');
  if (multi(r)) return unknown('Multi-year target. Compare annual results with the starting year and target year. One quarter cannot establish delivery.');
  if (mismatched(r, f)) return unknown('Company or market mismatch.');
  if (r.growthOpen) return unknown('Open-ended guidance. Verify the bound before comparing progress.');
  const metric = r.growthMetric ?? '';
  const key = /^(REVENUE|REVENUE_GROWTH)$/.test(metric) ? 'sales' : /^(PAT|NET_PROFIT)$/.test(metric) ? 'pat' : null;
  if (!key || /\b(organic|adjusted|constant currency|segment|standalone|non-gaap)\b/i.test(r.growth ?? '')) {
    return unknown(`A matching ${metric.replace(/_/g, ' ') || 'financial'} series is required to assess delivery.`);
  }
  const end = fiscalEnd(r, f);
  if (end == null) return unknown('A matching financial year is required to check this target.');
  if (now && now.getTime() >= end + 86_400_000) return unknown('The guided year has ended. Compare the full-year figures.');
  const req = opp?.required;
  if (!req?.computed) return unknown(req?.reason || 'Waiting for comparable year-to-date results. One quarter cannot establish delivery.');
  const { quartersDone: n, pacePct: pace, needPct: need } = req;
  if ((req.metric && req.metric !== key) || pace == null || need == null || !Number.isFinite(pace) || !Number.isFinite(need) || !n || ![1, 2, 3].includes(n)) {
    return unknown('The metric or period does not match the guide.');
  }
  const fy = new Date(end);
  const expected = Date.UTC(fy.getUTCFullYear(), fy.getUTCMonth() + 1 - (4 - n) * 3, 0);
  if ((f?.period && periodEndMs(f.period) !== expected) || (now && expected > now.getTime()) || (dayOf(docDate) ?? 0) > end) {
    return unknown('Reported quarters and the target year do not line up.');
  }
  const range = statedRange(r, G);
  if (!range && r.growthLow != null && r.growthHigh != null && r.growthLow !== r.growthHigh) return unknown('Check the target range and midpoint.');
  const [low, high] = range ?? [G, G];
  const target = range ? `${sg(low)} to ${sg(high)}` : sg(G);
  const gap = pace < low ? `${r1(low - pace)} pp below ${range ? 'the floor' : 'target pace'}`
    : pace > high ? `${r1(pace - high)} pp above ${range ? 'the ceiling' : 'target pace'}` : range ? 'inside range' : 'at target pace';
  const rest = n === 2 ? 'H2' : n === 3 ? 'Q4' : 'Q2–Q4';
  const amount = req.remaining != null && Number.isFinite(req.remaining) && req.remaining > 0 && req.unit
    ? ` (${req.unit === '₹ Cr' ? '₹' : '$'}${r1(req.remaining)}${req.unit === '₹ Cr' ? ' Cr' : 'M'}${range ? ' at midpoint' : ''})` : '';
  const hurdle = range && req.needLowPct != null && req.needHighPct != null
    ? `${sg(req.needLowPct)} to ${sg(req.needHighPct)} (midpoint ${sg(need)})`
    : `${sg(need)}${range ? ' for midpoint' : ''}`;
  const tail = !range && req.remaining != null && req.remaining <= 0 ? 'YTD amount already covers the annual target.' : `${rest} needs ${hurdle}${amount}`;
  const text = `${['', 'Q1', 'H1', '9M'][n]} ${r.growthPeriod} ${key === 'pat' ? 'PAT' : 'sales'} ${sg(pace)} vs ${derived(r) ? 'implied ' : ''}${target} · ${gap} · ${tail}`;
  if (n === 1) return unknown(`${text} · One quarter only.`);
  // A steep midpoint hurdle alone cannot establish that the bottom of the range is far out of reach.
  const d: Delivery = pace >= high + 5 ? 'AHEAD' : pace >= low - (range ? 0 : 5) ? 'ON_TRACK'
    : !range && req.far ? 'FAR_BEHIND' : 'BEHIND';
  return { d, text };
}

export function freshnessOf(r: FocusRow, f: SkyFacts | null, now: Date): GuDecision['fresh'] {
  const stamp = dayOf(guideDate(r)), today = now.getTime();
  const age = stamp != null && stamp <= today ? Math.floor((today - stamp) / 86_400_000) : null;
  const qEnd = periodEndMs(f?.period);
  const newer = qEnd != null && qEnd <= today && stamp != null && qEnd > stamp && !mismatched(r,f) ? f!.period : null;
  const end = fiscalEnd(r, f);
  const cut = dayOf(r.cutDate);
  const issue = age == null ? 'Check the guidance date'
    : mismatched(r, f) ? 'Financials do not match the company'
    : end != null && today >= end + 86_400_000 ? 'Target year ended. Check final results'
    : cut != null && cut <= today && cut >= stamp! ? `Guidance cut on ${r.cutDate}. Check which target changed`
    : r.growthVerification === 'contradicted' ? 'Contradicted by filing. Check the original document'
    : newer ? `${newer} results are out since the document`
    : r.growthVerification && r.growthVerification !== 'primary_verified' ? r.growthWording || `Verification due (${r.growthVerification.replace(/_/g, ' ')})`
    : r.growthTrust === 'partial' || r.growthTrust === 'claimsAwaiting' || (r.aiAdded && !r.growthVerification) ? 'Check the target against the filing'
    : r.growthStale || r.growthFreshness === 'STALE' || age > 75 ? 'Re-confirm guidance with the newest filing' : null;
  const text = [age == null ? null : `Guidance ${age} days old`, issue].filter(Boolean).join(' · ');
  return { docAgeDays: age, newerQuarter: newer, text, stale: !!issue };
}

export function guDecision(r: FocusRow, f: SkyFacts | null, sky: SkyScore | null, fv: FvResult | null, opp: Opportunity | null, opts: { multibagger?: number | null; rewarded?: boolean; now?: Date; track?: TrackRecord | null } = {}): GuDecision {
  const now = opts.now ?? new Date();
  const fresh = freshnessOf(r, f, now);
  const check = deliveryOf(r, f, opp, guideDate(r), now);
  const delivery = fresh.stale ? 'UNKNOWN' : check.d;
  const deliveryText = fresh.stale && check.d !== 'UNKNOWN' ? `Prior target only · ${check.text}` : check.text;
  const G = r.growthPct;
  const pe = fv?.marketPe ?? f?.pe ?? null;
  const eps = r.growthMetric === 'EPS' && !r.growthOpen && r.growthTrust === 'verified' && r.growthType === 'EXPLICIT'
    && !fresh.stale && fiscalEnd(r, f) != null && !derived(r) && !/\b(adj\.?|adjusted|non-gaap)\b/i.test(r.growth ?? '');
  const peg = eps && pe != null && Number.isFinite(pe) && pe > 0 && G != null && Number.isFinite(G) && G > 0 && !statedRange(r,G) ? r1(pe / G) : null;
  const pegText = peg != null ? `P/E ${r1(pe!)} ÷ guided EPS growth ${sg(G!)} = PEG ${peg}`
    : pe != null && pe <= 0 ? 'P/E is not meaningful with non-positive earnings.'
    : pe != null && G != null ? 'PEG needs a current, verified annual EPS growth rate.' : null;
  const up = fv?.ok && fv.base ? fv.base.upsidePct : null;
  const skyS = sky?.score ?? null;
  const reasons: string[] = [];

  // zzz1430 — conviction (sort key) = the overall score (Sky Gold 40 · Multibagger 35 · price against peers 25), moved by what happened since the
  // guide: delivery −15…+5, an old guide −3, already risen −4, track record −8…+5. Before, delivery and freshness made up 40 of 100 points
  // while the parts with a tested link made up 50, and on 101 real raises its order was half as good as Sky Gold's own.
  const all = overallScore(skyS, opts.multibagger ?? null, f?.peer?.gapPct ?? null);
  const delPts: Record<Delivery, number> = { AHEAD: 5, ON_TRACK: 3, UNKNOWN: 0, BEHIND: -5, FAR_BEHIND: -15 };
  let c = (all?.score ?? skyS ?? 35) + delPts[delivery] - (fresh.stale ? 3 : 0);
  if (opts.rewarded) c -= 4;
  // zzz1332: a company that delivers what it guides earns trust; one that cuts or misses loses it
  const tl = opts.track?.label;
  if (tl === 'RELIABLE') c += 5; else if (tl === 'UNRELIABLE') c -= 8;
  const conviction = Math.round(Math.max(0, Math.min(100, c)));

  let decision: Decision;
  const goodDelivery = delivery === 'AHEAD' || delivery === 'ON_TRACK';
  const gap = f?.peer?.gapPct ?? null, priced = gap != null ? gap < -35 : (up != null && up < -15) || (peg != null && peg > 2.5);   // zzz1430: comparable companies decide when known
  if (fresh.stale) decision = 'RECHECK';
  else if (delivery === 'FAR_BEHIND') decision = 'BEHIND_PLAN';
  else if (skyS != null && skyS < 45) decision = 'WEAK';
  else if (goodDelivery && (skyS ?? 0) >= 65 && !priced && (gap != null || up == null || up >= 0 || (peg != null && peg <= 1.5)) && tl !== 'UNRELIABLE') decision = 'TOP';
  else if (goodDelivery && (skyS ?? 0) >= 55 && priced) decision = 'GOOD_WAIT_PRICE';
  else decision = 'WATCH';

  reasons.push(deliveryText);
  if (skyS != null) reasons.push(`business check (Sky Gold) ${skyS}${sky?.band ? ' ' + sky.band : ''}`);
  if (pegText) reasons.push(pegText);
  if (up != null) reasons.push(`fair value ${up >= 0 ? '+' : ''}${Math.round(up)}% from the price`);
  reasons.push(fresh.text);
  if (opts.track && tl !== 'NEW') reasons.push(opts.track.text);
  if (opts.rewarded) reasons.push('already rewarded — the price has run; a pullback entry is safer');

  const exit = 'Stop / exit if guidance is cut, if cumulative figures fall well behind the guided rate, or if cash stops following profit.';
  const plan = decision === 'TOP' ? `Starter position (about a third) now; add a third when the next quarter keeps the guided pace; full size only after the company raises or meets its guide. ${exit}`
    : decision === 'GOOD_WAIT_PRICE' ? `Keep on the list and wait: a better entry comes from a pullback or from earnings catching up with the price. ${exit}`
    : decision === 'RECHECK' ? 'Read the newest filing and verify the metric, period and range. Check whether management repeated, raised or withdrew the target.'
    : decision === 'BEHIND_PLAN' ? 'Check the remaining growth hurdle against seasonality and the next cumulative results. Watch for a revised target.'
    : decision === 'WEAK' ? 'The plan is bigger than what the business shows (margins, returns, cash or debt). Wait for the figures to improve.'
    : 'Check cumulative results for the same metric and period before judging delivery.';
  return { decision, conviction, delivery, deliveryText, fresh, peg, pegText, plan, reasons, track: opts.track ?? null };
}

export const DELIVERY_META: Record<Delivery, { label: string; color: string }> = {
  AHEAD: { label: '▲ Ahead of guide', color: 'var(--mc-bullish)' }, ON_TRACK: { label: '● On track', color: 'var(--mc-bullish)' },
  BEHIND: { label: '▼ Behind', color: '#B7791F' }, FAR_BEHIND: { label: '▼▼ Far behind', color: 'var(--mc-bearish)' }, UNKNOWN: { label: '? Not yet checkable', color: 'var(--mc-text-2)' },
};

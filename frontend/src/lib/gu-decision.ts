// zzz1330 — THE GUIDANCE BET (pure). The focus list had three good parts (Sky Gold: can the business carry the plan; Opportunity: how
// much does it change profit; fair value) but every row still ended as "WATCH", and a guide from a document 4 months old ranked like
// a fresh one. A guidance investor asks five questions, in this order:
//   1. Is the guidance still CURRENT? (a newer results quarter has come out since the document → re-confirm before acting)
//   2. Is the company DELIVERING it? (the quarters reported since, against the guided rate: ahead / on track / behind)
//      — "ahead of its own guide" is the classic set-up before a raise; "behind" is the classic set-up before a cut.
//   3. Is the business good enough to carry it? (Sky Gold band)
//   4. What does the price already assume? (P/E ÷ guided growth = PEG, and the model fair value)
//   5. So what do I do — and what would make me stop? (a plain plan: starter / add / exit, with the exact trigger)
// This module answers them from what the page already holds. It never reads a price for the business questions, and it says
// "not known" instead of guessing. The decision is a research priority, not advice.
import type { FocusRow } from './gu-focus';
import type { SkyFacts } from './gu-skygold-facts';
import type { SkyScore } from './gu-skygold-score';
import type { FvResult } from './gu-fair-value';
import type { Opportunity } from './gu-opportunity';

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
  TOP: { label: '★ Top setup', color: '#047857', order: 0, help: 'current guidance, being delivered, a business that can carry it, a price that does not already assume it' },
  GOOD_WAIT_PRICE: { label: 'Good — price ahead', color: '#B45309', order: 1, help: 'guidance and delivery good, but the price already assumes much of it' },
  RECHECK: { label: 'Re-confirm', color: '#2563EB', order: 2, help: 'newer results are out since the guidance document — read the newest call before acting' },
  WATCH: { label: 'Watch', color: '#6B7280', order: 3, help: 'interesting, but one of the five questions is open' },
  BEHIND_PLAN: { label: 'Behind plan', color: '#DC2626', order: 4, help: 'the reported quarters are well behind the guided rate, or guidance was cut' },
  WEAK: { label: 'Weak business', color: '#9CA3AF', order: 5, help: 'the business does not show it can carry the plan (Sky Gold weak)' },
};

const MON: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** 'Sep 2026' → the last day of that month (UTC ms). */
export function periodEndMs(p: string | null | undefined): number | null {
  const m = /([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(p || ''); if (!m) return null;
  const mo = MON[m[1].toLowerCase()]; if (mo == null) return null;
  return Date.UTC(+m[2], mo + 1, 0);
}
const r1 = (v: number) => Math.round(v * 10) / 10;
const sg = (v: number) => `${v >= 0 ? '+' : ''}${r1(v)}%`;
const PROFIT = /PAT|NET_PROFIT|EPS|EBITDA|EBIT/;

export function deliveryOf(r: FocusRow, f: SkyFacts | null, opp: Opportunity | null, docDate: string | null): { d: Delivery; text: string } {
  const G = r.growthPct;
  if (r.cutDate) return { d: 'FAR_BEHIND', text: `guidance cut on ${r.cutDate}` };
  if (G == null || !Number.isFinite(G)) return { d: 'UNKNOWN', text: 'no guided growth rate to check against' };
  const req = opp?.required;
  if (req?.computed && req.pacePct != null && req.needPct != null) {
    const pace = req.pacePct, need = req.needPct;
    const d: Delivery = req.far ? 'FAR_BEHIND' : pace >= G + 5 ? 'AHEAD' : pace >= G - 5 || need - pace <= 5 ? 'ON_TRACK' : 'BEHIND';
    return { d, text: `${req.quartersDone} quarter${req.quartersDone === 1 ? '' : 's'} of the guided year: ${sg(pace)} vs ${sg(G)} guided${d === 'AHEAD' ? ' — running ahead of its own guide' : d === 'ON_TRACK' ? ' — on track' : `; needs ${sg(need)} in the rest of the year`}` };
  }
  // otherwise the latest reported quarter, only when it came out AFTER the guidance document (it is then a real check)
  const qEnd = periodEndMs(f?.period), dd = docDate ? Date.parse(docDate) : NaN;
  const profit = PROFIT.test(String(r.growthMetric || ''));
  const v = profit ? f?.patYoyQ : f?.salesYoyQ;
  if (v == null || !Number.isFinite(v) || qEnd == null) return { d: 'UNKNOWN', text: 'no reported quarter to check against yet' };
  if (Number.isFinite(dd) && qEnd < dd - 100 * 86_400_000) return { d: 'UNKNOWN', text: 'no quarter reported since the guidance' };
  const multi = r.growthCohort === 'MULTI_YEAR_CAGR';
  const d: Delivery = v >= G + 5 ? 'AHEAD' : v >= G - (multi ? 10 : 5) ? 'ON_TRACK' : v >= 0.5 * G ? 'BEHIND' : 'FAR_BEHIND';
  return { d, text: `latest quarter (${f!.period}) ${profit ? 'profit' : 'sales'} ${sg(v)} vs ${sg(G)} guided${multi ? ' a year' : ''}${d === 'AHEAD' ? ' — ahead' : d === 'ON_TRACK' ? ' — on track' : d === 'BEHIND' ? ' — behind' : ' — far behind'} (one quarter is noisy)` };
}

export function freshnessOf(r: FocusRow, f: SkyFacts | null, now: Date): GuDecision['fresh'] {
  const docDate = r.raiseDate || r.growthDate || null;
  const age = docDate ? Math.floor((now.getTime() - Date.parse(docDate)) / 86_400_000) : null;
  const qEnd = periodEndMs(f?.period);
  // a quarter that ended after the document date was reported after it (results come 4–8 weeks after the quarter end)
  const newer = qEnd != null && docDate && qEnd > Date.parse(docDate) ? f!.period : null;
  const stale = !!newer || (age != null && age > 75);
  const text = age == null ? 'document date not known'
    : newer ? `guidance from ${age} days ago; ${newer} results are out since — the newest call may restate or change it`
    : age > 75 ? `guidance ${age} days old — older than one results season` : `guidance ${age} days old`;
  return { docAgeDays: age, newerQuarter: newer, text, stale };
}

export function guDecision(r: FocusRow, f: SkyFacts | null, sky: SkyScore | null, fv: FvResult | null, opp: Opportunity | null, opts: { rewarded?: boolean; now?: Date; track?: TrackRecord | null } = {}): GuDecision {
  const now = opts.now ?? new Date();
  const fresh = freshnessOf(r, f, now);
  const { d: delivery, text: deliveryText } = deliveryOf(r, f, opp, r.raiseDate || r.growthDate || null);
  const G = r.growthPct;
  const pe = fv?.marketPe ?? f?.pe ?? null;
  const peg = pe != null && pe > 0 && G != null && G > 0 ? r1(pe / G) : null;
  const pegText = peg == null ? (pe != null && pe <= 0 ? 'no profit yet — P/E not meaningful' : null) : `P/E ${r1(pe!)} ÷ guided growth ${r1(G!)} = PEG ${peg}${peg <= 1 ? ' (cheap for the growth)' : peg <= 1.5 ? ' (fair)' : peg <= 2.5 ? ' (full)' : ' (the price assumes more than the guide)'}`;
  const up = fv?.ok && fv.base ? fv.base.upsidePct : null;
  const skyS = sky?.score ?? null;
  const reasons: string[] = [];

  // conviction (sort key): delivery 30 · business 30 · valuation 20 · freshness 10 · guidance quality 10
  const delPts: Record<Delivery, number> = { AHEAD: 30, ON_TRACK: 24, UNKNOWN: 10, BEHIND: 5, FAR_BEHIND: 0 };
  let c = delPts[delivery];
  c += skyS == null ? 9 : (skyS / 100) * 30;
  const valPts = up == null && peg == null ? 8 : Math.max(up == null ? 0 : up >= 30 ? 20 : up >= 0 ? 14 : up >= -20 ? 7 : 0, peg == null ? 0 : peg <= 1 ? 18 : peg <= 1.5 ? 13 : peg <= 2.5 ? 6 : 0);
  c += valPts;
  c += fresh.docAgeDays == null ? 3 : fresh.newerQuarter && (delivery === 'AHEAD' || delivery === 'ON_TRACK') ? 8 : fresh.docAgeDays <= 45 ? 10 : fresh.docAgeDays <= 90 ? 6 : 2;
  c += r.raised && !r.smallRaise ? 10 : r.growthTrust === 'verified' && (r.growthType == null || r.growthType === 'EXPLICIT') ? 6 : 2;
  if (opts.rewarded) c -= 4;
  // zzz1332: a company that delivers what it guides earns trust; one that cuts or misses loses it
  const tl = opts.track?.label;
  if (tl === 'RELIABLE') c += 5; else if (tl === 'UNRELIABLE') c -= 8;
  const conviction = Math.round(Math.max(0, Math.min(100, c)));

  let decision: Decision;
  const goodDelivery = delivery === 'AHEAD' || delivery === 'ON_TRACK';
  const priced = (up != null && up < -15) || (peg != null && peg > 2.5);
  if (r.cutDate || delivery === 'FAR_BEHIND') decision = 'BEHIND_PLAN';
  else if (skyS != null && skyS < 45) decision = 'WEAK';
  else if (delivery === 'UNKNOWN' && fresh.stale) decision = 'RECHECK';
  else if (goodDelivery && (skyS ?? 0) >= 65 && !priced && (up == null || up >= 0 || (peg != null && peg <= 1.5)) && tl !== 'UNRELIABLE') decision = 'TOP';
  else if (goodDelivery && (skyS ?? 0) >= 55 && priced) decision = 'GOOD_WAIT_PRICE';
  else if (delivery === 'BEHIND') decision = fresh.stale ? 'RECHECK' : 'WATCH';
  else decision = 'WATCH';

  reasons.push(deliveryText);
  if (skyS != null) reasons.push(`business check (Sky Gold) ${skyS}${sky?.band ? ' ' + sky.band : ''}`);
  if (pegText) reasons.push(pegText);
  if (up != null) reasons.push(`model fair value ${up >= 0 ? '+' : ''}${Math.round(up)}% from the price`);
  reasons.push(fresh.text);
  if (opts.track && tl !== 'NEW') reasons.push(opts.track.text);
  if (opts.rewarded) reasons.push('already rewarded — the price has run; a pullback entry is safer');

  const exit = 'Stop / exit if guidance is cut, if two reported quarters run well behind the guided rate, or if cash stops following profit.';
  const plan = decision === 'TOP' ? `Starter position (about a third) now; add a third when the next quarter keeps the guided pace; full size only after the company raises or meets its guide. ${exit}`
    : decision === 'GOOD_WAIT_PRICE' ? `Keep on the list and wait: a better entry comes from a pullback or from earnings catching up with the price (PEG under ~1.5). ${exit}`
    : decision === 'RECHECK' ? 'Read the newest results call / presentation first (🤖 AI check can do it): is the guidance repeated, raised or quietly dropped? Act only on the newest word.'
    : decision === 'BEHIND_PLAN' ? 'No new money: the company is behind its own plan. It returns to the list only when a quarter catches up or guidance is reset to a level it is beating.'
    : decision === 'WEAK' ? 'The plan is bigger than what the business shows (margins, returns, cash or debt). Wait for the figures to improve.'
    : 'Track the next quarter against the guided rate; it decides between "top setup" and "behind plan".';
  return { decision, conviction, delivery, deliveryText, fresh, peg, pegText, plan, reasons, track: opts.track ?? null };
}

export const DELIVERY_META: Record<Delivery, { label: string; color: string }> = {
  AHEAD: { label: '▲ Ahead of guide', color: '#047857' }, ON_TRACK: { label: '● On track', color: '#059669' },
  BEHIND: { label: '▼ Behind', color: '#B45309' }, FAR_BEHIND: { label: '▼▼ Far behind', color: '#DC2626' }, UNKNOWN: { label: '? Not yet checkable', color: '#6B7280' },
};

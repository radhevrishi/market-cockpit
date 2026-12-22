// zzz1430 — every score of one guidance name, worked out in one place. The Focus list, the Raise board and the tests call this function, so the same
// company never shows two different numbers. Order matters: figures → growth of the guide → Sky Gold → fair value → Opportunity → decision → Multibagger
// (reads the delivery) → decision again (reads the Multibagger score). Pure.
import type { AiEvidence } from './gu-ai-check';
import { guDecision, type GuDecision } from './gu-decision';
import { fairPrice } from './gu-fair-price';
import type { FvResult } from './gu-fair-value';
import type { FocusRow } from './gu-focus';
import { scoreRow } from './gu-guide-growth';
import { multibaggerScore, type MbRadar, type Multibagger } from './gu-multibagger';
import { opportunityScore, type Opportunity } from './gu-opportunity';
import { overallScore, type Overall } from './gu-overall';
import type { SkyFacts } from './gu-skygold-facts';
import { guidanceOfRow, skyGoldScore, type SkyScore } from './gu-skygold-score';
import type { TrackRecord } from './gu-track-record';

export interface ScoreBundle { row: FocusRow; facts: SkyFacts | null; sky: SkyScore; fv: FvResult; opp: Opportunity; mb: Multibagger; dec: GuDecision; overall: Overall | null }
export interface ScoreContext { ai?: AiEvidence | null; rewarded?: boolean; track?: TrackRecord | null; radar?: MbRadar | null; now?: Date }
export function scoreAll(row0: FocusRow, facts: SkyFacts | null, x: ScoreContext = {}): ScoreBundle {
  const now = x.now ?? new Date(), row = scoreRow(row0, facts), sky = skyGoldScore(guidanceOfRow(row, now), facts, x.ai ?? null), fv = fairPrice(row, facts), opp = opportunityScore(row, facts, fv);
  const o = { rewarded: x.rewarded === true, now, track: x.track ?? null }, first = guDecision(row, facts, sky, fv, opp, o);
  const mb = multibaggerScore({ row, facts, decision: first, sky, fvUpsidePct: fv.ok && fv.base ? fv.base.upsidePct : null, rewarded: o.rewarded, radar: x.radar ?? null });
  return { row, facts, sky, fv, opp, mb, dec: guDecision(row, facts, sky, fv, opp, { ...o, multibagger: mb.score }), overall: overallScore(sky.score, mb.score, facts?.peer?.gapPct) };
}

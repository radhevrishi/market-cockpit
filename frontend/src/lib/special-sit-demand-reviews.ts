import { validFor } from './instrument-id';
import type { ChokeRegion } from './choke-themes/core';

const PREFIX = 'mc:specsit:demand-review:v1:';
export const DEMAND_REVIEW_DECISIONS = ['shortlist', 'reviewed', 'pass'] as const;
export type DemandDecision = typeof DEMAND_REVIEW_DECISIONS[number];

export interface DemandReview {
  market: ChokeRegion;
  ticker: string;
  company: string;
  decision: DemandDecision;
  evidenceUrl: string;
  nextCheck: string;
  notes: string;
  updatedAt: string;
}

export const demandIdeaKey = ({ market, ticker }: Pick<DemandReview, 'market' | 'ticker'>) => `${market}:${ticker}`;

export function evidenceLink(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function readDemandReviews(storage: Pick<Storage, 'getItem' | 'key' | 'length'>): DemandReview[] {
  const reviews: DemandReview[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    try {
      const row = JSON.parse(storage.getItem(key) ?? 'null') as DemandReview | null;
      if (!row || (row.market !== 'IN' && row.market !== 'US') || typeof row.ticker !== 'string'
        || !validFor(row.market, row.ticker) || key !== PREFIX + demandIdeaKey(row)
        || !DEMAND_REVIEW_DECISIONS.includes(row.decision) || typeof row.company !== 'string'
        || typeof row.nextCheck !== 'string' || typeof row.notes !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))) continue;
      reviews.push({ ...row, evidenceUrl: evidenceLink(row.evidenceUrl) ?? '' });
    } catch { /* Continue past a damaged browser record. */ }
  }
  return reviews.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function saveDemandReview(storage: Pick<Storage, 'setItem'>, review: DemandReview) {
  storage.setItem(PREFIX + demandIdeaKey(review), JSON.stringify(review));
}

export function isDemandReviewKey(key: string | null): boolean {
  return key == null || key.startsWith(PREFIX);
}

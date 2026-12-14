// zzz1375 — Home "Long-runway special situations": the best names from Special Situations that can run for years.
// No new scoring: it reads the Event Radar's own result (lib/multibagger-radar: bucket, research priority, evidence, duration)
// and keeps only what that logic already calls long-running — duration 2–5 years (structural) or potentially
// transformational, or the "Multibagger / structural" bucket (long-duration structural opportunities). Order = the radar's
// own order (priority, then evidence, then duration, then recency). Small & mid only (India ≤ ₹30,000 Cr, USA ≤ $10B);
// a name whose size is unknown stays, labelled. One row per company. Price is never used.
import type { RadarItem, RadarBucket } from './multibagger-radar-types';
import { BUCKET_LABEL, DURATION_LABEL, KIND_LABEL, PRIORITY_LABEL, EVIDENCE_LABEL } from './multibagger-radar-types';

export const LR_MAX_CAP = { IN: 30_000, US: 10_000 } as const;   // ₹ crore / $ million
const SKIP_BUCKETS = new Set<RadarBucket>(['NOISE', 'TECHNICAL', 'CORPORATE_ACTION']);

export interface LongRunwayRow {
  ticker: string; company: string; region: 'IN' | 'US' | 'GLOBAL';
  bucket: string; kind: string; priority: string; priorityKey: string; evidence: string; evidenceKey: string;
  duration: string; durationCode: number | null; durationBasis: string; durationEvidence: string;
  event: string; why: string; next: string | null; breaks: string[]; publishedAt: string | null; sourceUrl: string | null;
  mcap: number | null; feedEventId: string | null; stage: string | null;
}

/** Is this radar item a long-running opportunity, by the radar's own reads? */
export function isLongRunway(i: Pick<RadarItem, 'bucket' | 'priority' | 'lowSignal' | 'duration' | 'evidence' | 'ticker'> & { quarantineReason?: unknown; durationOverstated?: boolean }): boolean {
  if (!i.ticker || i.priority === 'EXCLUDE' || i.lowSignal || i.quarantineReason || SKIP_BUCKETS.has(i.bucket)) return false;
  if (i.evidence?.status === 'DISPROVED' || i.durationOverstated) return false;
  const code = i.duration?.code ?? null;
  return (code != null && code >= 4) || i.bucket === 'MULTIBAGGER';
}

export function pickLongRunway(items: ReadonlyArray<RadarItem>, capOf: (ticker: string, region: string) => number | null, max = 12): { rows: LongRunwayRow[]; largeLeftOut: number; considered: number } {
  const seen = new Set<string>();
  const rows: LongRunwayRow[] = [];
  let largeLeftOut = 0, considered = 0;
  for (const i of items) {
    if (!isLongRunway(i as any)) continue;
    const key = `${i.region}:${String(i.ticker).toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    considered++;
    const mcap = i.region === 'IN' || i.region === 'US' ? capOf(String(i.ticker).toUpperCase(), i.region) : null;
    if (mcap != null && (i.region === 'IN' || i.region === 'US') && mcap > LR_MAX_CAP[i.region]) { largeLeftOut++; continue; }
    if (rows.length >= max) continue;
    const code = i.duration?.code ?? null;
    rows.push({
      ticker: String(i.ticker).toUpperCase(), company: i.company, region: i.region,
      bucket: BUCKET_LABEL[i.bucket] || i.bucket, kind: KIND_LABEL[(i.subKind || i.kind) as keyof typeof KIND_LABEL] || String(i.kind),
      priority: PRIORITY_LABEL[i.priority], priorityKey: i.priority,
      evidence: EVIDENCE_LABEL[i.evidence.status] || i.evidence.status, evidenceKey: i.evidence.status,
      duration: code != null ? DURATION_LABEL[code as keyof typeof DURATION_LABEL] : 'structural (not dated)', durationCode: code,
      durationBasis: i.duration?.basis || 'none', durationEvidence: String(i.duration?.evidence || '').slice(0, 220),
      event: String(i.event || '').slice(0, 220), why: String(i.priorityReason || i.whyItMatters || '').slice(0, 260),
      next: i.proof?.what ? `${i.proof.what}${i.proof.when ? ` (${i.proof.when})` : ''}`.slice(0, 200) : null,
      breaks: (i.breakConditions || []).slice(0, 2).map((b) => String(b).slice(0, 140)),
      publishedAt: i.publishedAt, sourceUrl: i.sourceUrl, mcap, feedEventId: i.feedEventId,
      stage: i.stageLabel ? `${i.stageNumber ?? ''}${i.stageNumber != null ? '/7 · ' : ''}${i.stageLabel}` : null,
    });
  }
  return { rows, largeLeftOut, considered };
}

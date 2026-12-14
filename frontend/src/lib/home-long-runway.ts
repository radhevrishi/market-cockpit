// zzz1375 — Home "Long-runway special situations": the best names from Special Situations that can run for years.
// No new scoring: it reads the Event Radar's own result (lib/multibagger-radar: bucket, research priority, evidence, duration)
// and keeps only what that logic already calls long-running — duration 2–5 years (structural) or potentially
// transformational, or the "Multibagger / structural" bucket (long-duration structural opportunities). Order = the radar's
// own order (priority, then evidence, then duration, then recency). Small & mid only (India ≤ ₹30,000 Cr, USA ≤ $10B);
// a name whose size is unknown stays, labelled. One row per company. Price is never used.
import type { RadarItem, RadarBucket } from './multibagger-radar-types';
import { cleanFilingLine } from './filing-text';
import { BUCKET_LABEL, DURATION_LABEL, KIND_LABEL, PRIORITY_LABEL, EVIDENCE_LABEL } from './multibagger-radar-types';

export const LR_MAX_CAP = { IN: 30_000, US: 10_000 } as const;   // ₹ crore / $ million
const SKIP_BUCKETS = new Set<RadarBucket>(['NOISE', 'TECHNICAL', 'CORPORATE_ACTION']);

export interface LongRunwayRow {
  ticker: string; company: string; region: 'IN' | 'US' | 'GLOBAL';
  bucket: string; kind: string; procedural?: boolean; priority: string; priorityKey: string; evidence: string; evidenceKey: string;
  duration: string; durationCode: number | null; durationBasis: string; durationEvidence: string;
  event: string; why: string; next: string | null; breaks: string[]; publishedAt: string | null; sourceUrl: string | null;
  mcap: number | null; feedEventId: string | null; stage: string | null; tier: RunwayTier;
}

/** How long the radar says this item can run: 'MULTI_YEAR' (2–5 years structural / transformational, or the Multibagger
 *  bucket), 'YEAR_PLUS' (a term of 4–8 quarters STATED in the source, or the Bottleneck bucket, on confirmed / strong evidence;
 *  zzz1376), else null. A 4–8 quarter read worked out from past results only (basis 'type') is never a runway. */
export type RunwayTier = 'MULTI_YEAR' | 'YEAR_PLUS' | 'LASTING_KIND' | 'FILED';
/** zzz1385 — kinds of event whose effect normally runs a year or more by their nature (a demerger, merger or acquisition
 *  re-sets the business; capacity, customer qualification, new product / market and the operating inflections change
 *  earnings power). The radar never guesses a duration from the kind, so these are shown as their own tier, labelled
 *  "term not stated". Short-dated kinds (tender / open offer, buyback, rights, going private, legal, financing,
 *  management change, one order) are not in the list. */
export const LASTING_KINDS = new Set<string>([
  'SPIN_DEMERGER', 'MERGER', 'ACQUISITION', 'RESTRUCTURING', 'CAPITAL_REORG', 'DIVESTITURE',
  'CAPACITY_INFLECTION', 'CUSTOMER_QUALIFICATION', 'NEW_PRODUCT_MARKET', 'DEMAND_EXPLOSION', 'SUPPLY_DEMAND_INFLECTION',
  'OPERATING_INFLECTION', 'MARGIN_INFLECTION', 'MARKET_SHARE_INFLECTION', 'REGULATORY_DEMAND_INFLECTION', 'PRICING_POWER_INFLECTION', 'BOTTLENECK',
]);
const lastingKindOf = (i: { kind?: unknown; subKind?: unknown }): string | null =>
  [i.subKind, i.kind].map((k) => String(k || '')).find((k) => LASTING_KINDS.has(k)) || null;
export function runwayTierOf(i: Pick<RadarItem, 'bucket' | 'priority' | 'lowSignal' | 'duration' | 'evidence' | 'ticker'> & { quarantineReason?: unknown; durationOverstated?: boolean; kind?: unknown; subKind?: unknown }): RunwayTier | null {
  if (!i.ticker || i.priority === 'EXCLUDE' || i.lowSignal || i.quarantineReason || SKIP_BUCKETS.has(i.bucket)) return null;
  if (i.evidence?.status === 'DISPROVED' || i.durationOverstated) return null;
  const code = i.duration?.code ?? null;
  if ((code != null && code >= 4) || i.bucket === 'MULTIBAGGER') return 'MULTI_YEAR';
  const solid = i.evidence?.status === 'CONFIRMED' || i.evidence?.status === 'STRONG';
  if (solid && ((code === 3 && i.duration?.basis === 'stated') || i.bucket === 'BOTTLENECK')) return 'YEAR_PLUS';
  // zzz1385 — lasting kind, no stated term: confirmed / strong evidence, high research priority, and no stated SHORT term
  const statedShort = code != null && code <= 2 && i.duration?.basis === 'stated';
  if (solid && !statedShort && (i.priority === 'VERY_HIGH' || i.priority === 'HIGH') && i.bucket !== 'RESULT_NO_INFLECTION' && lastingKindOf(i)) return 'LASTING_KIND';
  return null;
}
/** Is this radar item a long-running opportunity, by the radar's own reads? */
export function isLongRunway(i: Parameters<typeof runwayTierOf>[0]): boolean { return runwayTierOf(i) != null; }

/** Counts of the radar's reads (bucket and duration code) — said on Home so an empty card explains itself. */
export function runwayMix(items: ReadonlyArray<RadarItem>): { buckets: Record<string, number>; durations: Record<string, number> } {
  const buckets: Record<string, number> = {}, durations: Record<string, number> = {};
  for (const i of items) {
    buckets[i.bucket] = (buckets[i.bucket] || 0) + 1;
    const k = i.duration?.code == null ? 'none' : `${i.duration.code}${i.duration.basis === 'type' ? 'h' : ''}`;
    durations[k] = (durations[k] || 0) + 1;
  }
  return { buckets, durations };
}

export function pickLongRunway(items: ReadonlyArray<RadarItem>, capOf: (ticker: string, region: string) => number | null, max = 12): { rows: LongRunwayRow[]; largeLeftOut: number; considered: number } {
  const seen = new Set<string>();
  const rows: LongRunwayRow[] = [];
  let largeLeftOut = 0, considered = 0;
  // multi-year names first, each group in the radar's own order
  const tiered = items.map((i) => ({ i, t: runwayTierOf(i as any) })).filter((x) => x.t != null);
  const ordered = [...tiered.filter((x) => x.t === 'MULTI_YEAR'), ...tiered.filter((x) => x.t === 'YEAR_PLUS'), ...tiered.filter((x) => x.t === 'LASTING_KIND')];
  for (const { i, t } of ordered) {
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
      duration: code != null ? DURATION_LABEL[code as keyof typeof DURATION_LABEL] : t === 'LASTING_KIND' ? 'term not stated — this kind usually runs a year or more' : 'structural (not dated)', durationCode: code,
      durationBasis: i.duration?.basis || 'none', durationEvidence: String(i.duration?.evidence || '').slice(0, 220),
      event: cleanFilingLine(String(i.event || '')).slice(0, 220), why: String(i.priorityReason || i.whyItMatters || '').slice(0, 260),
      next: i.proof?.what ? `${i.proof.what}${i.proof.when ? ` (${i.proof.when})` : ''}`.slice(0, 200) : null,
      breaks: (i.breakConditions || []).slice(0, 2).map((b) => String(b).slice(0, 140)),
      publishedAt: i.publishedAt, sourceUrl: i.sourceUrl, mcap, feedEventId: i.feedEventId,
      tier: t as RunwayTier, stage: i.stageLabel ? `${i.stageNumber ?? ''}${i.stageNumber != null ? '/7 · ' : ''}${i.stageLabel}` : null,
    });
  }
  return { rows, largeLeftOut, considered };
}

// ─── zzz1385b — filed lasting events (India exchange filings) ───────────────────────────────────────────────────────────
// The Event Radar reads mostly news headlines (on 14 Dec: 195 confirmed events, 21 with a company symbol, every one LOW
// priority), so it rarely names a company. The company's OWN exchange filings (filing_archive, classified by
// command-center/event-feed classifyNse) are real and carry the symbol. Kept: kinds that re-set a business for a year or more —
// demerger, merger / scheme, acquisition, joint venture (importance 2, not a MoU), capacity / plant commissioned or expanding,
// warrants / preferential issue (promoter growth capital). Order: kind strength, then how many such filings, then newest.
export interface FiledRow { symbol: string; at: string; kind: string; title: string; text: string | null; url: string | null; importance: number }
const FILED_RANK: Array<[RegExp, number, string]> = [
  [/^Demerger$/, 6, 'Demerger'],
  [/^Merger \/ scheme$/, 5, 'Merger / scheme of arrangement'],
  [/^Acquisition \/ investment$/, 4, 'Acquisition / investment'],
  [/^Capacity \/ plant update$/, 4, 'Capacity / plant'],
  [/^Joint venture$/, 3, 'Joint venture'],
  [/^Warrants \/ preferential issue$/, 3, 'Warrants / preferential issue'],
];
export function filedLastingKind(r: Pick<FiledRow, 'kind' | 'title' | 'importance'>): { rank: number; label: string } | null {
  if (r.importance < 2 || !['DEAL', 'CAPACITY', 'FUNDRAISE'].includes(r.kind)) return null;
  for (const [re, rank, label] of FILED_RANK) if (re.test(r.title)) return { rank, label };
  return null;
}
/** zzz1386 — a filing about the mechanics of a deal already decided (record date, effective date, court / NCLT meeting, newspaper
 *  notice, postal ballot): it says nothing new about the business, so a substantive filing of the same company is shown instead, and
 *  a company with only procedural filings ranks lower and is marked. */
export const PROCEDURAL_RE = /\b(?:record date|effective date|book closure|cut-?off date|newspaper (?:publication|advertisement)|postal ballot|outcome of (?:the )?(?:nclt|tribunal|court)[- ]?convened meeting|(?:nclt|tribunal|court)[- ]convened meeting|hearing (?:date|before)|allotment of (?:new )?(?:equity )?shares pursuant to (?:the )?scheme|listing of (?:new )?(?:equity )?shares|trading approval|credit of shares)\b/i;
export const isProceduralFiling = (r: Pick<FiledRow, 'title' | 'text'>) => PROCEDURAL_RE.test(`${r.title || ''} ${r.text || ''}`.slice(0, 400));

export function pickFiledRunway(rows: ReadonlyArray<FiledRow>, capOf: (t: string, m: string) => number | null, nameOf: (t: string) => string | null, skip: ReadonlySet<string>, max = 12): { rows: LongRunwayRow[]; largeLeftOut: number; considered: number } {
  const by = new Map<string, { best: FiledRow; rank: number; label: string; n: number; kinds: Set<string>; proc: boolean }>();
  for (const r of rows) {
    const k = filedLastingKind(r);
    if (!k) continue;
    const sym = r.symbol.toUpperCase();
    const proc = isProceduralFiling(r);
    const eff = k.rank - (proc ? 3 : 0);   // a substantive filing beats a procedural one of a stronger kind
    const g = by.get(sym);
    if (!g) { by.set(sym, { best: r, rank: eff, label: k.label, n: 1, kinds: new Set([k.label]), proc }); continue; }
    g.n++; g.kinds.add(k.label);
    if (eff > g.rank || (eff === g.rank && r.at > g.best.at)) { g.best = r; g.rank = eff; g.label = k.label; g.proc = proc; }
  }
  const list = [...by.entries()].filter(([s]) => !skip.has(`IN:${s}`))
    .sort((a, b) => (b[1].rank + Math.min(2, b[1].kinds.size - 1)) - (a[1].rank + Math.min(2, a[1].kinds.size - 1)) || b[1].n - a[1].n || (b[1].best.at > a[1].best.at ? 1 : -1));
  const out: LongRunwayRow[] = [];
  let largeLeftOut = 0;
  for (const [sym, g] of list) {
    const mcap = capOf(sym, 'IN');
    if (mcap != null && mcap > LR_MAX_CAP.IN) { largeLeftOut++; continue; }
    if (out.length >= max) continue;
    const also = [...g.kinds].filter((x) => x !== g.label);
    out.push({
      ticker: sym, company: nameOf(sym) || sym, region: 'IN', bucket: 'Company filing', kind: g.label,
      priority: 'Filed', priorityKey: 'FILED', evidence: 'Exchange filing', evidenceKey: 'CONFIRMED',
      duration: 'term not stated', procedural: g.proc, durationCode: null, durationBasis: 'kind', durationEvidence: '',
      event: cleanFilingLine(g.best.text || g.best.title).slice(0, 220),
      why: g.proc ? `Procedural step of a deal already decided (record / effective date, meeting, listing) — open the filing for the deal itself.${also.length ? ` Also filed: ${also.join(', ')}.` : ''}`
        : g.n > 1 ? `${g.n} lasting filings in 120 days${also.length ? ` (also: ${also.join(', ')})` : ''}.` : '',
      next: null, breaks: [], publishedAt: g.best.at, sourceUrl: g.best.url, mcap, feedEventId: null, stage: null, tier: 'FILED',
    });
  }
  return { rows: out, largeLeftOut, considered: list.length };
}

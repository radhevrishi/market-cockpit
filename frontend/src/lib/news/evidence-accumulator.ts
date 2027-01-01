// ═══════════════════════════════════════════════════════════════════════════
// EVIDENCE ACCUMULATOR — patch 0051
//
// KV-backed rolling ledger that accumulates source-weighted confidence per
// SystemNode over time. Themes that get repeated coverage from PRIMARY +
// SPECIALIST sources rise to high confidence; themes that only show up in
// SOCIAL / EDITORIAL stay low.
//
// This is what lets the system reason about UNKNOWN future themes:
//   New token "humanoid robotics supply chain" → maps to MANUFACTURING_CAPACITY
//   → multiple weighted articles accumulate → confidence rises organically
//   → emerges as a constraint without requiring code changes.
//
// Bucket key:   evidence:{node}:v1
// Bucket TTL:   30 days rolling window
// Bucket value: { score, sample_count, last_seen, top_articles[5] }
// ═══════════════════════════════════════════════════════════════════════════

import { kvGet, kvMGet, kvSet } from '@/lib/kv';
import type { SystemNode } from '@/lib/news/semantic-graph';
import type { SourceTier } from '@/lib/news/source-tiers';

// PATCH 0079: per-domain TTL + decay rates. Structural bottlenecks
// (HBM, CoWoS, transformers, defence) persist for years — a 30-day TTL
// + 14-day half-life decayed an 8-month-old SemiAnalysis HBM article
// to near-zero, even though the bottleneck is still active.
//
// Categorise SystemNodes by structural persistence:
//   STRUCTURAL — multi-year shifts (semis, energy, defence, nuclear)
//                90-day half-life, 180-day TTL
//   CYCLICAL   — months-to-quarter cycles (logistics, agri, capital)
//                14-day half-life, 30-day TTL  (legacy default)
const STRUCTURAL_NODES: Set<string> = new Set([
  'COMPUTE_INFRA',
  'MEMORY_INFRA',
  'PACKAGING_INFRA',
  'FABRICATION_INFRA',
  'INTERCONNECT_INFRA',
  'COOLING_INFRA',
  'NETWORK_BANDWIDTH',
  'ENERGY_INFRA',
  'NUCLEAR_INFRA',
  'OIL_GAS_INFRA',
  'RENEWABLE_INFRA',
  'DEFENSE_INFRA',
  'AEROSPACE_INFRA',
  'RESOURCE_SCARCITY',
  'MANUFACTURING_CAPACITY',
  'CYBERSECURITY_INFRA',
  // Futuristic 20-year secular themes — all structural by nature
  'AI_SOFTWARE',
  'ROBOTICS_AUTOMATION',
  'QUANTUM_COMPUTING',
  'BIOTECH_GENOMICS',
  'HEALTHCARE_MEDTECH',
  'BATTERY_STORAGE',
  'HYDROGEN_FUELCELL',
  'AUTONOMOUS_MOBILITY',
  'CLIMATE_CARBON',
  'WATER_INFRA',
  'DIGITAL_ASSETS',
  'ADVANCED_MATERIALS',
]);

function ttlSecondsFor(node: SystemNode): number {
  return STRUCTURAL_NODES.has(node)
    ? 180 * 24 * 60 * 60   // 180 days for structural
    : 30 * 24 * 60 * 60;   // 30 days for cyclical
}
function halfLifeDaysFor(node: SystemNode): number {
  return STRUCTURAL_NODES.has(node) ? 90 : 14;
}
// PATCH 0080: bump KV key to v2 — clears old ledger that accumulated
// unfiltered evidence (Ryzen gaming deals tagged MEMORY_INFRA, etc.)
const KEY_PREFIX = 'evidence:v2:';

export interface NodeEvidenceSample {
  article_id: string;
  title: string;
  source: string;
  tier: SourceTier;
  weight: number;
  recorded_at: string;
}

export interface NodeEvidence {
  node: SystemNode;
  cumulative_score: number;        // sum of source-weighted scores (decayed)
  sample_count: number;            // number of articles
  last_seen: string;               // ISO date of latest article
  confidence_pct: number;          // 0-100 derived from cumulative score
  top_samples: NodeEvidenceSample[]; // up to 5 highest-scoring contributors
}

const TIER_WEIGHT: Record<SourceTier, number> = {
  PRIMARY:       3,
  SPECIALIST:    3,
  GENERALIST:    1,
  EDITORIAL:     -2,
  PRESS_RELEASE: -1,
  SOCIAL:        -3,
  UNKNOWN:       0,
};

function bucketKey(node: SystemNode): string {
  return `${KEY_PREFIX}${node}`;
}

// PATCH 0079: per-domain decay. Structural nodes use 90-day half-life so
// HBM / CoWoS / grid / defence signals persist properly. Cyclical use 14-day.
function decay(prev: number, lastSeenIso: string, node: SystemNode): number {
  if (!lastSeenIso) return prev;
  const ageDays = (Date.now() - new Date(lastSeenIso).getTime()) / 86400000;
  return prev * Math.pow(0.5, ageDays / halfLifeDaysFor(node));
}

// Score → confidence_pct mapping (saturating logistic).
function scoreToConfidence(score: number): number {
  // Logistic: confidence = 100 * (1 - exp(-score / 10))
  return Math.max(0, Math.min(100, Math.round(100 * (1 - Math.exp(-score / 10)))));
}

// PATCH 0110: evidence-quality cap.  User: "100% confidence on 1 article
// is dangerous".  Caps confidence based on sample diversity:
//   1 sample, single source                  → 60 (specialist) / 50 (generalist) / 35 (other)
//   2 samples, same source                   → 70
//   2 samples, cross-source                  → 80
//   3+ samples, ≥2 distinct sources          → 95
//   3+ samples, ≥3 distinct sources          → 100
function evidenceQualityCap(samples: { tier: SourceTier; source: string }[]): number {
  if (!samples || samples.length === 0) return 0;
  const n = samples.length;
  const distinctSources = new Set(samples.map((s) => s.source)).size;
  const hasSpecialist = samples.some((s) => s.tier === 'PRIMARY' || s.tier === 'SPECIALIST');
  const hasGeneralist = samples.some((s) => s.tier === 'GENERALIST');

  if (n === 1) {
    if (hasSpecialist) return 60;
    if (hasGeneralist) return 50;
    return 35;
  }
  if (n === 2) {
    if (distinctSources >= 2) return hasSpecialist ? 80 : 70;
    return hasSpecialist ? 70 : 60;
  }
  // n >= 3
  if (distinctSources >= 3) return 100;
  if (distinctSources >= 2) return 95;
  return 85;  // 3 samples but all from one source — still suspicious
}

export async function recordEvidence(
  node: SystemNode,
  sample: { article_id: string; title: string; source: string; tier: SourceTier; raw_weight: number },
): Promise<void> {
  if (node === 'NONE') return;
  const key = bucketKey(node);
  try {
    const existing = (await kvGet<NodeEvidence>(key)) || {
      node,
      cumulative_score: 0,
      sample_count: 0,
      last_seen: '',
      confidence_pct: 0,
      top_samples: [],
    };
    // Decay existing score (per-domain half-life)
    const decayed = decay(existing.cumulative_score, existing.last_seen, node);
    const tierW = TIER_WEIGHT[sample.tier] ?? 0;
    // Add new sample (clamp to non-negative)
    const sampleScore = Math.max(0, sample.raw_weight + tierW);
    const newScore = decayed + sampleScore;
    const newSample: NodeEvidenceSample = {
      article_id: sample.article_id,
      title: sample.title,
      source: sample.source,
      tier: sample.tier,
      weight: sampleScore,
      recorded_at: new Date().toISOString(),
    };
    // Keep top 5 samples by weight; drop dups by article_id
    const samples = [newSample, ...existing.top_samples.filter(s => s.article_id !== sample.article_id)]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 5);
    const updated: NodeEvidence = {
      node,
      cumulative_score: Math.round(newScore * 100) / 100,
      sample_count: existing.sample_count + 1,
      last_seen: newSample.recorded_at,
      confidence_pct: scoreToConfidence(newScore),
      top_samples: samples,
    };
    await kvSet(key, updated, ttlSecondsFor(node));
  } catch {
    // Non-fatal — accumulation is enrichment.
  }
}

export async function readEvidence(node: SystemNode): Promise<NodeEvidence | null> {
  if (node === 'NONE') return null;
  return currentEvidence(node, await kvGet<NodeEvidence>(bucketKey(node)).catch(() => null));
}

// Preserve the single-node scoring and per-node decay, but fetch the 33
// buckets together on dashboard reads instead of one DB round trip per node.
function currentEvidence(node: SystemNode, e: NodeEvidence | null): NodeEvidence | null {
  try {
    if (!e || node === 'NONE') return null;
    // Apply on-read decay so confidence reflects current time (per-domain)
    const decayed = decay(e.cumulative_score, e.last_seen, node);
    return {
      ...e,
      cumulative_score: Math.round(decayed * 100) / 100,
      confidence_pct: scoreToConfidence(decayed),
    };
  } catch {
    return null;
  }
}

async function evidenceBatch(nodes: SystemNode[]): Promise<Array<NodeEvidence | null>> {
  const values = await kvMGet<NodeEvidence>(nodes.map(n => bucketKey(n))).catch(() => []);
  return nodes.map((node, i) => currentEvidence(node, values[i] ?? null));
}

// Snapshot of all known node confidences — used for the "themes emerging"
// dashboard. Returns sorted by confidence desc.
export async function readAllEvidence(nodes: SystemNode[]): Promise<NodeEvidence[]> {
  const results: NodeEvidence[] = [];
  for (const e of await evidenceBatch(nodes)) {
    if (e && e.confidence_pct > 0) results.push(e);
  }
  return results.sort((a, b) => b.confidence_pct - a.confidence_pct);
}

// PATCH 0079: Persistent Bottleneck Reading
// Returns the top-K active SystemNodes ranked by decay-adjusted confidence,
// with trend (rising / steady / falling) inferred from cumulative_score
// vs sample_count age distribution. This is the answer to "which
// bottlenecks are STILL ACTIVE even when no fresh news arrived today".

// PATCH 0080: Rich bottleneck labels — what the user actually wants to read
// instead of the generic SystemNode name. "MEMORY_INFRA" → "HBM / DRAM SUPPLY".
const BOTTLENECK_LABEL: Partial<Record<SystemNode, { label: string; sub: string }>> = {
  COMPUTE_INFRA:        { label: 'AI COMPUTE / GPU',          sub: 'NVIDIA / AMD / custom silicon — training capacity' },
  MEMORY_INFRA:         { label: 'HBM / DRAM SUPPLY',         sub: 'SK hynix / Samsung / Micron — HBM3E/HBM4 binding constraint' },
  PACKAGING_INFRA:      { label: 'CoWoS / ADV PACKAGING',     sub: 'TSMC dominant — GPU build packaging-bound' },
  FABRICATION_INFRA:    { label: 'TSMC / FAB CAPACITY',       sub: 'Leading-edge logic — N3/N2 demand outpacing fab supply' },
  INTERCONNECT_INFRA:   { label: 'OPTICAL / 800G+ FABRIC',    sub: 'Coherent / Lumentum / Marvell — AI superpod interconnect' },
  COOLING_INFRA:        { label: 'LIQUID COOLING (AI)',       sub: 'Vertiv / nVent — B100/B200 thermal density' },
  NETWORK_BANDWIDTH:    { label: 'NETWORK / DCI BACKBONE',    sub: 'Hyperscaler east-west AI traffic + sub-sea cable' },
  ENERGY_INFRA:         { label: 'GRID / TRANSFORMERS',       sub: 'Large transformer + switchgear lead times — AI campus power' },
  NUCLEAR_INFRA:        { label: 'NUCLEAR / HALEU / SMR',     sub: 'Centrus HALEU + Naval reactors + SMR fuel cycle' },
  OIL_GAS_INFRA:        { label: 'OIL / GAS / LNG',           sub: 'Crude pricing + LNG offtake + petrochem' },
  RENEWABLE_INFRA:      { label: 'RENEWABLE / BESS / PPA',    sub: 'Solar/wind PPAs + battery storage frameworks' },
  LOGISTICS_INFRA:      { label: 'SHIPPING / LOGISTICS',      sub: 'Container freight + port congestion + last-mile' },
  TRANSPORT_INFRA:      { label: 'RAIL / EV CHARGING',        sub: 'High-speed rail + EV charging buildout' },
  DEFENSE_INFRA:        { label: 'DEFENCE / MISSILES',        sub: 'Production lines + ammunition + RF seekers' },
  AEROSPACE_INFRA:      { label: 'AEROSPACE / LAUNCH',        sub: 'Aero engines + space launch + satellite capacity' },
  RESOURCE_SCARCITY:    { label: 'RARE EARTHS / CRITICAL MIN',sub: 'NdFeB magnets + uranium + lithium — China dependency' },
  AGRI_INFRA:           { label: 'AGRI / FERTILIZER',         sub: 'Food + fertilizer + water + pesticides' },
  MANUFACTURING_CAPACITY:{ label: 'MFG CAPACITY / PLI',       sub: 'Production-linked + reshoring + capex ramp' },
  LABOR_CONSTRAINT:     { label: 'LABOUR / TALENT',           sub: 'Skilled-talent gap + strikes + visa friction' },
  CAPITAL_CONSTRAINT:   { label: 'CAPITAL / CREDIT',          sub: 'Banking / NPA / payment rails / liquidity' },
  CYBERSECURITY_INFRA:  { label: 'CYBERSECURITY / ZERO-TRUST', sub: 'AI-amplified threat surface + security-talent shortage + mandatory compliance — non-discretionary spend' },
  AI_SOFTWARE:          { label: 'AI SOFTWARE / AGENTS',      sub: 'LLMs + agents + inference SaaS — the monetisation layer above the GPU' },
  ROBOTICS_AUTOMATION:  { label: 'ROBOTICS / HUMANOIDS',      sub: 'Humanoid + industrial robots + machine vision — labour cost + reshoring convexity' },
  QUANTUM_COMPUTING:    { label: 'QUANTUM COMPUTING',         sub: 'Qubits + quantum advantage + post-quantum crypto — early but strategic' },
  BIOTECH_GENOMICS:     { label: 'BIOTECH / GENOMICS',        sub: 'Gene editing + mRNA + cell therapy + GLP-1 + synthetic biology' },
  HEALTHCARE_MEDTECH:   { label: 'HEALTHCARE / MEDTECH',      sub: 'Devices + diagnostics + hospitals — aging demographics + care-cost bottleneck' },
  BATTERY_STORAGE:      { label: 'BATTERY / GRID STORAGE',    sub: 'Solid-state + grid-scale storage + gigafactory + recycling' },
  HYDROGEN_FUELCELL:    { label: 'GREEN HYDROGEN / FUEL CELL',sub: 'Electrolyzers + green H2 + fuel cells + green ammonia' },
  AUTONOMOUS_MOBILITY:  { label: 'EV / AUTONOMOUS MOBILITY',  sub: 'EV powertrain + self-driving/ADAS + lidar + charging — auto value-chain shift' },
  CLIMATE_CARBON:       { label: 'CARBON CAPTURE / CLIMATE',  sub: 'CCUS + direct air capture + carbon markets + decarbonisation capex' },
  WATER_INFRA:          { label: 'WATER / DESALINATION',      sub: 'Desalination + treatment + pipes — scarcity-driven infra spend' },
  DIGITAL_ASSETS:       { label: 'BLOCKCHAIN / DIGITAL ASSETS',sub: 'Crypto rails + tokenization + stablecoins + CBDC — programmable money' },
  ADVANCED_MATERIALS:   { label: 'ADVANCED MATERIALS / POWER SEMI', sub: 'SiC/GaN power semis + rare-earth magnets + specialty chemicals' },
};

export function bottleneckLabelFor(node: SystemNode): { label: string; sub: string } {
  return BOTTLENECK_LABEL[node] || { label: node.replace(/_/g, ' '), sub: '' };
}

export interface PersistentBottleneck {
  node: SystemNode;
  label: string;                    // PATCH 0080: rich human-readable label
  sub: string;                      // PATCH 0080: 1-line context
  confidence_pct: number;
  cumulative_score: number;
  sample_count: number;
  last_seen: string;
  age_days: number;
  trend: 'rising' | 'steady' | 'falling' | 'cooling';
  is_structural: boolean;
  top_samples: NodeEvidenceSample[];
  best_specialist_sample?: NodeEvidenceSample | null;  // PATCH 0080: highest-tier sample
  // PATCH 0088: "Latest" 10-day surfacing window
  first_seen?: string;              // ISO of earliest top_samples.recorded_at
  first_seen_age_days?: number;     // days since first_seen (proxy via top_samples)
  is_latest?: boolean;              // first_seen_age_days <= 10
}

export async function readPersistentBottlenecks(args: {
  nodes: SystemNode[];
  min_confidence?: number;
  limit?: number;
}): Promise<PersistentBottleneck[]> {
  const { nodes, min_confidence = 25, limit = 10 } = args;
  const out: PersistentBottleneck[] = [];
  const now = Date.now();
  const evidence = await evidenceBatch(nodes);
  for (const [i, n] of nodes.entries()) {
    const e = evidence[i];
    if (!e || e.confidence_pct < min_confidence) continue;
    const ageDays = e.last_seen
      ? (now - new Date(e.last_seen).getTime()) / 86400000
      : 999;
    const isStructural = STRUCTURAL_NODES.has(n);
    const halfLife = halfLifeDaysFor(n);
    // Trend heuristic — compares decay-adjusted score against an estimate
    // of what a "steady" stream of articles would maintain.
    // - rising:    recent activity (≤ halfLife/3 days), score above threshold
    // - steady:    activity within 1 half-life
    // - falling:   activity within 2 half-lives but not refreshing
    // - cooling:   beyond 2 half-lives
    let trend: PersistentBottleneck['trend'];
    if (ageDays <= halfLife / 3 && e.confidence_pct >= 60) trend = 'rising';
    else if (ageDays <= halfLife) trend = 'steady';
    else if (ageDays <= halfLife * 2) trend = 'falling';
    else trend = 'cooling';

    // PATCH 0080: pick the highest-quality "latest" sample for display.
    // Rank: PRIMARY/SPECIALIST > GENERALIST > everything else.
    // Tie-break by recency. Falls back to top_samples[0] if nothing matches.
    const tierRank: Record<string, number> = {
      PRIMARY: 5, SPECIALIST: 5, GENERALIST: 3, EDITORIAL: 2,
      PRESS_RELEASE: 1, SOCIAL: 0, UNKNOWN: 1,
    };
    const ranked = [...e.top_samples].sort((a, b) => {
      const r = (tierRank[b.tier] ?? 0) - (tierRank[a.tier] ?? 0);
      if (r !== 0) return r;
      return new Date(b.recorded_at).getTime() - new Date(a.recorded_at).getTime();
    });
    const bestSpecialistSample = ranked.find((s) =>
      s.tier === 'PRIMARY' || s.tier === 'SPECIALIST' || s.tier === 'GENERALIST',
    ) || ranked[0] || null;

    const meta = bottleneckLabelFor(n);

    // PATCH 0088: compute "first seen" proxy from earliest top_samples.recorded_at.
    // Used to flag bottlenecks that surfaced in the last 10 days as "Latest" so
    // the UI can sort them to the top of each region panel.
    const recordedTimes = (e.top_samples || [])
      .map((s) => (s.recorded_at ? new Date(s.recorded_at).getTime() : NaN))
      .filter((t) => Number.isFinite(t));
    const firstSeenMs = recordedTimes.length > 0 ? Math.min(...recordedTimes) : NaN;
    const firstSeenIso = Number.isFinite(firstSeenMs) ? new Date(firstSeenMs).toISOString() : undefined;
    const firstSeenAgeDays = Number.isFinite(firstSeenMs)
      ? Math.round((now - firstSeenMs) / 86400000)
      : undefined;
    const isLatest = firstSeenAgeDays !== undefined && firstSeenAgeDays <= 10;

    // PATCH 0110: cap confidence by evidence quality (no more 100% on n=1).
    const qualityCap = evidenceQualityCap(e.top_samples || []);
    const effectiveConfidence = Math.min(e.confidence_pct, qualityCap);

    // Re-gate by min_confidence using the EFFECTIVE (capped) confidence so
    // n=1 dust doesn't slip through with a falsely-high raw score.
    if (effectiveConfidence < min_confidence) continue;

    out.push({
      node: n,
      label: meta.label,
      sub: meta.sub,
      confidence_pct: effectiveConfidence,
      cumulative_score: e.cumulative_score,
      sample_count: e.sample_count,
      last_seen: e.last_seen,
      age_days: Math.round(ageDays),
      trend,
      is_structural: isStructural,
      top_samples: e.top_samples,
      best_specialist_sample: bestSpecialistSample,
      first_seen: firstSeenIso,
      first_seen_age_days: firstSeenAgeDays,
      is_latest: isLatest,
    });
  }
  // Rank: structural nodes get a +5 score boost so HBM / CoWoS / grid surface
  // even when cyclical signals score slightly higher in the moment.
  out.sort((a, b) => {
    const aS = a.confidence_pct + (a.is_structural ? 5 : 0);
    const bS = b.confidence_pct + (b.is_structural ? 5 : 0);
    return bS - aS;
  });
  return out.slice(0, limit);
}

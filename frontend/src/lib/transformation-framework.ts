// zzz1375 — the owner's three Transformation Radar frameworks, as pure reads on what the radar already computes per company.
//   1. The 10-stage inflection ladder (0 opportunity talk … 10 capacity expanded again). Sweet spot = stages 3–7.
//      Stage range → phase, risk and reward ("At a glance: Stage → Risk → Reward").
//   2. Story → Evidence score: the 11-item evidence checklist (management statement … second customer / product).
//      Total = how many checklist items have REALISED proof in management's own words (detectEvidence breadth);
//      total → meaning and action band (≥9 high conviction … ≤2 very early).
//   3. The 15 multibagger transformation patterns. Look for 3–5 INDEPENDENT changes at once: a pattern counts only when it
//      is repeated (2+ mentions), related patterns count once (margin + mix, capacity + utilisation) and "perception" never
//      counts (it is the result of the others, not a driver).
// Additive: nothing here changes the radar's tiers, gates, lanes or ranking. The action band is the framework's word for the
// evidence total, and it is held back when the radar's own checks say the change is ordinary, unproven or contradicted.
// No prices are used. Validation reads the screener figures the radar already carries.

export interface PatternMeta { key: string; n: number; name: string; signal: string; driver: string; example: string }

/** The 15 patterns, in the owner's order, keyed like lib/transformation-analyzer TRANSFORM_PATTERNS. Examples are business cases, not return backtests. */
export const PATTERN_META: PatternMeta[] = [
  { key: 'margin', n: 1, name: 'Low → High Margin', signal: 'Premiumisation', driver: 'Margin expansion', example: 'Marksans Pharma (FY21)' },
  { key: 'cdmo', n: 2, name: 'Commodity → CDMO', signal: 'Complex custom manufacturing', driver: 'Commercial supply', example: 'Neuland Labs (2022–24)' },
  { key: 'debt', n: 3, name: 'Debt → Growth', signal: 'Deleveraging', driver: 'Lower interest costs', example: 'CG Power (2020 turnaround)' },
  { key: 'tech', n: 4, name: 'Traditional → Technology', signal: 'Entry into advanced technology', driver: 'New addressable market', example: 'CG Power (2024 semiconductor JV)' },
  { key: 'capacity', n: 5, name: 'Capacity Inflection', signal: 'New plant commissioned', driver: 'Volume expansion', example: 'PG Electroplast (2021–23)' },
  { key: 'customer', n: 6, name: 'Customer Inflection', signal: 'Commercial contract', driver: 'Demand validation', example: 'Azad Engineering (Rolls-Royce, 2025)' },
  { key: 'parent', n: 7, name: 'Parent Transformation', signal: 'Stronger parent enters', driver: 'Technology and capital access', example: 'Hitachi Energy (2020)' },
  { key: 'acqui', n: 8, name: 'Acquisition Transformation', signal: 'Acquire new capability', driver: 'New profit pool', example: 'Astral (adhesives, 2014)' },
  { key: 'mix', n: 9, name: 'Product-Mix Shift', signal: 'Higher-value products', driver: 'EBITDA expansion', example: 'Marksans Pharma (OTC, FY21)' },
  { key: 'tam', n: 10, name: 'TAM Expansion', signal: 'Enter new categories', driver: 'Larger revenue runway', example: 'PG Electroplast (ACs and appliances)' },
  { key: 'export', n: 11, name: 'Export Inflection', signal: 'Global sales accelerate', driver: 'Wider customer reach', example: 'Azad Engineering (FY25)' },
  { key: 'utilisation', n: 12, name: 'Utilisation Inflection', signal: 'Idle capacity fills', driver: 'Fixed-cost absorption', example: 'Marksans Pharma (FY21 operating leverage)' },
  { key: 'recurring', n: 13, name: 'Recurring Revenue', signal: 'Repeat commercial supply', driver: 'Revenue visibility', example: 'Neuland Labs (commercial CDMO)' },
  { key: 'consolidation', n: 14, name: 'Consolidation Winner', signal: 'Market share gains', driver: 'Scale advantage', example: 'Astral (pipes, 2014)' },
  { key: 'perception', n: 15, name: 'Perception Transformation', signal: 'Turnaround earns credibility', driver: 'Potential valuation re-rating', example: 'CG Power (2020–24)' },
];
export const PATTERN_BY_KEY: Record<string, PatternMeta> = Object.fromEntries(PATTERN_META.map((p) => [p.key, p]));

/** Related patterns describe one change: they count once. */
const FAMILY: Record<string, string> = { margin: 'margin-mix', mix: 'margin-mix', capacity: 'capacity-util', utilisation: 'capacity-util' };
export const PATTERN_MIN_HITS = 2;

export interface SimultaneousRead {
  /** independent changes (families) with repeated mentions */
  count: number;
  /** the pattern keys that count, strongest first (one per family) */
  keys: string[];
  /** single mentions left out (named so the reader can check them) */
  passing: string[];
  band: 'MULTI' | 'TWO' | 'ONE' | 'NONE';
  word: string;
}

/** How many independent transformations are under way at once, from the radar's pattern hits. */
export function simultaneousOf(patterns: ReadonlyArray<{ key: string; hits: number }> | null | undefined): SimultaneousRead {
  const list = [...(patterns || [])].filter((p) => p && p.key && p.key !== 'perception' && Number(p.hits) > 0).sort((a, b) => b.hits - a.hits);
  const fams = new Set<string>();
  const keys: string[] = [];
  const passing: string[] = [];
  for (const p of list) {
    if (p.hits < PATTERN_MIN_HITS) { passing.push(p.key); continue; }
    const f = FAMILY[p.key] || p.key;
    if (fams.has(f)) continue;
    fams.add(f); keys.push(p.key);
  }
  const count = keys.length;
  const band = count >= 3 ? 'MULTI' : count === 2 ? 'TWO' : count === 1 ? 'ONE' : 'NONE';
  const word = count >= 3 ? `${count} changes at once — the 3–5 the framework looks for`
    : count === 2 ? '2 changes at once — one short of the 3 the framework looks for'
    : count === 1 ? 'one change only — the framework looks for 3–5 at once'
    : 'no repeated transformation pattern';
  return { count, keys, passing, band, word };
}

// ── 1. the 10-stage ladder ────────────────────────────────────────────────
export const LADDER: Array<{ stage: number; name: string; what: string }> = [
  { stage: 0, name: 'Opportunity talk', what: 'Management talks about an opportunity' },
  { stage: 1, name: 'Strategy announced', what: 'Opportunity, plan and timeline outlined' },
  { stage: 2, name: 'Partnership / capex', what: 'Capex approved, JV or strategic partnership signed' },
  { stage: 3, name: 'Facility ready', what: 'Plant / line commissioned, ready for production' },
  { stage: 4, name: 'Customer qualification', what: 'Product / process approved by the target customer' },
  { stage: 5, name: 'First commercial order', what: 'Firm order, offtake or supply agreement' },
  { stage: 6, name: 'First revenue', what: 'Initial commercial revenue (pilot → regular)' },
  { stage: 7, name: 'Revenue accelerates', what: 'Clear growth inflection (higher run-rate / guidance)' },
  { stage: 8, name: 'Margin expands', what: 'Meaningful improvement in gross / EBITDA margin' },
  { stage: 9, name: 'Second / third customer', what: 'Diversified, repeat demand' },
  { stage: 10, name: 'Capacity expanded again', what: 'Next leg of scale (new capacity / geography / product)' },
];
export const SWEET_SPOT = { from: 3, to: 7 } as const;

export interface StageRead {
  stage: number;
  name: string;
  sweet: boolean;
  phase: string;
  risk: 'Very high' | 'High' | 'Medium-high' | 'Medium' | 'Lower';
  reward: string;
  note: string;
}

/** Stage → phase, risk and reward (the owner's "At a glance" table; stage 0 = only talk). */
export function stageRead(stageIn: number | null | undefined): StageRead {
  const stage = Math.max(0, Math.min(10, Math.round(Number(stageIn) || 0)));
  const sweet = stage >= SWEET_SPOT.from && stage <= SWEET_SPOT.to;
  const name = LADDER[stage].name;
  if (stage === 0) return { stage, name, sweet, phase: 'Story only', risk: 'Very high', reward: 'Unknown', note: 'Only talk so far — nothing to underwrite yet.' };
  if (stage <= 3) return { stage, name, sweet, phase: 'Build & prepare', risk: 'High', reward: 'Very high', note: stage === 3 ? 'Facility ready: the sweet spot starts here — the next proof is a customer approval.' : 'Early: execution risk is high; wait for a facility or a customer.' };
  if (stage <= 6) return { stage, name, sweet, phase: 'Go-to-market & validation', risk: 'Medium-high', reward: 'High', note: 'In the sweet spot: proof is arriving before the earnings show it.' };
  if (stage <= 8) return { stage, name, sweet, phase: 'Commercial execution', risk: 'Medium', reward: 'High & visible', note: stage === 7 ? 'Last sweet-spot stage: revenue is accelerating — check how much the price already shows.' : 'Past the sweet spot: margins are expanding, so the market can see it.' };
  return { stage, name, sweet, phase: 'Scale & durability', risk: 'Lower', reward: 'Compounding', note: 'Proven and scaling: lower risk, usually priced — a compounding case, not an early one.' };
}

// ── 2. Story → Evidence ───────────────────────────────────────────────────
export const EVIDENCE_CHECKLIST: string[] = [
  'Management statement (concall / filing)', 'Investor presentation / guidance (quantified)', 'Capex approved / partnership / JV signed',
  'Facility ready / commissioning update', 'Customer qualification / product approval', 'Commercial order received (value / volume)',
  'Commercial production / ramp-up', 'Revenue visibility (order book / guidance)', 'Margin improvement (gross / EBITDA)',
  'Free cash flow improvement (OCF / FCF)', 'Second customer / product / market expansion',
];

export type EvidenceBand = 'HIGH_CONVICTION' | 'ON_TRACK' | 'EARLY_TRACTION' | 'IDEA' | 'VERY_EARLY';
export const EVIDENCE_BANDS: Record<EvidenceBand, { range: string; meaning: string; action: string; color: string }> = {
  HIGH_CONVICTION: { range: '≥ 9', meaning: 'High conviction — strong, multi-point evidence', action: 'Build / add', color: '#16A34A' },
  ON_TRACK: { range: '7–8', meaning: 'On track — key evidence in place', action: 'Hold / add on confirmation', color: '#4ADE80' },
  EARLY_TRACTION: { range: '5–6', meaning: 'Early traction — promising, more evidence needed', action: 'Watch closely', color: '#EAB308' },
  IDEA: { range: '3–4', meaning: 'Idea stage — story exists, evidence limited', action: 'Small position / wait', color: '#F97316' },
  VERY_EARLY: { range: '≤ 2', meaning: 'Very early / high risk — mostly a story', action: 'Avoid for now', color: '#EF4444' },
};
export function evidenceBandOf(total: number): EvidenceBand {
  return total >= 9 ? 'HIGH_CONVICTION' : total >= 7 ? 'ON_TRACK' : total >= 5 ? 'EARLY_TRACTION' : total >= 3 ? 'IDEA' : 'VERY_EARLY';
}
const BAND_ORDER: EvidenceBand[] = ['VERY_EARLY', 'IDEA', 'EARLY_TRACTION', 'ON_TRACK', 'HIGH_CONVICTION'];

export interface EvidenceRead {
  /** checklist items with realised proof (0–11) */
  total: number;
  /** the highest checklist item reached (1–11, 0 = none) */
  peak: number;
  peakLabel: string;
  band: EvidenceBand;
  /** the band after the radar's own checks (never higher than `band`) */
  shown: EvidenceBand;
  heldBack: string | null;
}

/** The Story → Evidence read. `radarState` / `caution` come from the radar; they can only lower the action, never raise it. */
export function evidenceRead(args: { breadth?: number | null; peak?: number | null; peakLabel?: string | null; radarState?: string | null; tier?: string | null; caution?: number | null; failedGate?: boolean }): EvidenceRead {
  const peak = Math.max(0, Math.min(11, Math.round(Number(args.peak) || 0)));
  const raw = Math.max(0, Math.min(11, Math.round(Number(args.breadth) || 0)));
  const total = peak > 0 ? Math.max(1, raw) : raw;
  const band = evidenceBandOf(total);
  let cap: EvidenceBand | null = null;
  let heldBack: string | null = null;
  if ((args.caution ?? 0) >= 2) { cap = 'VERY_EARLY'; heldBack = 'cautious document (guidance cut or several negatives)'; }
  else if (args.radarState === 'ROUTINE' || args.radarState === 'INSUFFICIENT') { cap = 'IDEA'; heldBack = args.radarState === 'ROUTINE' ? 'the radar reads this as ordinary business' : 'the radar finds the proof insufficient'; }
  else if (args.failedGate) { cap = 'EARLY_TRACTION'; heldBack = 'one of the radar’s checks fails'; }
  else if ((args.caution ?? 0) >= 1) { cap = 'EARLY_TRACTION'; heldBack = 'mixed quarter'; }
  else if (args.tier && args.tier !== 'CONFIRMED' && BAND_ORDER.indexOf(band) > BAND_ORDER.indexOf('ON_TRACK')) { cap = 'ON_TRACK'; heldBack = 'not yet confirmed by every radar check'; }
  const shown = cap && BAND_ORDER.indexOf(cap) < BAND_ORDER.indexOf(band) ? cap : band;
  return { total, peak, peakLabel: String(args.peakLabel || ''), band, shown, heldBack: shown !== band ? heldBack : null };
}

// ── validation: revenue growth · margin · cash conversion · incremental ROIC · valuation ──
export interface ValidationCheck { key: 'revenue' | 'margin' | 'cash' | 'roic' | 'valuation'; label: string; result: 'PASS' | 'FAIL' | 'UNKNOWN'; text: string }
export interface ValidationFacts {
  revQ?: number | null; revTTM?: number | null; opm?: number | null; opmFY?: number | null; ebitdaQ?: number | null;
  fcfm?: number | null; roce?: number | null; roceP?: number | null; pe?: number | null;
}
const r0 = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}%`;
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The framework's validation line, from screener figures. Missing figures are UNKNOWN, never a pass or a fail. */
export function validationOf(f: ValidationFacts | null | undefined): { checks: ValidationCheck[]; pass: number; known: number } {
  const x = f || {};
  const checks: ValidationCheck[] = [];
  const rev = fin(x.revQ) ? x.revQ : fin(x.revTTM) ? x.revTTM : null;
  checks.push(rev == null ? { key: 'revenue', label: 'Revenue growth', result: 'UNKNOWN', text: 'no figure' }
    : { key: 'revenue', label: 'Revenue growth', result: rev >= 15 ? 'PASS' : 'FAIL', text: `${fin(x.revQ) ? 'quarter' : 'last 12 months'} ${r0(rev)}${rev >= 15 ? '' : ' (under 15%)'}` });
  if (fin(x.opm)) {
    const up = fin(x.opmFY) ? x.opm - x.opmFY : null;
    const ok = x.opm >= 10 && (up == null || up >= -1);
    checks.push({ key: 'margin', label: 'EBITDA margin', result: ok ? 'PASS' : 'FAIL', text: `operating margin ${Math.round(x.opm)}%${up != null ? ` (${up >= 0 ? '+' : ''}${up.toFixed(1)} pts vs last year)` : ''}` });
  } else checks.push({ key: 'margin', label: 'EBITDA margin', result: 'UNKNOWN', text: 'no figure' });
  checks.push(!fin(x.fcfm) ? { key: 'cash', label: 'Cash conversion', result: 'UNKNOWN', text: 'no figure' }
    : { key: 'cash', label: 'Cash conversion', result: x.fcfm > 0 ? 'PASS' : 'FAIL', text: `free cash flow margin ${Math.round(x.fcfm)}%` });
  if (fin(x.roce) && fin(x.roceP)) {
    const d = x.roce - x.roceP;
    checks.push({ key: 'roic', label: 'Incremental ROIC', result: d >= 0 && x.roce >= 12 ? 'PASS' : 'FAIL', text: `ROCE ${Math.round(x.roce)}% vs ${Math.round(x.roceP)}% a year before` });
  } else if (fin(x.roce)) checks.push({ key: 'roic', label: 'Incremental ROIC', result: 'UNKNOWN', text: `ROCE ${Math.round(x.roce)}% (no prior year to compare)` });
  else checks.push({ key: 'roic', label: 'Incremental ROIC', result: 'UNKNOWN', text: 'no figure' });
  checks.push(!fin(x.pe) || x.pe <= 0 ? { key: 'valuation', label: 'Valuation', result: 'UNKNOWN', text: fin(x.pe) ? 'loss-making (no P/E)' : 'no P/E' }
    : { key: 'valuation', label: 'Valuation', result: x.pe <= 40 ? 'PASS' : 'FAIL', text: `P/E ${Math.round(x.pe)}${x.pe > 40 ? ' — the change must be large to justify it' : ''}` });
  return { checks, pass: checks.filter((c) => c.result === 'PASS').length, known: checks.filter((c) => c.result !== 'UNKNOWN').length };
}

/** One summary per radar entry (the fields the screener already sends; all optional). */
export function frameworkOf(e: {
  stage?: number | null; evidence_score?: number | null; evidence_breadth?: number | null; evidence_label?: string | null; caution_level?: number | null;
  patterns?: ReadonlyArray<{ key: string; hits: number }> | null; facts?: ValidationFacts | null;
  insight?: { transformation?: { state?: string; tier?: string; gates?: ReadonlyArray<{ result: string }> } | null } | null;
}) {
  const tr = e.insight?.transformation || null;
  return {
    stage: stageRead(e.stage),
    evidence: evidenceRead({ breadth: e.evidence_breadth, peak: e.evidence_score, peakLabel: e.evidence_label, radarState: tr?.state ?? null, tier: tr?.tier ?? null, caution: e.caution_level, failedGate: !!tr?.gates?.some((g) => g.result === 'FAIL') }),
    simultaneous: simultaneousOf(e.patterns),
    validation: validationOf(e.facts),
  };
}

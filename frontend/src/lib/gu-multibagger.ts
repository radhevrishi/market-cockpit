// zzz1377 — Multibagger score for Guidance Upgrades (the owner's frameworks, 14 Dec 2026):
//   · the 10-stage inflection ladder (sweet spot 3–7),
//   · Story → Evidence: the 11-item evidence checklist and its scoring guide (≥9 build / 7–8 hold-add / 5–6 watch / 3–4 small / ≤2 avoid),
//   · the 15 multibagger transformation patterns ("find 3–5 independent changes at once"),
//   · VALIDATION: revenue growth · EBITDA margin · cash conversion · incremental ROIC · valuation.
// Pure: reads what the focus list already has (guidance row, company figures, decision, Sky Gold flags, fair value, the "already
// rewarded" read) plus — when the Transformation Radar has read the company's concall — the radar's own stage, evidence and patterns.
// A figure that is not known never counts as met; when under half the score rests on known figures it says "not enough data".
// The score ranks research leads. It is not a buy call and it never reads a price trend (the price only enters as valuation and
// as the "already rewarded" cap).
import { LADDER, PATTERN_BY_KEY, evidenceBandOf, EVIDENCE_BANDS, SWEET_SPOT, type EvidenceBand } from './transformation-framework';
import type { SkyFacts } from './gu-skygold-facts';

export type MbBand = 'HIGH' | 'GOOD' | 'WATCH' | 'LOW';
export const MB_BAND: Record<MbBand, { label: string; color: string; min: number }> = {
  HIGH: { label: 'High multibagger potential', color: 'var(--mc-bullish)', min: 75 },
  GOOD: { label: 'Good potential', color: 'var(--mc-bullish)', min: 60 },
  WATCH: { label: 'Watch', color: '#B7791F', min: 45 },
  LOW: { label: 'Low', color: 'var(--mc-text-2)', min: 0 },
};
export const mbBandOf = (s: number): MbBand => (s >= 75 ? 'HIGH' : s >= 60 ? 'GOOD' : s >= 45 ? 'WATCH' : 'LOW');
export const MB_WEIGHTS = { runway: 20, credibility: 15, stage: 15, evidence: 15, patterns: 15, validation: 20 } as const;

/** What the Transformation Radar read from the company's own concall (India). All optional. */
export interface MbRadar {
  stage: number | null;
  /** checklist items with realised proof in management's words (0–11) */
  evidenceTotal: number | null;
  /** the radar's own action band after its checks (never higher than the total says) */
  evidenceShown?: EvidenceBand | null;
  /** pattern keys with repeated mentions, one per family (lib/transformation-framework simultaneousOf) */
  patterns: string[];
  quote?: string | null; date?: string | null; doc?: string | null; state?: string | null;
}
export interface MbInput {
  row: {
    market: 'IN' | 'US'; growthPct: number | null; growthPeriod?: string | null; growthTrust?: string | null; growthType?: string | null;
    raised?: string | null; raisePct?: number | null; smallRaise?: boolean; cutDate?: string | null; growthStale?: boolean; size?: 'SMALL_MID' | 'LARGE' | null;
  };
  facts: SkyFacts | null;
  decision?: { delivery?: string | null; fresh?: { stale?: boolean } | null; peg?: number | null; track?: { label?: string | null } | null } | null;
  sky?: { flags?: Array<{ id: string; label: string }>; checks?: Array<{ id: string; status: string }> } | null;
  fvUpsidePct?: number | null;
  rewarded?: boolean | null;
  radar?: MbRadar | null;
}
export type MbState = 'yes' | 'no' | 'unknown';
export interface MbEvidenceItem { n: number; label: string; state: MbState; why: string }
export interface MbPart { id: keyof typeof MB_WEIGHTS; label: string; max: number; points: number; known: boolean; detail: string }
export interface MbValidation { key: string; label: string; result: 'PASS' | 'PARTIAL' | 'FAIL' | 'UNKNOWN'; text: string }
export interface Multibagger {
  /** null = not enough data to score */ score: number | null; band: MbBand | null; label: string;
  action: string;
  stage: { n: number | null; name: string; sweet: boolean; source: 'radar' | 'figures' | 'none'; text: string };
  evidence: { total: number; band: EvidenceBand; items: MbEvidenceItem[]; source: string };
  patterns: { count: number; names: string[]; source: string };
  validation: MbValidation[];
  parts: MbPart[];
  caps: string[];
  plus: string[]; minus: string[];
  /** share of the score's weight resting on known figures, 0–1 */ coverage: number;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}%`;

/** India small & mid line ₹30,000 Cr; USA $10B (facts.mcap: ₹ Cr / $ million). */
function isLarge(market: 'IN' | 'US', mcap: number | null | undefined, size: string | null | undefined): boolean {
  if (size === 'LARGE') return true;
  if (!fin(mcap) || mcap <= 0) return false;
  return market === 'IN' ? mcap > 30_000 : mcap > 10_000;
}

/** Stage read from the reported figures when no concall read exists: only the stages the figures can prove (6, 7, 8). */
export function stageFromFigures(f: SkyFacts | null): { n: number | null; text: string } {
  if (!f) return { n: null, text: 'no figures' };
  const q = f.salesYoyQ, base = fin(f.salesCagr3y) ? f.salesCagr3y : fin(f.salesGrowthFy) ? f.salesGrowthFy : null;
  const opmUp = fin(f.opmNow) && fin(f.opmYearAgo) ? f.opmNow - f.opmYearAgo : null;
  if (!fin(q)) return { n: null, text: 'no quarterly sales growth' };
  const accel = q >= 20 && (base == null || q >= base + 5);
  if (accel && opmUp != null && opmUp >= 2) return { n: 8, text: `sales ${pct(q)} in the latest quarter${base != null ? ` vs ${pct(base)} before` : ''} and operating margin +${opmUp.toFixed(1)} pts` };
  if (accel) return { n: 7, text: `sales ${pct(q)} in the latest quarter${base != null ? ` vs ${pct(base)} before` : ''} — growth is speeding up` };
  if (q >= 10) return { n: 6, text: `sales growing ${pct(q)} — revenue is coming, not yet accelerating` };
  return { n: null, text: `sales ${pct(q)} — the figures show no inflection yet` };
}

function stagePoints(n: number | null): number {
  if (n == null) return 0;
  if (n >= SWEET_SPOT.from && n <= SWEET_SPOT.to) return 15;
  if (n === 8) return 11;
  if (n === 2) return 8;
  if (n >= 9) return 7;
  return n === 1 ? 5 : 2;
}

/** The 11-item evidence checklist, filled from the guidance row, the figures, the AI check and the radar stage. */
export function evidenceItems(i: MbInput): MbEvidenceItem[] {
  const f = i.facts, st = fin(i.radar?.stage) ? i.radar!.stage! : null, g = i.row;
  const cover = i.sky?.checks?.find((c) => c.id === 'cover')?.status;
  const byStage = (n: number, label: string): MbEvidenceItem => (st != null
    ? (st >= n ? { n: 0, label, state: 'yes', why: `concall at stage ${st} (${LADDER[st].name})` } : { n: 0, label, state: 'no', why: `concall at stage ${st} — not reached yet` })
    : { n: 0, label, state: 'unknown', why: 'no concall read on the Transformation Radar' });
  const opmUp = f && fin(f.opmNow) && fin(f.opmYearAgo) ? f.opmNow - f.opmYearAgo : null;
  const items: MbEvidenceItem[] = [
    { n: 0, label: 'Management statement (concall / filing)', state: 'yes', why: 'the company stated guidance' },
    fin(g.growthPct)
      ? { n: 0, label: 'Investor presentation / guidance (quantified)', state: g.growthTrust === 'derived' ? 'unknown' : 'yes', why: g.growthTrust === 'derived' ? 'growth worked out from company numbers, not stated' : `guided ${pct(g.growthPct)}${g.growthPeriod ? ` (${g.growthPeriod})` : ''}` }
      : { n: 0, label: 'Investor presentation / guidance (quantified)', state: 'unknown', why: 'no growth figure stated' },
    byStage(2, 'Capex approved / partnership / JV signed'),
    byStage(3, 'Facility ready / commissioning update'),
    byStage(4, 'Customer qualification / product approval'),
    st == null && f && fin(f.backlogGrowth) && f.backlogGrowth >= 10 ? { n: 0, label: 'Commercial order received (value / volume)', state: 'yes', why: `order backlog ${pct(f.backlogGrowth)} a year` } : byStage(5, 'Commercial order received (value / volume)'),
    f && fin(f.salesYoyQ) && f.salesYoyQ >= 20 ? { n: 0, label: 'Commercial production / ramp-up', state: 'yes', why: `sales ${pct(f.salesYoyQ)} in the latest quarter` } : byStage(6, 'Commercial production / ramp-up'),
    cover === 'pass' ? { n: 0, label: 'Revenue visibility (order book / guidance)', state: 'yes', why: 'AI check: capacity / orders / customers cover the plan' }
      : fin(g.growthPct) && g.growthTrust !== 'derived' ? { n: 0, label: 'Revenue visibility (order book / guidance)', state: 'yes', why: 'quantified guidance for the year' }
      : { n: 0, label: 'Revenue visibility (order book / guidance)', state: 'unknown', why: 'no stated guidance or order cover' },
    opmUp == null ? { n: 0, label: 'Margin improvement (gross / EBITDA)', state: 'unknown', why: 'no margin figures' }
      : { n: 0, label: 'Margin improvement (gross / EBITDA)', state: opmUp >= 1 ? 'yes' : opmUp <= -1 ? 'no' : 'unknown', why: `operating margin ${f!.opmYearAgo}% → ${f!.opmNow}%` },
    !f || (!fin(f.fcf) && !fin(f.cfoToPat)) ? { n: 0, label: 'Free cash flow improvement (OCF / FCF)', state: 'unknown', why: 'no cash-flow figures' }
      : (fin(f.fcf) && f.fcf > 0 && (!fin(f.cfoToPat) || f.cfoToPat >= 0.8)) ? { n: 0, label: 'Free cash flow improvement (OCF / FCF)', state: 'yes', why: `free cash flow positive${fin(f.cfoToPat) ? `, cash ${f.cfoToPat}× profit` : ''}` }
      : { n: 0, label: 'Free cash flow improvement (OCF / FCF)', state: 'no', why: fin(f.fcf) && f.fcf <= 0 ? 'free cash flow negative' : `cash only ${f.cfoToPat}× profit` },
    (() => {
      const second = (i.radar?.patterns || []).find((k) => k === 'customer' || k === 'export' || k === 'tam');
      if (st != null && st >= 9) return { n: 0, label: 'Second customer / product / market expansion', state: 'yes' as MbState, why: `concall at stage ${st}` };
      if (second) return { n: 0, label: 'Second customer / product / market expansion', state: 'yes' as MbState, why: `${PATTERN_BY_KEY[second].name} repeated in the concall` };
      return { n: 0, label: 'Second customer / product / market expansion', state: 'unknown' as MbState, why: i.radar ? 'not seen in the concall' : 'no concall read' };
    })(),
  ];
  return items.map((x, k) => ({ ...x, n: k + 1 }));
}

/** Figure-based pattern families (one per family), used with — or instead of — the radar's concall patterns. */
export function figurePatterns(f: SkyFacts | null): string[] {
  if (!f) return [];
  const out: string[] = [];
  if (fin(f.opmNow) && fin(f.opmYearAgo) && f.opmNow - f.opmYearAgo >= 2) out.push('margin');
  if (fin(f.opGrowthFy) && fin(f.salesGrowthFy) && f.salesGrowthFy > 0 && f.opGrowthFy >= f.salesGrowthFy + 5) out.push('utilisation');
  if (fin(f.debtGrowthX) && f.debtGrowthX <= 0.8 && fin(f.debtToEquity) && f.debtToEquity < 0.5) out.push('debt');
  return out;
}
const FAMILY: Record<string, string> = { margin: 'margin-mix', mix: 'margin-mix', capacity: 'capacity-util', utilisation: 'capacity-util' };

export function validationChecks(i: MbInput): MbValidation[] {
  const f = i.facts, g = i.row;
  const out: MbValidation[] = [];
  const rev = f && fin(f.salesYoyQ) ? { v: f.salesYoyQ, w: 'latest quarter' } : f && fin(f.salesGrowthFy) ? { v: f.salesGrowthFy, w: 'last full year' } : null;
  out.push(!rev ? { key: 'revenue', label: 'Revenue growth', result: 'UNKNOWN', text: 'no figure' }
    : { key: 'revenue', label: 'Revenue growth', result: rev.v >= 20 ? 'PASS' : rev.v >= 10 ? 'PARTIAL' : 'FAIL', text: `${rev.w} ${pct(rev.v)}` });
  if (f && fin(f.opmNow)) {
    const up = fin(f.opmYearAgo) ? f.opmNow - f.opmYearAgo : null;
    const res = f.opmNow >= 12 && (up == null || up >= 0) ? 'PASS' : f.opmNow >= 8 && (up == null || up > -2) ? 'PARTIAL' : 'FAIL';
    out.push({ key: 'margin', label: 'EBITDA margin', result: res, text: `operating margin ${f.opmNow}%${up != null ? ` (${up >= 0 ? '+' : ''}${up.toFixed(1)} pts in a year)` : ''}` });
  } else out.push({ key: 'margin', label: 'EBITDA margin', result: 'UNKNOWN', text: 'no figure' });
  if (f && (fin(f.cfoToPat) || fin(f.fcf))) {
    const c = f.cfoToPat, pos = fin(f.fcf) ? f.fcf > 0 : null;
    const res = (fin(c) ? c >= 0.8 : true) && pos !== false ? 'PASS' : (fin(c) && c >= 0.5) || pos === true ? 'PARTIAL' : 'FAIL';
    out.push({ key: 'cash', label: 'Cash conversion', result: res, text: [fin(c) ? `cash ${c}× profit` : null, pos == null ? null : pos ? 'free cash flow positive' : 'free cash flow negative'].filter(Boolean).join(', ') });
  } else out.push({ key: 'cash', label: 'Cash conversion', result: 'UNKNOWN', text: 'no figure' });
  if (f && fin(f.roce)) out.push({ key: 'roic', label: 'Return on capital', result: f.roce >= 18 ? 'PASS' : f.roce >= 12 ? 'PARTIAL' : 'FAIL', text: `ROCE ${Math.round(f.roce)}% (level; the prior year is not in these figures)` });
  else out.push({ key: 'roic', label: 'Return on capital', result: 'UNKNOWN', text: 'no figure' });
  const pe = f && fin(f.pe) && f.pe > 0 ? f.pe : null, gp = fin(g.growthPct) && g.growthPct > 0 ? g.growthPct : null;
  const peg = fin(i.decision?.peg) ? i.decision!.peg! : pe && gp ? pe / gp : null;
  const up = fin(i.fvUpsidePct) ? i.fvUpsidePct : null;
  if (peg == null && up == null) out.push({ key: 'valuation', label: 'Valuation', result: 'UNKNOWN', text: pe == null ? 'no P/E (loss-making or not known)' : 'no growth to compare the P/E with' });
  else {
    // zzz1430: with a price against comparable companies, that decides; P/E ÷ growth only when there is none
    const peer = f && fin(f.peer?.gapPct) ? f.peer!.gapPct : null;
    const good = peer != null ? peer >= 15 : (peg != null && peg <= 1.2) || (up != null && up >= 20), bad = peer != null ? peer <= -45 : (peg != null && peg > 2.5) || (pe != null && pe > 100) || (up != null && up < -20);
    out.push({ key: 'valuation', label: 'Valuation', result: bad ? 'FAIL' : good ? 'PASS' : 'PARTIAL', text: [pe != null ? `P/E ${Math.round(pe)}` : null, peg != null ? `÷ guided growth = ${peg.toFixed(1)}` : null, up != null ? `fair value ${pct(up)}` : null].filter(Boolean).join(' · ') });
  }
  return out;
}

export function multibaggerScore(i: MbInput): Multibagger {
  const f = i.facts, g = i.row, r = i.radar || null;
  const plus: string[] = [], minus: string[] = [], caps: string[] = [];
  const parts: MbPart[] = [];

  // 1 · runway: the guided growth itself
  {
    const gp = g.growthPct;
    let p = 0;
    if (fin(gp)) p = gp >= 40 ? 20 : gp >= 30 ? 17 : gp >= 20 ? 13 : gp >= 15 ? 9 : gp >= 10 ? 5 : 2;
    if (fin(gp) && g.growthTrust === 'derived') p = Math.round(p * 0.8);
    parts.push({ id: 'runway', label: 'Growth runway (guided)', max: 20, points: p, known: fin(gp), detail: fin(gp) ? `guided ${pct(gp)}${g.growthPeriod ? ` for ${g.growthPeriod}` : ''}${g.growthTrust === 'derived' ? ' (worked out, counts 80%)' : ''}` : 'no guided growth figure' });
    if (fin(gp) && gp >= 30) plus.push(`guides ${pct(gp)} growth`);
  }
  // 2 · credibility: raise, delivery, track record, freshness, cut
  {
    const d = i.decision || null;
    let p = 6; const bits: string[] = [];
    if (g.raised && !g.smallRaise) { p += 4; bits.push('raised'); if (fin(g.raisePct) && g.raisePct >= 15) { p += 1; } plus.push('guidance raised'); }
    const del = d?.delivery;
    if (del === 'AHEAD') { p += 3; bits.push('delivering ahead'); plus.push('delivering ahead of the guide'); }
    else if (del === 'ON_TRACK') { p += 2; bits.push('on track'); }
    else if (del === 'BEHIND') { p -= 2; bits.push('behind the guide'); minus.push('behind the guided pace'); }
    else if (del === 'FAR_BEHIND') { p -= 5; bits.push('far behind'); minus.push('far behind the guided pace'); }
    const tr = d?.track?.label;
    if (tr === 'RELIABLE') { p += 3; bits.push('reliable track record'); plus.push('reliable guidance track record'); }
    else if (tr === 'UNRELIABLE') { p -= 4; bits.push('unreliable track record'); minus.push('unreliable track record'); }
    if (g.growthStale || d?.fresh?.stale) { p -= 2; bits.push('guide getting old'); }
    if (g.cutDate) { p -= 6; bits.push('guidance cut'); minus.push('guidance cut in the window'); }
    parts.push({ id: 'credibility', label: 'Guidance credibility', max: 15, points: Math.max(0, Math.min(15, p)), known: !!(d || g.raised || g.cutDate), detail: bits.join(' · ') || 'first guidance — no history to judge' });
  }
  // 3 · stage on the 10-stage ladder
  let stage: Multibagger['stage'];
  {
    const fs = stageFromFigures(f);
    const n = fin(r?.stage) ? r!.stage! : fs.n;
    const source: 'radar' | 'figures' | 'none' = fin(r?.stage) ? 'radar' : fs.n != null ? 'figures' : 'none';
    const sweet = n != null && n >= SWEET_SPOT.from && n <= SWEET_SPOT.to;
    stage = { n, name: n != null ? LADDER[Math.max(0, Math.min(10, n))].name : 'not known', sweet, source, text: source === 'radar' ? `from the concall (${r?.doc || 'radar'})` : source === 'figures' ? `from the figures: ${fs.text}` : 'no concall read and the figures show no inflection' };
    parts.push({ id: 'stage', label: 'Inflection stage (10-stage ladder)', max: 15, points: stagePoints(n), known: n != null, detail: n != null ? `stage ${n} — ${stage.name}${sweet ? ' (sweet spot 3–7)' : n >= 9 ? ' (proven and scaling — usually priced)' : n >= 8 ? ' (past the sweet spot)' : ' (early)'}` : stage.text });
    if (sweet) plus.push(`stage ${n} — in the 3–7 sweet spot`);
  }
  // 4 · Story → Evidence
  const items = evidenceItems(i);
  const yes = items.filter((x) => x.state === 'yes').length;
  const total = Math.max(yes, fin(r?.evidenceTotal) ? r!.evidenceTotal! : 0);
  const evSource = r && fin(r.evidenceTotal) && r.evidenceTotal > yes ? `the concall read counted ${r.evidenceTotal} of 11 (below: ${yes} shown from figures and guidance)` : r ? 'concall + figures + guidance' : 'figures + guidance (no concall read)';
  let eband = evidenceBandOf(total);
  if (r?.evidenceShown) { const order: EvidenceBand[] = ['VERY_EARLY', 'IDEA', 'EARLY_TRACTION', 'ON_TRACK', 'HIGH_CONVICTION']; if (order.indexOf(r.evidenceShown) < order.indexOf(eband) && total <= (r.evidenceTotal ?? 0)) eband = r.evidenceShown; }
  {
    const p = Math.round((Math.min(11, total) / 11) * 15);
    parts.push({ id: 'evidence', label: 'Story → Evidence (11 checks)', max: 15, points: p, known: true, detail: `${total} of 11 with proof — ${EVIDENCE_BANDS[eband].meaning}` });
    if (total >= 7) plus.push(`${total} of 11 evidence checks proved`);
    else if (total <= 2) minus.push('mostly a story — under 3 of 11 evidence checks');
  }
  // 5 · transformations at once (radar concall patterns + what the figures show; related patterns count once; perception never)
  let patterns: Multibagger['patterns'];
  {
    const keys = [...(r?.patterns || []), ...figurePatterns(f)].filter((k) => k !== 'perception' && PATTERN_BY_KEY[k]);
    const fam = new Set<string>(); const names: string[] = [];
    for (const k of keys) { const fk = FAMILY[k] || k; if (fam.has(fk)) continue; fam.add(fk); names.push(PATTERN_BY_KEY[k].name); }
    const c = names.length;
    const known = !!r || figurePatterns(f).length > 0 || !!f;
    patterns = { count: c, names, source: r ? 'concall + figures' : 'figures only (no concall read)' };
    parts.push({ id: 'patterns', label: 'Transformations at once (15 patterns)', max: 15, points: c >= 3 ? 15 : c === 2 ? 10 : c === 1 ? 5 : 0, known, detail: c ? `${c}: ${names.join(', ')}${c < 3 ? ' — the framework looks for 3–5' : ''}` : 'no repeated transformation seen' });
    if (c >= 3) plus.push(`${c} transformations at once`);
  }
  // 6 · validation
  const validation = validationChecks(i);
  {
    const val = (x: MbValidation) => (x.result === 'PASS' ? 4 : x.result === 'PARTIAL' ? 2 : 0);
    const known = validation.filter((x) => x.result !== 'UNKNOWN');
    parts.push({ id: 'validation', label: 'Validation (growth · margin · cash · ROCE · valuation)', max: 20, points: validation.reduce((s, x) => s + val(x), 0), known: known.length >= 3, detail: validation.map((x) => `${x.label}: ${x.result === 'UNKNOWN' ? '—' : x.result.toLowerCase()}`).join(' · ') });
    for (const x of validation) if (x.result === 'FAIL') minus.push(`${x.label.toLowerCase()}: ${x.text}`);
  }

  const knownW = parts.filter((p) => p.known).reduce((s, p) => s + p.max, 0);
  const coverage = knownW / 100;
  let score = parts.reduce((s, p) => s + p.points, 0);

  // red flags from the Sky Gold read (−4 each, at most −12)
  const flagIds = new Set(['dilution', 'promoter', 'otherIncome', 'receivables', 'deferral', 'powerpoint', 'pledge', 'accounts']);
  const flags = (i.sky?.flags || []).filter((x) => flagIds.has(x.id));
  if (flags.length) { const pen = Math.min(12, flags.length * 4); score -= pen; minus.push(...flags.map((x) => x.label.toLowerCase())); }

  const cap = (n: number, why: string) => { if (score > n) { score = n; caps.push(why); } else caps.push(`${why} — not binding`); };
  if (isLarge(g.market, f?.mcap, g.size)) cap(55, 'large company — a multibagger needs a small base (capped at 55)');
  if (g.cutDate || i.decision?.delivery === 'FAR_BEHIND') cap(50, g.cutDate ? 'guidance cut (capped at 50)' : 'far behind the guide (capped at 50)');
  if (i.decision?.track?.label === 'UNRELIABLE') cap(60, 'unreliable guidance track record (capped at 60)');
  if (f?.lossMaking && !(fin(f.fcf) && f.fcf > 0)) cap(55, 'loss-making without free cash flow (capped at 55)');
  if (total <= 2) cap(60, 'mostly a story — evidence ≤ 2 of 11 (capped at 60)');
  const val = validation.find((x) => x.key === 'valuation');
  if (val?.result === 'FAIL') cap(65, 'the price already assumes the plan (capped at 65)');
  if (i.rewarded === true) cap(70, 'already rewarded — price up 40%+ in 3 months (capped at 70)');
  const capsHit = caps;   // every cap that applies is listed; ones the score was already under say 'not binding'
  score = Math.max(0, Math.min(100, Math.round(score)));

  if (coverage < 0.5) {
    return { score: null, band: null, label: 'Not enough data', action: 'Read the company’s figures / concall first', stage, evidence: { total, band: eband, items, source: evSource }, patterns, validation, parts, caps: capsHit, plus, minus, coverage };
  }
  const band = mbBandOf(score);
  const action = band === 'HIGH' && total >= 7 ? 'Build / add (high conviction)'
    : score >= 60 ? (total >= 7 ? 'Hold / add on confirmation' : 'Watch closely — needs more proof')
    : score >= 45 ? 'Watch closely'
    : total >= 3 ? 'Small position / wait' : 'Avoid for now';
  return { score, band, label: MB_BAND[band].label, action, stage, evidence: { total, band: eband, items, source: evSource }, patterns, validation, parts, caps: capsHit, plus, minus, coverage };
}

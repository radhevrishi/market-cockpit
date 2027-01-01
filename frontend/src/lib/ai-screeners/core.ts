// zzz1396 — AI SCREENERS: five advanced screens that replace the owner's manual routine. Pure (no I/O), unit-tested in
// lib/__tests__/zzz1396-ai-screeners.test.ts. "AI" here means rules that read every source the portal already keeps
// (screener snapshot figures + the Intelligence evidence from earnings, guidance, filings, radar, events, capex, themes,
// flows) — no model call, no new spend.
//
// The five screens, one per question the owner asks by hand:
//   TI  🧬 Transformation Inflection — where is the company on the 10-stage ladder, how many of the 15 transformations are
//        happening at once, and do the numbers validate it? (owner's ladder + Story → Evidence → Score → Action images)
//   EPS 💹 EPS 5-Bagger Path — can EPS grow enough, and the P/E re-rate enough, for 5× in four years? (owner's 5-bagger EPS doc:
//        work backwards, unchanged-P/E case first, re-rating as a separate step, confidence by evidence)
//   HB  🏔 100-Bagger Compounder — the 15-criteria /150 score of the 100-bagger scanner reports, from real figures
//   EM  🚀 Earnings Momentum Leader — strong result + Stage 2 + RS leader near highs, Suresh's EMA ladder and "do not chase"
//   RC  🔄 Rotation & Smart Money — leading theme + money / filing catalyst + improving RS, before the move is rewarded
// Every check says PASS / FAIL / NOT KNOWN with the figure behind it. A missing figure never passes.
// Owner rules applied to all five: small and mid companies only, enough trading to enter and exit.

import { clausesOf, proved, stated, DEAL_RE, NOT_DEAL_RE, NOT_APPROVAL_RE, STAGE_RE, TR_RE, type Clause } from './proof';   // zzz1408
export type Mkt = 'IN' | 'US';
export type ScreenId = 'TI' | 'EPS' | 'HB' | 'EM' | 'RC' | 'BB' | 'SD';
export type Verdict = 'BUILD' | 'ADD' | 'WATCH' | 'EARLY' | 'AVOID' | 'NA';
export type CheckState = 'pass' | 'fail' | 'na';
export interface Check { id: string; label: string; state: CheckState; why: string }
export interface ScreenResult {
  id: ScreenId; score: number; pass: boolean; verdict: Verdict; headline: string; checks: Check[];
  /** TI: ladder stage 1–10 (0 = none) · EPS: modelled 4-year price multiple */
  stage?: number; multiple?: number | null; klass?: string; confidence?: 'High' | 'Medium' | 'Low';
  missing: string[];
}
export interface EvidenceLine { family: string; tool: string; line: string; date: string | null }
export interface AsInput {
  m: Mkt; t: string; n: string; ind: string | null;
  /** snapshot row (stock screener) */
  r: Record<string, any>;
  rs: number | null;
  evidence: EvidenceLine[];
  /** zzz1409b — the company's own text (text-store); read by the Transformation screen only */
  own?: EvidenceLine[];
  held: boolean; rejected: boolean;
}

export const SCREENS: Array<{ id: ScreenId; icon: string; name: string; question: string; source: string }> = [
  { id: 'TI', icon: '🧬', name: 'Transformation Inflection', question: 'Is the business changing — and is it far enough up the ladder that the numbers prove it?', source: '10-Stage Inflection Ladder · Story → Evidence → Score → Action · 15 multibagger transformation patterns' },
  { id: 'EPS', icon: '💹', name: 'EPS 5-Bagger Path', question: 'Can earnings per share, and then the P/E, get this stock to 5× in about four years?', source: '5-Bagger EPS note: work backwards, earnings bridge, separate re-rating, sensitivity, confidence' },
  { id: 'HB', icon: '🏔', name: '100-Bagger Compounder', question: 'Does it have the traits of past 100-baggers: runway, moat, cash, owners, price?', source: '100-Bagger Scanner reports (USA + India, Mar–Apr 2026): 15 criteria, /150' },
  { id: 'EM', icon: '🚀', name: 'Earnings Momentum Leader', question: 'Did a strong result just meet a strong chart — and is it still buyable, not chased?', source: "O'Neil / Minervini / Weinstein + Suresh K's rules (10-21-63 EMA ladder, add on strength, size first)" },
  { id: 'RC', icon: '🔄', name: 'Rotation & Smart Money', question: 'Is money rotating into its theme, with a filing or deal behind it, before the move is rewarded?', source: 'Suresh K rotation notes · Theme Rotation · Inflection Radar · smart-money deals · special situations' },
  { id: 'BB', icon: '🏗', name: 'Base → Breakout (500-bagger pattern)', question: 'Is a good, small business leaving a long quiet base on heavy volume — the real entry, not bottom fishing?', source: '500-Baggers study (neglect → trigger → breakout → staircase) · Visual Pattern Library (cup, VCP, flat base, RS before price)' },
  { id: 'SD', icon: '🛡', name: 'Hold / Sell Check (your book)', question: 'For what you own: is the character intact — hold through the noise — or has growth or return on capital broken?', source: '100-Bagger Framework (advanced): master sell framework, ROCE rule, 2-weak-quarters rule, never sell on price alone' },
];

export const LARGE_CAP: Record<Mkt, number> = { IN: 30_000, US: 10_000 };   // ₹ Cr / $ million
export const MIN_CAP: Record<Mkt, number> = { IN: 300, US: 200 };
export const MIN_TRADED: Record<Mkt, number> = { IN: 2, US: 2 };            // ₹ Cr / $ million a day

const num = (v: unknown): number | null => { const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN; return Number.isFinite(x) ? x : null; };
const pct = (v: number | null, d = 0) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(d)}%`);
const f1 = (v: number | null, d = 1) => (v == null ? '—' : v.toFixed(d));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ck = (id: string, label: string, ok: boolean | null, why: string): Check => ({ id, label, state: ok == null ? 'na' : ok ? 'pass' : 'fail', why });

export function tradedOf(m: Mkt, r: Record<string, any>): number | null {
  const px = num(r.px ?? r.scanPx), vol = num(r.avgVol30);
  return px != null && vol != null ? (m === 'IN' ? px * vol / 1e7 : px * vol / 1e6) : null;
}
/** The owner's universe rule: small / mid, listed long enough to have figures, liquid enough. Returns a reason when out. */
export function outOfUniverse(m: Mkt, r: Record<string, any>): string | null {
  const mc = num(r.mc);
  if (mc == null) return 'no market value';
  if (mc > LARGE_CAP[m]) return 'large company';
  if (mc < MIN_CAP[m]) return 'too small';
  const tv = tradedOf(m, r);
  if (tv != null && tv < MIN_TRADED[m]) return 'thinly traded';
  return null;
}
const LENDER_RE = /\b(bank|banks|nbfc|finance|financ|lending|lender|insurance|asset management|housing finance|microfinance|capital markets?|broker|reit|invit)\b/i;
export const isLender = (ind: string | null) => !!ind && LENDER_RE.test(ind);
export const CYCLICAL_RE = /(steel|\biron|metal|mining|minerals|alumin|copper|zinc|cement|sugar|\boil\b|\bgas\b|refin|petro|coal|fertili[sz]|commodit|shipping|marine|paper|textile|real estate|construction|airline|ferro|manganese|chemicals? \(commodity\))/i;
const MEGATREND_RE = /\b(defen[cs]e|aerospace|electronic|semiconductor|power|electric|renewable|solar|wind|data|software|cloud|cyber|pharma|cdmo|biotech|healthcare|capital goods|industrial machinery|ev\b|battery|railway|water|automation|robot|telecom|fintech|payment)\b/i;

const text = (x: AsInput) => x.evidence.map((e) => e.line).join(' · ').toLowerCase();
const hasFam = (x: AsInput, f: string) => x.evidence.some((e) => e.family === f);
const famLine = (x: AsInput, f: string) => x.evidence.find((e) => e.family === f)?.line ?? null;
const earnTier = (x: AsInput): 'BLOCKBUSTER' | 'STRONG' | null => { const l = famLine(x, 'EARNINGS') || ''; return /BLOCKBUSTER/.test(l) ? 'BLOCKBUSTER' : /STRONG/.test(l) ? 'STRONG' : null; };

/** common figures, worked out once */
export interface Figs {
  revQ: number | null; revT: number | null; revA: number | null; epsQ: number | null; epsT: number | null;
  opmT: number | null; opmF: number | null; gm: number | null; fcfm: number | null; nm: number | null;
  roce: number | null; roceF: number | null; roe: number | null; de: number | null; deF: number | null; pe: number | null;
  mc: number | null; prom: number | null; hiPct: number | null; p3m: number | null; p1y: number | null;
}
export function figs(x: AsInput): Figs {
  const r = x.r;
  const px = num(r.px ?? r.scanPx), hi = num(r.hi52);
  return {
    revQ: num(r.revQYoY), revT: num(r.revTTMYoY), revA: num(r.revAYoY), epsQ: num(r.epsQYoY), epsT: num(r.epsTTMYoY),
    opmT: num(r.opmTTM), opmF: num(r.opmFY), gm: num(r.gmFY), fcfm: num(r.fcfmT ?? r.fcfmTTM), nm: num(r.nmTTM),
    roce: num(r.roceTTM ?? r.roceFY), roceF: num(x.m === 'IN' ? r.roceP : r.roceTTM != null ? r.roceFY : r.roceP),   // zzz1408: India's roceTTM IS roceFY (screener.in is yearly) — compare with the year before
     roe: num(r.roeTTM ?? r.roeFY), de: num(r.de), deF: num(r.deFY),
    pe: num(r.pe), mc: num(r.mc), prom: num(r.prom), hiPct: px != null && hi != null && hi > 0 ? (px / hi) * 100 : null,
    p3m: num(r.perf3M), p1y: num(r.perf1Y),
  };
}
const revGrowth = (g: Figs) => g.revQ ?? g.revT ?? g.revA;

// ═══ 1. TRANSFORMATION INFLECTION ════════════════════════════════════════════
const LADDER: Array<{ stage: number; label: string }> = [
  { stage: 1, label: 'Strategy announced' }, { stage: 2, label: 'Partnership / capex approved' }, { stage: 3, label: 'Facility ready' },
  { stage: 4, label: 'Customer qualification' }, { stage: 5, label: 'First commercial order' }, { stage: 6, label: 'First revenue' },
  { stage: 7, label: 'Revenue accelerates' }, { stage: 8, label: 'Margin expands' }, { stage: 9, label: 'Second / third customer' }, { stage: 10, label: 'Capacity expanded again' },
];
export const TRANSFORMS: Array<{ id: number; label: string }> = [
  { id: 1, label: 'Low → high margin' }, { id: 2, label: 'Commodity → CDMO / specialty' }, { id: 3, label: 'Debt → growth' },
  { id: 4, label: 'Traditional → technology' }, { id: 5, label: 'Capacity inflection' }, { id: 6, label: 'Customer inflection' },
  { id: 7, label: 'Parent transformation' }, { id: 8, label: 'Acquisition transformation' }, { id: 9, label: 'Product-mix shift' },
  { id: 10, label: 'TAM expansion' }, { id: 11, label: 'Export inflection' }, { id: 12, label: 'Utilisation inflection' },
  { id: 13, label: 'Recurring revenue' }, { id: 14, label: 'Consolidation winner' }, { id: 15, label: 'Perception (not counted)' },
];

/** Evidence that is an actual statement about the business: an app score ("Next PGEL score 62") proves nothing. */
const proofLines = (x: AsInput) => x.evidence.filter((e) => e.tool !== 'Next PGEL' && ['EVENT', 'RADAR', 'GUIDANCE', 'FLOW'].includes(e.family)).map((e) => e.line);
const dealIn = (cs: Clause[], f: typeof proved) => f(cs.filter((c) => !NOT_DEAL_RE.test(c.t)), DEAL_RE);

/** zzz1408 — a stage from 3 up needs a clause saying it HAPPENED (lib/ai-screeners/proof). 9 and 10 are second rounds: they need a
 *  first round (an order, production or accelerating revenue; for 10 also a facility already running) — one loose word is not enough. */
export function ladderStage(x: AsInput, g: Figs, cs: Clause[] = clausesOf(proofLines(x))): { stage: number; reached: number[]; quotes: Record<number, string> } {
  const reached: number[] = []; const quotes: Record<number, string> = {};
  const hit = (n: number, q: string | null) => { if (q) { reached.push(n); quotes[n] = q; } };
  hit(1, stated(cs, STAGE_RE[1])); hit(2, stated(cs, STAGE_RE[2]) ?? dealIn(cs, stated));
  for (const n of [3, 4, 5, 6]) hit(n, proved(n === 4 ? cs.filter((c) => !NOT_APPROVAL_RE.test(c.t)) : cs, STAGE_RE[n]));
  const rg = revGrowth(g);
  if (rg != null && rg >= 25 && (g.revA == null || rg >= g.revA + 8)) reached.push(7);
  if (g.opmT != null && g.opmF != null && g.opmT - g.opmF >= 1.5) reached.push(8);
  const first = reached.some((n) => n === 5 || n === 6 || n === 7);
  if (first) hit(9, proved(cs, STAGE_RE[9]));
  const again = proved(cs, STAGE_RE[10]);
  if (again) { if (first && reached.includes(3) && quotes[3] !== again) hit(10, again); else if (!reached.includes(3)) hit(3, again); }
  // the ladder position comes from business evidence (text). Figures alone can only confirm the commercial phase (7):
  // margin expansion is checked separately as validation, so a figure-only stage 8 never pushes a name past the sweet spot.
  const said = reached.filter((s) => s !== 7 && s !== 8);
  // zzz1413: 7 is only said when revenue really accelerates (a margin gain alone put LB, +40% after +81%, there), and only on top of
  // a step that happened (3+): a plan plus a good quarter is still a plan.
  const fig = reached.includes(7) && said.some((s) => s >= 3) ? 7 : 0;
  return { stage: Math.max(0, ...said, fig), reached, quotes };
}

export function transformations(x: AsInput, g: Figs, reached: number[], cs: Clause[] = clausesOf(proofLines(x))): number[] {
  const out: number[] = [];
  const rg = revGrowth(g);
  if (g.opmT != null && g.opmF != null && g.opmT - g.opmF >= 2) out.push(1);
  if ((g.de != null && g.deF != null && g.deF - g.de >= 0.15 && (rg ?? 0) > 10)) out.push(3);
  if (reached.includes(3) || reached.includes(10)) out.push(5);
  if (reached.includes(5) || reached.includes(4)) out.push(6);
  if (dealIn(cs, proved)) out.push(8);
  if ((rg ?? 0) >= 20 && g.opmT != null && g.opmF != null && g.opmT - g.opmF >= 1) out.push(12);
  for (const [id, re] of Object.entries(TR_RE)) if (proved(cs, re)) out.push(Number(id));
  return [...new Set(out)].sort((a, b) => a - b);
}

export function screenTI(x0: AsInput): ScreenResult {
  const x = x0.own?.length ? { ...x0, evidence: [...x0.evidence, ...x0.own] } : x0;
  const g = figs(x);
  const cs = clausesOf(proofLines(x));
  const { stage, reached, quotes } = ladderStage(x, g, cs);
  const tr = transformations(x, g, reached, cs);
  const why = quotes[stage] ?? (stage === 7 ? `revenue ${pct(revGrowth(g))} now vs ${pct(g.revA)} last year` : '');
  const tx = text(x);
  const rg = revGrowth(g);
  // Story → Evidence checklist (11)
  const list: Array<[string, boolean | null]> = [
    ['Management statement (concall / filing)', hasFam(x, 'RADAR') || hasFam(x, 'EVENT') || null],
    ['Guidance quantified', hasFam(x, 'GUIDANCE') || null],
    ['Capex / partnership / JV', reached.includes(2) || null],
    ['Facility ready / commissioned', reached.includes(3) || null],
    ['Customer qualification / approval', reached.includes(4) || null],
    ['Commercial order received', reached.includes(5) || null],
    ['Commercial production / ramp-up', reached.includes(6) || null],
    ['Revenue visibility (order book / backlog)', (!!tx && /order ?book|backlog|visibility/.test(tx)) || null],
    ['Margin improvement', g.opmT != null && g.opmF != null ? g.opmT - g.opmF >= 1 : null],
    ['Free cash flow improving', g.fcfm != null ? g.fcfm > 0 : null],
    ['Second customer / product / market', reached.includes(9) || null],
  ];
  const evid = list.filter(([, v]) => v === true).length;
  const valid: Check[] = [
    ck('v-rev', 'Revenue growth ≥ 15%', rg == null ? null : rg >= 15, `revenue ${pct(rg)}`),
    ck('v-mgn', 'Operating margin maintained or higher', g.opmT == null || g.opmF == null ? null : g.opmT >= g.opmF, `operating margin ${f1(g.opmF)}% → ${f1(g.opmT)}%`),
    ck('v-cash', 'Cash conversion (FCF positive)', g.fcfm == null ? null : g.fcfm > 0, `FCF margin ${pct(g.fcfm)}`),
    ck('v-roic', 'Return on capital not falling', g.roce == null || g.roceF == null ? null : g.roce >= g.roceF - 1, `ROCE ${f1(g.roceF)}% → ${f1(g.roce)}%`),
    ck('v-val', 'P/E ≤ 80 and PEG ≤ 2', g.pe == null ? null : g.pe <= 0 || g.pe > 80 ? false : g.epsT == null ? null : g.epsT > 0 && g.pe / g.epsT <= 2, `P/E ${f1(g.pe)} · EPS growth ${pct(g.epsT)}`),
  ];
  const vPass = valid.filter((c) => c.state === 'pass').length;
  const stagePts = stage >= 3 && stage <= 7 ? 25 : stage >= 8 ? 18 : stage === 2 ? 12 : stage === 1 ? 5 : 0;
  const score = Math.round(stagePts + (evid / 11) * 30 + (Math.min(tr.length, 5) / 5) * 25 + (vPass / 5) * 20);
  const checks: Check[] = [
    ck('stage', 'Ladder stage in the sweet spot (3–7)', stage === 0 ? null : stage >= 3 && stage <= 7, stage ? `stage ${stage} · ${LADDER[stage - 1].label}${why ? ` (“${why.length > 90 ? `${why.slice(0, 88).replace(/\s+\S*$/, '')}…` : why}”)` : ''}` : 'no business evidence on file'),
    ck('tr', '3+ transformations at once', tr.length >= 3, tr.length ? tr.map((i) => TRANSFORMS[i - 1].label).join(', ') : 'none found'),
    ck('evid', 'Evidence ≥ 5 of 11 for the screen · 7 for Add', evid >= 5, `${evid} of 11 — ${list.filter(([, v]) => v === true).map(([l]) => l).join('; ') || 'nothing proven yet'}`),
    ...valid,
  ];
  const pass = stage >= 3 && stage <= 7 && tr.length >= 3 && vPass >= 3 && evid >= 5;   // zzz1408: a pass can no longer carry the verdict EARLY
  let verdict: Verdict = evid >= 9 ? 'BUILD' : evid >= 7 ? 'ADD' : evid >= 5 ? 'WATCH' : evid >= 3 ? 'EARLY' : 'AVOID';
  if (vPass < 3 && (verdict === 'BUILD' || verdict === 'ADD')) verdict = 'WATCH';
  const missing = list.filter(([, v]) => v !== true).map(([l]) => l).slice(0, 4);
  return { id: 'TI', score, pass, verdict, stage, checks, missing,
    headline: `${stage ? `Stage ${stage} (${LADDER[stage - 1].label})` : 'No ladder evidence'} · ${tr.length} transformation${tr.length === 1 ? '' : 's'} · evidence ${evid}/11 · numbers ${vPass}/5` };
}

// ═══ 2. EPS 5-BAGGER PATH ════════════════════════════════════════════════════
export const YEARS = 4;
/** EPS CAGR needed for `target`× in `years` at an exit P/E, from today's P/E. */
export const requiredCagr = (target: number, pe: number, exitPe: number, years = YEARS) => Math.pow((target * pe) / exitPe, 1 / years) - 1;
export function epsPath(g: Figs, quality: boolean, cyclical = false): { growth: number; epsMult: number; exitPe: number; atSamePe: number; withExit: number; parts: string[] } | null {
  if (g.pe == null || g.pe < 4 || g.pe > 300) return null;   // a P/E under 4 is a one-off gain or bad data
  if (g.nm == null || g.nm <= 1) return null;   // losses or a near-zero margin: an EPS multiple cannot be modelled
  const rev = [g.revT, g.revA, g.revQ].filter((v): v is number => v != null);
  if (!rev.length && g.epsT == null) return null;
  const revG = rev.length ? clamp(rev.reduce((a, b) => a + b, 0) / rev.length, -20, 50) : null;
  const lift = g.opmT != null && g.opmF != null && g.opmT > g.opmF ? Math.min(5, (g.opmT - g.opmF) * 1.5) : 0;
  let gr = revG != null ? revG * 0.85 + lift : (g.epsT as number) * 0.6;
  const parts = [`revenue ${pct(revG)} a year × 0.85 (fade)`, lift ? `+${lift.toFixed(1)} pts margin lift` : 'no margin lift'];
  if (g.epsT != null && revG != null && g.epsT < gr) { gr = (gr + Math.max(g.epsT, -20)) / 2; parts.push(`averaged with EPS ${pct(g.epsT)}`); }
  gr = clamp(gr, -10, cyclical ? 15 : 45);   // cyclicals: peak growth does not last — capped at 15% a year
  if (cyclical) parts.push('cyclical: growth capped at 15% a year');
  const epsMult = Math.pow(1 + gr / 100, YEARS);
  // re-rating is a separate scenario: quality earns up to 25–30×; a stretched P/E de-rates
  // the P/E only rises with a justification (ROCE ≥ 18% and positive FCF), and then at most 2×; otherwise it can only fall
  const exitPe = quality ? Math.min(clamp(Math.max(g.pe, 20), 15, 30), g.pe * 2) : Math.min(g.pe, 22);
  const rerate = exitPe / g.pe;
  return { growth: gr, epsMult, exitPe, atSamePe: epsMult, withExit: epsMult * rerate, parts };
}
export function screenEPS(x: AsInput): ScreenResult {
  const g = figs(x);
  const cyclical = !!x.ind && CYCLICAL_RE.test(x.ind);
  const quality = !cyclical && (g.roce ?? 0) >= 18 && (g.fcfm ?? -1) > 0;
  const p = epsPath(g, quality, cyclical);   // cyclicals never count as quality, so they get no re-rating
  const tier = earnTier(x);
  const conf: Array<[string, boolean | null]> = [
    ['Recent STRONG / BLOCKBUSTER result', tier ? true : null],
    ['Guidance on file (raised / quantified)', hasFam(x, 'GUIDANCE') || null],
    ['Cash backs the profit (FCF positive)', g.fcfm == null ? null : g.fcfm > 0],
    ['Return on capital rising', g.roce == null || g.roceF == null ? null : g.roce > g.roceF],
    ['Order / capacity evidence', hasFam(x, 'EVENT') || hasFam(x, 'RADAR') || null],
  ];
  const confN = conf.filter(([, v]) => v === true).length;
  const confidence: 'High' | 'Medium' | 'Low' = cyclical ? (confN >= 3 ? 'Medium' : 'Low') : confN >= 3 ? 'High' : confN === 2 ? 'Medium' : 'Low';
  if (!p) return { id: 'EPS', score: 0, pass: false, verdict: 'NA', headline: 'No steady profit (P/E, margin or growth missing) — the earnings path cannot be modelled', checks: [ck('pe', 'Positive P/E', null, `P/E ${f1(g.pe)}`)], missing: ['P/E and growth figures'], multiple: null, confidence };
  const pe = g.pe as number;   // epsPath returns null without a positive P/E
  const need5 = requiredCagr(5, pe, p.exitPe) * 100;
  const invalid = (g.revT ?? 0) < -5 && (g.epsT ?? 0) < -10;
  const klass = invalid ? 'Thesis invalidated' : p.withExit >= 5 ? (confidence === 'Low' ? 'Upside case only' : 'Supported 5× candidate') : p.withExit >= 3 ? 'Research candidate' : 'Below target';
  const score = Math.round(clamp((p.withExit / 5) * 70, 0, 100) * (confidence === 'High' ? 1 : confidence === 'Medium' ? 0.85 : 0.65));
  const checks: Check[] = [
    ck('growth', `Supported EPS growth ≥ needed (${need5.toFixed(0)}% a year for 5× at ${p.exitPe.toFixed(0)}× exit)`, p.growth >= need5, `modelled ${p.growth.toFixed(0)}% a year — ${p.parts.join(', ')}`),
    ck('same', `Unchanged P/E case first: ${p.atSamePe.toFixed(1)}× in 4 years (5× would need ${(requiredCagr(5, pe, pe) * 100).toFixed(1)}% a year)`, p.atSamePe >= 2, `EPS ${p.epsMult.toFixed(1)}× at today's P/E ${f1(g.pe)} — 2×+ passes`),
    ck('exit', 'With justified exit P/E: 5×', p.withExit >= 5, `${p.withExit.toFixed(1)}× at ${p.exitPe.toFixed(0)}× (${quality ? 'quality earns a higher multiple' : 'no re-rating without ROCE ≥ 18% and positive FCF'})`),
    ...conf.map(([l, v], i) => ck(`c${i}`, l, v, v === true ? 'on file' : v === false ? 'no' : 'not known')),
    ck('val', 'Entry P/E not stretched (≤ 40)', pe <= 40, `P/E ${f1(g.pe)}`),
  ];
  const verdict: Verdict = invalid ? 'AVOID' : klass === 'Supported 5× candidate' ? (confidence === 'High' ? 'BUILD' : 'ADD') : klass === 'Upside case only' || klass === 'Research candidate' ? 'WATCH' : 'EARLY';
  return { id: 'EPS', score, pass: !invalid && p.withExit >= 5 && confidence !== 'Low', verdict, multiple: Math.round(p.withExit * 10) / 10, klass, confidence, checks,
    missing: conf.filter(([, v]) => v !== true).map(([l]) => l).slice(0, 3),
    headline: `${klass} · ${p.withExit.toFixed(1)}× in 4 yrs (EPS ${p.epsMult.toFixed(1)}×, P/E ${f1(g.pe, 0)} → ${p.exitPe.toFixed(0)}) · ${confidence} confidence` };
}

// ═══ 3. 100-BAGGER COMPOUNDER (/150) ═════════════════════════════════════════
export function screenHB(x: AsInput): ScreenResult {
  const g = figs(x), r = x.r;
  const rg = g.revT ?? g.revA ?? g.revQ;
  const peg = g.pe != null && g.pe > 0 && g.epsT != null && g.epsT > 0 ? g.pe / g.epsT : null;
  const catalysts = ['EVENT', 'RADAR', 'GUIDANCE', 'EARNINGS'].filter((f) => hasFam(x, f)).length;
  const crit: Array<{ id: string; label: string; v: number | null; why: string }> = [
    { id: 'tam', label: 'Future TAM / theme', v: hasFam(x, 'THEME') ? 9 : x.ind && MEGATREND_RE.test(x.ind) ? 8 : x.ind ? 5 : null, why: x.ind || 'industry not known' },
    { id: 'moat', label: 'Moat (gross margin)', v: g.gm == null ? null : g.gm >= 50 ? 9 : g.gm >= 35 ? 7 : g.gm >= 25 ? 5 : 3, why: `gross margin ${pct(g.gm)}` },
    { id: 'infl', label: 'Financial inflection', v: [rg != null && rg >= 20, g.opmT != null && g.opmF != null && g.opmT > g.opmF, g.fcfm != null && g.fcfm > 0].filter(Boolean).length * 3 + 1, why: `revenue ${pct(rg)}, margin ${f1(g.opmF)}→${f1(g.opmT)}%, FCF ${pct(g.fcfm)}` },
    { id: 'owner', label: 'Founder / promoter skin', v: x.m === 'IN' ? (g.prom == null ? null : g.prom >= 50 ? 9 : g.prom >= 40 ? 7 : g.prom >= 30 ? 5 : 3) : null, why: x.m === 'IN' ? `promoter ${pct(g.prom)}` : 'insider holding not in our data' },
    { id: 'roce', label: 'Return on capital', v: g.roce == null ? null : g.roce >= 30 ? 10 : g.roce >= 20 ? 8 : g.roce >= 15 ? 6 : g.roce >= 10 ? 4 : 2, why: `ROCE ${pct(g.roce)}` },
    { id: 'cycle', label: 'Cycle resilience', v: x.ind ? (CYCLICAL_RE.test(x.ind) ? 4 : 8) : null, why: x.ind ? (CYCLICAL_RE.test(x.ind) ? 'cyclical industry' : 'not a commodity cycle') : 'industry not known' },
    { id: 'quality', label: 'Earnings quality (cash vs profit)', v: g.fcfm == null || g.nm == null ? null : g.fcfm >= g.nm * 0.7 && g.fcfm > 0 ? 9 : g.fcfm > 0 ? 6 : 3, why: `FCF ${pct(g.fcfm)} vs net margin ${pct(g.nm)}` },
    { id: 'oplev', label: 'Operating leverage', v: num(r.ebitdaTTMYoY) == null || g.revT == null ? null : (num(r.ebitdaTTMYoY) as number) - g.revT >= 10 ? 9 : (num(r.ebitdaTTMYoY) as number) - g.revT >= 0 ? 6 : 3, why: `EBITDA ${pct(num(r.ebitdaTTMYoY))} vs revenue ${pct(g.revT)}` },
    { id: 'alloc', label: 'Capital allocation (low debt, good ROE)', v: g.de == null ? null : g.de <= 0.3 && (g.roe ?? 0) >= 15 ? 9 : g.de <= 0.8 ? 6 : 3, why: `debt/equity ${f1(g.de, 2)}, ROE ${pct(g.roe)}` },
    { id: 'val', label: 'Valuation runway (PEG)', v: peg == null ? (g.pe == null ? null : 3) : peg <= 1 ? 10 : peg <= 1.5 ? 8 : peg <= 2 ? 6 : peg <= 3 ? 4 : 2, why: peg == null ? `P/E ${f1(g.pe)}, EPS growth ${pct(g.epsT)}` : `PEG ${peg.toFixed(2)}` },
    { id: 'size', label: 'Size runway (small base)', v: g.mc == null ? null : x.m === 'IN' ? (g.mc <= 2_000 ? 10 : g.mc <= 5_000 ? 8 : g.mc <= 15_000 ? 6 : 4) : (g.mc <= 1_000 ? 10 : g.mc <= 3_000 ? 8 : g.mc <= 7_000 ? 6 : 4), why: `market value ${g.mc == null ? '—' : x.m === 'IN' ? `₹${Math.round(g.mc).toLocaleString('en-IN')} Cr` : `$${Math.round(g.mc).toLocaleString('en-US')}M`}` },
    { id: 'growth', label: 'Revenue growth', v: rg == null ? null : rg >= 30 ? 10 : rg >= 20 ? 8 : rg >= 15 ? 6 : rg >= 10 ? 4 : 2, why: `revenue ${pct(rg)}` },
    { id: 'recog', label: 'Market recognition (RS, Stage 2)', v: x.rs == null ? null : (x.rs >= 80 ? 7 : x.rs >= 60 ? 5 : 3) + (num(r.twSt) === 2 ? 2 : 0), why: `RS ${x.rs ?? '—'}, stage ${num(r.twSt) ?? '—'}` },
    { id: 'light', label: 'Capital-light (FCF margin)', v: g.fcfm == null ? null : g.fcfm >= 10 ? 10 : g.fcfm >= 5 ? 8 : g.fcfm >= 0 ? 5 : 2, why: `FCF margin ${pct(g.fcfm)}` },
    { id: 'opt', label: 'Optionality / second act', v: clamp(3 + catalysts * 2 + (hasFam(x, 'THEME') ? 1 : 0), 0, 10), why: `${catalysts} catalyst source${catalysts === 1 ? '' : 's'} on file` },
  ];
  const known = crit.filter((c) => c.v != null);
  // Decision Atlas: 8 DNA axes 1–10, /80; match ≥ 0.85 = buy candidate, < 0.70 = skip (not-known axis counts 5)
  const v = (id: string) => crit.find((c) => c.id === id)?.v ?? null;
  const setup = x.rs == null && num(r.twSt) == null ? null : clamp(Math.round(((x.rs ?? 50) / 100) * 6 + (num(r.twSt) === 2 ? 4 : num(r.twSt) === 1 ? 2 : 0)), 1, 10);
  const dna: Array<[string, number | null]> = [
    ['Revenue growth', v('growth')], ['Operating leverage', v('oplev')], ['ROCE trajectory', v('roce') == null ? null : clamp((v('roce') as number) + (g.roce != null && g.roceF != null && g.roce > g.roceF ? 1 : 0), 1, 10)],
    ['Tailwind years', v('tam')], ['Capital efficiency', v('alloc') == null && v('light') == null ? null : Math.round(((v('alloc') ?? 5) + (v('light') ?? 5)) / 2)],
    ['Promoter quality', x.m === 'IN' ? v('owner') : null], ['SMID window', v('size')], ['Setup health', setup],
  ];
  const dnaTotal = dna.reduce((a, [, s]) => a + (s ?? 5), 0);
  const match = dnaTotal / 80;
  // a not-known criterion counts 5 (neutral) so a thin record is not rewarded or punished; the count is shown
  const total = crit.reduce((a, c) => a + (c.v ?? 5), 0);
  // the class names come from the owner's reports: how close the company is to PAST winners of that size, never a forecast
  const klass = total >= 130 ? 'Fit with past 50–100× names' : total >= 120 ? 'Fit with past 25–50× names' : total >= 110 ? 'Fit with past 10–25× names' : total >= 100 ? 'Fit with past 5–10× names' : 'Speculative / value';
  const thin = known.length < 10;
  // the DNA match decides (Atlas: "the match-score is the decision"); the /150 places it on the reports' scale
  // zzz1442 — a compounder has to have earned money over a whole year: one licence payment or one good quarter is not compounding
  const lossYear = g.opmF != null && g.opmF <= 0;
  const verdict: Verdict = thin || (lossYear && match >= 0.70) ? 'WATCH' : match >= 0.85 ? 'BUILD' : match >= 0.78 && total >= 110 ? 'ADD' : match >= 0.70 ? 'WATCH' : total >= 100 ? 'EARLY' : 'AVOID';
  return { id: 'HB', score: Math.round(match * 100), pass: match >= 0.78 && total >= 110 && !thin && !lossYear, verdict, klass,
    checks: [
      ck('dna', 'DNA match ≥ 0.85 (Decision Atlas buy line; < 0.70 = skip)', match >= 0.85, `${dnaTotal}/80 = ${match.toFixed(2)} — ${dna.map(([l, s]) => `${l} ${s ?? '?'}`).join(' · ')}`),
      ck('fullyear', 'Made an operating profit in its last full year', g.opmF == null ? null : !lossYear, `operating margin last full year ${pct(g.opmF)}`),
      ...crit.map((c) => ({ id: c.id, label: `${c.label} — ${c.v == null ? '?' : c.v}/10`, state: (c.v == null ? 'na' : c.v >= 7 ? 'pass' : 'fail') as CheckState, why: c.why })),
    ],
    missing: crit.filter((c) => c.v == null).map((c) => c.label).slice(0, 4),
    headline: `DNA ${dnaTotal}/80 (${match.toFixed(2)}) · ${total}/150 · ${klass}${thin ? ` · only ${known.length} of 15 known` : ''}` };
}

// ═══ 4. EARNINGS MOMENTUM LEADER ═════════════════════════════════════════════
export function screenEM(x: AsInput): ScreenResult {
  const g = figs(x), r = x.r;
  const tier = earnTier(x);
  const strongFigs = (g.epsQ ?? -1) >= 25 && (g.revQ ?? -1) >= 20;
  const st = num(r.twSt), h = num(r.twH), tt = num(r.tt), acc = num(r.accR), udv = num(r.udv), x50 = num(r.x50A), x10 = num(r.x10A);
  const e10 = num(r.ema10), e21 = num(r.ema21), e50 = num(r.ema50 ?? r.sma50), px = num(r.px ?? r.scanPx);
  const ladder = e10 != null && e21 != null && e50 != null ? e10 > e21 && e21 > e50 : null;
  const checks: Check[] = [
    ck('earn', 'Strong result (STRONG / BLOCKBUSTER, or EPS +25% on sales +20%)', tier || strongFigs ? true : g.epsQ == null && !tier ? null : false, tier ? famLine(x, 'EARNINGS') || tier : `EPS ${pct(g.epsQ)}, sales ${pct(g.revQ)} (latest quarter)`),
    ck('stage', 'Confirmed Stage 2, healthy', st == null ? null : st === 2 && (h ?? 2) >= 1, `stage ${st ?? '—'}${h != null ? `, health ${h}/2` : ''}`),
    ck('rs', 'RS rank ≥ 80 (a leader)', x.rs == null ? null : x.rs >= 80, `RS ${x.rs ?? '—'}`),
    ck('high', 'Within 15% of the 52-week high', g.hiPct == null ? null : g.hiPct >= 85, g.hiPct == null ? '—' : `${(100 - g.hiPct).toFixed(1)}% under the high`),
    ck('tt', 'Trend template ≥ 5 of 6', tt == null ? null : tt >= 5, `${tt ?? '—'} of 6 rules`),
    ck('ema', 'EMA ladder 10 > 21 > 50 (Suresh uses 10-21-63; 63 not in our data, 50 used)', ladder, ladder == null ? '—' : `EMA10 ${f1(e10)} · EMA21 ${f1(e21)} · EMA50 ${f1(e50)}`),
    ck('acc', 'Accumulation (grade A/B or up/down volume ≥ 1.3)', acc == null && udv == null ? null : (acc ?? 0) >= 4 || (udv ?? 0) >= 1.3, `grade ${acc ?? '—'}/5, up/down volume ${f1(udv, 2)}`),
    ck('ext', 'Not chased: ≤ 5 ATR over the 50-day', x50 == null ? null : x50 <= 5, `${f1(x50)} ATR over the 50-day`),
  ];
  const core = ['earn', 'stage', 'rs'].every((id) => checks.find((c) => c.id === id)!.state === 'pass');
  const passN = checks.filter((c) => c.state === 'pass').length;
  const ep = num(r.epE) === 1 && (num(r.epD) ?? 99) <= 20;
  const atEntry = x10 != null && x10 >= -0.5 && x10 <= 1.5 && (x50 ?? 99) <= 5;   // near EMA 10 — not far below it either
  const score = Math.round((passN / checks.length) * 70 + ((x.rs ?? 0) / 99) * 15 + (tier === 'BLOCKBUSTER' ? 5 : tier ? 3 : 0) + (ep ? 3 : 0) + (atEntry ? 4 : 0));
    const chased = checks.find((c) => c.id === 'ext')!.state === 'fail';
  const verdict: Verdict = chased ? (core ? 'WATCH' : 'AVOID') : core && passN >= 7 ? (atEntry ? 'BUILD' : 'ADD') : core && passN >= 5 ? 'WATCH' : passN >= 4 ? 'EARLY' : 'AVOID';
  return { id: 'EM', score, pass: core && !chased && passN >= 7 && (tier != null || (g.epsQ ?? 0) >= 40), verdict, checks,
    missing: checks.filter((c) => c.state !== 'pass').map((c) => c.label).slice(0, 3),
    headline: `${passN}/8 checks${ep ? ' · gap-up on results' : ''} · ${atEntry ? 'at an entry (≤ 1.5 ATR over EMA 10)' : x10 != null ? `${f1(x10)} ATR over EMA 10 — wait for a pullback` : 'entry distance not known'}${px == null ? '' : ''}` };
}

// ═══ 5. ROTATION & SMART MONEY ═══════════════════════════════════════════════
export function screenRC(x: AsInput): ScreenResult {
  const g = figs(x), r = x.r, tx = text(x);
  const themeLine = famLine(x, 'THEME');
  const flow = hasFam(x, 'FLOW') || (!!tx && /\b(warrant|preferential|promoter (buy|bought|acqui)|open offer|marquee|bulk (deal )?buy|block (deal )?buy|stake (buy|increase))/.test(tx));
  const filing = !!tx && /\b(orders?|rating (upgrade|upgraded)|upgraded?|contracts?|approvals?)\b/.test(tx);
  const mrs = num(r.mrs), rsl = num(r.rslD), rsl1 = num(r.rsl1M);
  const rsUp = mrs == null && rsl == null && rsl1 == null ? null : (mrs ?? 0) > 0 || (rsl != null && rsl <= 10) || (rsl1 ?? 0) > 0;
  const rewarded = g.p3m == null ? null : g.p3m >= 40 || (g.p1y ?? 0) >= 150;
  const st = num(r.twSt), wk = num(r.twWk), st12 = num(r.st12);
  const early = st == null ? null : (st === 2 && (wk ?? 99) <= 15) || st12 === 1 || (st === 1 && (num(r.sata) ?? 0) >= 6);
  const dlv = num(r.dlvChg);
  const checks: Check[] = [
    ck('theme', 'Theme / industry leading (Theme Rotation, Inflection Radar, Choke-Point)', themeLine ? true : null, themeLine || 'no theme reading on file'),
    ck('money', 'Smart-money / promoter / warrant signal', flow || null, flow ? (famLine(x, 'FLOW') || 'deal / warrant / promoter filing') : 'none on file'),
    ck('filing', 'Fresh filing catalyst (order, approval, rating)', filing || null, filing ? 'on file' : 'none on file'),
    ck('rs', 'Relative strength improving', rsUp, `Mansfield RS ${f1(mrs, 2)}, RS-line high ${rsl == null ? '—' : `${rsl} sessions ago`}`),
    ck('early', 'Early in the trend (Stage 1→2 or ≤ 15 weeks into Stage 2)', early, `stage ${st ?? '—'}${wk != null ? `, ${wk} weeks` : ''}`),
    ck('fresh', 'Not already rewarded (3M < 40%, 1Y < 150%)', rewarded == null ? null : !rewarded, `3M ${pct(g.p3m)}, 1Y ${pct(g.p1y)}`),
    ...(x.m === 'IN' ? [ck('dlv', 'Delivery % rising (holders, not traders)', dlv == null ? null : dlv > 0, `delivery change ${dlv == null ? '—' : `${dlv > 0 ? '+' : ''}${dlv.toFixed(1)} pts`}`)] : []),
  ];
  const cat = ['theme', 'money', 'filing'].filter((id) => checks.find((c) => c.id === id)!.state === 'pass').length;
  const passN = checks.filter((c) => c.state === 'pass').length;
  const score = Math.round((cat / 3) * 50 + (passN - cat) / (checks.length - 3) * 50);
  const verdict: Verdict = rewarded ? 'WATCH' : cat >= 2 && passN >= 5 ? 'BUILD' : cat >= 2 && passN >= 4 ? 'ADD' : cat >= 1 && passN >= 3 ? 'WATCH' : cat >= 1 ? 'EARLY' : 'AVOID';
  return { id: 'RC', score, pass: cat >= 2 && passN >= 4 && !rewarded, verdict, checks,
    missing: checks.filter((c) => c.state !== 'pass').map((c) => c.label).slice(0, 3),
    headline: `${cat}/3 catalysts (theme · money · filing) · ${passN}/${checks.length} checks${rewarded ? ' · already rewarded' : ''}` };
}


// ═══ 6. BASE → BREAKOUT (500-bagger pattern) ═════════════════════════════════
export function screenBB(x: AsInput): ScreenResult {
  const g = figs(x), r = x.r;
  const rg = g.revT ?? g.revA ?? g.revQ;
  const smallCap = g.mc == null ? null : g.mc <= (x.m === 'IN' ? 10_000 : 5_000);
  const p5 = num(r.perf5Y), ath = num(r.athD), nh = num(r.nhD), dc55 = num(r.dc55D), dcW = num(r.dc20W);
  const ctr = num(r.ctrS), ctrBo = num(r.ctrBo), vbo = num(r.vboD), vboX = num(r.vboX), wt3 = num(r.wt3);
  const st = num(r.twSt), wk = num(r.twWk), rsl = num(r.rslD);
  const breakout = [ath != null && ath <= 10, nh != null && nh <= 10, dc55 != null && dc55 <= 10, dcW != null && dcW <= 4, ctrBo != null && ctrBo <= 10].some(Boolean);
  const baseNear = (ctr ?? 0) >= 60 || (wt3 ?? 0) >= 3 || num(r.dvx) === 1;
  const neglect = p5 == null ? null : p5 <= 200;   // five years without a big run = a long quiet base, not a stock already 10× up
  const checks: Check[] = [
    ck('fund', 'Quality filter: sales growth > 20% and ROCE > 20%', rg == null || g.roce == null ? null : rg > 20 && g.roce > 20, `sales ${pct(rg)}, ROCE ${pct(g.roce)}`),
    ck('size', `Small starting base (≤ ${x.m === 'IN' ? '₹10,000 Cr' : '$5B'})`, smallCap, `market value ${g.mc == null ? '—' : x.m === 'IN' ? `₹${Math.round(g.mc).toLocaleString('en-IN')} Cr` : `$${Math.round(g.mc).toLocaleString('en-US')}M`}`),
    ck('infl', 'Earnings inflection (EPS growth ≥ 25%)', g.epsT == null && g.epsQ == null ? null : Math.max(g.epsT ?? -99, g.epsQ ?? -99) >= 25, `EPS TTM ${pct(g.epsT)}, latest quarter ${pct(g.epsQ)}`),
    ck('neglect', 'Phase 1 — long quiet base (5-year return ≤ 200%)', neglect, `5-year return ${pct(p5)}`),
    ck('break', 'Phase 3 — breaking out (new high / 55-day high / base pivot, ≤ 10 sessions)', breakout ? true : ath == null && nh == null && dc55 == null && ctrBo == null ? null : false, breakout ? 'fresh breakout' : baseNear ? `not yet — tight base forming (VCP score ${ctr ?? '—'}${wt3 ? `, ${wt3} weeks tight` : ''}); entry is the breakout` : 'no breakout'),
    ck('vol', 'Volume 3×+ on the breakout (500-baggers study: 3–10×)', vboX == null && vbo == null ? null : (vboX ?? 0) >= 3, vboX == null ? 'no volume breakout in 10 sessions' : `${vboX.toFixed(1)}× average, ${vbo} sessions ago`),
    ck('rsfirst', 'RS line at a new high (often before price)', rsl == null ? null : rsl <= 5, rsl == null ? '—' : `RS-line high ${rsl} sessions ago`),
    ck('stage', 'Early Stage 2 (≤ 26 weeks) — the staircase is just starting', st == null ? null : st === 2 && (wk ?? 99) <= 26 || num(r.st12) === 1, `stage ${st ?? '—'}${wk != null ? `, ${wk} weeks` : ''}`),
  ];
  const passN = checks.filter((c) => c.state === 'pass').length;
  const core = ['fund', 'break'].every((id) => checks.find((c) => c.id === id)!.state === 'pass');
  const verdict: Verdict = core && passN >= 6 ? 'BUILD' : core && passN >= 5 ? 'ADD' : passN >= 4 ? 'WATCH' : passN >= 3 ? 'EARLY' : 'AVOID';
  return { id: 'BB', score: Math.round(passN / checks.length * 100), pass: core && passN >= 5, verdict, checks,
    missing: checks.filter((c) => c.state !== 'pass').map((c) => c.label).slice(0, 3),
    headline: `${passN}/8 · ${breakout ? 'breaking out' : baseNear ? 'base tightening' : 'no breakout yet'}${vboX != null && vboX >= 3 ? ` on ${vboX.toFixed(1)}× volume` : ''}` };
}

// ═══ 7. HOLD / SELL CHECK (your book) ════════════════════════════════════════
// Master sell framework: sell on a broken thesis, collapsing capital allocation, governance, or ROCE down WITH growth gone.
// Never on price alone (a 40–60% fall is normal for a winner). ROCE down while growth continues = capex phase = HOLD.
export function screenSD(x: AsInput): ScreenResult {
  const g = figs(x), r = x.r;
  const rgA = g.revA, rgT = g.revT ?? g.revQ;
  const growthGone = rgA == null && rgT == null ? null : (rgA ?? rgT as number) < 10 && (rgT ?? rgA as number) < 10;   // a missing year never counts as growth
  const roceDown = g.roce == null || g.roceF == null ? null : g.roce < g.roceF - 2;
  const weakQ = g.epsQ == null && g.revQ == null ? null : (g.epsQ ?? 0) < -10 && (g.revQ ?? 0) < 5;
  const bb = num(r.bb);   // shares buyback ratio, FY: negative = shares grew (dilution)
  const dilution = bb == null ? null : -bb;
  const deUp = g.de == null || g.deF == null ? null : g.de - g.deF > 0.3 && g.de > 0.8;
  // zzz1442 — a fall from +46% to −10% is a business that stopped earning, not "falling because it is building capacity"
  const capexPhase = roceDown === true && growthGone === false && (g.roce as number) >= 0;
  const loses = g.roce == null ? null : g.roce < 0;
  const thesis = (growthGone === true && roceDown === true) || (roceDown === true && loses === true);
  const checks: Check[] = [
    ck('growth', 'Growth intact (sales ≥ 10% this year or last year)', growthGone == null ? null : !growthGone, `sales last year ${pct(rgA)}, now ${pct(rgT)}`),
    ck('roce', 'ROCE not falling — or falling while growth continues (capex phase = hold)', roceDown == null ? null : !roceDown || capexPhase, `ROCE ${f1(g.roceF)}% → ${f1(g.roce)}%${capexPhase ? ' (falling, but growth continues — capex phase)' : ''}`),
    ck('earns', 'The business earns money (ROCE above 0)', loses == null ? null : !loses, `ROCE ${f1(g.roce)}%${g.roceF == null ? '' : `, year before ${f1(g.roceF)}%`}`),
    ck('quarter', 'Latest quarter not weak (EPS not down 10%+ on flat sales) — one weak quarter = watch, two = reduce', weakQ == null ? null : !weakQ, `EPS ${pct(g.epsQ)}, sales ${pct(g.revQ)} (latest quarter)`),
    ck('debt', 'Debt not jumping (debt / equity rise ≤ 0.3)', deUp == null ? null : !deUp, `debt/equity ${f1(g.deF, 2)} → ${f1(g.de, 2)}`),
    ck('dil', 'No heavy dilution (shares up < 10% in the year)', dilution == null ? null : dilution < 10, dilution == null ? 'share count not in our data' : `shares ${pct(dilution, 1)} in the last full year`),
    ...(isLender(x.ind) ? [] : [ck('cash', 'Cash still backs profit (FCF ≥ 0)', g.fcfm == null ? null : g.fcfm >= 0, `FCF margin ${pct(g.fcfm)}`)]),   // a lender's FCF says nothing
  ];
  const known = checks.filter((c) => c.state !== 'na').length;
  if (known < 3) return { id: 'SD', score: 0, pass: false, verdict: 'NA', klass: 'NOT ENOUGH DATA', checks, missing: checks.filter((c) => c.state === 'na').map((c) => c.label).slice(0, 3), headline: `NOT ENOUGH DATA — only ${known} of ${checks.length} checks known; review this holding by hand` };
  const failN = checks.filter((c) => c.state === 'fail').length;
  const verdict: Verdict = thesis || failN >= 3 ? 'AVOID' : failN === 2 ? 'WATCH' : 'BUILD';
  const action = thesis && loses && growthGone === false ? 'SELL CHECK — return on capital fell below zero (the business stopped earning on what it invests)' : thesis ? 'SELL CHECK — ROCE down and growth gone (the framework\'s exit rule; it counts from the 2nd–3rd year running)' : failN >= 3 ? 'REDUCE — several checks broke' : failN === 2 ? 'WATCH — two checks weak; a second weak quarter means reduce' : failN === 1 ? `HOLD — one check failed: ${loses ? 'it still loses money, so growth alone carries the case' : checks.find((c) => c.state === 'fail')!.label.split(' (')[0].split(' — ')[0].toLowerCase()}; a price fall alone is not a reason to sell` : 'HOLD — character intact; a price fall alone is not a reason to sell';
  // the figures and the price are two questions: say so when they disagree, so this page never contradicts the sell rule on Home in silence
  const trend = num(r.twSt) === 4 && verdict !== 'AVOID' ? ' · the price trend is DOWN (weekly Stage 4): read the sell rule on Home too' : '';
  return { id: 'SD', score: Math.round((1 - failN / known) * 100), pass: verdict === 'BUILD', verdict, klass: action.split(' — ')[0], checks,
    missing: checks.filter((c) => c.state === 'na').map((c) => c.label).slice(0, 3), headline: `${action}${known < checks.length ? ` · ${known} of ${checks.length} checks known` : ''}${trend}` };
}

export const RUNNERS: Record<ScreenId, (x: AsInput) => ScreenResult> = { TI: screenTI, EPS: screenEPS, HB: screenHB, EM: screenEM, RC: screenRC, BB: screenBB, SD: screenSD };

export interface AsRow {
  key: string; m: Mkt; t: string; n: string; ind: string | null; mc: number | null; px: number | null; chg: number | null; rs: number | null;
  held: boolean; rejected: boolean; lender: boolean;
  res: Record<ScreenId, ScreenResult>;
  /** screens passed */
  passes: ScreenId[];
  evidence: EvidenceLine[];
}
/** zzz1408 — two things that must never look like a buy, whatever the screen's own checks say. Said on the row as a failed check. */
export function guardResult(x: AsInput, r: ScreenResult): ScreenResult {
  if (r.id === 'SD' || r.verdict === 'NA') return r;
  const g = figs(x), st = num(x.r.twSt), add: Check[] = [];
  if (st === 4) add.push(ck('g-stage', 'Not in a downtrend (weekly Stage 4)', false, 'weekly Stage 4 — the share price is falling; wait for a base'));
  const lowBase = g.revQ != null && g.revQ >= 300, burn = g.fcfm != null && g.fcfm <= -50 && (g.roce == null || g.roce < 0);
  if (lowBase || burn) add.push(ck('g-base', 'Growth is real (not a near-zero base or heavy cash burn)', false, lowBase ? `sales ${pct(g.revQ)} in the quarter: the year-ago quarter was close to nothing, so the growth rate says little` : `FCF margin ${pct(g.fcfm)} with ROCE ${pct(g.roce)}`));
  if (!add.length) return r;
  return { ...r, pass: false, verdict: r.verdict === 'BUILD' || r.verdict === 'ADD' ? 'WATCH' : r.verdict, score: Math.min(r.score, 55), checks: [...r.checks, ...add],
    headline: `${st === 4 ? 'Downtrend (Stage 4)' : 'Low base / cash burn'} — held back · ${r.headline}` };
}
/** Run all five screens on one company (null when outside the owner's universe). */
export function runAll(x: AsInput): AsRow | null {
  if (outOfUniverse(x.m, x.r)) return null;
  const lender = isLender(x.ind);
  const res = {} as Record<ScreenId, ScreenResult>;
  for (const id of Object.keys(RUNNERS) as ScreenId[]) {
    // margin / FCF / capacity screens do not fit a lender's accounts — said so instead of a misleading score
    if (lender && (id === 'TI' || id === 'HB')) { res[id] = { id, score: 0, pass: false, verdict: 'NA', headline: 'Not scored for lenders (margins and FCF do not fit their accounts)', checks: [], missing: [] }; continue; }
    res[id] = guardResult(x, RUNNERS[id](x));
  }
  const passes = (Object.keys(res) as ScreenId[]).filter((id) => id !== 'SD' && res[id].pass);   // the book check is not a buy screen
  return { key: `${x.m}:${x.t}`, m: x.m, t: x.t, n: x.n, ind: x.ind, mc: num(x.r.mc), px: num(x.r.px ?? x.r.scanPx), chg: num(x.r.chg), rs: x.rs,
    held: x.held, rejected: x.rejected, lender, res, passes, evidence: [...x.evidence.slice(0, 6), ...(x.own ?? [])].slice(0, 8) };
}

const VERDICT_RANK: Record<Verdict, number> = { BUILD: 0, ADD: 1, WATCH: 2, EARLY: 3, AVOID: 4, NA: 5 };
/** Ranked list for one screen: passes first, then verdict, then score. */
export function rankFor(rows: AsRow[], id: ScreenId, limit = 80): AsRow[] {
  return rows.filter((r) => r.res[id].verdict !== 'NA' && r.res[id].verdict !== 'AVOID' && !r.rejected)
    .sort((a, b) => Number(b.res[id].pass) - Number(a.res[id].pass) || VERDICT_RANK[a.res[id].verdict] - VERDICT_RANK[b.res[id].verdict] || b.res[id].score - a.res[id].score)
    .slice(0, limit);
}
/** Names that pass two or more screens — the owner's "independent confirmations". */
export function convergence(rows: AsRow[], limit = 60): AsRow[] {
  return rows.filter((r) => r.passes.length >= 2 && !r.rejected)
    .sort((a, b) => b.passes.length - a.passes.length || avgScore(b) - avgScore(a))
    .slice(0, limit);
}
export const avgScore = (r: AsRow) => { const s = r.passes.map((id) => r.res[id].score); return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : 0; };

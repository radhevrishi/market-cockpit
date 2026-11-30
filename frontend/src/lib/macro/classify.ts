// zzz1310f — RADHEV MACRO cycle classifier, ported from the old Python cycle_classifier.py (v4.6 → v4.7) and improved.
//
// Ported (same idea as v4.7):
//   • five scoring blocks — yield curve, financial conditions, leading / coincident, labour, growth & inflation —
//     each adding points to Early / Mid / Late / Contraction with a plain-English reason that names its FRED series;
//   • no "Goldilocks" unless core PCE is near the 2% target (1.8–2.3%); above that it says "above target";
//   • re-steepening after an inversion is a WARNING (Late + Contraction), and it strips Early points;
//   • Sahm ≥ 0.50 with an inverted / recently inverted curve = hard Contraction override;
//   • stagflation-lite (core PCE ≥ 3% with GDP at stall speed, < 1%; v4.6 used < 1.5% but v4.7 agreed 1.4% growth with
//     low-3s core PCE is a mature expansion, not late) moves Mid to Late; a falling coincident index blocks Mid;
//   • v4.7 dual label: the macro phase says WHERE we are; the market-behaviour risk tilt says HOW HARD to size / hedge.
//     Softening labour (not breaking) leans the tilt, not the phase.
// Improved:
//   • USSLIND (Leading index) and NAPM (ISM PMI) are no longer published on FRED (USSLIND stopped in 2020, NAPM was
//     removed in 2016) — the old v4.6 used both. Replaced by the Chicago Fed National Activity Index (CFNAIMA3, with its
//     published −0.70 recession line), building permits and core capital-goods orders.
//   • Early cycle now needs a recession or a real slack behind it (young expansion, unemployment ≥ 1pp above its 3-year
//     low and falling, or junk spreads falling from ≥ 6%). The old code could call "early" in a mature expansion just
//     because the curve was steep.
//   • Contraction needs at least two independent blocks (labour + one of credit / growth / coincident) unless the NBER
//     flag is on — one noisy input can no longer call a recession.
//   • Average expansion length is worked out from the NBER flag itself (post-1945), not typed in (the old 58 months).
//   • Confidence counts how many inputs were known; every missing input is named.
import { num } from './series';

export type Phase = 'early' | 'mid' | 'late' | 'contraction';
export type Scores = Record<Phase, number>;
export type Tone = 'good' | 'warn' | 'bad' | 'neutral';
export type Block = 'curve' | 'credit' | 'leading' | 'labour' | 'growth' | 'rule';

export const PHASES: Phase[] = ['early', 'mid', 'late', 'contraction'];
export const PHASE_LABEL: Record<Phase, string> = { early: 'Early cycle', mid: 'Mid cycle', late: 'Late cycle', contraction: 'Contraction' };
export const BLOCK_LABEL: Record<Block, string> = { curve: 'Yield curve', credit: 'Financial conditions & credit', leading: 'Leading & coincident activity', labour: 'Labour market', growth: 'Growth & inflation', rule: 'Consistency rules' };

/** Everything the classifier reads. null = not known (never guessed). Units: yields / spreads / rates in percentage points. */
export interface MacroInputs {
  // curve
  s2s10: number | null; s3m10: number | null; s2s10_6m: number | null;
  min2s10_12m: number | null; min2s10_24m: number | null; min3m10_12m: number | null; min3m10_24m: number | null;
  d2y_3m: number | null; d10y_3m: number | null; dReal10_3m: number | null; dBE10_3m: number | null;
  d2y_1m: number | null; d10y_1m: number | null; dReal10_1m: number | null; dBE10_1m: number | null;
  // financial conditions / credit
  nfci: number | null; nfci_3m: number | null; hy: number | null; hy_3m: number | null; hyMax12m: number | null;
  // leading / coincident
  cfnai3: number | null; cfnai3Min12m: number | null; permitYoY: number | null; phci6m: number | null; neworderYoY: number | null;
  // labour
  unrate: number | null; unrate_6m: number | null; unrateMin36m: number | null; claims4w: number | null; claimsChgPct: number | null; sahm: number | null;
  // growth & inflation
  gdp: number | null; gdpPrev: number | null; corePce: number | null; corePce3m: number | null; fedFunds: number | null;
  // cycle dating
  usrec: number | null; expansionMonths: number | null; avgExpansionMonths: number | null;
}

export const INPUT_LABEL: Partial<Record<keyof MacroInputs, string>> = {
  s2s10: '10Y−2Y spread (T10Y2Y)', s3m10: '10Y−3M spread (T10Y3M)', nfci: 'Financial conditions (NFCI)', hy: 'High-yield spread (BAMLH0A0HYM2)',
  cfnai3: 'Chicago Fed activity (CFNAIMA3)', permitYoY: 'Building permits (PERMIT)', phci6m: 'Coincident index (USPHCI)', unrate: 'Unemployment (UNRATE)',
  claims4w: 'Jobless claims (ICSA)', sahm: 'Sahm rule (SAHMREALTIME)', gdp: 'Real GDP (A191RL1Q225SBEA)', corePce: 'Core PCE (PCEPILFE)', fedFunds: 'Fed funds (DFF)', usrec: 'NBER flag (USREC)',
};
/** The inputs counted for "data coverage". */
export const CORE_INPUTS: Array<keyof MacroInputs> = ['s2s10', 's3m10', 'nfci', 'hy', 'cfnai3', 'permitYoY', 'phci6m', 'unrate', 'claims4w', 'sahm', 'gdp', 'corePce', 'fedFunds', 'usrec'];

export interface Bullet { block: Block; tone: Tone; text: string; ids: string[]; pts: Partial<Scores> }

export interface CycleRead {
  phase: Phase | null;
  label: string;
  scores: Scores;
  shares: Scores;           // % of total
  confidence: number;       // 0–100
  confidenceWord: 'High' | 'Medium' | 'Low' | 'None';
  coverage: number;         // 0–1
  transition: string | null;
  bullets: Bullet[];
  missing: string[];
  flags: { resteep: boolean; inverted: boolean; labourSoft: boolean; labourWeak: boolean; stagflationLite: boolean; coincidentFalling: boolean };
  clock: number | null;     // 0–360°, 0 = top; Early 45, Mid 135, Late 225, Contraction 315
  expansionMonths: number | null; avgExpansionMonths: number | null;
}

const zero = (): Scores => ({ early: 0, mid: 0, late: 0, contraction: 0 });
const f1 = (v: number, dp = 2) => v.toFixed(dp);
const pp = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}pp`;

export function classifyCycle(x: MacroInputs): CycleRead {
  const b: Bullet[] = [];
  const add = (block: Block, tone: Tone, text: string, ids: string[], pts: Partial<Scores>) => b.push({ block, tone, text, ids, pts });
  const missing = CORE_INPUTS.filter((k) => !num(x[k])).map((k) => INPUT_LABEL[k] || String(k));
  const known = CORE_INPUTS.length - missing.length;
  const coverage = known / CORE_INPUTS.length;

  const slack = num(x.unrate) && num(x.unrateMin36m) ? x.unrate - x.unrateMin36m : null;
  const inverted = (num(x.s2s10) && x.s2s10 < 0) || (num(x.s3m10) && x.s3m10 < 0);
  const inv12 = (num(x.min2s10_12m) && x.min2s10_12m < -0.05) || (num(x.min3m10_12m) && x.min3m10_12m < -0.05);
  const inv24 = (num(x.min2s10_24m) && x.min2s10_24m < -0.05) || (num(x.min3m10_24m) && x.min3m10_24m < -0.05);
  const resteep = !inverted && inv12;

  // ── 1. yield curve ─────────────────────────────────────────────────────
  if (num(x.s2s10) || num(x.s3m10)) {
    const s = num(x.s2s10) ? x.s2s10 : (x.s3m10 as number);
    const both = num(x.s2s10) && num(x.s3m10) && x.s2s10 < 0 && x.s3m10 < 0;
    if (inverted) {
      if (both) add('curve', 'bad', `The curve is inverted (10Y−2Y ${pp(x.s2s10!)}, 10Y−3M ${pp(x.s3m10!)}). Every US recession of the last 50 years came after an inversion, usually 6–24 months later. It can stay inverted for a long time.`, ['T10Y2Y', 'T10Y3M'], { late: 2, contraction: 1 });
      else add('curve', 'warn', `Part of the curve is inverted (10Y−2Y ${num(x.s2s10) ? pp(x.s2s10) : 'not known'}, 10Y−3M ${num(x.s3m10) ? pp(x.s3m10) : 'not known'}). A late-cycle sign.`, ['T10Y2Y', 'T10Y3M'], { late: 1.5 });
    } else if (resteep) {
      add('curve', 'bad', `The curve was inverted within the last 12 months and is positive again (now ${pp(s)}). This re-steepening is a warning, not good news: in 1989, 2000, 2007 and 2019 the recession started around the time the curve turned positive again.`, ['T10Y2Y', 'T10Y3M'], { late: 2, contraction: 2 });
    } else if (inv24) {
      add('curve', 'warn', `Positive now (${pp(s)}), but it was inverted 12–24 months ago. The warning is fading, not gone.`, ['T10Y2Y', 'T10Y3M'], { late: 1, mid: 1 });
    } else if (s < 0.25) {
      add('curve', 'warn', `The curve is flat (${pp(s)}). Flat curves are common late in an expansion.`, ['T10Y2Y'], { late: 1, mid: 1 });
    } else if (s < 1.5) {
      add('curve', 'good', `The curve has a normal upward slope (${pp(s)}) and has not been inverted in two years. That fits an ongoing expansion.`, ['T10Y2Y'], { mid: 2 });
    } else {
      const steepening = num(x.s2s10_6m) && num(x.s2s10) && x.s2s10 - x.s2s10_6m > 0.3;
      if (num(slack) && slack >= 1 && steepening) add('curve', 'good', `The curve is steep (${pp(s)}) and steepening while unemployment is still well above its low. This is how early recoveries look: cheap money, spare capacity.`, ['T10Y2Y', 'UNRATE'], { early: 2 });
      else add('curve', 'good', `The curve is steep (${pp(s)}). Easy money for banks and borrowers.`, ['T10Y2Y'], { early: 1, mid: 1 });
    }
  }

  // ── 2. financial conditions & credit ───────────────────────────────────
  if (num(x.nfci)) {
    const n = x.nfci;
    if (n < -0.3) add('credit', 'good', `Financial conditions are loose (NFCI ${f1(n)}). True late cycles usually see conditions near neutral or tightening, not this easy.`, ['NFCI'], { mid: 2 });
    else if (n < 0) add('credit', 'neutral', `Financial conditions are a little easier than average (NFCI ${f1(n)}).`, ['NFCI'], { mid: 1, late: 0.5 });
    else if (n < 0.5) add('credit', 'warn', `Financial conditions are tighter than average (NFCI ${f1(n)}).`, ['NFCI'], { late: 1, contraction: 1 });
    else add('credit', 'bad', `Financial conditions are tight (NFCI ${f1(n)}). Readings this high came with past recessions and crises.`, ['NFCI'], { contraction: 2 });
    if (num(x.nfci_3m) && x.nfci_3m >= 0.15) add('credit', 'warn', `…and they tightened by ${f1(x.nfci_3m)} in three months.`, ['NFCI'], n > 0 ? { late: 1, contraction: 1 } : { late: 1 });
    else if (num(x.nfci_3m) && x.nfci_3m <= -0.15 && n > 0) add('credit', 'good', `…but they eased by ${f1(-x.nfci_3m)} in three months — stress is passing.`, ['NFCI'], { early: 1 });
  }
  if (num(x.hy)) {
    const h = x.hy;
    if (num(x.hyMax12m) && x.hyMax12m >= 6 && x.hyMax12m - h >= 1) add('credit', 'good', `Junk-bond spreads peaked at ${f1(x.hyMax12m)}% this year and are now ${f1(h)}%. Spreads falling from a peak is one of the most reliable early-cycle signals.`, ['BAMLH0A0HYM2'], { early: 2 });
    else if (h < 3.5) add('credit', 'good', `Junk-bond spreads are tight (${f1(h)}%). Credit markets are calm.`, ['BAMLH0A0HYM2'], { mid: 1 });
    else if (h < 5) add('credit', 'neutral', `Junk-bond spreads are normal (${f1(h)}%).`, ['BAMLH0A0HYM2'], {});
    else if (h < 7) add('credit', 'warn', `Junk-bond spreads are wide (${f1(h)}%). Lenders are getting careful.`, ['BAMLH0A0HYM2'], { late: 1, contraction: 1 });
    else add('credit', 'bad', `Junk-bond spreads are very wide (${f1(h)}%) — recession-level credit stress.`, ['BAMLH0A0HYM2'], { contraction: 2 });
    if (num(x.hy_3m) && x.hy_3m >= 1) add('credit', 'bad', `Spreads widened ${pp(x.hy_3m)} in three months. Credit is the canary: it usually cracks before stocks and jobs.`, ['BAMLH0A0HYM2'], { contraction: 2 });
    else if (num(x.hy_3m) && x.hy_3m >= 0.5) add('credit', 'warn', `Spreads widened ${pp(x.hy_3m)} in three months.`, ['BAMLH0A0HYM2'], { late: 1 });
  }

  // ── 3. leading & coincident ────────────────────────────────────────────
  if (num(x.cfnai3)) {
    const c = x.cfnai3;
    if (num(x.cfnai3Min12m) && x.cfnai3Min12m <= -0.7 && c > 0.2) add('leading', 'good', `Activity is back above trend (CFNAI 3-mo ${f1(c)}) after a recession-level reading this year. A rebound like this marks early recoveries.`, ['CFNAIMA3'], { early: 2 });
    else if (c <= -0.7) add('leading', 'bad', `Activity is weak (CFNAI 3-mo ${f1(c)}). The Chicago Fed says readings below −0.70 mean a recession has likely begun.`, ['CFNAIMA3'], { contraction: 2 });
    else if (c <= -0.35) add('leading', 'warn', `Activity is below trend (CFNAI 3-mo ${f1(c)}).`, ['CFNAIMA3'], { late: 1, contraction: 0.5 });
    else if (c <= 0.2) add('leading', 'neutral', `Activity is close to trend (CFNAI 3-mo ${f1(c)}).`, ['CFNAIMA3'], { mid: 1 });
    else add('leading', 'good', `Activity is above trend (CFNAI 3-mo ${f1(c)}).`, ['CFNAIMA3'], { mid: 1.5 });
  }
  if (num(x.permitYoY)) {
    const p = x.permitYoY;
    if (p < -15) add('leading', 'warn', `Building permits are down ${f1(-p, 0)}% on a year. Housing usually turns before the rest of the economy.`, ['PERMIT'], { late: 1, contraction: 0.5 });
    else if (p > 10 && num(slack) && slack >= 1) add('leading', 'good', `Building permits are up ${f1(p, 0)}% on a year while there is still slack. Housing leads recoveries.`, ['PERMIT'], { early: 1 });
    else add('leading', 'neutral', `Building permits ${p >= 0 ? 'up' : 'down'} ${f1(Math.abs(p), 0)}% on a year.`, ['PERMIT'], {});
  }
  if (num(x.phci6m)) {
    const q = x.phci6m;
    if (q < 0) add('leading', 'bad', `The coincident index fell ${f1(-q, 1)}% in six months — the economy is shrinking now, not just slowing.`, ['USPHCI'], { contraction: 1 });
    else if (q < 1) add('leading', 'warn', `The coincident index rose only ${f1(q, 1)}% in six months — slow.`, ['USPHCI'], { late: 0.5 });
    else add('leading', 'good', `The coincident index rose ${f1(q, 1)}% in six months.`, ['USPHCI'], { mid: 0.5 });
  }
  if (num(x.neworderYoY)) {
    if (x.neworderYoY < -5) add('leading', 'warn', `Core capital-goods orders are down ${f1(-x.neworderYoY, 0)}% on a year: companies are spending less.`, ['NEWORDER'], { late: 0.5 });
    else if (x.neworderYoY > 5) add('leading', 'good', `Core capital-goods orders are up ${f1(x.neworderYoY, 0)}% on a year.`, ['NEWORDER'], { mid: 0.5 });
  }

  // ── 4. labour ──────────────────────────────────────────────────────────
  let labourSoft = false, labourWeak = false;
  if (num(x.sahm)) {
    if (x.sahm >= 0.5) add('labour', 'bad', `The Sahm rule has triggered (${f1(x.sahm)}). It has fired in every US recession since 1970 and very rarely outside one.`, ['SAHMREALTIME'], { contraction: 3 });
    else if (x.sahm >= 0.3) add('labour', 'warn', `The Sahm rule is in its warning zone (${f1(x.sahm)}; 0.50 = trigger).`, ['SAHMREALTIME'], { late: 2 });
    else add('labour', 'good', `The Sahm rule is calm (${f1(x.sahm)}; trigger at 0.50).`, ['SAHMREALTIME'], {});
  }
  if (num(x.unrate) && num(x.unrate_6m)) {
    const u = x.unrate, ch = x.unrate_6m;
    if (ch >= 0.3) { labourWeak = true; add('labour', 'bad', `Unemployment rose ${pp(ch)} in six months to ${f1(u, 1)}%. Rises past 0.5pp have almost only happened in recessions.`, ['UNRATE'], { late: 1.5 }); }
    else if (ch >= 0.15) { labourSoft = true; add('labour', 'warn', `Unemployment drifted up ${pp(ch)} to ${f1(u, 1)}%. Softening, not breaking — mature expansions often see this.`, ['UNRATE'], { late: 1 }); }
    else if (ch <= -0.2 && num(slack) && slack >= 1) add('labour', 'good', `Unemployment is high (${f1(u, 1)}%) but falling (${pp(ch)} in six months). Peak unemployment has historically been a great time to buy stocks.`, ['UNRATE'], { early: 2 });
    else if (Math.abs(ch) < 0.15 && num(slack) && slack < 0.5) add('labour', 'good', `Unemployment is low and steady (${f1(u, 1)}%).`, ['UNRATE'], { mid: 1.5 });
    else add('labour', 'neutral', `Unemployment ${f1(u, 1)}% (${pp(ch)} in six months).`, ['UNRATE'], {});
  }
  if (num(x.claimsChgPct)) {
    const c = x.claimsChgPct, lvl = num(x.claims4w) ? `${Math.round(x.claims4w / 1000)}k` : 'level not known';
    if (c >= 20) { labourWeak = true; add('labour', 'bad', `Jobless claims (4-week average ${lvl}) are up ${f1(c, 0)}% on six months ago.`, ['ICSA'], { late: 1, contraction: 1 }); }
    else if (c >= 10) { labourSoft = true; add('labour', 'warn', `Jobless claims (4-week average ${lvl}) are up ${f1(c, 0)}% on six months ago.`, ['ICSA'], { late: 1 }); }
    else if (c <= -10 && num(x.claims4w) && x.claims4w > 300_000) add('labour', 'good', `Jobless claims are high (${lvl}) but falling fast (${f1(c, 0)}%). Layoffs are past their peak.`, ['ICSA'], { early: 1 });
    else if (num(x.claims4w) && x.claims4w < 260_000) add('labour', 'good', `Jobless claims are low and steady (4-week average ${lvl}).`, ['ICSA'], { mid: 1 });
    else add('labour', 'neutral', `Jobless claims 4-week average ${lvl} (${c >= 0 ? '+' : ''}${f1(c, 0)}% on six months ago).`, ['ICSA'], {});
  }
  if (num(x.sahm) && x.sahm >= 0.3 && num(x.claimsChgPct) && x.claimsChgPct >= 15) labourWeak = true;
  if (labourWeak) labourSoft = true;

  // ── 5. growth & inflation ──────────────────────────────────────────────
  if (num(x.gdp)) {
    const g = x.gdp;
    if (g < 0) add('growth', 'bad', `Real GDP shrank (${f1(g, 1)}% annualised)${num(x.gdpPrev) && x.gdpPrev < 0 ? ' for a second quarter' : ''}.`, ['A191RL1Q225SBEA'], { contraction: num(x.gdpPrev) && x.gdpPrev < 0 ? 3 : 2 });
    else if (g < 1) add('growth', 'warn', `Real GDP grew only ${f1(g, 1)}% — stall speed.`, ['A191RL1Q225SBEA'], { late: 1, contraction: 0.5 });
    else if (g < 2) add('growth', 'neutral', `Real GDP grew ${f1(g, 1)}% — below trend but not stall speed.`, ['A191RL1Q225SBEA'], { mid: 1, late: 0.5 });
    else if (g < 4) add('growth', 'good', `Real GDP grew ${f1(g, 1)}% — solid.`, ['A191RL1Q225SBEA'], { mid: 2 });
    else if (num(slack) && slack >= 1) add('growth', 'good', `Real GDP grew ${f1(g, 1)}% with spare workers still available — a recovery bounce.`, ['A191RL1Q225SBEA', 'UNRATE'], { early: 2 });
    else add('growth', 'warn', `Real GDP grew ${f1(g, 1)}% with little slack left — running hot.`, ['A191RL1Q225SBEA'], { mid: 2, late: 0.5 });
  }
  if (num(x.corePce)) {
    const p = x.corePce, mom = num(x.corePce3m) ? ` (last 3 months ${f1(x.corePce3m, 1)}% annualised — ${x.corePce3m < p - 0.3 ? 'cooling' : x.corePce3m > p + 0.3 ? 'heating up' : 'steady'})` : '';
    if (p >= 1.8 && p <= 2.3) add('growth', 'good', `Core PCE inflation is near the Fed's 2% target (${f1(p, 1)}%)${mom}.`, ['PCEPILFE'], { mid: 1 });
    else if (p > 2.3 && p < 3) add('growth', 'warn', `Core PCE inflation is above the 2% target (${f1(p, 1)}%)${mom}. Not "Goldilocks": sticky inflation keeps policy tight.`, ['PCEPILFE'], { late: 0.5 });
    else if (p >= 3) add('growth', 'bad', `Core PCE inflation is well above target (${f1(p, 1)}%)${mom}. The Fed has little room to help.`, ['PCEPILFE'], { late: 1.5 });
    else add('growth', 'neutral', `Core PCE inflation is below target (${f1(p, 1)}%)${mom}.`, ['PCEPILFE'], p < 1.5 ? { early: 0.5, contraction: 0.5 } : {});
  }
  if (num(x.fedFunds) && num(x.corePce)) {
    const rr = x.fedFunds - x.corePce;
    if (rr > 1.5) add('growth', 'warn', `Policy is restrictive: the Fed rate (${f1(x.fedFunds)}%) is ${f1(rr, 1)}pp above core inflation.`, ['DFF', 'PCEPILFE'], { late: 1 });
    else if (rr < 0) add('growth', 'good', `Policy is easy: the Fed rate is below inflation (real rate ${f1(rr, 1)}%).`, ['DFF', 'PCEPILFE'], num(slack) && slack >= 1 ? { early: 1 } : { mid: 0.5 });
    else add('growth', 'neutral', `Policy is about neutral (real rate ${f1(rr, 1)}%).`, ['DFF', 'PCEPILFE'], {});
  }
  if (num(x.usrec) && x.usrec >= 1) add('growth', 'bad', 'The NBER flag marks a recession in the latest month (this flag is published long after the fact).', ['USREC'], { contraction: 5 });

  // ── raw score ──────────────────────────────────────────────────────────
  const s = zero();
  for (const x2 of b) for (const p of PHASES) s[p] += x2.pts[p] || 0;
  const rule = (text: string, tone: Tone = 'warn') => add('rule', tone, text, [], {});
  const move = (from: Phase, to: Partial<Record<Phase, number>>, keep: number) => {
    const moved = s[from] * (1 - keep); s[from] *= keep;
    for (const [p, share] of Object.entries(to) as Array<[Phase, number]>) s[p] += moved * share;
    return moved;
  };

  // ── consistency rules ──────────────────────────────────────────────────
  const stagflationLite = num(x.corePce) && num(x.gdp) && x.corePce >= 3 && x.gdp < 1;
  const coincidentFalling = num(x.phci6m) && x.phci6m < 0;
  if (labourWeak && s.mid > 0) { const m = move('mid', { late: 1 }, 0.6); rule(`Labour is deteriorating (not just softening): ${m.toFixed(1)} points moved from Mid to Late.`); }
  else if (labourSoft && s.mid > 0) { const m = move('mid', { late: 1 }, 0.85); rule(`Labour is softening: a small lean (${m.toFixed(1)} points) from Mid to Late. Softening alone does not end an expansion — it mainly raises the risk tilt.`); }
  if (num(x.sahm) && x.sahm >= 0.5 && (inverted || inv12)) { s.contraction += 5; rule('Sahm rule triggered with an inverted / recently inverted curve: hard override toward Contraction (+5).', 'bad'); }
  if (stagflationLite && s.mid > 0) { const m = move('mid', { late: 1 }, 0.7); rule(`Stagflation-lite (core PCE ≥ 3% with GDP below 1%): ${m.toFixed(1)} points moved from Mid to Late.`); }
  if (coincidentFalling && s.mid > 0) { const m = move('mid', { late: 0.5, contraction: 0.5 }, 0.6); rule(`The coincident index is falling: ${m.toFixed(1)} points moved out of Mid.`, 'bad'); }
  if (resteep && s.early > 0) { rule(`Re-steepening after an inversion: all Early points (${s.early.toFixed(1)}) removed — this is not a new cycle yet.`); s.early = 0; }
  // new: early cycle needs something to recover from
  const youngExp = num(x.expansionMonths) && x.expansionMonths <= 24;
  const slackFalling = num(slack) && slack >= 1 && num(x.unrate_6m) && x.unrate_6m <= -0.1;
  const spreadPeak = num(x.hyMax12m) && x.hyMax12m >= 6;
  if (s.early > 0 && !youngExp && !slackFalling && !spreadPeak && !(num(x.usrec) && x.usrec >= 1)) {
    const m = move('early', { mid: 1 }, 0.5);
    rule(`Early cycle needs a recession or real slack behind it. None here (expansion ${num(x.expansionMonths) ? `${x.expansionMonths} months old` : 'age not known'}): ${m.toFixed(1)} points moved from Early to Mid.`, 'neutral');
  }
  // new: contraction needs two independent blocks
  if (s.contraction > 0 && !(num(x.usrec) && x.usrec >= 1)) {
    const blocks = new Set(b.filter((y) => y.block !== 'rule' && (y.pts.contraction || 0) >= 1).map((y) => y.block));
    if (!(blocks.has('labour') && blocks.size >= 2)) {
      const cap = Math.max(s.late, 0) * 0.9;
      if (s.contraction > cap) { const extra = s.contraction - cap; s.contraction = cap; s.late += extra; rule(`Recession evidence comes from ${blocks.size ? [...blocks].map((k) => BLOCK_LABEL[k].toLowerCase()).join(' and ') : 'no full block'} only — Contraction needs the labour market plus one more block. ${extra.toFixed(1)} points kept as Late instead.`, 'neutral'); }
    }
  }

  for (const p of PHASES) s[p] = Math.max(0, +s[p].toFixed(2));
  const tot = PHASES.reduce((a, p) => a + s[p], 0);
  const shares = zero();
  for (const p of PHASES) shares[p] = tot > 0 ? +(s[p] / tot * 100).toFixed(1) : 0;
  const order = [...PHASES].sort((a, c) => s[c] - s[a]);
  const phase = tot > 0 && known >= 5 ? order[0] : null;
  const dominance = tot > 0 ? s[order[0]] / tot : 0;
  const confidence = phase ? Math.round(100 * dominance * (0.5 + 0.5 * coverage)) : 0;
  const confidenceWord = !phase ? 'None' : confidence >= 55 ? 'High' : confidence >= 38 ? 'Medium' : 'Low';
  let transition: string | null = null;
  if (phase) {
    const second = order[1], ratio = s[order[0]] > 0 ? s[second] / s[order[0]] : 0;
    const next: Record<Phase, Phase> = { early: 'mid', mid: 'late', late: 'contraction', contraction: 'early' };
    if (ratio >= 0.6 && second === next[phase]) transition = `${PHASE_LABEL[phase]} moving toward ${PHASE_LABEL[second].toLowerCase()}`;
  }
  return {
    phase, label: phase ? PHASE_LABEL[phase] : 'Not known — too few inputs', scores: s, shares, confidence, confidenceWord, coverage: +coverage.toFixed(2), transition,
    bullets: b, missing, flags: { resteep, inverted, labourSoft, labourWeak, stagflationLite: !!stagflationLite, coincidentFalling: !!coincidentFalling },
    clock: tot > 0 ? clockAngle(s) : null, expansionMonths: x.expansionMonths, avgExpansionMonths: x.avgExpansionMonths,
  };
}

/** Where the hand of the cycle clock points: weighted circular mean of the phase angles (Early 45°, Mid 135°, Late 225°, Contraction 315°). */
export const PHASE_ANGLE: Record<Phase, number> = { early: 45, mid: 135, late: 225, contraction: 315 };
export function clockAngle(s: Scores): number | null {
  let x = 0, y = 0;
  for (const p of PHASES) { const a = (PHASE_ANGLE[p] * Math.PI) / 180; x += s[p] * Math.sin(a); y += s[p] * Math.cos(a); }
  if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) return null;
  const deg = (Math.atan2(x, y) * 180) / Math.PI;
  return +(((deg % 360) + 360) % 360).toFixed(1);
}

// ── expansion age from the NBER flag ───────────────────────────────────────
export function expansionStats(d: string[], v: number[], fromYear = 1945): { months: number | null; inRecession: boolean; avg: number | null; count: number } {
  if (!d.length) return { months: null, inRecession: false, avg: null, count: 0 };
  const inRecession = v[v.length - 1] >= 1;
  const runs: number[] = [];
  let i = 0;
  while (i < v.length && (d[i].slice(0, 4) < String(fromYear) || v[i] < 1)) i++;   // start counting after the first recession in range
  let cur = 0, inExp = false;
  for (; i < v.length; i++) {
    if (v[i] >= 1) { if (inExp && cur > 0) runs.push(cur); inExp = false; cur = 0; }
    else { inExp = true; cur++; }
  }
  const months = inRecession ? 0 : inExp ? cur : null;
  const avg = runs.length ? Math.round(runs.reduce((a, c) => a + c, 0) / runs.length) : null;
  return { months, inRecession, avg, count: runs.length };
}

// zzz1310f — v4.7 "risk tilt" (how hard to size and hedge) + dual label + late-cycle sub-regimes.
// The old tilt read breadth, small-cap lag, defensive (XLU / XLP) leadership and VIX. Ported, plus:
//   • VIX term structure (VIX ÷ VIX3M; backwardation = stress), junk-spread trend, copper ÷ gold, and the equity regime
//     from Market Leadership & Risk (/market-leadership) — so the two pages never disagree silently;
//   • each factor reports "not known" when its data is missing, and the tilt says how many factors it used.
// Late-cycle sub-regimes (old Playbook v2.0: Inflationary / Disinflationary / Rolling Slowdown / Pre-Recession) were a
// hand-written table; now each is scored from live data with its reasons.
import { num } from './series';
import { PHASE_LABEL, type CycleRead, type Tone } from './classify';
import type { CurveRead } from './curve';

export type Tilt = 'SUPPORTIVE' | 'NEUTRAL' | 'CAUTIOUS' | 'DEFENSIVE';
export const TILT_LABEL: Record<Tilt, string> = { SUPPORTIVE: 'Supportive', NEUTRAL: 'Neutral', CAUTIOUS: 'Cautious', DEFENSIVE: 'Defensive' };
export const TILT_HELP: Record<Tilt, string> = {
  SUPPORTIVE: 'Markets confirm the macro. Normal to full position sizes.',
  NEUTRAL: 'Markets neither confirm nor fight the macro. Normal sizes, normal stops.',
  CAUTIOUS: 'Markets are acting late-cycle. Smaller sizes, more quality and defensive balance, tighter stops.',
  DEFENSIVE: 'Markets show stress. Protect capital first; only the strongest setups.',
};

export interface MarketInputs {
  breadth200: number | null; breadth50: number | null;
  iwmVsSpy3m: number | null; defVsSpy3m: number | null;
  vix: number | null; vix3m: number | null; vix9d: number | null; vix6m: number | null; vvix: number | null; skew: number | null;
  hy_3m: number | null; copperGold3m: number | null; copper3m: number | null; oil3m: number | null;
  dxy3m: number | null; dxyAbove200: boolean | null;
  equityRegime: string | null; equityRegimeLabel: string | null;
}

export interface TiltFactor { key: string; label: string; value: string; pts: number | null; tone: Tone; text: string }
export interface TiltRead { tilt: Tilt; score: number; factors: TiltFactor[]; used: number; total: number }

const f = (v: number, dp = 1) => v.toFixed(dp);
const sg = (v: number, dp = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(dp)}`;

export function riskTilt(m: MarketInputs, cyc: Pick<CycleRead, 'flags' | 'expansionMonths' | 'avgExpansionMonths'>): TiltRead {
  const out: TiltFactor[] = [];
  const add = (key: string, label: string, value: string, pts: number | null, text: string) =>
    out.push({ key, label, value, pts, text, tone: pts == null ? 'neutral' : pts >= 1.5 ? 'bad' : pts > 0 ? 'warn' : pts < 0 ? 'good' : 'neutral' });
  const nk = (key: string, label: string) => add(key, label, 'not known', null, 'No data — not counted.');

  if (num(m.breadth200)) { const b = m.breadth200; add('breadth', 'Breadth', `${f(b, 0)}% above 200-day`, b < 40 ? 2 : b < 55 ? 1 : b > 65 ? -1 : 0, b < 40 ? 'Most stocks are in downtrends.' : b < 55 ? 'Breadth is narrow — fewer stocks carry the index.' : b > 65 ? 'Broad participation.' : 'Breadth is average.'); } else nk('breadth', 'Breadth');
  if (num(m.iwmVsSpy3m)) { const r = m.iwmVsSpy3m; add('smallcap', 'Small caps vs S&P 500', `${sg(r)}% (3 mo)`, r < -5 ? 1 : r > 5 ? -1 : 0, r < -5 ? 'Small caps lag — investors avoid risk.' : r > 5 ? 'Small caps lead — risk appetite is healthy.' : 'Small caps keep pace.'); } else nk('smallcap', 'Small caps vs S&P 500');
  if (num(m.defVsSpy3m)) { const r = m.defVsSpy3m; add('defensive', 'Utilities + staples vs S&P 500', `${sg(r)}% (3 mo)`, r > 4 ? 1 : r < -4 ? -1 : 0, r > 4 ? 'Defensives lead — a late-cycle habit.' : r < -4 ? 'Defensives lag — investors prefer growth.' : 'No defensive rotation.'); } else nk('defensive', 'Defensives vs S&P 500');
  if (num(m.vix)) { const v = m.vix; add('vix', 'VIX', f(v), v >= 30 ? 2 : v >= 20 ? 1 : v < 15 ? -1 : 0, v >= 30 ? 'Fear.' : v >= 20 ? 'Nervous.' : v < 15 ? 'Calm.' : 'Normal.'); } else nk('vix', 'VIX');
  if (num(m.vix) && num(m.vix3m) && m.vix3m > 0) { const r = m.vix / m.vix3m; add('term', 'VIX ÷ VIX 3-month', f(r, 2), r >= 1 ? 2 : r >= 0.9 ? 1 : r < 0.85 ? -1 : 0, r >= 1 ? 'Backwardation: near-term fear above longer-term — stress now.' : r >= 0.9 ? 'Curve is flat — watch closely.' : 'Normal upward slope (contango).'); } else nk('term', 'VIX term structure');
  if (num(m.hy_3m)) { const h = m.hy_3m; add('credit', 'Junk spread, 3-month change', `${sg(h, 2)}pp`, h >= 0.5 ? 1.5 : h <= -0.3 ? -0.5 : 0, h >= 0.5 ? 'Credit stress is building.' : h <= -0.3 ? 'Credit is easing.' : 'Credit steady.'); } else nk('credit', 'Junk spread trend');
  if (num(m.copperGold3m)) { const c = m.copperGold3m; add('cugold', 'Copper ÷ gold', `${sg(c)}% (3 mo)`, c < -8 ? 1 : c > 8 ? -1 : 0, c < -8 ? 'Gold beats copper — investors fear slower growth.' : c > 8 ? 'Copper beats gold — growth optimism.' : 'No strong message.'); } else nk('cugold', 'Copper ÷ gold');
  if (m.equityRegime) {
    const r = m.equityRegime;
    const p = ['BEAR_MARKET', 'SEVERE_CORRECTION', 'MARKET_CORRECTION'].includes(r) ? 2 : r === 'UPTREND_UNDER_PRESSURE' ? 1 : ['STRONG_UPTREND', 'CONFIRMED_RECOVERY'].includes(r) ? -1 : 0;
    add('equity', 'Equity regime (Market Leadership)', m.equityRegimeLabel || r, r === 'INSUFFICIENT_DATA' ? null : p, 'From the Market Leadership & Risk page (index trend, distribution days, breadth, leaders).');
  } else nk('equity', 'Equity regime');
  if (cyc.flags.labourSoft) add('labour', 'Labour softening', 'yes', 1, 'v4.7 rule: softening jobs lower the size you take, even if the phase stays the same.');
  if (num(cyc.expansionMonths) && num(cyc.avgExpansionMonths) && cyc.expansionMonths > cyc.avgExpansionMonths) add('age', 'Expansion age', `${cyc.expansionMonths} mo (avg ${cyc.avgExpansionMonths})`, 0.5, 'Older than the average post-war expansion. Expansions do not die of old age, but returns tend to be lower.');

  const used = out.filter((x) => x.pts != null).length;
  const score = +out.reduce((a, x) => a + (x.pts ?? 0), 0).toFixed(1);
  const tilt: Tilt = score <= -2 ? 'SUPPORTIVE' : score < 1.5 ? 'NEUTRAL' : score < 4 ? 'CAUTIOUS' : 'DEFENSIVE';
  return { tilt, score, factors: out, used, total: out.length };
}

/** v4.7 combined label: "where in the cycle" + "how to size". */
export function dualLabel(c: Pick<CycleRead, 'phase' | 'transition'>, t: Tilt): string {
  if (!c.phase) return 'Cycle phase not known';
  const base = PHASE_LABEL[c.phase];
  if (c.phase === 'mid') {
    if (t === 'CAUTIOUS') return 'Mid-cycle expansion with elevated late-cycle risk';
    if (t === 'DEFENSIVE') return 'Mid-cycle macro, but markets are pricing late-cycle stress';
    if (t === 'SUPPORTIVE') return c.transition ? 'Late-mid cycle, markets still confirming' : 'Mid-cycle expansion, markets confirming';
    return c.transition ? 'Late-mid cycle' : 'Mid-cycle expansion';
  }
  if (c.phase === 'late') return t === 'SUPPORTIVE' ? 'Late cycle, but markets still supportive' : t === 'DEFENSIVE' ? 'Late cycle with market stress' : `Late cycle · ${TILT_LABEL[t].toLowerCase()} tilt`;
  if (c.phase === 'early') return t === 'DEFENSIVE' || t === 'CAUTIOUS' ? 'Early cycle, markets not yet convinced' : 'Early-cycle recovery';
  return t === 'SUPPORTIVE' ? 'Contraction, markets looking past it' : 'Contraction · defensive';
}

// ── late-cycle sub-regimes ─────────────────────────────────────────────────
export type SubRegime = 'INFLATIONARY_LATE' | 'DISINFLATIONARY_LATE' | 'ROLLING_SLOWDOWN' | 'PRE_RECESSION';
export const SUB_LABEL: Record<SubRegime, string> = { INFLATIONARY_LATE: 'Inflationary late cycle', DISINFLATIONARY_LATE: 'Disinflationary late cycle', ROLLING_SLOWDOWN: 'Rolling slowdown', PRE_RECESSION: 'Pre-recession / policy pivot' };
export interface SubRead { sub: SubRegime; active: boolean; scores: Record<SubRegime, number>; reasons: Record<SubRegime, string[]> }

export interface SubInputs {
  hy_3m: number | null; d2y_3m: number | null; d10y_3m: number | null; dBE10_3m: number | null; sahm: number | null; termRatio: number | null;
  copper3m: number | null; oil3m: number | null; corePce: number | null; corePce3m: number | null; cfnai3: number | null; breadth200: number | null;
}

export function subRegime(x: SubInputs, c: Pick<CycleRead, 'phase' | 'scores' | 'flags'>, curve: CurveRead, t: Tilt): SubRead {
  const sc: Record<SubRegime, number> = { INFLATIONARY_LATE: 0, DISINFLATIONARY_LATE: 0, ROLLING_SLOWDOWN: 0, PRE_RECESSION: 0 };
  const why: Record<SubRegime, string[]> = { INFLATIONARY_LATE: [], DISINFLATIONARY_LATE: [], ROLLING_SLOWDOWN: [], PRE_RECESSION: [] };
  const hit = (k: SubRegime, p: number, r: string) => { sc[k] += p; why[k].push(r); };
  if (num(x.hy_3m) && x.hy_3m >= 0.75) hit('PRE_RECESSION', 2, `junk spreads +${x.hy_3m.toFixed(2)}pp in 3 months`);
  if (num(x.d2y_3m) && x.d2y_3m <= -0.5) hit('PRE_RECESSION', 2, `2-year yield down ${Math.abs(x.d2y_3m).toFixed(2)}pp in 3 months (cuts priced fast)`);
  if (num(x.sahm) && x.sahm >= 0.4) hit('PRE_RECESSION', 1.5, `Sahm rule ${x.sahm.toFixed(2)}`);
  if (num(x.termRatio) && x.termRatio >= 1) hit('PRE_RECESSION', 1, 'VIX in backwardation');
  if (c.flags.resteep) hit('PRE_RECESSION', 1, 're-steepening after inversion');
  if ((num(x.copper3m) && x.copper3m >= 8) || (num(x.oil3m) && x.oil3m >= 15)) hit('INFLATIONARY_LATE', 2, `commodities rising (copper ${num(x.copper3m) ? x.copper3m.toFixed(0) : '?'}%, oil ${num(x.oil3m) ? x.oil3m.toFixed(0) : '?'}% in 3 months)`);
  if (num(x.d10y_3m) && x.d10y_3m >= 0.25) hit('INFLATIONARY_LATE', 1.5, `10-year yield up ${x.d10y_3m.toFixed(2)}pp`);
  if (num(x.corePce3m) && num(x.corePce) && x.corePce3m >= x.corePce + 0.3) hit('INFLATIONARY_LATE', 1.5, 'core inflation heating up (3-month pace above the yearly rate)');
  if (num(x.dBE10_3m) && x.dBE10_3m >= 0.15) hit('INFLATIONARY_LATE', 1, 'breakeven inflation rising');
  if (num(x.corePce3m) && num(x.corePce) && x.corePce3m <= x.corePce - 0.3) hit('DISINFLATIONARY_LATE', 2, 'core inflation cooling (3-month pace below the yearly rate)');
  if (num(x.d10y_3m) && x.d10y_3m <= -0.2) hit('DISINFLATIONARY_LATE', 1.5, `10-year yield down ${Math.abs(x.d10y_3m).toFixed(2)}pp`);
  if (num(x.oil3m) && x.oil3m <= -10) hit('DISINFLATIONARY_LATE', 1, `oil down ${Math.abs(x.oil3m).toFixed(0)}%`);
  if (num(x.hy_3m) && x.hy_3m < 0.3) hit('DISINFLATIONARY_LATE', 0.5, 'credit steady');
  if (curve.verdict === 'bad' && (curve.move === 'bear_steepener' || curve.move === 'bull_steepener' || curve.move === 'twist_steepener')) hit('ROLLING_SLOWDOWN', 2, `curve steepening for a bad reason (${curve.label.toLowerCase()})`);
  if (c.flags.labourSoft) hit('ROLLING_SLOWDOWN', 1, 'jobs softening');
  if (num(x.cfnai3) && x.cfnai3 > -0.35 && x.cfnai3 < 0) hit('ROLLING_SLOWDOWN', 1, 'activity just below trend');
  if (num(x.copper3m) && Math.abs(x.copper3m) < 5) hit('ROLLING_SLOWDOWN', 1, 'commodities going sideways');
  if (num(x.breadth200) && x.breadth200 < 50) hit('ROLLING_SLOWDOWN', 1, 'narrow breadth');
  const order = (Object.keys(sc) as SubRegime[]).sort((a, b) => sc[b] - sc[a] || (a === 'ROLLING_SLOWDOWN' ? -1 : b === 'ROLLING_SLOWDOWN' ? 1 : 0));
  const active = c.phase === 'late' || (c.phase === 'mid' && c.scores.late >= 0.6 * c.scores.mid) || t === 'CAUTIOUS' || t === 'DEFENSIVE';
  return { sub: sc[order[0]] > 0 ? order[0] : 'ROLLING_SLOWDOWN', active, scores: sc, reasons: why };
}

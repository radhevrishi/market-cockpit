// zzz1310f — "WHY is the curve steepening?" (old Cycle Playbook v2.0 layer), ported and made stricter.
// Old rule: bull steepening = good (recovery, risk-on); bear steepening = bad (risk-off).
// Improved:
//   • a bull steepener coming OUT of an inversion, or with a weak job market, is the classic pre-recession pattern
//     (1990, 2001, 2007, 2019) — so it is read as a warning, not as good news;
//   • a bear steepener is split by what moved the 10-year: real yields (tighter money — bad for long-duration themes)
//     or inflation expectations (reflation — fine for commodities / cyclicals, bad for bonds);
//   • twists (2Y and 10Y moving opposite ways) and "little change" get their own label instead of being forced into one.
import { num } from './series';

export type CurveMove = 'bull_steepener' | 'bear_steepener' | 'bull_flattener' | 'bear_flattener' | 'twist_steepener' | 'twist_flattener' | 'little_change';
export type Verdict = 'good' | 'bad' | 'mixed' | 'neutral' | 'unknown';

export interface CurveInput {
  /** change in the 2-year yield over the window, percentage points */
  d2: number | null;
  /** change in the 10-year yield, pp */
  d10: number | null;
  /** change in the 10-year real yield (TIPS), pp — optional, explains a 10-year move */
  dReal?: number | null;
  /** change in 10-year breakeven inflation, pp — optional */
  dBE?: number | null;
  /** curve was inverted in the last 12 months */
  invertedRecently?: boolean;
  /** jobs market softening (unemployment up, claims up, Sahm warning) */
  labourWeak?: boolean;
  window?: string;
}

export interface CurveRead {
  move: CurveMove | null;
  label: string;
  verdict: Verdict;
  driver: 'real yields' | 'inflation expectations' | 'both' | null;
  text: string;
  d2: number | null; d10: number | null; dSpread: number | null;
}

export const MOVE_LABEL: Record<CurveMove, string> = {
  bull_steepener: 'Bull steepener', bear_steepener: 'Bear steepener', bull_flattener: 'Bull flattener', bear_flattener: 'Bear flattener',
  twist_steepener: 'Twist steepener', twist_flattener: 'Twist flattener', little_change: 'Little change',
};

export const MOVE_HELP: Record<CurveMove, string> = {
  bull_steepener: 'Yields fall, short ones fall faster. The market expects rate cuts.',
  bear_steepener: 'Yields rise, long ones rise faster. Investors want more to hold long bonds.',
  bull_flattener: 'Yields fall, long ones fall faster. Worry about growth; money hides in long bonds.',
  bear_flattener: 'Yields rise, short ones rise faster. The Fed is tightening or expected to.',
  twist_steepener: 'Short yields fall while long yields rise.',
  twist_flattener: 'Short yields rise while long yields fall.',
  little_change: 'The curve barely moved.',
};

const MIN_MOVE = 0.08;   // pp of spread change below which the curve "barely moved"

export function curveMove(d2: number | null, d10: number | null): CurveMove | null {
  if (!num(d2) || !num(d10)) return null;
  const ds = d10 - d2;
  if (Math.abs(ds) < MIN_MOVE) return 'little_change';
  if (ds > 0) {
    if (d2 < 0 && d10 <= 0) return 'bull_steepener';
    if (d2 >= 0 && d10 > 0) return 'bear_steepener';
    return 'twist_steepener';           // d2 < 0, d10 > 0
  }
  if (d2 > 0 && d10 >= 0) return 'bear_flattener';
  if (d2 <= 0 && d10 < 0) return 'bull_flattener';
  return 'twist_flattener';             // d2 > 0, d10 < 0
}

export function driverOf(d10: number | null, dReal?: number | null, dBE?: number | null): CurveRead['driver'] {
  if (!num(d10) || !num(dReal) || !num(dBE) || Math.abs(d10) < 0.1) return null;
  const r = Math.abs(dReal), b = Math.abs(dBE), t = r + b;
  if (t === 0) return null;
  if (r / t >= 0.6) return 'real yields';
  if (b / t >= 0.6) return 'inflation expectations';
  return 'both';
}

export function classifyCurve(x: CurveInput): CurveRead {
  const move = curveMove(x.d2, x.d10);
  const dSpread = num(x.d2) && num(x.d10) ? x.d10 - x.d2 : null;
  const base = { d2: x.d2, d10: x.d10, dSpread };
  if (!move) return { ...base, move: null, label: 'Not known', verdict: 'unknown', driver: null, text: 'The 2-year or 10-year yield history is missing, so the curve move is not known.' };
  const driver = driverOf(x.d10, x.dReal, x.dBE);
  const why = driver ? ` The 10-year move came mostly from ${driver}.` : '';
  let verdict: Verdict = 'neutral', text = '';
  switch (move) {
    case 'bull_steepener':
      if (x.invertedRecently || x.labourWeak) {
        verdict = 'bad';
        text = `Short yields are falling fastest because the market expects rate cuts into weakness${x.invertedRecently ? ' — and the curve was inverted in the last year' : ''}. This "re-steepening" came just before the 1990, 2001, 2007 and 2020 recessions. Treat it as a warning, not a green light.`;
      } else {
        verdict = 'good';
        text = 'Short yields are falling fastest while jobs hold up: easier money into a healthy economy. Historically good for small caps, cyclicals and long-duration themes.';
      }
      break;
    case 'bear_steepener':
      if (driver === 'inflation expectations') { verdict = 'mixed'; text = 'Long yields are rising because the market expects more inflation or growth (reflation). Usually fine for commodities, energy and banks; bad for bonds and high-valuation growth.'; }
      else { verdict = 'bad'; text = `Long yields are rising faster than short ones${driver === 'real yields' ? ', driven by real yields — money is getting tighter' : ''}. Investors want more to hold long bonds (term premium, deficits). This hurts high-valuation (Type A) themes and housing.`; }
      break;
    case 'bear_flattener':
      verdict = 'mixed'; text = 'Short yields are rising faster: the Fed is tightening or the market expects it. Typical of mid-to-late cycle. It squeezes small caps and rate-sensitive stocks over time.';
      break;
    case 'bull_flattener':
      verdict = 'bad'; text = 'Long yields are falling faster: investors are buying long bonds as a safe place, a sign of growth worries. Defensive and quality stocks usually lead.';
      break;
    case 'twist_steepener':
      verdict = 'mixed'; text = 'Short yields fall (cuts expected) while long yields rise (inflation or deficit worries). Mixed: the Fed may be easing into sticky inflation. Be careful with long-duration themes.';
      break;
    case 'twist_flattener':
      verdict = 'mixed'; text = 'Short yields rise while long yields fall: the Fed is pushing against a slowing economy. Often comes before a slowdown.';
      break;
    case 'little_change':
      verdict = 'neutral'; text = 'The curve barely moved over this window. No signal from the shape.';
      break;
  }
  return { ...base, move, label: MOVE_LABEL[move], verdict, driver, text: text + why };
}

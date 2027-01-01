import { BUILT_IN_SCREENS, runScreen, type Screen } from './filters';
import type { ScreenMarket, ScreenRow } from './types';

export const OTHER_SCREENERS_ID = 'other-screeners';
export const OTHER_SCREENERS_LABEL = '14 Other Screeners';
export const REJECT_SCANNER_ID = 'in-reject';

const PRESETS = [
  'in-rsi-m-over-w', 'in-future-nvda-2', 'in-pead', 'in-daily-gainers', REJECT_SCANNER_ID,
  'in-breakout', 'in-recent-listing-growth', 'in-overall-good', 'in-leaders-correction',
  'in-weekly-gainers', 'in-rsi-55', 'in-growth-margins', 'tv-rule-of-40-in', 'tv-rule-of-40',
  'in-growth-stocks', 'in-cash-up-price-flat', 'us-cash-up-price-flat',
  'in-qullamaggie-leaders', 'us-qullamaggie-leaders', 'in-minervini', 'us-minervini',
  'in-episodic-pivot', 'us-episodic-pivot', 'in-liquidity-leaders', 'us-liquidity-leaders',
  'in-volume-accumulation', 'us-volume-accumulation', 'us-weekly-gainer-usa',
];
const builtIns = new Map(BUILT_IN_SCREENS.map(screen => [screen.id, screen]));
const positions = new Map(PRESETS.map((id, i) => [id, i]));

export const isOtherPreset = (id: string) => positions.has(id);
export const compareOtherPresets = (a: Screen, b: Screen) => positions.get(a.id)! - positions.get(b.id)!;

export function otherPresets(market: ScreenMarket): Screen[] {
  return PRESETS.flatMap(id => {
    const screen = builtIns.get(id);
    return screen?.market === market ? [screen] : [];
  });
}

export function matchOtherPresets(rows: readonly ScreenRow[], presets: readonly Screen[], source: string, now: Date) {
  const sourcesByTicker = new Map<string, Screen[]>();
  for (const screen of presets) {
    if (source ? screen.id !== source : screen.id === REJECT_SCANNER_ID) continue;
    for (const row of runScreen(rows, screen.filters, now)) {
      const matches = sourcesByTicker.get(row.t);
      if (matches) matches.push(screen);
      else sourcesByTicker.set(row.t, [screen]);
    }
  }
  return sourcesByTicker;
}

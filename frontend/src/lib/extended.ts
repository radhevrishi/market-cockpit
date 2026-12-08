// zzz1370 — "already extended" (owner, 8 Dec: never show me a stock that has already run away from its base). Pure.
// A price is extended when it is more than 3 ATR, or more than 10%, above its 21-day EMA, or more than 15% above its 50-day
// average, or more than 8% past the entry trigger it is meant to be bought at. Unknown figures never mark a stock extended.
// zzz1370c (owner: "many extended still showing"): tightened to 1.5 ATR / 5% over the 21-day EMA, 10% over the 50-day, 5% past the buy point.
export const EXTENDED_RULE = 'more than 1.5 ATR or 5% above the 21-day EMA, more than 10% above the 50-day, or more than 5% past its buy point';
export interface ExtInput { px?: number | null; ema21?: number | null; sma50?: number | null; atrP?: number | null; trigger?: number | null }
export function extendedReason(x: ExtInput): string | null {
  const px = Number(x.px);
  if (!(px > 0)) return null;
  const e21 = Number(x.ema21), s50 = Number(x.sma50), atrP = Number(x.atrP), trig = Number(x.trigger);
  if (e21 > 0) {
    const above = (px / e21 - 1) * 100;
    if (atrP > 0) { const atrs = above / atrP; if (atrs > 1.5) return `${atrs.toFixed(1)} ATR above the 21-day EMA`; }
    if (above > 5) return `${above.toFixed(0)}% above the 21-day EMA`;
  }
  if (s50 > 0) { const above = (px / s50 - 1) * 100; if (above > 10) return `${above.toFixed(0)}% above the 50-day`; }
  if (trig > 0) { const past = (px / trig - 1) * 100; if (past > 5) return `${past.toFixed(0)}% past its buy point`; }
  return null;
}

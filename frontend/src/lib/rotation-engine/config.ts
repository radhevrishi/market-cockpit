// zzz1424 — Rotation & Leadership engine: every weight and limit in one place, so a rule can be read (and changed) without reading code.
// The weights are a judgement, NOT a back-tested optimum. The engine keeps its own record (server.ts → track) to find out whether
// a higher score did better afterwards; until that record says so the page calls the score "not proven".
export type Mkt = 'US' | 'IN';

export const ENGINE_VERSION = 2;   // 2 = every theme has companies (zzz1427)

/** Points per part; they add up to 100. */
export const WEIGHTS = { rs: 35, stage: 20, inst: 20, base: 15, growth: 10 } as const;
export type PartKey = keyof typeof WEIGHTS;
export const PART_LABEL: Record<PartKey, string> = { rs: 'Relative strength', stage: 'Stage', inst: 'Institutional footprint', base: 'High and base', growth: 'Sales and EPS growth' };

/** Relative strength: share of each look-back in the 35 points. */
export const RS_MIX = { m1: 0.20, m3: 0.30, m6: 0.25, y1: 0.25 } as const;
/** A look-back in which the stock did NOT beat the index keeps only this share of its points (a high rank in a falling market is not leadership). */
export const LAGGED_INDEX_SHARE = 0.6;

/** Liquidity floor (market cap in $M / ₹ Cr; value traded a day in $M / ₹ Cr). Same line as the breadth figures on this page. */
export const LIQUID = { US: { mc: 300, adv: 2 }, IN: { mc: 500, adv: 1 } } as const;
/** The owner's small + mid cap line. */
export const SMALL_MID = { US: 10_000, IN: 30_000 } as const;

/** Under this share of known points no score is given: a gap is shown as a gap. */
export const MIN_COVERAGE = 70;

/** Highest score a stock can get while one of these is true. */
export const CAPS = { stage4: 35, below200: 50, stage3: 60, weakening: 65 } as const;

export const SCORE_BANDS = { leader: 75, strong: 65 } as const;
export const MIN_GROUP = 5;          // fewer liquid companies than this is not a group
export const NEW_RS = 95;            // top 5% of the liquid market
export const BREADTH_DROP = 10;      // points of "above the 50-day" a leading group may lose before it is a warning
/** Fresh Rotation Leaders is a list to read through: when most themes turn up together it would name 200 stocks. */
export const FRESH_MAX = 40;
export const TIGHT = { score: 60, lastPullback: 10, offHigh: 15 } as const;
/** A price older than this many sessions behind the market's session is left out (halted, or no data). */
export const STALE_DAYS = 6;

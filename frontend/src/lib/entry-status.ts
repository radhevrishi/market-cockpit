// zzz1414b — one plain answer per company: can it be bought near support today, or has it run? Pure.
// Used on Transformational Gainers and on both Earnings Opportunities pages. Same two rules as the rest of the site:
// lib/ma-entries (just above the 21-day, 50-day or 200-day line) and lib/extended (too far above them). Prices are those of the
// last stock-screener build. A description of where the price is, not a forecast.
import { maEntry } from './ma-entries';
import { extendedReason } from './extended';

export type EntryState = 'ENTRY' | 'BETWEEN' | 'EXTENDED' | 'NO' | 'UNKNOWN';
export interface EntryStatus { state: EntryState; label: string; note: string; stage: number | null; /** confirmed weekly Stage 2 above a known 200-day average, with the 21-day and 50-day figures known, and not extended */ ready: boolean }
export interface EntryRow { px?: number | null; ema21?: number | null; sma50?: number | null; sma200?: number | null; atrP?: number | null; twSt?: number | null; stage?: number | null; twH?: number | null }

const pos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const LINE = { ema21: 'At 21-day EMA', sma50: 'At 50-day', sma200: 'At 200-day' } as const;
/** Sort order: an entry first, unknown last. */
export const ENTRY_RANK: Record<EntryState, number> = { ENTRY: 0, BETWEEN: 1, EXTENDED: 2, NO: 3, UNKNOWN: 4 };

export function entryStatus(r: EntryRow | null | undefined): EntryStatus {
  const s = statusOf(r);
  const ready = (s.state === 'ENTRY' || s.state === 'BETWEEN') && r?.twSt === 2 && pos(r.ema21) && pos(r.sma50) && pos(r.sma200) && (r.px as number) > r.sma200;
  return { ...s, ready };
}
function statusOf(r: EntryRow | null | undefined): Omit<EntryStatus, 'ready'> {
  const stage = typeof r?.twSt === 'number' ? r.twSt : typeof r?.stage === 'number' ? r.stage : null;
  if (!r || !pos(r.px) || (!pos(r.ema21) && !pos(r.sma50))) return { state: 'UNKNOWN', label: 'No data', note: 'Not in the stock screener, or too little price history for the averages', stage };
  const px = r.px;
  if (stage === 4 || stage === 3) return { state: 'NO', label: `Stage ${stage}`, note: stage === 4 ? 'Weekly downtrend: an average is not support there' : 'Weekly topping stage', stage };
  const at = maEntry({ px, ema21: r.ema21 ?? undefined, sma50: r.sma50 ?? undefined, sma200: r.sma200 ?? undefined, twSt: stage ?? undefined });
  if (pos(r.sma200) && px < r.sma200 && at?.kind !== 'sma200') return { state: 'NO', label: 'Under 200-day', note: `${((px / r.sma200 - 1) * 100).toFixed(1)}% from the 200-day average`, stage };
  const ext = extendedReason({ px, ema21: r.ema21, sma50: r.sma50, atrP: r.atrP });
  if (ext) return { state: 'EXTENDED', label: 'Extended', note: `${ext}: wait for a pullback`, stage };
  if (at) return { state: 'ENTRY', label: LINE[at.kind], note: at.note, stage };
  return { state: 'BETWEEN', label: 'Between lines', note: 'Not extended, but not near an average either', stage };
}

/** "Stage 2, not extended": confirmed weekly Stage 2, above the 200-day, not run away. Unknown figures never pass. */
export function readyStage2(s: EntryStatus | null | undefined): boolean {
  return !!s?.ready;
}
export const READY_TEXT = 'Confirmed weekly Stage 2, above the 200-day average and not extended (at most 1.5 ATR or 5% above the 21-day EMA and 10% above the 50-day), at the last screener prices. Companies where one of these figures is missing are left out.';

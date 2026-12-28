// zzz1472 — WHEN TO BUY after a result or a raised guidance: the prices that matter, where the share stands now, and what the test says.
//
// Tested 25 Dec 2026 (scripts/entry-timing): 41,996 USA results (2022–2026), 3,880 India results (three seasons), 424 USA guidance statements.
// Eleven entries were compared for the SAME results: first-day close, next open, 5 / 10 / 20 sessions later, a pullback of one and two
// average daily ranges, the 21-day average, half the jump, a close above the first-day high, a turn after a dip. Money that waits is held in
// the size index, an entry that never comes counts as "stayed in the index", costs are taken off, everything is measured to the same day.
//
// Answer: NO entry won everywhere. What does repeat in both markets and in every period is the trade-off itself:
//   · a pullback of one average daily range comes in about 7 of 10 cases, mostly within three sessions, and is 3–5 points better when it comes;
//     the 3 of 10 that never come back are the ones that run;
//   · waiting for a close above the first-day high costs 2–6 points when it comes and leaves out weak ones when it does not.
// So this file gives prices and the trade-off, not a promise. Do NOT tune it on the same results again; look again in March 2027.
//
// PURE: no fetch, no storage, no clock.
import type { Anchor, BookMarket, BookRow } from './results-book';

/** sessions after the first day in which an entry was looked for in the test */
export const ENTRY_WINDOW = 20;
export type EntryGroup = 'STRONG_UP' | 'GOOD' | 'OTHER' | 'RAISE' | 'RAISE_IN';
export type EntryStep = 'PULL' | 'FIRST' | 'ABOVE' | 'RAN' | 'GIVEN' | 'OVER';
export const STEP: Record<EntryStep, { label: string; short: string; tone: 'good' | 'ok' | 'warn' | 'bad' | 'dim'; note: string }> = {
  PULL: { label: 'At the pullback price', short: 'At pullback', tone: 'good', note: 'At least one average daily range below the first-day close, and not under the old price.' },
  FIRST: { label: 'Near the first-day price', short: 'Near 1st day', tone: 'good', note: 'Within half an average daily range of the first-day close.' },
  ABOVE: { label: 'Above the first-day price', short: 'Above 1st day', tone: 'ok', note: 'Up to one and a half average daily ranges above the first-day close.' },
  RAN: { label: 'Already ran', short: 'Ran already', tone: 'warn', note: 'More than one and a half average daily ranges above the first-day close. Buying here is not what was tested.' },
  GIVEN: { label: 'Under the price before the news', short: 'Under the old price', tone: 'bad', note: 'More than 3% below the price before the news, and below the pullback price.' },
  OVER: { label: 'Entry time is over', short: 'Over', tone: 'dim', note: 'More than 20 sessions since the first day. The news is no longer a reason to time a buy.' },
};

export interface EntryLevels { /** first session on the news */ d: string; /** close before */ b: number; /** first-day close */ first: number; /** pullback */ pull: number; /** first-day high */ high: number; /** average daily range */ atr: number; /** under this the news no longer holds the price */ floor: number }
const r2 = (v: number) => Math.round(v * 100) / 100;
export function levelsOf(a: Anchor | null | undefined): EntryLevels | null {
  if (!a || !(a.at! > 0) || !(a.hi! > 0) || !(a.c > 0)) return null;
  const pull = r2(Math.max(a.c - a.at!, a.c * 0.5));
  // 3% under the old price; after a weak first day the tested pullback lies lower still, so the floor must stay under it
  return { d: a.d, b: a.b, first: a.c, pull, high: a.hi!, atr: a.at!, floor: r2(Math.min(a.b * 0.97, pull - a.at! / 2)) };
}

/** The groups of the test. A good result: sales up 15% or more, and profit up 25% or more or a loss turned into a profit. */
export function resultGroup(r: Pick<BookRow, 'sg' | 'pg' | 'turn'>, x: number | null | undefined): EntryGroup {
  const good = r.sg != null && r.sg >= 15 && (r.turn === 'profit' || (r.turn == null && r.pg != null && r.pg >= 25));
  return !good ? 'OTHER' : x != null && x >= 3 ? 'STRONG_UP' : 'GOOD';
}
export const raiseGroup = (m: BookMarket): EntryGroup => (m === 'US' ? 'RAISE' : 'RAISE_IN');

/** Where the price stands. `n` = sessions since the first day. */
export function stepOf(l: EntryLevels, px: number, n: number | null): EntryStep {
  if (px < l.floor) return 'GIVEN';
  if (n != null && n > ENTRY_WINDOW) return 'OVER';
  const k = (px - l.first) / l.atr;
  return k <= -1 ? 'PULL' : k <= 0.5 ? 'FIRST' : k <= 1.5 ? 'ABOVE' : 'RAN';
}
/** Sessions after `d` in an ordered list of session days. */
export function sessionsSince(days: readonly string[], d: string): number | null {
  if (!days.length || d < days[0]) return null;
  let n = 0; for (let i = days.length - 1; i >= 0 && days[i] > d; i--) n++;
  return n;
}

export interface EntryNow { step: EntryStep; group: EntryGroup; n: number | null }
/** For the lists: only while it is still a question (20 sessions), and only where a buy on this news is worth a thought at all. */
export function entryNow(a: Anchor | null | undefined, px: number | null | undefined, days: readonly string[], group: EntryGroup): EntryNow | null {
  const l = levelsOf(a); if (!l || !(px! > 0)) return null;
  const n = sessionsSince(days, l.d);
  return { step: stepOf(l, px!, n), group, n };
}
/** The short label of a list row; null when there is nothing to say. */
export const entryLabel = (e: EntryNow | null | undefined): string | null => (!e || e.group === 'OTHER' || e.step === 'OVER' ? null : STEP[e.step].short);

export interface EntryWords { head: string; how: string; test: string; /** how far the test carries: seen in one period only, not repeated in the last one … */ trust: string }
export function entryWords(g: EntryGroup, m: BookMarket): EntryWords {
  if (g === 'OTHER') return {
    head: 'No reason to buy on this result', how: 'Sales up 15% with profit up 25% was the bar in the test. This result is under it, or a figure is missing.',
    test: m === 'IN' ? 'Such results lost 3.4 points against the index in 60 sessions when bought on the first day (1,187 cases), and 3.3 in the latest season after 30.' : 'Such results were 0 to 0.6 points behind the index after 60 sessions, whatever the entry (32,159 cases).',
    trust: 'Same direction in every period tested.',
  };
  if (g === 'RAISE_IN') return { head: 'Not enough raises to say', how: 'Only 25 raised guidances in India could be measured. The prices below are for orientation.', test: 'No test result for India raises.', trust: 'Look again in March 2027.' };
  if (g === 'RAISE') return {
    head: 'Half now, half at the pullback price', how: 'Waiting cost money after raises. Half on the first days keeps the ones that run, the other half waits up to 20 sessions for the pullback.',
    test: 'USA raises since October 2026 (179): bought on the first day 4.4 points ahead of the index after 20 sessions, waiting for the pullback 2.6, for a new high 2.2.',
    trust: 'One period of ten weeks only. Not yet confirmed by a second one.',
  };
  if (g === 'GOOD') return {
    head: 'No hurry: the pullback price is enough', how: 'A good result with a quiet or weak first day. Waiting for the pullback cost nothing on average.',
    test: m === 'IN' ? 'First two seasons (424): first day +3.1 points after 60 sessions, pullback +3.0. Latest season (342, after 30 sessions): −5.2 and −2.5.' : '2022–2024 (1,408): first day +0.6 points after 60 sessions, pullback +0.4. 2025–2026 (1,022): +0.2 and +0.9.',
    trust: 'The differences between the entries are small.',
  };
  return {
    head: 'Half now, half at the pullback price', how: 'A good result and a first day 3 points or more ahead of the index. The pullback comes in about 7 of 10 cases, mostly within three sessions; the others are the ones that run.',
    test: m === 'IN' ? 'First two seasons (226): first day +6.5 points after 60 sessions, pullback +2.3, new high +3.9. Latest season (149, after 30 sessions): −3.5, −0.9 and −1.5.' : '2022–2024 (952): first day +3.2 points after 60 sessions, pullback +1.8, new high +1.7. 2025–2026 (761): +0.5, +0.6 and +1.0.',
    trust: 'Buying on the first day won in the earlier period and not in the latest one. Half and half is the middle way, not a proven winner.',
  };
}

/** One sentence for today's price: the plan only while the price fits it. */
export function entryHeadline(g: EntryGroup, m: BookMarket, step: EntryStep): string {
  if (step === 'GIVEN') return 'No entry: under the price before the news';
  if (step === 'OVER') return 'Too late to time a buy on this news';
  if (g === 'OTHER') return entryWords(g, m).head;
  if (step === 'RAN') return 'Do not chase: wait for the first-day price or lower';
  if (g === 'RAISE_IN') return entryWords(g, m).head;
  if (step === 'PULL') return 'The pullback price is reached';
  return entryWords(g, m).head;
}

// ── what happened since, from daily prices of one company ────────────────────────────────────────
export interface OhlcDay { d: string; h: number; l: number; c: number }
/** Average daily range (Wilder, 14 sessions) up to and with bar `i`. */
export function atrAt(bars: readonly OhlcDay[], i: number): number | null {
  if (i < 15 || i >= bars.length) return null;
  let e = 0;
  for (let k = Math.max(1, i - 250), n = 0; k <= i; k++, n++) {
    const p = bars[k - 1].c, h = bars[k].h || bars[k].c, l = bars[k].l || bars[k].c, tr = Math.max(h - l, Math.abs(h - p), Math.abs(l - p));
    e = n ? e + (tr - e) / 14 : tr;
  }
  return e > 0 ? e : null;
}
export interface EntryPath { /** first day the price touched the pullback */ pullOn: string | null; /** first close above the first-day high */ highOn: string | null; ema21: number | null }
export function pathOf(bars: readonly OhlcDay[], l: EntryLevels): EntryPath {
  const at = bars.findIndex((x) => x.d === l.d);
  let e = bars[0]?.c ?? 0; for (const x of bars) e += (x.c - e) * (2 / 22);
  const out: EntryPath = { pullOn: null, highOn: null, ema21: bars.length > 40 ? r2(e) : null };
  if (at < 0) return out;
  for (const x of bars.slice(at + 1, at + 1 + ENTRY_WINDOW)) {
    if (!out.pullOn && (x.l || x.c) <= l.pull) out.pullOn = x.d;
    if (!out.highOn && x.c > l.high) out.highOn = x.d;
  }
  return out;
}

// ── the test, as shown under "Does it work?" ─────────────────────────────────────────────────────
export interface EntryTestRow { what: string; when: string; n: number; days: 20 | 30 | 60; first: number; beat: number; pull: number; pullCame: number; high: number; highCame: number; half: number | null }
/** Points against the size index, after costs. `beat` = share of first-day buys that beat it. */
export const ENTRY_TEST: Record<BookMarket, EntryTestRow[]> = {
  IN: [
    { what: 'Good result, strong first day', when: 'First two seasons', n: 226, days: 60, first: 6.5, beat: 57, pull: 2.3, pullCame: 62, high: 3.9, highCame: 71, half: 4.4 },
    { what: 'Good result, strong first day', when: 'Latest season', n: 149, days: 30, first: -3.5, beat: 33, pull: -0.9, pullCame: 67, high: -1.5, highCame: 71, half: -2.2 },
    { what: 'Good result, quiet first day', when: 'First two seasons', n: 424, days: 60, first: 3.1, beat: 46, pull: 3.0, pullCame: 66, high: 1.8, highCame: 54, half: 3.0 },
    { what: 'Good result, quiet first day', when: 'Latest season', n: 342, days: 30, first: -5.2, beat: 27, pull: -2.5, pullCame: 66, high: -1.5, highCame: 58, half: -3.8 },
    { what: 'Other results', when: 'First two seasons', n: 1187, days: 60, first: -3.4, beat: 34, pull: -2.1, pullCame: 72, high: -1.0, highCame: 52, half: -2.8 },
    { what: 'Other results', when: 'Latest season', n: 719, days: 30, first: -3.3, beat: 33, pull: -0.9, pullCame: 56, high: -1.7, highCame: 68, half: -2.1 },
  ],
  US: [
    { what: 'Good result, strong first day', when: '2022–2024', n: 952, days: 60, first: 3.2, beat: 53, pull: 1.8, pullCame: 70, high: 1.7, highCame: 74, half: 2.5 },
    { what: 'Good result, strong first day', when: '2025–2026', n: 761, days: 60, first: 0.5, beat: 45, pull: 0.6, pullCame: 73, high: 1.0, highCame: 66, half: 0.6 },
    { what: 'Good result, quiet first day', when: '2022–2024', n: 1408, days: 60, first: 0.6, beat: 49, pull: 0.4, pullCame: 69, high: 0.5, highCame: 59, half: 0.5 },
    { what: 'Good result, quiet first day', when: '2025–2026', n: 1022, days: 60, first: 0.2, beat: 45, pull: 0.9, pullCame: 73, high: 0.2, highCame: 54, half: 0.6 },
    { what: 'Other results', when: '2022–2024', n: 18549, days: 60, first: -0.3, beat: 46, pull: -0.3, pullCame: 71, high: -0.1, highCame: 63, half: -0.3 },
    { what: 'Other results', when: '2025–2026', n: 13610, days: 60, first: -0.6, beat: 43, pull: -0.1, pullCame: 71, high: -0.6, highCame: 60, half: -0.4 },
    { what: 'Guidance raised', when: 'October to December 2026', n: 179, days: 20, first: 4.4, beat: 63, pull: 2.6, pullCame: 72, high: 2.2, highCame: 63, half: null },
  ],
};

/** A share in a downtrend gets the prices but no buy plan: weekly stage 3 or 4, or more than 1% under its 200-day average. Same rule as "Fading" in the
 *  results list (phaseOf). It is a rule of the site, not a finding of the entry test, and the words say so. */
export const trendDown = (st: number | null | undefined, px: number | null | undefined, s200: number | null | undefined): boolean => st === 3 || st === 4 || (px != null && s200 != null && s200 > 0 && px < s200 * 0.99);
export const DOWN_HEAD = 'No entry yet: the trend is still down';
export const DOWN_NOTE = 'The share is in a weekly downtrend or under its 200-day average, so the site waits whatever the news. This is our trend rule; the test of entries did not look at it separately.';

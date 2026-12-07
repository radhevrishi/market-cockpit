// ═══════════════════════════════════════════════════════════════════════════
// zzz1334 — THE OWNER'S EMA EXIT RULE, worked out on daily bars. Pure.
//
// His rule (7 Dec 2026):
//   • Reference line: the 50-day EMA when the stock is SIGNIFICANTLY EXTENDED above its
//     200-day EMA, otherwise the 200-day EMA.
//   • Wait for 3 consecutive daily closes below the reference. The exit level is the lowest
//     low of those 3 candles. Exit when a later candle trades below that level.
//   • Never exit on the first close below. A close back above the reference before the
//     third close resets the count.
//
// "Significantly extended", made objective (EXTENDED_* below): the price is at least
//   4 × its typical daily range above the 200-day EMA, never less than 20% and never more than 50%.
//   Typical daily range = the MEDIAN of the 14-day ATR% over the last 100 sessions (median, so one
//   crash week does not lift the line). A quiet stock (ATR ~3%) is extended at 20%; a stock that
//   moves 6% a day needs 24%; 10% a day needs 40%. The floor stops quiet stocks being called
//   extended after a small rise; the cap keeps the 50-day line in use for very wild names.
//
// Choices the owner's text leaves open (each one stated on the page):
//   • The reference is chosen on the close BEFORE the first close below and is kept for that
//     count, so a stock falling toward its 50-day EMA does not switch line half way through.
//   • "Breaks the level" = a later candle's LOW goes under it (a stop order would fill there;
//     on a gap down, at the open).
//   • An armed level is dropped when the price closes back above the reference line (a failed
//     breakdown), so a months-old level cannot fire in a later, unrelated fall.
//   • After an exit, a new count starts only after a close back above the reference.
//   • Only COMPLETED sessions are used (the caller drops today's unfinished bar).
// ═══════════════════════════════════════════════════════════════════════════

export interface ExitBar { t: number; o: number; h: number; l: number; c: number }

export const EXTENDED_FLOOR_PCT = 20;
export const EXTENDED_ATR_MULT = 4;
export const EXTENDED_CAP_PCT = 50;
export const TYPICAL_RANGE_SESSIONS = 100;
export const EXIT_CONFIRM_CLOSES = 3;
export const WATCH_BAND_PCT = 3;

export type ExitStatus = 'EXIT' | 'ARMED' | 'COUNTING' | 'WATCH' | 'OK' | 'NO_DATA';
export type RefLine = 'EMA50' | 'EMA200';

export interface ExitEvent { date: string; level: number; price: number; ref: RefLine }

export interface ExitRead {
  status: ExitStatus;
  at: string | null;                 // last completed session used
  close: number | null;
  ema50: number | null;
  ema200: number | null;
  atrPct: number | null;             // typical daily range, % (median 14-day ATR% of 100 sessions)
  extPct: number | null;             // close vs EMA200, %
  extThresholdPct: number | null;    // the "significantly extended" line for this stock, %
  extended: boolean | null;
  ref: RefLine | null;               // line in force now (the locked one while counting / armed)
  refValue: number | null;
  refPct: number | null;             // close vs that line, %
  count: number;                     // closes below the line in the current count (0–3)
  countSince: string | null;
  level: number | null;              // exit level (armed) or the low so far (counting)
  levelPct: number | null;           // close vs the level, %
  exit: ExitEvent | null;            // the exit that put the stock in EXIT
  sessionsSinceExit: number | null;
  history: ExitEvent[];              // every exit the rule gave in the bars read (newest last)
  note: string;
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const r2 = (v: number) => Math.round(v * 100) / 100;
const pct = (a: number, b: number) => r2(((a - b) / b) * 100);

function emaLine(c: number[], n: number): (number | null)[] {
  const out: (number | null)[] = new Array(c.length).fill(null);
  if (c.length < n) return out;
  let e = 0;
  for (let i = 0; i < n; i++) e += c[i];
  e /= n; out[n - 1] = e;
  const k = 2 / (n + 1);
  for (let i = n; i < c.length; i++) { e = c[i] * k + e * (1 - k); out[i] = e; }
  return out;
}

function atrPctLine(b: ExitBar[], n = 14): (number | null)[] {
  const out: (number | null)[] = new Array(b.length).fill(null);
  let a: number | null = null, sum = 0;
  for (let i = 0; i < b.length; i++) {
    const tr = i === 0 ? b[i].h - b[i].l : Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    if (i < n) { sum += tr; if (i === n - 1) a = sum / n; }
    else a = ((a as number) * (n - 1) + tr) / n;
    if (a != null && b[i].c > 0) out[i] = (a / b[i].c) * 100;
  }
  return out;
}

export function extendedThreshold(typicalAtrPct: number | null): number {
  const v = typicalAtrPct != null ? EXTENDED_ATR_MULT * typicalAtrPct : 0;
  return Math.min(EXTENDED_CAP_PCT, Math.max(EXTENDED_FLOOR_PCT, v));
}

/** Median of the ATR% values in the TYPICAL_RANGE_SESSIONS bars ending at each bar. */
function typicalLine(atr: (number | null)[]): (number | null)[] {
  return atr.map((_, i) => {
    const w = atr.slice(Math.max(0, i - TYPICAL_RANGE_SESSIONS + 1), i + 1).filter((v): v is number => v != null).sort((a, b) => a - b);
    if (w.length < 20) return null;
    const h = w.length >> 1;
    return w.length % 2 ? w[h] : (w[h - 1] + w[h]) / 2;
  });
}

const EMPTY = (note: string): ExitRead => ({
  status: 'NO_DATA', at: null, close: null, ema50: null, ema200: null, atrPct: null, extPct: null, extThresholdPct: null,
  extended: null, ref: null, refValue: null, refPct: null, count: 0, countSince: null, level: null, levelPct: null,
  exit: null, sessionsSinceExit: null, history: [], note,
});

/** Run the rule over completed daily bars (oldest first). */
export function exitRule(barsIn: ExitBar[]): ExitRead {
  const b = barsIn.filter((x) => [x.o, x.h, x.l, x.c].every((v) => Number.isFinite(v) && v > 0));
  if (b.length < 210) return EMPTY(`Needs 210 daily bars for the 200-day EMA, has ${b.length}.`);
  const c = b.map((x) => x.c);
  const e50 = emaLine(c, 50), e200 = emaLine(c, 200), atr = typicalLine(atrPctLine(b));

  type S = { mode: 'free' | 'count' | 'armed' | 'out'; ref: RefLine; count: number; low: number; since: number; exitIdx: number };
  const s: S = { mode: 'free', ref: 'EMA200', count: 0, low: Infinity, since: -1, exitIdx: -1 };
  const history: ExitEvent[] = [];
  const refAt = (r: RefLine, i: number) => (r === 'EMA50' ? e50[i] : e200[i]);
  const extendedAt = (i: number) => {
    const m = e200[i]; if (m == null) return false;
    return pct(c[i], m) >= extendedThreshold(atr[i]);
  };

  for (let i = 200; i < b.length; i++) {
    const bar = b[i];
    if (s.mode === 'armed') {
      if (bar.l < s.low) {                                   // a later candle broke the level → exit
        const price = r2(Math.min(bar.o, s.low));
        history.push({ date: day(bar.t), level: r2(s.low), price, ref: s.ref });
        s.mode = 'out'; s.exitIdx = i;
        continue;
      }
      const m = refAt(s.ref, i);
      if (m != null && bar.c >= m) { s.mode = 'free'; s.count = 0; s.low = Infinity; }   // failed breakdown → level dropped
      continue;
    }
    if (s.mode === 'out') {
      const m = refAt(s.ref, i);
      if (m != null && bar.c >= m) { s.mode = 'free'; s.count = 0; s.low = Infinity; }   // recovered → rule live again
      continue;
    }
    if (s.mode === 'count') {
      const m = refAt(s.ref, i);
      if (m == null || bar.c >= m) { s.mode = 'free'; s.count = 0; s.low = Infinity; continue; }   // closed back above → reset
      s.count++; s.low = Math.min(s.low, bar.l);
      if (s.count >= EXIT_CONFIRM_CLOSES) s.mode = 'armed';
      continue;
    }
    // free: the line is chosen on the previous close, then kept for the whole count
    const ref: RefLine = extendedAt(i - 1) ? 'EMA50' : 'EMA200';
    const m = refAt(ref, i);
    if (m != null && bar.c < m) { s.mode = 'count'; s.ref = ref; s.count = 1; s.low = bar.l; s.since = i; }
    else s.ref = ref;
  }

  const n = b.length - 1, close = c[n];
  const m50 = e50[n] as number, m200 = e200[n] as number, a = atr[n];
  const thr = extendedThreshold(a), ext = pct(close, m200), isExt = ext >= thr;
  const ref: RefLine = s.mode === 'free' ? (isExt ? 'EMA50' : 'EMA200') : s.ref;
  const refValue = ref === 'EMA50' ? m50 : m200;
  const refPct = pct(close, refValue);
  const lineName = ref === 'EMA50' ? '50-day EMA' : '200-day EMA';
  const base = {
    at: day(b[n].t), close: r2(close), ema50: r2(m50), ema200: r2(m200), atrPct: a != null ? r2(a) : null,
    extPct: ext, extThresholdPct: r2(thr), extended: isExt, ref, refValue: r2(refValue), refPct, history,
  };

  if (s.mode === 'out') {
    const ev = history[history.length - 1];
    return { ...base, status: 'EXIT', count: 0, countSince: null, level: ev.level, levelPct: pct(close, ev.level), exit: ev,
      sessionsSinceExit: n - s.exitIdx,
      note: `Exit signal on ${ev.date}: the low went under ${ev.level} after 3 closes below the ${lineName}. Still below the line since.` };
  }
  if (s.mode === 'armed') {
    return { ...base, status: 'ARMED', count: EXIT_CONFIRM_CLOSES, countSince: day(b[s.since].t), level: r2(s.low), levelPct: pct(close, s.low),
      exit: null, sessionsSinceExit: null,
      note: `3 closes below the ${lineName} since ${day(b[s.since].t)}. Exit if a later candle trades under ${r2(s.low)}.` };
  }
  if (s.mode === 'count') {
    return { ...base, status: 'COUNTING', count: s.count, countSince: day(b[s.since].t), level: r2(s.low), levelPct: pct(close, s.low),
      exit: null, sessionsSinceExit: null,
      note: `${s.count} of 3 closes below the ${lineName}. A close back above ${r2(refValue)} resets the count.` };
  }
  const near = refPct < WATCH_BAND_PCT;
  return { ...base, status: near ? 'WATCH' : 'OK', count: 0, countSince: null, level: null, levelPct: null, exit: null, sessionsSinceExit: null,
    note: near ? `Within ${WATCH_BAND_PCT}% of the ${lineName} (${r2(refValue)}). The count starts on a close below it.`
      : `${refPct}% above the ${lineName}. No count running.` };
}

export const EXIT_STATUS_META: Record<ExitStatus, { label: string; color: string; rank: number; help: string }> = {
  EXIT: { label: 'EXIT', color: '#DC2626', rank: 0, help: 'The rule has given an exit and the price has not closed back above the line.' },
  ARMED: { label: 'ARMED', color: '#EA580C', rank: 1, help: '3 closes below the line are done. Exit on a trade under the level.' },
  COUNTING: { label: 'COUNTING', color: '#D97706', rank: 2, help: '1 or 2 closes below the line. Not an exit yet.' },
  WATCH: { label: 'WATCH', color: '#2563EB', rank: 3, help: 'Above the line, but within 3%.' },
  OK: { label: 'OK', color: '#16A34A', rank: 4, help: 'Comfortably above the line.' },
  NO_DATA: { label: 'NO DATA', color: '#6B7280', rank: 5, help: 'Not enough daily history.' },
};

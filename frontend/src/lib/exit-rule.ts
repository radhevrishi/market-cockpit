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
//   • zzz1334c — the line is re-decided EVERY day from the previous close. A stock that is no
//     longer far above watches the 200-day EMA: a 50-EMA count or armed level in progress is dropped.
//   • zzz1334b (owner, 7 Dec): a later candle's LOW under the level is a WARNING (touched);
//     the SELL is a later DAILY CLOSE under the level, at that close.
//   • An armed level is dropped when the price closes back above the reference line (a failed
//     breakdown), so a months-old level cannot fire in a later, unrelated fall.
//   • After a sell, a new count starts only after a close back above the line in force that day.
//   • Only COMPLETED sessions are used (the caller drops today's unfinished bar).
//   • zzz1334b — a new listing (55–209 sessions) has no 200-day EMA yet: it watches the 50-day EMA,
//     said on the row. Under 55 sessions = not enough history.
// ═══════════════════════════════════════════════════════════════════════════

export interface ExitBar { t: number; o: number; h: number; l: number; c: number }

export const EXTENDED_FLOOR_PCT = 20;
export const EXTENDED_ATR_MULT = 4;
export const EXTENDED_CAP_PCT = 50;
export const TYPICAL_RANGE_SESSIONS = 100;
export const EXIT_CONFIRM_CLOSES = 3;
export const WATCH_BAND_PCT = 3;
export const YOUNG_MIN_BARS = 55;

export type ExitStatus = 'EXIT' | 'TOUCHED' | 'ARMED' | 'COUNTING' | 'WATCH' | 'OK' | 'NO_DATA';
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
  touchedAt?: string;                // zzz1334b — the low went under the armed level, close held above
  young?: boolean;                   // zzz1334b — new listing: 50-day EMA only
  sessions?: number;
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

/** Median of the ATR% values in the TYPICAL_RANGE_SESSIONS bars ending at each bar.
 *  zzz1373: one sorted window slid along the bars (was a slice + filter + sort per bar, ~0.1 s per company on the server). */
function typicalLine(atr: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = new Array(atr.length).fill(null);
  const w: number[] = [];
  const at = (v: number) => { let lo = 0, hi = w.length; while (lo < hi) { const m = (lo + hi) >> 1; if (w[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (let i = 0; i < atr.length; i++) {
    const v = atr[i]; if (v != null) w.splice(at(v), 0, v);
    const o = i - TYPICAL_RANGE_SESSIONS; if (o >= 0) { const x = atr[o]; if (x != null) w.splice(at(x), 1); }
    if (w.length < 20) continue;
    const h = w.length >> 1;
    out[i] = w.length % 2 ? w[h] : (w[h - 1] + w[h]) / 2;
  }
  return out;
}

const EMPTY = (note: string): ExitRead => ({
  status: 'NO_DATA', at: null, close: null, ema50: null, ema200: null, atrPct: null, extPct: null, extThresholdPct: null,
  extended: null, ref: null, refValue: null, refPct: null, count: 0, countSince: null, level: null, levelPct: null,
  exit: null, sessionsSinceExit: null, history: [], note,
});

/** Run the rule over completed daily bars (oldest first). */
export function exitRule(barsIn: ExitBar[]): ExitRead {
  const b = barsIn.filter((x) => [x.o, x.h, x.l, x.c].every((v) => Number.isFinite(v) && v > 0));
  if (b.length < YOUNG_MIN_BARS) return EMPTY(`Listed ${b.length} sessions ago — needs ${YOUNG_MIN_BARS} for the 50-day EMA.`);
  const young = b.length < 210;
  const c = b.map((x) => x.c);
  const e50 = emaLine(c, 50), e200 = emaLine(c, 200), atr = typicalLine(atrPctLine(b));

  type S = { mode: 'free' | 'count' | 'armed' | 'out'; ref: RefLine; count: number; low: number; since: number; exitIdx: number; touch: number };
  const s: S = { mode: 'free', ref: 'EMA200', count: 0, low: Infinity, since: -1, exitIdx: -1, touch: -1 };
  const history: ExitEvent[] = [];
  const refAt = (r: RefLine, i: number) => (r === 'EMA50' ? e50[i] : e200[i]);
  const extendedAt = (i: number) => {
    if (young) return true;                                   // new listing: the 50-day EMA is the only line
    const m = e200[i]; if (m == null) return false;
    return pct(c[i], m) >= extendedThreshold(atr[i]);
  };

  // zzz1334c (owner, 7 Dec): the line is decided EVERY day from the previous close's distance to the 200-day EMA.
  // When a stock stops being far above, the 50-day EMA no longer applies: any 50-EMA count or armed level is dropped
  // and the 200-day EMA takes over (IOLCP: far above on 19 Nov, only +22% on 20 Nov, +12% now — not a sell).
  const reset = () => { s.mode = 'free'; s.count = 0; s.low = Infinity; s.touch = -1; };
  const start = young ? 50 : 200;
  for (let i = start; i < b.length; i++) {
    const bar = b[i];
    const line: RefLine = extendedAt(i - 1) ? 'EMA50' : 'EMA200';
    if (s.mode !== 'free' && s.mode !== 'out' && line !== s.ref) reset();   // line changed under a count / armed level
    const m = refAt(line, i);
    if (s.mode === 'armed') {
      if (bar.c < s.low) {                                   // a later CLOSE under the level → sell at that close
        history.push({ date: day(bar.t), level: r2(s.low), price: r2(bar.c), ref: s.ref });
        s.mode = 'out'; s.exitIdx = i;
        continue;
      }
      if (bar.l < s.low) s.touch = i;                        // low under the level, close above → warning only
      if (m != null && bar.c >= m) reset();                  // closed back above the line → level dropped
      continue;
    }
    if (s.mode === 'out') {
      if (m != null && bar.c >= m) reset();                  // above today's line again → rule live again
      else { s.ref = line; continue; }
    }
    if (s.mode === 'count') {
      if (m == null || bar.c >= m) { reset(); continue; }    // closed back above → reset
      s.count++; s.low = Math.min(s.low, bar.l);
      if (s.count >= EXIT_CONFIRM_CLOSES) { s.mode = 'armed'; s.touch = -1; }
      continue;
    }
    s.ref = line;
    if (m != null && bar.c < m) { s.mode = 'count'; s.count = 1; s.low = bar.l; s.since = i; }
  }

  const n = b.length - 1, close = c[n];
  const m50 = e50[n] as number, m200 = e200[n], a = atr[n];
  const thr = extendedThreshold(a), ext = m200 != null ? pct(close, m200) : null, isExt = young || (ext != null && ext >= thr);
  const ref: RefLine = s.mode === 'free' ? (isExt ? 'EMA50' : 'EMA200') : s.ref;
  const refValue = ref === 'EMA50' ? m50 : (m200 as number);
  const refPct = pct(close, refValue);
  const lineName = ref === 'EMA50' ? '50-day EMA' : '200-day EMA';
  const base = {
    at: day(b[n].t), close: r2(close), ema50: r2(m50), ema200: m200 != null ? r2(m200) : null, atrPct: a != null ? r2(a) : null,
    extPct: ext, extThresholdPct: young ? null : r2(thr), extended: young ? null : isExt, ref, refValue: r2(refValue), refPct, history,
    young, sessions: b.length,
  };
  const pre = young ? `New listing (${b.length} sessions, no 200-day EMA yet) — watching the 50-day EMA. ` : '';

  if (s.mode === 'out') {
    const ev = history[history.length - 1];
    return { ...base, status: 'EXIT', count: 0, countSince: null, level: ev.level, levelPct: pct(close, ev.level), exit: ev,
      sessionsSinceExit: n - s.exitIdx,
      note: pre + `Sell signal on ${ev.date}: closed at ${ev.price}, under the exit level ${ev.level} (set by 3 closes below the ${lineName}). Not back above the line since.` };
  }
  if (s.mode === 'armed') {
    if (s.touch >= 0) return { ...base, status: 'TOUCHED', count: EXIT_CONFIRM_CLOSES, countSince: day(b[s.since].t), level: r2(s.low), levelPct: pct(close, s.low),
      exit: null, sessionsSinceExit: null, touchedAt: day(b[s.touch].t),
      note: pre + `Warning: the low went under ${r2(s.low)} on ${day(b[s.touch].t)} but it closed above. Sell on a daily close under ${r2(s.low)}.` };
    return { ...base, status: 'ARMED', count: EXIT_CONFIRM_CLOSES, countSince: day(b[s.since].t), level: r2(s.low), levelPct: pct(close, s.low),
      exit: null, sessionsSinceExit: null,
      note: pre + `3 closes below the ${lineName} since ${day(b[s.since].t)}. Sell on a daily close under ${r2(s.low)}; a dip under it is a warning.` };
  }
  if (s.mode === 'count') {
    return { ...base, status: 'COUNTING', count: s.count, countSince: day(b[s.since].t), level: r2(s.low), levelPct: pct(close, s.low),
      exit: null, sessionsSinceExit: null,
      note: pre + `${s.count} of 3 closes below the ${lineName}. A close back above ${r2(refValue)} resets the count.` };
  }
  const near = refPct < WATCH_BAND_PCT;
  return { ...base, status: near ? 'WATCH' : 'OK', count: 0, countSince: null, level: null, levelPct: null, exit: null, sessionsSinceExit: null,
    note: pre + (near ? `Within ${WATCH_BAND_PCT}% of the ${lineName} (${r2(refValue)}). The count starts on a close below it.`
      : `${refPct}% above the ${lineName}. No count running.`) };
}

export const EXIT_STATUS_META: Record<ExitStatus, { label: string; color: string; rank: number; help: string }> = {
  EXIT: { label: 'SELL', color: '#DC2626', rank: 0, help: 'Closed under the exit level. Not back above the line since.' },
  TOUCHED: { label: 'WARNING', color: '#E11D48', rank: 1, help: 'Dipped under the exit level but closed above. Sell on a close under it.' },
  ARMED: { label: 'ARMED', color: '#EA580C', rank: 2, help: '3 closes below the line done. Exit level set.' },
  COUNTING: { label: 'COUNTING', color: '#D97706', rank: 3, help: '1 or 2 closes below the line. Not an exit yet.' },
  WATCH: { label: 'WATCH', color: '#2563EB', rank: 4, help: 'Above the line, but within 3%.' },
  OK: { label: 'OK', color: '#16A34A', rank: 5, help: 'Comfortably above the line.' },
  NO_DATA: { label: 'NO DATA', color: '#6B7280', rank: 6, help: 'Not enough daily history.' },
};

/** zzz1334c — Indian prices from Yahoo are sometimes NOT adjusted for a demerger / split (HEGAM: closed ₹728 on 4 Sep 2026,
 *  opened ₹260 on 7 Sep — every EMA was then wrong, 200-EMA ₹438 vs TradingView ₹236). Indian stocks cannot move 30% in a
 *  session (circuit limits are 20% or less), so an overnight jump of 30%+ is a corporate action: earlier bars are scaled by
 *  open ÷ previous close. India only — US stocks can genuinely gap that much. Returns the bars and the dates adjusted. */
export const CORP_ACTION_GAP = 0.30;
export function adjustIndiaGaps<T extends { t: number; o: number; h: number; l: number; c: number }>(bars: T[]): { bars: T[]; adjusted: string[] } {
  const out = bars.map((b) => ({ ...b }));
  const adjusted: string[] = [];
  for (let i = out.length - 1; i > 0; i--) {
    const prev = out[i - 1].c, open = out[i].o;
    if (!(prev > 0) || !(open > 0)) continue;
    const r = open / prev;
    if (Math.abs(r - 1) < CORP_ACTION_GAP) continue;
    for (let j = 0; j < i; j++) { out[j].o *= r; out[j].h *= r; out[j].l *= r; out[j].c *= r; }
    adjusted.push(day(out[i].t));
  }
  return { bars: out, adjusted: adjusted.reverse() };
}

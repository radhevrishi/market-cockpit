// zzz1424 — the daily feed and the automatic lists. Pure: today's rows, the previous sessions' stored states, and rules.
// Every signal says what happened with its figures. None of them is a buy or sell signal.
import { BREADTH_DROP, FRESH_MAX, NEW_RS, SCORE_BANDS, TIGHT, type Mkt } from './config';
import { above50Before, quadShown, type Member } from './groups';
import { isNum } from './score';
import type { GroupRow, Quad, Signal, SmartList, StockRow } from './types';

/** What is kept of a session, for the next sessions to compare with. */
export interface DayState {
  d: string;
  /** group id → [quadrant, % above 50-day] */
  g: Record<string, [Quad | null, number | null]>;
  /** ticker → [score, RS rank] */
  s: Record<string, [number | null, number | null]>;
}
export function stateOf(d: string, stocks: readonly StockRow[], groups: readonly GroupRow[]): DayState {
  return {
    d,
    g: Object.fromEntries(groups.map((g) => [g.id, [quadShown(g), g.a50]])),
    s: Object.fromEntries(stocks.filter((x) => x.s != null || x.rs != null).map((x) => [x.t, [x.s, x.rs]])),
  };
}

const PER_KIND = 12;
const UP: Partial<Record<Quad, Quad>> = { Lagging: 'Improving', Improving: 'Leading' };
const STRENGTH: Record<Quad, number> = { Leading: 3, Improving: 2, Weakening: 1, Lagging: 0 };
export const isUp = (from: Quad, to: Quad) => UP[from] === to || (from === 'Lagging' && to === 'Leading') || (from === 'Weakening' && to === 'Leading');
const sgn = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
/** Uptrend, near enough to its high, nothing suspicious: what every list asks for. */
const sound = (x: StockRow) => x.st === 2 && x.h !== 0 && (x.v50 ?? -1) > 0 && !x.fl.length;

/** The base is tight before the breakout, the volume is there, the close is firm, and delivery did not fall (India). */
export function tightBreakout(x: Member, m: Mkt): string | null {
  const { row: r, s } = x;
  if (s.fl.length || !isNum(s.ct) || s.ct < TIGHT.score || s.st === 4) return null;
  if (!isNum(r.vboD) || r.vboD > 0 || !isNum(r.vboX) || r.vboX < 1.5) return null;
  if (isNum(r.dcr) && r.dcr < 50) return null;
  if (m === 'IN' && isNum(s.dc) && s.dc < 0) return null;
  const dl = m === 'IN' ? (isNum(s.dl) ? `, delivery ${Math.round(s.dl)}% (10-day average${isNum(s.dc) ? `, ${sgn(s.dc)} points` : ''})` : ', delivery not known') : '';
  return `broke out on ${r.vboX.toFixed(1)}× normal volume from a base scored ${s.ct}/100${dl}`;
}

export interface SignalInput { m: Mkt; members: readonly Member[]; groups: readonly GroupRow[]; prev: DayState | null; week: DayState | null }
export function buildSignals({ m, members, groups, prev, week }: SignalInput): { sig: Signal[]; more: Partial<Record<Signal['kind'], number>> } {
  const all: Array<Signal & { w: number }> = [];
  for (const g of groups) {
    const now = quadShown(g);
    if (!now || g.n < 3) continue;
    // Yesterday's stored quadrant when there is one; otherwise the board's own reading of a week ago (themes only).
    const stored = prev?.g[g.id]?.[0] ?? null, from = stored ?? g.board?.from ?? null, since = stored ? 'since the session before' : 'since last week';
    // Industry groups are many and small: they are reported only when at least 8 companies move together.
    if (from && from !== now && (g.kind === 'theme' || g.n >= 8)) {
      const up = STRENGTH[now] > STRENGTH[from];
      all.push({ kind: up ? 'ROTATION_UP' : 'ROTATION_DOWN', tone: up ? 'good' : 'bad', ref: g.id, name: g.name, mc: null, w: (g.kind === 'theme' ? 1000 : 0) + g.n,
        text: `${from} → ${now} ${since}${g.st2 != null ? `; ${g.st2}% of its ${g.n} stocks in Stage 2` : ''}${g.x3 != null ? `, middle stock ${sgn(g.x3)} points against the index in 3 months` : ''}` });
    }
    const was = week?.g[g.id]?.[1] ?? g.a50p, span = week?.g[g.id]?.[1] != null ? 'five sessions' : 'one session';
    if (now === 'Leading' && g.n >= 5 && g.a50 != null && was != null && was - g.a50 >= BREADTH_DROP)
      all.push({ kind: 'LEAD_BREADTH', tone: 'bad', ref: g.id, name: g.name, mc: null, w: was - g.a50, text: `still Leading, but the share of its stocks above the 50-day line fell from ${was}% to ${g.a50}% in ${span}` });
  }
  for (const x of members) {
    const s = x.s, base = { ref: s.t, name: s.n, mc: s.mc };
    const rsBefore = prev?.s[s.t]?.[1] ?? s.rs1;
    if (s.rs != null && s.rs >= NEW_RS && rsBefore != null && rsBefore < NEW_RS && s.st === 2 && !s.fl.length)
      all.push({ ...base, kind: 'NEW_RS', tone: 'good', w: s.s ?? 0, text: `entered the top 5% by relative strength (rank ${rsBefore} → ${s.rs})${s.x3 != null ? `, ${sgn(s.x3)} points against the index in 3 months` : ''}` });
    const br = tightBreakout(x, m);
    if (br) all.push({ ...base, kind: 'TIGHT_BREAKOUT', tone: 'good', w: s.s ?? 0, text: br });
    const led = (prev?.s[s.t]?.[0] ?? 0) >= SCORE_BANDS.strong || (s.rs1 ?? 0) >= 90;
    if (led && s.v50 != null && s.v50 < 0 && above50Before(x.row) === true)
      all.push({ ...base, kind: 'LEADER_BREAK', tone: 'bad', w: Math.log10(Math.max(1, s.mc)) * 10 + (s.rs1 ?? 0), text: `a leader closed below its 50-day line (${sgn(s.v50)}%)${s.v200 != null ? `, ${s.v200 > 0 ? 'still above' : 'also below'} its 200-day` : ''}` });
  }
  const sig: Signal[] = [], more: Partial<Record<Signal['kind'], number>> = {};
  for (const k of ['ROTATION_UP', 'NEW_RS', 'TIGHT_BREAKOUT', 'ROTATION_DOWN', 'LEAD_BREADTH', 'LEADER_BREAK'] as const) {
    const of = all.filter((x) => x.kind === k).sort((a, b) => b.w - a.w || a.ref.localeCompare(b.ref));
    sig.push(...of.slice(0, PER_KIND).map(({ w: _w, ...x }) => x));
    if (of.length > PER_KIND) more[k] = of.length - PER_KIND;
  }
  return { sig, more };
}

export function smartLists(members: readonly Member[], groups: readonly GroupRow[], sig: readonly Signal[], m: Mkt): SmartList[] {
  const fresh = new Set(groups.filter((g) => {
    const q = quadShown(g), from = g.board?.from ?? null;
    return g.n >= 3 && (q === 'Improving' || (q === 'Leading' && !!from && isUp(from, q)));
  }).map((g) => g.id));
  const by = (f: (x: Member) => boolean) => members.filter(f).map((x) => x.s).sort((a, b) => (b.s ?? 0) - (a.s ?? 0) || a.t.localeCompare(b.t)).map((s) => s.t);
  const newRs = new Set(sig.filter((x) => x.kind === 'NEW_RS').map((x) => x.ref));
  return [
    { id: 'fresh', name: 'Fresh Rotation Leaders', rule: `Theme or industry now Improving, or just turned Leading; score ${SCORE_BANDS.strong}+; healthy Stage 2; above the 50-day line; within ${TIGHT.offHigh}% of the 52-week high. The ${FRESH_MAX} strongest.`,
      t: by(({ s }) => sound(s) && (s.s ?? 0) >= SCORE_BANDS.strong && (s.dd ?? 99) <= TIGHT.offHigh && [s.th, s.ind, ...(s.also || [])].some((id) => !!id && fresh.has(id))).slice(0, FRESH_MAX) },
    { id: 'tight', name: 'Tight Base Leaders', rule: `Base score ${TIGHT.score}+ with a last pullback of ${TIGHT.lastPullback}% or less; not broken out yet; RS rank 70+; healthy Stage 2; within ${TIGHT.offHigh}% of the high.`,
      t: by(({ row, s }) => sound(s) && (s.ct ?? 0) >= TIGHT.score && (s.ctl ?? 99) <= TIGHT.lastPullback && s.bo == null && !(isNum(row.vboD) && row.vboD <= 5) && (s.rs ?? 0) >= 70 && (s.dd ?? 99) <= TIGHT.offHigh) },
    { id: 'newrs', name: 'New Strength', rule: 'Entered the top 5% of the market by relative strength; Stage 2.', t: by(({ s }) => newRs.has(s.t)) },
    { id: 'market', name: 'Market-wide Leaders', rule: `Score ${SCORE_BANDS.leader}+ in any group; healthy Stage 2; above the 50-day line${m === 'IN' ? '; not locked at a circuit limit' : ''}.`, t: by(({ s }) => sound(s) && (s.s ?? 0) >= SCORE_BANDS.leader) },
  ];
}

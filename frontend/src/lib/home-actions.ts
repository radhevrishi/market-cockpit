// zzz1407 — HOME ACTIONS (pure): what needs the owner, in order, with the money at stake.
// Before: the count mixed a sell signal of today with ones from May (EUREKAFORB 20 May, EUROPRATIK 25 Aug), in no order of
// money, and a failed read was silently "nothing urgent". Now:
//   • a sell signal is NEW for 3 sessions, then "open — not acted on", with what waiting has cost since the signal close;
//   • order = kind first (new sell, results due, new result, open sell, warning), then euros at stake;
//   • `allClear` is only true when every source was read (see `gate`).
export type ActKind = 'SELL_NEW' | 'DUE' | 'RESULT' | 'SELL_OPEN' | 'WARN' | /** the reason for owning it broke (lib/thesis-check) */ 'REASON';
export const NEW_SELL_SESSIONS = 3;
const RANK: Record<ActKind, number> = { SELL_NEW: 0, REASON: 1, DUE: 2, RESULT: 3, WARN: 4, SELL_OPEN: 5 };

export function sellKind(status: string, sessionsSince: number | null | undefined): ActKind | null {
  if (status === 'EXIT') return sessionsSince != null && sessionsSince > NEW_SELL_SESSIONS ? 'SELL_OPEN' : 'SELL_NEW';
  return status === 'TOUCHED' || status === 'COUNTING' ? 'WARN' : null;
}
/** Money made (+) or lost (−) by still holding since the signal's close. */
export function costOfWaiting(qty: number, signalPrice: number | null | undefined, px: number | null | undefined): { amount: number; pct: number } | null {
  if (!(qty > 0) || !(Number(signalPrice) > 0) || !(Number(px) > 0)) return null;
  return { amount: (px! - signalPrice!) * qty, pct: (px! / signalPrice! - 1) * 100 };
}
export function orderActions<T extends { act: ActKind; eur: number | null }>(xs: T[]): T[] {
  return [...xs].sort((a, b) => RANK[a.act] - RANK[b.act] || (b.eur ?? 0) - (a.eur ?? 0));
}
/** Needs the owner today = everything except signals already standing for days. */
export const isToday = (a: { act: ActKind }) => a.act !== 'SELL_OPEN';

export interface Gate { source: string; ok: boolean; detail: string }
/** Which sources could not be read (fully). An "all clear" may only be said when this is empty. */
export function gateProblems(gs: Gate[]): Gate[] { return gs.filter((g) => !g.ok); }

/** Regime + breadth together: an index near its high with under half its stocks above their 200-day line is a narrow market. */
export function breadthNote(kind: string | null | undefined, above200: number | null | undefined): string | null {
  if (above200 == null || !Number.isFinite(above200)) return null;
  if ((kind === 'BULL' || kind === 'RECOVERY') && above200 < 50) return `Narrow: the index is strong but only ${Math.round(above200)}% of stocks are above their 200-day line — be selective, not full size everywhere.`;
  if ((kind === 'BEAR' || kind === 'CORRECTION') && above200 >= 55) return `Broader than the index: ${Math.round(above200)}% of stocks are still above their 200-day line.`;
  return null;
}

// ── since the last visit ──
export interface Snap { at: string; valueEur: number | null; status: Record<string, string>; regime: Record<string, string> }
export interface Change { key: string; text: string; tone: 'bad' | 'good' | 'info' }
const WORD: Record<string, string> = { EXIT: 'SELL signal', TOUCHED: 'sell warning', ARMED: 'sell level set', COUNTING: 'closing below its line', WATCH: 'near its line', OK: 'fine' };
const REG: Record<string, number> = { BEAR: 0, CORRECTION: 1, PULLBACK: 2, RECOVERY: 2, BULL: 3 };
const SEV: Record<string, number> = { OK: 0, WATCH: 1, COUNTING: 2, ARMED: 3, TOUCHED: 4, EXIT: 5 };
export function diffSnap(a: Snap | null, b: Snap): Change[] {
  if (!a) return [];
  const out: Change[] = [];
  for (const m of Object.keys(b.regime)) if (a.regime[m] && a.regime[m] !== b.regime[m]) out.push({ key: `r-${m}`, text: `${m === 'IN' ? 'India' : 'USA'} market: ${a.regime[m]} → ${b.regime[m]}`, tone: (REG[b.regime[m]] ?? 0) < (REG[a.regime[m]] ?? 0) ? 'bad' : 'good' });
  const moves: Array<Change & { d: number }> = [];
  for (const [k, s] of Object.entries(b.status)) {
    const p = a.status[k]; const sym = k.replace(/^(IN|US):/, '');
    if (!p) { moves.push({ key: `n-${k}`, text: `${sym}: new holding`, tone: 'info', d: 0.5 }); continue; }
    if (p === s || SEV[p] == null || SEV[s] == null) continue;
    if (Math.max(SEV[p], SEV[s]) < 3) continue;   // small wobbles near the line are noise
    const d = SEV[s] - SEV[p];
    moves.push({ key: `s-${k}`, text: `${sym}: ${WORD[p]} → ${WORD[s]}`, tone: d > 0 ? 'bad' : 'good', d: Math.abs(d) + (s === 'EXIT' ? 5 : 0) });
  }
  for (const k of Object.keys(a.status)) if (!(k in b.status)) moves.push({ key: `g-${k}`, text: `${k.replace(/^(IN|US):/, '')}: no longer in the book`, tone: 'info', d: 0.4 });
  moves.sort((x, y) => y.d - x.d);
  return [...out, ...moves.map(({ d: _d, ...x }) => x)];
}

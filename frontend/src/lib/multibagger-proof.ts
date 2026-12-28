// zzz1473 / zzz1480 — what happened after each Multibagger grade, USA and India, failed companies included (data/multibagger-proof.json).
// Made offline by scripts/multibagger-proof; nothing is worked out on the server. This file only turns the figures into words.
export interface MpStat { n: number; co: number; bk: number; half: number; dbl: number; x3: number; x5: number; med: number; ex: number; beat: number; yrs: [number, number]; lo?: number; hi?: number }
export type MpBlock = Record<string, MpStat | null>;
type Years = '1' | '3' | '5';
/** How often B and better lost half or more against D, in %, and the likely range of the difference in points. */
export interface MpLoss { good: number; d: number; lo: number; hi: number }
/** India: the grades of a random sample (accounts from screener.in's public pages, cut to what was known on each date). */
export interface MpInGrades { from: string; to: string; cases: number; companies: number; left: number; agree: { same: number; near: number; n: number }; h: Record<Years, { grades: MpBlock; listed: MpBlock; danger: MpBlock; loss: MpLoss }> }
/** India: every company with a price on the exchange (from the exchange's own daily files), and the graded sample. */
export interface MpIn { g?: MpInGrades; from: number; to: number; companies: number; left: number; days: number; h: Record<'1' | '3' | '5', Record<'all' | 'listed', { n: number; med: number; half: number; dbl: number; x3: number; gone: number }>> }
export interface MpFile {
  in?: MpIn;
  at: string;
  us: { from: string; to: string; cases: number; companies: number; listed: number; bankrupt: number; h: Record<'1' | '3' | '5', { grades: MpBlock; listed: MpBlock; danger: MpBlock }>; top3: MpBlock; low3: MpBlock };
}
export type MpState = 'BETTER' | 'WORSE' | 'NONE' | 'FEW';
/** Better or worse only when the whole likely range is on one side of zero. */
export const stateOf = (s: MpStat | null | undefined): MpState => (!s || s.n < 100 || s.lo == null || s.hi == null ? 'FEW' : s.lo > 0 ? 'BETTER' : s.hi < 0 ? 'WORSE' : 'NONE');
export const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
export const STATE_WORD: Record<MpState, string> = { BETTER: 'Better', WORSE: 'Worse', NONE: 'No proof', FEW: 'Too few' };
/** B and better against D: large losses. */
export const lossLine = (l: MpLoss) => `B and better lost half or more in ${l.good.toFixed(0)}% of cases, D in ${l.d.toFixed(0)}%. ${l.hi < 0 ? 'That difference is proven.' : 'That difference is not proven.'}`;
/** The line under the grade buttons. */
export function headline(f: MpFile, market: 'IN' | 'US' = 'US'): string {
  const ind = market === 'IN' ? f.in?.g?.h['3'] : undefined, g = (ind ?? f.us.h['3']).grades;
  const good = [['A+ / A', g.A], ['B+', g['B+']], ['B', g.B]] as const, yes = good.filter(([, s]) => stateOf(s) === 'BETTER').map(([n]) => n), no = good.filter(([, s]) => stateOf(s) !== 'BETTER').map(([n]) => n);
  if (ind && !yes.length && stateOf(g.D) !== 'WORSE') return `After three years no India grade proved better or worse results.${ind.loss.hi < 0 ? ` But B and better halved in value less often than D (${ind.loss.good.toFixed(0)}% against ${ind.loss.d.toFixed(0)}%).` : ''}`;
  return `${stateOf(g.D) === 'WORSE' ? 'Grade D is a useful warning' : 'Grade D is not a proven warning'}. ${yes.length ? `${yes.join(' and ')} did better than the middle company${no.length ? `, ${no.join(' and ')} did not prove it` : ''}` : 'No good grade proved it beats the middle company'}.`;
}
/** Did a good grade hold clearly more companies that tripled? */
export function winners(b: MpBlock): string {
  const all = b.all, best = ['A', 'B+', 'B'].map((k) => b[k]).filter((s): s is MpStat => !!s).sort((x, y) => y.x3 - x.x3)[0];
  if (!all || !best) return '';
  return best.x3 >= all.x3 * 1.5
    ? `The good grades held more companies that tripled (up to ${best.x3.toFixed(1)}%, all companies ${all.x3.toFixed(1)}%).`
    : `No good grade held clearly more companies that tripled (at most ${best.x3.toFixed(1)}%, all companies ${all.x3.toFixed(1)}%). ${stateOf(b.D) === 'WORSE' ? 'The grade helps to avoid losers. It does not find multibaggers.' : 'The grade does not find multibaggers.'}`;
}

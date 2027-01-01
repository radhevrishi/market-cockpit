// zzz1429 — Guidance board: the one score, part by part. Every part says why it got its points and where the figure is from.
// A part nobody can know yet gets a little under half its points and widens the band; it is never guessed. Pure.
import { EVENT_PARTS, HALF_LIFE_DAYS, PRIOR_STRENGTH, SIZE_TAU, UNKNOWN, WEIGHT } from './config';
import { familyOf, isNum, mid, r1 } from './normalise';
import type { BeatCheck, GbBeat, GbChange, GbCred, GbEst, GbPart, GbPartKey, GbRecord, GbScore } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sg = (v: number, u = '%') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(r1(v))}${u}`;

/** The change that counts: the largest profit-or-sales change in the direction of the statement; profit is preferred when both moved. */
export function headIndex(ch: readonly GbChange[], up: boolean): number {
  let best = 0, bv = -1;
  ch.forEach((c, i) => {
    if (c.review || !isNum(c.e) || (up ? c.e <= 0 : c.e >= 0)) return;
    const v = 1 - Math.exp(-Math.abs(c.e) / SIZE_TAU[familyOf(c.m) ?? 'profit']);
    if (v > bv) { bv = v; best = i; }
  });
  if (bv<0) {
    const i=ch.findIndex(c=>!c.review&&c.b&&isNum(c.d)&&(up?c.d>0:c.d<0));
    if(i>=0)return i;
  }
  return best;
}
/** A raise after a good quarter: is the full-year raise larger than what the quarter already delivered? */
export function beatCheck(ch: readonly GbChange[], b: GbBeat | null | undefined): { v: BeatCheck; ratio: number | null; on: 'EPS' | 'sales' } | null {
  if (!b) return null;
  const full = (c: GbChange) => /^(FY|CY)/.test(c.per) && c.b && !c.pct && isNum(c.d) && c.d > 0;
  const judge = (raise: number, beat: number, on: 'EPS' | 'sales') => {
    if (beat <= 0) return { v: 'NO_BEAT' as const, ratio: null, on };
    const ratio = Math.round((raise / beat) * 100) / 100;
    return { v: ratio >= 1.25 ? 'MORE' as const : ratio >= 0.75 ? 'SAME' as const : 'LESS' as const, ratio, on };
  };
  const eps = ch.find((c) => c.m === 'ADJ_EPS' && /^Adj/.test(c.name) && full(c)) ?? ch.find((c) => c.m === 'EPS' && full(c));
  if (eps && isNum(b.eps)) return judge(mid(eps.a) - mid(eps.b!), b.eps, 'EPS');
  const rev = ch.find((c) => c.m === 'REVENUE' && full(c));
  const scale = rev ? ({ B: 1000, M: 1, K: 0.001 } as Record<string, number>)[rev.u] : undefined;
  if (rev && scale && isNum(b.revPct) && isNum(b.revM) && b.revPct > -90) {
    const beat = b.revM - b.revM / (1 + b.revPct / 100);   // reported − expected
    return judge((mid(rev.a) - mid(rev.b!)) * scale, beat, 'sales');
  }
  return null;
}
/** New guidance against the analysts' figure for the same measure and period. */
export function streetGap(ch: readonly GbChange[]): { pct: number; on: string } | null {
  let out: { pct: number; on: string } | null = null;
  for (const c of ch) {
    if (c.review || !isNum(c.est) || c.est <= 0 || c.pct) continue;
    const pct = r1((mid(c.a) / c.est - 1) * 100);
    if (Math.abs(pct) > 25) continue;   // another measure or basis, not a surprise
    if (!out || familyOf(c.m) === 'profit') out = { pct, on: `${c.name} ${c.per}` };
  }
  return out;
}

export interface CredCounts { raised: number; cut: number; repeated: number; beat?: number; met?: number; missed?: number }
/** Chance that the company stands by its guidance: past record pulled toward the average of all companies (4 records' worth). 80% interval. */
export function credibility(c: CredCounts, base: number): GbCred {
  const good = (c.beat ?? 0) + (c.met ?? 0) + 0.5 * c.raised + 0.25 * c.repeated, bad = (c.missed ?? 0) + c.cut;
  const a = base * PRIOR_STRENGTH + good, b = (1 - base) * PRIOR_STRENGTH + bad, n = a + b, p = a / n, sd = Math.sqrt((a * b) / (n * n * (n + 1)));
  const lo = clamp(p - 1.28 * sd, 0, 1), hi = clamp(p + 1.28 * sd, 0, 1), seen = c.raised + c.cut + c.repeated + (c.beat ?? 0) + (c.met ?? 0) + (c.missed ?? 0);
  return { p: Math.round(p * 100), lo: Math.round(lo * 100), hi: Math.round(hi * 100), raised: c.raised, cut: c.cut, repeated: c.repeated,
    label: seen < 2 ? 'Thin record' : bad >= 2 && bad >= good ? 'Unreliable' : bad === 0 && good >= 1 ? 'Reliable' : 'Mixed', guidesLow: c.raised >= 3 && c.cut === 0 };
}

export interface ScoreIn {
  r: Pick<GbRecord, 'k' | 'ch' | 'fl' | 'est' | 'px'>; cred: GbCred; bc: ReturnType<typeof beatCheck>; gap: ReturnType<typeof streetGap>;
  /** the typical market answer to a raise of this size */ exp: number | null; ext50: number | null;
}
const beatWords: Record<BeatCheck, (r: number | null, on: string) => string> = {
  MORE: (r, on) => `The year’s ${on} guide rose ${r}× as much as the quarter beat analysts: management sees more to come.`,
  SAME: (r, on) => `The year’s ${on} guide rose about as much as the quarter’s beat (${r}×): the good quarter is passed on, no more.`,
  LESS: (r, on) => `The year’s ${on} guide rose less than the quarter’s beat (${r}×): the rest of the year was quietly lowered.`,
  NO_BEAT: (_r, on) => `The quarter’s ${on} did not beat analysts, but the year’s guide was raised: the raise is about what comes next.`,
};
/** The points of each part. Only for raises (and mixed statements): a cut is not ranked, it is listed. */
export function partsOf(x: ScoreIn): GbPart[] {
  const { r } = x, P: GbPart[] = [], add = (k: GbPartKey, share: number | null, why: string) => P.push({ k, pts: share == null ? null : r1(clamp(share, 0, 1) * WEIGHT[k]), max: WEIGHT[k], why });
  const ups = r.ch.filter((c) => isNum(c.e) && c.e > 0), hd = r.ch[headIndex(r.ch, true)];
  if (!ups.length) add('size', null, 'The raise cannot be turned into a change of sales or profit.');
  else {
    const tau = SIZE_TAU[familyOf(hd.m) ?? 'profit'], v = 1 - Math.exp(-hd.e! / tau);
    const soft = r.fl.includes('one-off') ? 0.5 : r.fl.includes('deal') || r.fl.includes('currency') ? 0.75 : 1;
    add('size', v * soft, `${hd.name} ${hd.per}: middle of the range ${sg(hd.d!, hd.pct ? ' points' : '%')}${hd.pct ? ` = about ${sg(hd.e!)} ${familyOf(hd.m) === 'sales' ? 'more sales' : 'more profit at the same sales'}` : ''}.${soft < 1 ? ` Points cut by ${Math.round((1 - soft) * 100)}%: the text names ${r.fl.includes('one-off') ? 'a one-off item' : r.fl.includes('deal') ? 'a deal' : 'currency'}.` : ''}`);
  }
  const fam = new Set(ups.map((c) => familyOf(c.m))), down = r.ch.some((c) => isNum(c.d) && c.d < -0.05);
  add('breadth', down ? 0 : fam.size >= 2 ? 1 : ups.length >= 2 ? 0.7 : 0.4, down ? 'Another measure was lowered at the same time.' : fam.size >= 2 ? 'Both sales and profit guidance went up.' : ups.length >= 2 ? `${ups.length} measures went up.` : 'Only one measure went up.');
  add('beat', x.bc ? { MORE: 1, NO_BEAT: 0.85, SAME: 0.45, LESS: 0.1 }[x.bc.v] : null, x.bc ? beatWords[x.bc.v](x.bc.ratio, x.bc.on) : 'No quarter result with an analysts’ figure is stored next to this guide.');
  add('street', x.gap ? 0.4 + x.gap.pct / 10 : null, x.gap ? `The new middle is ${sg(x.gap.pct)} against the analysts’ figure on that day (${x.gap.on}).` : 'No analysts’ figure for the same measure and period.');
  add('record', x.cred.label === 'Thin record' ? null : (x.cred.p / 100 - 0.4) / 0.55, x.cred.label === 'Thin record' ? 'Fewer than two earlier statements on record.' : `${x.cred.label}: raised ${x.cred.raised}×, repeated ${x.cred.repeated}×, cut ${x.cred.cut}× on record. Chance it stands by its guide about ${x.cred.p}% (${x.cred.lo}–${x.cred.hi}%).`);
  const e = r.est;
  if (e && isNum(e.chg)) {
    const n = (e.up ?? 0) + (e.down ?? 0), breadth = n ? ((e.up ?? 0) - (e.down ?? 0)) / n : 0;
    add('revisions', 0.35 + e.chg / 12 + 0.2 * breadth, `Next year’s EPS estimate ${sg(e.chg)} since before the announcement${n ? ` (${e.up ?? 0} up, ${e.down ?? 0} down)` : ''}.`);
  } else add('revisions', null, 'No estimate history for this company.');
  const p = r.px;
  if (p && isNum(p.reactA)) {
    const typical = x.exp ?? 0, surplus = p.reactA - typical;
    add('answer', 0.5 + surplus / 16, `Two-day move without the index ${sg(p.reactA)}; a raise of this size usually gets ${sg(typical)}.`);
  } else add('answer', null, 'The reaction is not complete yet (needs the session after the announcement).');
  add('room', isNum(x.ext50) ? 1 - Math.max(0, x.ext50 - 10) / 25 : null, isNum(x.ext50) ? `Price is ${sg(x.ext50)} against its 50-day average.` : 'No 50-day average.');
  return P;
}
const sum = (parts: readonly GbPart[], u: number) => parts.reduce((s, p) => s + (p.pts ?? p.max * u), 0);
export function scoreOf(parts: GbPart[], fresh: number): GbScore {
  const ev = parts.filter((p) => EVENT_PARTS.includes(p.k)), top = ev.reduce((s, p) => s + p.max, 0);
  const s = sum(parts, UNKNOWN.mid), aged = (v: number) => Math.round(40 + (v - 40) * fresh);
  return { s: Math.round(s), now: aged(s), lo: aged(sum(parts, UNKNOWN.low)), hi: aged(sum(parts, UNKNOWN.high)), known: parts.filter((p) => p.pts != null).reduce((s, p) => s + p.max, 0), parts, ev: Math.round((sum(ev, UNKNOWN.mid) / top) * 100) };
}
/** Weight of an old statement today (1 on the day, one half after 45 days). */
export const freshness = (date: string, now: string) => 0.5 ** (Math.max(0, (Date.parse(now) - Date.parse(date)) / 86_400_000) / HALF_LIFE_DAYS);
export const wordOf = (s: number) => (s >= 65 ? 'Strong' : s >= 52 ? 'Good' : s >= 40 ? 'Ordinary' : 'Weak');

/** What would prove the raise wrong, with this company's own numbers. */
export function stopsOf(r: Pick<GbRecord, 'ch' | 'est' | 'next' | 'px' | 'm'>, head: number): string[] {
  const o: string[] = [], cur = r.m === 'IN' ? '₹' : '$', c = r.ch[head];
  if (r.px) o.push(`A close under ${cur}${r.px.pre.toLocaleString('en-US', { maximumFractionDigits: 2 })}, the price before the announcement: the whole answer of the market is gone.${r.px.last < r.px.pre ? ' This has already happened.' : ''}`);
  if (c) o.push(`${c.name} for ${c.per} is lowered, or not repeated, at the next results${r.next ? ` (${r.next})` : ''}.`);
  const e: GbEst | null | undefined = r.est;
  if (e && isNum(e.from) && isNum(e.to)) o.push(`Next year’s EPS estimate falls back under ${cur}${e.from.toFixed(2)}, where it was before the announcement (now ${cur}${e.to.toFixed(2)}).`);
  return o;
}

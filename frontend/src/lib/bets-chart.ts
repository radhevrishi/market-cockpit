// zzz1490 — the chart half of the "Multibagger Bets" tab (owner's strategy and entry playbook, 29 Dec 2026). Pure; completed daily bars only.
// Four bases (cup, cup with handle, flat base, VCP) from the existing pattern engine. The pivot is MARKED IN ADVANCE: the engine reads the
// bars as they stood 0, 5, 10 … 30 sessions ago, and a breakout counts only against a pivot marked before it. Then his entry rules:
// close above the pivot, at most 3% above it, volume 1.5 times the 50-session average, close in the top quarter of the day, Volume Score 70+.
// Where his two texts differ (1.5 times volume in the text, Volume Score in the PDF) both are asked for: the stricter reading.
// The limits are his proposals. What a test on past prices says about them stands in data/bets-proof.json and on the page.
import {MAX_STOP,entryRange} from './bets-risk';
import { analyzePatterns, type PBar } from './chart-patterns';
import { volumeQuality } from './command-center/volume-quality';
import { isTradingDay } from './exchange-calendar';

export type BetMarket = 'IN' | 'US';
/** yes / part (developing) / no / not known */
export type St = 'yes' | 'part' | 'no' | '?';
export interface DayBar { d: string; o: number; h: number; l: number; c: number; v: number }

export const CHART_RULES = {
  rising: 20, maxAbove: 0.03, volX: 1.5, reboundX: 1, volStrong: 2, topQuarter: 0.75, weakClose: 0.5, score: 70, stopCandles: 4, maxStop: MAX_STOP, riskPct: 0.5, maxSize: 10,
  dry: 0.85, flatDepth: 15, fresh: 5, remember: 40, missed: 0.1, marks: [0, 5, 10, 15, 20, 25, 30], minBars: 220, extended: 25,
} as const;
export type BaseId = 'cup_handle' | 'vcp' | 'flat_base' | 'cup';
export const BASE_NAME: Record<BaseId, string> = { cup: 'Cup', cup_handle: 'Cup with handle', flat_base: 'Flat base', vcp: 'VCP' };
export interface Base { id: BaseId; pivot: number; depth: number | null; weeks: number; conf: number; /** index of the bar on which the pivot was marked */ at: number }

/** NONE no base · FORMING below the pivot · BREAKOUT within 5 sessions and 3% · RETEST back at the pivot · EMA50 back at the 50-day line near the
 *  pivot · NEAR held above the pivot, no signal today · LATE more than 3% above · MISSED more than 10% above,
 *  that entry is gone · FAILED back under the pivot · REJECTED heavy volume, weak close */
export type Setup = 'NONE' | 'FORMING' | 'BREAKOUT' | 'RETEST' | 'EMA50' | 'NEAR' | 'LATE' | 'MISSED' | 'FAILED' | 'REJECTED';
export interface Signal { d: string; volX: number | null; close: number | null; score: number | null; ok: boolean; miss: string[] }
export interface ChartRead {
  d: string; c: number; ema50: number; ema200: number; rise50: boolean; rise200: boolean; /** stock ÷ index over 20 sessions, % */ rel: number | null; ext: number;
  trend: St; trendMiss: string[];
  base: { id: BaseId; name: string; pivot: number; depth: number | null; weeks: number; marked: string } | null;
  /** last 10 sessions before the breakout (or now) ÷ 50-session average */ dry: number | null; /** volume on falling days ÷ rising days, 25 sessions */ sell: number | null;
  supply: number | null; heavyBreak: string | null; tested200: boolean;
  setup: Setup; sig: Signal | null; toPivot: number | null;
  entry: { from: number; to: number; trigger: number; stop: number; risk: number; size: number } | null;
  /** the line his sell rule watches */ line: { ema: 50 | 200; v: number; pct: number };
  baseState: St; buy: St; buyWhy: string;
}

const avg = (x: readonly number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);
const r2 = (v: number) => Math.round(v * 100) / 100, r1 = (v: number) => Math.round(v * 10) / 10;
export function emaOf(c: readonly number[], n: number): number[] {
  const out = new Array<number>(c.length).fill(NaN); if (c.length < n) return out;
  let e = avg(c.slice(0, n)); out[n - 1] = e;
  for (let i = n; i < c.length; i++) out[i] = e = c[i] * (2 / (n + 1)) + e * (1 - 2 / (n + 1));
  return out;
}

const ORDER: BaseId[] = ['cup_handle', 'vcp', 'flat_base', 'cup'];
/** The best of his four bases still forming at bar i, seen with the bars up to i only. */
export function baseAt(b: readonly DayBar[], i: number): Base | null {
  const cut: PBar[] = b.slice(Math.max(0, i - 519), i + 1).map((x) => ({ t: Date.parse(`${x.d}T00:00:00Z`), o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }));
  const hits = analyzePatterns(cut).hits.flatMap((h): Base[] => {
    const id = h.id as BaseId;
    if (!ORDER.includes(id) || h.stage !== 'forming' || h.pivot == null || h.confidence < 0.5 || h.pivot <= b[i].c || h.pivot > b[i].c * 1.15) return [];
    if (id === 'flat_base' && (h.depthPct == null || Math.abs(h.depthPct) > CHART_RULES.flatDepth)) return [];
    return [{ id, pivot: h.pivot, depth: h.depthPct == null ? null : r1(Math.abs(h.depthPct)), weeks: Math.max(1, Math.round(h.lengthBars / 5)), conf: h.confidence, at: i }];
  });
  return hits.sort((x, y) => y.conf - x.conf || ORDER.indexOf(x.id) - ORDER.indexOf(y.id))[0] ?? null;
}

const volX = (b: readonly DayBar[], i: number) => { const p = b.slice(Math.max(0, i - 50), i).map((x) => x.v).filter((v) => v > 0); return p.length >= 40 && b[i].v > 0 ? b[i].v / avg(p) : null; };
const closeAt = (x: DayBar) => (x.h > x.l ? (x.c - x.l) / (x.h - x.l) : null);
export function scoreOn(b: readonly DayBar[], i: number, m: BetMarket): number | null {
  const s = b.slice(Math.max(0, i - 399), i + 1).filter((x) => x.v > 0 && isTradingDay(m, x.d)).map((x) => ({ date: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v }));
  try { return volumeQuality(s, m, b[i].d).score; } catch { return null; }
}
/** His breakout day: volume, close and Volume Score. A retest or a pullback asks for the Volume Score of the rebound day, and (zzz1503c) for
 *  buyers on that day: at least average volume and a close in the upper half. CORONA was "confirmed" on 0.4 times average, closed at 27% of the day. */
export function signalOn(b: readonly DayBar[], i: number, m: BetMarket, breakout: boolean): Signal {
  const x = volX(b, i), cl = closeAt(b[i]), s = scoreOn(b, i, m), miss: string[] = [];
  if (breakout && (x == null || x < CHART_RULES.volX)) miss.push(x == null ? 'volume not known' : `volume ${r1(x)} times average, ${CHART_RULES.volX} wanted`);
  if (breakout && (cl == null || cl < CHART_RULES.topQuarter)) miss.push('close not in the top quarter of the day');
  if (!breakout && (x == null || x < CHART_RULES.reboundX)) miss.push(x == null ? 'volume not known' : `volume only ${r1(x)} times average on the rebound day`);
  if (!breakout && (cl == null || cl < CHART_RULES.weakClose)) miss.push('the rebound day closed in its lower half');
  if (s == null || s < CHART_RULES.score) miss.push(s == null ? 'Volume Score missing' : `Volume Score ${s}, ${CHART_RULES.score} wanted`);
  return { d: b[i].d, volX: x == null ? null : r1(x), close: cl == null ? null : Math.round(cl * 100), score: s, ok: !miss.length, miss };
}
/** Lowest low of the four candles before bar i. */
export const stopBefore = (b: readonly DayBar[], i: number) => !Number.isInteger(i) || i<=0 || i>b.length ? null : Math.min(...b.slice(Math.max(0, i - CHART_RULES.stopCandles), i).map((x) => x.l));

/** `index` = closes of the market index by day. null = too little history. `find` lets a replay over many days keep each day's base. */
export function readChart(b: readonly DayBar[], index: ReadonlyMap<string, number>, m: BetMarket, find: typeof baseAt = baseAt): ChartRead | null {
  const n = b.length, L = n - 1, R = CHART_RULES;
  if (n < R.minBars) return null;
  const c = b.map((x) => x.c), e50 = emaOf(c, 50), e200 = emaOf(c, 200), back = L - R.rising, px = c[L];
  const rise50 = e50[L] > e50[back], rise200 = Number.isFinite(e200[back]) && e200[L] > e200[back];
  const iN = index.get(b[L].d), iB = index.get(b[back].d), rel = iN && iB ? r1(((px / c[back]) / (iN / iB) - 1) * 100) : null, ext = r1((px / e200[L] - 1) * 100);
  const trendMiss = [px > e50[L] ? '' : 'price under its 50-day average', e50[L] > e200[L] ? '' : '50-day average under the 200-day', rise50 ? '' : '50-day average not rising', rise200 ? '' : '200-day average not rising',
    rel == null ? 'strength against the index not known' : rel > 0 ? '' : 'weaker than the index over 20 sessions'].filter(Boolean);
  const trend: St = !trendMiss.length ? 'yes' : px < e200[L] || e50[L] < e200[L] ? 'no' : 'part';

  // pivots as they were marked on earlier days, and the first close above each
  let now: Base | null = null, hit: { base: Base; at: number } | null = null;
  for (const off of R.marks) {
    const at = L - off, base = at >= 200 ? find(b, at) : null; if (!base) continue;
    let bo = -1; for (let i = at + 1; i <= L; i++) if (c[i] > base.pivot) { bo = i; break; }
    if (bo < 0) { if (off === 0) now = base; continue; }
    // the newest breakout counts, against the pivot marked last before it
    if (!hit || bo > hit.at || (bo === hit.at && base.at > hit.base.at)) hit = { base, at: bo };
  }
  if (hit && L - hit.at > R.remember) hit = null;
  const lost = !!hit && px <= hit.base.pivot;
  const use = hit && (!lost || !now) && (L - hit.at <= R.fresh || !now) ? hit : null;   // a base forming now replaces an older breakout
  const base = use ? use.base : now, ref = use ? use.at : L + 1;                         // ref = the bar after the quiet part
  const quiet = b.slice(Math.max(0, ref - 10), ref).map((x) => x.v), before = b.slice(Math.max(0, ref - 60), Math.max(0, ref - 10)).map((x) => x.v).filter((v) => v > 0);
  const dry = base && before.length >= 40 ? r2(avg(quiet) / avg(before)) : null;
  const w = b.slice(Math.max(1, ref - 25), ref), k0 = Math.max(1, ref - 25), dn = w.filter((x, i) => x.c < c[k0 + i - 1]).map((x) => x.v), up = w.filter((x, i) => x.c > c[k0 + i - 1]).map((x) => x.v);
  const sell = dn.length >= 3 && up.length >= 3 ? r2(avg(dn) / avg(up)) : null;
  let heavyBreak: string | null = null;
  for (let i = Math.max(21, L - 9); i <= L; i++) { const x = volX(b, i); if (x != null && x >= R.volX && c[i] < Math.min(...b.slice(i - 20, i).map((z) => z.l))) heavyBreak = b[i].d; }
  let tested200 = false; for (let i = Math.max(200, L - 60); i <= L; i++) if (b[i].l <= e200[i] * 1.01) tested200 = true;
  const hi = Math.max(...b.slice(-250).map((x) => x.h)), supply = base && hi > base.pivot * (1 + R.maxAbove) && hi <= base.pivot * 1.15 ? r2(hi) : null;

  let setup: Setup = 'NONE', sig: Signal | null = null, trigger = base ? base.pivot : 0, stopAt = L + 1;
  if (base && !use) setup = 'FORMING';
  else if (base && use) {
    sig = signalOn(b, use.at, m, true); stopAt = use.at;
    const reject = sig.volX != null && sig.volX >= R.volX && sig.close != null && sig.close < R.weakClose * 100, near = px <= base.pivot * (1 + R.maxAbove);
    if (px <= base.pivot) setup = 'FAILED';
    else if (reject) setup = 'REJECTED';
    else if (!near) setup = px > base.pivot * (1 + R.missed) ? 'MISSED' : 'LATE';
    else if (L > use.at + 1 && (b[L].l <= base.pivot * 1.01 || b[L].l <= e50[L] * 1.01)) {
      setup = b[L].l <= base.pivot * 1.01 ? 'RETEST' : 'EMA50'; sig = signalOn(b, L, m, false); trigger = b[L].h; stopAt = L + 1;
      if (trigger > base.pivot * (1 + R.maxAbove)) { sig.ok = false; sig.miss.push('the rebound high is more than 3% above the pivot'); }
    } else setup = L - use.at <= R.fresh ? 'BREAKOUT' : 'NEAR';
  }
  const stop = base && setup !== 'FAILED' ? stopBefore(b, stopAt) : null, from = trigger, risk = stop != null && from > 0 ? r1((1 - stop / from) * 100) : null;
  const entry = base && setup !== 'MISSED' && stop != null && risk != null && risk > 0 ? { from: r2(from), to: r2(base.pivot * (1 + R.maxAbove)), trigger: r2(trigger), stop: r2(stop), risk, size: r1(Math.min(R.maxSize, (R.riskPct / risk) * 100)) } : null;

  const baseState: St = heavyBreak || setup === 'FAILED' || setup === 'REJECTED' || setup === 'MISSED' || !base ? 'no' : dry != null && dry <= R.dry && (sell == null || sell <= 1) ? 'yes' : dry == null ? '?' : 'part';
  let buy: St = 'no', buyWhy = '';
  if (setup === 'NONE') buyWhy = 'No cup, handle, flat base or VCP on the chart now.';
  else if (setup === 'FAILED') buyWhy = 'It broke out and fell back under the pivot.';
  else if (setup === 'REJECTED') buyWhy = 'It broke out on heavy volume and closed in the lower half of the day.';
  else if (heavyBreak) buyWhy = 'It broke its 20-day low on heavy volume.';
  else if (setup === 'FORMING') { buy = 'part'; buyWhy = `Wait for a close above ${r2(base!.pivot)}.`; }
  else if (setup === 'MISSED') buyWhy = `It broke out and is now ${r1((px / base!.pivot - 1) * 100)}% above the pivot. This entry is gone: wait for a new base.`;
  else if (setup === 'LATE') { buy = 'part'; buyWhy = 'More than 3% above the pivot. Wait for the first return to it.'; }
  else if (setup === 'NEAR') { buy = 'part'; buyWhy = 'It holds above the pivot. Wait for a retest day with buyers: average volume or more, a close in the upper half, a green Volume Score.'; }
  else if (!sig!.ok) { buy = 'part'; buyWhy = `Not confirmed: ${sig!.miss.join(', ')}.`; }
  else if (!entry || !entryRange(entry)) { buy = 'part'; buyWhy = `The stop is ${entry ? `${entry.risk}%` : 'too far'} away, ${R.maxStop}% is the most.`; }
  else if(px>entryRange(entry)!.to){buy='part';buyWhy='The close exceeds the allowed entry range.';}
  else { buy = 'yes'; buyWhy = setup === 'BREAKOUT' ? 'Breakout confirmed by volume and close.' : `Back at the ${setup === 'RETEST' ? 'pivot' : '50-day average'} and closed above it with volume, a firm close and a green Volume Score.`; }
  const ema = ext >= R.extended ? 50 as const : 200 as const, lv = ema === 50 ? e50[L] : e200[L];
  return { d: b[L].d, c: r2(px), ema50: r2(e50[L]), ema200: r2(e200[L]), rise50, rise200, rel, ext, trend, trendMiss, dry, sell, supply, heavyBreak, tested200, setup, sig, entry, baseState, buy, buyWhy,
    base: base ? { id: base.id, name: BASE_NAME[base.id], pivot: r2(base.pivot), depth: base.depth, weeks: base.weeks, marked: b[base.at].d } : null, toPivot: base ? r1((px / base.pivot - 1) * 100) : null,
    line: { ema, v: r2(lv), pct: r1((px / lv - 1) * 100) } };
}

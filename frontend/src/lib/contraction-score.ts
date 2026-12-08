// ═══════════════════════════════════════════════════════════════════════════
// zzz1337 — CONTRACTION (VCP) SCORE, 0–100. Pure, client-safe. Same completed daily bars as the Volume Score.
//
// Minervini's Volatility Contraction Pattern, as written by ChartMill, LuxAlgo, Quantum-Algo and others (owner asked:
// research the rules first, "more contractions the better", exact depths):
//   • inside an uptrend (Stage 2 / trend template), after a prior rise — often 30%+ into the base;
//   • 2–4 contractions (T), sometimes 5–6; each pullback clearly smaller than the one before, roughly HALF
//     (24% → 12% → 5% textbook; 20% → 18% → 17% is NOT a VCP — nothing contracts);
//   • the first (deepest) pullback typically 10–35%; the last tight, under ~10% (best ≤ 5%);
//   • higher lows; volume drying up through the base, lowest in the final contraction;
//   • pivot = high of the last contraction; buy near it, not extended above it.
// Footprint as Minervini writes it: "14W 22/5 3T" = 14-week base, deepest 22%, last 5%, three contractions.
//
// Parts (points):  contractions T 20 · shrink ratio 15 · last contraction tight 15 · volume dry-up 15 · first depth 10 ·
//                  higher lows 10 · prior rise 10 · position to pivot 5.
// Caps: under the 200-day average ≤ 40 (not a Stage 2 base) · under the 50-day ≤ 70 · fewer than 2 contractions ≤ 35 ·
//       more than 8% above the pivot ≤ 60 (already broke out — late).
// Swings: a zig-zag on highs / lows that turns on a move of 1.2× the stock's typical daily range, kept between 3% and 7%.
// Volume: middle values (median) of daily volume, so a few odd days cannot swing it.
// zzz1337c fixes after a 500-stock test + an independent review: pivot frozen at the last real contraction (a dip after a
// breakout is not a contraction), the forming leg must be 3%+, footprint from the counted run, broken bars dropped, caps for
// < 200 days of history (60), a 50%+ crash (40) and only 2 contractions (79 — grade A needs 3+).
// ═══════════════════════════════════════════════════════════════════════════

export const CONTRACTION_VERSION = 4;   // zzz1339: stocks at new highs scored on the base they broke out of
export interface CBar { date: string; open: number; high: number; low: number; close: number; volume: number }
export interface Contraction { hiDate: string; hi: number; loDate: string; lo: number; depth: number; open: boolean }
export interface CPart { name: string; points: number; max: number; evidence: string }
export interface ContractionRead {
  score: number | null;              // 0–100; null = not enough history
  grade: 'A' | 'B' | 'C' | 'D' | null;
  verdict: string;
  /** zzz1339 — set when the stock is at new highs: the scored base is the one it broke out of, this many sessions ago */
  brokeOutAgo?: number;
  count: number;                     // T — contractions in the shrinking sequence
  depths: number[];                  // % per contraction, oldest first (the sequence only)
  all: Contraction[];                // every pullback since the base began
  weeks: number | null;              // base length
  firstDepth: number | null; lastDepth: number | null;   // first and last pullback of the counted run
  footprint: string | null;          // "14W 22/5 3T"
  pivot: number | null; toPivot: number | null;   // % from the close to the pivot (negative = below)
  volDry: number | null;             // average volume in the last contraction ÷ 50-day average before the base
  higherLows: number | null;         // share of contractions with a higher low (0–1)
  priorRise: number | null;          // % rise into the base
  parts: CPart[];
  caps: string[];
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
/** linear 0..1 between a (0 points) and b (full points); works in either direction */
const ramp = (v: number, a: number, b: number) => clamp((v - a) / (b - a));
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const sma = (c: number[], n: number, i: number) => (i + 1 >= n ? avg(c.slice(i + 1 - n, i + 1)) : NaN);

type Piv = { i: number; p: number; hi: boolean };
/** zig-zag on highs and lows from a starting high: a swing low is confirmed by a fall of `th` (fraction) from the last high,
 *  a swing high by a rise of `th` from the last low; until confirmed, the extreme keeps moving. */
export function zigzag(b: CBar[], from: number, th: number): Piv[] {
  const out: Piv[] = [];
  if (from >= b.length) return out;
  out.push({ i: from, p: b[from].high, hi: true });
  for (let i = from + 1; i < b.length; i++) {
    const last = out[out.length - 1];
    if (last.hi) {
      if (b[i].high > last.p) out[out.length - 1] = { i, p: b[i].high, hi: true };          // the high keeps rising
      else if (b[i].low <= last.p * (1 - th)) out.push({ i, p: b[i].low, hi: false });        // a pullback is confirmed
    } else {
      if (b[i].low < last.p) out[out.length - 1] = { i, p: b[i].low, hi: false };            // the low keeps falling
      else if (b[i].high >= last.p * (1 + th)) out.push({ i, p: b[i].high, hi: true });       // a bounce is confirmed
    }
  }
  return out;
}

export function contractionScore(barsIn: CBar[]): ContractionRead {
  const all = barsIn.filter((x) => [x.open, x.high, x.low, x.close].every((v) => fin(v) && v > 0) && fin(x.volume) && x.volume >= 0
    && x.low <= Math.min(x.open, x.close) && x.high >= Math.max(x.open, x.close));
  const r = scoreCore(all, all);
  if (r.score !== null || !/new high in the last 3 weeks/.test(r.verdict)) return r;
  // zzz1339 — at a new high: find the base it broke out of (the latest day in the last 60 sessions whose high beat the
  // highest high of the base before it, where that base was 3+ weeks old) and score that base, judged at today's price
  const n = all.length;
  for (let i = n - 1; i >= Math.max(80, n - 60); i--) {
    const lo = Math.max(0, i - 325), hiEnd = i - 6;
    let L = lo;
    for (let k = lo; k <= hiEnd; k++) if (all[k].high > all[L].high) L = k;
    if (all[i].high <= all[L].high || i - 1 - L < 15) continue;
    // i = breakout day; the base is everything before it
    const base = scoreCore(all.slice(0, i), all);
    if (base.score === null) continue;
    const ago = n - 1 - i;
    return { ...base, brokeOutAgo: ago, verdict: `Broke out of this base ${ago === 0 ? 'today' : `${ago} session${ago === 1 ? '' : 's'} ago`} — ${base.toPivot! >= 0 ? `now ${base.toPivot}% above its pivot${base.toPivot! > 8 ? ' (late)' : ''}` : `now back ${Math.abs(base.toPivot!)}% below its pivot${base.toPivot! < -3 ? ' (breakout failing)' : ''}`}${base.count < 2 ? ' · the base had no shrinking pullbacks (not a VCP)' : ''}` };
  }
  return { ...r, verdict: 'Running at new highs with no base in the last 3 months — nothing to score' };
}

function scoreCore(baseIn: CBar[], full: CBar[]): ContractionRead {
  const b = baseIn.filter((x) => [x.open, x.high, x.low, x.close].every((v) => fin(v) && v > 0) && fin(x.volume) && x.volume >= 0
    && x.low <= Math.min(x.open, x.close) && x.high >= Math.max(x.open, x.close));   // zzz1337c: no zero / broken bars
  const empty = (verdict: string): ContractionRead => ({ score: null, grade: null, verdict, count: 0, depths: [], all: [], weeks: null, firstDepth: null, lastDepth: null,
    footprint: null, pivot: null, toPivot: null, volDry: null, higherLows: null, priorRise: null, parts: [], caps: [] });
  if (b.length < 80) return empty(`Needs 80 daily bars, has ${b.length}.`);
  const n = b.length, c = full.map((x) => x.close), close = c[c.length - 1];
  // typical daily range (median 14-day true range %) → swing threshold
  const tr: number[] = [];
  for (let i = Math.max(1, n - 100); i < n; i++) tr.push(Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close)) / b[i].close);
  const med = [...tr].sort((x, y) => x - y)[tr.length >> 1] || 0.02;
  const th = Math.max(0.03, Math.min(0.07, med * 1.2));   // a swing must beat ~1.2× the normal daily range (3–7%)
  // base start: the highest high of the last 65 weeks, leaving out the last 5 sessions (a fresh breakout keeps its base)
  const lo = Math.max(0, n - 325), hiEnd = n - 6;
  let L = lo;
  for (let i = lo; i <= hiEnd; i++) if (b[i].high > b[L].high) L = i;
  if (n - 1 - L < 15) return empty('Made a new high in the last 3 weeks — no base yet (a base needs 3+ weeks).');
  // pullbacks since the base began
  const zz = zigzag(b, L, th);
  const cs: Contraction[] = [];
  for (let k = 0; k < zz.length; k++) {
    if (!zz[k].hi) continue;
    const next = zz[k + 1];
    if (next && !next.hi) cs.push({ hiDate: b[zz[k].i].date, hi: r2(zz[k].p), loDate: b[next.i].date, lo: r2(next.p), depth: r1((1 - next.p / zz[k].p) * 100), open: false });
    else if (!next && k === zz.length - 1 && zz[k].i < n - 1) {
      // the current leg, still open: from the last swing high to the lowest low since
      let m = Infinity, mi = -1;
      for (let i = zz[k].i + 1; i < n; i++) if (b[i].low < m) { m = b[i].low; mi = i; }
      const d = (1 - m / zz[k].p) * 100;
      // zzz1337c: the still-forming leg counts only when it is a real pullback (3%+) AND its high is not a breakout above
      // the last contraction's high (a dip after a breakout is not a new contraction — the pivot stays where it was)
      const prevHi = cs.length ? cs[cs.length - 1].hi : b[L].high;
      if (mi >= 0 && d >= 3 && zz[k].p <= prevHi * 1.005) cs.push({ hiDate: b[zz[k].i].date, hi: zz[k].p, loDate: b[mi].date, lo: m, depth: r1(d), open: true });
    }
  }
  // the shrinking sequence: the longest run ending at the latest pullback where each is ≤ 85% of the one before
  let j = cs.length - 1;
  while (j > 0 && cs[j].depth <= cs[j - 1].depth * 0.85 && cs.length - j < 6) j--;
  const seq = cs.slice(Math.max(0, j));
  const count = seq.length >= 2 ? seq.length : cs.length ? 1 : 0;
  const first = seq[0] ?? null, last = seq[seq.length - 1] ?? null;
  const startIdx = L;   // the base starts at its top (the highest high), even when the shrinking run starts later
  const weeks = Math.max(1, Math.round((n - 1 - L) / 5));
  const deepest = cs.length ? cs.reduce((m, x) => (x.depth > m.depth ? x : m), cs[0]) : null;
  const pivot = last ? last.hi : b[L].high;
  const toPivot = r1((close / pivot - 1) * 100);
  // volume: last contraction vs the 50 sessions before the base
  const pre = b.slice(Math.max(0, startIdx - 50), Math.max(1, startIdx)).map((x) => x.volume).filter((v) => v > 0);
  const lastFrom = last ? b.findIndex((x) => x.date === last.hiDate) : n - 10;
  const inLast = b.slice(Math.max(0, lastFrom), n).map((x) => x.volume).filter((v) => v > 0);
  const med2 = (xs: number[]) => { const z = [...xs].sort((x, y) => x - y); return z.length % 2 ? z[z.length >> 1] : (z[z.length / 2 - 1] + z[z.length / 2]) / 2; };
  // middle values, so a few odd days cannot swing it
  const volDry = pre.length >= 20 && inLast.length >= 3 && med2(pre) > 0 ? Math.round((med2(inLast) / med2(pre)) * 100) / 100 : null;
  // higher lows within the sequence
  let up = 0;
  for (let k = 1; k < seq.length; k++) if (seq[k].lo >= seq[k - 1].lo * 0.995) up++;
  const higherLows = seq.length >= 2 ? up / (seq.length - 1) : null;
  // prior rise into the base: base-start high vs the lowest low of the 6 months before it
  const priorLow = Math.min(...b.slice(Math.max(0, startIdx - 130), Math.max(1, startIdx)).map((x) => x.low));
  const priorRise = startIdx > 20 && fin(priorLow) && priorLow > 0 ? r1((b[startIdx].high / priorLow - 1) * 100) : null;
  const ratios = seq.slice(1).map((x, k) => x.depth / seq[k].depth);
  const avgRatio = ratios.length ? avg(ratios) : null;

  const parts: CPart[] = [];
  const add = (name: string, max: number, frac: number, evidence: string) => parts.push({ name, max, points: r1(max * clamp(frac)), evidence });
  add('Contractions (T)', 20, count >= 4 ? 1 : count === 3 ? 0.8 : count === 2 ? 0.5 : 0, `${count}T${count >= 2 ? ` · ${seq.map((x) => `${Math.round(x.depth)}%`).join(' → ')}` : ''} (2–4 typical, more = more supply absorbed)`);
  add('Each one smaller', 15, avgRatio == null ? 0 : ramp(avgRatio, 0.9, 0.55), avgRatio == null ? 'needs 2+ contractions' : `each about ${Math.round(avgRatio * 100)}% of the one before (about half = best; 90%+ = not contracting)`);
  add('Last contraction tight', 15, last ? ramp(last.depth, 15, 5) : 0, last ? `${last.depth}%${last.open ? ' (still forming)' : ''} — under 10% wanted, 5% or less best` : '—');
  add('Volume dried up', 15, volDry == null ? 0 : ramp(volDry, 1.1, 0.6), volDry == null ? 'not enough volume history' : `${volDry.toFixed(2)}× the volume before the base (under 0.7× = dry)`);
  const dd = deepest?.depth ?? null;
  add('Deepest pullback', 10, dd == null ? 0 : dd >= 10 && dd <= 35 ? 1 : dd < 10 ? ramp(dd, 5, 10) : ramp(dd, 50, 35), dd == null ? '—' : `${dd}% (10–35% typical; over 50% too deep)`);
  add('Higher lows', 10, higherLows ?? 0, higherLows == null ? '—' : `${Math.round(higherLows * 100)}% of the lows held above the one before`);
  add('Prior rise into the base', 10, priorRise == null ? 0 : ramp(priorRise, 15, 30), priorRise == null ? 'not enough history before the base' : `+${Math.round(priorRise)}% in the 6 months before it (30%+ wanted)`);
  // within 3% under the pivot = full; 3–15% under = less; above it, less the further it ran (8%+ = late)
  const posFrac = toPivot > 0 ? ramp(toPivot, 8, 0) : toPivot >= -3 ? 1 : ramp(toPivot, -15, -3);
  add('Near the pivot', 5, posFrac, `${toPivot > 0 ? `${toPivot}% above` : `${Math.abs(toPivot)}% below`} the pivot ${r2(pivot)}`);
  let score = Math.round(parts.reduce((s, p) => s + p.points, 0));
  const caps: string[] = [];
  const s200 = sma(c, 200, c.length - 1), s50 = sma(c, 50, c.length - 1);
  const cap = (v: number, why: string) => { if (score > v) { score = v; caps.push(why); } };
  if (fin(s200) && close < s200) cap(40, 'under the 200-day average — not a Stage 2 base (max 40)');
  if (fin(s50) && close < s50) cap(70, 'under the 50-day average (max 70)');
  if (count < 2) cap(35, 'fewer than 2 contractions (max 35)');
  if (toPivot > 8) cap(60, 'already more than 8% above the pivot — late (max 60)');
  if (dd != null && dd < 8) cap(50, 'deepest pullback under 8% — a tight flag, not a VCP (max 50)');
  if (count >= 2 && first && first.depth < 8) cap(50, `the counted pullbacks start at only ${first.depth}% — a tight flag, not a VCP (first one should be 8%+) (max 50)`);
  if (dd != null && dd > 50) cap(40, 'a pullback of more than 50% — a crash, not a base (max 40)');
  if (!fin(s200)) cap(60, 'under 200 days of history — the 200-day trend cannot be checked (max 60)');
  if (count === 2) cap(79, 'only 2 contractions — grade A needs 3 or more (max 79)');
  if (volDry != null && volDry > 1.2) cap(64, `volume is ${volDry}× the pre-base level — not drying up (max 64)`);
  // zzz1337d — a VCP tightens NEAR THE TOP of its base: the last contraction's high (the pivot) within 10% of the base's top,
  // and the shrinking run starting in the upper part of the base. Wiggles low in a base are not a VCP.
  const top = b[L].high;
  if (count >= 2 && pivot < top * 0.9) cap(45, `the tightening is ${Math.round((1 - pivot / top) * 100)}% below the base's top — not near the highs (max 45)`);
  if (count >= 2 && first && first.hi < top * 0.85) cap(45, 'the shrinking pullbacks start low in the base, not from its top (max 45)');
  const grade = score >= 80 ? 'A' : score >= 65 ? 'B' : score >= 50 ? 'C' : 'D';
  const verdict = count < 2 ? 'No contraction sequence yet'
    : caps.some((c) => c.includes('below the base') || c.includes('low in the base')) ? 'Not a VCP — tightening is low in the base'
    : toPivot > 8 ? 'Extended — already broke out'
    : toPivot > 0 && toPivot <= 8 ? (grade === 'A' || grade === 'B' ? 'Breaking out of a good VCP' : 'Through the pivot of a weak base')
    : (dd != null && dd < 8) || (count >= 2 && first && first.depth < 8) ? 'Tight flag — too shallow for a VCP'
    : grade === 'A' ? 'Textbook VCP' : grade === 'B' ? 'Good VCP forming' : grade === 'C' ? 'VCP forming — not tight yet' : 'Weak / not a VCP';
  const footprint = count >= 2 && first && last ? `${weeks}W ${Math.round(first.depth)}/${Math.round(last.depth)} ${count}T` : null;   // zzz1337c: the counted run
  return { score, grade, verdict, count, depths: seq.map((x) => x.depth), all: cs, weeks, firstDepth: count >= 2 ? first?.depth ?? null : deepest?.depth ?? null, lastDepth: last?.depth ?? null,
    footprint, pivot: r2(pivot), toPivot, volDry, higherLows, priorRise, parts, caps };
}

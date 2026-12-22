// zzz1416 — two-state Markov-switching model of an index (calm / stormy), and the test that decides if it may be used. Pure.
// Daily returns are drawn from one of two normal distributions; the state changes with fixed probabilities (Hamilton 1989). The
// reading for a day uses only returns up to that day, with parameters fitted on EARLIER years only.
// Test: hold the index in full, against holding it in full when P(calm) ≥ 50% and at half size otherwise, acting one day later.
// Stop rule of the audit: no smaller drawdown for the return given up = the model is not used for sizing.
export interface HmmParams { mu: [number, number]; sd: [number, number]; stay: [number, number] }
const pdf = (x: number, m: number, s: number) => Math.exp(-0.5 * ((x - m) / s) ** 2) / s;

export function filterCalm(r: readonly number[], p: HmmParams, start = 0.5): Float64Array {
  const out = new Float64Array(r.length); let c = start;
  for (let i = 0; i < r.length; i++) {
    const a = c * p.stay[0] + (1 - c) * (1 - p.stay[1]);
    const x = a * pdf(r[i], p.mu[0], p.sd[0]), y = (1 - a) * pdf(r[i], p.mu[1], p.sd[1]);
    c = x + y > 0 ? x / (x + y) : a; out[i] = c;
  }
  return out;
}
/** Baum-Welch. State 0 is always the calmer one. */
export function fitHmm(r: readonly number[], iters = 60): HmmParams {
  const n = r.length, mean = r.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  let p: HmmParams = { mu: [mean, mean], sd: [sd * 0.6, sd * 1.7], stay: [0.98, 0.95] };
  const G = new Float64Array(n);
  for (let k = 0; k < iters; k++) {
    const f = filterCalm(r, p);
    G[n - 1] = f[n - 1]; let s00 = 0, s0 = 0, s11 = 0, s1 = 0;
    for (let t = n - 2; t >= 0; t--) {
      const pc = f[t] * p.stay[0] + (1 - f[t]) * (1 - p.stay[1]), ps = 1 - pc;
      const cc = pc > 0 ? (f[t] * p.stay[0] * G[t + 1]) / pc : 0, cs = ps > 0 ? (f[t] * (1 - p.stay[0]) * (1 - G[t + 1])) / ps : 0;
      const ss = ps > 0 ? ((1 - f[t]) * p.stay[1] * (1 - G[t + 1])) / ps : 0;
      G[t] = Math.min(1, cc + cs); s00 += cc; s0 += G[t]; s11 += ss; s1 += 1 - G[t];
    }
    let w = 0, m0 = 0, m1 = 0; for (let t = 0; t < n; t++) { w += G[t]; m0 += G[t] * r[t]; m1 += (1 - G[t]) * r[t]; }
    const w1 = n - w; if (w < 5 || w1 < 5) break;
    m0 /= w; m1 /= w1; let v0 = 0, v1 = 0; for (let t = 0; t < n; t++) { v0 += G[t] * (r[t] - m0) ** 2; v1 += (1 - G[t]) * (r[t] - m1) ** 2; }
    const floor = sd * 0.1, cl = (x: number) => Math.min(0.999, Math.max(0.5, x));
    p = { mu: [m0, m1], sd: [Math.max(floor, Math.sqrt(v0 / w)), Math.max(floor, Math.sqrt(v1 / w1))], stay: [cl(s00 / s0), cl(s11 / s1)] };
  }
  return p.sd[0] <= p.sd[1] ? p : { mu: [p.mu[1], p.mu[0]], sd: [p.sd[1], p.sd[0]], stay: [p.stay[1], p.stay[0]] };
}
export interface RegimeTest {
  from: string; to: string; years: number; calmNow: number;
  hold: { cagr: number; dd: number }; sized: { cagr: number; dd: number }; fixed: { cagr: number; dd: number }; exposure: number;
  use: boolean; verdict: string;
}
const curve = (r: number[]) => { let e = 1, pk = 1, dd = 0; for (const x of r) { e *= 1 + x; pk = Math.max(pk, e); dd = Math.min(dd, e / pk - 1); } return { cagr: Math.round((e ** (252 / r.length) - 1) * 1000) / 10, dd: Math.round(dd * 1000) / 10 }; };
/** Walk forward: parameters refitted once a year on everything before. The first four years only train. */
export function regimeTest(s: { d: readonly string[]; c: readonly number[] }, costPct = 0.1): RegimeTest | null {
  const r: number[] = [], d: string[] = [];
  for (let i = 1; i < s.c.length; i++) if (s.c[i] > 0 && s.c[i - 1] > 0) { r.push(s.c[i] / s.c[i - 1] - 1); d.push(s.d[i]); }
  const T0 = 1008; if (r.length < T0 + 504) return null;
  const p = new Float64Array(r.length);
  for (let a = T0; a < r.length; a += 252) { const par = fitHmm(r.slice(0, a)); p.set(filterCalm(r.slice(0, Math.min(r.length, a + 252)), par).slice(a), a); }
  const H: number[] = [], Z: number[] = []; let was = 1, exp = 0;
  for (let i = T0 + 1; i < r.length; i++) { const w = p[i - 1] >= 0.5 ? 1 : 0.5; H.push(r[i]); Z.push(w * r[i] - (Math.abs(w - was) * costPct) / 100); exp += w; was = w; }
  const avg = exp / H.length, hold = curve(H), sized = curve(Z), fixed = curve(H.map((x) => x * avg));
  // it must beat simply holding the same average amount all the time, on the fall AND without giving up return
  const use = sized.dd >= fixed.dd + 2 && sized.cagr >= fixed.cagr;
  return { from: d[T0 + 1], to: d[d.length - 1], years: Math.round((H.length / 252) * 10) / 10, calmNow: Math.round(p[r.length - 1] * 100), hold, sized, fixed, exposure: Math.round(avg * 100), use,
    verdict: use ? `Half size in stormy phases cut the deepest fall to ${sized.dd}% (${fixed.dd}% when simply holding ${Math.round(avg * 100)}% all the time) without costing return.`
      : `Half size in stormy phases was not better than simply holding ${Math.round(avg * 100)}% all the time (deepest fall ${sized.dd}% against ${fixed.dd}%, return ${sized.cagr}% against ${fixed.cagr}% a year). Not used for sizing.` };
}

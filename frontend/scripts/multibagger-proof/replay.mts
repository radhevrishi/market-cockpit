// zzz1473 — runs the live USA grade over every company as on past dates and writes what happened next to rows-<part>.jsonl.
// Usage from frontend/: node --import tsx scripts/multibagger-proof/replay.mts <folder of fetch.py> <part> <parts>
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
const { usFigures, framePeriods, quarterLabelForEnd } = await import('../../src/lib/screener/sec-assemble.ts');
const { forensicRowFields } = await import('../../src/lib/forensic-risk.ts');
const { tvRecordOf } = await import('../../src/lib/screener/tv-replacement.ts');
const { parseUSARow } = await import('../../src/app/(dashboard)/multibagger/usa-parse.ts');
const { scoreUSARow, applyUSARanking } = await import('../../src/lib/multibagger-usa-scoring.ts');
const B = process.argv[2].replace(/\/?$/, '/'), part = +process.argv[3], parts = +process.argv[4];
const DAY = 864e5, D = (s: string) => Date.parse(s), iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const addM = (s: string, m: number) => { const d = new Date(D(s)); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m + 1); d.setUTCDate(0); return iso(+d); };
type F = [string | null, string, number, string, string, string];
function sector(s: number): string {
  const is = (a: number, b = a) => s >= a && s <= b;
  if (is(2830, 2836) || is(3840, 3851) || is(8731)) return 'Health Technology';
  if (is(8000, 8099) || is(5912) || is(6324)) return 'Health Services';
  if (is(7370, 7379)) return 'Technology Services';
  if (is(3570, 3579) || is(3660, 3679) || is(3810, 3829) || is(3760, 3769) || is(3720, 3729)) return 'Electronic Technology';
  if (is(1300, 1399) || is(2900, 2999)) return s === 1381 || s === 1389 || s === 1382 ? 'Industrial Services' : 'Energy Minerals';
  if (is(1000, 1499) || is(3300, 3399) || is(3240, 3299)) return 'Non-Energy Minerals';
  if (is(2800, 2899) || is(2600, 2699) || is(3080, 3089) || is(2200, 2299)) return 'Process Industries';
  if (is(4900, 4999)) return 'Utilities'; if (is(4800, 4899)) return s === 4841 || s === 4832 || s === 4833 ? 'Consumer Services' : 'Communications';
  if (is(4000, 4799)) return 'Transportation'; if (is(5000, 5199)) return 'Distribution Services';
  if (is(5812, 5813) || is(7000, 7099) || is(7800, 7999) || is(8200, 8299) || is(2700, 2799)) return 'Consumer Services';
  if (is(5200, 5999)) return 'Retail Trade';
  if (is(2000, 2199) || is(2300, 2399) || is(3100, 3199) || is(2840, 2849)) return 'Consumer Non-Durables';
  if (is(3711, 3716) || is(2500, 2599) || is(3630, 3659) || is(3940, 3949) || is(1531)) return 'Consumer Durables';
  if (is(1500, 1799) || is(8711)) return 'Industrial Services'; if (is(3400, 3999)) return 'Producer Manufacturing';
  return 'Commercial Services';
}
function frames(j: Record<string, F[]>, cik: number, asof: string) {
  const fd: any = {};
  for (const [k, rows] of Object.entries(j)) {
    const [tag] = k.split('|'); const m: any = {};
    for (const [s, e, v, , , filed] of rows) {
      if (filed > asof) continue;
      let lab: string | null = null;
      if (!s) lab = quarterLabelForEnd(e) + 'I';
      else { const n = (D(e) - D(s)) / DAY; if (n >= 340 && n <= 380) lab = 'CY' + new Date(D(e) - 182 * DAY).getUTCFullYear(); else if (n >= 75 && n <= 105) lab = quarterLabelForEnd(e); }
      if (!lab) continue;
      const o = m[lab]?.[cik]; if (o && (o.e > e || (o.e === e && o.f > filed))) continue;
      m[lab] = { [cik]: { v, s: s || undefined, e, f: filed } };
    }
    fd[tag] = m;
  }
  return fd;
}
const names = readdirSync(B + 'facts').map((f) => +f.split('.')[0]).sort((a, b) => a - b).filter((_, i) => i % parts === part);
const out: string[] = [], stat: Record<string, number> = {}; const bump = (k: string) => { stat[k] = (stat[k] || 0) + 1; };
for (const cik of names) {
  let j: Record<string, F[]>, sub: any;
  try { j = JSON.parse(readFileSync(`${B}facts/${cik}.json`, 'utf8')); sub = JSON.parse(readFileSync(`${B}sub/${cik}.json`, 'utf8')); } catch { continue; }
  // fiscal year of every 10-K
  const isK = (f: string) => /^10-K/.test(f);
  const fye = new Map<string, string>(), filedOf = new Map<string, string>();
  for (const k of ['NetIncomeLoss|USD', 'ProfitLoss|USD', 'Revenues|USD', 'NetCashProvidedByUsedInOperatingActivities|USD', 'OperatingIncomeLoss|USD', 'SalesRevenueNet|USD', 'RevenueFromContractWithCustomerExcludingAssessedTax|USD'])
    for (const [s, e, , a, f, fi] of j[k] || []) if (isK(f) && s) { const n = (D(e) - D(s)) / DAY; if (n > 340 && n < 380 && (fye.get(a) || '') < e) { fye.set(a, e); filedOf.set(a, fi); } }
  interface Y { fy: string; filed: string; a: string; fl?: number; d: string; w?: number; r?: number; cov?: number }
  const ys = new Map<string, Y>();
  for (const [a, e] of fye) { const filed = filedOf.get(a)!; if (D(filed) - D(e) > 500 * DAY) continue; const o = ys.get(e.slice(0, 7)); if (!o || o.filed > filed) ys.set(e.slice(0, 7), { fy: e, filed, a, d: addM(e, -6) }); }
  const Yr = [...ys.values()].sort((a, b) => (a.fy < b.fy ? -1 : 1)).filter((y, i, A) => !i || D(y.fy) - D(A[i - 1].fy) > 200 * DAY);
  if (!Yr.length) { bump('no 10-K years'); continue; }
  const pf = j['EntityPublicFloat|USD'] || [];
  const covs = Object.entries(j).filter(([k]) => k.startsWith('EntityCommonStockSharesOutstanding|')).flatMap(([, v]) => v);
  for (const y of Yr) {
    const p = pf.filter((x) => x[3] === y.a && x[2] > 0); if (p.length) { y.fl = Math.max(...p.map((x) => x[2])); const e = p[0][1]; if (Math.abs(D(e) - D(y.d)) < 45 * DAY) y.d = e; }
    const c = covs.filter((x) => x[3] === y.a); if (c.length) y.cov = c.reduce((a, x) => a + x[2], 0);
    for (const t of ['WeightedAverageNumberOfSharesOutstandingBasic', 'WeightedAverageNumberOfShareOutstandingBasicAndDiluted', 'WeightedAverageNumberOfDilutedSharesOutstanding']) {
      const w = (j[t + '|shares'] || []).filter((x) => x[3] === y.a && x[0] && (D(x[1]) - D(x[0]!)) / DAY > 340 && (D(x[1]) - D(x[0]!)) / DAY < 380);
      const c1 = w.find((x) => Math.abs(D(x[1]) - D(y.fy)) < 10 * DAY), c0 = w.find((x) => Math.abs(D(y.fy) - D(x[1]) - 365 * DAY) < 12 * DAY);
      if (c1 && c0 && c1[2] > 0 && c0[2] > 0) { y.w = c1[2]; y.r = c1[2] / c0[2]; for (const u of [1e3, 1e6, 1e-3, 1e-6]) if ((y.r > 100 || y.r < 0.01) && y.r * u > 0.1 && y.r * u < 10) y.r *= u; break; }
    }
  }
  // market values filed in the wrong unit (thousands / millions): moved when that brings them next to their neighbours
  // the smoothest row of values wins: every jump costs its size, every change of the unit costs 0.7 of a factor of ten
  const V = Yr.filter((y) => y.fl), M = [1, 1e-3, 1e-6, 1e3, 1e6];
  if (V.length) {
    const big = V.map((y) => Math.max(0, ...(j['Assets|USD'] || []).filter((x) => x[3] === y.a).map((x) => x[2])));
    // own cost of a value: far away from the size of the balance sheet, above any company of the time, or corrected at all
    const own = (i: number, m: number) => { const v = V[i].fl! * m; return (m === 1 ? 0 : 0.1) + (v > 3e12 ? 99 : 0) + (big[i] > 0 ? Math.max(0, Math.abs(Math.log10(v / big[i])) - 1.5) : 0); };
    let cost = M.map((m) => own(0, m)); const from: number[][] = [];
    for (let i = 1; i < V.length; i++) {
      const f: number[] = []; const c = M.map((m, k) => { let best = 1e9, at = 0; M.forEach((o, l) => { const x = cost[l] + (l === k ? 0 : 0.7) + Math.abs(Math.log10((V[i].fl! * m) / (V[i - 1].fl! * o))); if (x < best - 1e-9) { best = x; at = l; } }); f[k] = at; return best + own(i, m); });
      from.push(f); cost = c;
    }
    let k = cost.indexOf(Math.min(...cost));
    for (let i = V.length - 1; i >= 0; i--) { if (M[k] !== 1) { V[i].fl! *= M[k]; bump('unit fixed'); } if (i) k = from[i - 1][k]; }
  }
  for (const y of Yr) {
    if (!y.fl) continue;
    if (y.cov && Math.abs(y.fl / y.cov - 1) < 0.03) { bump('value = number of shares'); y.fl = undefined; continue; }
    const as = (j['Assets|USD'] || []).filter((x) => x[3] === y.a).map((x) => x[2]); if (y.fl > 5e8 && as.length && Math.max(...as) < 1e7) { bump('value far above the assets'); y.fl = undefined; }
  }
  // events
  const f8 = sub.f as [string, string, string][];
  const bk = f8.filter((x) => x[0].startsWith('8-K') && /\b1\.03\b/.test(x[2] || '')).map((x) => x[1]).sort();
  const last = Yr[Yr.length - 1], lastK = f8.filter((x) => /^(10-K|20-F|40-F)/.test(x[0])).map((x) => x[1]).sort().pop() || last.filed;
  const lost = D(lastK) - D(last.filed) > 200 * DAY, gone = !lost && last.filed < '2025-07-01';
  const lastFl = [...Yr].reverse().find((y) => y.fl) || last, lastPx = Yr.indexOf(lastFl);
  const near = f8.filter((x) => D(x[1]) > D(lastFl.filed) - 400 * DAY);
  // still files accounts but states no market value any more = owned by one parent
  const owned = lastPx < Yr.length - 1 && lastFl.fl! >= 7.5e7;
  const acq = near.filter((x) => /^(DEFM14A|PREM14A|SC 14D9|SC TO-T|SC 13E3|DEFM14C|PREM14C|SCHEDULE 13E3)/.test(x[0]) || (x[0].startsWith('8-K') && /5\.01/.test(x[2] || '') && near.some((z) => /^(15-12|25)/.test(z[0]) && Math.abs(D(z[1]) - D(x[1])) < 90 * DAY)) || (x[0].startsWith('8-K') && /3\.01/.test(x[2] || '') && /2\.01|3\.03|5\.01/.test(x[2] || '') && !/1\.03/.test(x[2] || ''))).map((x) => x[1]).sort().pop();
  const dereg = near.filter((x) => /^(15-|25|REVOKED)/.test(x[0])).map((x) => x[1]).sort()[0];
  const foreign = near.some((x) => /^(20-F|40-F|6-K)/.test(x[0]));
  const succ = near.some((x) => x[0].startsWith('8-K12'));
  const lastSeen = f8.length ? f8.map((x) => x[1]).sort().pop()! : last.filed;
  // price per share in the middle of every year, as one index (seg = part of the index that can be compared)
  const shares = (a: Y, b: Y): number | null => {
    if (Math.abs(D(b.fy) - D(a.fy) - 365 * DAY) > 20 * DAY) return null;
    const c = a.cov && b.cov ? b.cov / a.cov : null; let r = b.r ?? c; if (!r) return null;
    if (c != null && c > 0.02 && c < 50 && (r > 50 || r < 0.02)) r = c;
    if (r > 1.5 && c != null && c >= 0.8 && c < r) r = c;                                            // first year after a listing
    if (a.fl && b.fl && b.fl / a.fl / r > 3 && c != null && c > r * 1.5) r = c;                      // merger paid in shares: the yearly average lags
    return r;
  };
  let S = 1, seg = 0; const px: (number | null)[] = [], sg: number[] = [];
  Yr.forEach((y, i) => { if (i) { const r = shares(Yr[i - 1], y); if (r == null) { seg++; S = 1; } else S *= r; } sg.push(seg); px.push(y.fl ? y.fl / S : null); });
  const q = (i: number, k: number) => (px[i] != null && px[k] != null && sg[i] === sg[k] ? px[k]! / px[i]! : null);
  for (let i = 0; i < Yr.length; i++) {   // one value that jumps away and back, or an impossible first / last one, is a typing error
    if (px[i] == null) continue;
    let l = i - 1, n = i + 1; while (l >= 0 && px[l] == null) l--; while (n < Yr.length && px[n] == null) n++;
    const u = l >= 0 ? q(l, i) : null, v = n < Yr.length ? q(i, n) : null;
    if ((u != null && v != null && ((u > 12 && v < 1 / 8) || (u < 1 / 12 && v > 8))) || (u != null && v == null && u > 30) || (u == null && v != null && (v > 30 || v < 1 / 200))) { px[i] = null; Yr[i].fl = undefined; bump('jumped away and back'); }
  }
  const step = (a: Y, b: Y) => q(Yr.indexOf(a), Yr.indexOf(b));
  const alive = !gone && lastK > '2025-07-01' && (sub.x || []).some((x: string) => /nyse|nasdaq|cboe/i.test(x || ''));
  const sic = +(sub.sic || 0);
  if (sic === 6770) continue;
  for (let i = 0; i < Yr.length; i++) {
    const y = Yr[i], n = Yr[i + 1]; if (y.fy < '2010-12' || y.fy > '2024-12') continue;
    const hasNext = !!n && Math.abs(D(n.fy) - D(y.fy) - 365 * DAY) < 20 * DAY;
    const asof = hasNext ? n.d : addM(y.fy, 6); if (y.filed >= asof) { bump('filed too late'); continue; }
    if (asof > '2025-07-31') continue;
    if (!y.fl) { bump('no market value'); continue; }
    if (hasNext && !n.fl) { bump('no value at purchase'); continue; }
    const bkB = bk.find((d) => D(d) > D(asof) - 540 * DAY && d <= asof);
    if (bkB) { bump('already bankrupt'); continue; }
    // did the shares live through the bankruptcy (filing of a unit, or shareholders kept their shares)?
    let bkA: string | null = bk.find((d) => d > asof) || null;
    if (bkA) { const p = Yr.filter((z) => z.d <= bkA!).pop(), q = Yr.find((z) => D(z.d) > D(bkA!) + 60 * DAY); if (p && q) { const s = step(p, q); if (s != null && s > 0.15 && q.r! < 1.6 && q.r! > 0.6) { bkA = null; bump('shares lived on'); } } }
    let fate = 'here', fateAt: string | null = null;
    if (gone) { fateAt = [acq, dereg].filter(Boolean).sort()[0] || lastSeen; fate = acq ? 'bought' : foreign || succ ? 'moved' : owned ? 'bought' : 'quiet'; if (acq) fateAt = acq; }
    if (!hasNext && !bkA && (fate !== 'quiet' || lost)) { bump(`no value at purchase: ${fate}`); continue; }
    if (!hasNext && fate === 'quiet' && !bkA && fateAt! < asof) { bump('left before purchase'); continue; }
    const cap = hasNext ? n.fl! : y.fl;
    const ret: (number | null)[] = [], how: string[] = [];
    for (const h of [1, 2, 3, 5]) {
      const endT = addM(asof, 12 * h);
      if (endT > '2025-07-31') { ret.push(null); how.push('open'); continue; }
      if (bkA && D(bkA) <= D(endT)) { ret.push(-100); how.push('bankrupt'); continue; }
      let g: number | null = hasNext ? 1 : null, state = 'ok';
      if (hasNext) {
        const T = i + 1 + h; let e = Math.min(T, Yr.length - 1); state = T < Yr.length ? 'ok' : 'end';
        if (state === 'end') while (e > i + 1 && px[e] == null) e--;                                   // last value before it left
        const s = q(i + 1, e); if (s == null || (state === 'end' && sg[Yr.length - 1] !== sg[i + 1])) state = state === 'ok' && e > lastPx && gone && fate !== 'here' ? 'end' : 'gap';
        if (state === 'end') { const l = q(i + 1, lastPx); if (l == null || lastPx < i + 1) state = 'gap'; else g = l; } else if (s != null) g = s;
      }
      if (state === 'end' && lost) { ret.push(null); how.push('gap'); }
      else if (state === 'ok' && hasNext) { ret.push((g! - 1) * 100); how.push('ok'); }
      else if (state === 'gap') { ret.push(null); how.push('gap'); }
      else if (!gone) { ret.push(null); how.push('open'); }
      else if (fate === 'quiet') { ret.push(((g ?? 1) * 0.45 - 1) * 100); how.push('quiet'); }
      else { ret.push((g! - 1) * 100); how.push(fate); }
    }
    const fd = frames(j, cik, asof), now = new Date(D(asof)), f = usFigures(fd, cik, framePeriods(now), null);
    const mc = cap / 1e6, rev = f.revTTM, ni = f.niTTM ?? f.niFY;
    const row: any = { t: String(cik), n: sub.n, mc, px: 1, tvSec: sector(sic), ind: sub.sd || '', exch: ['NYSE'], ...f, fcfmTTM: f.fcfmFY,
      ps: rev && rev > 0 ? mc / rev : null, pe: ni && ni > 0 ? mc / ni : null, evRev: rev && rev > 0 && f.netDebt != null ? (mc + f.netDebt) / rev : null };
    const s0 = hasNext ? step(y, n) : null; if (s0 != null) row.perf1Y = (s0 - 1) * 100;
    const p = parseUSARow(tvRecordOf(row, 'US') as any); if (!p) { bump('not parsed'); continue; }
    const s = applyUSARanking([scoreUSARow(p)])[0];
    const fr: any = f.fr ? forensicRowFields('US', { at: f.fr.at, years: f.fr.years }, { marketCap: mc, lender: sic >= 6000 && sic < 6800, now: +now } as any) : {};
    out.push(JSON.stringify({ c: cik, n: sub.n, t: sub.t?.[0] || null, al: alive, sic, fy: y.fy, at: asof, cap: mc, rev, s: s.score, g: s.grade, cov: s.coverage, fsc: fr.fsc ?? null, r: ret, how, bk: bkA, fate, gr: f.revAYoY, qg: f.revQYoY, roce: f.roceFY, opm: f.opmTTM, fcf: f.fcfmFY, pe: row.pe, p1: row.perf1Y ?? null, bb: f.bb, de: f.de }));
  }
}
writeFileSync(`${B}rows-${part}.jsonl`, out.join('\n') + '\n'); console.log(names.length, out.length, JSON.stringify(stat));

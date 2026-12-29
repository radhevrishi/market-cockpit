// zzz1492 — step 2 of the chance study: reads chance-*.jsonl (step 1: chance.ts) and writes src/data/bets-chance.json.
//   node --import tsx scripts/bets-proof/chance-judge.ts <dir>
// A) From each state (uptrend × distance to the pivot): how often did a confirmed entry inside a full uptrend come within 20 / 60 sessions.
//    Days next to each other tell the same story, so a company counts once per state and 20-session block.
// B) After such an entry: higher after 60 / 120 / 250 sessions, ahead of the middle share of the same day, and doubled within 250 sessions,
//    each next to every share on the same days.
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import { chanceKey } from '../../src/lib/bets-chance';
const dir = process.argv[2], L = readdirSync(dir).filter((f) => /^chance-\d+\.jsonl$/.test(f)).flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; }, r1 = (v: number) => Math.round(v * 10) / 10;
const out: any = { made: '2026-12-29' };
for (const m of ['IN', 'US']) {
  const S = L.filter((x) => x.m === m), T: Record<string, { n: number; s: Set<string>; h20: number; n60: number; h60: number }> = {};
  const byDay = new Map<string, any[]>(); let lo = '9', hi = '0';
  for (const x of S) for (const r of x.rows) { if (!byDay.has(r[0])) byDay.set(r[0], []); byDay.get(r[0])!.push(r); if (r[0] < lo) lo = r[0]; if (r[0] > hi) hi = r[0]; }
  let aN = 0, aH = 0;
  const sig: Array<{ d: string; r: any[] }> = [];
  for (const x of S) {
    const R = x.rows, ok = (r: any[]) => r[2] === 'yes' && r[4] === 'yes', last: Record<string, number> = {}; let prev = -99, any = -99;
    for (let i = 0; i < R.length; i++) {
      const r = R[i];
      if (ok(r)) { if (i - prev > 20) sig.push({ d: r[0], r }); prev = i; continue; }
      if (i - any >= 20 && i + 20 < R.length) { any = i; aN++; if (R.slice(i + 1, i + 21).some(ok)) aH++; }
      const k = chanceKey(r[2], r[1], r[5], !!r[6]); if (last[k] != null && i - last[k] < 20) continue;
      if (i + 20 >= R.length) continue; last[k] = i;
      const c = (T[k] ??= { n: 0, s: new Set(), h20: 0, n60: 0, h60: 0 }); c.n++; c.s.add(x.t);
      if (R.slice(i + 1, i + 21).some(ok)) c.h20++;
      if (i + 60 < R.length) { c.n60++; if (R.slice(i + 1, i + 61).some(ok)) c.h60++; }
    }
  }
  // the usual chance: every company once per 20 sessions, whatever its state
  const states = Object.fromEntries(Object.entries(T).map(([k, c]) => [k, { n: c.n, co: c.s.size, p20: Math.round((100 * c.h20) / c.n), p60: c.n60 ? Math.round((100 * c.h60) / c.n60) : null }]));
  const after: any = {};
  for (const [name, j] of [['60', 8], ['120', 9], ['250', 10]] as const) {
    let n = 0, up = 0, beat = 0, bUp = 0, bN = 0; const v: number[] = [], bm: number[] = [];
    for (const s of sig) { const f = s.r[j]; if (f == null) continue; const D = byDay.get(s.d)!.map((r) => r[j]).filter((q: any) => q != null); if (D.length < 50) continue; const mm = med(D);
      n++; if (f > 0) up++; if (f > mm) beat++; v.push(f); bm.push(mm); bUp += D.filter((q: number) => q > 0).length / D.length; bN++; }
    after[name] = { n, up: Math.round((100 * up) / n), upAll: Math.round((100 * bUp) / bN), beat: Math.round((100 * beat) / n), mid: r1(med(v)), midAll: r1(med(bm)) };
  }
  let n = 0, dbl = 0, dA = 0; for (const s of sig) { const f = s.r[11]; if (f == null || s.r[10] == null) continue; const D = byDay.get(s.d)!.filter((r) => r[10] != null && r[11] != null); if (D.length < 50) continue; n++; if (f >= 100) dbl++; dA += D.filter((r) => r[11] >= 100).length / D.length; }
  out[m] = { shares: S.length, from: lo, to: hi, all20: r1((100 * aH) / aN), states, signals: sig.length, after, doubled: { n, p: r1((100 * dbl) / n), all: r1((100 * dA) / n) } };
}
writeFileSync(new URL('../../src/data/bets-chance.json', import.meta.url), JSON.stringify(out, null, 1) + '\n'); console.log(JSON.stringify(out, null, 0));

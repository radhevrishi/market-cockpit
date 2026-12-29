// zzz1490 — reads the events of replay.ts and writes src/data/bets-proof.json: the entry rules step by step against the middle small or mid cap
// of the same day (the average would be unfair: a few big winners lift it above most shares), and three ways to exit on the same purchases. After costs. Run: node --import tsx scripts/bets-proof/judge.ts <folder>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gapInterval, medianOf, statusOf, type Case } from '../../src/lib/signal-stats';
import { CHART_RULES as R } from '../../src/lib/bets-chart';
import { ROUND_TRIP_COST } from '../../src/lib/screener/strong-history';
const dir = process.argv[2], rows: any[] = [];
const sum = new Map<string, number[][]>();
for (const f of readdirSync(dir).filter((x) => /^events-\d\.jsonl$/.test(x))) for (const l of readFileSync(`${dir}/${f}`, 'utf8').split('\n')) {
  if (!l) continue; const j = JSON.parse(l);
  if (j.k === 'e') { rows.push(j); continue; }
  const k = `${j.m}|${j.d}`; let a = sum.get(k); if (!a) sum.set(k, a = [[], [], []]);
  j.f.forEach((v: number | null, i: number) => { if (v != null) a![i].push(v); });
}
const mid = new Map([...sum].map(([k, a]) => [k, a.map((v) => (v.length < 50 ? null : { med: medianOf(v)!, avg: v.reduce((x, y) => x + y, 0) / v.length }))]));
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN), r1 = (v: number) => Math.round(v * 10) / 10;
const buyable = (e: any) => !e.late && !e.gapdn, full = (e: any) => e.up && e.vol && e.cl && e.sc >= R.score;
const STEPS: Array<[string, string, (e: any) => boolean]> = [
  ['any', 'Every close above a marked pivot', () => true],
  ['trend', 'In an uptrend (price, both averages, strength)', (e) => e.up],
  ['volume', 'Uptrend, volume 1.5 times average and a strong close', (e) => e.up && e.vol && e.cl],
  ['novolume', 'Uptrend, but volume or close not confirmed', (e) => e.up && !(e.vol && e.cl)],
  ['score', 'Volume and close confirmed, and Volume Score 70 or more', full],
  ['all', 'All rules: also a quiet base, at most 3% above, stop within 8%', (e) => full(e) && e.dry && buyable(e) && e.risk > 0 && e.risk <= R.maxStop],
];
const out: any = { made: new Date().toISOString().slice(0, 10), markets: {} };
for (const m of ['IN', 'US'] as const) {
  const E = rows.filter((e) => e.m === m).sort((a, b) => a.d.localeCompare(b.d)), cost = ROUND_TRIP_COST[m];
  const against = (k: 'med' | 'avg') => (e: any, i: number): number | null => { const a = mid.get(`${m}|${e.d}`)?.[i]; return e.f[i] == null || !a ? null : e.f[i] - a[k] - cost; };
  const ex = against('med'), exAvg = against('avg');
  const steps = STEPS.map(([id, name, f]) => {
    const S = E.filter(f), h = [0, 1, 2].map((i) => {
      const cs: Case[] = S.flatMap((e): Case[] => { const v = ex(e, i); return v == null ? [] : [[Math.floor(Date.parse(e.d) / 86_400_000), v]]; });
      const v = cs.map((c) => c[1]), iv = gapInterval(cs, null);
      const w = S.flatMap((e) => exAvg(e, i) ?? []);
      return { n: v.length, /** average result less the average share */ avg: w.length ? r1(mean(w)) : null, med: v.length ? r1(medianOf(v)!) : null, ahead: v.length ? Math.round((100 * v.filter((x) => x > 0).length) / v.length) : null, lo: iv ? r1(iv.lo) : null, hi: iv ? r1(iv.hi) : null, st: statusOf(v.length, iv) };
    });
    return { id, name, n: S.length, h };
  });
  const T = E.filter((e) => e.up && buyable(e) && e.ends.hold), exits = ['hold', 'site', 'pdf', 'week', 'hold+stop', 'site+stop', 'pdf+stop', 'week+stop'].map((id) => {
    const v = T.map((e) => e.ends[id][0] - cost).sort((a, b) => a - b), d = T.map((e) => e.ends[id][1]);
    return { id, n: v.length, avg: r1(mean(v)), med: r1(medianOf(v)!), worst: r1(v[Math.floor(v.length * 0.05)]), big: r1((100 * v.filter((x) => x >= 100).length) / v.length), days: Math.round(mean(d)) };
  });
  out.markets[m] = { stocks: new Set(E.map((e) => e.t)).size, from: E[0].d, to: E[E.length - 1].d, cost, steps, exits, bases: ['cup', 'cup_handle', 'flat_base', 'vcp'].map((id) => { const v = E.filter((e) => e.up && e.id === id).flatMap((e) => ex(e, 1) ?? []); return { id, n: v.length, med: v.length ? r1(medianOf(v)!) : null }; }) };
}
writeFileSync('src/data/bets-proof.json', `${JSON.stringify(out, null, 1)}\n`);
for (const m of ['IN', 'US']) { const x = out.markets[m]; console.log(m, x.stocks, x.from, x.to, JSON.stringify(x.bases)); for (const s of x.steps) console.log(s.id, s.n, s.h.map((h: any) => `n${h.n} avg ${h.avg} med ${h.med} [${h.lo},${h.hi}] ${h.st}`).join(' | ')); for (const e of x.exits) console.log(JSON.stringify(e)); }

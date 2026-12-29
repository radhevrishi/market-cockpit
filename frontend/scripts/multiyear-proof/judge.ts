// zzz1501 — reads the events of replay.ts and writes scripts/multiyear-proof/result.json: what multi-year break-outs did against the MIDDLE share of the
// same market in the same week (the average would be lifted by a few big winners), after trading costs. Run: node --import tsx scripts/multiyear-proof/judge.ts <folder>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gapInterval, medianOf, type Case } from '../../src/lib/signal-stats';
import { ROUND_TRIP_COST } from '../../src/lib/screener/strong-history';
const dir = process.argv[2], rows: any[] = [], sum = new Map<string, number[][]>();
const wk = (d: string) => Math.floor((Date.parse(d) / 86_400_000 + 3) / 7);
for (const f of readdirSync(dir).filter((x) => /^events-\d\.jsonl$/.test(x))) for (const l of readFileSync(`${dir}/${f}`, 'utf8').split('\n')) {
  if (!l) continue; const j = JSON.parse(l);
  if (j.k !== 'd') { rows.push(j); continue; }
  const k = `${j.m}|${wk(j.d)}`; let a = sum.get(k); if (!a) sum.set(k, a = [[], [], []]);
  j.f.forEach((v: number | null, i: number) => { if (v != null) a![i].push(v); });
}
const mid = new Map([...sum].map(([k, a]) => [k, a.map((v) => (v.length < 40 ? null : medianOf(v)!))]));
const r1 = (v: number) => Math.round(v * 10) / 10;
const GROUPS: Array<[string, string, (e: any) => boolean]> = [
  ['break', 'Break-out from a multi-year base', (e) => e.k === 'b'],
  ['break3', 'the same, all three timeframes agree', (e) => e.k === 'b' && e.tf === 3],
  ['break2', 'the same, two of three agree', (e) => e.k === 'b' && e.tf === 2],
  ['vol', 'the same, volume 1.5 times average or more on the day', (e) => e.k === 'b' && e.x >= 1.5],
  ['novol', 'the same, less volume', (e) => e.k === 'b' && e.x != null && e.x < 1.5],
  ['high', 'score 80 or more', (e) => e.k === 'b' && e.s >= 80],
  ['low', 'score under 80', (e) => e.k === 'b' && e.s < 80],
  ['plain', 'A new three-year high without such a base', (e) => e.k === 'h'],
  ['near', 'Close to the break-out (8% or less under)', (e) => e.k === 'i' && e.st === 2],
  ['inside', 'Inside the base', (e) => e.k === 'i' && e.st === 1],
];
const out: any = { made: new Date().toISOString().slice(0, 10), horizons: [60, 120, 250], markets: {} };
for (const m of ['IN', 'US'] as const) {
  const E = rows.filter((e) => e.m === m).sort((a, b) => a.d.localeCompare(b.d));
  out.markets[m] = { stocks: new Set(E.map((e) => e.t)).size, from: E[0].d, to: E[E.length - 1].d, cost: ROUND_TRIP_COST[m], groups: GROUPS.map(([id, name, f]) => ({ id, name, h: [0, 1, 2].map((i) => {
    const cs = E.filter(f).flatMap((e): Case[] => { const a = mid.get(`${m}|${wk(e.d)}`)?.[i]; return e.f[i] == null || a == null ? [] : [[Math.floor(Date.parse(e.d) / 86_400_000), e.f[i] - a - ROUND_TRIP_COST[m]]]; });
    const v = cs.map((c) => c[1]), iv = gapInterval(cs, null) as any;
    return { n: v.length, med: v.length ? r1(medianOf(v)!) : null, avg: v.length ? r1(v.reduce((x, y) => x + y, 0) / v.length) : null, ahead: v.length ? Math.round((100 * v.filter((x) => x > 0).length) / v.length) : null, lo: iv?.lo != null ? r1(iv.lo) : null, hi: iv?.hi != null ? r1(iv.hi) : null };
  }) })) };
}
writeFileSync('scripts/multiyear-proof/result.json', `${JSON.stringify(out, null, 1)}\n`);
for (const m of ['IN', 'US']) { const x = out.markets[m]; console.log(m, x.stocks, x.from, x.to); for (const g of x.groups) console.log(g.id.padEnd(7), g.h.map((h: any) => `n${h.n} med ${h.med} avg ${h.avg} [${h.lo},${h.hi}] ahead ${h.ahead}%`).join(' | ')); }

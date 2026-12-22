// zzz1434 — step 2 for the Command Center buy score: does a higher grade do better on past dates than the average company of the same day?
// Run (from frontend/, after replay.ts): node --import tsx scripts/screen-proof/score.ts <folder> [other buy-score.ts to compare] → prints JSON.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buyScore } from '../../src/lib/command-center/buy-score';
import { applyRsRating } from '../../src/lib/screener/pine';

const [dir, other] = process.argv.slice(2);
const CAP = { IN: [300, 30000], US: [200, 10000] } as const, TRADED = { IN: 1, US: 2 }, PRICE = { IN: 20, US: 2 };
type Row = { g: string; m: 'IN' | 'US'; f20: number | null; f60: number | null; r: any };
const rows: Row[] = readdirSync(dir).filter((f) => /^rows-\d+\.jsonl$/.test(f)).flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))
  .filter((x: Row) => x.r.mc >= CAP[x.m][0] && x.r.mc <= CAP[x.m][1] && x.r.px >= PRICE[x.m] && x.r['adv$'] >= TRADED[x.m]);
const days = new Map<string, Row[]>(); for (const x of rows) { const k = `${x.m}|${x.g}`; days.set(k, [...(days.get(k) ?? []), x]); }
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const mid = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const rankOf = (a: number[]) => { const o = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = new Array(a.length); for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2; i = j + 1; } return r as number[]; };
const corr = (a: number[], b: number[]) => { const x = avg(a), y = avg(b); let n = 0, p = 0, q = 0; a.forEach((v, i) => { n += (v - x) * (b[i] - y); p += (v - x) ** 2; q += (b[i] - y) ** 2; }); return n / Math.sqrt(p * q); };
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

function run(score: typeof buyScore) {
  const out: any = {};
  for (const m of ['IN', 'US'] as const) for (const h of [20, 60] as const) {
    const links: number[] = [], top: number[] = [], topBeat: number[] = [], g: Record<string, { ex: number[]; beat: number[]; n: number }> = {};
    for (const [k, day] of days) {
      if (!k.startsWith(m)) continue;
      const rs = day.map((x) => ({ ...x.r })), raw = new Map(rs.map((r) => [r.t, r.rsRaw])); applyRsRating(rs, (t) => raw.get(t));
      const xs = day.map((x, i) => ({ f: h === 20 ? x.f20 : x.f60, b: score(rs[i], rs[i].rsR ?? null, new Date(`${x.g}T23:30:00Z`)) })).filter((x): x is { f: number; b: any } => typeof x.f === 'number');
      if (xs.length < 60) continue;
      const f = xs.map((x) => x.f), mean = avg(f), middle = mid(f), s = xs.map((x) => x.b.score as number);
      links.push(corr(rankOf(s), rankOf(f)));
      const best = [...xs].sort((a, b) => b.b.score - a.b.score).slice(0, Math.round(xs.length / 5));
      top.push(avg(best.map((x) => x.f)) - mean); topBeat.push(avg(best.map((x) => (x.f > middle ? 1 : 0))));
      for (const L of ['A', 'B', 'C', 'D']) { const q = xs.filter((x) => x.b.grade === L); if (!q.length) continue; const z = (g[L] ??= { ex: [], beat: [], n: 0 }); z.n += q.length; z.ex.push(...q.map((x) => x.f - mean)); z.beat.push(...q.map((x) => (x.f > middle ? 1 : 0))); }
    }
    // dates are 20 sessions apart, so 60-session returns overlap three times: the range uses a third of the dates
    const eff = links.length / (h / 20), l = avg(links), sd = Math.sqrt(avg(links.map((x) => (x - l) ** 2)));
    out[`${m}${h}`] = { dates: links.length, link: round(l, 3), linkRange: [round(l - 2 * sd / Math.sqrt(eff), 3), round(l + 2 * sd / Math.sqrt(eff), 3)], topFifth: round(avg(top)), topFifthBeat: Math.round(avg(topBeat) * 100),
      grades: Object.fromEntries(Object.entries(g).map(([L, z]) => [L, { n: z.n, ex: round(avg(z.ex)), beat: Math.round(avg(z.beat) * 100) }])) };
  }
  return out;
}
const names = new Set(rows.map((x) => `${x.m}|${x.r.t}`)), ds = [...new Set(rows.map((x) => x.g))].sort();
const answer: any = { companies: { IN: [...names].filter((x) => x.startsWith('IN')).length, US: [...names].filter((x) => x.startsWith('US')).length }, from: ds[0], to: ds.at(-1), now: run(buyScore) };
void (async () => {
  if (other) answer.other = run((await import(pathToFileURL(resolve(other)).href)).buyScore);
  console.log(JSON.stringify(answer));
})();

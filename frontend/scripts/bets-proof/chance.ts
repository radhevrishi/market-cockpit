// zzz1492 — step 1 of the chances shown on "Multibagger Bets": the live chart reading (lib/bets-chart readChart) on every past day of the study shares.
// Run (from frontend/): for p in 0 1 2 3; do node --import tsx scripts/bets-proof/chance.ts <folder> $p 4 & done; wait; then chance-judge.ts <folder>
// Same folder as replay.ts. One line a share and day: d, setup, trend, base, buy, distance to the pivot %, then the return after 20 / 60 / 120 / 250
// sessions bought at the next open, and the best close within 250 sessions.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { baseAt, readChart, type Base, type BetMarket, type DayBar } from '../../src/lib/bets-chart';
import { applyNseHolidayBlob } from '../../src/lib/market-hours';

const [dir, part, parts, max] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5] || 1e9)];
const load = (m: string, t: string): DayBar[] | null => {
  const f = `${dir}/bars/${m}_${t}.json`; if (!existsSync(f)) return null;
  try { const x = JSON.parse(readFileSync(f, 'utf8')).bars; return x.t.map((v: number, i: number) => ({ d: new Date(v).toISOString().slice(0, 10), o: x.o[i], h: x.h[i], l: x.l[i], c: x.c[i], v: x.v[i] || 0 })).filter((z: DayBar) => z.o > 0 && z.h > 0 && z.l > 0 && z.c > 0); } catch { return null; }
};
// holidays of the years before 2026, as in replay.ts
{ const have = new Set(load('IN', 'NIFTYBEES')!.map((x) => x.d)), ds = [...have].sort(), years: Record<string, string[]> = {};
  for (let k = Date.parse(ds[0]); k < Date.parse(ds[ds.length - 1]); k += 86_400_000) { const x = new Date(k), d = x.toISOString().slice(0, 10); if (x.getUTCDay() % 6 && !have.has(d)) (years[d.slice(0, 4)] ??= []).push(d); }
  applyNseHolidayBlob({ updatedAt: '', source: 'index fund', years }); }
const out: string[] = []; let done = 0;
for (const m of ['IN', 'US'] as BetMarket[]) {
  const ix = new Map(load(m, m === 'IN' ? 'NIFTYBEES' : 'SPY')!.map((x) => [x.d, x.c])), names: Array<{ t: string }> = JSON.parse(readFileSync(`${dir}/meta.json`, 'utf8'))[m];
  for (let q = part; q < names.length && done < max; q += parts) {
    const t = names[q].t, b = load(m, t); if (!b || b.length < 330) continue; done++;
    const memo = new Map<number, Base | null>(), rows: unknown[] = [];
    // readChart sees at most the last 640 bars; `s` = where they start, so a base found once is kept under its own day
    for (let i = 260; i < b.length - 1; i++) {
      const s = Math.max(0, i - 639), cut = b.slice(s, i + 1);
      const r = readChart(cut, ix, m, (z, k) => { const day = s + k; if (!memo.has(day)) memo.set(day, baseAt(z, k)); const v = memo.get(day)!; return v ? { ...v, at: k } : null; }); if (!r) continue;
      const en = b[i + 1].o, f = (h: number) => (i + h < b.length ? Math.round((b[i + h].c / en - 1) * 1000) / 10 : null);
      let top: number | null = null; if (i + 250 < b.length) { let hi = 0; for (let k = i + 1; k <= i + 250; k++) hi = Math.max(hi, b[k].c); top = Math.round((hi / en - 1) * 1000) / 10; }
      rows.push([b[i].d, r.setup, r.trend, r.baseState, r.buy, r.toPivot, r.heavyBreak ? 1 : 0, f(20), f(60), f(120), f(250), top]);
    }
    out.push(JSON.stringify({ m, t, rows }));
  }
}
writeFileSync(`${dir}/chance-${part}.jsonl`, out.join('\n'));
console.log(part, done);

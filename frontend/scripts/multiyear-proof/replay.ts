// zzz1501 — test of the multi-year base rules on past prices, with the live code (lib/screener/multiyear-base.ts).
// Run (from frontend/): for p in 0 1 2 3; do node --import tsx scripts/multiyear-proof/replay.ts <folder> $p 4 & done; wait; then judge.ts <folder>
// <folder>/bars/<MARKET>_<TICKER>.json = answers of /api/v1/chart (range max, daily, price); <folder>/<MARKET>.names.json = tickers drawn at
// random from today's companies above ₹1,000 Cr / $110M (companies that failed since are therefore missing).
// Each day reads only the ten years before it, as the screener does. Buy at the next day's open.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { multiyearBase } from '../../src/lib/screener/multiyear-base';
import { adjustIndiaGapsDaily, type DailyBars } from '../../src/lib/screener/tech';

const [dir, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])], HZ = [60, 120, 250], THREE = 756, FRESH = 65, HIST = 3675 * 86_400_000;
const out: string[] = [];
for (const m of ['IN', 'US'] as const) {
  const names: string[] = JSON.parse(readFileSync(`${dir}/${m}.names.json`, 'utf8'));
  for (let q = part; q < names.length; q += parts) {
    const f = `${dir}/bars/${m}_${names[q]}.json`; if (!existsSync(f)) continue;
    const x = JSON.parse(readFileSync(f, 'utf8')).bars, ok = x.t.map((_: number, i: number) => i).filter((i: number) => x.o[i] > 0 && x.c[i] > 0);
    const raw: DailyBars = { d: ok.map((i: number) => new Date(x.t[i]).toISOString().slice(0, 10)), o: ok.map((i: number) => x.o[i]), h: ok.map((i: number) => x.h[i]), l: ok.map((i: number) => x.l[i]), c: ok.map((i: number) => x.c[i]), v: ok.map((i: number) => x.v[i] || 0) };
    const b = m === 'IN' ? adjustIndiaGapsDaily(raw).bars : raw, n = b.c.length;
    if (n < THREE + FRESH + 60) continue;
    const time = b.d.map((d) => Date.parse(d));
    const fwd = (i: number) => HZ.map((h) => (i + h < n && b.o[i + 1] > 0 ? Math.round((b.c[i + h] / b.o[i + 1] - 1) * 1e4) / 100 : null));
    let lastHigh = -999;
    for (let i = THREE; i < n - 61; i++) {
      if (b.d[i] < '2010-01-01') continue;
      if (i % 5 === 0) out.push(JSON.stringify({ k: 'd', m, d: b.d[i], f: fwd(i) }));
      let hi = 0; for (let k = i - THREE; k < i; k++) if (b.c[k] > hi) hi = b.c[k];
      const isHigh = b.c[i] > hi, first = isHigh && i - lastHigh > FRESH;
      if (isHigh) lastHigh = i;
      if (!first && i % 20) continue;
      let s = 0; while (time[i] - time[s] > HIST) s++;
      const cut: DailyBars = { d: b.d.slice(s, i + 1), o: b.o.slice(s, i + 1), h: b.h.slice(s, i + 1), l: b.l.slice(s, i + 1), c: b.c.slice(s, i + 1), v: b.v.slice(s, i + 1) };
      const r = multiyearBase(cut, b.d[i]);
      const e = { m, t: names[q], d: b.d[i], f: fwd(i) };
      if (first) out.push(JSON.stringify(r?.stage === 3 && r.brokeAgo === 0 ? { k: 'b', ...e, s: r.score, tf: Number(r.D) + Number(r.W) + Number(r.M), y: r.years, dp: r.depth, x: r.brokeVol ?? null } : { k: 'h', ...e }));
      else if (r && r.stage < 3) out.push(JSON.stringify({ k: 'i', ...e, s: r.score, st: r.stage, tf: Number(r.D) + Number(r.W) + Number(r.M) }));
    }
  }
}
writeFileSync(`${dir}/events-${part}.jsonl`, out.join('\n') + '\n');

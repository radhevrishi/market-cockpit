// zzz1432 — step 1 of the screen test: every company's screener row as it stood on past dates, made with the live code (techEntry, RS line).
// Run (from frontend/): for p in 0 1 2 3; do node --import tsx scripts/screen-proof/replay.ts <folder> $p 4 & done; wait
// <folder>/bars/<MARKET>_<TICKER>.json = answers of /api/v1/chart (5 years, daily); <folder>/meta.json = {IN:[{t,mc,px,ind}],US:[…]}.
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { techEntry, rowPatternFields, rowTvFields } from '../../src/lib/screener/pine';
import { rsLineFigures } from '../../src/lib/screener/rs-line';
import { benchWeekly } from '../../src/lib/stage-analysis';
import type { DailyBars } from '../../src/lib/screener/tech';

const [dir, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
export const PERIODS = 36, STEP = 20;
const INDEX = { IN: 'NIFTYBEES', US: 'SPY' } as const;
const load = (m: string, t: string): { b: DailyBars; first: number | null } | null => {
  const f = `${dir}/bars/${m}_${t}.json`; if (!existsSync(f)) return null;
  const j = JSON.parse(readFileSync(f, 'utf8')), x = j.bars; if (!x?.t?.length) return null;
  return { b: { d: x.t.map((v: number) => new Date(v).toISOString().slice(0, 10)), o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }, first: j.firstTradeT ? j.firstTradeT / 1000 : null };
};
const cut = (b: DailyBars, n: number): DailyBars => ({ d: b.d.slice(0, n), o: b.o.slice(0, n), h: b.h.slice(0, n), l: b.l.slice(0, n), c: b.c.slice(0, n), v: b.v.slice(0, n) });
const today = new Date().toISOString().slice(0, 10), meta = JSON.parse(readFileSync(`${dir}/meta.json`, 'utf8')), out = createWriteStream(`${dir}/rows-${part}.jsonl`);
for (const m of ['US', 'IN'] as const) {
  const ix = load(m, INDEX[m])!.b, last = ix.d[ix.d.length - 1] === today ? ix.d.length - 2 : ix.d.length - 1;   // completed sessions only
  const bench = new Map(ix.d.map((d, i) => [d, ix.c[i]])), dates = Array.from({ length: PERIODS }, (_, k) => last - STEP * (k + 1));
  const weekly = new Map(dates.map((i) => [i, benchWeekly(ix.d.slice(0, i + 1), ix.c.slice(0, i + 1))]));
  meta[m].forEach((x: any, n: number) => {
    if (n % parts !== part) return;
    const got = load(m, x.t); if (!got) return;
    const { b, first } = got, at = new Map(b.d.map((d, i) => [d, i])), end = at.get(ix.d[last]) ?? b.d.length - 1;
    for (const g of dates) {
      const i = at.get(ix.d[g]); if (i == null || i < 260) continue;
      const s = cut(b, i + 1), now = new Date(Date.parse(`${ix.d[g]}T23:30:00Z`)), c = b.c[i];
      const tf: any = techEntry(s, first, false, weekly.get(g), { market: m, now });
      let v30 = 0; for (let k = i - 29; k <= i; k++) v30 += b.v[k] || 0;
      const hi = Math.max(...b.h.slice(i - 251, i + 1));
      const fwd = (h: number) => { const j = i + h; if (j > end || !(b.o[i + 1] > 0) || !(b.c[j] > 0)) return null; const z = at.get(ix.d[Math.min(g + h + 3, ix.d.length - 1)]); return z != null && z < j ? null : Math.round((b.c[j] / b.o[i + 1] - 1) * 1000) / 10; };
      const { pat, patW, patM, scan, scanW, scanM, patLive, scanLive, cc, ...rest } = tf; void [pat, patW, patM, scan, scanW, scanM, patLive, scanLive, cc];
      out.write(JSON.stringify({ g: ix.d[g], m, f20: fwd(20), f60: fwd(60), r: { ...rest, t: x.t, ind: x.ind, mc: Math.round(x.mc * (c / x.px) * 10) / 10, px: c, avgVol30: v30 / 30, hi52: hi, ...rowPatternFields(tf), ...rowTvFields(tf, m), ...rsLineFigures(s, bench) } }) + '\n');
    }
  });
}
out.end();

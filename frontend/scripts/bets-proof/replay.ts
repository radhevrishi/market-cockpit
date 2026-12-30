// zzz1490 — test of the entry and exit rules behind "Multibagger Bets" on past prices, with the live code (lib/bets-chart).
// Run (from frontend/): for p in 0 1 2 3; do node --import tsx scripts/bets-proof/replay.ts <folder> $p 4 & done; wait; then judge.ts <folder>
// <folder>/bars/<MARKET>_<TICKER>.json = answers of /api/v1/chart (5 years, daily, price); <folder>/meta.json = {IN:[{t}],US:[{t}]}, drawn at random
// from today's small and mid caps (so companies that failed are missing). The pivot is marked every 5 sessions, a breakout counts from the next day.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { CHART_RULES as R, baseAt, emaOf, signalOn, stopBefore, type Base, type BetMarket, type DayBar } from '../../src/lib/bets-chart';
import { exitRule } from '../../src/lib/exit-rule';
import { applyNseHolidayBlob } from '../../src/lib/market-hours';

const [dir, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])], HOLD = 250;
const load = (m: string, t: string): DayBar[] | null => {
  const f = `${dir}/bars/${m}_${t}.json`; if (!existsSync(f)) return null;
  try { const x = JSON.parse(readFileSync(f, 'utf8')).bars; const b = x.t.map((v: number, i: number) => ({ d: new Date(v).toISOString().slice(0, 10), o: x.o[i], h: x.h[i], l: x.l[i], c: x.c[i], v: x.v[i] || 0 })).filter((z: DayBar) => z.o > 0 && z.h > 0 && z.l > 0 && z.c > 0); return b.slice(0, -1); } catch { return null; }
};
const out = `${dir}/events-${part}.jsonl`; writeFileSync(out, '');
/** share price path of the money after an exit: cash. All three rules also carry the first stop when `first` is given. */
type Exit = { at: number; px: number } | null;
const firstStop = (b: DayBar[], i: number, stop: number): Exit => { for (let k = i; k < Math.min(b.length, i + HOLD); k++) if (b[k].l <= stop) return { at: k, px: Math.min(b[k].o, stop) }; return null; };
function pdfExit(b: DayBar[], e50: number[], e200: number[], i: number): Exit {
  let n = 0, line: number[] | null = null, level: number | null = null;
  for (let k = i; k < Math.min(b.length, i + HOLD); k++) {
    if (level != null) { if (b[k].l <= level) return { at: k, px: Math.min(b[k].o, level) }; continue; }
    if (n === 0) line = b[k].c >= e200[k] * (1 + R.extended / 100) || line === e50 ? e50 : e200;
    if (b[k].c < line![k]) { if (++n === 3) level = b[k].l; } else n = 0;
  }
  return null;
}
function weeklyExit(b: DayBar[], e50: number[], e200: number[], i: number): Exit {
  const wk = (d: string) => Math.floor((Date.parse(d) / 86_400_000 + 3) / 7);
  let n = 0, line = e200;
  for (let k = i; k < Math.min(b.length - 1, i + HOLD); k++) {
    if (wk(b[k].d) === wk(b[k + 1].d)) continue;
    if (b[k].c >= e200[k] * (1 + R.extended / 100)) line = e50;
    if (b[k].c < line[k]) { if (++n === 4) return { at: k, px: b[k].c }; } else n = 0;
  }
  return null;
}
const earlier = (a: Exit, b: Exit): Exit => (!a ? b : !b ? a : a.at <= b.at ? a : b);
// The site keeps the Indian holidays of 2026 on; for the years before, a weekday without a price of the index fund was a holiday. Without this the
// Volume Score sees gaps and stays empty for most of 2023–2025.
{ const have = new Set(load('IN', 'NIFTYBEES')!.map((x) => x.d)), ds = [...have].sort(), years: Record<string, string[]> = {};
  for (let k = Date.parse(ds[0]); k < Date.parse(ds[ds.length - 1]); k += 86_400_000) { const x = new Date(k), d = x.toISOString().slice(0, 10); if (x.getUTCDay() % 6 && !have.has(d)) (years[d.slice(0, 4)] ??= []).push(d); }
  applyNseHolidayBlob({ updatedAt: '', source: 'index fund', years }); }
for (const m of ['IN', 'US'] as BetMarket[]) {
  const ix = new Map(load(m, m === 'IN' ? 'NIFTYBEES' : 'SPY')!.map((x) => [x.d, x.c]));
  const names: Array<{ t: string }> = JSON.parse(readFileSync(`${dir}/meta.json`, 'utf8'))[m];
  for (let q = part; q < names.length; q += parts) {
    const t = names[q].t, b = load(m, t); if (!b || b.length < 330) continue;
    const c = b.map((x) => x.c), e50 = emaOf(c, 50), e200 = emaOf(c, 200), lines: string[] = [];
    // every stock on every 5th session = the comparison: what an ordinary day in the same kind of company gave
    const fwd = (i: number, h: number) => (i + h < b.length ? Math.round((c[i + h] / b[i + 1].o - 1) * 1e4) / 100 : null);
    for (let i = 260; i < b.length - 1; i++) lines.push(JSON.stringify({ k: 'd', m, d: b[i].d, f: [20, 60, 120].map((h) => fwd(i, h)) }));
    const sells = exitRule(b.map((x) => ({ t: Date.parse(x.d), o: x.o, h: x.h, l: x.l, c: x.c }))).history;
    let base: Base | null = null, used = -99;
    for (let i = 260; i < b.length - 1; i++) {
      if (base && c[i] > base.pivot) {
        if (i - used >= 10) {
          const s = signalOn(b, i, m, true), k = i - R.rising, a = ix.get(b[i].d), z = ix.get(b[k].d), stop = stopBefore(b, i), en = b[i + 1].o, pv = base.pivot;
          if (stop == null || !Number.isFinite(stop) || !Number.isFinite(en) || en<=0) continue;
          const up = c[i] > e50[i] && e50[i] > e200[i] && e50[i] > e50[k] && e200[i] > e200[k] && !!a && !!z && c[i] / c[k] > a / z;
          const near = b[i].v > 0 ? b.slice(Math.max(0, i - 10), i).reduce((x, y) => x + y.v, 0) / 10 / (b.slice(Math.max(0, i - 60), i - 10).reduce((x, y) => x + y.v, 0) / 50) : 9;
          const ends: Record<string, [number, number] | null> = {};
          if (up && i + HOLD < b.length) {
            const j = i + 1, own = sells.find((x) => x.date > b[i].d), oi = own ? b.findIndex((x) => x.d === own.date) : -1, st = firstStop(b, j, stop);
            const E: Record<string, Exit> = { hold: null, site: oi >= 0 && oi < j + HOLD ? { at: oi, px: c[oi] } : null, pdf: pdfExit(b, e50, e200, j), week: weeklyExit(b, e50, e200, j) };
            for (const [n, x] of Object.entries(E)) for (const [nn, y] of [[n, x], [`${n}+stop`, earlier(x, st)]] as Array<[string, Exit]>) ends[nn] = [Math.round(((y ? y.px : c[i + HOLD]) / en - 1) * 1e4) / 100, y ? y.at - i : HOLD];
          }
          lines.push(JSON.stringify({ k: 'e', m, t, d: b[i].d, id: base.id, up, vol: s.volX != null && s.volX >= R.volX, x: s.volX, cl: s.close != null && s.close >= 75, sc: s.score, dry: near <= R.dry, late: en > pv * (1 + R.maxAbove), gapdn: en <= pv, risk: Math.round((1 - stop / en) * 1e3) / 10, f: [20, 60, 120].map((h) => fwd(i, h)), ends }));
          used = i;
        }
        base = null;
      }
      if (i % 5 === 0) { const n = baseAt(b, i); if (n) base = n; else if (base && i - base.at > 30) base = null; }
    }
    appendFileSync(out, lines.join('\n') + '\n');
  }
}


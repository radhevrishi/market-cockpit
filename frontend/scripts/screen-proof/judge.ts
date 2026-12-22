// zzz1432 — step 2 of the screen test: run every price-only screen on the past rows and compare its names with all companies of that day.
// Run: node --import tsx scripts/screen-proof/judge.ts <folder>   → src/data/screen-proof.json
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { applyRsRating, applyTraderSetups, runPineFull } from '../../src/lib/screener/pine';
import { BUILT_IN_PINE_SCREENS } from '../../src/lib/screener/pine-presets';
import { buildRsScan, matchesPreset, PRESETS } from '../../src/lib/rs-scanner/core';
import { CC_SCREENS, runCc } from '../../src/lib/command-center/screens';
import { judge, type Basket } from '../../src/lib/screen-proof';

const dir = process.argv[2], CAP = { IN: [300, 30_000], US: [200, 10_000] } as const, TRADED = { IN: 1, US: 2 } as const, PX = { IN: 20, US: 2 } as const;
type Row = { g: string; m: 'IN' | 'US'; f20: number | null; f60: number | null; r: any };
const all: Row[] = readdirSync(dir).filter((f) => /^rows-\d+\.jsonl$/.test(f)).flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const res: any = { v: 1, at: new Date().toISOString().slice(0, 10), markets: {} };
for (const m of ['IN', 'US'] as const) {
  const rows = all.filter((x) => x.m === m && x.r.mc >= CAP[m][0] && x.r.mc <= CAP[m][1] && x.r.px >= PX[m] && x.r['adv$'] >= TRADED[m]);
  const days = [...new Set(rows.map((x) => x.g))].sort(), lists = new Map<string, { name: string; bear: boolean; b20: Basket[]; b60: Basket[] }>(), skipped = new Set<string>();
  const fifths = new Map<string, { b20: Basket[]; b60: Basket[] }>();
  let cases = 0;
  for (const g of days) {
    const day = rows.filter((x) => x.g === g); if (day.length < 150) continue;
    cases += day.length;
    const rs = day.map((x) => x.r), byT = new Map(day.map((x) => [x.r.t, x])), now = new Date(`${g}T23:30:00Z`);
    applyRsRating(rs, (t) => byT.get(t)!.r.rsRaw); applyTraderSetups(rs, (t) => byT.get(t)!.r);
    // a move above +150% counts as +150%, so that one share cannot decide a list
    const val = (x: Row, k: 'f20' | 'f60') => (x[k] == null ? null : Math.min(150, x[k]!));
    const base = Object.fromEntries((['f20', 'f60'] as const).map((k) => { const v = day.map((x) => val(x, k)).filter((q): q is number => q != null); return [k, v.length > 100 ? { avg: mean(v), mid: med(v) } : null]; }));
    const basket = (ts: string[], k: 'f20' | 'f60'): Basket | null => { const b = base[k]; if (!b) return null; const v = ts.map((t) => val(byT.get(t)!, k)).filter((q): q is number => q != null); return v.length ? { d: g, n: v.length, x: mean(v) - b.avg, over: v.filter((q) => q > b.mid).length } : null; };
    const put = (id: string, name: string, bear: boolean, ts: string[]) => { const l = lists.get(id) ?? { name, bear, b20: [], b60: [] }; lists.set(id, l); const a = basket(ts, 'f20'), z = basket(ts, 'f60'); if (a) l.b20.push(a); if (z) l.b60.push(z); };
    for (const r of rs) r.chg = r.sesChg;
    for (const s of CC_SCREENS) put(`cc:${s.id}`, s.name, false, runCc(rs, s, { market: m, now, sessionDone: 1, smallMid: true, liquidOnly: true }).map((r) => r.t));
    const scan = buildRsScan(m, rs, g);
    for (const p of PRESETS) if (p.id !== 'all') put(`rs:${p.id}`, p.label, false, scan.rows.filter((r) => matchesPreset(r, p.id)).map((r) => r.t));
    for (const s of BUILT_IN_PINE_SCREENS) {
      if (s.group === 'portfolio' || s.market && s.market !== m) continue;
      if (s.q.tfs?.includes('M')) { skipped.add(s.id); continue; }   // five years are too short for monthly patterns on past dates
      const run = runPineFull(rs, s.q, m, now); if (!run.strict.length && run.provisional.length) { skipped.add(s.id); continue; }
      put(`pine:${s.id}`, s.name, s.q.bias === 'D', run.strict.map((h) => h.row.t));
    }
    for (const [k, f] of Object.entries({ rsR: (r: any) => r.rsR, sata: (r: any) => r.sata, accS: (r: any) => r.accS, volumeQuality: (r: any) => r.volumeQuality, ctrS: (r: any) => r.ctrS, calm: (r: any) => (r.adrP == null ? null : -r.adrP), nearHigh: (r: any) => r.px / r.hi52 })) {
      const s = rs.map((r) => [r.t, f(r)] as const).filter((q) => typeof q[1] === 'number' && Number.isFinite(q[1])).sort((a, b) => (a[1] as number) - (b[1] as number)), n = Math.floor(s.length / 5); if (n < 20) continue;
      const o = fifths.get(k) ?? { b20: [], b60: [] }; fifths.set(k, o);
      for (const h of ['f20', 'f60'] as const) { const hi = basket(s.slice(-n).map((q) => q[0]), h), lo = basket(s.slice(0, n).map((q) => q[0]), h); if (hi && lo) o[h === 'f20' ? 'b20' : 'b60'].push({ d: g, n: hi.n, x: hi.x - lo.x, over: hi.over }); }
    }
  }
  res.markets[m] = { from: days[0], to: days[days.length - 1], dates: days.length, companies: new Set(rows.map((x) => x.r.t)).size, cases,
    lists: Object.fromEntries([...lists].filter(([, l]) => l.b20.length).map(([id, l]) => [id, { name: l.name, ...(l.bear ? { bear: 1 } : {}), ...judge(l.b20, l.b60) }])),
    scores: Object.fromEntries([...fifths].map(([id, l]) => [id, judge(l.b20, l.b60)])), skipped: [...skipped].filter((s) => !lists.has(`pine:${s}`)) };
}
writeFileSync(process.argv[3] || 'src/data/screen-proof.json', JSON.stringify(res));
for (const m of ['IN', 'US']) { const q = res.markets[m]; console.log(m, q.from, q.to, q.dates, q.companies, q.cases, 'skipped', q.skipped.length); for (const [id, l] of [...Object.entries<any>(q.lists), ...Object.entries<any>(q.scores)]) console.log([id, l.n, l.days, l.x20, l.lo, l.hi, l.over, l.h1, l.h2, l.x60, l.s].join('\t')); }

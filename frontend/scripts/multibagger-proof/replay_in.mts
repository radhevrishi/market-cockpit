// zzz1480 — runs the live India Multibagger grade on the accounts and prices known on each 30 September 2018-2025.
// Usage from frontend/: node --import tsx scripts/multibagger-proof/replay_in.mts <folder> [check]
// check = how well the grade without quarters agrees with the full grade (30 September 2025, the one date the pages have quarters for).
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
const { rawFromHtml, inFiguresFromRaw } = await import('../../src/lib/screener/in-assemble.ts');
const { screenerInColumns, industryPeMap, SCREENERIN_COLUMNS } = await import('../../src/lib/screener/screenerin-columns.ts');
const { forensicRowFields, forensicLender } = await import('../../src/lib/forensic-risk.ts');
const { buildColMap, rawRowToExcelRow } = await import('../../src/app/(dashboard)/multibagger/column-map.ts');
const { scoreExcelRow, applyForcedRanking } = await import('../../src/lib/multibagger-india-scoring.ts');
const B = process.argv[2].replace(/\/?$/, '/'), CHECK = process.argv[3] === 'check';
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = (h: string) => { const m = /^([A-Z][a-z]{2}) (\d{4})(?: \(S\))?$/.exec(h.trim()); return m ? +m[2] * 12 + M.indexOf(m[1]) : null; };
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
type T = { headers: string[]; rows: Record<string, (number | null)[]> } | null;
const cols = (t: T, keep: (h: string) => boolean): T => { if (!t) return null; const ix = t.headers.map((h, i) => [h, i] as const).filter(([h]) => keep(h)).map(([, i]) => i); return { headers: ix.map((i) => t.headers[i]), rows: Object.fromEntries(Object.entries(t.rows).map(([k, v]) => [k, ix.map((i) => v[i] ?? null)])) }; };
const get = (t: T, h: string, ...l: string[]) => { if (!t) return null; const i = t.headers.indexOf(h); if (i < 0) return null; for (const x of l) { const k = Object.keys(t.rows).find((q) => q.toLowerCase() === x.toLowerCase()); if (k) return t.rows[k][i]; } return null; };

/** Yearly shareholding table of a page. */
function holding(html: string): T {
  const i = html.indexOf('<div id="yearly-shp"'); if (i < 0) return null;
  const trs = html.slice(i, html.indexOf('</table>', i)).match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
  const cells = (tr: string) => (tr.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/g) || []).map((c) => c.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim());
  const rows: Record<string, (number | null)[]> = {};
  for (const tr of trs.slice(1)) { const c = cells(tr); rows[c[0].replace(/\s*\+$/, '')] = c.slice(1).map((v) => { const n = parseFloat(v.replace(/[,%]/g, '')); return Number.isFinite(n) ? n : null; }); }
  return { headers: cells(trs[0] || '').slice(1), rows };
}
const at = JSON.parse(readFileSync(B + 'in/at.json', 'utf8')) as Record<string, Record<string, any>>;
const pick = JSON.parse(readFileSync(B + 'scr/pick.json', 'utf8')) as Record<string, string | null>;
const pages = new Map<string, { raw: any; shp: T; fv: number | null }>();
for (const k of Object.keys(pick)) {
  const f = `${B}scr/p/${k}.html`; if (!existsSync(f)) continue;
  const h = readFileSync(f, 'utf8'), fv = /Face Value[\s\S]{0,200}?<span class="number">([\d.,]+)</.exec(h);
  pages.set(k, { raw: rawFromHtml(h), shp: holding(h), fv: fv ? parseFloat(fv[1]) : null });
}
const why: Record<string, number> = {}; const no = (w: string) => { why[w] = (why[w] || 0) + 1; return null; };
const FV = [1, 2, 5, 10, 100];
/** Crore shares on that day: equity capital ÷ face value; the face value is the one that fits profit ÷ EPS (EPS is on today's share basis). */
function sharesThen(A: T, BS: T, h: string, now: number | null, x: any): { n: number; by: string } | null {
  const eq = get(BS, h, 'Equity Capital'), np = get(A, h, 'Net Profit'), eps = get(A, h, 'EPS in Rs');
  const est = fin(np) && fin(eps) && Math.abs(eps) >= 0.5 && Math.abs(np) >= 1 && np / eps > 0 ? (np / eps) * (x.a / x.px) : null;   // today's basis -> that day's
  if (!fin(eq) || eq <= 0) return est ? { n: est, by: 'eps' } : null;
  if (est) { const f = FV.map((v) => ({ v, d: Math.abs(Math.log(eq / v / est)) })).sort((a, b) => a.d - b.d)[0]; return f.d < Math.log(1.35) ? { n: eq / f.v, by: 'both' } : { n: est, by: 'eps' }; }
  return now && Math.abs(x.a / x.px - 1) < 0.1 ? { n: eq / now, by: 'face' } : null;   // a later split or bonus and no EPS: not known
}
type Mode = 'full' | 'empty' | 'year' | 'half';
function rowsAt(y: number, mode: Mode) {
  const list: any[] = [];
  for (const [k, p] of pages) {
    const x = at[k]?.[String(y)]; if (!x) continue;
    const cut = y * 12 + 5, all: T = p.raw.T.a;
    let hs = (all?.headers || []).filter((h) => mon(h) != null && mon(h)! <= cut);
    const top = hs[hs.length - 1]; if (!top || mon(top)! < cut - 27) { no('no accounts at that date'); continue; }
    const S = / \(S\)$/.test(top), clean = (h: string) => (S ? h.replace(/ \(S\)$/, '') : h);
    const sub = (t: T): T => { const c = cols(t, (h) => hs.includes(h)); return c && { headers: c.headers.map(clean), rows: c.rows }; };
    const a = sub(all), bs = sub(p.raw.T.bs), cf = sub(p.raw.T.cf), r = sub(p.raw.T.r), h = clean(top);
    const q = mode === 'full' ? cols(p.raw.T.q, (z) => mon(z) != null && mon(z)! <= cut) : null;
    if (mode === 'full' && !(q && q.headers.length >= 5 && mon(q.headers[q.headers.length - 1]) === cut)) continue;
    const sh = sharesThen(a, bs, h, p.fv, x); if (!sh) { no('no share count'); continue; }
    const mc = sh.n * x.px; why['shares:' + sh.by] = (why['shares:' + sh.by] || 0) + 1;
    const s = p.shp && cols(p.shp, (z) => mon(z) != null && mon(z)! <= cut), sv = (lab: string, back = 0) => { if (!s || s.headers.length <= back) return null; const m0 = mon(s.headers[s.headers.length - 1])!, i = s.headers.findIndex((z) => mon(z) === m0 - back * 12); return i < 0 ? null : s.rows[lab]?.[i] ?? null; };
    const raw = { ...p.raw, price: x.px, mcapCr: mc, roce: null, plg: null, ann: [], shp: null, shpQ: null, T: { q, a, bs, cf, r } };
    const f = inFiguresFromRaw(raw); if (!fin(f.niFY)) { no('no profit line'); continue; }
    if (f.fr?.lender || forensicLender(f.sector, f.industry)) { no('lender'); continue; }
    const np = f.npTTM ?? f.niFY, r2 = (v: number) => Math.round(v * 100) / 100;
    const row: any = { t: x.s, n: f.name, sec: f.sector, ind: f.industry, px: x.px, mc, sma50: x.s50, sma200: x.s200, hi52: x.hi, perf1W: x.w, perf1M: x.m, perf3M: x.q, perf1Y: x.y, revQYoY: f.revQYoY, revAYoY: f.revAYoY, opmTTM: f.opmTTM, opmFY: f.opmFY,
      de: f.de, deFY: f.deFY, pe: np > 0 ? r2(mc / np) : null, cash: null, prom: sv('Promoters'), roceFY: f.roceFY, ...forensicRowFields('IN', f.fr, { marketCap: mc, lender: false, now: Date.UTC(y, 8, 30) }) };
    list.push({ k, raw, row, x, mc, sv, by: sh.by, h });
  }
  const pe = industryPeMap(list.map((l) => l.row)), rec: any[] = [];
  for (const l of list) {
    if (!(l.mc >= 100 && l.mc <= 30000)) continue;
    const c: any = screenerInColumns(l.raw, l.row, pe.get(l.row.ind) ?? null), chg = (n: string) => { const u = l.sv(n), v = l.sv(n, 3); return fin(u) && fin(v) ? u - v : null; };
    c['FII holding'] = l.sv('FIIs'); c['DII holding'] = l.sv('DIIs');
    c['Change in promoter holding 3Years'] = chg('Promoters'); c['Change in FII holding 3Years'] = chg('FIIs'); c['Change in DII holding 3Years'] = chg('DIIs');
    if (mode !== 'full') { const e = get(l.raw.T.a, l.h, 'EPS in Rs'); c['EPS'] = e; }
    if (mode === 'year') { c['YOY Quarterly sales growth'] = c['Sales growth']; c['YOY Quarterly profit growth'] = c['Profit growth']; }
    if (mode === 'half') c['YOY Quarterly sales growth'] = c['Sales growth'];
    rec.push({ l, o: Object.fromEntries(SCREENERIN_COLUMNS.map((n) => [n, fin(c[n]) ? c[n].toFixed(2) : c[n] ?? ''])) });
  }
  if (!rec.length) return [];
  const map = buildColMap(rec[0].o), by = new Map<any, any>();
  const scored = rec.map(({ l, o }) => { const e = rawRowToExcelRow(o, map); if (!e) return null; const s = scoreExcelRow(e); by.set(s.symbol, l); return s; }).filter(Boolean).sort((a: any, b: any) => b.score - a.score);
  return applyForcedRanking(scored as any).map((g: any) => { const l = by.get(g.symbol); return { k: l.k, t: g.symbol, y, g: g.grade, s: g.score, mc: Math.round(l.mc), sec: l.row.sec, fsc: l.row.fsc ?? null, here: l.x.here, r: l.x.r, by: l.by, v: l.x.v }; });
}
const dist = (R: any[]) => ['A+', 'A', 'B+', 'B', 'C', 'D', 'NR'].map((g) => `${g} ${R.filter((r) => r.g === g).length}`).join(', ');
if (CHECK) {
  const G = ['A+', 'A', 'B+', 'B', 'C', 'D'], full = new Map(rowsAt(2025, 'full').map((r) => [r.k, r]));
  console.log(pages.size, 'pages; full grade for', full.size, dist([...full.values()]));
  for (const m of ['empty', 'half', 'year'] as Mode[]) {
    const R = rowsAt(2025, m).filter((r) => full.has(r.k)); let same = 0, near = 0; const xs: number[] = [], ys: number[] = [];
    for (const r of R) { const d = Math.abs(G.indexOf(r.g) - G.indexOf(full.get(r.k)!.g)); if (!d) same++; if (d <= 1) near++; xs.push(r.s); ys.push(full.get(r.k)!.s); }
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length, sxy = xs.reduce((a, v, i) => a + (v - mx) * (ys[i] - my), 0), sx = Math.sqrt(xs.reduce((a, v) => a + (v - mx) ** 2, 0)), sy = Math.sqrt(ys.reduce((a, v) => a + (v - my) ** 2, 0));
    console.log(m, 'n', R.length, 'same grade', Math.round(100 * same / R.length) + '%', 'within one', Math.round(100 * near / R.length) + '%', 'score link', (sxy / sx / sy).toFixed(2), 'mean', mx.toFixed(0), my.toFixed(0), dist(R));
  }
} else {
  const mode = (process.argv[3] || 'year') as Mode, out: any[] = [];
  for (let y = 2018; y <= 2025; y++) { const R = rowsAt(y, mode); out.push(...R); console.log(y, R.length, dist(R)); }
  writeFileSync(`${B}in/rows-in-${mode}.jsonl`, out.map((r) => JSON.stringify(r)).join('\n') + '\n');
}
console.log(why);

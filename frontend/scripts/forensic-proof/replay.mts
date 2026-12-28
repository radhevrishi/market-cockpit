// zzz1481 — bankruptcy test of the forensic score (USA), step 2: the live score on every 10-K as it stood on its filing day.
// Usage from frontend/: node --import tsx scripts/forensic-proof/replay.mts <folder of fetch.py> <part> <parts>   → rows-<part>.jsonl
// `o` = accounts as SEC's market-wide data gives them, "no debt line" taken as no debt (the reading of the first test);
// `n` = the live reading since zzz1433 (the company's own file decides). The market-value check is left out, as in the first test.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const { quarterLabelForEnd, forensicYears } = await import('../../src/lib/screener/sec-assemble.ts');
const { forensicFromFacts, betterForensic } = await import('../../src/lib/screener/forensic-facts.ts');
const { forensicRisk } = await import('../../src/lib/forensic-risk.ts');
const B = process.argv[2].replace(/\/?$/, '/'), part = +process.argv[3], parts = +process.argv[4];
const DAY = 864e5, D = (s: string) => Date.parse(s);
interface F { start?: string; end: string; val: number; filed: string; form: string; accn: string }
const len = (f: F) => (f.start ? (D(f.end) - D(f.start)) / DAY : 0);
const REV = ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet', 'SalesRevenueServicesNet'];
const FLOW = ['NetIncomeLoss', 'ProfitLoss', 'NetCashProvidedByUsedInOperatingActivities', 'OperatingIncomeLoss', ...REV];
const out: string[] = [], stat: Record<string, number> = {}; const bump = (k: string) => { stat[k] = (stat[k] || 0) + 1; };
for (const file of readdirSync(B + 'facts').filter((f) => f.endsWith('.gz')).sort().filter((_, i) => i % parts === part)) {
  const cik = +file.split('.')[0];
  const j = JSON.parse(gunzipSync(readFileSync(B + 'facts/' + file)).toString()) as Record<string, F[]>, sub = JSON.parse(readFileSync(`${B}sub/${cik}.json`, 'utf8'));
  const sic = +(sub.sic || 0); if ((sic >= 6000 && sic < 7000) || !j.Assets) continue;
  const bk = (sub.f as string[][]).filter((x) => x[0].startsWith('8-K') && /\b1\.03\b/.test(x[2] || '')).map((x) => x[1]).sort();
  // the first yearly report of every fiscal year
  const ys = new Map<string, { fy: string; filed: string; accn: string }>(), byAcc = new Map<string, { fy: string; filed: string; accn: string }>();
  for (const t of FLOW) for (const f of j[t] || []) if (len(f) > 340 && len(f) < 385) { const o = byAcc.get(f.accn); if (!o || o.fy < f.end) byAcc.set(f.accn, { fy: f.end, filed: f.filed, accn: f.accn }); }
  for (const y of byAcc.values()) { const o = ys.get(y.fy.slice(0, 7)); if (!o || y.filed < o.filed) ys.set(y.fy.slice(0, 7), y); }
  for (const y of ys.values()) {
    if (y.filed < '2011-01-01' || y.filed > '2025-06-30' || D(y.filed) - D(y.fy) > 400 * DAY) continue;
    const known: Record<string, F[]> = {};
    for (const [k, v] of Object.entries(j)) { const r = v.filter((f) => f.filed <= y.filed); if (r.length) known[k] = r; }
    const val = (k: string, flow: boolean) => { const r = (known[k] || []).filter((f) => f.end === y.fy && (flow ? len(f) > 340 && len(f) < 385 : !f.start)); return r.length ? r[r.length - 1].val : null; };
    const assets = val('Assets', false), rev = Math.max(...REV.map((k) => val(k, true) ?? 0));
    if (assets == null || assets < 2e7 || rev < 1e7) { bump('small or no sales'); continue; }
    if (bk.some((d) => d <= y.filed && D(d) > D(y.filed) - 730 * DAY)) { bump('already bankrupt'); continue; }
    const file1 = forensicFromFacts({ facts: { 'us-gaap': Object.fromEntries(Object.entries(known).map(([k, v]) => [k, { units: { USD: v } }])) } });
    const own = file1 && file1.at === y.fy ? file1 : null;
    const fd: any = {};
    for (const [tag, rows] of Object.entries(known)) { const m: any = {}; for (const f of rows) {
      const n = len(f), lab = !f.start ? quarterLabelForEnd(f.end) + 'I' : n > 340 && n < 385 ? 'CY' + new Date(D(f.end) - 182 * DAY).getUTCFullYear() : null; if (!lab) continue;
      const o = m[lab]?.[cik]; if (o && (o.e > f.end || (o.e === f.end && o.f > f.filed))) continue; m[lab] = { [cik]: { v: f.val, s: f.start, e: f.end, f: f.filed } };
    } fd[tag] = m; }
    const fr = { at: y.fy, years: forensicYears(fd, cik, 'CY' + new Date(D(y.fy) - 182 * DAY).getUTCFullYear(), quarterLabelForEnd(y.fy) + 'I') };
    const o = forensicRisk('US', fr.years), best = betterForensic(fr as any, own as any, (x: any) => forensicRisk('US', x.years)?.known ?? 0) as any, n = best ? forensicRisk('US', best.years) : null;
    if (!o && !n) { bump('too few figures'); continue; }
    const next = bk.find((d) => d > y.filed), days = next ? Math.round((D(next) - D(y.filed)) / DAY) : null;
    out.push(JSON.stringify({ c: cik, nm: sub.n, fy: y.fy, f: y.filed, a: Math.round(assets / 1e6), o: o?.score ?? null, n: n?.score ?? null, k: n?.known, as: fr.years[0]?.debtAssumed ? 1 : 0, d: days, w: n?.warnings.map((x) => x[0]), u: n?.unread }));
  }
}
writeFileSync(`${B}rows-${part}.jsonl`, out.join('\n') + '\n'); console.log(part, out.length, JSON.stringify(stat));

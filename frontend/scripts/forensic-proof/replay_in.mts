// zzz1481 — the India part of the bankruptcy test: every company-year of the saved screener.in pages scored by the live rules.
// Usage from frontend/: node --import tsx scripts/forensic-proof/replay_in.mts <folder with p/*.html and lists.json> [out.json]
// A year counts with only the accounts up to that year; judge_in.py then compares the failures with the companies still listed.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const { rawFromHtml, inForensicYears } = await import('../../src/lib/screener/in-assemble.ts');
const { forensicRisk } = await import('../../src/lib/forensic-risk.ts');
const B = process.argv[2].replace(/\/?$/, '/');
type T = { headers: string[]; rows: Record<string, (number | null)[]> } | null;
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const year = (h: string) => { const m = /^[A-Z][a-z]{2} (\d{4})(?: \(S\))?$/.exec(h.trim()); return m ? +m[1] : null; };
/** The table as it stood after the accounts of `y`. "(S)" years become plain ones only when the newest year is itself parent-only. */
function cut(t: T, y: number, alone: boolean): T {
  if (!t) return null;
  const ix = t.headers.map((h, i) => [year(h), i] as const).filter(([v]) => v != null && v <= y).map(([, i]) => i);
  return { headers: ix.map((i) => (alone ? t.headers[i].replace(/ \(S\)$/, '') : t.headers[i])), rows: Object.fromEntries(Object.entries(t.rows).map(([k, v]) => [k, ix.map((i) => v[i] ?? null)])) };
}
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const ask = (need: unknown[], test: () => boolean): boolean | null => (need.every(fin) ? test() : null);
/** The checks of the study's table, each true (warns), false or null (figure missing). */
function checks([a, b, c]: any[]): Record<string, boolean | null> {
  b = b || {}; c = c || {};
  return {
    'liabilities over 90% of assets': ask([a.liab, a.assets], () => a.liab > 0.9 * a.assets),
    'equity down 25% or gone': fin(a.equity) && a.equity <= 0 ? true : ask([a.equity, b.equity], () => b.equity > 0 && a.equity < 0.75 * b.equity),
    'debt over 40% of assets': ask([a.debt, a.assets], () => a.debt > 0.4 * a.assets),
    'interest covered under 1.5 times': ask([a.ebit, a.interest], () => a.interest > 0 && a.ebit < 1.5 * a.interest),
    'debt over 8 years of EBITDA': ask([a.debt, a.ebitda], () => a.debt > 0 && (a.ebitda <= 0 || a.debt > 8 * a.ebitda)),
    'three loss years': ask([a.profit, b.profit, c.profit], () => a.profit < 0 && b.profit < 0 && c.profit < 0),
    'receivable days up 40 in two years': ask([a.recvDays, c.recvDays], () => a.recvDays - c.recvDays >= 40),
    'accruals over 10% of assets': ask([a.profit, a.cfo, a.assets], () => a.profit - a.cfo > 0.1 * a.assets),
  };
}
const out: { t: string; y: number; m: string; s: number; w: Record<string, boolean | null> }[] = [];
for (const f of readdirSync(B + 'p').filter((x) => x.endsWith('.html'))) {
  const raw: any = rawFromHtml(readFileSync(B + 'p/' + f, 'utf8'));
  for (const h of (raw.T.a?.headers || []) as string[]) {
    const y = year(h); if (y == null) continue;
    const fr = inForensicYears({ ...raw, T: Object.fromEntries(Object.entries(raw.T).map(([k, t]) => [k, cut(t as T, y, / \(S\)$/.test(h))])) });
    if (!fr || fr.lender || year(fr.at) !== y) continue;
    const r: any = forensicRisk('IN', fr.years);
    if (r?.score != null) out.push({ t: f.slice(0, -5), y, m: `${y}-${String(M.indexOf(h.slice(0, 3)) + 1).padStart(2, '0')}`, s: r.score, w: checks(fr.years) });
  }
}
writeFileSync(process.argv[3] || B + 'rows.json', JSON.stringify(out));
console.log(out.length, 'company-years', new Set(out.map((r) => r.t)).size, 'companies');

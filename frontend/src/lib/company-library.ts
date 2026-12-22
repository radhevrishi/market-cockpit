// zzz1439 — 📚 Company library: one entry per company from what the server already holds. Before this the page showed only documents
// uploaded by hand (none), while the store held guidance for more than a thousand companies and thousands of their documents.
// Pure (no store, no fetch): the route gives it the active guidance records, the document index and the stock-screener rows.
import { growthLabelHold, growthScopeIssue, growthStatementHold } from './guidance-prior-match';

export type LibMarket = 'IN' | 'US';
export interface LibDoc { id: string; kind: string; date: string; url: string }
export interface LibLine {
  metric: string; period: string; text: string;            // text = the figure as shown ("+45–50%")
  low: number | null; high: number | null;                 // growth a year, %
  worked: boolean;                                          // worked out from an amount, not a % the company said
  move: string | null;                                      // RAISED / LOWERED / MAINTAINED / INITIAL
  date: string | null; quote: string; source: string; url: string | null;
  check: string | null;                                     // why the figure must not be read as growth of the whole company
  before: string | null;                                    // the figure it replaced
}
export interface LibEntry {
  t: string; n: string; ind: string | null; mc: number | null; px: number | null;
  lines: LibLine[]; nLines: number;
  now: number | null;                                       // sales growth of the last 12 months, %
  gap: number | null;                                       // guided growth this year − growth now, percentage points
  docs: number; last: LibDoc | null; at: string | null;     // at = newest of guidance date and document date
  stage: number | null; p3: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (v: unknown): string | null => { const s = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
export const cleanName = (s: string): string => String(s || '').replace(/&amp;/g, '&').replace(/[-\s]*\$\s*$/, '').replace(/\s+/g, ' ').trim();
/** The figure without its long working-out ("+81.3% vs FY26 actual (derived: …)" → "+81.3%"). */
export const shortFigure = (s: string): string => {
  const f = String(s || '').split(/\s+(?:vs\b|\(|a year,)/)[0].trim(); const c = f.match(/^\d+-yr .*?CAGR\s+(.+)$/i);
  return c ? `${c[1]} a year` : f;
};

/** zzz1445 — a target amount this far below the sales of today is nearly always one part of the business, not a fall in sales. */
export const PART_FALL = -30;
// only the two answers that hold for every company; its 'one part of the company' rule reads slide headings as names
const scopeOf = (p: any, company?: string): string | null => { const w = growthScopeIssue(p.statement, p.metric, company); return w && /^(?:about the industry|a reported result)/.test(w) && !/\breported basis\b/i.test(String(p.statement || '')) ? w : null; };
export function lineOf(p: any, company?: string): LibLine {
  const worked = p.implied === true || p.growthType === 'DERIVED' || p.verificationState === 'DERIVED' || p.verification === 'DERIVED';
  const low = num(p.low), high = num(p.high) ?? low;
  const prev = p.revisionVsPriorGuidance?.previous?.display;
  const check = growthLabelHold(p.sourceMetricLabel, p.metric) || growthStatementHold(p.statement, p.metric, worked ? low : null) || scopeOf(p, company)
    || (worked && low != null && low < PART_FALL && p.metric === 'REVENUE' ? 'the amount is far below today’s figure, so it is probably one part of the business' : null);
  return {
    metric: String(p.metric || ''), period: String(p.periodNormalized || p.period || ''), text: shortFigure(p.display), low, high, worked,
    move: p.revision && p.revision !== 'NONE' ? String(p.revision) : null, date: day(p.sourceDate),
    quote: String(p.statement || '').replace(/\s+/g, ' ').trim(), source: String(p.sourceName || p.sourceType || ''), url: p.sourceUrl || null, check,
    before: prev && (p.revision === 'RAISED' || p.revision === 'LOWERED') ? shortFigure(prev) : null,
  };
}

/** Sales down by more than this in 12 months is nearly always a split of the company or a changed account base, so nothing is compared with it. */
export const NOW_FLOOR = -40;
/** The guided growth to set against today's growth: company sales, the year running now, no open question about the figure. */
export function yearGrowth(p: any, l: LibLine, now: Date): number | null {
  if (l.metric !== 'REVENUE' || l.check || l.low == null || p.cohort !== 'ANNUAL') return null;
  const end = Date.parse(String(p.periodEnd || '')); if (!Number.isFinite(end)) return null;
  const days = (end - now.getTime()) / 86_400_000; if (days < -31 || days > 370) return null;
  return ((l.low + (l.high ?? l.low)) / 2);
}

export function buildLibrary(records: readonly any[], docs: readonly any[], rows: readonly any[], market: LibMarket, now: Date = new Date()): LibEntry[] {
  const snap = new Map<string, any>(); for (const r of rows) if (r?.t) snap.set(String(r.t).toUpperCase(), r);
  const byT = new Map<string, LibEntry>();
  const get = (t0: string, name: string): LibEntry => {
    const t = t0.toUpperCase(); let e = byT.get(t);
    if (!e) {
      const s = snap.get(t);
      e = { t, n: cleanName(s?.n || name || t), ind: s?.ind ?? s?.sec ?? null, mc: num(s?.mc), px: num(s?.px), lines: [], nLines: 0, now: num(s?.revTTMYoY), gap: null, docs: 0, last: null, at: null, stage: num(s?.twSt), p3: num(s?.perf3M) };
      byT.set(t, e);
    }
    return e;
  };
  for (const d of docs) {
    if (d?.market !== market || !d.ticker) continue;
    const e = get(String(d.ticker), String(d.company || '')); e.docs++;
    const dt = day(d.filedAt) || '';
    if (!e.last || dt > e.last.date) e.last = { id: d.docId, kind: d.kind, date: dt, url: d.url };
  }
  for (const r of records) {
    const rec = r?.record; if (!rec?.ticker || rec.market !== market) continue;
    const e = get(String(rec.ticker), String(rec.company || ''));
    for (const p of r.points || []) {
      const l = lineOf(p, e.n); e.lines.push(l);
      if (e.gap == null) { const g = yearGrowth(p, l, now); if (g != null && e.now != null && e.now > NOW_FLOOR) e.gap = Math.round((g - e.now) * 10) / 10; }
    }
  }
  const out = [...byT.values()];
  for (const e of out) {
    e.nLines = e.lines.length;
    for (const l of e.lines) if (l.date && (!e.at || l.date > e.at)) e.at = l.date;
    if (e.last?.date && (!e.at || e.last.date > e.at)) e.at = e.last.date;
  }
  return out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')) || a.t.localeCompare(b.t));
}

/** The list download: two short lines a company; the rest is read when a company is opened. */
export function listEntry(e: LibEntry): LibEntry {
  return { ...e, lines: e.lines.slice(0, 2).map((l) => ({ ...l, quote: l.quote.length > 170 ? `${l.quote.slice(0, 167).replace(/\s+\S*$/, '')} …` : l.quote })) };
}

export type LibSort = 'new' | 'gap' | 'growth' | 'docs' | 'size';
export type LibShow = 'guided' | 'raised' | 'lowered' | 'faster' | 'all';
/** ≥ this many points faster than now = "guides faster" (small differences are noise). */
export const FASTER_PTS = 5;
export const bigCompany = (e: LibEntry, m: LibMarket): boolean => e.mc != null && e.mc > (m === 'IN' ? 30_000 : 10_000);
const g0 = (e: LibEntry): number => { const l = e.lines.find((x) => x.metric === 'REVENUE' && !x.check && x.low != null); return l ? (l.low as number) : -Infinity; };

export function pickLibrary(all: readonly LibEntry[], o: { q?: string; show: LibShow; sort: LibSort; smallMid: boolean; market: LibMarket; only?: ReadonlySet<string> | null }): LibEntry[] {
  const q = (o.q || '').trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const hit = (e: LibEntry) => { const s = `${e.t} ${e.n} ${e.ind || ''} ${e.lines.map((l) => l.quote).join(' ')}`.toLowerCase(); return words.every((w) => s.includes(w)); };
  const rows = all.filter((e) => {
    if (words.length) return hit(e) && (!o.only || o.only.has(e.t));      // a search looks at every company, whatever the other filters say
    if (o.smallMid && bigCompany(e, o.market)) return false;
    if (o.only && !o.only.has(e.t)) return false;
    if (o.show === 'guided') return e.nLines > 0;
    if (o.show === 'raised') return e.lines.some((l) => l.move === 'RAISED');
    if (o.show === 'lowered') return e.lines.some((l) => l.move === 'LOWERED');
    if (o.show === 'faster') return e.gap != null && e.gap >= FASTER_PTS;
    return true;
  });
  const n = (v: number | null) => (v == null ? -Infinity : v);
  const cmp = (a: number, b: number) => (a === b ? 0 : b > a ? 1 : -1);
  const key: Record<LibSort, (a: LibEntry, b: LibEntry) => number> = {
    new: (a, b) => String(b.at || '').localeCompare(String(a.at || '')), gap: (a, b) => cmp(n(a.gap), n(b.gap)),
    growth: (a, b) => cmp(g0(a), g0(b)), docs: (a, b) => b.docs - a.docs, size: (a, b) => cmp(n(a.mc), n(b.mc)),
  };
  const exact = (e: LibEntry) => (q && e.t.toLowerCase() === q ? 0 : 1);
  return rows.sort((a, b) => exact(a) - exact(b) || key[o.sort](a, b) || a.t.localeCompare(b.t));
}

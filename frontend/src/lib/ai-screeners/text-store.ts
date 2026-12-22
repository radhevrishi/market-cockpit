// zzz1409b — the companies' OWN text for the Transformation Inflection screen, whole market.
// Before: the screen read only the Intelligence tab's evidence (a few hundred names, mostly app labels like "STRONG results"), so its
// text checks — ladder stage, transformations, 11-item evidence list — were blind for 9 companies in 10 and nothing could pass. The
// Command Center brief already read the full text for ONE company. This job does the same reading for every company in the screens'
// universe, once a day, from what the portal already stores: radar lines, filing archive, stored SEC 8-K sentences, guidance ledger
// and cards, capex sightings, official headlines and the concall documents. No AI, no exchange / SEC request.
// Only sentences that can prove a step are kept (stepLine). A document is boiled down once and its lines are kept with the company,
// because the documents store drops a text after the guidance reader is done with it.
import type { EvidenceLine, Mkt } from './core';
import { DEAL_RE, STAGE_RE, TR_RE } from './proof';

export const TEXT_KEY = (m: Mkt) => `ai-screen-text:v1:${m}`;
export const TEXT_VERSION = 1;
const TTL_S = 45 * 86_400;
const MAX_LINES = 16, DOC_LINES = 10, DOCS_PER_COMPANY = 3, DOCS_PER_RUN = 2500;
export interface TextStore { v: number; at: string; docs: Record<string, Array<[string, string]>>; by: Record<string, EvidenceLine[]>; notes: string[] }

const STEP: RegExp[] = [STAGE_RE[2], STAGE_RE[3], STAGE_RE[4], STAGE_RE[5], STAGE_RE[6], STAGE_RE[9], STAGE_RE[10], DEAL_RE, /\border ?book|backlog\b/, ...Object.values(TR_RE)];
/** which ladder steps / transformations a sentence speaks about (empty = it can prove nothing; the proof reader still judges it) */
export function stepLine(line: string): number[] {
  const l = line.toLowerCase(); const out: number[] = [];
  STEP.forEach((re, i) => { if (re.test(l)) out.push(i); });
  return out;
}
/** Keep up to `max` lines so that every step a company has text for stays represented (a first pass takes one new step per line). */
export function pickLines(lines: readonly EvidenceLine[], max = MAX_LINES): EvidenceLine[] {
  const rows = lines.map((e) => ({ e, s: stepLine(e.line) }));
  const seen = new Set<number>(); const out: EvidenceLine[] = []; const rest: EvidenceLine[] = [];
  const g = rows.find((r) => r.e.family === 'GUIDANCE'); if (g) { out.push(g.e); g.s.forEach((x) => seen.add(x)); }
  for (const r of rows) {
    if (r === g || !r.s.length) continue;
    if (r.s.some((x) => !seen.has(x))) { r.s.forEach((x) => seen.add(x)); out.push(r.e); } else rest.push(r.e);
  }
  return [...out, ...rest].slice(0, max);
}
export function sentencesOf(text: string): string[] {
  return text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z"])/).map((s) => s.trim()).filter((s) => s.length >= 40 && s.length <= 360);
}

export async function readTextStore(m: Mkt): Promise<TextStore | null> {
  const { kvGet } = await import('../kv');
  const d = await kvGet<TextStore>(TEXT_KEY(m)).catch(() => null);
  return d && d.v === TEXT_VERSION && d.by ? d : null;
}

export async function buildTextStore(m: Mkt, log: (s: string) => void = () => {}, budgetMs = 8 * 60_000): Promise<TextStore> {
  const t0 = Date.now();
  const [{ kvGet, kvSet }, { getSnapshot }, { outOfUniverse }, { briefEvidence }, { bulkTextEvidence }, { DOCS_INDEX_KEY, getDoc }, { yieldToServer }] = await Promise.all([
    import('../kv'), import('../screener/snapshot-cache'), import('./core'), import('../command-center/company-brief'), import('../transformational/next-pgel-server'), import('../guidance-docs-store'), import('../screener/yield')]);
  const snap = await getSnapshot(m);
  if (!snap?.rows?.length) throw new Error('the stock-screener snapshot is not built yet');
  const bare = (t: unknown) => String(t ?? '').toUpperCase().trim();
  const tickers = snap.rows.filter((r: any) => !outOfUniverse(m, r)).map((r: any) => bare(r.t)).filter(Boolean);
  const set = new Set(tickers);
  const old = await kvGet<TextStore>(TEXT_KEY(m)).catch(() => null);
  const docs: TextStore['docs'] = {}; const notes: string[] = [];
  // documents: newest three a company; one read earlier keeps its lines
  const idx: any = await kvGet(DOCS_INDEX_KEY).catch(() => null);
  if (!Array.isArray(idx?.rows)) notes.push('the documents index could not be read');
  const per = new Map<string, any[]>();
  for (const r of idx?.rows ?? []) { const t = bare(r?.ticker); if (r?.market === m && set.has(t)) per.set(t, [...(per.get(t) ?? []), r]); }
  const todo: Array<{ id: string; date: string }> = []; const docOf = new Map<string, string[]>(); let kept = 0, dropped = 0;
  for (const [t, rs] of per) {
    const top = rs.sort((a, b) => String(b.filedAt).localeCompare(String(a.filedAt))).slice(0, DOCS_PER_COMPANY);
    docOf.set(t, top.map((r) => String(r.docId)));
    for (const r of top) {
      const id = String(r.docId), was = old?.v === TEXT_VERSION ? old.docs?.[id] : undefined;
      if (was) { docs[id] = was; kept++; } else if (r.textBytes === 0) dropped++; else todo.push({ id, date: String(r.filedAt).slice(0, 10) });
    }
  }
  let i = 0, read = 0;
  const worker = async () => {
    while (i < todo.length && read < DOCS_PER_RUN && Date.now() - t0 < budgetMs * 0.7) {
      const d = todo[i++]; const doc = await getDoc(d.id).catch(() => null);
      if (!doc?.text) { dropped++; continue; }
      read++;
      const lines = pickLines(sentencesOf(doc.text).map((line) => ({ family: 'RADAR', tool: 'Concall / presentation', line, date: d.date })), DOC_LINES);
      docs[d.id] = lines.map((e) => [d.date, e.line]);
      await yieldToServer();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (i < todo.length) notes.push(`${todo.length - i} documents left for the next run`);
  const bulk = await bulkTextEvidence(m, tickers);
  const by: TextStore['by'] = {}; const today = new Date().toISOString().slice(0, 10); let n = 0;
  for (const t of tickers) {
    if (++n % 50 === 0) await yieldToServer();
    const b = bulk.get(t);
    const docLines = (docOf.get(t) ?? []).flatMap((id) => (docs[id] ?? []).map(([date, line]) => ({ date, line })));
    if (!b && !docLines.length) continue;
    const ev = pickLines(briefEvidence([], { radar: [], filings: [], orders: 0, guides: [], raised: null, cut: null, capex: [], headlines: [], ...b, docs: docLines } as any, today));
    if (ev.length) by[t] = ev;
  }
  const out: TextStore = { v: TEXT_VERSION, at: new Date().toISOString(), docs, by, notes };
  const line = `${m}: ${tickers.length} companies, ${Object.keys(by).length} with own text; documents ${read} read, ${kept} kept, ${dropped} without text${notes.length ? ` · ${notes.join(' · ')}` : ''}`;
  out.notes = [line, ...notes]; log(line);
  // a run that lost most of its sources never replaces a fuller record
  if (old?.v === TEXT_VERSION && Object.keys(by).length < Object.keys(old.by || {}).length * 0.5) { log('kept the earlier record: this run found less than half of its companies'); return old; }
  await kvSet(TEXT_KEY(m), out, TTL_S);
  return out;
}
export async function textStoreJob(ctx: { log: (m: string) => void }): Promise<{ ok: boolean; status: number; error?: string | null }> {
  const bad: string[] = [];
  for (const m of ['IN', 'US'] as const) await buildTextStore(m, ctx.log).catch((e) => { bad.push(`${m}: ${String(e?.message || e).slice(0, 150)}`); });
  return bad.length ? { ok: false, status: 500, error: bad.join(' · ') } : { ok: true, status: 200 };
}

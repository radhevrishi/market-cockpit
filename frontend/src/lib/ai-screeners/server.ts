// zzz1396 — AI Screeners: run the seven screens over the stock-screener snapshot (both markets) with the Intelligence evidence
// laid on. No model call, no new data spend: everything comes from what the portal already stores. 30-minute memo per market.
import { indexedPassages, proofUniverse } from './scoped-proof';
import { coreAiSetupHits, type AiSetupHit } from '../command-center/ai-setups';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { rsRanks } from '@/lib/screener/rs-rank';
import { kvGet } from '@/lib/kv';
import { INTEL_KEY, type IntelPayload } from '@/lib/intelligence/run';
import { readTextStore, type TextStore } from './text-store';   // zzz1409b
import { isLender as isLenderInd, runAll, rankFor, convergence, outOfUniverse, RUNNERS, SCREENS, type AsInput, type AsRow, type Mkt, type ScreenId, type EvidenceLine, type ScreenResult } from './core';

import { absentAnswer, chooseAnswer, decide, findCompany, showMoney, type WhyAnswer, type WhyStep } from '../why-missing';   // zzz1415

export const AS_VERSION = 'as-1';
const MEMO_MS = 30 * 60_000;
type AiColsIndex = import('@/lib/use-ai-columns').AiColsIndex;
const memo = new Map<Mkt, { at: number; p: Promise<AsMarket> }>();

export interface AsMarket {
  v: string; market: Mkt; at: string; snapshotAt: string | null; intelAt: string | null;
  /** zzz1409b — companies whose own filings / concall text was read for the Transformation screen */
  text: { at: string; companies: number; notes: string[] } | null;
  universe: number; skipped: Record<string, number>;
  lists: Record<Exclude<ScreenId, 'SD'>, AsRow[]>; convergence: AsRow[];
  counts: Record<string, number>;
  commandCenter: AiSetupHit[];
  /** zzz1445 — three screens' results for EVERY scored company, for the columns and filters of other pages */
  columns: AiColsIndex;
  /** rows behind the lists, so the page can look a company up by key */
  index: Record<string, AsRow>;
}

const bare = (t: unknown) => String(t ?? '').toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/, '').replace(/\.(NS|BO)$/, '').trim();
const yieldNow = () => new Promise<void>((res) => setImmediate(res));

async function intelMap(m: Mkt): Promise<{ at: string | null; by: Map<string, { ev: EvidenceLine[]; held: boolean; rejected: boolean }> }> {
  const by = new Map<string, { ev: EvidenceLine[]; held: boolean; rejected: boolean }>();
  const doc = await kvGet<IntelPayload>(INTEL_KEY).catch(() => null);
  for (const r of doc?.rows ?? []) {
    if (r.market !== m) continue;
    by.set(bare(r.ticker), { ev: (r.evidence ?? []).map((e) => ({ family: e.family, tool: e.tool, line: e.line, date: e.date })), held: !!r.held, rejected: false });   // the owner's logbook rejects live in his browser — the page hides them
  }
  return { at: doc?.at ?? null, by };
}

async function scoreSnapshot(m: Mkt, rows: any[], intel: Awaited<ReturnType<typeof intelMap>>, own: TextStore | null = null, selected?:ReadonlySet<string>) {
  const rs = rsRanks(rows);
  const out: AsRow[] = [];
  const skipped: Record<string, number> = {};
  let i = 0;
  for (const r of rows) {
    if (++i % 150 === 0) await yieldNow();
    const t = bare(r.t); if (!t || (selected && !selected.has(t))) continue;
    const why = outOfUniverse(m, r);
    if (why) { skipped[why] = (skipped[why] || 0) + 1; continue; }
    const iv = intel.by.get(t);
    const x: AsInput = { m, t, n: String(r.n || t), ind: r.ind ?? r.sec ?? null, r, rs: rs.get(String(r.t).toUpperCase()) ?? null, evidence: iv?.ev ?? [], own: own?.by[t], held: !!iv?.held, rejected: !!iv?.rejected };
    const row = runAll(x);
    if (row) out.push(row);
  }
  return { out, skipped };
}

// Keep RS on the full market. Score just the authorised cohort, without the discovery top-60 cap.
export async function selectedProof(m:Mkt,symbols:readonly string[]) {
  const [snap,intel,own]=await Promise.all([getSnapshot(m),intelMap(m),readTextStore(m)]);
  if (!snap?.rows.length) throw Error('Snapshot unavailable');
  const {included,excluded}=proofUniverse(m,symbols,snap.rows);
  const {readIndexStrict,realDocsKv}=await import('../guidance-docs-store');
  const index=own ? await readIndexStrict(realDocsKv()).catch(()=>null) : null;
  const {lines,withheld}=indexedPassages(m,included,index?.rows ?? [],own?.docs ?? {},own?.by ?? {});
  const {out}=await scoreSnapshot(m,snap.rows,intel,own ? {...own,by:lines} : null,included);
  const rows=out.map(r=>({...r,res:{TI:r.res.TI},evidence:[...r.evidence.filter(e=>!lines[r.t]?.includes(e)),...(lines[r.t] || [])]}));
  return {ok:true,market:m,universe:rows.length,snapshotAt:snap.builtAt,intelAt:intel.at,textAt:own?.at ?? null,
    lists:{TI:rows},excluded,withheld,skipped:Object.fromEntries(Object.entries(excluded).map(([k,v])=>[k,v.length]))};
}

export async function aiHitsForSnapshot(m: Mkt, rows: any[]) {
  const scored = await scoreSnapshot(m, rows, await intelMap(m), await readTextStore(m));
  return coreAiSetupHits(scored.out);
}

async function build(m: Mkt): Promise<AsMarket> {
  const [snap, intel, own] = await Promise.all([getSnapshot(m), intelMap(m), readTextStore(m)]);
  const { out, skipped } = await scoreSnapshot(m, snap?.rows ?? [], intel, own);
  const ids = SCREENS.map((s) => s.id).filter((id) => id !== 'SD') as Array<Exclude<ScreenId, 'SD'>>;
  const lists = {} as AsMarket['lists'];
  const counts: Record<string, number> = { universe: out.length };
  for (const id of ids) {
    counts[id] = out.filter((r) => r.res[id].pass).length;
    // Do not discard passing transformations before the personal EMA and rejection filters.
    lists[id] = rankFor(out, id, id==='TI'?Math.max(60,counts[id]):60);
  }
  const conv = convergence(out, 60);
  counts.convergence = out.filter((r) => r.passes.length >= 2).length;
  const index: Record<string, AsRow> = {};
  for (const r of [...Object.values(lists).flat(), ...conv]) index[r.key] = slim(r);
  return { v: AS_VERSION, market: m, at: new Date().toISOString(), snapshotAt: (snap as any)?.builtAt ?? null, intelAt: intel.at,
    text: own ? { at: own.at, companies: Object.keys(own.by).length, notes: own.notes } : null,
    columns: columnsOf(out), universe: out.length, skipped, commandCenter: coreAiSetupHits(out), lists: mapLists(lists), convergence: conv.map(slim), counts, index };
}
/** zzz1445 — ticker → score / pass / one line, for 5-Bagger, 100-Bagger and Earnings Momentum. Not applicable = null, never 0. */
export function columnsOf(rows: AsRow[]): AiColsIndex {
  const cell = (r: ScreenResult) => ({ s: r.verdict === 'NA' ? null : Math.round(r.score), p: !!r.pass, h: r.headline.slice(0, 160) });
  const o: AiColsIndex = {};
  for (const r of rows) o[bare(r.t)] = { eps: cell(r.res.EPS), hb: cell(r.res.HB), em: cell(r.res.EM) };
  return o;
}
/** Lists carry only what the table needs; the full checks sit in `index` once per company. */
const thin = (r: AsRow): AsRow => ({ ...r, evidence: [], res: Object.fromEntries(Object.entries(r.res).map(([k, v]) => [k, { ...v, checks: [] }])) as unknown as AsRow['res'] });
const slim = (r: AsRow): AsRow => ({ ...r, evidence: r.evidence.slice(0, 6) });
const mapLists = (l: AsMarket['lists']) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v.map(thin)])) as AsMarket['lists'];

export function getAiScreeners(m: Mkt, force = false): Promise<AsMarket> {
  const hit = memo.get(m);
  if (hit && !force && Date.now() - hit.at < MEMO_MS) return hit.p;
  const p = build(m).catch((e) => { memo.delete(m); throw e; });
  memo.set(m, { at: Date.now(), p });
  return p;
}

/** zzz1490 — the transformation ladder of EVERY scored company: ticker → step 1–10 and the sentence behind it (Multibagger Bets). */
export async function ladderFor(m: Mkt, rows: any[]): Promise<Map<string, { stage: number; why: string }>> {
  const { out } = await scoreSnapshot(m, rows, await intelMap(m), await readTextStore(m)), by = new Map<string, { stage: number; why: string }>();
  for (const r of out) { const c = r.res.TI.checks.find((x) => x.id === 'stage'), k = c?.why.match(/^stage (\d+) · (.+)$/); if (k) by.set(r.t, { stage: Number(k[1]), why: k[2] }); }
  return by;
}

/** Hold / Sell check for named holdings — run on any company in the snapshot (large ones too: you own them). */
export async function bookCheck(m: Mkt, tickers: string[]): Promise<Array<{ t: string; n: string; found: boolean; res: ScreenResult | null }>> {
  const snap = await getSnapshot(m);
  const by = new Map<string, any>();
  for (const r of (snap?.rows as any[]) ?? []) by.set(bare(r.t), r);
  const intel = await intelMap(m);
  const rs = rsRanks((snap?.rows as any[]) ?? []);
  return tickers.slice(0, 150).map((t0) => {
    const t = bare(t0); const r = by.get(t);
    if (!r) return { t, n: t, found: false, res: null };
    const x: AsInput = { m, t, n: String(r.n || t), ind: r.ind ?? r.sec ?? null, r, rs: rs.get(String(r.t).toUpperCase()) ?? null, evidence: intel.by.get(t)?.ev ?? [], held: true, rejected: false };
    return { t, n: x.n, found: true, res: RUNNERS.SD(x) };
  });
}

/** zzz1402 — the Transformation read for ONE company (Command Center brief), in or out of the screens' universe. */
export async function screenOne(m: Mkt, ticker: string, extra: EvidenceLine[] = []): Promise<{ ti: ScreenResult | null; passes: ScreenId[]; name: string; ind: string | null; evidence: EvidenceLine[]; outOf: string | null } | null> {
  const t = bare(ticker);
  const [snap, intel] = await Promise.all([getSnapshot(m), intelMap(m)]);
  const rows: any[] = snap?.rows ?? [];
  const r = rows.find((x) => bare(x.t) === t);
  if (!r) return null;
  const rs = rsRanks(rows);
  const iv = intel.by.get(t);
  const x: AsInput = { m, t, n: String(r.n || t), ind: r.ind ?? r.sec ?? null, r, rs: rs.get(String(r.t).toUpperCase()) ?? null, evidence: [...(iv?.ev ?? []), ...extra], held: !!iv?.held, rejected: false };
  const all = runAll(x);
  const ti = all ? all.res.TI : isLenderInd(x.ind) ? null : RUNNERS.TI(x);
  return { ti, passes: all?.passes ?? [], name: x.n, ind: x.ind, evidence: x.evidence, outOf: outOfUniverse(m, r) };
}

/** zzz1446 — every AI screen's own result for one company (company page). Same inputs as the lists, so the same scores. */
export async function screensFor(m: Mkt, ticker: string): Promise<{ row: AsRow | null; outOf: string | null } | null> {
  const t = bare(ticker);
  const [snap, intel, own] = await Promise.all([getSnapshot(m), intelMap(m), readTextStore(m)]);
  const rows: any[] = snap?.rows ?? [], r = rows.find((x) => bare(x.t) === t);
  if (!r) return null;
  const iv = intel.by.get(t);
  return { row: runAll({ m, t, n: String(r.n || t), ind: r.ind ?? r.sec ?? null, r, rs: rsRanks(rows).get(String(r.t).toUpperCase()) ?? null, evidence: iv?.ev ?? [], own: own?.by[t], held: false, rejected: false }), outOf: outOfUniverse(m, r) };
}

/** zzz1415 — why one company is (not) on one AI screen, or on Convergence ('CV'): every check with its figure. */
export async function whyAi(m: Mkt, q: string, screen: Exclude<ScreenId, 'SD'> | 'CV', all = false): Promise<WhyAnswer> {
  const [snap, intel, own] = await Promise.all([getSnapshot(m), intelMap(m), readTextStore(m)]);
  const rows: any[] = snap?.rows ?? [];
  if (!rows.length) throw new Error('the stock-screener snapshot is not built yet');
  const f = findCompany(rows, q, (r) => ({ t: bare(r.t), n: r.n }));
  if (f.kind === 'none') return absentAnswer(q, `No company in our ${m === 'IN' ? 'India' : 'USA'} data matches this. Check the ticker or the market.`);
  if (f.kind === 'many') return chooseAnswer(q, f.rows.map((r) => ({ t: bare(r.t), n: String(r.n || r.t) })));
  const r = f.row, t = bare(r.t), iv = intel.by.get(t);
  const x: AsInput = { m, t, n: String(r.n || t), ind: r.ind ?? r.sec ?? null, r, rs: rsRanks(rows).get(String(r.t).toUpperCase()) ?? null, evidence: iv?.ev ?? [], own: own?.by[t], held: !!iv?.held, rejected: !!iv?.rejected };
  const lists = await getAiScreeners(m);
  return explainAi(x, screen, (screen === 'CV' ? lists.convergence : lists.lists[screen]).some((z) => z.t === t && (all || screen === 'CV' || z.res[screen].pass)), all);
}
/** Pure part of whyAi. `listed` = on the list the page shows (its best 60, kept 30 minutes; `all` = "passes only" is off). */
export function explainAi(x: AsInput, screen: Exclude<ScreenId, 'SD'> | 'CV', listed: boolean, all = false): WhyAnswer {
  const out = outOfUniverse(x.m, x.r);
  const uni: WhyStep = { label: 'Small or mid size, and traded enough', ok: !out, detail: `${out ? `${out}; ` : ''}market value ${showMoney(x.r.mc, x.m)}` };
  const row = runAll(x);
  if (!row) return decide(x.t, x.n, [uni], { listed: false });
  const late = screen==='TI'?'All passes are ranked first. Non-passes fill up to 60 places.':'The list shows the best 60 and is worked out every 30 minutes.';
  if (screen === 'CV') {
    const n = row.passes.length;
    return decide(x.t, x.n, [uni, { label: 'Passes 2 or more of the six buy screens', ok: n >= 2, detail: `passes ${n}` },
      ...SCREENS.filter((s) => s.id !== 'SD').map((s): WhyStep => ({ label: `${row.res[s.id].pass ? 'Passes' : 'Does not pass'} ${s.name}`, ok: null, detail: row.res[s.id].headline }))], { listed, unclear: late });
  }
  const res = row.res[screen], scored = res.verdict !== 'NA' && res.verdict !== 'AVOID';
  const rules: WhyStep[] = !all ? [] : [{ label: 'Verdict better than Avoid', ok: scored, detail: res.verdict === 'NA' ? 'not scored' : res.verdict.toLowerCase() },
    ...(scored && !listed ? [{ label: 'Among the best 60', ok: false, detail: 'the list stops at 60 companies, passes first' }] : [])];
  // a screen weighs its checks: a failed check is shown as a note, only the screen's own result decides
  return decide(x.t, x.n, [uni, { label: `Passes ${SCREENS.find((s) => s.id === screen)?.name}`, ok: all || (listed && !res.pass) ? null : res.pass, detail: `${res.pass ? '' : 'no: '}${res.headline} (score ${res.score})` }, ...rules,
    ...res.checks.map((c): WhyStep => ({ label: `${c.state === 'pass' ? 'Check met' : c.state === 'fail' ? 'Check not met' : 'Not known'} · ${c.label}`, ok: null, detail: c.why })),
    ...(res.missing.length ? [{ label: 'Next evidence to look for', ok: null, detail: res.missing.join(' · ') }] : [])], { listed, unclear: late });
}

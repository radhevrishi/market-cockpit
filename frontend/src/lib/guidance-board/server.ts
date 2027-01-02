import { applyVerifiedPairs } from './verified-pairs';
import { reviewDisclosure,collapseReviews } from './disclosure-review';
import { readIndiaResults, saveAnnouncementStatements, type IndiaStatementLink } from './india-results';
import { linkContext } from './filing-context';
import { periodResult } from '../guidance-upgrades-validate';
// zzz1429 — Guidance board: the server builder, one run per market. Reads the engine's own 120-day answer (never extracts again), adds what
// the site already holds (graded US results, screener snapshot, daily prices, estimate history) and keeps its own record, so the history
// grows past 120 days and the facts of the day stay as they were first seen. No AI, no paid source.
import {annualRecords,reconcileAnnual} from './annual';
import {replayIndia,type RecheckState} from './india-recheck';
import {archivedPriors,retainTargets} from './prior-targets';
import {indiaRevisionQuotes} from './sector-revisions';
import {attachUsQuarterEvidence} from './us-quarter-server';
import {indiaScope} from './india-scope';
import {reviewUsTargets,retainUsPriors} from './us-targets';
import {getDoc,readIndexStrict,realDocsKv} from '../guidance-docs-store';
import { withReviewedRates } from './filing-checks';
import { marketDate } from '../exchange-calendar';
import { readDeliveries } from './delivery-server';
import type { GbDelivery } from './delivery';
import { readUsObserved } from './us-observed';
import { peerValues, researchFor } from './research';
import { coversFirst, disclosureKey, uniqueDisclosures } from './identity';
import { sameGuide } from './comparison';
import { kvGet, kvMGet, kvSet, kvGetStrict, kvBackend, kvSetDurable } from '../kv';
import type { Overflow } from './overflow';
import { allowRecovery } from './refresh';
import { isUsableLastGood, lastGoodKey } from '../guidance-lastgood';
import type { GuidanceEvent, GuReviewItem } from '../guidance-upgrades-types';
import { getSnapshot } from '../screener/snapshot-cache';
import type { ScreenRow } from '../screener/types';
import { yieldToServer } from '../screener/yield';
import { getDailySeries } from '../chart-data';
import { yahooEstimateTrend, type EstimateTrendRow } from '../us-prices';
import { anchorFor } from '../us-estimate-revision';
import { readGgLedgers } from '../growth-guidance-ledger';
import { loadUsSessions } from '../guidance-upgrades-candidates';
import { US_ENGINE_PREVIOUS_VERSIONS, US_ENGINE_VERSION } from '../us-engine-version';
import { getEurUsd, getUsdInr } from '../fx';
import { BENCH, GB_VERSION, KEEP_DAYS, SHOW_DAYS } from './config';
import { fromEvent, fromFirst, identifyFirst, repairBankTargets, isNum, tidy, supersedes } from './normalise';
import { barsToCloses, priceRead, sectorReturn, type Closes } from './reaction';
import { beatCheck, credibility, headIndex, stopsOf, streetGap, type CredCounts } from './score';
import { expectedMove, partTests, studyRows } from './study';
import type { GbChange, GbEst, GbMarket, GbPayload, GbRecord, GbReject, GbRow, GbTide } from './types';

const validDay = (d:string,today:string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d<=today && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
const DAY = 86_400_000;
export const boardKey = (m: GbMarket) => `guidance-board:v${GB_VERSION}:${m}`;
export const recordKey = (m: GbMarket) => `guidance-board:rec:v${m==='IN'?5:3}:${m}`;
interface Store { targets?:GbRecord[]; replay?:RecheckState; v: 1; since: string; rows: GbRecord[]; statements?:IndiaStatementLink[] }
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** New reading over the stored one: figures follow the engine (it corrects itself), facts of the day stay as first seen. */
export function mergeRecords(old: readonly GbRecord[], now: readonly GbRecord[], today: string): GbRecord[] {
  now=now.filter(r=>validDay(r.d,today));
  // Repair both sides before transferring historical observations. An old
  // cache may have two siblings, even when today's input contains just one.
  old=uniqueDisclosures(old.filter(r=>validDay(r.d,today)).map(repairBankTargets),now);
  now=uniqueDisclosures(now,old);
  const by = new Map(old.map((r) => [r.id, r])), from = now.reduce((m, r) => (r.d < m ? r.d : m), '9999');
  const inWindow = old.filter((r) => r.d >= from).length, whole = now.length >= inWindow * 0.6;   // a half-empty answer never deletes the record
  const out = now.map((r) => {
    const o = by.get(r.id); if (!o || o.t!==r.t || o.m!==r.m || o.d!==r.d) return r;
    const ch = r.ch.map((c) => { const k = o.ch.find((x) => sameGuide(x,c) && !c.review && !x.review); return k?.est != null ? { ...c, est: k.est } : c; });
    const keepJoin = r.m!=='US'||r.src.u===o.src.u;
    return { ...r, ch, first: o.first, initialPe:o.initialPe, beat: keepJoin?o.beat ?? r.beat:r.beat,
      jv:keepJoin?o.jv:undefined, ...(keepJoin&&o.usEvidence?{usEvidence:o.usEvidence}:{}), est: o.est ?? r.est, px: o.d === r.d ? o.px : undefined };
  });
  const ids = new Set(now.map((r) => r.id));
  for (const r of old) if (!ids.has(r.id) && (r.d < from || !whole)) {
    // Older entries may have left the extraction window. Preserve the
    // disclosure and price observations, but retire a false comparison.
    const reported = (c:GbChange) => periodResult(c.quote) || periodResult(c.priorQuote);
    if (r.k==='UNSURE' || r.k==='CONTEXT' || !r.ch.some(reported)) { out.push(r); continue; }
    const reason='Reported quarterly or annual performance';
    out.push({...r,k:'UNSURE',review:[...new Set([...(r.review??[]),reason])],
      ch:r.ch.map(c=>reported(c)?{...c,review:reason,d:null,e:null,bps:null,absolute:null,streak:undefined}:c)});
  }
  return out.filter((r) => daysBetween(r.d, today) <= KEEP_DAYS).sort((a, b) => b.d.localeCompare(a.d) || a.t.localeCompare(b.t));
}

// Only US raises need the new observed-earnings evidence. Other records
// retain their warm comparisons and do not trigger extra day reads.
const joinVersion = (r:GbRecord) => r.m==='US'&&r.k==='RAISE'?5:4;
const basisOf=(value:unknown)=>String(value??'').trim().toUpperCase().replace(/[- ]/g,'_').replace(/^(?:ADJUSTED|NON_GAAP)$/,'NON_GAAP').replace(/^(?:UNSTATED|REPORTED)$/,'');
const FIG: Record<string, string[]> = { revenue: ['REVENUE'], eps: ['EPS', 'ADJ_EPS'], ebitda: ['EBITDA'], operating_income: ['EBIT'], net_income: ['NET_PROFIT'], free_cash_flow: ['FCF'] };
const per = (p: unknown) => String(p ?? '').toUpperCase().replace(/\s+/g, ' ').replace(/FY(?:20)?(\d{2})\b/, 'FY$1').trim();
const DIV: Record<string, number> = { B: 1e9, M: 1e6, K: 1e3, '': 1 };
/** From the graded result of that day: by how much the quarter beat, and the analysts' figure for each guided measure. */
export function joinGraded(r: GbRecord, row: any): GbRecord {
  const g = row?.grade_input ?? {}, figs: any[] = Array.isArray(row?.guidance_figures) ? row.guidance_figures : [];
  const ch: GbChange[] = r.ch.map((c) => {
    if (c.est != null || c.pct || c.review || c.scope==='segment' || c.scope==='standalone' || c.cur!=='$') return c;
    const f = figs.find((x) => FIG[x?.metric]?.includes(c.m) && per(c.per) && per(x.period_label) === per(c.per)
      && (!x.currency || /^(USD|\$)$/i.test(x.currency))
      && basisOf(c.basis)===basisOf(x.basis) && isNum(x.est) && (c.m !== 'ADJ_EPS' || (basisOf(x.basis)==='NON_GAAP' && /^Adj/.test(c.name))) && (c.m !== 'EPS' || basisOf(x.basis)!=='NON_GAAP'));
    return f && DIV[c.u] ? { ...c, est: Math.round((f.est / DIV[c.u]) * 10_000) / 10_000 } : c;
  });
  const usEvidence=readUsObserved(r,row);
  return { ...r, ch, jv: joinVersion(r), ...(usEvidence?{usEvidence}:{}), beat: { eps: isNum(g.consensus_beat_abs) ? g.consensus_beat_abs : null, revPct: isNum(g.revenue_beat_pct) ? g.revenue_beat_pct : null, revM: isNum(row?.revenue_curr_musd) ? row.revenue_curr_musd : null } };
}
/** Next year's EPS estimate now against the one before the announcement. The starting value is kept once seen; the fiscal year too. */
export function readEstimate(rows: readonly EstimateTrendRow[], date: string, now: Date, old: GbEst | null | undefined): GbEst | null {
  const at = now.toISOString(), chg = (a: number | null, b: number | null) => (isNum(a) && isNum(b) && Math.abs(a) >= 0.05 ? Math.round(((b - a) / Math.abs(a)) * 1000) / 10 : null);
  if (old?.end && isNum(old.from)) {
    const r = rows.find((x) => x.end_date === old.end && isNum(x.current)); if (!r) return { ...old, at };
    return { ...old, to: r.current, chg: chg(old.from, r.current), up: Math.max(old.up ?? 0, r.up30 ?? 0), down: Math.max(old.down ?? 0, r.down30 ?? 0), at };
  }
  const age = Math.floor((now.getTime() - Date.parse(date)) / DAY), k = anchorFor(age); if (!k) return null;
  const r = rows.find((x) => x.period === '+1y' && isNum(x[k]) && isNum(x.current)) ?? rows.find((x) => x.period === '0y' && isNum(x[k]) && isNum(x.current));
  if (!r) return null;
  const c = chg(r[k], r.current); if (c == null) return null;
  return { chg: c, from: r[k], to: r.current, up: age < 7 ? r.up7 : r.up30, down: age < 7 ? r.down7 : r.down30, end: r.end_date, at };
}

async function pool<T>(list: readonly T[], n: number, until: number, fn: (x: T) => Promise<void>): Promise<number> {
  let i = 0, left = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const x = list[i++]; if (Date.now() > until) { left++; continue; } await fn(x).catch(() => null); await yieldToServer(); } }));
  return left;
}
/** Only finished sessions: today's bar is left out until a quarter of an hour after the close (15:30 India, 16:00 New York). */
export function finished(x: Closes, m: GbMarket, now: Date): Closes {
  const tz = m === 'IN' ? 'Asia/Kolkata' : 'America/New_York', p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const g = (t: string) => p.find((q) => q.type === t)?.value ?? '', today = `${g('year')}-${g('month')}-${g('day')}`, min = Number(g('hour')) * 60 + Number(g('minute'));
  const done=min >= (m === 'IN' ? 945 : 975);
  let n=x.d.length;
  while(n && (x.d[n-1]>today || (!done && x.d[n-1]===today)))n--;
  if(n===x.d.length)return x;
  return { d: x.d.slice(0, n), c: x.c.slice(0, n) };
}

/** Raises against cuts per sector, last 60 days, pulled toward the whole market (6 statements' worth). */
export function tides(rows: ReadonlyArray<Pick<GbRow, 'k' | 'd' | 'sec' | 't'>>, today: string): { all: GbTide; by: GbTide[] } {
  const g = rows.filter((r) => (r.k === 'RAISE' || r.k === 'CUT') && validDay(r.d,today) && daysBetween(r.d, today) < 60), all = { up: 0, down: 0 }, m = new Map<string, { up: Set<string>; down: Set<string> }>();
  for (const r of g) { all[r.k === 'RAISE' ? 'up' : 'down']++; if (!r.sec) continue; let s = m.get(r.sec); if (!s) m.set(r.sec, s = { up: new Set(), down: new Set() }); s[r.k === 'RAISE' ? 'up' : 'down'].add(r.t); }
  const base = all.up + all.down ? all.up / (all.up + all.down) : 0.5;
  return { all: { sec: 'All', ...all, share: Math.round(base * 100) }, by: [...m].map(([sec, s]) => ({ sec, up: s.up.size, down: s.down.size, share: Math.round(((s.up.size + 6 * base) / (s.up.size + s.down.size + 6)) * 100) })).sort((a, b) => b.share - a.share || b.up - a.up) };
}

type LedgerRow = { date?: string; revision?: string; withdrawn?: boolean };
/** Statements on record before this one: the board's own and the growth-guidance ledger, one per date and kind. */
export function earlier(t: string, date: string, own: readonly GbRecord[], led: readonly LedgerRow[]): CredCounts {
  const seen = { raised: new Set<string>(), cut: new Set<string>(), repeated: new Set<string>() };
  for (const r of own) if (r.t === t && r.d < date) { const k = r.k === 'RAISE' ? 'raised' : r.k === 'CUT' ? 'cut' : r.k === 'REAFFIRM' ? 'repeated' : null; if (k) seen[k].add(r.d); }
  const mine = [...seen.raised, ...seen.cut, ...seen.repeated];
  for (const e of led) { const d = String(e.date || '').slice(0, 10); if (!validDay(d,date) || d >= date || mine.some((x) => Math.abs(daysBetween(x, d)) <= 5)) continue; const k = e.withdrawn || e.revision === 'LOWERED' || e.revision === 'WITHDRAWN' ? 'cut' : e.revision === 'RAISED' ? 'raised' : e.revision === 'MAINTAINED' ? 'repeated' : null; if (k) seen[k].add(d); }
  return { raised: seen.raised.size, cut: seen.cut.size, repeated: seen.repeated.size };
}

export interface Extra { snap: Map<string, ScreenRow>; led: Map<string, LedgerRow[]>; deliveries?:Map<string,GbDelivery>; snapshotAt?:string }
/** Records + what the site knows today → the page. Pure apart from its inputs. */
export function assemble(m: GbMarket, recs: readonly GbRecord[], x: Extra, now: Date): Pick<GbPayload, 'rows' | 'study' | 'parts' | 'tide' | 'all'> {
  const today = marketDate(m,now);
  recs=uniqueDisclosures(recs.filter(r=>r.m===m&&validDay(r.d,today)));
  const peers=peerValues(x.snap);
  const moved = recs.filter((r) => r.k === 'RAISE' || r.k === 'CUT'), up = moved.filter((r) => r.k === 'RAISE').length, rep = recs.filter((r) => r.k === 'REAFFIRM').length;
  const good = 0.5 * up + 0.25 * rep, base = Math.max(0.5, Math.min(0.9, good + (moved.length - up) ? good / (good + moved.length - up) : 0.7));
  const head = (r: GbRecord) => headIndex(r.ch, r.k !== 'CUT'), exp = expectedMove(recs.filter((r) => r.k === 'RAISE').map((r) => ({ size: r.ch[head(r)]?.e ?? null, react: r.px?.reactA ?? null })));
  const byT = new Map<string, GbRecord[]>(); for (const r of recs) byT.set(r.t, [...(byT.get(r.t) || []), r]);
  const rows: GbRow[] = recs.map((r) => {
    const s = x.snap.get(r.t), h = head(r), size = r.ch[h]?.e ?? null, own = byT.get(r.t)!, cred = credibility(earlier(r.t, r.d, own, x.led.get(r.t) || []), base);
    const bc = beatCheck(r.ch, r.beat), gap = streetGap(r.ch), e = r.k === 'RAISE' ? exp(size) : null, ext50 = s && isNum(s.px) && isNum(s.sma50) && s.sma50 > 0 ? Math.round((s.px / s.sma50 - 1) * 1000) / 10 : null;
    const later = own.filter((o) => o.d > r.d && o.k !== 'INITIATE' && o.k !== 'UNSURE' && !!r.ch[h] && o.ch.some(c=>supersedes(c,r.ch[h],o.k))).map((o) => o.d).sort().pop() ?? null;
    const sc = null; // v3 uses research.score only
    return { ...r, n: s?.n || r.n, sec: s ? (s.tvSec ?? s.sec) : null, ind: s?.ind ?? null, mc: isNum(s?.mc) ? s!.mc : null, stage: s?.twSt ?? null, rs: s?.rsR ?? null, ext50, fsc: s?.fsc ?? null, head: h, bc, gap, cred, sc, exp: e, tide: null, newer: later, stop: r.k === 'RAISE' || r.k === 'MIXED' ? stopsOf(r, h) : [] };
  });
  for(const row of rows){
    const s=x.snap.get(row.t);
    row.delivery=x.deliveries?.get(row.t);
    row.research=researchFor(row,s,today,peers(s),x.snapshotAt);
  }
  const td = tides(rows, today), of = new Map(td.by.map((s) => [s.sec, s]));
  for (const r of rows) { const s = r.sec ? of.get(r.sec) : null; if (s && r.k === 'RAISE') r.tide = s.up - 1 >= 4 && s.share >= td.all.share ? 'sector' : s.down >= 3 && s.share <= td.all.share - 12 ? 'against' : 'own'; }
  return { rows, study: studyRows(rows, BENCH[m].cost), parts: partTests(rows), tide: td.by, all: td.all };
}

const busy = new Map<GbMarket, Promise<GbPayload>>();
export function buildBoard(m: GbMarket, budgetMs = 6 * 60_000): Promise<GbPayload> {
  let p = busy.get(m); if (!p) busy.set(m, p = build(m, budgetMs).finally(() => busy.delete(m)));
  return p;
}
async function build(m: GbMarket, budgetMs: number): Promise<GbPayload> {
  const t0 = Date.now(), until = t0 + budgetMs, now = new Date(), nowS = now.toISOString(), today = marketDate(m,now);
  // A database timeout is not an empty ledger. Abort the build before
  // writing partial history, and leave the last published board readable.
  const read=kvBackend()==='pg'?kvGetStrict:kvGet;
  const write=kvBackend()==='pg'?kvSetDurable:kvSet;
  const lg = await read<{ savedAt: number; overflow?: Overflow; body: { events: GuidanceEvent[]; reviewQueue?: GuReviewItem[] } }>(lastGoodKey('120D', 'ALL'));
  if (!isUsableLastGood(lg)) throw new Error('the 120-day guidance answer is not stored yet');
  const events = (lg.body.events as GuidanceEvent[]).filter((e) => e.market === m), rejected: GbReject[] = [];
  for (const e of events) for (const i of e.validationIssues || []) if (i.severity === 'INVALID') rejected.push({ t: e.ticker, d: e.announcement_date.slice(0, 10), text: i.text });
  const store = await read<Store>(recordKey(m)) ?? await read<Store>(m==='IN'?'guidance-board:rec:v4:IN':'guidance-board:rec:v2:US') ?? (m==='IN' ? await read<Store>('guidance-board:rec:v3:IN') : null), first = store ? nowS : '';   // '' = part of the first fill, so no speed is claimed for it
  const tail=(rows?:GbRecord[])=>rows?.filter(r=>r.m===m).map(r=>({...r,first}))??[];
  const automatic=[...events.map(e=>fromEvent(e,first)),...tail(lg.overflow?.events)].filter((r):r is GbRecord=>!!r&&validDay(r.d,today));
  for(const r of automatic){
    if(r.k!=='RAISE'&&r.k!=='CUT')continue;
    if(!/^https?:\/\//i.test(r.src.u||'')||!r.ch.some(c=>c.b&&c.quote&&!c.review&&isNum(c.d)&&c.d!==0)){
      r.k='UNSURE';
      r.review=[...(r.review??[]),'Original disclosure or comparable guidance wording unavailable'];
    }
  }
  const cutoff=new Date(Date.parse(today)-(SHOW_DAYS-1)*DAY).toISOString().slice(0,10);
  const firsts=[...(lg.body.reviewQueue || []).filter(q=>q.market===m).map(q=>fromFirst(q,first)),...tail(lg.overflow?.firsts)]
    .filter((r):r is GbRecord=>!!r&&validDay(r.d,today)&&r.d>=cutoff)
    .map(r=>repairBankTargets({...r,ch:r.ch.map(identifyFirst)}))
    .filter(r=>!automatic.some(o=>coversFirst(o,r)));
  const queued=new Set(firsts.map(r=>disclosureKey(indiaScope(r))));
  // Read only previously stored material on this path. If an index read
  // fails the previous board stays live. New filings use the same parser.
  const kv=realDocsKv(1500);
  const index=m==='IN'?await readIndexStrict(kv):null;
  if(m==='IN'&&!index?.rows?.length&&store?.replay?.items.length)throw Error('Missing India document index');
  const replay=m==='IN'?await replayIndia(index?.rows??[],store?.replay,today,cutoff,new Set(firsts.map(r=>r.t)),
    id=>getDoc(id,kv),indiaRevisionQuotes,t0,Math.min(until,Date.now()+5000)):null;
  const docs=replay?.index??[];
  const previous=store?.rows??[];
  const inputs=m==='IN' ? applyVerifiedPairs(withReviewedRates(reconcileAnnual([...automatic,...firsts],
    annualRecords(docs,today,first)),today,first),today).map(indiaScope) : automatic.map(r=>reviewUsTargets(r));
  const targets=m==='IN'?retainTargets(store?.targets??[],inputs,cutoff,today):retainUsPriors(store?.targets??[],previous,cutoff,today);
  const td=tidy(inputs,m==='IN'?archivedPriors([...targets,...previous],cutoff):undefined);
  const extraOnly=(r:GbRecord)=>queued.has(disclosureKey(r))&&r.k==='INITIATE';
  const starts=(m==='IN'?td.rows.filter(extraOnly):tidy(firsts).rows).sort((a,b)=>b.d.localeCompare(a.d));
  await yieldToServer();
  // Preserve earlier ledgers for rollback, carrying only dated observations.
  const legacy=store?null:await read<Store>('guidance-board:rec:'+(m==='IN'?'v2:':'v1:')+m);
  const priorPrices=new Map(uniqueDisclosures(legacy?.rows??[],td.rows).map(r=>[r.id,r]));
  let recs=mergeRecords(m==='IN'?applyVerifiedPairs(previous,today).map(indiaScope):previous.map(r=>reviewUsTargets(r)),td.rows.filter(r=>!extraOnly(r)),today);
  if(m==='US')recs=recs.map(r=>reviewUsTargets(r,targets));
  if(m==='IN')recs=collapseReviews(recs.map(r=>reviewDisclosure(r,today))).sort((a,b)=>b.d.localeCompare(a.d)||a.t.localeCompare(b.t));
  if(!store)for(const r of recs){
    const old=priorPrices.get(r.id);
    if(r.k!=='CONTEXT'&&old?.d===r.d&&old.t===r.t&&old.m===m){r.px=old.px;r.first=old.first;r.est=old.est;}
  }
  const usPrints:unknown[]=[];

  // the results of the day (USA): only for statements that do not have them yet
  if (m === 'US') {
    const want = new Set<string>(); for (const r of recs) if (r.jv !== joinVersion(r) && daysBetween(r.d, today) <= 125) for (let k = -1; k <= 3; k++) want.add(new Date(Date.parse(r.d) + k * DAY).toISOString().slice(0, 10));
    const days = [...want].filter((d) => d <= today && ![0, 6].includes(new Date(d).getUTCDay())).sort().reverse(), by = new Map<string, Array<{ d: string; row: any }>>(), need = new Set(recs.filter((r) => r.jv !== joinVersion(r)).map((r) => r.t));
    for (let i = 0; i < days.length && Date.now() < t0 + budgetMs / 3; i += 10) {
      const s = await loadUsSessions(days.slice(i, i + 10), [US_ENGINE_VERSION, ...US_ENGINE_PREVIOUS_VERSIONS.slice(0, 2)], kvMGet, 5, { concurrency: 2, budgetMs: 20_000 });
      for (const x of s.rows) for (const tier of Object.values(x.payload.by_tier as Record<string, any[]>)) for (const row of tier || []) { const t = String(row?.ticker || '').toUpperCase(); if (need.has(t)) by.set(t, [...(by.get(t) || []), { d: x.date, row }]); }
      await yieldToServer();
    }
    for(const entries of by.values())for(const entry of entries)usPrints.push(entry.row);
    recs = recs.map((r) => { if (r.jv === joinVersion(r)) return r; const c = (by.get(r.t) || []).filter((x) => daysBetween(r.d, x.d) >= -1 && daysBetween(r.d, x.d) <= 3).sort((a, b) => Math.abs(daysBetween(r.d, a.d)) - Math.abs(daysBetween(r.d, b.d)))[0]; return c ? joinGraded(r, c.row) : r; });
  }

  // prices: once per finished session and company
  const B = BENCH[m], snapD = await getSnapshot(m), snap = new Map((snapD?.rows || []).map((r) => [r.t.toUpperCase(), r]));
  const tickers=[...new Set([...recs.map(r=>r.t),...starts.map(r=>r.t)])];
  const deliveryJob=readDeliveries(m,tickers,now,recs,usPrints).catch(()=>null);
  const ledgerJob=readGgLedgers(tickers,m).catch(()=>new Map()) as Promise<Map<string,LedgerRow[]>>;
  for(const r of recs){
    const s=snap.get(r.t);
    if(r.k!=='CONTEXT' && !r.initialPe && snapD?.builtAt && snapD.builtAt<=nowS && s && !s.pxConflict && isNum(s.pe) && s.pe>0 && snapD.builtAt.slice(0,10)>=r.d)
      r.initialPe={value:s.pe,at:snapD.builtAt.slice(0,10)};
  }
  const closes = async (t: string) => { const s = await getDailySeries(m, t, '2y'); return s?.bars?.length ? finished(barsToCloses(s.bars), m, now) : null; };
  const [small, big] = await Promise.all([closes(B.small).catch(() => null), closes(B.big).catch(() => null)]);
  const bench = small ?? big, lastS = bench ? bench.d[bench.d.length - 1] : '', failed = new Set<string>();
  if (bench) {
    const groups=new Map<string,Map<string,Closes>>();
    const by = new Map<string, GbRecord[]>(); for (const r of recs) if (r.k!=='CONTEXT' && daysBetween(r.d, today) <= 130 && !(r.px?.announcementDate && r.px.lastD >= lastS && r.px.lastD<=today)) by.set(r.t, [...(by.get(r.t) || []), r]);
    const todo = [...by].sort((a, b) => b[1][0].d.localeCompare(a[1][0].d));
    const left = await pool(todo, 5, t0 + budgetMs * 0.75, async ([t, rs]) => {
      const s = await closes(t).catch(() => null); if (!s) { failed.add(t); return; }
      const stock=snap.get(t),sector=stock?.tvSec??stock?.sec;
      if(sector&&!stock?.pxConflict){
        if(!groups.has(sector))groups.set(sector,new Map());
        groups.get(sector)!.set(t,s);
      }
      const mc = stock?.mc, b = (isNum(mc) && mc >= B.line ? big : small) ?? bench;
      for (const r of rs) {
        const p=priceRead(s,b,r.d);
        if(p)r.px={...p,benchmark:b===big?B.big:B.small};
        else if(r.px?.lastD && r.px.lastD>today)r.px=null;
      }
    });
    for(const r of recs){
      const stock=snap.get(r.t),sector=stock?.tvSec??stock?.sec;
      const group=sector&&groups.get(sector);
      if(!group||!r.px?.announcementDate||stock?.pxConflict)continue;
      const comparison=sectorReturn(group,r.t,r.px.announcementDate,r.px.lastD);
      if(comparison&&(!r.px.sectorReturn||comparison.n>=r.px.sectorReturn.n))
        r.px.sectorReturn={...comparison,sector};
    }
    if (left) failed.add(`+${left}`);
  }
  // analysts' estimates: once a day per company, for 90 days after a raise or a cut
  const estTodo = recs.filter((r) => (r.k === 'RAISE' || r.k === 'CUT' || r.k === 'MIXED') && daysBetween(r.d, today) < 90 && !(r.est && now.getTime() - Date.parse(r.est.at) < 20 * 3_600_000));
  const tick = new Map<string, GbRecord[]>(); for (const r of estTodo) tick.set(r.t, [...(tick.get(r.t) || []), r]);
  await pool([...tick], 4, until, async ([t, rs]) => { const e = await yahooEstimateTrend(m === 'IN' ? `${t}.NS` : t); if (e.length) for (const r of rs) r.est = readEstimate(e, r.d, now, r.est); });

  const nextStore:Store={v:1,since:store?.since??today,rows:recs,targets,replay:replay?.state};
  if(m==='US')await write(recordKey(m),nextStore,KEEP_DAYS*86_400);
  const [led,deliveries]=await Promise.all([ledgerJob,deliveryJob]);
  const a = assemble(m, recs, { snap, led, deliveries:deliveries??undefined, snapshotAt:snapD?.builtAt }, now);
  const extra: GbRow[] = starts.map((r) => { const s = snap.get(r.t); return { ...r, n: s?.n || r.n, sec: s ? (s.tvSec ?? s.sec) : null, ind: s?.ind ?? null, mc: s?.mc ?? null, stage: s?.twSt ?? null, rs: s?.rsR ?? null, ext50: null, fsc: s?.fsc ?? null, head: 0, bc: null, gap: null, cred: credibility({ raised: 0, cut: 0, repeated: 0 }, 0.7), sc: null, exp: null, tide: null, newer: null, stop: [] }; });
  for(const r of extra){
    r.delivery=deliveries?.get(r.t);
    r.research=researchFor(r,snap.get(r.t),today,null,snapD?.builtAt);
  }
  const [eurUsd, inr] = await Promise.all([getEurUsd().catch(() => null), getUsdInr().catch(() => null)]);
  const seen = new Set<string>(), asked = recs.filter((r) => (r.k === 'RAISE' || r.k === 'CUT' || r.k === 'MIXED') && daysBetween(r.d, today) < 90);
  const visible=uniqueDisclosures([...a.rows.filter(r=>r.d>=cutoff),...extra]);
  let resultReadFailed=false;
  if(m==='IN'){
    linkContext(visible,docs,today);
    const results=await readIndiaResults(visible,today,deliveries??undefined,store?.statements).catch(()=>null);
    nextStore.statements=results?saveAnnouncementStatements(visible,results,today):store?.statements;
    await write(recordKey(m),nextStore,KEEP_DAYS*86_400);
    if(!results)resultReadFailed=true;
    else {
      const peers=peerValues(snap);
      for(const row of visible){
        const data=results.get(row.id);
        if(!data)continue;
        row.reportedResult=data;
        // Re-evaluate the earnings contribution after matching a named
        // basis, or if a prior loss prevented a conventional EPS rate.
        const scope=row.ch[row.head]?.scope;
        if(row.k!=='RAISE'||(scope!=='standalone'&&scope!=='consolidated'&&row.research?.eps!=null))continue;
        const s=snap.get(row.t);
        row.research=researchFor(row,s,today,peers(s),snapD?.builtAt);
      }
    }
  }
  const missing=visible.filter(r=>r.k!=='CONTEXT'&&r.k!=='INITIATE'&&!r.px);
  const affected=new Set(missing.map(r=>r.t)).size;
  const notes=missing.length?[`${missing.length} non-initial ${missing.length===1?'record':'records'} across ${affected} ${affected===1?'company':'companies'} ${missing.length===1?'lacks':'lack'} usable prices.`]:[];
  if(m==='US' && !await attachUsQuarterEvidence(visible,snap,today,snapD?.builtAt).catch(()=>false))
    notes.push('SEC quarter comparisons could not be refreshed. Existing scores use only confirmed evidence.');
  if(resultReadFailed)notes.push('Reported results could not be refreshed.');
  if(!bench)notes.push('Benchmark prices unavailable. Price comparisons were not refreshed.');
  else if(failed.size)notes.push('Some price refreshes were deferred or failed. Check the last price date.');
  const out: GbPayload = {
    v: GB_VERSION, market: m, builtAt: new Date().toISOString(), sourceAt: new Date(lg.savedAt).toISOString(), from: recs.reduce((x, r) => (r.d < x ? r.d : x), today), bench: B.name,
    ...a, rows: visible,
    checks: { ...(replay?{recheck:{...replay.counts,retained:targets?.length??0}}:{}), rejected: rejected.filter((r) => { const k = `${r.t}${r.d}${r.text}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((x, y) => y.d.localeCompare(x.d)).slice(0, 60), repeats: td.repeats, fixed: td.fixed, noPrice: missing.length, estRead: asked.filter((r) => r.est).length, estAsked: asked.length },
    fx: { eurUsd, usdInr: inr?.live === false && !inr.asOf ? null : inr?.usdInr ?? null }, notes,
  };
  if(!deliveries)out.notes.push('Delivery history could not be refreshed.');
  if(now.getTime()-lg.savedAt>36*3600000)out.notes.push('Source disclosures are more than 36 hours old.');
  await write(boardKey(m), out, 14 * 86_400);
  mem.set(m,{at:Date.now(),p:out});
  return out;
}
const mem = new Map<GbMarket, { at: number; p: GbPayload }>();
const recovery = new Map<GbMarket, number>();
/** Serve the stored answer immediately. Recover missed builds once per
 * market with a cooldown, without starting work for passive consumers. */
export function cachedBoard(m:GbMarket,p:GbPayload|null|undefined):GbPayload|null{
  if(!p||p.market!==m||!Array.isArray(p.rows))return null;
  if(p.v===GB_VERSION)return p;
  // Serve the previous board during rollout, repairing duplicate ids in
  // memory. Keep the original timestamps and version until the rebuild.
  return p.v===11?p:p.v===10?{...p,rows:uniqueDisclosures(p.rows.map(repairBankTargets))}:null;
}
export async function readBoard(m: GbMarket, passive=false): Promise<GbPayload | null> {
  const h=mem.get(m),now=Date.now();
  const cached=h && now-h.at<60_000;
  const usable=cached?h.p:cachedBoard(m,
    await kvGet<GbPayload>(boardKey(m))??await kvGet<GbPayload>('guidance-board:v11:'+m)??await kvGet<GbPayload>('guidance-board:v10:'+m));
  if(!cached&&usable)mem.set(m,{at:now,p:usable});
  if(!busy.has(m)&&allowRecovery(passive,usable?.v===GB_VERSION?usable:null,recovery.get(m),now)){
    recovery.set(m,now);
    void buildBoard(m).catch(e=>console.warn('[guidance-board]',m,String(e?.message||e)));
  }
  return usable;
}
/** The raises, cuts and repeats on record, for the track record of the Focus list. */
export async function boardHistory(m: GbMarket, tickers: ReadonlySet<string>): Promise<GbRecord[]> {
  const s = await kvGet<Store>(recordKey(m)).catch(() => null)??await kvGet<Store>(m==='IN'?'guidance-board:rec:v4:IN':'guidance-board:rec:v2:US').catch(()=>null);
  return uniqueDisclosures((s?.rows || []).filter((r) => r.m===m&&tickers.has(r.t)).map(repairBankTargets));
}

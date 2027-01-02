'use client';
import {AdrBadge} from '@/components/AdrBadge';
import {disclosureNotes} from '@/lib/gu-disclosure-notes';
import {focusCounts} from '@/lib/gu-focus-counts';
import { FocusCoverage } from './FocusCoverage';
import { useGuidanceLevels } from './GuidanceLevels';
import { LevelMatch } from '@/components/SnapshotTrendFilter';
import { priceEligible, trendListState } from './GuHighGrowthList';
// zzz880 — FOCUS LIST at the top of the guidance page: the companies to look at first, ranked, one plain line each.
import { useKept } from '@/lib/use-kept';
import React, { useEffect, useMemo, useState } from 'react';
import { R, tint } from './gu-tokens';
import { pillStyle } from './GuPanel';
import { useGuUniverse, universeStatusLine } from './useGuUniverse';
import { setHeldKeys } from '@/lib/gu-held-store';
import { ageText } from '@/lib/gu-client-cache';
import { buildFocusList, holdInconsistentGrowth, focusGrowthHorizon, sizeOf, type FocusVerdict } from '@/lib/gu-focus';
import { INDIA_LARGE_CAPS } from '@/lib/india-large-caps';
import type { GuidanceEvent } from '@/lib/guidance-upgrades-types';
import type { FocusRow } from '@/lib/gu-focus';
import type { SkyScore } from '@/lib/gu-skygold-score';
import { scoreAll, type ScoreBundle } from '@/lib/gu-score-bundle';   // zzz1430
import { focusEvents } from '@/lib/guidance-board/to-events';
import { useBoard } from './use-board';
import { useSkyGoldFacts, SkyScoreCell, SkyBreakdownRow } from './GuSkyGold';
import { fvStatus, type FvResult } from '@/lib/gu-fair-value';
import { sortByReported, reportedLabel } from '@/lib/gu-focus-sort';
import { useRewardedIndex, rewardedKey, type RewardedIndex } from '@/lib/use-rewarded';   // zzz1262
import { FvCells, FV_HEAD, FV_COLS } from './GuFairValue';
import type { Opportunity } from '@/lib/gu-opportunity';
import { OppCells, OppHead, OppBreakdownRow, OPP_COLS } from './GuOpportunity';
import { GuAiCheckPanel, useGuAiCheck } from './GuAiCheck';
import { aiFocusRows, type AiCheckTarget } from '@/lib/gu-ai-check';
import { DECISION_META, DELIVERY_META, type GuDecision, type Decision } from '@/lib/gu-decision';
import { trackRecord, TRACK_META, type TrackEntry, type TrackRecord } from '@/lib/gu-track-record';
import type { Multibagger } from '@/lib/gu-multibagger';   // zzz1377
import { GuForensicChip, useGuForensic, type ForensicOf } from './GuForensic';   // zzz1448
import { plainGuide } from '@/lib/gu-plain-text';
import { useRadarReads, MbCell, MbHead, MbBreakdownRow } from './GuMultibagger';

/** zzz1142 (evening verification E1) — every header and cell carries its column's NAME (`data-c`), and Compact hides columns by name
 *  (price, EPS growth), never by position: a "no fair value" cell spanning two columns shifted the positions, so Compact hid
 *  the Opportunity score and left the EPS estimate under the Opportunity heading. */
/** Columns Compact hides, by name (see the CSS in gu-tokens). */
export const COMPACT_HIDDEN = ['price', 'eps'];
export const COLS_A = ['rank', 'company', 'raised', 'reported', 'price', 'fair', 'upside', 'eps', 'opp', 'sky', 'mb', 'verdict'];
export const COLS_B = ['rank', 'company', 'growth', 'reported', 'price', 'fair', 'upside', 'eps', 'opp', 'sky', 'mb', 'verdict'];
function FocusTable({ title, sub, head, colIds, empty, children, tableId }: { title: string; sub: string; head: React.ReactNode[]; colIds: string[]; empty: string; children: React.ReactNode; tableId?: 'A' | 'B' }) {
  const th: React.CSSProperties = { textAlign: 'left', padding: '6px 8px', fontSize: 11, fontWeight: 800, color: R.dim, borderBottom: `1px solid ${tint(R.grey, 40)}`, whiteSpace: 'nowrap' };
  const has = React.Children.toArray(children).length > 0;   // zzz906: toArray drops false / null
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <b style={{ fontSize: 14 }}>{title}</b>
      <span style={{ fontSize: 12, color: R.dim }}>{sub}</span>
      {has ? (
        <div className="gu-scroll" role="region" aria-label={`${title} — scroll sideways for more columns`} tabIndex={0}>
          <table className="gu-focus-table" data-t={tableId} style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{head.map((h, i) => <th key={i} data-c={colIds[i]} style={th}>{h}</th>)}</tr></thead>
            <tbody>{children}</tbody>
          </table>
        </div>
      ) : <span style={{ fontSize: 13, color: R.dim }}>{empty}</span>}
    </div>
  );
}
function RaiseEvidence({row:r,record:b}:{row:FocusRow;record:import('@/lib/guidance-board/types').GbRow}){
  const px=b.px,link='/guidance?view=upgrades&ws=board&gb=1&kind=RAISE&levels=false&market='+r.market+'&q='+encodeURIComponent(b.t);
  return <div style={{minWidth:170,maxWidth:305,display:'grid',gap:4}}>
    <a style={{color:R.text,fontWeight:700}} href={link}>{plainGuide(r.raised)} ↗</a>
    {b.research?.score!=null&&<small>Raise board · {b.research.score} points · {b.research.known}% covered</small>}
    {r.smallRaise&&<small style={{color:R.dim}}>Smaller or sector-specific revision</small>}
    {r.growth&&<small>{plainGuide(r.growth)} · {r.growthPeriod}</small>}
    {px?.returnSince!=null&&<small style={{color:R.dim}}>Since {reportedLabel(px.announcementDate||r.raiseDate)} · {px.returnSince>0?'+':''}{px.returnSince}% through {reportedLabel(px.lastD)}</small>}
    <small>{b.src.u&&/^https?:/.test(b.src.u)&&<a style={{color:R.cyan}} href={b.src.u} target="_blank" rel="noreferrer">Source ↗</a>}</small>
  </div>;
}
function GrowthEvidence({row:r}:{row:FocusRow}){
  const range=r.growthLow!=null&&r.growthHigh!=null&&r.growthHigh>r.growthLow;
  const quote=r.aiQuote||r.growthWording;
  const calc=r.growthType==='DERIVED'||r.growthType==='IMPLIED'||r.growthTrust==='derived';
  return <div style={{minWidth:155,maxWidth:285,display:'grid',gap:3}}>
    <b>{r.growthOpen?plainGuide(r.growth).replace(/\+(\d+(?:\.\d+)?)%\+/g, /more than|above|in excess of/i.test(quote||'')?'> $1%':'≥ $1%'):plainGuide(r.growth)}</b>
    <small style={{color:R.dim}}>{r.growthPeriod} · {calc?'Calculated':'Stated'}{r.growthOpen?' · lower bound':range?' · midpoint '+r.growthPct+'%':''}</small>
    {r.growthAmounts&&<small>{r.growthAmounts}</small>}
    {range&&r.growthLow!<30&&<small style={{color:R.amber}}>Low end below 30%</small>}
    {(r.growthFreshness==='STALE'||r.growthStale)&&<small style={{color:R.amber}}>Recheck older guidance</small>}
    {r.growthSourceUrl&&/^https?:/.test(r.growthSourceUrl)&&<small><a style={{color:R.cyan}} href={r.growthSourceUrl} target="_blank" rel="noreferrer">Source ↗</a></small>}
    {quote&&<details style={{fontSize:12,overflowWrap:'anywhere'}}><summary style={{color:R.cyan,cursor:'pointer'}}>Evidence</summary>{quote}</details>}
  </div>;
}
function CompanyCell({ levels, r, td, rw, forensic }: { levels: ReturnType<typeof useGuidanceLevels>; r: FocusRow; td: React.CSSProperties; rw?: RewardedIndex[string]; forensic: ForensicOf }) {
  return (
    <td style={td} className="gu-co">
      <b>{cleanCompany(r.company)}</b>
      {levels.active&&r.ticker&&<LevelMatch levels={levels} m={r.market} t={r.ticker}/>}
      <div style={{ fontSize: 11.5, color: R.dim }}>{FLAG[r.market]} {r.ticker || ''} {r.ticker&&<AdrBadge label ticker={r.ticker} market={r.market}/>}{r.capText ? ` · ${r.capText}` : ' · size not known'}</div>
      <div style={{ marginTop: 3 }}><GuForensicChip f={forensic(r.market, r.ticker)} /></div>
      {rw?.rewarded === true && <div title={`Already rewarded: ${rw.why.join('; ')}. In the focus order this row is listed after the names that have not run yet.`} style={{ fontSize: 11, fontWeight: 800, color: R.amber }}>already rewarded · {rw.why[0]}</div>}
    </td>
  );
}
function VerdictCell({ r, td, fv, dec }: { r: FocusRow; td: React.CSSProperties; fv?: FvResult | null; dec?: GuDecision | null }) {
  // zzz934: the verdict is about the GUIDANCE; the price is a separate question — said in one line when the price already runs far ahead
  const st = fv?.ok && fv.base ? fvStatus(fv.base.upsidePct) : null;
  // zzz1330: the five guidance questions answered as one decision (lib/gu-decision) — delivery, freshness, PEG, and a plain plan
  if (dec) {
    const m = DECISION_META[dec.decision], dm = DELIVERY_META[dec.delivery];
    return (
      <td style={{ ...td, minWidth: 230 }} data-decision={dec.decision}>
        <b style={{ color: m.color, whiteSpace: 'nowrap' }} title={m.help}>{m.label}</b> <span style={{ fontSize: 11, color: R.dim }} title="Conviction = overall score (Next Sky Gold 40, Multibagger 35, price against peers 25), moved by what happened since: ahead +5, on track +3, behind −5, far behind −15, old guidance −3, already up a lot −4, track record +5 or −8">{dec.conviction}</span>
        <div style={{ fontSize: 11.5, color: dm.color, fontWeight: 700 }} title={dec.deliveryText}>{dm.label}</div>
        {dec.track && dec.track.label !== 'NEW' && <div data-track={dec.track.label} style={{ fontSize: 11.5, color: TRACK_META[dec.track.label].color, fontWeight: 700 }} title={dec.track.years.map((y) => `${y.period} ${y.metric}: guided ${y.low}${y.high != null && y.high !== y.low ? `–${y.high}` : ''}%, actual ${y.actual}% → ${y.result}`).join('\n') || dec.track.text}>{TRACK_META[dec.track.label].label} <span style={{ fontWeight: 400, color: R.dim }}>{dec.track.text.replace(/^[A-Za-z]+ track record in 2 years: /, '')}</span></div>}
        <div style={{ fontSize: 11.5, color: R.dim }}>{dec.deliveryText}</div>
        {dec.pegText && <div style={{ fontSize: 11.5, color: dec.peg != null && dec.peg > 2.5 ? R.amber : R.dim }}>{dec.pegText}</div>}
        <div style={{ fontSize: 11.5, color: dec.fresh.stale ? R.amber : R.dim }}>{dec.fresh.text}</div>
        <details style={{ fontSize: 11.5 }}><summary style={{ cursor: 'pointer', color: R.cyan }}>Plan</summary><div style={{ color: R.text }}>{dec.plan}</div><div style={{ color: R.dim, marginTop: 2 }}>{r.verdict} · {r.why}</div></details>
      </td>
    );
  }
  return (
    <td style={td}>
      <b style={{ color: VERDICT_COLOR[r.verdict], whiteSpace: 'nowrap' }}>{r.verdict}</b>
      <div style={{ fontSize: 11.5, color: R.dim }}>{r.why}</div>
      {st && (st.key === 'far-above' || st.key === 'above') ? <div style={{ fontSize: 11, color: R.amber, fontWeight: 700 }}>Guidance strong, but the price is {st.key === 'far-above' ? 'far ' : ''}above fair value</div> : null}
    </td>
  );
}
const VERDICT_COLOR: Record<FocusVerdict, string> = { 'TOP FOCUS': R.green, 'STRONG RAISE': R.green, 'HIGH GROWTH': R.cyan, RAISED: R.violet, WATCH: R.grey };
const FLAG = { IN: '🇮🇳', US: '🇺🇸' } as const;
type Mk = 'ALL' | 'IN' | 'US';
const FOCUS_STEP = 20;
type SortBy = 'rank' | 'score' | 'opp' | 'new' | 'old' | 'conv' | 'mb';   // zzz927: 'new' / 'old' = by the date the news was reported
// zzz1223 — section C said "+15% · +20%" with no measure, and long worked-out texts; each figure now names its measure and is short
const METRIC_WORD_C: Record<string, string> = { REVENUE: 'Revenue', EBITDA: 'EBITDA', NET_PROFIT: 'PAT', PAT: 'PAT', EPS: 'EPS', ADJ_EPS: 'Adj. EPS', EBIT: 'EBIT', FCF: 'FCF', OP_MARGIN: 'Op. margin', EBITDA_MARGIN: 'EBITDA margin' };
const metricWord = (m: unknown) => METRIC_WORD_C[String(m || '')] || (m ? String(m).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : '');
const guideHasGrowth = (t: unknown) => /[+−-]\d/.test(String(t || '')) && !/growth not established/i.test(String(t || ''));
export function shortGuide(t: unknown): string {
  return String(t || '')
    .replace(/\s*\(growth not established:[^)]*\)/i, '')
    .replace(/\s*\(derived:[^)]*\)/i, '')
    .replace(/\s*\(a year, worked out from company numbers:[\s\S]*$/i, ' a year')
    .replace(/\s+/g, ' ').trim();
}
/** "Pitti Engineering Ltd-$" → "Pitti Engineering Ltd" */
export const cleanCompany = (c: unknown) => String(c || '').replace(/[\s-]*[$#*]+\s*$/, '').trim();
const skyKey = (r: FocusRow) => (r.ticker ? `${r.market}:${r.ticker.toUpperCase()}` : null);
/** zzz923: rows by score (a higher score first; no score last), the focus rank breaking ties */
function bySky(rows: FocusRow[], scores: Map<string, SkyScore | null>): FocusRow[] {
  const v = (r: FocusRow) => scores.get(r.key)?.score ?? -1;
  return rows.map((r, i) => ({ r, i })).sort((a, b) => v(b.r) - v(a.r) || a.i - b.i).map((x) => x.r);
}
/** zzz929: rows by Opportunity score (a higher score first; no score last), the focus rank breaking ties */
function byOpp(rows: FocusRow[], opps: Map<string, Opportunity | null>): FocusRow[] {
  const v = (r: FocusRow) => opps.get(r.key)?.score ?? -1;
  return rows.map((r, i) => ({ r, i })).sort((a, b) => v(b.r) - v(a.r) || a.i - b.i).map((x) => x.r);
}
function ScoreHead({ sort, onSort }: { sort: SortBy; onSort: () => void }) {
  return (
    <button type="button" onClick={onSort} aria-pressed={sort === 'score'} title="Sort by the Next Sky Gold score; click again for the focus order"
      style={{ all: 'unset', cursor: 'pointer', color: sort === 'score' ? R.green : R.dim, fontWeight: 800 }}>
      Sky Gold score {sort === 'score' ? '▼' : '⇅'}
    </button>
  );
}
/** zzz927: the "Reported" column header: click sorts newest first, click again oldest first (the "#" header goes back to the focus order). */
function DateHead({ sort, onSort }: { sort: SortBy; onSort: () => void }) {
  const on = sort === 'new' || sort === 'old';
  return (
    <button type="button" onClick={onSort} aria-pressed={on} title="Sort by the date the news was reported; click again to flip newest / oldest"
      style={{ all: 'unset', cursor: 'pointer', color: on ? R.green : R.dim, fontWeight: 800 }}>
      Reported {sort === 'new' ? '▼' : sort === 'old' ? '▲' : '⇅'}
    </button>
  );
}
function DecHead({ sort, onSort }: { sort: SortBy; onSort: () => void }) {
  return (
    <button type="button" onClick={onSort} aria-pressed={sort === 'conv'} title="Decision order: top setups first, then by guidance conviction"
      style={{ all: 'unset', cursor: 'pointer', color: sort === 'conv' ? R.green : R.dim, fontWeight: 800 }}>
      Decision {sort === 'conv' ? '▼' : '⇅'}
    </button>
  );
}
function RankHead({ sort, onReset }: { sort: SortBy; onReset: () => void }) {
  return sort === 'rank'
    ? <>#</>
    : <button type="button" onClick={onReset} title="Back to the focus order" style={{ all: 'unset', cursor: 'pointer', color: R.green, fontWeight: 800 }}>#↺</button>;
}
function MoreRow({ shown, total, open, onToggle, cols }: { shown: number; total: number; open: boolean; onToggle: () => void; cols: number }) {
  if (total <= FOCUS_STEP) return null;
  return (
    <tr><td colSpan={cols} style={{ padding: '8px', textAlign: 'center' }}>
      <button type="button" onClick={onToggle} aria-expanded={open} style={{ fontSize: 13, fontWeight: 800, padding: '6px 14px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${R.green}`, background: 'transparent', color: R.green }}>
        {open ? `− Show the top ${FOCUS_STEP} only` : `+ Show all ${total} (${total - shown} more)`}
      </button>
    </td></tr>
  );
}

export function GuFocusList({ events: windowEvents, onOpen, caps, onScores, allSizes = false }: { events: readonly GuidanceEvent[]; /** zzz1430: the scores of every listed name, for the Raise board */ onScores?: (m: ReadonlyMap<string, ScoreBundle>, state: { reading: boolean; failed: boolean }) => void; /** zzz1430: the board shows large companies too, so score them as well */ allSizes?: boolean; onOpen: (id: string) => void; caps?: { IN?: Record<string, number>; US?: Record<string, number> } | null }) {
  // zzz1137 (retest layout) — Compact columns by default (Price, EPS estimate and the long Source title move out; all still on hover /
  // in the detail); "All columns" brings them back. Remembered in this browser.
  const [cols, setCols0] = useState<'compact' | 'all'>('compact');
  useEffect(() => {
    const frame=requestAnimationFrame(()=>{
      try { const v = localStorage.getItem('mc:gu-focus-cols:v1'); if (v === 'all' || v === 'compact') setCols0(v); } catch { /* blocked */ }
    });
    return ()=>cancelAnimationFrame(frame);
  }, []);
  const hiddenIn = (ids: readonly string[]) => (cols === 'compact' ? ids.filter((c) => COMPACT_HIDDEN.includes(c)).length : 0);
  const setCols = (v: 'compact' | 'all') => { setCols0(v); try { localStorage.setItem('mc:gu-focus-cols:v1', v); } catch { /* blocked */ } };
  const levels=useGuidanceLevels();
  const board = useBoard();   // zzz1430: the checked raises and cuts of 120 days
  const events = useMemo(() => focusEvents(board.rows, windowEvents), [board.rows, windowEvents]);
  const uni = useGuUniverse({ market: 'ALL', view: 'active' });
  const aic = useGuAiCheck();   // zzz1193
  const aiAddSig = useMemo(() => aic.results.filter((x) => x.decision === 'ADD' && x.ticker).map((x) => `${x.market}:${x.ticker!.toUpperCase()}`).sort().join(','), [aic.results]);
  const { data } = uni;
  const uniLine = universeStatusLine(uni, ageText);   // zzz1113 (G07)
  const [mk, setMk] = useState<Mk>('ALL');
  const [horizon, setHorizon] = useState<'ALL' | 'ANNUAL' | 'MULTI_YEAR_CAGR'>('ALL');
  // zzz880: small & mid caps by default (India under ₹30,000 Cr, US under $30B); a name whose size is not known stays, labelled
  const [smid, setSmid] = useState(true);
  // zzz923: the screener.in market cap read for the score fills an India size the graded results do not have (graded caps win)
  // the names to read figures for: the listed rows sized by the graded caps only (so reading figures never changes what is asked)
  const skySig = useMemo(() => buildFocusList(data?.summary?.highGrowthGroups, events, new Date(), Infinity, { caps, indiaLarge: INDIA_LARGE_CAPS })
    .filter((r) => (!smid || allSizes || r.size !== 'LARGE') && (r.raised || r.growth)).map(skyKey).filter(Boolean).sort().join(','), [data, events, caps, smid, allSizes]);
  const skyKeys = useMemo(() => Array.from(new Set([...(skySig ? skySig.split(',') : []), ...(aiAddSig ? aiAddSig.split(',') : [])])), [skySig, aiAddSig]);
  // zzz925: India company names go with the request, so a BSE-only company (BMW Industries, filed as "BMW") is found on screener.in by name
  const skyNames = useMemo(() => {
    const m: Record<string, string> = {};
    for (const r of buildFocusList(data?.summary?.highGrowthGroups, events, new Date(), Infinity)) if (r.market === 'IN' && r.ticker) m[`IN:${r.ticker.toUpperCase()}`] = r.company;
    return m;
  }, [data, events]);
  const { facts, caps: skyCaps, loading: skyLoading, failed: skyFailed, retryFigures } = useSkyGoldFacts(skyKeys, skyNames);
  // zzz925: the market caps read for the score fill sizes the graded results do not have — India from screener.in, USA from Nasdaq
  // (graded caps win). Before this, almost every US row said "size not known" and large caps stayed in "Small & mid only".
  const capsAll = useMemo(() => {
    const inCaps: Record<string, number> = { ...(caps?.IN||{}), ...skyCaps.IN };
    for (const [k, f] of Object.entries(facts)) if (k.startsWith('IN:') && f?.mcap && f.mcap > 0) inCaps[k.slice(3)] = f.mcap;
    const usCaps={ ...(caps?.US||{}), ...skyCaps.US };
    for(const row of board.rows)if(row.mc!=null&&row.mc>0)(row.m==='IN'?inCaps:usCaps)[row.t]=row.mc;
    return {IN:inCaps,US:usCaps};
  }, [facts, caps, skyCaps,board.rows]);
  const built0 = useMemo(() => buildFocusList(focusGrowthHorizon(data?.summary?.highGrowthGroups, horizon), events, new Date(), Infinity, { caps: capsAll, indiaLarge: INDIA_LARGE_CAPS }), [data, events, capsAll, horizon]);
  // zzz1193 — guidance the AI check read and checked (sentence found in the document, growth recomputed) joins the tables; a company the
  // page already lists with a growth keeps the page's own figure; a listed company without one takes the AI's growth
  const built = useMemo(() => {
    const ai = aiFocusRows(aic.results.filter((x) => horizon === 'ALL' || (horizon === 'ANNUAL') === ((x.years ?? 1) <= 1)), new Set(built0.filter((r) => r.growth).map((r) => r.key)), (m, t) => sizeOf(m, t, { caps: capsAll, indiaLarge: INDIA_LARGE_CAPS }), new Date());
    if (!ai.length) return built0;
    const byKey = new Map(built0.map((r) => [r.key, r]));
    const out = built0.slice();
    for (const a of ai) {
      const cur = byKey.get(a.key);
      if (!cur) { out.push(a); continue; }
      const i = out.indexOf(cur);
      out[i] = { ...cur, growth: a.growth, growthPct: a.growthPct, growthLow:a.growthLow, growthHigh:a.growthHigh, growthOpen:a.growthOpen, growthFreshness:a.growthFreshness, growthStale:a.growthStale, growthAmounts:a.growthAmounts, growthWording:a.growthWording, growthPeriod: a.growthPeriod, growthTrust: a.growthTrust, growthType: a.growthType, growthMetric: a.growthMetric, growthMetrics: a.growthMetrics, growthCohort: a.growthCohort, growthDate: a.growthDate, growthSource: a.growthSource, growthSourceUrl: a.growthSourceUrl, growthVerifiedDaysAgo: a.growthVerifiedDaysAgo, aiAdded: true, aiQuote: a.aiQuote };
    }
    return out;
  }, [built0, aic.results, capsAll, horizon]);   // zzz906: no cut-off before filtering (a small raise like Yasho fell outside the old top 80)
  // zzz925: a growth worked out from company numbers must agree with the revenue the company reports (Pinnacle West "+189%" was divided
  // by a part-year base): such a growth is held back for review and listed under the tables, never ranked
  const { rows: everyone, held } = useMemo(() => holdInconsistentGrowth(built, (r) => (r.ticker ? facts[`${r.market}:${r.ticker.toUpperCase()}`]?.salesBase : null)), [built, facts]);
  const sized = useMemo(() => (smid ? everyone.filter((r) => r.size !== 'LARGE') : everyone), [everyone, smid]);
  // The board also consumes scores for companies outside this display filter.
  // Keep the batched inputs and the quarantined names independent of prices.
  const all=useMemo(()=>levels.active?sized.filter(r=>priceEligible(levels,r.market,r.ticker)):sized,[sized,levels]);
  const largeHidden=smid?everyone.filter(r=>(mk==='ALL'||r.market===mk)&&r.size==='LARGE'&&priceEligible(levels,r.market,r.ticker)).length:0;
  const priceState=trendListState(levels,mk);
  const heldShown = held.filter((h) => (mk === 'ALL' || h.market === mk) && priceEligible(levels,h.market,h.ticker));
  // zzz1116 (G04) — the same held decision applies to the other rankings on the page
  useEffect(() => { setHeldKeys(held.map((h) => h.key)); }, [held]);
  const inMk = useMemo(() => all.filter((r) => mk === 'ALL' || r.market === mk), [all, mk]);
  // zzz881: two lists, no empty columns — (A) companies that RAISED guidance, (B) companies guiding 30%+ growth with no raise yet.
  const [majorOnly,setMajorOnly]=useState(false);
  const [query,setQuery]=useState('');
  const term=query.trim().toUpperCase();
  const matches=(r:FocusRow)=>!term||[r.ticker,r.company].join(' ').toUpperCase().includes(term);
  const beforePrice=everyone.filter(r=>(mk==='ALL'||r.market===mk)&&r.raised);
  const pricePassed=beforePrice.filter(r=>priceEligible(levels,r.market,r.ticker));
  const sizePassed=pricePassed.filter(r=>!smid||r.size!=='LARGE');
  const boardById=new Map(board.rows.map(r=>[r.m+':'+r.id,r]));

  // zzz906: the first 20 of each ranked list; "+ Show all" opens the rest (owner request, 6 Oct)
  const [allA, setAllA] = useState(false);
  const [allB, setAllB] = useState(false);
  const [allC, setAllC] = useState(false);
  const raisedAll = useMemo(() => inMk.filter((r) => r.raised && (!majorOnly||!r.smallRaise)), [inMk,majorOnly]);
  const growthAll = useMemo(() => inMk.filter((r) => (!r.raised||majorOnly&&r.smallRaise) && r.growth), [inMk,majorOnly]);
  // zzz923: the Next Sky Gold score, for every name in the two focus tables (one batched fetch for those names only)
  const listed = useMemo(() => (allSizes ? everyone : sized).filter((r) => r.raised || r.growth), [allSizes, everyone, sized]);
  const forensic = useGuForensic(useMemo(() => [...(allSizes ? everyone : sized).map((r) => ({ market: r.market, ticker: r.ticker })), ...(data?.records || []).map((r: any) => ({ market: (r.record?.market === 'US' ? 'US' : 'IN') as 'IN' | 'US', ticker: r.record?.ticker }))], [allSizes, everyone, sized, data]));
  const [sortA, setSortA] = useKept<SortBy>('mc:kept:guidance-upgrades-gufocuslist:sortA', 'conv');
  const [sortB, setSortB] = useKept<SortBy>('mc:kept:guidance-upgrades-gufocuslist:sortB', 'conv');
  const [decFilter, setDecFilter] = useKept<Decision | null>('mc:kept:guidance-upgrades-gufocuslist:decFilter', null, (x) => typeof x === 'string');
  const [openSky, setOpenSky] = useState<string | null>(null);
  // zzz1262 — "already rewarded" (owner, 11 Nov): a name up 40%+ in 3 months with a rising year stays on the list with a
  // chip, but in the focus order it goes after the names whose price has not moved yet. A chosen sort is left as chosen.
  const rwTickers = useMemo(() => { const a: { IN: string[]; US: string[] } = { IN: [], US: [] }; for (const r of listed) if (r.ticker) a[r.market].push(r.ticker); return a; }, [listed]);
  const rwIn = useRewardedIndex(rwTickers.IN, 'IN'), rwUs = useRewardedIndex(rwTickers.US, 'US');
  const rwOf = (r: FocusRow) => (r.ticker ? (r.market === 'US' ? rwUs : rwIn)[rewardedKey(r.ticker)] : undefined);
  const lastIfRewarded = (rows: FocusRow[]) => { const a: FocusRow[] = [], b: FocusRow[] = []; for (const r of rows) (rwOf(r)?.rewarded === true ? b : a).push(r); return b.length ? [...a, ...b] : rows; };
  // zzz1332 — guidance track record per company (raised / repeated / cut in 2 years; finished guided years met or missed)
  const trackSig = useMemo(() => { const a: { IN: string[]; US: string[] } = { IN: [], US: [] }; for (const r of listed) if (r.ticker) a[r.market].push(r.ticker.toUpperCase()); return `${a.IN.sort().join(',')}|${a.US.sort().join(',')}`; }, [listed]);
  const [trackEntries, setTrackEntries] = useState<{ IN: Record<string, TrackEntry[]>; US: Record<string, TrackEntry[]> }>({ IN: {}, US: {} });
  useEffect(() => {
    const [i, u] = trackSig.split('|'); if (!i && !u) return;
    const ctl = new AbortController();
    fetch(`/api/v1/guidance-track?in=${encodeURIComponent(i)}&us=${encodeURIComponent(u)}`, { signal: ctl.signal }).then((x) => (x.ok ? x.json() : null))
      .then((j) => { if (j?.ok) setTrackEntries({ IN: j.IN || {}, US: j.US || {} }); }).catch(() => {});
    return () => ctl.abort();
  }, [trackSig]);
  const tracks = useMemo(() => {
    const m = new Map<string, TrackRecord>(); const now = new Date();
    for (const r of listed) {
      if (!r.ticker) continue;
      const es = trackEntries[r.market][r.ticker.toUpperCase()]; const k = skyKey(r); const f = k ? facts[k] ?? null : null;
      if (!es && !f) continue;
      m.set(r.key, trackRecord(es || [], f?.years ?? null, f?.fyEndMonth ?? (r.market === 'IN' ? 3 : null), now));
    }
    return m;
  }, [listed, trackEntries, facts]);
  const radarSig = useMemo(() => Array.from(new Set(listed.filter((r) => r.market === 'IN' && r.ticker).map((r) => r.ticker!.toUpperCase()))).sort().join(','), [listed]);
  const radar = useRadarReads(radarSig);
  // zzz1430 — every score of a row in one call (lib/gu-score-bundle); null while the company’s figures are still being read
  const bundles = useMemo(() => {
    const m = new Map<string, ScoreBundle | null>(), now = new Date();
    for (const r of listed) {
      const k = skyKey(r);
      if (k && !(k in facts) && !skyFailed) { m.set(r.key, null); continue; }
      m.set(r.key, scoreAll(r, k ? facts[k] ?? null : null, { ai: aic.evidence.get(r.key) ?? null, rewarded: rwOf(r)?.rewarded === true, track: tracks.get(r.key) ?? null, radar: r.market === 'IN' && r.ticker ? radar[r.ticker.toUpperCase()] ?? null : null, now }));
    }
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed, facts, skyFailed, aic.evidence, tracks, radar, rwIn, rwUs]);
  const pick = <T,>(f: (b: ScoreBundle) => T) => new Map(Array.from(bundles, ([k, b]) => [k, b ? f(b) : null] as [string, T | null]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { scores, fvs, opps, decs, mbs } = useMemo(() => ({ scores: pick((b) => b.sky), fvs: pick((b) => b.fv), opps: pick((b) => b.opp), decs: pick((b) => b.dec), mbs: pick((b) => b.mb) }), [bundles]);
  useEffect(() => {
    if (!onScores) return;
    const out = new Map<string, ScoreBundle>(); for (const r of listed) { const b = bundles.get(r.key); if (b && r.ticker) out.set(`${r.market}:${r.ticker.toUpperCase()}`, b); }
    onScores(out, { reading: skyLoading, failed: skyFailed });
  }, [bundles, listed, skyLoading, skyFailed, onScores]);
  const [mbMin, setMbMin] = useKept('mc:kept:guidance-upgrades-gufocuslist:mbMin', 0);
  const [openMb, setOpenMb] = useState<string | null>(null);
  const byMb = (rows: FocusRow[]) => rows.map((r, i) => ({ r, i })).sort((a, b) => (mbs.get(b.r.key)?.score ?? -1) - (mbs.get(a.r.key)?.score ?? -1) || a.i - b.i).map((x) => x.r);
  // zzz1387 — Sky Gold filter beside Multibagger; with both set, owner picks "both" (AND) or "either" (OR)
  const [skyMin, setSkyMin] = useKept('mc:kept:guidance-upgrades-gufocuslist:skyMin', 0);
  const [scoreJoin, setScoreJoin] = useState<'and' | 'or'>('and');
  const mbPass = (r: FocusRow) => (mbs.get(r.key)?.score ?? -1) >= mbMin;
  const skyPass = (r: FocusRow) => (scores.get(r.key)?.score ?? -1) >= skyMin;
  const mbOk = (r: FocusRow) => {
    if (!mbMin && !skyMin) return true;
    if (!skyMin) return mbPass(r);
    if (!mbMin) return skyPass(r);
    return scoreJoin === 'and' ? mbPass(r) && skyPass(r) : mbPass(r) || skyPass(r);
  };
  const mbCell = (r: FocusRow) => <MbCell m={mbs.get(r.key) ?? null} open={openMb === r.key} onToggle={() => setOpenMb((v) => (v === r.key ? null : r.key))} td={td} />;
  const mbOpen = (r: FocusRow, cols: number) => { const m = openMb === r.key ? mbs.get(r.key) : null; return m ? <MbBreakdownRow key={`${r.key}-mb`} m={m} cols={cols} /> : null; };
  const byConv = (rows: FocusRow[]) => rows.map((r, i) => ({ r, i, d: decs.get(r.key) })).sort((a, b) => (a.d ? DECISION_META[a.d.decision].order : 9) - (b.d ? DECISION_META[b.d.decision].order : 9) || (b.d?.conviction ?? -1) - (a.d?.conviction ?? -1) || a.i - b.i).map((x) => x.r);
  // zzz1449 — "Hide danger" as on the Raise board: forensic score of 40 or less; a company without a score stays
  const [safe, setSafe] = useState(false);
  const isDanger = (m: 'IN' | 'US', t: string | null | undefined) => forensic(m, t)?.band === 'DANGER';
  const safeOk = (r: FocusRow) => !safe || !isDanger(r.market, r.ticker);
  const decOk = (r: FocusRow) => !decFilter || decs.get(r.key)?.decision === decFilter;
  const raisedSorted = (sortA === 'mb' ? byMb(raisedAll) : sortA === 'conv' ? byConv(raisedAll) : sortA === 'score' ? bySky(raisedAll, scores) : sortA === 'opp' ? byOpp(raisedAll, opps) : sortA === 'new' || sortA === 'old' ? sortByReported(raisedAll, (r) => r.raiseDate, sortA) : lastIfRewarded(raisedAll)).filter(decOk).filter(mbOk).filter(safeOk).filter(matches);
  const growthSorted = (sortB === 'mb' ? byMb(growthAll) : sortB === 'conv' ? byConv(growthAll) : sortB === 'score' ? bySky(growthAll, scores) : sortB === 'opp' ? byOpp(growthAll, opps) : sortB === 'new' || sortB === 'old' ? sortByReported(growthAll, (r) => r.growthDate, sortB) : lastIfRewarded(growthAll)).filter(decOk).filter(mbOk).filter(safeOk).filter(matches);
  const priceOk=(r:FocusRow)=>priceEligible(levels,r.market,r.ticker);
  const counts=focusCounts(everyone,mk,priceOk,smid,raisedSorted,growthSorted,r=>{
    if(!priceOk(r))return levels.explain(r.market,r.ticker||'');
    if(!matches(r))return 'Outside search';
    if(majorOnly&&r.raised&&r.smallRaise&&!r.growth)return 'Smaller revision hidden';
    if(!safeOk(r))return 'Forensic filter';
    if(!bundles.get(r.key))return skyLoading?'Checking scores':'Required score unavailable';
    if(!decOk(r))return 'Decision filter';
    return 'Score filter';
  });
  const marketsNeeded=mk==='ALL'?['IN','US'] as const:[mk];
  const failedBoards=marketsNeeded.filter(m=>board.err[m]);
  const loadingSources=!data&&uni.state==='loading'||!aic.report&&!aic.unavailable||
    marketsNeeded.some(m=>!board.err[m]&&!board.packs.some(p=>p.market===m));
  const resetList=()=>{setSafe(false);setQuery('');setMajorOnly(false);setMbMin(0);setSkyMin(0);setDecFilter(null);setHorizon('ALL');};
  const fvCell = (r: FocusRow) => <FvCells fv={fvs.get(r.key) ?? null} waiting={skyLoading || (!skyFailed && !!skyKey(r))} td={td} />;
  const raisedRows = allA ? raisedSorted : raisedSorted.slice(0, FOCUS_STEP);
  const growthRows = allB ? growthSorted : growthSorted.slice(0, FOCUS_STEP);
  const [openOpp, setOpenOpp] = useState<string | null>(null);
  const oppCell = (r: FocusRow) => <OppCells o={opps.get(r.key) ?? null} waiting={skyLoading || (!skyFailed && !!skyKey(r))} open={openOpp === r.key} onToggle={() => setOpenOpp((v) => (v === r.key ? null : r.key))} td={td} />;
  const oppOpen = (r: FocusRow, cols: number) => { const o = openOpp === r.key ? opps.get(r.key) : null; return o ? <OppBreakdownRow key={`${r.key}-opp`} o={o} cols={cols} /> : null; };
  const skyCell = (r: FocusRow) => <SkyScoreCell s={scores.get(r.key) ?? null} waiting={skyLoading || (!skyFailed && !!skyKey(r))} open={openSky === r.key} onToggle={() => setOpenSky((v) => (v === r.key ? null : r.key))} td={td} />;
  // zzz1047f — no rows of dashes: while a company’s figures are being read, or when none could be read, the price / fair value /
  // EPS / opportunity / score columns become ONE quiet cell saying so (the owner: "don't show blanks")
  const retryIfPartial = (r: FocusRow) => {
    const k=skyKey(r);
    return k&&facts[k]?.quoteOnly&&<button type="button" onClick={()=>retryFigures(k)} style={{display:'block',color:R.cyan,fontSize:12,cursor:'pointer',marginTop:6}} disabled={skyLoading}>{facts[k]?.stalePeriod ? 'Issuer table stale ('+facts[k]?.stalePeriod+')' : 'Partial figures'} · {skyLoading?'Checking…':'Retry'}</button>;
  };
  const figuresCells = (r: FocusRow) => {
    const k = skyKey(r);
    const waiting = !!k && !(k in facts) && !skyFailed;
    const none = !k || (k in facts && facts[k] == null) || (skyFailed && !(k in facts));
    if (waiting || none) {
      return (
        <td colSpan={FV_COLS + OPP_COLS + 1 - (cols === 'compact' ? 2 : 0)} data-c="figures" data-figures={waiting ? 'reading' : 'none'} style={{ ...td, color: R.dim, fontSize: 12, fontStyle: 'italic' }}>
          {waiting ? 'Reading company figures…' : 'Company figures could not be read — the guidance above still counts'}
          {!waiting && k && <button type="button" onClick={() => retryFigures(k)} style={{ marginLeft: 8, cursor: 'pointer', textDecoration: 'underline', color: R.cyan }} aria-label={`Retry figures for ${r.company}`}>Retry figures</button>}
        </td>
      );
    }
    return <>{fvCell(r)}{oppCell(r)}{skyCell(r)}</>;
  };
  const skyOpen = (r: FocusRow, cols: number) => {
    const s = openSky === r.key ? scores.get(r.key) : null;
    const k = skyKey(r);
    return s ? <SkyBreakdownRow key={`${r.key}-sky`} s={s} facts={k ? facts[k] ?? null : null} cols={cols} /> : null;
  };
  const smallRaises = inMk.filter((r) => r.raised && r.smallRaise).length;
  const top = inMk.filter((r) => r.verdict === 'TOP FOCUS').length;
  const td: React.CSSProperties = { textAlign: 'left', padding: '8px', fontSize: 13, borderBottom: `1px solid ${tint(R.grey, 18)}`, verticalAlign: 'top' };
  // zzz1193 — what the AI check reads. "New": guidance of the last 30 days the page could not place in A / B — amount-only targets
  // first (no growth worked out), then the newest — skipping names checked in the last 3 days. "Evidence": the highest-scored focus names
  // without an AI reading of their plan (or one older than 30 days).
  const asOfMs = new Date().getTime();
  const checkedAt = new Map(aic.results.map((x) => [x.key, Date.parse(x.checkedAt)]));
  const aiNewTargets: AiCheckTarget[] = (() => {
    const inAB = new Set([...raisedAll, ...growthAll].map((r) => r.key));
    const since = new Date(asOfMs - 30 * 86_400_000).toISOString().slice(0, 10);
    const seen = new Set<string>();
    const cands = (data?.records || []).map((r: any) => ({ r, d: String(r.sourceDate || r.record?.sources?.[0]?.date || '').slice(0, 10), noGrowth: /growth not established|no % stated/i.test(String(r.display || '')) }))
      .filter(({ r, d }) => d >= since && (mk === 'ALL' || r.record?.market === mk) && priceEligible(levels,r.record?.market,r.record?.ticker))
      .map(({ r, d, noGrowth }) => ({ market: (r.record?.market === 'US' ? 'US' : 'IN') as 'IN' | 'US', ticker: r.record?.ticker || null, company: String(r.record?.company || r.record?.ticker || ''), d, noGrowth }))
      .filter((c) => { const k = `${c.market}|${String(c.ticker || '').toUpperCase() || c.company.toLowerCase().replace(/[^a-z0-9]+/g, '')}`; if (!c.company || inAB.has(k) || seen.has(k)) return false; seen.add(k); const t = checkedAt.get(k); return !(t && asOfMs - t < 3 * 86_400_000) && (!smid || sizeOf(c.market, c.ticker, { caps: capsAll, indiaLarge: INDIA_LARGE_CAPS }).size !== 'LARGE'); })
      .sort((a, b) => Number(b.noGrowth) - Number(a.noGrowth) || b.d.localeCompare(a.d));
    // zzz1430: first the board's newest "To check" rows (figures differ, the words do not say the guide moved): the case only reading solves
    const doubt = board.rows.filter((r) => r.k === 'UNSURE' && priceEligible(levels,r.m,r.t) && !r.fl.includes('other') && r.d >= since && (mk === 'ALL' || r.m === mk) && !(asOfMs - (checkedAt.get(`${r.m}|${r.t}`) ?? 0) < 3 * 86_400_000) && (!smid || sizeOf(r.m, r.t, { caps: capsAll, indiaLarge: INDIA_LARGE_CAPS }).size !== 'LARGE'))
      .sort((a, b) => b.d.localeCompare(a.d)).filter((r, i, l) => l.findIndex((x) => x.m === r.m && x.t === r.t) === i).slice(0, 6).map((r) => ({ market: r.m, ticker: r.t, company: r.n }));
    return [...doubt, ...cands.filter((c) => !doubt.some((x) => x.market === c.market && x.ticker === c.ticker))].slice(0, 12).map(({ market, ticker, company }) => ({ market, ticker, company }));
  })();
  const aiEvidenceTargets: AiCheckTarget[] = [...raisedAll, ...growthAll].sort((a, b) => (bundles.get(b.key)?.overall?.score ?? -1) - (bundles.get(a.key)?.overall?.score ?? -1)).sort((a, b) => Number(decs.get(b.key)?.decision === 'RECHECK') - Number(decs.get(a.key)?.decision === 'RECHECK'))
    .filter((r) => { const t = checkedAt.get(r.key); return !(t && asOfMs - t < 30 * 86_400_000 && aic.evidence.has(r.key)); })
    .slice(0, 12).map((r) => ({ market: r.market, ticker: r.ticker, company: r.company, growthText: r.growth }));
  return (
    <section data-gu-focus aria-label="Focus list" className={cols === 'compact' ? 'gu-cols-compact' : undefined} style={{ border: `2px solid ${tint(R.green, 55)}`, borderRadius: 10, padding: '12px 14px', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 16 }}>🎯 Focus list — the companies to look at first</b>
        <span style={{ fontSize: 12.5, color: R.dim }}>
          {priceState || loadingSources ? priceState||'Checking guidance sources…' : all.length || data ? `${top} with both a guidance raise and 30%+ growth guided · ${inMk.length} eligible names · ${raisedSorted.length + growthSorted.length} in these tables` : 'Loading…'}
        </span>
        <span role="group" aria-label="Market" style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" style={pillStyle(smid, R.amber)} aria-pressed={smid} onClick={() => setSmid((v) => !v)}
            title="India under ₹30,000 Cr, USA under $10B. A company whose size is not known is kept and says so.">
            {smid ? `Small & mid only${largeHidden ? ` (${largeHidden} large hidden)` : ''}` : 'All sizes'}
          </button>
          {(['ALL', 'IN', 'US'] as Mk[]).map((k) => (
            <button key={k} type="button" style={pillStyle(mk === k, R.green)} aria-pressed={mk === k} onClick={() => setMk(k)}>
              {k === 'ALL' ? 'All' : k === 'IN' ? 'India' : 'USA'} ({k === 'ALL' ? all.length : all.filter((r) => r.market === k).length})
            </button>
          ))}
        </span>
      </div>
      {!!failedBoards.length&&<div role="alert">Raise data may be incomplete for {failedBoards.join(' and ')}. <button type="button" onClick={()=>void board.read(true)}>Retry raises</button></div>}
      {aic.unavailable&&<div role="alert">Stored guidance checks could not refresh. {aic.report?'Showing earlier checks.':'Some companies may be missing.'} <button type="button" onClick={()=>void aic.retry()}>Retry checks</button></div>}
      {!priceState&&!loadingSources&&<details data-focus-counts key={term?'search':'all'} open={term&&counts.hidden.some(h=>matches(h.row))?true:undefined} style={{fontSize:12.5,color:R.dim}}>
        <summary style={{cursor:'pointer',color:R.cyan}}>All Focus candidates · {counts.total} before filters · {counts.afterPrice} after {levels.stageActive?'trend filters':'price'} · {counts.afterSize} after size · {counts.matching} shown</summary>
        <div style={{display:'grid',gap:5,paddingBlock:6}}>
          <span>One company per row across A and B for the selected growth horizon. A company with both signals counts once. Evidence under review is separate.</span>
          <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
            {smid&&counts.afterSize!==counts.afterPrice&&<button type="button" onClick={()=>setSmid(false)}>Include large caps</button>}
            {levels.active&&counts.total!==counts.afterPrice&&<button type="button" onClick={levels.clearTrend}>Clear trend filters across Guidance</button>}
            {(counts.matching!==counts.afterSize||horizon!=='ALL')&&<button type="button" onClick={resetList}>Reset list filters</button>}
          </div>
          {counts.hidden.filter(h=>matches(h.row)).map(({row:r,reason,gate})=><span key={r.key}><b>{r.market} · {r.ticker||r.company}</b> · {gate==='price'?(levels.stageActive?'Trend filters · ':'Price filter · '):''}{reason}
            {r.growthSourceUrl&&/^https?:/.test(r.growthSourceUrl)&&<> · <a href={r.growthSourceUrl} target="_blank" rel="noreferrer" style={{color:R.cyan}}>Source ↗</a></>}</span>)}
        </div>
      </details>}
      <div role="group" aria-label="Find a company in Focus" style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',fontSize:12}}>
        <input type="search" aria-label="Search Focus" placeholder="Company or symbol" value={query} onChange={e=>setQuery(e.target.value)}
          style={{padding:7,borderRadius:6,border:'1px solid '+R.border,color:R.text,background:'transparent',maxWidth:'100%'}}/>
        <label><input type="checkbox" checked={majorOnly} onChange={()=>setMajorOnly(!majorOnly)}/> Hide smaller revisions in A</label>
        {!levels.loading&&<details style={{flex:'1 1 270px',minWidth:0}}>
          <summary style={{cursor:'pointer',color:R.cyan}}>Why these companies? · {beforePrice.length} raised · {pricePassed.length} pass price · {sizePassed.length} pass size · {raisedSorted.length} in A</summary>
          <div style={{paddingBlock:6,display:'grid',gap:4}}>
            <span>One row per issuer. Smaller revisions include less than 5% relative change, a small starting base and sector-specific measures. B is for high growth outside A.</span>
            {beforePrice.filter(matches).map(r=><span key={r.key}><b>{r.ticker||r.company}</b> · {!pricePassed.includes(r)?levels.explain(r.market,r.ticker||''):!sizePassed.includes(r)?'Large cap · '+r.capText:majorOnly&&r.smallRaise?'Smaller revision':raisedSorted.includes(r)?'Included in A':'Hidden by decision, safety or score filters'}</span>)}
            <a href={'/guidance?view=upgrades&ws=board&gb=1&levels=false&kind=RAISE&market='+mk} style={{color:R.cyan}}>All sizes and prices on Raise board ↗</a>
          </div>
        </details>}
      </div>
      {(() => {
        const held = (data?.summary?.highGrowthGroups?.scopeHeld??[]).map(h=>({...h,label:h.text}));
        const checks=aic.results.filter(x=>x.decision==='CHECK' && x.quoteFound && x.growthLow!=null && (x.growthLow+(x.growthHigh??x.growthLow))/2>=30)
          .map(x=>({...x,label:x.period||'Growth',url:x.doc?.url}));
        const unique=new Map([...checks,...held].map(h=>[[h.market,h.ticker||h.company,h.reason].join('|'),h]));
        const rows=[...unique.values()].filter(h=>(mk==='ALL'||h.market===mk)&&priceEligible(levels,h.market,h.ticker)&&
          (!term||[h.company,h.ticker].join(' ').toUpperCase().includes(term)));
        const excluded=new Set(rows.filter(r=>r.market==='IN').map(r=>r.ticker||''));
        const reviewed=disclosureNotes(mk,term,excluded,Date.parse(data?.builtAt||''))
          .filter(r=>priceEligible(levels,'IN',r.ticker));
        if(!rows.length&&!reviewed.length)return null;
        return <React.Fragment key={term}>
          {!!reviewed.length&&<details data-focus-research open={term?true:undefined} style={{color:R.dim,fontSize:12.5}}>
            <summary style={{cursor:'pointer',color:R.cyan}}>Disclosure checks · {reviewed.length} · historical evidence only</summary>
            {reviewed.map(r=><div key={r.ticker} data-disclosure={r.ticker} style={{lineHeight:1.55,marginBlock:8,maxWidth:'82ch',overflowWrap:'anywhere'}}>
              <strong style={{color:R.text}}>{r.ticker} · {r.label}</strong> · {r.date}
              <div>{r.why}</div>
              <div><b style={{color:R.text}}>Check next</b> · {r.next}</div>
              <div style={{display:'flex',flexWrap:'wrap',gap:'4px 14px'}}>{r.links.map(([label,href])=>
                <a key={href} href={href} target="_blank" rel="noreferrer" style={{color:R.cyan}}>{label} ↗</a>)}</div>
            </div>)}
          </details>}
          {!!rows.length&&<details open={term?true:undefined} style={{color:R.dim,fontSize:12.5}}>
          <summary style={{cursor:'pointer',color:R.amber}}>Excluded growth claims · {new Set(rows.map(r=>r.market+':'+(r.ticker||r.company))).size} companies · {rows.length} reasons</summary>
          {rows.map((h,i)=><div key={i} style={{marginTop:6}}><b>{h.ticker||cleanCompany(h.company)}</b> · {h.label} · {h.reason}
            {h.url&&/^https?:/.test(h.url)&&<> · <a href={h.url} target="_blank" rel="noreferrer" style={{color:R.cyan}}>Source ↗</a></>}</div>)}
          </details>}
        </React.Fragment>;
      })()}
      <FocusCoverage rows={[...raisedSorted,...growthSorted]} bundles={bundles} forensic={forensic} inspect={setQuery}/>
      <div role="group" aria-label="Growth horizon"  style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: R.dim }}>Growth horizon:</span>
        {(['ALL', 'ANNUAL', 'MULTI_YEAR_CAGR'] as const).map((h) => <button key={h} type="button" aria-pressed={horizon === h} style={pillStyle(horizon === h, R.cyan)} onClick={() => setHorizon(h)}>{h === 'ALL' ? 'All horizons' : h === 'ANNUAL' ? 'Annual' : 'Multi-year CAGR'}</button>)}
        <span style={{ fontSize: 11.5, color: R.dim }}>Filters growth targets; guidance raises remain visible.</span>
        <span role="group" aria-label="Columns" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 'auto' }}>
          <span style={{ fontSize: 11.5, color: R.dim }}>Columns:</span>
          {(['compact', 'all'] as const).map((v) => <button key={v} type="button" aria-pressed={cols === v} onClick={() => setCols(v)} style={{ fontSize: 12, padding: '2px 10px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${cols === v ? R.green : R.border}`, background: 'transparent', color: cols === v ? R.green : R.text }}>{v === 'compact' ? 'Compact' : 'All columns'}</button>)}
        </span>
      </div>
      {/* zzz930: owner asked for the explanations to stay collapsed until opened */}
      <details style={{ fontSize: 12, color: R.dim }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700, color: R.text }}>How the ranking, scores, fair value and dates work</summary>
        <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
        <div style={{ fontSize: 12, color: R.dim }}>
          Default rank uses an additive guidance signal score: guided growth (up to 100 points), raise size (up to 60), a bonus for both a meaningful raise and growth (60), recent raises (up to 20), and verified growth or a raise (10). Ties use company name. It is not a ranking by business quality or expected return; Opportunity and Sky Gold have separate sorts.
        </div>
        <div style={{ fontSize: 12, color: R.dim }}>
          <b>Sky Gold score</b> (from the “Identify Next SKY GOLD” framework): is the big plan backed by the business today? 7 main checks — a clear target from the company, sales already growing 20%+, the target reachable from the current pace, margins steady, ROCE 20%+, cash following profit, debt under control. Each main check missed holds the score down: 80+ (STRONG) needs 6 of 7 met with real figures and 65+ (GOOD) needs 5 of 7 (with 4 met the score stays at 62 or below, with 3 at 52); a target given only as an amount counts as half a clear target; supporting checks (raise, specific plan, profit growing 20%+, profit faster than sales, own cash, orders, estimates, price against comparable companies) add points; red flags (guidance cut, slower-paying customers, new shares, promoters selling, pledged shares, weak accounts, other income) take points off. Also: guidance older than 60 days counts less (re-check it at the next results); a price far ahead of the guided growth (P/E ÷ growth above 2.5, or P/E over 100) that is also well above comparable companies holds the score at 64 — the framework’s last gate, “valuation does not already price the full target”. After the 🤖 AI check has read the company’s document, two more checks count — capacity / orders / customers covering the plan, and whether earlier guidance was delivered — and a target pushed out, or an aspirational plan nothing yet covers, is a red flag. A figure not known never counts as met; too few figures shows “not enough data”. Click a score for every check. Bands: 80+ STRONG · 65–79 GOOD · 50–64 MIXED · under 50 WEAK.
        </div>
        <div style={{ fontSize: 12, color: R.dim }}>
          <b>Reported</b> uses the dated announcement or source document. Model value uses comparable stocks or a multiples scenario. Model gap is model value divided by price minus one. Only explicit EPS guidance is a management EPS target. Other EPS scenarios assume unchanged shares and, for sales growth, unchanged margins.
          In a test on 487 USA companies over 15 quarters, this value had a somewhat clearer link with the next 26 weeks than the older one and covered 69% more cases; both links are weak.
        </div>
        <div style={{ fontSize: 12, color: R.dim }}>
          <b>Growth of a raise given in money</b>: “sales $145M → $175M” names no growth, so the scores divide the new figure by the company’s last full year. A rate for only a part of the business (same stores, rentals) is not used. <b>Debt, P/E and yearly growth of USA companies</b> come from the screener’s table; they were empty before 22 December 2026.
        </div>
        <div style={{ fontSize: 12, color: R.dim }}>
          <b>Multibagger score</b> (your three frameworks): growth runway guided 20 · guidance credibility 15 (raise, delivery, track record, freshness, cut) · inflection stage 15 (10-stage ladder; sweet spot 3–7 full points, read from the company’s concall on the Transformation Radar, else from the figures — only stages 6–8 can be proved by figures) · Story → Evidence 15 (the 11 checks; a check with no proof never counts) · transformations at once 15 (the 15 patterns, related ones counted once, “perception” never; 3+ = full) · validation 20 (revenue growth, EBITDA margin, cash conversion, return on capital, valuation). Caps: large company 55, guidance cut / far behind 50, unreliable track record 60, loss-making without free cash 55, evidence 2 of 11 or less 60, price already assumes the plan 65, already up 40%+ in 3 months 70; red flags (dilution, promoter selling, other income, slower-paying customers) −4 each. Under half the weight known = “not enough data”. Bands: 75+ high · 60–74 good · 45–59 watch. Click a score for every part. A research lead, not a recommendation.
        </div>
        <div style={{ fontSize: 12, color: R.dim }}>
          <b>Opportunity</b> is a separate score from Sky Gold: Sky Gold asks whether the business can carry the plan; Opportunity asks how much the guidance changes profit and how supportive the setup is. It is built from six parts — implied EPS growth, raise quality (broad improvement, operating leverage, revenue only, or low quality), whether the guided growth is feasible from here, fair-value upside (only when not marked “check”), how long the guidance runs, and, for USA names, guided growth against the analyst EPS estimate (India has no such source, so nothing is shown). <b>Implied EPS</b> is the profit growth the guidance points to with the share count unchanged; a “~” means a rough estimate (sales growth at today’s margin). A part that is not known earns nothing, and a high score needs most parts known and strong. Click the score for every part, the old → new change, and the growth still needed in the rest of the year. Public figures only, no AI.
        </div>
        </div>
      </details>
      <GuAiCheckPanel ai={aic} newTargets={aiNewTargets} evidenceTargets={aiEvidenceTargets} market={mk === 'US' ? 'US' : 'IN'} />
      {skyFailed && <div style={{ fontSize: 12, color: R.amber }}>The company figures could not be read just now (the server may be restarting) — trying again automatically; scores use the guidance checks until then.</div>}
      {uniLine && (
        <div role={uniLine.tone === 'info' ? 'status' : 'alert'} style={{ fontSize: 12.5, color: uniLine.tone === 'error' ? R.red : uniLine.tone === 'warn' ? R.amber : R.dim, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{uniLine.text}{uniLine.tone !== 'info' ? ' The raises below come from the event feed and are not affected.' : ''}</span>
          {uniLine.tone !== 'info' && <button type="button" onClick={uni.retry} style={{ fontSize: 12, padding: '2px 10px', borderRadius: 6, border: `1px solid ${R.border}`, background: 'transparent', color: R.text, cursor: 'pointer' }}>Retry</button>}
        </div>
      )}
      {raisedAll.length + growthAll.length > 0 && (() => {
        const cnt = new Map<Decision, number>();
        for (const r of [...raisedAll, ...growthAll]) { const d = decs.get(r.key); if (d) cnt.set(d.decision, (cnt.get(d.decision) || 0) + 1); }
        return (
          <div role="group" aria-label="Decision filter" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '6px 8px', border: `1px solid ${R.border}`, borderRadius: 8 }}>
            <b style={{ fontSize: 12.5 }}>The bet:</b>
            <button type="button" aria-pressed={!decFilter} style={pillStyle(!decFilter, R.green)} onClick={() => setDecFilter(null)}>All</button>
            {(Object.keys(DECISION_META) as Decision[]).filter((d) => cnt.get(d)).map((d) => (
              <button key={d} type="button" aria-pressed={decFilter === d} title={DECISION_META[d].help} style={{ ...pillStyle(decFilter === d, DECISION_META[d].color) }} onClick={() => setDecFilter((v) => (v === d ? null : d))}>
                {DECISION_META[d].label} ({cnt.get(d)})
              </button>))}
            <span role="group" aria-label="Multibagger filter" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 6 }}>
              <b style={{ fontSize: 12.5 }}>Multibagger:</b>
              {[0, 45, 60, 75].map((v) => <button key={v} type="button" aria-pressed={mbMin === v} style={pillStyle(mbMin === v, R.green)} onClick={() => setMbMin(v)}>{v ? `${v}+` : 'Any'}{v ? ` (${[...raisedAll, ...growthAll].filter((r) => (mbs.get(r.key)?.score ?? -1) >= v).length})` : ''}</button>)}
            </span>
            <span role="group" aria-label="Sky Gold filter" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 6 }}>
              <b style={{ fontSize: 12.5 }}>Sky Gold:</b>
              {[0, 50, 65, 80].map((v) => <button key={v} type="button" aria-pressed={skyMin === v} title={v === 80 ? 'STRONG' : v === 65 ? 'GOOD or better' : v === 50 ? 'MIXED or better' : undefined} style={pillStyle(skyMin === v, R.amber)} onClick={() => setSkyMin(v)}>{v ? `${v}+` : 'Any'}{v ? ` (${[...raisedAll, ...growthAll].filter((r) => (scores.get(r.key)?.score ?? -1) >= v).length})` : ''}</button>)}
            </span>
            <button type="button" data-gu-hide-danger aria-pressed={safe} style={pillStyle(safe, R.red)} title="Leaves out companies with a forensic score of 40 or less. Companies without a score stay." onClick={() => setSafe((v) => !v)}>🛡 Hide danger ({[...raisedAll, ...growthAll].filter((r) => isDanger(r.market, r.ticker)).length})</button>
            {mbMin > 0 && skyMin > 0 && (
              <span role="group" aria-label="Combine scores" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 6 }}>
                <span style={{ fontSize: 12, color: R.dim }}>Show:</span>
                {(['and', 'or'] as const).map((j) => <button key={j} type="button" aria-pressed={scoreJoin === j} style={pillStyle(scoreJoin === j, R.cyan)} onClick={() => setScoreJoin(j)}>
                  {j === 'and' ? 'Both' : 'Either'} ({[...raisedAll, ...growthAll].filter((r) => (j === 'and' ? (mbs.get(r.key)?.score ?? -1) >= mbMin && (scores.get(r.key)?.score ?? -1) >= skyMin : (mbs.get(r.key)?.score ?? -1) >= mbMin || (scores.get(r.key)?.score ?? -1) >= skyMin)).length})
                </button>)}
              </span>
            )}
            <span style={{ fontSize: 11.5, color: R.dim }}>Delivery compares matching periods. A multi-year target needs multi-year evidence. Stale guidance needs a fresh check.</span>
          </div>
        );
      })()}
      {raisedAll.length + growthAll.length === 0 ? (
        <div style={{ fontSize: 13, color: R.dim }}>{uni.state === 'loading' ? 'Reading the guidance data…' : uni.state === 'error' && !events.length ? 'Nothing to show until the guidance data loads (see above).' : priceState || (levels.active?'No companies match this market and trend filters.':'No names for this market in the current data.')}</div>
      ) : (<>
        <FocusTable tableId="A" title={`A. Raised their guidance (${raisedSorted.length})`} sub={`Last 120 days · Previous → revised. ${smallRaises} smaller or sector-specific revisions ${majorOnly?'hidden':'included'}. Price moves are measured from the announcement close.`}
          head={[<RankHead key="n" sort={sortA} onReset={() => setSortA('rank')} />, 'Company', 'What was raised (old → new)', <DateHead key="d" sort={sortA} onSort={() => setSortA((v) => (v === 'new' ? 'old' : 'new'))} />, ...FV_HEAD, 'EPS scenario', <OppHead key="o" sort={sortA} onSort={() => setSortA((v) => (v === 'opp' ? 'rank' : 'opp'))} />, <ScoreHead key="s" sort={sortA} onSort={() => setSortA((v) => (v === 'score' ? 'rank' : 'score'))} />, <MbHead key="m" on={sortA === 'mb'} onSort={() => setSortA((v) => (v === 'mb' ? 'conv' : 'mb'))} />, <DecHead key="v" sort={sortA} onSort={() => setSortA('conv')} />]} colIds={COLS_A} empty="No raises match the selected filters.">
          {raisedRows.map((r, i) => (<React.Fragment key={r.key}>
            <tr data-focus-symbol={r.ticker||undefined} data-sky={scores.get(r.key)?.score} data-opportunity={opps.get(r.key)?.score} data-mb={mbs.get(r.key)?.score}>
              <td style={{ ...td, color: R.dim }}>{i + 1}</td>
              <CompanyCell levels={levels} r={r} td={td} rw={rwOf(r)} forensic={forensic} />
              <td style={td}>
                {boardById.has(r.market+':'+r.eventId)?<RaiseEvidence row={r} record={boardById.get(r.market+':'+r.eventId)!}/>:<button type="button" onClick={() => r.eventId && onOpen(r.eventId)} title="Open the full check" style={{ all: 'unset', cursor: r.eventId ? 'pointer' : 'default', color: R.text }}>
                  {plainGuide(r.raised)}
                  <div style={{ fontSize: 11.5, color: R.dim }}>announced {r.raiseDate}{r.growth ? <> · also guides <b style={{ color: R.green }}>{plainGuide(r.growth)}</b> ({r.growthPeriod})</> : ''}</div>
                </button>}{retryIfPartial(r)}
              </td>
              <td style={{ ...td, whiteSpace: 'nowrap' }} data-reported>{reportedLabel(r.raiseDate)}</td>
              {figuresCells(r)}
              {mbCell(r)}
              <VerdictCell r={r} td={td} fv={fvs.get(r.key) ?? null} dec={decs.get(r.key) ?? null} />
            </tr>
            {skyOpen(r, COLS_A.length - hiddenIn(COLS_A))}
            {mbOpen(r, COLS_A.length - hiddenIn(COLS_A))}
            {oppOpen(r, COLS_A.length - hiddenIn(COLS_A))}
          </React.Fragment>))}
          {raisedSorted.length > FOCUS_STEP && <MoreRow shown={raisedRows.length} total={raisedSorted.length} open={allA} onToggle={() => setAllA((v) => !v)} cols={COLS_A.length - hiddenIn(COLS_A)} />}
        </FocusTable>
        <FocusTable tableId="B" title={`B. Guiding 30%+ growth (${growthSorted.length})`} sub="Outside A · Annual growth and multi-year CAGR are separate horizons. Ranges qualify on their midpoint. Calculated growth uses a prior reported base."
          head={[<RankHead key="n" sort={sortB} onReset={() => setSortB('rank')} />, 'Company', 'Growth guided', <DateHead key="d" sort={sortB} onSort={() => setSortB((v) => (v === 'new' ? 'old' : 'new'))} />, ...FV_HEAD, 'EPS scenario', <OppHead key="o" sort={sortB} onSort={() => setSortB((v) => (v === 'opp' ? 'rank' : 'opp'))} />, <ScoreHead key="s" sort={sortB} onSort={() => setSortB((v) => (v === 'score' ? 'rank' : 'score'))} />, <MbHead key="m" on={sortB === 'mb'} onSort={() => setSortB((v) => (v === 'mb' ? 'conv' : 'mb'))} />, <DecHead key="v" sort={sortB} onSort={() => setSortB('conv')} />]} colIds={COLS_B} empty="No 30%+ growth guidance for this market.">
          {growthRows.map((r, i) => (<React.Fragment key={r.key}>
            <tr data-focus-symbol={r.ticker||undefined} data-sky={scores.get(r.key)?.score} data-opportunity={opps.get(r.key)?.score} data-mb={mbs.get(r.key)?.score}>
              <td style={{ ...td, color: R.dim }}>{i + 1}</td>
              <CompanyCell levels={levels} r={r} td={td} rw={rwOf(r)} forensic={forensic} />
              <td style={td}><GrowthEvidence row={r}/>{retryIfPartial(r)}</td>
              <td style={{ ...td, whiteSpace: 'nowrap' }} data-reported>{reportedLabel(r.growthDate)}</td>
              {figuresCells(r)}
              {mbCell(r)}
              <VerdictCell r={r} td={td} fv={fvs.get(r.key) ?? null} dec={decs.get(r.key) ?? null} />
            </tr>
            {skyOpen(r, COLS_B.length - hiddenIn(COLS_B))}
            {mbOpen(r, COLS_B.length - hiddenIn(COLS_B))}
            {oppOpen(r, COLS_B.length - hiddenIn(COLS_B))}
          </React.Fragment>))}
          {growthSorted.length > FOCUS_STEP && <MoreRow shown={growthRows.length} total={growthSorted.length} open={allB} onToggle={() => setAllB((v) => !v)} cols={COLS_B.length - hiddenIn(COLS_B)} />}
        </FocusTable>
        {(() => {
          // zzz1189 — "nothing latest here": the newest guidance of the last 14 days at ANY growth (this results season's calls), so a
          // fresh 20–25% guide is seen the day it is read, not only when it clears 30% or is a raise. Newest first; A / B names left out.
          const inAB = new Set([...raisedAll, ...growthAll].map((r) => `${r.market}:${(r.ticker || r.company).toUpperCase()}`));
          const since = new Date(asOfMs - 14 * 86_400_000).toISOString().slice(0, 10);
          const seen = new Set<string>();
          const rows = (data?.records || []).map((r: any) => ({ r, d: String(r.sourceDate || r.record?.sources?.[0]?.date || '').slice(0, 10) }))
            .filter(({ r, d }) => d >= since && (mk === 'ALL' || r.record?.market === mk) && priceEligible(levels,r.record?.market,r.record?.ticker))
            .filter(({ r }) => !safe || !isDanger(r.record?.market === 'US' ? 'US' : 'IN', r.record?.ticker))
            .filter(({ r }) => { const m = r.record?.market === 'US' ? 'US' : 'IN'; const k = `${m}:${String(r.record?.ticker || r.record?.company || '').toUpperCase()}`; if (inAB.has(k) || seen.has(k)) return false; seen.add(k); return !smid || sizeOf(m, r.record?.ticker || null, { caps: capsAll, indiaLarge: INDIA_LARGE_CAPS }).size !== 'LARGE'; })
            .sort((a, b) => Number(guideHasGrowth(b.r.display)) - Number(guideHasGrowth(a.r.display)) || b.d.localeCompare(a.d));
          if (!rows.length) return null;
          const shown = allC ? rows : rows.slice(0, FOCUS_STEP);
          return (
            <div data-gu-newest style={{ display: 'grid', gap: 6, marginTop: 6 }}>
              <div style={{ fontSize: 15, fontWeight: 900 }}>C. Newest guidance — last 14 days, any growth ({rows.length})</div>
              <div style={{ fontSize: 12, color: R.dim }}>Guidance of the last two weeks, newest first. Not a raise and under 30%, so not in A or B — but current.</div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr>{['#', 'Company', 'Guidance', 'Period', 'Reported'].map((h) => <th key={h} style={{ ...td, textAlign: 'left', fontSize: 11, color: R.dim, fontWeight: 800 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {shown.map(({ r, d }, i) => (
                      <tr key={`${r.entityKey || r.record?.id}-${i}`} data-ticker={r.record?.ticker || undefined} data-market={r.record?.market === 'US' ? 'US' : 'IN'}>
                        <td style={{ ...td, color: R.dim }}>{i + 1}</td>
                        <td style={td}><b>{cleanCompany(r.record?.company)}</b> {r.record?.ticker&&(r.record.market==='IN'||r.record.market==='US')&&<AdrBadge label ticker={r.record.ticker} market={r.record.market}/>}{levels.active&&r.record?.ticker&&<LevelMatch levels={levels} m={r.record.market} t={r.record.ticker}/>}<div style={{ fontSize: 11.5, color: R.dim }}>{FLAG[(r.record?.market === 'US' ? 'US' : 'IN') as 'IN' | 'US']} {r.record?.ticker || ''}</div><GuForensicChip f={forensic(r.record?.market === 'US' ? 'US' : 'IN', r.record?.ticker)} /></td>
                        <td style={td}><b style={{ color: guideHasGrowth(r.display) ? R.green : R.dim }}>{metricWord(r.metric)} {shortGuide(r.display)}</b>{(r.alsoDisplay || []).slice(0, 2).map((a: any, j: number) => <div key={j} style={{ fontSize: 11.5, color: R.dim }}>{metricWord(a.metric)} {shortGuide(a.display)}</div>)}</td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.period || ''}</td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{reportedLabel(d)}</td>
                      </tr>
                    ))}
                    {rows.length > FOCUS_STEP && <MoreRow shown={shown.length} total={rows.length} open={allC} onToggle={() => setAllC((v) => !v)} cols={5} />}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}
        {heldShown.length > 0 && (
          <div data-gu-held style={{ fontSize: 12, color: R.dim, display: 'grid', gap: 2 }}>
            <b style={{ color: R.amber }}>Held back for review ({heldShown.length}) — the growth does not match the revenue the company reports:</b>
            {heldShown.map((h) => <span key={h.key}>{FLAG[h.market]} <b>{cleanCompany(h.company)}</b> ({h.growth}): {h.reason}.</span>)}
          </div>
        )}

      </>)}
    </section>
  );
}

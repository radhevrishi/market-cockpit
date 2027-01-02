'use client';
import {AdrBadge} from '@/components/AdrBadge';
import EarningsLens from '@/components/results/EarningsLens';
// zzz1455 — the front of Earnings Opportunities and Conviction Beats, India and USA: one ranked list of the season's results that keeps
// itself current (server: lib/results-book-server). mode "opportunities" = what came out, ranked, by day, and what comes next.
// mode "conviction" = the top grades only, sorted into where each stands today. The old card view opens below on request.
import {latestChanges,resultSample} from '@/lib/conviction-decisions';
import {addDays,marketDate} from '@/lib/exchange-calendar';
import {marginDelta} from '@/lib/transformation-rank';
import {useResearchRefresh} from '@/components/conviction/useResearchRefresh';
import {conflicts,readyToReview,reviewLine} from '@/lib/conviction-focus';
import {readBook} from '@/components/charts/useBookWatchlistSync';
import ResultCheckpoint from './ResultCheckpoint';
import {ResultEvidence} from './ResultEvidence';
import {displayCoverage,isResultsSearch,resultDayText as dayText,resultLinks,resultTime,rowCaption,signedResult} from '@/lib/result-display';
import {readReceipt,receiptId,reviewChanges} from '@/lib/result-receipt';
import { seasonDays, compareDays, describeDay, selectResults } from '@/lib/result-season';
import { useAskScope } from '@/components/useAskScope';
import { openChartList } from '@/lib/command-center/chart-list';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import CallLink from './CallLink';
import {useTrendGate,TrendControl,Transformations} from '@/components/conviction/Transformations';
import {cachedRank,loadRank,rankingURL} from '@/lib/call-ranking-client';
import {reviewGet} from '@/lib/review-fetch';
import { useKept } from '@/lib/use-kept';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { CbMarkControl, useDecisionsMap } from '@/components/CbMarkControl';
import { cbMarkReader } from '@/lib/cb-decisions';
import {
  EVIDENCE, PHASE, growthText, isTop, setupChecks, storyOf,
  type BookItem, type BookMarket, type Change, type ListAnswer, type ListItem, type Live, type Phase,
} from '@/lib/results-book';
import { PICKS_MIN_CAP } from '@/lib/results-picks';
import { RESULTS_CSS } from './results-css';
import EntryPlan from './EntryPlan';
import {BridgeDesk} from '../research/TestDesk';
import { ENTRY_TEST } from '@/lib/entry-timing';

const signals:Record<string,(r:ListItem)=>boolean>={
  'Sales ≥15% · profit ≥20%': r => (r.sg??0)>=15 && (r.pg??0)>=20 && !r.turn,
  'Margin +2 pp': r => !r.fin && (marginGain(r)??0)>=2,
  'Guidance raised': r => r.gd==='raised',
  'Back to profit': r => r.turn==='profit',
  'Risk review': r => !!conflicts(r).length,
  'Support + relative strength': readyToReview,
};
function SeasonStat({label,v,on,go}:{label:string;v:number|string;on:boolean;go:()=>void}){
  return <button data-on={on ? '1' : '0'} aria-pressed={on} onClick={go}><b className="num">{v}</b><span className="mut sm">{label}</span></button>;
}

type Mode = 'opportunities' | 'conviction';
const openCalls=()=>import('./CallReview');
const CallReview=dynamic(openCalls,{loading:()=><p role="status">Opening call review…</p>});
type Tab = 'calls' | 'analytics' | 'list' | 'soon' | 'log' | 'proof';
type Sort = 'pts' | 'fd' | 'sg' | 'pg' | 'om' | 'x' | 'sn' | 'fs' | 'mc';
interface Prefs { min: number; max: number; sec: string; sort: Sort; asc: boolean; top: boolean; crit: boolean; ext: boolean }

const SIZES: Record<BookMarket, number[]> = { IN: [0, PICKS_MIN_CAP.IN, 3000], US: [0, PICKS_MIN_CAP.US, 2000] };
const LARGE = { IN: 30_000, US: 10_000 } as const;
const SORTS: Array<[Sort, string]> = [['pts', 'Best points'], ['fd', 'Result date'], ['fs', 'Follow-through'], ['pg', 'Profit growth'], ['sg', 'Sales growth'], ['om', 'Margin gain'], ['x', 'First-day move'], ['sn', 'Move since result'], ['mc', 'Company size']];
const ORDER: Phase[] = ['READY', 'HOLD', 'WAIT', 'EXT', 'FADE'];
const signed = (v: number | null | undefined, dp = 1) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}%`);
const tone = (v: number | null | undefined) => (v == null || v === 0 ? '' : v > 0 ? 'up' : 'dn');
const capText = (v: number | null | undefined, m: BookMarket) => (v == null ? '' : m === 'IN' ? `₹${Math.round(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`);
const priceText = (v: number | null | undefined, m: BookMarket) => (v == null ? '–' : `${m === 'IN' ? '₹' : '$'}${v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: v >= 1000 ? 0 : 2 })}`);
const pts = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
function figure(v?:number|null,reason='No comparable figure',unit='%'){
  return v!=null?<>{signedResult(v)}{unit}</>:<span className="mut sm" title={reason} aria-label={reason}>n/a</span>;
}
const marginGain = marginDelta;
function resultPeriod(r:{q?:string|null;issuerQuarter?:string;cadence?:ListItem['cadence']}){
  if(r.issuerQuarter&&r.issuerQuarter!==r.q)return r.issuerQuarter+' (issuer)';
  return r.q&&(r.cadence==='half-yearly'||r.cadence==='unverified')?r.q+' season':r.q??undefined;
}

// ── data: one copy per market for the whole visit, refreshed while the page is in view ─────────────
const kept: Partial<Record<BookMarket, { etag: string | null; data: ListAnswer }>> = {};
function useResults(m: BookMarket) {
  const [data, setData] = useState<ListAnswer | null>(kept[m]?.data ?? null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const active=useRef<AbortController|null>(null);
  const load = useCallback(async () => {
    if(active.current)return;
    const ctrl=new AbortController();
    active.current=ctrl;
    setBusy(true);
    try {
      const r = await reviewGet(`/api/v1/results-book?market=${m}`,ctrl.signal,'no-cache'), j = await r.json();
      if(ctrl.signal.aborted)return;
      if (!r.ok || j?.market!==m || !Array.isArray(j?.rows) || !Array.isArray(j.log) || !j.rows.every((row:ListItem)=>typeof row?.t==='string' && row.t.trim() && typeof row.fd==='string' && Number.isFinite(Date.parse(row.fd)) && ['BLOCKBUSTER','STRONG','MIXED','AVOID'].includes(row.tier) && Number.isFinite(row.pts) && Object.prototype.hasOwnProperty.call(PHASE,row.ph))) throw new Error(j?.error || `The server answered ${r.status}`);
      kept[m] = { etag: r.headers.get('etag'), data: j }; setData(j); setErr(null);
    } catch (e: any) { if(!ctrl.signal.aborted)setErr(e?.name === 'TimeoutError' ? 'The server took too long.' : String(e?.message || e)); } finally { if(active.current===ctrl){active.current=null;setBusy(false)} }
  }, [m]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => {active.current?.abort();active.current=null;clearTimeout(first)};
  }, [load]);
  useResearchRefresh(load,err?60000:300000);
  return { data:data?.market===m?data:null, err, busy, load };
}

/** When this page was last looked at before today's visit (a visit ends after 30 quiet minutes). */
function useLastVisit(m: BookMarket): string | null {
  const [v, setV] = useState<string | null>(null);
  useEffect(() => {
    const k = `mc:results:seen:${m}`;
    const t = setTimeout(() => {
      try {
        const p = JSON.parse(localStorage.getItem(k) || 'null') as { prev: string; last: string } | null, now = new Date().toISOString();
        const fresh = !p || Date.now() - Date.parse(p.last) > 30 * 60_000, prev = !p ? new Date(Date.now() - 7 * 86_400_000).toISOString() : fresh ? p.last : p.prev;
        localStorage.setItem(k, JSON.stringify({ prev, last: now })); setV(prev);
      } catch { /* private window: no "new" count */ }
    }, 0);
    return () => clearTimeout(t);
  }, [m]);
  return v;
}

function Spark({ xs }: { xs?: Array<number | null> }) {
  if (!xs?.some(v=>v!=null)) return <span className="mut sm" title="No PAT history">No history</span>;
  const v = xs.map((x) => x ?? 0), hi = Math.max(0, ...v), lo = Math.min(0, ...v), span = hi - lo || 1, slot = Math.max(8, xs.length), w = 104 / slot, off = slot - xs.length;
  return <svg width="104" height="30" viewBox="0 0 104 30" role="img" aria-label={`PAT history, oldest first: ${xs.map((x) => x ?? 'not known').join(', ')}`}>
    <title>{'PAT history, oldest first · '+xs.map(x=>x??'unavailable').join(' → ')}</title>
    {v.map((x, i) => { if(xs[i]==null)return null;const h = Math.max(1.5, (Math.abs(x) / span) * 28), y0 = 1 + (hi / span) * 28; return <rect key={i} x={(i + off) * w + 1} width={Math.max(2, w - 2)} y={x >= 0 ? y0 - h : y0} height={h} rx="1.5" fill={x < 0 ? 'var(--mc-bearish)' : i === v.length - 1 ? 'var(--a)' : 'color-mix(in srgb,var(--a) 45%,var(--mc-bg-1))'} />; })}
  </svg>;
}

function SeasonMap({rows,day,onDay,onAll,market,builtAt,stale,stageOnly,unread=[]}:{stageOnly?:boolean;
  rows:ListItem[]; day:string|null; onDay:(day:string|null)=>void; onAll:()=>void; market:BookMarket; builtAt:string; stale?:boolean;unread?:string[]
}) {
  const [hover,setHover]=useState<string|null>(null),[wantRate,setRate]=useState(false);
  const rate=wantRate&&!stale&&!unread.length;
  const days=useMemo(()=>seasonDays(rows),[rows]);
  const strip=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=strip.current;
    if(!el)return;
    const target=el.querySelector<HTMLElement>('[aria-pressed=true]');
    el.scrollLeft=target?target.offsetLeft-el.clientWidth/2:el.scrollWidth;
  },[days,day]);
  if(!days.length)return null;
  const max=Math.max(...days.map(d=>d.total)),one=days.find(d=>d.date===(hover||day));
  const last=days[days.length-1],prev=days[days.length-2];
  const selected=day?days.find(d=>d.date===day):undefined;
  const colors=['var(--a)','var(--mc-info,#438bd1)','var(--mc-text-3)','var(--mc-bearish,#ce634a)'];
  return <section className="rb-map" aria-label="Results by day">
    <div className="rb-mh" style={{flexWrap:'wrap',gap:6}}>
      <h3 style={{margin:0}}>Results by day</h3>
      <select aria-label="Filing date" style={{maxWidth:'100%',fontSize:13}} value={day||''}
        onChange={e=>{setHover(null);if(e.currentTarget.value)onDay(e.currentTarget.value);else onAll()}}>
        <option value="">All dates</option>
        {day&&!days.some(d=>d.date===day)&&<option value={day}>{dayText(day,true)} · 0 in scope</option>}
        {days.slice().reverse().map(d=><option key={d.date} value={d.date}>{dayText(d.date,true)} · {d.total} {d.total===1?'result':'results'}</option>)}
      </select>
      <div>{['Count','Rate'].map((label,i)=><button key={label} className="rb-b" data-on={+rate===i?'1':'0'} disabled={!!i&&(!!stale||!!unread.length)} aria-pressed={+rate===i} onClick={()=>setRate(!!i)}>{label}</button>)}</div>
    </div>
    <div className="mut sm">{market} · Latest result per company · {dayText(days[0].date,true)} – {dayText(last.date,true)} · {stale?'Last good snapshot':'As of'} {resultTime(builtAt,market)} · {stageOnly?'Current Stage 2 companies before other filters.':'All graded filings before list filters.'} Select a date to review companies. Coverage may be incomplete.</div>
    {unread.length>0&&<div role="status" style={{padding:5,background:'repeating-linear-gradient(135deg,transparent 0 6px,#c6901926 6px 10px)'}}>Partial snapshot · Could not refresh {unread.join(', ')}. Cached results may remain. Rates withheld.</div>}
    {day&&<div style={{marginBlock:6}}><b>{dayText(day,true)}</b> · {selected?describeDay(selected,stale||!!unread.length):'No graded results for this date'}</div>}
    {!day&&!stale&&!unread.length&&<div style={{marginBlock:6}}>{prev&&Math.min(last.total,prev.total)>=10?<><b>{dayText(last.date)} vs {dayText(prev.date)}</b> · {compareDays(prev,last)}</>:<><b>{dayText(last.date)}</b> · {describeDay(last)}{prev&&<> · {dayText(prev.date)} had {prev.top}/{prev.total} top grades. Fewer than 10 results on one date, so the change in share is too sensitive to individual reports.</>}</>}</div>}
    <div className="rb-leg" style={{display:'flex',flexWrap:'wrap'}}>{['Blockbuster','Strong','Mixed','Avoid'].slice(0,rate?2:4).map((label,i)=><span key={label}><i style={{background:colors[i]}}/>{label}</span>)}{rate&&' / all graded'}</div>
    <div ref={strip} style={{overflowX:'auto',position:'relative',paddingBottom:23}}>
      <div className="rb-bars" style={{minWidth:days.length*36}} data-sel={day?'1':'0'} onMouseLeave={()=>setHover(null)} onBlur={()=>setHover(null)}>
        {days.map((d,i)=><button key={d.date} style={{position:'relative',maxWidth:100,minWidth:36}} data-on={d.date===day?'1':'0'} aria-pressed={day===d.date} aria-label={dayText(d.date,true)+' '+describeDay(d,stale||!!unread.length)}
          onMouseEnter={()=>setHover(d.date)} onFocus={()=>setHover(d.date)} onClick={()=>{setHover(null);onDay(day===d.date?null:d.date)}}>
          {d.counts.slice(0,rate?2:4).map((v,j)=>v?<i key={j} style={{background:colors[j],height:Math.max(1,84*v/(rate?d.total:max))+'%'}}/>:null)}
          {rate&&!d.top&&'0%'}
          {(days.length<5||i===days.length-1||i%3===0&&i!==days.length-2)&&<span className="sm mut" style={{position:'absolute',top:'100%',whiteSpace:'nowrap',...(i===days.length-1?{right:0}:{left:0})}}>{dayText(d.date)}</span>}
        </button>)}
      </div>
    </div>
    <div className="num" aria-live="polite">{one&&one!==selected?dayText(one.date)+' · '+describeDay(one,stale||!!unread.length):day?'Select another date or choose All dates.':'Select a date to inspect matching rows.'}</div>
  </section>;
}

type DetailProps = { t: string; m: BookMarket; item: ListItem; onClose: () => void };
function Detail(props:DetailProps) {
  const {m,t,item:r}=props;
  // A new period, source, or score must never flash the previous filing's figures.
  const key=JSON.stringify([m,t,r.fd,r.tier,r.pts,r.gd,r.sg,r.pg,r.cash,r.tm,r.q,r.issuerQuarter,r.cadence,r.url,r.rd,r.growthEvidence]);
  return <FilingDetail key={key} {...props}/>;
}
function FilingDetail({ t, m, item, onClose }: DetailProps) {
  const [x, setX] = useState<{ row: BookItem; log: Change[] } | null>(null), [err, setErr] = useState(false);
  const map = useDecisionsMap(), mk = cbMarkReader(map, m)(t);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();
    void reviewGet(`/api/v1/results-book?market=${m}&ticker=${encodeURIComponent(t)}`,ctrl.signal)
      .then(async r=>{
        const j=await r.json();
        if(!r.ok||j?.market!==m||j?.row?.t!==t||j.row.fd!==item.fd||j.row.tier!==item.tier||j.row.pts!==item.pts||!Array.isArray(j.row.pq)||!Array.isArray(j.row.cp)||!Array.isArray(j.row.miss)||!Array.isArray(j.log))throw Error();
        if(!ctrl.signal.aborted)setX(j);
      }).catch(()=>{if(!ctrl.signal.aborted)setErr(true)});
    return ()=>ctrl.abort();
  },[t,m,attempt,item.fd,item.tier,item.pts,item.gd,item.sg,item.pg,item.cash]);
  if(!x)return <div className="rb-x">{err?<>Could not read the result. <button className="rb-b" onClick={()=>{setErr(false);retry(i=>i+1)}}>Retry</button></>:'Reading result…'}</div>;
  const r = x.row, s = storyOf(r, m), l = r.l, max = Math.max(1e-9, ...r.pq.map((v) => Math.abs(v ?? 0)));
  return <div className="rb-x">
    <ResultEvidence row={{...item,url:r.url??item.url,tm:r.tm??item.tm}} market={m} detail/>
    <div className="rb-x3">
      <div>
        <h3>Conviction · {r.pts} / 100</h3>
        <p className="sm mut">{[resultPeriod(r),'Result '+dayText(r.fd,true),r.tier].filter(Boolean).join(' · ')}</p>
        {r.cp.map((p) => <div className="rb-part" key={p.id}><div><span>{p.label}</span><span className="num">{p.pts} of {p.max}</span></div><div className="rb-mt"><i style={{ width: `${(p.pts / p.max) * 100}%` }} /></div><div className="mut sm">{p.lines.map(x=>x.replace(/[.]+$/,'')).filter(Boolean).join('. ')}</div></div>)}
        <h3>What makes up follow-through</h3>
        <dl className="rb-kv">{r.fs?.parts.map((p) => <span key={p.id} style={{ display: 'contents' }}><dt>{p.label}</dt><dd className="num">{p.text}</dd></span>)}</dl>
      </div>
      <div>
        <h3>Investment thesis</h3><ul>{s.good.length ? s.good.map((g) => <li data-k="g" key={g}>{g}</li>) : <li>Nothing stands out.</li>}</ul>
        <h3>Risks and contrary evidence</h3><ul>{s.bad.length ? s.bad.map((g) => <li data-k="b" key={g}>{g}</li>) : <li>No warning in the figures we have.</li>}</ul>
        <h3>What would change the picture</h3><ul>{s.exit.map((g) => <li key={g}>{g}</li>)}</ul>
        {r.gl && <><h3>Catalyst to verify · guidance</h3><p style={{ margin: '0 0 12px' }}>{r.gl}</p></>}
        <h3>Next catalyst</h3>
        <p>{r.gd==='raised'?'Check whether the next filing supports the raised outlook.':r.sg!=null&&r.sg>0?'Check whether the next reporting period sustains '+r.sg+'% sales growth and converts earnings to cash.':'Check sales growth and margin direction at the next result.'}</p>
        {r.miss.length > 0 && <><h3>{r.ok === 'unknown' ? 'Your criteria: not all figures known' : 'Your criteria: not met'}</h3><ul>{r.miss.map((g) => <li key={g}>{g}</li>)}</ul></>}
      </div>
      <div>
        <h3>When to buy</h3>
        <div style={{ marginBottom: 16 }}><EntryPlan t={t} m={m} /></div>
        <h3>Net profit history, {m === 'IN' ? '₹ crore' : '$ million'}</h3>
        {r.pq.some(x=>x!=null) ? <div className="rb-q">{r.pq.slice(-8).map((v, i) => <div key={i}><span className="num">{v == null ? '–' : `${v < 0 ? '−' : ''}${Math.abs(v) >= 10 ? Math.round(Math.abs(v)).toLocaleString('en-US') : Math.abs(v).toFixed(1)}`}</span><i className={(v ?? 0) < 0 ? 'neg' : ''} style={{ height: v==null?0:`${Math.max(2, (Math.abs(v) / max) * 66)}px` }} /></div>)}</div> : <p className="mut">Not known.</p>}
        <h3>Price</h3>
        <dl className="rb-kv num">
          <dt>Now</dt><dd>{priceText(l?.px, m)}</dd>
          {r.a && <><dt>Before the result</dt><dd>{priceText(r.a.b, m)}</dd><dt>{dayText(r.a.d)}, first reaction</dt><dd>{priceText(r.a.c, m)}</dd><dt>Since then</dt><dd className={tone(r.sn)}>{signed(r.sn)}</dd><dt>Since then, against the index</dt><dd className={tone(r.sx)}>{signed(r.sx)}</dd></>}
          {r.pe != null && r.pe > 0 && <><dt>P/E</dt><dd>{Math.round(r.pe)}</dd></>}
          {l?.tv != null && <><dt>Traded a day</dt><dd>{m === 'IN' ? `₹${l.tv} Cr` : `$${l.tv}M`}</dd></>}
        </dl>
        {s.line && r.ph !== 'FADE' && r.ph !== 'EXT' && <p className="sm" style={{ margin: '0 0 12px' }}>With an exit under {s.line.label} ({priceText(s.line.px, m)}, {s.line.risk}% away), risking 1% of your money means a position of {s.line.size >= 10 ? 'at most 10' : `about ${s.line.size}`}% of it.</p>}
      </div>
    </div>
    {x.log.map((c) => <p className="sm mut" key={c.at + c.k} style={{ margin: '6px 0 0' }}>{dayText(c.at.slice(0, 10))}: {c.why}</p>)}
    <CallLink market={m} ticker={t}/>
    <div className="rb-lk">
      <a className="rb-b" href={`/bets?market=${m}&symbol=${encodeURIComponent(t)}`}>Bets questions</a>
      <a className="rb-b" href={`/concall-intel?tab=library&market=${m}&ticker=${encodeURIComponent(t)}`}>Company Library</a>
      <a className="rb-b" href={`/stock-sheet?ticker=${encodeURIComponent(t)}&market=${m}`}>Company page</a>
      <a className="rb-b" href={`/charts?t=${encodeURIComponent(t)}&m=${m}&tf=D`}>Chart</a>
      {resultLinks(r.url) && <a className="rb-b" href={resultLinks(r.url)} target="_blank" rel="noopener noreferrer">{isResultsSearch(r.url)?'Exchange search':'Filing'}</a>}
      <button className="rb-b" onClick={onClose}>Close</button>
    </div>
    <div style={{ marginTop: 12 }}><CbMarkControl ticker={t} market={m as any} mark={mk.mark} decision={mk.decision} company={item.c} price={l?.px ?? null} score={r.pts} grade={r.tier} variant="card" /></div>
  </div>;
}

function Row({ r, m, open, onOpen, fresh, mark }: { r: ListItem; m: BookMarket; open: boolean; onOpen: () => void; fresh: boolean; mark: string | null }) {
  const g = marginGain(r), sub = rowCaption(r.t,capText(r.mc,m),r.fd,resultPeriod(r),r.sec), name = <>{r.c}{fresh && <span style={{ display: 'inline', color: 'var(--mc-info)', fontWeight: 700 }}> New</span>}{mark && <span style={{ display: 'inline' }}> ({mark})</span>}</>;
  const profit = <span className={r.turn === 'profit' ? 'up' : r.turn ? 'dn' : tone(r.pg)}>{r.turn?growthText(null,r.turn):figure(r.pg,'Profit growth unavailable')}</span>;
  const margin=r.fin?<span title="Operating margins are not comparable for lenders" className="sm mut">Lender</span>:
    r.om==null?figure(null,'Operating margin unavailable'):<>{Number(r.om.toFixed(2))}%{g!=null&&<small style={{display:'block'}} className={'sm '+tone(g)}>{signedResult(g)} pp</small>}</>;
  const reaction=figure(r.x,'First trading session versus the index unavailable',' pp');
  const since=figure(r.sn,'Price change from the reaction close unavailable');
  return <div id={`rb-${r.t}`}>
    <div className="rb-g rb-r" role="button" tabIndex={0} aria-expanded={open} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
      <span className="rb-pt num">{r.pts}</span>
      <span className="rb-nm"><b>{name}</b><span title={sub}><AdrBadge ticker={r.t} market={m}/> · {sub}</span></span>
      <span><span className="rb-gr" data-g={r.tier}>{r.tier[0] + r.tier.slice(1).toLowerCase()}</span></span>
      <span className={`num ${tone(r.sg)}`}>{figure(r.sg,'Sales growth unavailable')}</span>
      <span className="num">{profit}</span>
      <span className="num">{margin}</span>
      <span className="c-q"><Spark xs={r.pq} /></span>
      <span className={`num ${tone(r.x)}`}>{reaction}</span>
      <span className={`num ${tone(r.sn)}`}>{since}</span>
      <span className="num">{r.fs ?? <span className="sm mut">Unrated</span>}</span>
      <span><span className="rb-ph" data-p={r.ph}>{PHASE[r.ph].label}</span>{r.el && <span className="rb-el" data-s={r.es} title="Price against the first day after the result. Open the row for the entry prices.">{r.el}</span>}</span>
      <span className="rb-m">
        <span className="l1"><span className="rb-nm"><b>{name}</b><span title={sub}><AdrBadge ticker={r.t} market={m}/> · {sub}</span></span><span className="rb-pt num">{r.pts}</span></span>
        <span className="fig num"><span>Sales YoY<br /><b className={tone(r.sg)}>{figure(r.sg,'Sales growth unavailable')}</b></span><span>PAT YoY<br /><b className={r.turn === 'profit' ? 'up' : r.turn ? 'dn' : tone(r.pg)}>{r.turn?growthText(null,r.turn):figure(r.pg,'Profit growth unavailable')}</b></span><span>vs index<br /><b className={tone(r.x)}>{reaction}</b></span><span>Since<br /><b className={tone(r.sn)}>{since}</b></span></span>
        <span className="rb-mobile-detail">Margin {margin} · Follow-through {r.fs??'unrated'}</span>
        <span className="l3"><span className="rb-gr" data-g={r.tier}>{r.tier[0] + r.tier.slice(1).toLowerCase()}</span><Spark xs={r.pq} /><span className="rb-ph" data-p={r.ph}>{PHASE[r.ph].label}</span></span>
        {r.el && <span className="rb-el" data-s={r.es}>Entry: {r.el.toLowerCase()}</span>}
      </span>
    </div>
    {open && <Detail key={[m,r.t,r.fd,r.tier,r.pts,r.gd,r.sg,r.pg,r.cash].join('|')} t={r.t} m={m} item={r} onClose={onOpen} />}
  </div>;
}

function latestDay(rows: ListItem[]) {
  return rows.reduce((last, row) => row.fd > last ? row.fd : last, '');
}

// Date sorting respects the current selection. The separate latest-day preview
// answers "what reported?" even if none of those results qualify for the list.
function FilingOrder({ rows, list, market, prefs, saveOrder, partial, pass }: {
  rows: ListItem[]; list: ListItem[]; market: BookMarket; prefs: Prefs;
  saveOrder: (sort: 'fd' | 'pts', asc: boolean) => void; partial: boolean; pass: (t: string) => boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [opened, setOpened] = useState('');
  const latest = useMemo(() => {
    const date = latestDay(rows);
    return rows.filter(r => r.fd === date).sort((a,b) => b.pts - a.pts || a.t.localeCompare(b.t));
  }, [rows]);
  const inList = useMemo(() => new Set(list.map(r => r.t)), [list]);
  const date = latest[0]?.fd, match = latestDay(list);
  const order = (label: string, sort: 'fd' | 'pts', asc: boolean) => {
    const active = prefs.sort === sort && prefs.asc === asc;
    return <button type="button" className="rb-b" aria-pressed={active} data-on={active ? '1' : '0'}
      onClick={() => saveOrder(sort, asc)}>{label}</button>;
  };
  return <section aria-label="Earnings dates" style={{marginBottom:10}}>
    <div style={{display:'flex', alignItems:'center', flexWrap:'wrap', gap:'6px 12px'}}>
      <div role="group" aria-label="Order conviction list" style={{display:'flex',gap:5,flexWrap:'wrap'}}>
        {order('Newest first', 'fd', false)}
        {order('Oldest first', 'fd', true)}
        {order('By setup', 'pts', false)}
      </div>
      {date && <button type="button" className="rb-b" aria-expanded={expanded} data-on={expanded ? '1' : '0'}
        style={{whiteSpace:'normal'}} onClick={() => {setExpanded(!expanded);setOpened('')}}>
        Latest graded earnings · {dayText(date,true)} · {latest.length} {expanded ? '▲' : '▼'}
      </button>}
      {date && <span className="sm mut">{match ? 'Latest in your list · ' + dayText(match,true) : 'No matches in your list'}
        {partial && ' · Partial or cached results'}</span>}
    </div>
    {expanded && date && <div style={{marginTop:8}}>
      <div className="sm mut">All grades before EMA and list filters · {latest.filter(r=>inList.has(r.t)).length} of {latest.length} in your list
        {market==='IN' && <> · <Link href="/#recent-earnings">Recent filings on Home →</Link></>}
      </div>
      <div style={{maxHeight:'55vh', overflowY:'auto'}}>
        {latest.map(r => <div key={r.t}>
          <button type="button" aria-expanded={opened===r.t} onClick={()=>setOpened(opened===r.t?'':r.t)}
            style={{display:'flex',alignItems:'center',flexWrap:'wrap',width:'100%',gap:'4px 10px',padding:'8px 0',borderTop:'1px solid var(--line)'}}>
            <b>{r.t}</b><span className="rb-gr" data-g={r.tier}>{r.tier}</span>
            <span>{r.q}</span>
            <span>Sales {growthText(r.sg ?? null)} · Profit {growthText(r.pg ?? null,r.turn)} YoY</span>
            <span className="sm mut" style={{marginLeft:'auto'}}>{inList.has(r.t) ? 'In list' : !pass(r.t) ? 'Outside EMA filter' : 'Outside list filters'} {opened===r.t?'▲':'▼'}</span>
          </button>
          {opened===r.t && <Detail m={market} t={r.t} item={r} onClose={()=>setOpened('')}/>}
        </div>)}
      </div>
    </div>}
  </section>;
}

function Head({ sort, asc, onSort }: { sort: Sort; asc: boolean; onSort: (s: Sort) => void }) {
  const H = (s: Sort, label: string, title?: string) => <button data-on={sort === s ? '1' : '0'} title={title} onClick={() => onSort(s)}>{label}{sort === s ? (asc ? ' ↑' : ' ↓') : ''}</button>;
  return <div className="rb-g rb-hd">{H('pts', 'Points', 'Result 25, follow-through 35, trend 20, safety 20')}{H('fd', 'Company and result day')}<span>Grade</span>{H('sg', 'Sales YoY')}{H('pg', 'Profit YoY')}{H('om', 'Margin', 'Operating margin and its change on last year, in points')}<span className="c-q">PAT history</span>{H('x', 'First vs index', 'Move of the first session that traded on the result, against the index')}{H('sn', 'Since close', 'Price now against the close of that first session')}{H('fs', 'Follow-through', '0 to 100: better than this share of past results')}<span>Today</span></div>;
}

// ── coming up ────────────────────────────────────────────────────────────────────────────────────────
interface Due { t: string; c: string; d: string; mc: number | null; est: number | null; ly: number | null }
function ComingUp({ m, rows, min, max, q, pass,held }: { pass:(t:string)=>boolean; m: BookMarket; rows: ListItem[]; min: number; max:number; q: string;held?:Set<string> }) {
  const [due, setDue] = useState<Due[] | null>(null), [err, setErr] = useState(false), [n, setN] = useState(80);
  const [checked,asOf]=useState(''),[partial,setPartial]=useState(0),[attempt,retry]=useState(0),[group,pick]=useState('All dates');
  const today=marketDate(m,new Date());
  useResearchRefresh(()=>retry(i=>i+1),err||partial?120000:600000);
  useEffect(() => {
    const ctrl=new AbortController();
    const to=addDays(today,45);
    const path=m==='IN'?'/api/v1/earnings/calendar':'/api/v1/earnings/calendar-us';
    void reviewGet(path+'?from='+today+'&to='+to,ctrl.signal,'no-cache',{timeoutMs:40000}).then(r=>r.ok?r.json():Promise.reject(Error())).then(j=>{
      const out = new Map<string, Due>(), num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      const add = (d: string, it: any) => {
        const t = String(it?.ticker || it?.symbol || '').trim().toUpperCase();
        if(t && /^\d{4}-\d{2}-\d{2}$/.test(d) && d>=today && d<=to && (!out.has(t)||out.get(t)!.d>d))
          out.set(t,{t,c:it.company||t,d,mc:m==='US'?num(it.market_cap_musd):num(it.market_cap_cr),est:num(it.eps_estimate),ly:num(it.eps_last_year)});
      };
      if (m === 'IN') {
        if(!j?.by_date||typeof j.by_date!=='object'||Array.isArray(j.by_date))throw Error();
        for (const [d,xs] of Object.entries<any>(j.by_date)) for (const it of xs||[]) add(d.slice(0,10),it);
      } else {
        if(!Array.isArray(j?.days))throw Error();
        for (const d of j.days) for (const it of d.expected || []) add(d.date,it);
      }
      if(ctrl.signal.aborted)return;
      setDue([...out.values()]);setErr(false);
      asOf(new Date().toISOString());
      setPartial(m==='US'?j.days.filter((d:{sources_failed?:string[]})=>d.sources_failed?.includes('nasdaq')).length:0);
    }).catch(()=>{if(!ctrl.signal.aborted)setErr(true)});
    return ()=>ctrl.abort();
  }, [m,today,attempt]);
  const by = useMemo(() => new Map(rows.map((r) => [r.t, r])), [rows]);
  const calendar = useMemo(() => (due || []).filter(d=>d.d>=today&&pass(d.t)&&(!by.get(d.t)||by.get(d.t)!.fd<d.d)).map((d) => {
    const b = by.get(d.t) || null, live = b ? ({ st: b.st ?? null, rs: b.rs ?? null, en: b.en ?? 'UNKNOWN' } as Live) : null, ck = setupChecks(b as any, live);
    return { ...d, c: b?.c || d.c, mc: b?.mc ?? d.mc, b, ck, ok: ck.filter((c) => c[1]).length };
  }).filter(d=>!q || (d.t+' '+d.c).toLowerCase().includes(q)).sort((a,b)=>a.d.localeCompare(b.d)||b.ok-a.ok||a.t.localeCompare(b.t)),[due,by,today,q,pass]);
  const sized=calendar.filter(d=>(!min||d.mc!=null&&d.mc>=min)&&(!max||d.mc!=null&&d.mc<max));
  const options=[
    {name:'All dates',rows:sized},
    {name:'Next 7 days',rows:sized.filter(d=>d.d<addDays(today,7))},
    {name:'Held',rows:sized.filter(d=>held?.has(d.t))},
    {name:'All four checks',rows:sized.filter(d=>d.ok===4)},
  ];
  const list=options.find(x=>x.name===group)!.rows;
  const unknown=calendar.filter(d=>d.mc==null).length;
  const failure=err&&<div role="alert">Calendar unavailable. {due?'Showing the last successful read. ':''}Retrying automatically. <button className="rb-b" onClick={()=>retry(i=>i+1)}>Retry calendar</button></div>;
  if(!due)return <div className="rb-card">{failure||'Reading the result dates…'}</div>;
  return <>
    <section className="rb-review" aria-label="Upcoming results">
     {failure}
     {partial>0&&<p role="alert">{partial} schedule dates unavailable. Retrying automatically.</p>}
     <b>{list.length?'Next on '+list[0].d+' · '+list.filter(d=>d.d===list[0].d).slice(0,4).map(d=>d.t).join(' · '):'No scheduled reports match this view'}</b>
     <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBlock:8}}>{options.map(x=><button type="button" className="rb-b" key={x.name} data-on={group===x.name?'1':'0'} aria-pressed={group===x.name} disabled={x.name==='Held'&&!held} onClick={()=>{pick(x.name);setN(80)}}>{x.name} · {x.name==='Held'&&!held?'—':x.rows.length}</button>)}</div>
     <small>Expected through {addDays(today,45)} · Checked {resultTime(checked,m)} · Dates can change. Four checks cover last grade, weekly trend, relative strength and price extension.</small>
     {!!(min||max)&&!!unknown&&<div>{unknown} with unknown size. Choose All sizes to include them.</div>}
    </section>
    <div className="rb-tbl">
      <div className="rb-up head rb-hd"><span>Company</span><span>Last grade</span><span>Last profit</span><span>First day then</span><span>{m === 'US' ? 'EPS expected (last year)' : 'Today'}</span><span>Checks</span></div>
      {list.length === 0 && <div style={{ padding: 16 }}>Check company size, search and EMA filters. Dates are shown only when published.</div>}
      {list.slice(0, n).map((d, i) => <div key={d.t}>
        {(i === 0 || list[i - 1].d !== d.d) && <div className="rb-sec"><b>{new Date(`${d.d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</b><span className="mut sm">{((k) => `${k} ${k === 1 ? 'company' : 'companies'}`)(list.filter((x) => x.d === d.d).length)}</span></div>}
        <div className="rb-up"><span className="rb-nm"><b><a href={`/stock-sheet?ticker=${encodeURIComponent(d.t)}&market=${m}`} style={{ color: 'inherit', textDecoration: 'none' }}>{d.c}</a>{held?.has(d.t)&&<small> · Held</small>}</b><span>{d.t}{d.mc ? ` · ${capText(d.mc, m)}` : ''}</span></span>
          <span>{d.b ? <span className="rb-gr" data-g={d.b.tier}>{d.b.tier[0] + d.b.tier.slice(1).toLowerCase()}</span> : <span className="mut">–</span>}</span>
          <span className={`num hd ${tone(d.b?.pg)}`}>{d.b ? growthText(d.b.pg ?? null, d.b.turn ?? null) : '–'}</span><span className={`num hd ${tone(d.b?.x)}`}>{signed(d.b?.x)}</span>
          <span className="num hd">{m === 'US' ? (d.est == null ? '–' : `$${d.est.toFixed(2)}${d.ly != null ? ` ($${d.ly.toFixed(2)})` : ''}`) : d.b ? PHASE[d.b.ph].label : '–'}</span>
          <span className="wide sm" title={d.ck.map((c) => `${c[0]}: ${c[1] == null ? 'not known' : c[1] ? 'yes' : 'no'}`).join('\n')}><span className="rb-ck">{d.ck.map((c) => <i key={c[0]} data-v={c[1] == null ? '' : c[1] ? '1' : '0'} />)}</span>{d.ck.every((c) => c[1] == null) ? 'no result yet' : `${d.ok} of 4`}{d.ok<4&&<span style={{display:'block'}}>{d.ck.filter(c=>c[1]==null).length||''}{d.ck.some(c=>c[1]==null)?' unknown':d.ck.find(c=>c[1]===false)?.[0]+' failed'}</span>}</span></div>
      </div>)}
      {list.length > n && <button className="rb-more" onClick={() => setN(n + 120)}>Show more ({list.length - n})</button>}
    </div>
  </>;
}

const KIND: Record<Change['k'], string> = { added: 'Joined', up: 'Up', down: 'Down', out: 'Left' };
function ChangeLog({data,onOpen,held,last}:{data:ListAnswer;onOpen:(t:string)=>void;held?:Set<string>;last:string|null}) {
  const [focus,pick]=useState('Latest per company'),[limit,more]=useState(60);
  const latest=latestChanges(data.log);
  const subsets=[
    {name:'Latest per company',events:latest},
    {name:'Since visit',events:latest.filter(e=>last&&Date.parse(e.at)>Date.parse(last)),unavailable:!last},
    {name:'Held',events:latest.filter(e=>held?.has(e.t)),unavailable:!held},
    {name:'Down or left',events:latest.filter(e=>e.k==='down'||e.k==='out')},
    {name:'Joined or up',events:latest.filter(e=>e.k==='added'||e.k==='up')},
    {name:'History',events:data.log},
  ];
  const current=subsets.find(s=>s.name===focus)!;
  const by=new Map(data.rows.map(r=>[r.t,r]));
  return <section aria-label="Grade changes">
    <strong>{latest.length} companies changed in the available log</strong> · {data.log.length} events in scope
    <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBlock:10}}>{subsets.map(s=><button className="rb-b" type="button" key={s.name} data-on={focus===s.name?'1':'0'} aria-pressed={focus===s.name} disabled={s.unavailable} onClick={()=>{pick(s.name);more(60)}}>{s.name} · {s.unavailable?'—':s.events.length}</button>)}</div>
    <div className="rb-tbl">
    {!current.events.length&&<div style={{padding:14}}>No recorded changes in this selection.</div>}
    {current.events.slice(0,limit).map((c,i)=>{
      const r=by.get(c.t);
      return <button key={c.at+c.t+c.k+i} disabled={!r} className="rb-up" style={{width:'100%',gridTemplateColumns:'64px minmax(0,1fr)',textAlign:'left'}} onClick={()=>onOpen(c.t)}>
       <b className={c.k==='added'||c.k==='up'?'up':'dn'}>{KIND[c.k]}</b>
       <span className="rb-nm"><b>{c.t} {held?.has(c.t)&&'· Held '} · {c.from||'New'} → {c.to||'Left'} · {dayText(marketDate(data.market,new Date(c.at)))}</b>
        <span style={{whiteSpace:'normal'}}>{c.why}</span>
        <span style={{whiteSpace:'normal'}}>{r?'Latest result · '+r.fd+' · '+r.pts+' pts · '+reviewLine(r):'Latest result unavailable'}</span>
       </span>
      </button>
    })}
    {limit<current.events.length&&<button className="rb-more" onClick={()=>more(n=>n+120)}>More events · {current.events.length-limit} remaining</button>}
    </div>
  </section>;
}

function Proof({m,rows,partial}:{m:BookMarket;rows:ListItem[];partial:boolean}) {
  const sample=resultSample(rows);
  const top=rows.filter(r=>isTop(r.tier));
  const strong=resultSample(top);
  const e = EVIDENCE[m], lo = e.rows[0], hi = e.rows[4];
  return <div className="rb-card">
    <section aria-label="Results against the index">
      <h3>Does it work?</h3>
      <p>Current season · All results after the EMA filter, before list preferences. Each comparison starts on the reaction close and ends at the latest price.</p>
      {partial&&<div role="alert">Partial or cached results. Counts may change.</div>}
      <div className="rb-review-groups">{[{name:'Blockbuster and Strong',s:strong},{name:'All grades',s:sample}].map(({name,s})=><div key={name} style={{padding:10,borderRadius:8,background:'var(--mc-bg-1)'}}>
        <strong>{name}</strong>
        <div style={{fontWeight:700,fontSize:18}}>{s.n?s.ahead+' / '+s.n+' ahead of the index':'Relative returns unavailable'}</div>
        <small>{s.median==null?'':('Median '+(s.median>0?'+':'')+(+s.median.toFixed(2))+' pp · ')}{s.unknown} unmeasured</small>
      </div>)}</div>
      <small>Holding periods vary. The two groups overlap. These are descriptive readings of the latest filings.</small>
    </section>
    <h3 style={{marginTop:16}}>Historical test · {e.from} to {e.to}</h3>
    <b>After 60 sessions, {hi.beat60}% in the highest group beat the index, versus {lo.beat60}% in the lowest group.</b>
    <details><summary style={{cursor:'pointer',paddingBlock:10}}>Compare follow-through, entry timing and limits</summary>
    <p>{m === 'IN'
      ? `Partly. We checked ${e.results.toLocaleString('en-US')} Indian results (${e.from} to ${e.to}) against what the shares did next. High growth alone did not help: it worked in one season and failed in the next. Three things sorted the later moves in every season: how the market took the result on the first day, how close the share was to its 52-week high, and the net profit margin. Follow-through is built from these three.`
      : `A little. We checked ${e.results.toLocaleString('en-US')} US results (${e.from} to ${e.to}) against what the shares did next. The first-day move did not help. Profit above the company's own habit, a wider operating margin and a wider gross margin did, in both halves of the period. Follow-through is built from these three. The effect is small.`}</p>
    <div style={{ overflowX: 'auto' }}><table className="rb-ev"><thead><tr><th>Follow-through</th><th className="wd">Results</th><th>After 20 sessions</th><th>Beat index</th><th>After 60 sessions</th><th>Beat index</th></tr></thead>
      <tbody>{e.rows.map((r) => <tr key={r.fifth}><td>{r.fifth}</td><td className="wd">{r.n20}</td><td className={tone(r.med20)}>{signed(r.med20)}</td><td>{r.beat20}%</td><td className={tone(r.med60)}>{signed(r.med60)}</td><td>{r.beat60}%</td></tr>)}</tbody></table></div>
    <p style={{ marginTop: 12 }}>The moves are the typical (middle) result against the index, bought at the close of the first session after the result, costs taken off. The best group beat the index {hi.beat60}% of the time after 60 sessions, the weakest {lo.beat60}%. So the score helps to leave weak ones out. It does not pick winners by itself.</p>
    <p className="mut">Points are result 25, follow-through 35, trend now 20, safety 20. These weights are our choice; only the follow-through part was tested. An unknown figure earns half its points. Limits: companies that have since left the exchange are missing{m === 'IN' ? ', India has only three seasons on record' : ''}, and part of the same history was used to choose the figures.</p>
    <h3 style={{ marginTop: 22 }}>When was the right moment to buy?</h3>
    <p>No moment won every time. We compared 11 ways to buy the same result. Buying on the first day was ahead after strong results{m === 'IN' ? ' in the first two seasons and behind in the latest one' : ' in 2022 to 2024 and not in 2025 to 2026'}. A pullback of one average daily range came in about 7 of 10 cases, mostly within three sessions, and was 3 to 5 points better when it came. The other 3 of 10 are the ones that ran.</p>
    <div style={{ overflowX: 'auto' }}><table className="rb-ev"><thead><tr><th>Points against the index</th><th className="wd">Cases</th><th>First day</th><th>Pullback</th><th className="wd">It came</th><th>New high</th><th className="wd">It came</th><th>Half and half</th></tr></thead>
      <tbody>{ENTRY_TEST[m].map((r) => <tr key={r.what + r.when}><td>{r.what}<div className="mut sm">{r.when}, after {r.days} sessions</div></td><td className="wd">{r.n.toLocaleString('en-US')}</td><td className={tone(r.first)}>{pts(r.first)}</td><td className={tone(r.pull)}>{pts(r.pull)}</td><td className="wd">{r.pullCame}%</td><td className={tone(r.high)}>{pts(r.high)}</td><td className="wd">{r.highCame}%</td><td className={r.half == null ? '' : tone(r.half)}>{r.half == null ? '–' : pts(r.half)}</td></tr>)}</tbody></table></div>
    <p className="mut" style={{ marginTop: 12 }}>Averages after costs. Good result = sales up 15% or more and profit up 25% or more, or a loss turned into a profit. Strong first day = 3 points or more ahead of the index. Money that waits stays in the index, also when the entry never comes. Half and half = half on the first day, half at the pullback.{m === 'IN' ? ' Raised guidance in India: only 25 cases, too few to test.' : ''}</p>
    </details>
  </div>;
}

// ── the board ──────────────────────────────────────────────────────────────────────────────────────
export default function ResultsBoard({ market: m, mode, cards: cardView, page }: { market: BookMarket; mode: Mode; /** the detailed card view with its own filters and tools; built only when opened */ cards?: () => ReactNode; /** a page of its own (adds the side margins) */ page?: boolean }) {
  const { data, err, busy, load } = useResults(m), last = useLastVisit(m), marks = useDecisionsMap(), mark = useMemo(() => cbMarkReader(marks, m), [marks, m]);
  const key = `mc:results:prefs:${m}:${mode}`, base: Prefs = useMemo(() => ({ min: SIZES[m][1], max: 0, sec: '', sort: 'pts', asc: false, top: true, crit: mode === 'conviction', ext: false }), [m, mode]);
  const [p, setP] = useState<Prefs>(base), [tab, setTab] = useState<Tab>('list'), [day, setDay] = useState<string | null>(null), [savedNew, saveNew] = useKept('mc:kept:results-resultsboard:onlyNew', false), [near, setNear] = useState(false), [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null), [n, setN] = useState(60), [filters, setFilters] = useState(false), [cards, setCards] = useState(false), [shut, setShut] = useState<Record<string, boolean>>({ EXT: true, FADE: true });
  const [previewNew,setOnlyNew]=useState<boolean|null>(null);
  const onlyNew=previewNew??savedNew;
  const [temporary,setTemporary]=useState(false);
  const [researchCards,setResearchCards]=useState(false);
  const [inspect,setInspect]=useState(false);
  const [requestedTicker,requestTicker]=useState('');
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      try { const s = JSON.parse(localStorage.getItem(key) || 'null'); if (s) setP({ ...base, ...s }); } catch { /* defaults */ }
      const u = new URLSearchParams(window.location.search), d = u.get('d') || u.get('date'), s = (u.get('ticker') || u.get('symbol') || u.get('q') || '').toUpperCase().replace(/^\w+:/, '');
      if (d && dayText(d)!=='Date unavailable') { setDay(d); setInspect(!s); }
      if (s) { setTemporary(true); setOnlyNew(false); requestTicker(s); wanted.current = s; setQ(s); setP((v) => ({ ...v, top: false, min: 0, max: 0, sec: '', crit: false, ext: true })); setOpen(s); }
      if (u.get('view')==='calls'){void openCalls().catch(()=>{});setCards(false);setTab('calls')}
      if (u.get('view')==='analytics'&&mode==='conviction')setTab('analytics');
      for(const sub of ['soon','log','proof'] as const)if(u.get('view')===sub)setTab(sub);
      if (u.get('view')==='research')setResearchCards(true);
      if (u.get('view') === 'cards') setCards(true);
    }, 0);
    return () => clearTimeout(t);
  }, [key, base, mode]);
  const save = (x: Partial<Prefs>) => setP((v) => { const w = { ...v, ...x }; try {
    const saved=temporary?{...base,...JSON.parse(localStorage.getItem(key)||'null'),...x}:w;
    localStorage.setItem(key,JSON.stringify(saved)); } catch { /* not kept */ } return w; });

  // Quick shortcuts never become saved sort, size or grade preferences.
  const preview=(patch:Partial<Prefs>)=>{
    setTemporary(true);
    setP(v=>({...v,...patch}));
  };
  const gate=useTrendGate(m,mode),pass=gate.pass;
  const rawRows=useMemo(()=>gate.stage.enabled ? (data?.rows||[]).filter(r=>gate.stage.pass(r.t)) : data?.rows||[],[data,gate.stage]);
  const all = useMemo(() => rawRows.filter(r=>pass(r.t)), [rawRows,pass]), ql = q.trim().toLowerCase(), lastDay = last?.slice(0, 10) || null;
  const trendSymbols=useMemo(()=>rawRows.map(r=>r.t),[rawRows]);
  const joined = useMemo(() => new Set((data?.log || []).filter((c) => (c.k === 'added' || c.k === 'up') && last && c.at > last).map((c) => c.t)), [data, last]);
  const isNew = useCallback((r: ListItem) => isTop(r.tier) && (joined.has(r.t) || (!!lastDay && r.fd > lastDay)), [joined, lastDay]);
  const inCalls=tab==='calls';
  // Start the actual filtered request while the reader chunk is mounting.
  // The reader joins this same in-flight promise, including on a tab revisit.
  const callsStarted=useRef('');
  useEffect(()=>{
    if(!inCalls||cards){callsStarted.current='';return}
    if(!data||document.hidden||callsStarted.current===m)return;
    const t=new URLSearchParams(location.search).get('ticker')?.trim().toUpperCase()||'';
    if(!t&&(!all.length||gate.stage.loading||gate.enabled&&!gate.data))return;
    callsStarted.current=m;
    const url=rankingURL(m,t,all);
    if(!cachedRank(data.v,url))void loadRank(m,data.v,url).catch(()=>{});
  },[inCalls,cards,m,data,all,gate.enabled,gate.data,gate.stage.loading]);
  const sized = useMemo(() => tab!=='list'?[]:all.filter((r) => (p.min ? (r.mc ?? 0) >= p.min : true) && (p.max ? (r.mc ?? 0) < p.max : true) && (!p.sec || r.sec === p.sec)), [all, p.min, p.max, p.sec,tab]);
  // Call Review includes every grade. Opening one named filing must not
  // silently discard it on return to the default high-grade list.
  const inspectingTicker=mode==='conviction'&&temporary&&!p.top&&!!ql&&requestedTicker.toLowerCase()===ql;
  const topOnly = mode === 'conviction'&&!inspectingTicker || p.top;
  const flat=mode==='opportunities', calm=flat && p.top && !p.ext && !day && !ql && !onlyNew;
  const [signal,setSignal]=useState('');
  const [dateQuery,searchDate]=useState('');
  function inspectGrades(enabled:boolean){
    searchDate(''); setInspect(enabled);setN(60);
  }
  const prior=useRef<{n:number;y:number}|null>(null);
  const chooseDay=(d:string|null)=>{
    if(!day && d)prior.current={n,y:window.scrollY};
    if(!d && prior.current){
      const snapshot=prior.current;
      setN(snapshot.n);
      requestAnimationFrame(()=>window.scrollTo(0,snapshot.y));
      prior.current=null;
    }else setN(60);
    const url=new URL(location.href);
    url.searchParams.delete('date');
    if(d){
      url.searchParams.set('d',d);
      for(const key of ['ticker','symbol','q'])url.searchParams.delete(key);
    }else url.searchParams.delete('d');
    history.replaceState(history.state,'',url);
    // The calendar covers all grades before size, sector and EMA filters.
    // Keep saved preferences for the return to the ordinary ranking.
    searchDate('');setInspect(!!d);setDay(d);
  };
  const [calendar,setCalendar]=useState(false);
  const [book,setBook]=useState<{market:BookMarket;tickers:Set<string>}>();
  useEffect(()=>{
    let seq=0;
    async function read(){
      const n=++seq;
      const x=await readBook(m).catch(()=>null);
      if(n===seq)setBook(x?.ok?{market:m,tickers:new Set(x.items.map(i=>i.t))}:undefined);
    }
    void read();
    window.addEventListener('mc:portfolio:updated',read);
    window.addEventListener('mc:vault:restored',read);
    return ()=>{seq++;window.removeEventListener('mc:portfolio:updated',read);window.removeEventListener('mc:vault:restored',read)};
  },[m]);
  const held=book?.market===m?book.tickers:undefined;
  const [changedOnly,setChangedOnly]=useState(false);
  const [revision,reload]=useState(0);
  useEffect(()=>{
    const refresh=()=>reload(n=>n+1);
    const changed=(e:StorageEvent)=>{if(!e.key||e.key.startsWith('mc:result-review:'))refresh()};
    window.addEventListener('storage',changed);
    window.addEventListener('mc:result-reviewed',refresh);
    return ()=>{window.removeEventListener('storage',changed);window.removeEventListener('mc:result-reviewed',refresh)};
  },[]);
  const changes=useMemo(()=>{
    const delta=new Map<string,string[]>(),done=new Set<string>();
    let failed=false;
    if(data&&!data.unread?.length&&!err)for(const r of sized){
      try{
        const prev=readReceipt(localStorage.getItem(receiptId(m,r.t)));
        if(prev&&Date.parse(prev.asOf)<=Date.parse(data.builtAt)){
          const diff=reviewChanges(prev,r);
          if(diff.length)delta.set(r.t,diff);else done.add(r.t);
        }
      }catch{failed=true}
    }
    return {delta,failed,done,revision};
  },[sized,revision,m,data,err]);
  const focusSignals:Record<string,(r:ListItem)=>boolean>=useMemo(()=>({
    ...signals,
    'Held':r=>!!held?.has(r.t),
    'Unreviewed or changed':r=>!changes.done.has(r.t),
    'Held with flags':r=>!!held?.has(r.t)&&!!conflicts(r).length,
  }),[held,changes]);
  const selection=useMemo(()=>{
    const filters={query:ql,top:topOnly,day,near,changed:changedOnly?changes.delta:undefined,crit:p.crit,calm,inspect,
      rejected:(t:string)=>mark(t).mark==='rejected',fresh:(r:ListItem)=>!onlyNew||isNew(r)};
    const find=dateQuery.trim().toLowerCase();
    // A filing can exist even when today's prices or EMA are unavailable.
    // The calendar and date review share their source. Keep all filters for
    // ranking, and tag excluded rows individually during explicit review.
    const candidates=inspect && tab==='list'
      ? find?rawRows.filter(r=>[r.t,r.c,r.sec].join(' ').toLowerCase().includes(find)):rawRows
      : inspectingTicker?sized.filter(r=>r.t.toLowerCase()===ql):sized;
    const available=selectResults(candidates,filters).out;
    const result=selectResults(candidates,{...filters,signal:focusSignals[signal]});
    const {out}=result;
    const val = (r: ListItem): number | string | null => (p.sort === 'om' ? marginGain(r) : p.sort === 'pg' ? (r.turn === 'profit' ? 900 : r.turn ? -900 : r.pg ?? null) : (r as any)[p.sort] ?? null);
    out.sort((a,b)=>{
      const x=val(a),y=val(b);
      if(x==null&&y!=null)return 1;
      if(x!=null&&y==null)return -1;
      if(x!=null&&y!=null&&x!==y)return (x<y?-1:1)*(p.asc?1:-1);
      return b.pts-a.pts||a.t.localeCompare(b.t);
    });
    return {...result,available};
  },[tab,rawRows,sized,ql,dateQuery,topOnly,inspectingTicker,day,near,p.crit,calm,inspect,mark,onlyNew,isNew,signal,p.sort,p.asc,changedOnly,changes,focusSignals]);
  const {available}=selection;
  // A date order must span all setups, including normally collapsed sections.
  const grouped = !flat && !inspect && !day && p.sort !== 'fd';
  const list=useMemo(()=>grouped ? ORDER.flatMap(ph=>selection.out.filter(r=>r.ph===ph)) : selection.out,[selection,grouped]);
  const reviewGroups=['Held with flags','Risk review','Support + relative strength','Unreviewed or changed'].map(label=>{
    const candidates=available.filter(r=>isTop(r.tier)&&focusSignals[label](r)&&mark(r.t).mark!=='rejected')
      .sort((a,b)=>Number(held?.has(b.t)??false)-Number(held?.has(a.t)??false)||b.pts-a.pts||a.t.localeCompare(b.t));
    return {label,candidates};
  });
  const heldTop=sized.filter(r=>(!day||r.fd===day)&&isTop(r.tier)&&held?.has(r.t));
  const heldCuts=heldTop.filter(r=>r.gd==='lowered');
  const hiddenRef=selection, late=selection.reasons['Extended or fading']||0;
  const screenFacts=useMemo(()=>{
    const universe=inspect?rawRows:sized;
    const eligible=day?universe.filter(r=>r.fd===day):universe;
    return {
      graded:eligible.length,qualified:eligible.filter(r=>isTop(r.tier)).length,
      incomplete:!!err||!!data?.unread?.length,cuts:list.filter(r=>r.gd==='lowered').map(r=>r.t),
      research:list.map(r=>({t:r.t,summary:r.tier+' · '+PHASE[r.ph].label+' · '+reviewLine(r),ready:isTop(r.tier)&&readyToReview(r)})),
      values:list.map(({t,pts,pg,sg,sx,om,cash,turn,fin})=>({t,pts,pg:turn?undefined:pg,sg,sx,om:fin?undefined:om,cash:fin?undefined:cash}))
    };
  },[sized,rawRows,inspect,day,list,err,data]);
  useAskScope(m,list,open&&list.some(r=>r.t===open)?open:undefined,tab==='list'&&!cards?{
    label:(flat?'Earnings Opportunities':'Conviction Beats')+' · '+(day||'All dates')+(gate.stage.enabled?' · Stage 2':'')+' · '+(inspect?'all grades · filters paused':[changedOnly?'changed since review':'',signal,ql,near?'near support':'',onlyNew?'new':'',p.sec,topOnly&&!inspect?'top grades':'',p.crit&&!inspect?'criteria':''].filter(Boolean).join(', ')),
    asOf:data?.builtAt, reasons:selection.reasons, facts:screenFacts
  }:null);
  useEffect(() => { if (!data || !wanted.current || gate.stage.loading || (gate.enabled&&!gate.data)) return; const t = wanted.current; wanted.current = null; setTimeout(() => document.getElementById(`rb-${t}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150); }, [data,gate.data,gate.enabled,gate.stage.loading]);
  const sectors = useMemo(() => [...new Set(all.map((r) => r.sec).filter(Boolean) as string[])].sort(), [all]);

  // Preview exactly the query a quick filter will open. The calendar retains
  // all eligible grades, including rejected names, for the broad denominator.
  const quick=useMemo(()=>{
    const filters={top:true,crit:false,rejected:(t:string)=>mark(t).mark==='rejected',fresh:()=>true};
    const grades=selectResults(sized,filters).out;
    return {grades,all:flat?selectResults(sized,{...filters,top:false,crit:p.crit}).out.length:0,
      picked:p.crit?grades.filter(r=>r.ok!=='fail'):grades};
  },[sized,mark,p.crit,flat]);
  const picked=quick.picked;
  const country = m === 'IN' ? 'India' : 'USA', title = flat ? `Earnings Opportunities, ${country}` : `Conviction Beats, ${country}`;
  const setOrder = (sort: Sort, asc: boolean) => { setN(60); save({ sort, asc }); };
  const onSort = (s: Sort) => setOrder(s, p.sort === s && !p.asc);
  // Keep the address on the screen the user is looking at, including
  // shortcuts from a grade change or the call reader to a specific result.
  function navigate(id:Tab,ticker='',research=false){
    setTab(id);
    const u=new URL(location.href);
    if(id==='list'&&!research)u.searchParams.delete('view');else u.searchParams.set('view',research?'research':id);
    for(const k of ['ticker','symbol','q'])u.searchParams.delete(k);
    if(ticker)u.searchParams.set('ticker',ticker);
    else if(requestedTicker){setQ('');requestTicker('');setOpen(null);wanted.current=null}
    history.replaceState(history.state,'',u);
  }
  const show = (t: string) => { setChangedOnly(false);setTemporary(true); wanted.current = null; setResearchCards(false);setSignal('');navigate('list',t); requestTicker(t); setQ(t); setP(v=>({...v,top:false,min:0,max:0,sec:'',crit:false,ext:true})); if(day)chooseDay(null);else inspectGrades(false); setOnlyNew(false); setNear(false); setOpen(t); };
  const copy = async () => { const s = list.map((r) => (m === 'IN' ? `${/^\d+$/.test(r.t) ? 'BSE' : 'NSE'}:${r.t.replace(/[&-]/g, '_')}` : r.t.replace('-', '.'))).join(','); try { await navigator.clipboard.writeText(s); toast.success(`${list.length} symbols copied for TradingView`); } catch { toast.error('Copying was blocked by the browser'); } };
  const csv = () => {
    const cell = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ['Points', 'Ticker', 'Company', 'Sector', m === 'IN' ? 'Market cap (Rs crore)' : 'Market cap ($M)', 'Result day', 'Season quarter', 'Issuer period', 'Period length', 'Grade', 'Sales growth %', 'Profit growth %', 'Turnaround', 'Operating margin %', 'Margin a year ago %', 'First day vs index (pp)', 'Since reaction close %', 'Since reaction vs index (pp)', 'Follow-through', 'Status', 'Price', 'P/E', 'Your criteria', 'Reaction date', 'Filing URL', 'Comparison source'];
    const body = list.map((r) => [r.pts, r.t, r.c, r.sec, r.mc, r.fd, r.q, r.issuerQuarter, r.cadence, r.tier, r.sg, r.pg, r.turn, r.om, r.omp, r.x, r.sn, r.sx, r.fs, PHASE[r.ph].label, r.px, r.pe, r.ok, r.rd, resultLinks(r.url), resultLinks(r.growthEvidence?.source)].map(cell).join(','));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`\ufeff${[head.join(','), ...body].join('\n')}`], { type: 'text/csv' })); a.download = `${mode}-${m}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5_000);
  };
  const dateMap=data?<SeasonMap stageOnly={gate.stage.enabled} market={m} builtAt={data.builtAt} stale={!!err} unread={data.unread} rows={rawRows} day={day} onDay={chooseDay} onAll={()=>{chooseDay(null);inspectGrades(true);setCalendar(true)}}/>:null;
  const scoped = new Set(sized);
  const dayRows=day?rawRows.filter(r=>r.fd===day):[];
  const outside=dayRows.filter(r=>!scoped.has(r));
  const coverage=day?displayCoverage(list):null;
  const rowsOf = (xs: ListItem[]) => xs.map((r) => { const k = mark(r.t).mark; return <div key={m+r.t}>
    {!flat&&!inspect&&signal&&<div className="sm" style={{padding:'6px 12px'}}><b>{r.t}{held?.has(r.t)?' · Held':''}</b> · {reviewLine(r)}</div>}
    {changes.delta.has(r.t)&&<div className="sm" style={{padding:'6px 12px'}}>Since review · {changes.delta.get(r.t)?.join(' · ')}</div>}
    {open===r.t&&data&&<ResultCheckpoint market={m} row={r} asOf={data.builtAt} stale={!!err||!!data.unread?.length}/>}
    <Row r={r} m={m} open={open === r.t} onOpen={() => setOpen(open === r.t ? null : r.t)} fresh={isNew(r)} mark={k === 'bought' ? 'bought' : k === 'watchlist' ? 'watching' : k==='rejected'?'rejected':null} />
    {open!==r.t&&(day||inspect||r.growthEvidence||r.sg==null||r.pg==null&&!r.turn)&&<ResultEvidence row={r} market={m}
      exclusion={inspect&&!scoped.has(r)?(!pass(r.t)?gate.state?.(r.t)==='below'?'At or below 200 EMA':gate.enabled&&!gate.data?'Checking 200 EMA':'200 EMA unavailable':'Outside size or sector filter'):undefined}/>}
  </div>; });
  const count = (x: number) => x.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US'), clear = () => { setChangedOnly(false);setSignal('');if(day)chooseDay(null);else inspectGrades(false); setOnlyNew(false); setNear(false); requestTicker(''); setQ(''); };

  // Opening one dated filing from Home is independent of the ranked list.
  // Never reuse a different quarter when the requested date is missing.
  const linked = flat && !inspect && day && requestedTicker && !list.some(r=>r.t===requestedTicker)
    ? rawRows.find(r=>r.t===requestedTicker && r.fd===day) : undefined;
  return <div className={`rb${page ? ' rb-page' : ''}`} data-testid="results-board"><style>{RESULTS_CSS}</style>
    <div className="rb-top"><div><h1>{title}</h1><div className="mut">{data ? <>{data.season ? `${data.season} season. ` : ''}Results book · last check {resultTime(data.builtAt,m)} · prices {resultTime(data.pricesAt,m)}</> : busy ? 'Reading the season…' : ''}{err && <span className="dn"> {err}{data ? ' Showing the last good list.' : ''} <button style={{ textDecoration: 'underline' }} onClick={() => void load()}>Try again</button></span>}</div></div>
      <div className="rb-act"><button className="rb-b" onClick={() => void copy()} disabled={!list.length||cards||tab!=='list'}>TradingView list</button><button className="rb-b" onClick={csv} disabled={!list.length||cards||tab!=='list'}>Download</button><button className="rb-b" aria-pressed={researchCards&&!cards&&tab==='list'} data-on={researchCards&&!cards&&tab==='list'?'1':'0'} onClick={()=>{const next=!researchCards||cards||tab!=='list';setResearchCards(next);setCards(false);navigate('list',tab==='list'?requestedTicker:'',next)}}>{researchCards&&!cards&&tab==='list'?'Back to rows':'Detailed cards'}</button>{cardView && <button className="rb-b" data-on={cards ? '1' : '0'} onClick={() => setCards(!cards)}>{cards ? 'Back to the list' : flat ? 'Day view and tools' : 'Bench tools'}</button>}</div></div>
    {cards && cardView ? cardView() : !data ? <div className="rb-card">{err ? 'The list is not available right now.' : 'Reading every result of the season…'}</div> : <>
      <div className="rb-tabs" role="tablist">{([['list', flat ? 'Results' : 'Conviction list'], ...(flat?[]:[['analytics','Transformation analytics']]), ['calls','Call review'], ['soon', 'Coming up'], ['log', 'What changed'], ['proof', 'Does it work?']] as Array<[Tab, string]>).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => {
        if(tab===id)return;
        navigate(id,'',id==='list'&&researchCards);
      }}>{label}</button>)}</div>
      {tab==='list' && linked && <section id={'rb-'+linked.t} aria-label="Linked earnings result" style={{scrollMarginTop:100}}>
        <h3>{[linked.t,resultPeriod(linked),linked.tier].filter(Boolean).join(' · ')}</h3>
        <p>Result {dayText(linked.fd,true)} · {pass(linked.t)?'Outside list filters':'Outside EMA filter'} · Your list filters are unchanged.</p>
        <Detail key={linked.t} m={m} item={linked} t={linked.t} onClose={()=>{requestTicker('');setOpen(null);clear()}}/>
      </section>}
      {!flat && m==='IN' && tab==='list' && <BridgeDesk rows={list} show={show} at={data.builtAt}/>}
      {!flat && tab==='list' && <FilingOrder rows={rawRows} list={list} market={m} prefs={p} saveOrder={setOrder} partial={screenFacts.incomplete} pass={pass}/>}
      {!flat&&tab==='list'&&<details className="rb-card" style={{padding:'9px 12px',marginBottom:8}}>
        <summary style={{cursor:'pointer'}}><strong>How ranking works</strong> · {grouped ? 'By setup, then ' : 'Across all setups · '}{SORTS.find(([id])=>id===p.sort)?.[1]} {p.asc?'↑':'↓'}</summary>
        <p>{grouped ? 'Each setup is ranked separately.' : day ? 'All setups on the selected date are shown together.' : 'Results are ordered by filing date across all setups.'} Equal readings favour higher Conviction scores, then ticker. Missing readings come last.</p>
        <div style={{display:'flex',gap:'8px 18px',flexWrap:'wrap'}}>{['Result 25','Follow-through 35','Trend 20','Safety 20'].map(x=><b key={x}>{x}</b>)}</div>
        <p>Grades supply a proxy when the result score is missing. Unknown risk and trend inputs earn half credit. Follow-through compares with past results. Call points are separate.</p>
      </details>}
      {<TrendControl gate={gate} symbols={trendSymbols}/>}
      {flat && tab==='list' && <EarningsLens rows={list} market={m} partial={screenFacts.incomplete}/>}
      {tab==='list'&&<details open={flat} style={{marginBottom:8}}><summary style={{cursor:'pointer',display:flat?'none':undefined}}>Season totals and quick filters</summary><div className="rb-kpi">
        <SeasonStat label={flat?'results in the list':'beats with flags'} v={count(flat?quick.all:quick.grades.filter(r=>conflicts(r).length).length)} on={flat && !p.top && !day && !onlyNew && !near} go={()=>{ clear(); setTab('list'); if (flat) preview({ top: false, sort: 'fd', asc: false }); else {setSignal('Risk review');preview({crit:false})} }} />
        <SeasonStat label={'blockbuster or strong'} v={count(quick.grades.length)} on={topOnly && !day && !onlyNew && !near} go={()=>{ clear(); setTab('list'); preview({top:true,crit:false,ext:true,sort:'pts',asc:false}); }} />
        <SeasonStat label={'near support today'} v={picked.filter((r) => r.ph === 'READY').length} on={near} go={()=>{ clear(); setTab('list'); setNear(!near); preview({ top: true }); }} />
        <SeasonStat label={'new since your last visit'} v={last ? picked.filter(isNew).length : '–'} on={onlyNew} go={()=>{ clear(); setTab('list'); setOnlyNew(null);saveNew(!onlyNew); }} />
        <SeasonStat label={'beat the index since'} v={!picked.some(r=>r.sx!=null)?'–':`${Math.round((100 * picked.filter((r) => (r.sx ?? 0) > 0).length) / Math.max(1, picked.filter((r) => r.sx != null).length))}%`} on={false} go={()=>navigate('proof')} />
      </div></details>}
      {tab === 'list' && <>
        {temporary&&<button className="rb-b" style={{marginBottom:8}} onClick={()=>{
          try{
            const saved=JSON.parse(localStorage.getItem(key)||'null');
            setTemporary(false);setP({...base,...saved});clear();setOnlyNew(null);setOpen(null);setN(60);
          }catch{toast.error('Could not restore saved filters.')}
        }}>Restore saved filters</button>}
        {!flat&&!inspect&&!ql&&<section aria-label="Companies to review" className="rb-review">
         <div><strong>Where to look first</strong> · {screenFacts.qualified} top grades · {list.length} in list
          {held?' · '+heldTop.length+' held before list filters':' · Holdings unavailable'}
          {heldCuts.map(r=><a key={r.t} style={{marginLeft:8}} href={(m==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=calls&ticker='+encodeURIComponent(r.t)}>{r.t} · guidance cut ↗</a>)}
         </div>
         {screenFacts.incomplete&&<b>Partial or cached results. Refresh before relying on counts.</b>}
         <div className="rb-review-groups">{reviewGroups.map(({label,candidates})=>{
           const unavailable=label==='Held with flags'&&!held||label==='Unreviewed or changed'&&(screenFacts.incomplete||changes.failed);
           return <button key={label} className="rb-b" data-on={signal===label?'1':'0'} aria-pressed={signal===label} disabled={signal!==label&&(unavailable||!candidates.length)} onClick={()=>{setSignal(signal===label?'':label);setN(60)}}>
            <b>{unavailable?'—':candidates.length} · {label}</b>
            <span className="sm">{unavailable?'Unavailable':candidates.slice(0,3).map(r=>r.t).join(' · ')||'None in filters'}</span>
            {!!candidates.length&&!unavailable&&<span className="sm">{label.includes('flags')||label==='Risk review'?conflicts(candidates[0]).join(' · '):reviewLine(candidates[0])}</span>}
           </button>
         })}</div>
         <details><summary style={{cursor:'pointer'}}>How to use these groups</summary><small>Groups overlap. Held names first, then points. Figures describe the first name. Support requires a preset pass, positive relative return, no listed conflict and CFO/PAT ≥0.8× for non-lenders.</small></details>
        </section>}
        {!flat&&!day&&<button className="rb-b" style={{marginBottom:8,marginRight:6}} aria-expanded={calendar} onClick={()=>setCalendar(v=>!v)}>{calendar?'Hide results by day':'Results by day'}</button>}
        {(flat||calendar||!!day)&&dateMap}
        {!day&&(flat||calendar||inspect)&&<div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',marginBottom:10}}>
          <button type="button" className="rb-b" aria-pressed={inspect} onClick={()=>inspectGrades(!inspect)}>{inspect?'Apply list filters':'Show every grade across all dates'}</button>
          {inspect&&<span>All dates · {list.length} visible · list filters paused{gate.stage.enabled?' · Stage 2 only':''}</span>}
        </div>}
        {day&&<div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:10}}>
          <b>{dayText(day,true)} · {list.length} of {dayRows.length} visible</b>
          {!inspect&&outside.length>0&&<span>{outside.length} outside EMA, size or sector filters</span>}
          {inspect&&<span>All grades · EMA and list filters paused{gate.stage.enabled?' · Stage 2 only':''}{dateQuery.trim()?' · search active':''}</span>}
          {screenFacts.cuts.length>0&&<details><summary>Guidance cuts · {screenFacts.cuts.length} visible</summary>
            {screenFacts.cuts.map(t=><a className="rb-b" key={t} href={(m==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=calls&ticker='+encodeURIComponent(t)}>{t} · check call ↗</a>)}
          </details>}
          {!inspect&&Object.entries(selection.reasons).map(([k,v])=><span key={k}>{k} · {v} hidden</span>)}
          <button className="rb-b" aria-pressed={inspect} onClick={()=>inspectGrades(!inspect)}>{inspect?'Apply list filters':'Show all grades for this date'}</button>
          <button className="rb-b" onClick={()=>chooseDay(null)}>Clear date</button>
          {flat&&<a className="rb-b" href={(m==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'d='+day}>Conviction Beats ↗</a>}
        </div>}
        {coverage&&list.length>0&&<div className="rb-coverage" aria-label="Visible result coverage">
          <strong>Visible companies</strong>
          <span>Sales and profit comparisons <b>{coverage.complete}/{list.length}</b></span>
          <span>PAT history <b>{coverage.profitSeries}/{list.length}</b></span>
          <span>First vs index <b>{coverage.reaction}/{list.length}</b></span>
          <span>Since close <b>{coverage.since}/{list.length}</b></span>
          <small>First vs index is the reaction move minus the benchmark in percentage points. Since close is the stock return from that close. Unavailable figures are marked n/a.</small>
        </div>}
        {list.length>0&&<button className="rb-b" onClick={()=>openChartList(m,list.map(r=>r.t),list.find(r=>r.t===open)?.t||list[0].t,title)}>Chart list ({list.length}) ↗</button>}
      </>}

      {(tab === 'list' || tab === 'soon') && <div className="rb-fil" data-open={filters ? '1' : '0'}>
        <input type="search" value={inspect&&tab==='list'?dateQuery:q} onChange={(e) => { if(tab==='list'&&inspect){searchDate(e.target.value);setN(60);return;} requestTicker(''); setQ(e.target.value); setN(60); }} placeholder="Company, ticker or sector" aria-label="Search" />
        <button className="rb-b rb-fb" data-on={filters ? '1' : '0'} onClick={() => setFilters(!filters)}>Filters</button>
        <select className="opt" value={`${p.min}|${p.max}`} onChange={(e) => { const [a, b] = e.target.value.split('|').map(Number); save({ min: a, max: b }); }} aria-label="Company size" disabled={inspect&&tab==='list'}>
          {SIZES[m].map((s) => <option key={s} value={`${s}|0`}>{s ? `Above ${capText(s, m)}` : 'All sizes'}</option>)}<option value={`${SIZES[m][1]}|${LARGE[m]}`}>Small and mid only</option>
        </select>
        {tab === 'list' && <>
          <select className="opt" value={p.sec} onChange={(e) => save({ sec: e.target.value })} aria-label="Sector" disabled={inspect} style={{ maxWidth: 220 }}><option value="">All sectors</option>{sectors.map((s) => <option key={s}>{s}</option>)}</select>
          <select className="opt" value={p.sort} onChange={(e) => setOrder(e.target.value as Sort, false)} aria-label="Sort by">{SORTS.map(([s, l]) => <option key={s} value={s}>{s==='fd' ? (p.sort==='fd'&&p.asc?'Oldest result':'Newest result') : l}</option>)}</select>
          {flat && !inspect && <button className="rb-b opt" data-on={p.top ? '1' : '0'} aria-pressed={p.top} onClick={() => save({ top: !p.top })}>Top grades only</button>}
          <button disabled={inspect} className="rb-b opt" data-on={!inspect&&p.crit ? '1' : '0'} aria-pressed={!inspect&&p.crit} onClick={() => save({ crit: !p.crit })} title="Your Quality Preset: sales +20%, EPS +25%, margin not falling, cash at least half of profit, debt at most 0.5× equity, Rule of 40 at least 20, easy to trade">My criteria</button>
          {(day || onlyNew || near || q) && <button className="rb-b" onClick={day?()=>chooseDay(null):()=>{clear();if(onlyNew){saveNew(false);setOnlyNew(null)}}}>Clear {day ? dayText(day) : onlyNew ? '"new"' : near ? '"near support"' : 'search'}</button>}
        </>}
      </div>}
      {tab === 'list' && <>
        <div role="group" aria-label="Signals in current results" style={{display:inspect?'none':'flex',gap:6,flexWrap:'wrap',marginBottom:10}}>
          <button type="button" className="rb-b" aria-pressed={changedOnly} data-on={changedOnly?'1':'0'} disabled={!changedOnly&&(!!err||!!data.unread?.length)} onClick={()=>setChangedOnly(!changedOnly)}>Changed since review · {changes.delta.size}</button>
          {changes.failed&&<span>Some review records were unavailable.</span>}
          {Object.entries(focusSignals).filter(([label])=>flat?label in signals:label==='Held'&&!!held||label in signals&&!reviewGroups.some(g=>g.label===label)).map(([label,match])=><button type="button" className="rb-b" key={label} aria-pressed={signal===label} data-on={signal===label?'1':'0'} onClick={()=>{setSignal(signal===label?'':label);setN(60)}}>{label} · {available.filter(match).length}</button>)}
          {signal&&<button className="rb-b" onClick={()=>setSignal('')}>Clear signal · {signal}</button>}
          {flat&&<a className="rb-b" href={m==='IN'?'/watchlists?tab=conviction&view=analytics':'/us-conviction-beats?view=analytics'}>Transformation analytics ↗</a>}
        </div>
        <p className="mut sm" style={{ margin: '0 0 8px' }}>{count(list.length)} {list.length === 1 ? 'company' : 'companies'}{hiddenRef.crit ? <>. {hiddenRef.crit} do not meet your criteria. <button style={{ color: 'var(--mc-info)' }} onClick={() => save({ crit: false })}>Show them too</button></> : ''}{hiddenRef.rej ? `. ${hiddenRef.rej} you rejected are hidden` : ''}{late > 0 ? <>. {late} extended or fading ones are left out. <button style={{ color: 'var(--mc-info)' }} onClick={() => save({ ext: true })}>Show them</button></> : flat && !inspect && p.ext && p.top ? <>. <button style={{ color: 'var(--mc-info)' }} onClick={() => save({ ext: false })}>Leave out extended and fading ones</button></> : null}</p>
        {researchCards&&!inspect&&list.length?<Transformations refreshBook={load} key={'research'+m} version={data.v} lastDay={lastDay} market={m} rows={list} gate={gate} isNew={isNew} cardsOnly full={(r,close)=><Detail key={r.t} item={r} m={m} t={r.t} onClose={close}/>}/>:<div className="rb-tbl"><Head sort={p.sort} asc={p.asc} onSort={onSort} />
          {!linked && inspect && dateQuery && !list.length && <div role="status">No matches for this search. <button className="rb-b" onClick={()=>searchDate('')}>Clear search</button></div>}
          {!linked && !(inspect&&dateQuery) && list.length===0 && day && <div role="status" style={{padding:14}}>
            {rawRows.some(r=>r.fd===day)?<>Your list filters hide the results for this date. <button className="rb-b" onClick={()=>inspectGrades(true)}>See the companies</button></>:'No graded results for this date in the current season.'}
          </div>}
          {!linked && !(inspect&&dateQuery) && !day && list.length === 0 && <div style={{ padding: 16 }}>{!all.length&&rawRows.length?'No verified matches. Check the EMA filter above.':all.length ? <>Nothing matches these filters. <button style={{ color: 'var(--mc-info)' }} onClick={() => { clear(); save(base); }}>Reset them</button></> : 'No graded results yet.'}</div>}
          {!grouped ? <>{rowsOf(list.slice(0, n))}{list.length > n && <button className="rb-more" onClick={() => setN(n + 100)}>Show more ({count(list.length - n)})</button>}</>
            : ORDER.map((ph) => { const xs = list.filter((r) => r.ph === ph); if (!xs.length) return null; const off = !!shut[ph] && !ql && !day && !signal; const lim = shut[`${ph}+`] ? xs.length : 25;
              return <div key={ph}><button className="rb-sec" aria-expanded={!off} onClick={() => setShut({ ...shut, [ph]: !shut[ph] })}><span className="rb-ph" data-p={ph}><b>{PHASE[ph].label}</b></span><b className="num">{xs.length}</b><span className="mut sm">{PHASE[ph].note}</span><span className="sm" style={{ marginLeft: 'auto', color: 'var(--mc-info)' }}>{off ? 'Show' : 'Hide'}</span></button>
                {!off && rowsOf(xs.slice(0, lim))}{!off && xs.length > lim && <button className="rb-more" onClick={() => setShut({ ...shut, [`${ph}+`]: true })}>Show all {xs.length}</button>}</div>; })}
        </div>}</>}
      {tab==='calls'&&<CallReview key={m} market={m} rows={all} version={data.v} show={show} isNew={isNew} holdings={held??null} trendReady={!gate.stage.loading&&(!gate.enabled||!!gate.data)} refreshBook={load}/>}
      {tab==='analytics'&&!flat&&<Transformations refreshBook={load} key={m} version={data.v} lastDay={lastDay} rows={all} market={m} gate={gate} isNew={isNew} full={(r,close)=><Detail key={r.t} item={r} m={m} t={r.t} onClose={close}/>}/>}
      {tab === 'soon' && <ComingUp key={m} pass={gate.pass} held={held} m={m} rows={all} min={p.min} max={p.max} q={ql} />}
      {tab === 'log' && <ChangeLog held={held} last={last} data={{...data,log:data.log.filter(c=>pass(c.t))}} onOpen={show} />}
      {tab === 'proof' && <Proof m={m} rows={all} partial={!!data.unread?.length||!!err} />}
    </>}
  </div>;
}

'use client';
import {AdrBadge} from '@/components/AdrBadge';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { R } from './gu-tokens';
import { GuidanceCoverage } from './GuidanceCoverage';
import { IssuerAudit } from './IssuerAudit';
import { GbFilings } from './GbFilings';
import { GuBoardDetail } from './GuBoardDetail';
import { GuBoardStudy } from './GuBoardStudy';
import {
  boardCoverage, companyCount, checkText, recordKey, hasEvidence, sourceLink, targetText, scoreGap, boardCsv, boardQuery, boardSummary, COLUMNS, columns, currentRaise, defaults, eurM, eurText,
  filterRows, GB_DEFAULT, keyOf, KIND_WORD, KINDS, matchesKind, parseBoard, SCREENS, sortBoard,
  RATE_FLOORS, SCORE_FLOORS, rateKeys, rateLabel, rateMatch, growthLabel, startView, amountRevision, upgradeScore, type BoardView, type Column, type GbFilter, type Screen,
} from '@/lib/guidance-board/view';
import { refreshState } from '@/lib/guidance-board/refresh';
import { displayGrowth } from '@/lib/guidance-board/growth-display';
import { isNum } from '@/lib/guidance-board/normalise';
import { scoreCells, SCORE_CSV, type ScoreMap } from '@/lib/guidance-board/scores';
import { DecisionText, Num, PeerText } from './BoardScores';
import {useGuidanceLevels} from './GuidanceLevels';
import {LevelMatch} from '@/components/SnapshotTrendFilter';
import { useBoard } from './use-board';
import { GuForensicChip, useGuForensic } from './GuForensic';
import type { GbKind, GbPayload, GbRow } from '@/lib/guidance-board/types';
import { saveFile } from '@/components/rotation/bits';
import { CHART_WATCHLISTS_KEY, itemKey, sanitizeStore } from '@/lib/chart-watchlist';
import { parseListSymbol } from '@/lib/instrument-id';
import styles from './GuBoard.module.css';

export const sgn = (v:number|null|undefined,u='%',dp=1) => !isNum(v)?'—':(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(dp)+u;
export const tone = (v:number|null|undefined) => !isNum(v)?R.faint:v>0?R.green:v<0?R.red:R.dim;
export const day = (d:string) => new Date(d.slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{ day:'numeric', month:'short', timeZone:'UTC' });
const KIND_TONE:Record<GbKind,string>={RAISE:R.green,CUT:R.red,MIXED:R.amber,REAFFIRM:R.grey,INITIATE:R.violet,CONTEXT:R.grey,UNSURE:R.amber};
export const BEAT = { MORE: ['More than the beat', R.green], NO_BEAT: ['Raised without a beat', R.green], SAME: ['Beat passed on', R.dim], LESS: ['Less than the beat', R.amber] } as const;
const SEEN='mc:gu-board-seen:v1', SAVED='mc:gu-board-screens:v1', COLS='mc:gu-board-columns:v1', PAGE=40;
const tips:Partial<Record<Column,string>>={
  company:'Ticker and exchange market. Open a row for supporting disclosures.',
  required:'Remaining sales growth needed versus the corresponding period last year, at the guidance midpoint.',
  streak:'Consecutive increases to this same target.',eps:'Most recent reported quarterly EPS growth.',
  since:'Return from the announcement session close to the latest close.',
  warnings:'Flags for further research, including gaps in evidence.',
  before:'Prior target for the same period and measure. Sorted within each measure, currency and unit.',
  after:'New target. Ranges are preserved. Sorted within each measure, currency and unit.',
  revision:'Amount midpoint change vs prior guidance, in %. Rates are shown and sorted separately in percentage points.',
  growth:'Annual target is the issuer’s full-year growth outlook. Stated YoY comes from the disclosure. Calculated YoY uses prior-year actuals. CC means constant currency. ≈ means approximate. Ranges sort by midpoint.',
  margin:'Margin change in basis points. One percentage point equals 100 bps.',
  delivery:'Historical delivery score and number of matched outcomes. Open the company for each promise.',
  reaction:'Share price return over the two sessions around the announcement.',
  pe:'Current trailing price / earnings multiple.',
  score:'Guidance Upgrade Score out of 100. Open the company for the evidence and weighting.',
  date:'Guidance announcement date.',
  overall:'Company score from Focus. Independent of the guidance revision.',
  peer:'Relative valuation vs comparable companies. Sort descending for the biggest discounts.',
};
const screenTips:Record<Screen,string>={
  declined:'Latest close below the pre-announcement close.',
  overlooked:'Revenue target raised over 10%, latest price up less than 5% or down versus the pre-announcement close.',
  cashBacked:'Operating cash flow at least equal to net profit in the latest available year.',
  dual:'Upgrades to both revenue and margin.', streak:'At least two consecutive upgrades.',
  trusted:'Delivery score of at least 75 with four or more distinct matched periods.',
  limited:'Within ±3% in two sessions and ±5% since the pre-announcement close. Requires current prices.',
  afterCut:'An upgrade following a previous downgrade.', momentum:'EPS growth is higher than sales growth, and both are positive year over year.',
  reasonable:'Positive trailing P/E at or below the median of at least five industry or sector peers.',
};
type Saved={name:string;query:string};
function localList():Saved[]{
  try {
    const v=JSON.parse(localStorage.getItem(SAVED)||'[]');
    return Array.isArray(v)?v.filter(x=>typeof x?.name==='string'&&typeof x.query==='string'):[];
  } catch{return [];}
}
function watchKeys(){
  const watched=new Set<string>();
  try {
    const site=JSON.parse(localStorage.getItem('mc_watchlist_tickers')||'[]');
    if(Array.isArray(site))for(const raw of site){
      if(typeof raw!=='string') continue;
      const x=parseListSymbol(raw);
      watched.add(itemKey({...x,m:x.m??'IN'}));
    }
  } catch { /* The chart watchlists are independent. */ }
  try {
    const raw=localStorage.getItem(CHART_WATCHLISTS_KEY);
    if(raw)for(const l of sanitizeStore(JSON.parse(raw)).lists){
      for(const s of l.sections)if(!s.book)for(const it of s.items)watched.add(itemKey(it));
    }
  } catch { /* Browser storage is optional. */ }
  return watched;
}
function initialView(){
  const p=new URLSearchParams(location.search);
  if(p.get('gb')==='1')return parseBoard(p);
  try{
    const cols=localStorage.getItem(COLS); if(cols)p.set('cols',cols);
  }catch{ /* URL and defaults remain usable. */ }
  // Old company deep links start in all guidance. Typing in the board's
  // search box instead always preserves every active filter.
  if(p.get('q'))p.set('kind','ALL');
  return parseBoard(p);
}
function ScoreCell({r}:{r:GbRow}){
  const n=upgradeScore(r),a=r.research;
  if(!a||!currentRaise(r))return <>—</>;
  return <div title={a.known+' of 100 points have evidence'}>
    {isNum(n)?<><b className={styles.score}>{n}</b><span className={styles.muted}> of 100</span>
      <small>{a.confidence} confidence · {a.known}% covered</small></>:<><b>Needs evidence</b><small>{a.known}% covered</small></>}
  </div>;
}
function valueCell(col:Column,r:GbRow,scores:ScoreMap){
  const a=r.research,c=r.ch[r.head],b=currentRaise(r)?scores.get(keyOf(r)):null;
  switch(col){
    case 'required':return sgn(r.delivery?.hurdles?.[r.id]?.requiredGrowth);
    case 'streak':return a?.streak||'—';
    case 'eps':return sgn(a?.eps);
    case 'since':return sgn(a?.stalePrice?null:r.px?.returnSince);
    case 'warnings':return <span title={a?.risks?.join(' · ')}>{a?.risks?.length??'—'}</span>;
    case 'before':return c?.b?<>{targetText(c,true)}{c.priorSource?.d&&<small>Prior · {c.priorSource.d}</small>}</>:'—';
    case 'after':return r.k==='CONTEXT'?<div className={styles.metric}>{r.why}</div>:c?<b>{targetText(c)}</b>:<div className={styles.metric}>{r.also[0]??'—'}</div>;
    case 'revision':{
      const n=c?.pct?r.k==='UNSURE'?null:c.d:amountRevision(r);
      return <><b style={{color:tone(n)}}>{sgn(n,c?.pct?' pp':'%',2)}</b>
        {(a?.streak??0)>1&&<small>{a?.streak} in a row</small>}</>;
    }
    case 'growth':{
      const label=growthLabel(r);
      const scenario=currentRaise(r)?r.delivery?.scenarios?.[r.id]:null;
      return <>{label?<span title={tips.growth}>{displayGrowth(r)}<small>{label}</small></span>:'—'}
        {scenario&&scenario.remaining>0&&<small style={{whiteSpace:'normal'}} title={scenario.assumption}>
          {scenario.quarters===2?'H2':scenario.quarters===3?'Q4':'Q2–Q4'} needs {sgn(scenario.requiredGrowth,'% ',1)}YoY · scenario
        </small>}</>;
    }
    case 'margin':return <span style={{color:tone(a?.marginBps)}}>{sgn(a?.marginBps,' bp',0)}</span>;
    case 'delivery':return r.delivery?.n?<><b>{r.delivery.score??'—'}</b><small>n = {r.delivery.n}</small></>:'—';
    case 'reaction':return <><span style={{color:tone(a?.reaction)}}>{sgn(a?.reaction)}</span>
      {a?.limited?<small style={{color:R.cyan}}>Limited</small>:r.px?.sinceA!=null?<small title="Since reaction, adjusted for index">{sgn(r.px.sinceA)} adj.</small>:null}</>;
    case 'pe':return isNum(a?.pe)?a.pe.toFixed(1)+'×':'—';
    case 'score':return <ScoreCell r={r}/>;
    case 'date':return <time dateTime={r.d}>{day(r.d)}<small>{r.d.slice(0,4)}</small></time>;
    case 'sector':return r.sec??'—';
    case 'overall':return <Num v={b?.overall?.score}/>;
    case 'sky':return <Num v={b?.sky.score} title={b?.sky.summary}/>;
    case 'mb':return <Num v={b?.mb.score} good={60} mid={45}/>;
    case 'opp':return <Num v={b?.opp.score}/>;
    case 'peer':return b?<PeerText b={b}/>:'—';
    case 'decision':return b?<DecisionText b={b}/>:'—';
    default:return null;
  }
}
function Drawer({r,rows,all,onPick,close,scores,fx}:{r:GbRow;rows:GbRow[];all:GbRow[];onPick:(id:string)=>void;close:()=>void;scores:ScoreMap;fx:GbPayload['fx']}){
  const modal=useRef<HTMLDialogElement>(null);
  const i=rows.findIndex(x=>recordKey(x)===recordKey(r));
  useEffect(()=>{
    const d=modal.current!;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    d.showModal();
    return ()=>{d.close();document.body.style.overflow=previous;};
  },[]);
  useEffect(()=>{modal.current?.scrollTo(0,0);},[r]);
  return <dialog ref={modal} className={styles.dialog} aria-label={'Guidance research for '+r.t} onCancel={close}
    onClick={e=>{if(e.target===e.currentTarget&&e.clientX<e.currentTarget.getBoundingClientRect().left)close();}}>
    <div className={styles.dialogTitle}>
      <strong>{r.t} · {r.m} · {KIND_WORD[r.k]} · {r.d}</strong>
      {i>=0&&<><span className={styles.muted}>{i+1} of {rows.length}</span>
        <button type="button" disabled={i===0} onClick={()=>onPick(recordKey(rows[i-1]))}>Previous</button>
        <button type="button" disabled={i+1===rows.length} onClick={()=>onPick(recordKey(rows[i+1]))}>Next</button></>}
      <button type="button" onClick={close}>Close ✕</button>
    </div>
    <GuBoardDetail key={recordKey(r)} b={currentRaise(r)?scores.get(keyOf(r))??null:null} r={r} all={all} fx={fx} onPick={id=>{const target=all.find(x=>x.m===r.m&&x.id===id);if(target)onPick(recordKey(target));}}/>
  </dialog>;
}

export function GuBoard({held,scores,state,onAllSizes}:{held:string[];scores:ScoreMap;state:{reading:boolean;failed:boolean};onAllSizes:(on:boolean)=>void}){
  const {packs,rows:all,err,busy,read,checkedAt}=useBoard();
  const [baseView,setView]=useState(startView);
  const levels=useGuidanceLevels();
  const view=useMemo(()=>({...baseView,f:{...baseView.f,levels:levels.priceActive,stage2:levels.stageActive}}),[baseView,levels.priceActive,levels.stageActive]);
  const {f,by,asc,visible}=view;

  const [cur,setCur]=useState(-1), [page,setPage]=useState(0), [open,setOpen]=useState<string|null>(null);
  const [previousLevel,setPreviousLevel]=useState(levels.filterKey);
  if(previousLevel!==levels.filterKey){setPreviousLevel(levels.filterKey);setPage(0);setCur(-1);setOpen(null);}
  const [seenAt,setSeenAt]=useState<string|null>(null), [watch,setWatch]=useState(new Set<string>());
  const [saved,setSaved]=useState<Saved[]>([]), [name,setName]=useState(''), [panel,setPanel]=useState<'screens'|'columns'|null>(null);
  const [expanded,expand]=useState(false);
  const [notice,setNotice]=useState(''),[fallback,setFallback]=useState('');
  const scroller=useRef<HTMLDivElement>(null);
  const fx=packs[0]?.fx??{eurUsd:null,usdInr:null};
  const heldSet=useMemo(()=>new Set(held),[held]);
  const now=packs.filter(p=>f.market==='ALL'||p.market===f.market).reduce((d,p)=>p.builtAt>d?p.builtAt:d,'')||new Date(0).toISOString();
  const forensic=useGuForensic(useMemo(()=>all.map(r=>({market:r.m,ticker:r.t})),[all]));
  const danger=useCallback((r:GbRow)=>forensic(r.m,r.t)?.band==='DANGER',[forensic]);
  useEffect(()=>{
    function refresh(){setWatch(watchKeys());}
    function storage(e:StorageEvent){if(!e.key||e.key===CHART_WATCHLISTS_KEY||e.key==='mc_watchlist_tickers')refresh();}
    const init=window.setTimeout(()=>{
      setView(initialView());setSaved(localList());refresh();
      try{setSeenAt(localStorage.getItem(SEEN));}catch{ /* Private session. */ }
    },0);
    window.addEventListener('storage',storage);
    window.addEventListener('mc:watchlist:updated',refresh);
    window.addEventListener('mc:vault:restored',refresh);
    return ()=>{
      clearTimeout(init);
      window.removeEventListener('storage',storage);
      window.removeEventListener('mc:watchlist:updated',refresh);
      window.removeEventListener('mc:vault:restored',refresh);
    };
  },[]);
  useEffect(()=>{
    if(!all.length)return;
    const t=setTimeout(()=>{if(!document.hidden)try{localStorage.setItem(SEEN,now);}catch{ /* Optional. */ }},20000);
    return ()=>clearTimeout(t);
  },[now,all.length]);
  useEffect(()=>{onAllSizes(f.cap==='ALL');},[f.cap,onAllSizes]);

  const set=(v:BoardView)=>{
    const enabled=v.f.levels??levels.priceActive;
    const weekly=v.f.stage2??levels.stageActive;
    v={...v,f:{...v.f,levels:enabled,stage2:weekly}};
    if(weekly!==levels.stageActive)levels.setStage(weekly);
    if(enabled!==levels.priceActive)levels.setEnabled(enabled);
    setView(v);setPage(0);setCur(-1);setNotice('');setFallback('');
    scroller.current?.scrollTo(0,0);
    try{
      const u=new URL(location.href),p=new URLSearchParams(boardQuery(v));
      if(u.searchParams.has('view'))p.set('view','upgrades');
      if(u.searchParams.get('ws')==='all')p.set('ws','all');
      u.search=p.toString();
      window.history.replaceState(window.history.state,'',u.toString());
    }catch{ /* Interaction remains available without link persistence. */ }
  };
  const filter=(x:Partial<GbFilter>)=>set({...view,f:{...f,...(x.kind?{evidence:undefined}:{}),...(x.size===0&&x.min===0&&x.screens?.length===0?{rate:undefined}:{}),...x}});
  const revisionFilter=(value:string)=>{
    const rate=rateKeys.find(k=>k===value);
    if(rate)filter({size:0,rate,kind:'RAISE'});
    else filter({size:value==='10'?10:value==='5'?5:0,rate:undefined});
  };
  const sort=(col:Column,reverse=false)=>set({...view,by:col,asc:reverse&&by===col?!asc:col==='company'||col==='sector'||col==='pe'});
  const toggle=(s:Screen)=>filter({kind:'RAISE',screens:f.screens.includes(s)?f.screens.filter(k=>k!==s):[...f.screens,s]});
  const updateCols=(next:Column[])=>{
    set({...view,visible:next});
    try{localStorage.setItem(COLS,next.join(','));}catch{setNotice('Column choices will last for this visit only.');}
  };
  const save=(next:Saved[])=>{
    try{localStorage.setItem(SAVED,JSON.stringify(next));setSaved(next);setName('');setNotice('Saved on this device.');}
    catch{setNotice('Storage unavailable. Copy a link to keep this screen.');}
  };
  const share=async()=>{
    const url=location.origin+location.pathname+'?'+boardQuery(view);
    try{await navigator.clipboard.writeText(url);setNotice('View link copied. Personal filters use the viewer’s lists.');setFallback('');}
    catch{setFallback(url);setNotice('Copy the link below. Personal filters use the viewer’s lists.');}
  };
  const sectors=useMemo(()=>Array.from(new Set(all.filter(r=>f.market==='ALL'||r.m===f.market).map(r=>r.sec).filter((s):s is string=>!!s))).sort(),[all,f.market]);

  const eligible=useMemo(()=>levels.active?all.filter(r=>levels.pass(r.m,r.t)):all,[all,levels]);
  const scope=useMemo(()=>filterRows(eligible,{...f,kind:'ALL',evidence:undefined},{held:heldSet,watch,seenAt,now,danger}),[eligible,f,heldSet,watch,seenAt,now,danger]);
  const coverage=useMemo(()=>boardCoverage(scope),[scope]);
  const summary=useMemo(()=>boardSummary(scope,now),[scope,now]);
  const rows=useMemo(()=>sortBoard(scope.filter(r=>matchesKind(r,f.kind)&&(!f.evidence||hasEvidence(r,f.evidence))),by,asc,scores),[scope,f.kind,f.evidence,by,asc,scores]);
  const companies=companyCount(rows);
  const scopeScores=useMemo(()=>{
    const matches=f.min?filterRows(eligible,{...f,kind:'RAISE',evidence:undefined,min:0},{held:heldSet,watch,seenAt,now,danger}):scope;
    const scores=matches.map(upgradeScore).filter(isNum);
    return scores.length?Math.max(...scores):null;
  },[f,eligible,scope,heldSet,watch,seenAt,now,danger]);
  const lookup={...GB_DEFAULT,levels:false,stage2:false,market:f.market,days:f.days,kind:'ALL' as const,q:f.q};
  const emptySearch=rows.length===0&&!!f.q.trim();
  const hidden=emptySearch?filterRows(all,lookup,{held:heldSet,watch,seenAt,now,danger}).length:0;
  const searched=levels.active&&f.q.trim()?all.filter(r=>(f.market==='ALL'||r.m===f.market)&&r.t===f.q.trim().toUpperCase())
    .filter((r,i,list)=>i===list.findIndex(x=>x.m===r.m)):[];
  const pages=Math.max(1,Math.ceil(rows.length/PAGE)),at=Math.min(page,pages-1),offset=at*PAGE;
  const shown=rows.slice(offset,offset+PAGE),selected=open?all.find(r=>recordKey(r)===open):undefined;
  const go=(next:number)=>{
    setPage(next);setCur(-1);scroller.current?.scrollTo(0,0);
    if(scroller.current&&scroller.current.getBoundingClientRect().top<0)scroller.current.scrollIntoView({block:'start'});
  };
  const move=(e:React.KeyboardEvent)=>{
    if((e.target as HTMLElement).closest('button,input,select,a'))return;
    const step=e.key==='j'||e.key==='ArrowDown'?1:e.key==='k'||e.key==='ArrowUp'?-1:0;
    if(step&&shown.length){
      e.preventDefault();
      const next=Math.max(0,Math.min(shown.length-1,cur+step));setCur(next);
      scroller.current?.querySelector<HTMLElement>('[data-i="'+next+'"]')?.focus();
    }else if(e.key==='Enter'&&shown[cur])setOpen(recordKey(shown[cur]));
  };
  if(!packs.length)return <div role={busy?'status':'alert'} className={styles.empty}>
    {busy?'Reading guidance and closing prices…':<>{err.IN||err.US||'No guidance available.'} <button type="button" onClick={()=>void read(true)}>Try again</button></>}
  </div>;
  const leader=summary.sectors[0];
  const visibleKeys=columns.filter(k=>visible.includes(k));
  return <section className={styles.board} aria-label="Guidance discovery">
    <div className={styles.bar}>
      <span>{KINDS[f.kind]} · {f.days} days · {f.market==='ALL'?'India + USA':f.market==='IN'?'India':'USA'} · {f.cap==='ALL'?'All sizes':'Small & mid caps'}</span>
      <div className={styles.actions}>
        {packs.map(p=><time key={p.market} dateTime={p.sourceAt} title={new Date(p.sourceAt).toLocaleString()}>{p.market} {day(p.sourceAt)}</time>)}
        <button type="button" disabled={busy} onClick={()=>void read(true)}>{busy?'Refreshing…':'Refresh'}</button>
      </div>
    </div>
    {(['US','IN'] as const).map(m=>err[m]&&<div role="alert" key={m} style={{color:R.amber}}>{m} · {err[m]} {packs.some(p=>p.market===m)&&'Showing the last successful snapshot.'}</div>)}
    {packs.filter(p=>f.market==='ALL'||p.market===f.market).map(p=>{
      if(!checkedAt)return null;
      const {warning}=refreshState(p,checkedAt);
      return warning&&<div role="status" key={p.market} style={{color:R.amber,fontSize:12}}>
        {p.market} · {warning} Last source update {new Date(p.sourceAt).toLocaleString()} · Board built {new Date(p.builtAt).toLocaleString()}.
      </div>;
    })}
    {packs.filter(p=>f.market==='ALL'||p.market===f.market).map(p=>p.notes?.map(note=><div key={p.market+note} style={{color:R.amber,fontSize:12}}>{p.market} · {note}</div>))}
    <IssuerAudit all={all} packs={packs} market={f.market} pick={setOpen}/>
    <GuidanceCoverage active={f} filter={filter} coverage={coverage}/>
    {(f.rate||f.min>0)&&<div className={styles.rateControls}>
      {f.rate&&<button type="button" className={styles.link} onClick={()=>filter({rate:undefined})}>{rateLabel(f.rate)} · Clear rate filter</button>}
      {f.min>0&&<>
        <span>Score ≥ {f.min} · {scopeScores==null?'No scored upgrades with the other filters':'Highest score with other filters '+scopeScores+' of 100'}</span>
        <button type="button" className={styles.link} onClick={()=>filter({min:0})}>Clear score filter</button>
      </>}
    </div>}
    {levels.active&&!levels.loading&&<div style={{fontSize:12,color:R.dim}}>{eligible.filter(r=>f.market==='ALL'||r.m===f.market).length} of {all.filter(r=>f.market==='ALL'||r.m===f.market).length} disclosures pass the trend filters before list filters. <button type="button" className={styles.link} onClick={levels.clearTrend}>Clear trend filters</button></div>}
    <dl className={styles.stats} aria-label="Active upgrade statistics">
      <div><dt>Active upgrades</dt><dd>{summary.total}</dd><small>{summary.companies} {summary.companies===1?'company':'companies'}</small></div>
      <div><dt>Last 7 days</dt><dd>{summary.recent}</dd><small>By announcement</small></div>
      <div title={tips.revision}><dt>Median revision</dt><dd>{sgn(summary.median,'%',2)}</dd><small>{summary.n} amounts</small></div>
      <div title={screenTips.trusted}><dt>High credibility</dt><dd>{summary.trusted}</dd><small>75+ · 4+ periods</small></div>
      <div title={screenTips.dual}><dt>Sales + margin</dt><dd>{summary.dual}</dd><small>Both raised</small></div>
      <div title={summary.sectors.slice(0,5).map(([s,n])=>s+' · '+n).join('\n')}><dt>Top sector</dt>
        <dd className={styles.industry}>{leader?<button type="button" className={styles.link} onClick={()=>filter({sector:leader[0],kind:'RAISE'})}>{leader[0]}</button>:'—'}</dd>
        <small>{leader?leader[1]+' upgrades':'No sector data'}</small>
      </div>
    </dl>
    <nav className={styles.nav} aria-label="Guidance type">
      {(Object.keys(KINDS) as GbFilter['kind'][]).map(k=><button type="button" key={k} aria-pressed={f.kind===k} onClick={()=>filter({kind:k})}>{KINDS[k]} <span>{coverage.counts[k]}</span></button>)}
    </nav>
    <div className={styles.form+' gu-noprint'}>
    <div className={styles.query+' gu-noprint'}>
      <input type="search" aria-label="Search company" maxLength={120} className={styles.control} placeholder="Company or ticker" value={f.q} onChange={e=>filter({q:e.target.value})}/>
      <button type="button" className={styles.mobile} aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'Hide filters':'Filters'}{f.screens.length?' · '+f.screens.length:''}</button>
    </div>

    <div className={styles.filters+' gu-noprint'} data-open={expanded}>
    <div className={styles.tools}>
      <select aria-label="Market" className={styles.control} value={f.market} onChange={e=>filter({market:e.target.value as GbFilter['market'],sector:''})}>
        <option value="ALL">India + USA</option><option value="IN">India</option><option value="US">USA</option>
      </select>
      <select aria-label="Sector" className={styles.control} value={f.sector} onChange={e=>filter({sector:e.target.value})}>
        <option value="">All sectors</option>{f.sector&&!sectors.includes(f.sector)&&<option>{f.sector}</option>}{sectors.map(s=><option key={s}>{s}</option>)}
      </select>
      <select aria-label="Period" className={styles.control} value={f.days} onChange={e=>filter({days:+e.target.value as GbFilter['days']})}>
        {[7,30,90,120].map(d=><option key={d} value={d}>Last {d} days</option>)}
      </select>
      <select aria-label="Size of the change" title="Absolute changes in amount midpoints, or increases in growth and margin guidance. Rate thresholds apply to active upgrades." className={styles.control} value={f.rate??f.size} onChange={e=>revisionFilter(e.target.value)}>
        <option value={0}>Any revision</option>
        <optgroup label="Amount revision · either direction">
          <option value={5}>Amount ≥ 5%</option><option value={10}>Amount ≥ 10%</option>
        </optgroup>
        <optgroup label="Active upgrades · change in rate">
          {rateKeys.map(k=><option key={k} value={k}>{rateLabel(k)}</option>)}
        </optgroup>
      </select>
      <select aria-label="Minimum upgrade score" className={styles.control} value={f.min} onChange={e=>filter({min:+e.target.value,...(+e.target.value?{kind:'RAISE'}:{})})}>
        <option value={0}>Any score{scopeScores!=null?' · high '+scopeScores:''}</option>{SCORE_FLOORS.map(v=><option key={v} value={v}>Score ≥ {v}</option>)}
      </select>
    </div>
    <div className={styles.quick+' gu-noprint'}>
      <button type="button" className={styles.toggle} aria-pressed={by==='revision'&&!asc} onClick={()=>set({...view,by:'revision',asc:false,f:{...f,kind:'RAISE',evidence:undefined}})}>Biggest upgrades ↓</button>
      {(Object.keys(SCREENS) as Screen[]).map(k=><button type="button" key={k} title={screenTips[k]} className={styles.toggle} aria-pressed={f.screens.includes(k)} onClick={()=>toggle(k)}>{SCREENS[k]}</button>)}
    </div>
    <div className={styles.tools+' gu-noprint'}>
      <label title="India up to ₹30,000 Cr and USA up to $10B"><input type="checkbox" checked={f.cap==='SMALL'} onChange={e=>filter({cap:e.target.checked?'SMALL':'ALL'})}/>Small + mid caps</label>
      <label title="Site and chart watchlists on this device, excluding auto-synced portfolio sections"><input type="checkbox" checked={f.watch} onChange={e=>filter({watch:e.target.checked})}/>Watchlist</label>
      <label><input type="checkbox" checked={f.mine} onChange={e=>filter({mine:e.target.checked})}/>My shares</label>
      <label title="Hide companies in the forensic danger band. Unknown data stays visible."><input type="checkbox" checked={f.safe} onChange={e=>filter({safe:e.target.checked})}/>Hide danger</label>
      {(seenAt||f.fresh)&&<label><input type="checkbox" checked={f.fresh} onChange={e=>filter({fresh:e.target.checked})}/>New since visit</label>}
      <button type="button" className={styles.link} onClick={()=>set({...startView,visible})}>Reset filters</button>
    </div>
    </div>
    </div>
    <div className={styles.title}>
      <div className={styles.actions}>
        <strong role="status">{rows.length} {rows.length===1?'record':'records'} · {companies} {companies===1?'company':'companies'}</strong>
        <select className={styles.control} aria-label="Order" value={by} onChange={e=>sort(e.target.value as Column)}>
          {columns.map(k=><option key={k} value={k}>Sort · {COLUMNS[k]}</option>)}
        </select>
        <button type="button" aria-label={asc?'Switch to descending':'Switch to ascending'} onClick={()=>set({...view,asc:!asc})}>{asc?'↑':'↓'}</button>
      </div>
      <div className={styles.actions+' gu-noprint'}>
        <button type="button" aria-pressed={panel==='columns'} onClick={()=>setPanel(panel==='columns'?null:'columns')}>Columns</button>
        <button type="button" aria-pressed={panel==='screens'} onClick={()=>setPanel(panel==='screens'?null:'screens')}>Saved screens{saved.length?' · '+saved.length:''}</button>
        <button type="button" onClick={()=>void share()}>Copy link</button>
        <button type="button" onClick={()=>saveFile('guidance-board-'+now.slice(0,10)+'.csv',boardCsv(rows,fx,{head:SCORE_CSV,cells:r=>scoreCells(r,scores)}))}>Save as CSV</button>
      </div>
    </div>
    {panel==='columns'&&<div className={styles.panel}>
      <div className={styles.choices}>{columns.slice(1).map(k=><label key={k}><input type="checkbox" checked={visible.includes(k)} onChange={()=>updateCols(visible.includes(k)?visible.filter(x=>x!==k):[...visible,k])}/>{COLUMNS[k]}</label>)}</div>
      <button type="button" className={styles.link} onClick={()=>updateCols(defaults)}>Restore standard columns</button>
    </div>}
    {panel==='screens'&&<div className={styles.panel}>
      <form className={styles.saved} onSubmit={e=>{e.preventDefault();if(name.trim())save([...saved.filter(x=>x.name!==name.trim()),{name:name.trim(),query:boardQuery(view)}]);}}>
        <input aria-label="Screen name" placeholder="Screen name" className={styles.control} value={name} onChange={e=>setName(e.target.value)} maxLength={48}/>
        <button type="submit" disabled={!name.trim()}>{saved.some(x=>x.name===name.trim())?'Update screen':'Save screen'}</button>
        <span className={styles.muted}>Filters, order and columns on this device</span>
      </form>
      {saved.map(x=><div key={x.name} className={styles.title}>
        <button type="button" className={styles.link} onClick={()=>{set(parseBoard(new URLSearchParams(x.query)));setPanel(null);}}>{x.name}</button>
        <button type="button" aria-label={'Remove '+x.name} className={styles.link} onClick={()=>save(saved.filter(v=>v.name!==x.name))}>Remove</button>
      </div>)}
    </div>}
    {notice&&<div role="status" className={styles.muted}>{notice}</div>}
    {fallback&&<input aria-label="View link" value={fallback} onFocus={e=>e.target.select()} readOnly/>}
    {(state.reading||state.failed)&&visibleKeys.some(k=>['overall','sky','mb','opp','peer','decision'].includes(k))&&<div role="status" className={styles.muted}>{state.failed?'Some optional company scores are unavailable.':'Loading optional company scores…'}</div>}
    <p className={styles.note}>
      {f.kind==='CHECK'?'These comparisons stay unranked. Open a row to check the source.':
      f.kind==='PAST'?'A newer disclosure or the end of the guidance period removed these upgrades from the active list.':
      f.kind==='CUT'&&!coverage.counts.CUT?'No confirmed cuts or mixed revisions in this selection. Ambiguous changes stay in Needs review.':
      'Revision compares midpoints. Guided growth shows annual targets or year-over-year rates. CC means constant currency. ≈ means approximate. Rate changes use pp and margin moves use bp.'}
      {' '}— means unavailable. <span className={styles.desktop}>J / K to move · Enter for research</span>
    </p>
    {searched.map(r=><div key={r.m} role="status" style={{fontSize:13,overflowWrap:'anywhere'}}>
      <strong>{r.t} · {r.m}</strong> · {levels.explain(r.m,r.t)}
      {!levels.loading&&!levels.pass(r.m,r.t)&&<> · Hidden by {levels.stageActive?'trend filters':'price filter'}. <button className={styles.link} type="button" onClick={levels.clearTrend}>Show without {levels.stageActive?'trend filters':'price filter'}</button></>}
    </div>)}
    {emptySearch&&f.market!=='US'&&<GbFilings levels={levels} query={f.q} emptySearch/>}
    {!shown.length?<div className={styles.empty}>
      {hidden>0?<>{hidden} {hidden===1?'record matches':'records match'} the search before list and trend filters.{' '}
        <button type="button" className={styles.link} onClick={()=>set({...view,f:lookup})}>Search all guidance in this market and period</button>
      </>:levels.loading?'Checking trend filters…':levels.failed.length?'Some trend data is unavailable. Retry or clear the relevant filter.':busy?'Checking remaining markets…':f.watch&&!watch.size?'No site or chart watchlist found on this device.':!all.length?'No disclosures found in the current snapshot.':'No guidance matches this combination.'}
      {' '}<button type="button" className={styles.link} onClick={()=>set({...startView,visible})}>Clear filters</button>
    </div>:<div ref={scroller} className={styles.table} tabIndex={0} onKeyDown={move} aria-label="Guidance board" role="region">
      <table className="gub-main"><thead><tr>{visibleKeys.map(k=><th key={k} title={tips[k]} aria-sort={by===k?(asc?'ascending':'descending'):undefined}>
        <button type="button" className={styles.headerButton} onClick={()=>sort(k,true)}>{COLUMNS[k]}{by===k?(asc?' ↑':' ↓'):''}</button>
      </th>)}</tr></thead>
      <tbody>{shown.map((r,i)=>{
        const c=r.ch[r.head],cap=eurText(eurM(r,fx)),why=scoreGap(r);
        const line=f.rate?rateMatch(r,f.rate):undefined;
        const metric=r.audit?.category??(c?[c.name,c.per].filter(Boolean).join(' · '):'');
        return <tr key={recordKey(r)} data-i={i} tabIndex={0} data-current={cur===i} aria-haspopup="dialog"
          onFocus={()=>setCur(i)} onClick={()=>{setCur(i);setOpen(recordKey(r));}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();setOpen(recordKey(r));}}}>
          <td title={[r.n,r.sec,cap,r.research?.risks?.[0]].filter(Boolean).join(' · ')}>
            <span className={styles.ticker}>{r.t}</span><span className={styles.muted}>{r.m}</span>
            {' '}<span className={styles.marker} style={{color:r.newer||r.research?.expired?R.dim:KIND_TONE[r.k]}}>{KIND_WORD[r.k]}{r.newer?' · Superseded':r.research?.expired?' · Expired':''}</span>
            <small className={styles.ellipsis}>{r.n}</small> <AdrBadge label ticker={r.t} market={r.m}/>
            {levels.active&&<LevelMatch levels={levels} m={r.m} t={r.t}/>}
            <small className={styles.metric}>{metric}{r.ch.length>1?' +'+(r.ch.length-1):''}</small>
            {line&&f.rate&&line!==c&&line.d!=null&&<small className={styles.reason}>Matched · {line.name} {line.per} {RATE_FLOORS[f.rate].margin?sgn(line.d*100,' bp',0):sgn(line.d,' pp',2)}</small>}
            {r.k==='UNSURE'&&<small className={styles.reason}>{checkText(r)}</small>}
            {r.k==='RAISE'&&r.newer&&<small className={styles.reason}>Replaced · {r.newer}</small>}
            {why&&<small className={styles.reason}>{why}</small>}
            {!sourceLink(r)?<small className={styles.reason}>No source link</small>:r.src.primary===false?<small className={styles.reason}>Primary source unconfirmed</small>:null}
            {f.evidence==='partial'&&<small className={styles.reason}>No pre-event index comparison</small>}
            {r.k!=='INITIATE'&&r.k!=='CONTEXT'&&!r.px&&<small className={styles.reason}>No price history</small>}
            {heldSet.has(keyOf(r))&&<span className={styles.marker}>Held · </span>}
            <GuForensicChip f={forensic(r.m,r.t)}/>
          </td>
          {visibleKeys.slice(1).map(k=><td key={k} data-label={COLUMNS[k]} data-col={k}>{valueCell(k,r,scores)}</td>)}
        </tr>;
      })}</tbody></table>
    </div>}
    {rows.length>0&&<div className={styles.pager}>
      <span>{offset+1}–{offset+shown.length} of {rows.length} · Page {at+1} of {pages}</span>
      <div className={styles.actions}><button type="button" disabled={!at} onClick={()=>go(at-1)}>Previous page</button>
        <button type="button" disabled={at+1>=pages} onClick={()=>go(at+1)}>Next page</button></div>
    </div>}
    {selected&&<Drawer r={selected} all={all} rows={rows} scores={scores} fx={fx} onPick={setOpen} close={()=>setOpen(null)}/>}
    {!emptySearch&&f.market!=='US'&&<GbFilings levels={levels} query={f.q}/>}
    <GuBoardStudy packs={f.market==='ALL'?packs:packs.filter(p=>p.market===f.market)} onSector={(m,s)=>set({...view,f:{...GB_DEFAULT,market:m,sector:s,kind:'ALL'}})}/>
  </section>;
}

'use client';
import {useEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {marketDate} from '@/lib/exchange-calendar';
import {reviewGet} from '@/lib/review-fetch';
import {visibleUpdates} from '@/lib/visible-updates';
import {EARLY_URL,EARLY_TITLE,earlyMatches,START,validEarly} from '@/lib/command-center/early-view';
import type {EarlyScan} from '@/lib/screener/early-change-server';
import {EarlyHistory} from './EarlyHistory';
import css from './EarlyChange.module.css';

export function useEarlyChange(enabled:boolean,pass?:(t:string,m:'IN',x:string)=>boolean){
  const [data,setData]=useState<EarlyScan>();
  const [filter,set]=useState(START);
  const [error,setError]=useState('');
  const [busy,loading]=useState(false);
  const [attempt,retry]=useState(0);
  const day=marketDate('IN',new Date());
  useEffect(()=>{
    if(!enabled)return;
    return visibleUpdates(async signal=>{
      loading(true);
      try{
        const r=await reviewGet(EARLY_URL,signal,'no-store');
        if(!r.ok)throw Error();
        const value=await r.json();
        if(!validEarly(value,marketDate('IN',new Date())))throw Error();
        if(signal.aborted)return false;
        setData(old=>old&&old.builtAt>value.builtAt?old:value);
        setError('');
        return true;
      }catch{
        if(!signal.aborted)setError('Could not verify the current India scan. Retry to check the latest filings.');
        return false;
      }finally{if(!signal.aborted)loading(false)}
    },600000);
  },[enabled,day,attempt]);
  const current=enabled&&data?.asOf===day?data:undefined;
  const result=useMemo(()=>current?earlyMatches(pass?
    {...current,rows:current.rows.filter(row=>pass(row.t,'IN',row.exchange))}:current,filter)
    :{funnel:undefined,matches:[],signals:0,watch:0,priorities:0,clues:0},[current,filter,pass]);
  return {...result,filter,set,data:current,error,busy,refresh:()=>retry(x=>x+1)};
}

const fmt=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:1});
const stamp=(d:string)=>new Date(d+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const pct=(v:number)=> (v>0?'+':'')+fmt(v)+'%';
const kinds=[['all','All changes'],['combined','2+ distinct changes'],['control','Change of control'],['capital','Capital infusion'],['product','New products'],['capacity','Capacity'],['order','Order wins'],['turnaround','Turnaround'],['leadership','Leadership'],['credit','Credit outlook'],['acquisition','Majority acquisition']];
type Props={scan:ReturnType<typeof useEarlyChange>;selected:string|null;list:RefObject<HTMLDivElement|null>;pick:(t:string)=>void;chart:()=>void;full:boolean;toggle:()=>void;copy:()=>void;copied:boolean};
export function EarlyChangePanel({scan,selected,list,pick,chart,full,toggle,copy,copied}:Props){
  const {filter:f,set,matches,data,error,busy,signals,watch,priorities,clues,funnel}=scan;
  const chosen=matches.find(x=>x.t===selected);
  const context=chosen?.research;
  const proof=useRef<HTMLDivElement>(null);
  const update=(patch:Partial<typeof f>)=>set(old=>({...old,...patch}));
  const c=data?.coverage;
  return <div ref={list} data-early-change="" className={css.scan} role="region" aria-label={EARLY_TITLE}>
    <div className={css.line}><strong>{EARLY_TITLE}</strong>
      <button onClick={scan.refresh} disabled={busy}>{busy?'Checking…':'Refresh'}</button>
      <button onClick={toggle}>{full?'Exit full screen':'Full screen'}</button></div>
    <div className={css.meta}>India · Small companies with a change in ownership, funding or operations. No EMA requirement.</div>
    <EarlyHistory ticker={chosen?.t??""}/>
    {error&&<div role="alert" className={css.warning}>{error} {data&&'Showing a previous read.'}</div>}
    {!data&&!error&&<p role="status">Reading disclosures and market values…</p>}
    {data&&c&&<>
      <details>
        <summary>{stamp(data.asOf)} · {fmt(c.eligible)} eligible · {fmt(c.companies)} with evidence{data.notes.length?' · Check coverage':''}</summary>
        <p>From {data.from} through {data.asOf}. Checked {new Date(data.builtAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST.</p>
        <p>{data.capBasis} {c.universe} listings · {c.overCap} above ₹5,000 Cr · {c.missingCap} without size · {c.stale} stale · {c.conflicts} conflicts.</p>
        {c.bse&&<p>Additional BSE listings · {c.bse.eligible} eligible of {c.bse.observed} observed · {c.bse.stale} without a current date · {c.bse.unmatchedCodes} filing codes without a mapped BSE account. Coverage is partial.</p>}
        {c.linked!=null&&<p>{fmt(c.linked)} eligible listings linked by ISIN · {fmt(c.linkedDocs??0)} BSE documents matched by code · mapping from {c.mappingDay}</p>}
        {!!c.recovered&&<p>Order descriptions recovered from existing PDFs · {c.recovered}</p>}
        {c.sources.map(x=><p key={x.name}>{x.name} · {x.available?x.count+' records':'unavailable'} {x.last&&' · through '+x.last}{x.truncated&&' · partial'}</p>)}
        {data.notes.map((s,i)=><p key={i}>{s}</p>)}
      </details>
      <div className={css.filters}>
        <input aria-label="Search early changes" type="search" value={f.query} onChange={e=>update({query:e.target.value})} placeholder="Company, product or filing text"/>
        <select aria-label="Maximum market cap" value={f.cap} onChange={e=>update({cap:+e.target.value})}>
          {[250,500,1000,2500,5000].map(x=><option key={x} value={x}>≤ ₹{fmt(x)} Cr</option>)}</select>
        <select aria-label="Lead event date" value={f.days} onChange={e=>update({days:+e.target.value})}>
          {[7,30,90,180].map(x=><option key={x} value={x}>Last {x} days</option>)}</select>
        <select aria-label="Business change" value={f.kind} onChange={e=>update({kind:e.target.value})}>
          {kinds.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
        <select aria-label="Sort companies" value={f.sort} onChange={e=>update({sort:e.target.value})}>
          <option value="priority">Research priority</option><option value="stack">Most changes</option><option value="newest">Newest first</option><option value="small">Smallest first</option></select>
      </div>
      <div className={css.line} role="group" aria-label="Research status">
        {([['priority','Research first',priorities],['clue','Early clues',clues],['signal','Signals',signals],['watch','Watch',watch],['all','All',signals+watch]] as const).map(([k,label,n])=>
          <button key={k} aria-pressed={f.status===k} onClick={()=>update({status:k})}>{label} · {n}</button>)}
        <button onClick={()=>set(START)}>Reset</button>
        {!!matches.length&&<button onClick={copy}>{copied?'Copied':'Copy list'}</button>}
      </div>
      {funnel&&<div className={css.meta} data-early-funnel="">
        <b>{priorities?'Research first':'Why the shortlist is empty'}</b> · ₹1,000 Cr or less · Last 90 days in this view<br/>
        {funnel.recent} recent leads → {funnel.confirmed} with two confirmed changes → {funnel.pairs} qualifying pairs → {priorities} pass all checks.
        {funnel.pairs>priorities&&' Select a company for cash, liquidity and risk checks.'}
        {' '}Early clues can include proposals.
      </div>}
      <details><summary>What qualifies?</summary>
        <p><b>Research first</b> · Up to ₹1,000 Cr. In 90 days, control changed or material capital arrived alongside operating expansion or customer demand. Expansion paired with first deliveries or an order worth at least 10% of annual sales also qualifies. Requires positive annual operating cash, liquidity and completed risk checks. A single filing can report distinct developments.</p>
        <p><b>Early clues</b> · Other companies up to ₹1,000 Cr with recent control, executive, funding, credit, product, acquisition or turnaround evidence, paired changes, or a material project with sales and EPS both up at least 20% YoY. Check the original before relying on any proposal. The date filter selects the lead disclosure. These two tests use 90 days of context.</p>
        <p>Signals need a material change supported by a primary disclosure. Watch includes proposals, evidence gaps and higher risks. A funding plan still needs proof of receipt.</p>
        <p>Capital must reach 5% of market cap. Orders need 10% of annual sales, or market cap when sales are unavailable. A change of CEO or an acquisition alone stays on Watch.</p>
        <p>Size is measured at the displayed observation date. Below ₹25 lakh daily turnover, high debt, heavy pledging or serious governance issues keep a company on Watch. Missing figures leave these checks incomplete. Filter dates use the lead event. The combined watchlist takes Signals only. A signal is a reason to investigate, with no price target or forecast return.</p>
      </details>
      {!matches.length&&<p role="status" className={css.reason}>{f.status==='signal'?'No qualifying signal in this view.':'No matches in this view.'}
        {!!clues&&f.status==='priority'&&<> <button onClick={()=>update({status:'clue'})}>Inspect {clues} early clues</button></>}
        {!!watch&&f.status==='signal'&&<> <button onClick={()=>update({status:'watch'})}>Inspect {watch} on Watch</button></>}</p>}
      {chosen&&<div ref={proof} className={css.reason} key={chosen.t} data-early-selected={chosen.t}>
        <div className={css.line}><strong>{chosen.n}</strong><button onClick={chart}>View chart</button></div>
        <div>{chosen.t} · ₹{fmt(chosen.mc)} Cr on {stamp(chosen.mcAt)}{chosen.sec?' · '+chosen.sec:''}</div>
        <p><b>{chosen.status==='signal'?'Signal':'Watch'}</b> · {chosen.why}</p>
        {context&&<>
          <p><b>{context.headline}</b> · {context.confirmed} reported in 90 days</p>
          {!!context.blocked?.length&&<p className={css.meta}><b>Outside Research first</b> · {context.blocked.join(' · ')}</p>}
          {context.quarter&&(context.revenue!=null||context.eps!=null)&&<p>{context.quarter} YoY · {context.revenue!=null&&'Sales '+pct(context.revenue)} {context.eps!=null&&' · EPS '+pct(context.eps)}</p>}
          <p>{context.sales!=null?<><a target="_blank" rel="noopener noreferrer" href={'https://www.screener.in/company/'+encodeURIComponent(chosen.t)+(context.basis==='consolidated'?'/consolidated/':'/')+'#cash-flow'}>{context.year} · {context.basis} ↗</a> · Sales ₹{fmt(context.sales)} Cr · Operating cash {context.cfo!=null?'₹'+fmt(context.cfo)+' Cr':'unavailable'}</>:'Annual sales and operating cash unverified'}</p>
          <div className={css.meta}>{context.move!=null&&'Price over three months '+pct(context.move)+' · '}Figures are current context. An earlier result cannot prove delivery of a later project.</div>
          {chosen.evidence[0].kind==='order'&&<div className={css.meta}>Gross contract size may cover several years and include tax. Verify the execution schedule.</div>}
          {!chosen.risks.length&&<p className={css.warning}>{context.caution}</p>}
        </>}
        {!!chosen.risks.length&&<p className={css.warning}><b>Risk</b> · {chosen.risks.join(' · ')}</p>}
        {chosen.evidence[0].review?<p><b>Filing review</b> · {chosen.evidence[0].review.note}</p>:<p><b>Check next</b> · {chosen.next}</p>}
        {chosen.evidence.map((e,i)=><details key={e.kind} open={i===0} className={css.detail}>
          <summary>{e.label} · {stamp(e.date)} · {e.confirmed?'Reported':'Verify'}</summary>
          {e.review&&<p>{i>0&&e.review.note+' '}<a href={e.review.source} target="_blank" rel="noopener noreferrer">Filing page ↗</a>{e.review.extra&&<> · <a href={e.review.extra} target="_blank" rel="noopener noreferrer">Additional evidence ↗</a></>}{e.review.original&&<> · <a href={e.review.original} target="_blank" rel="noopener noreferrer">First announcement ↗</a></>}</p>}
          <small>{e.source.endsWith('PDF excerpt')?'From the document':e.source.startsWith('NSE')?'Exchange description':'Retained summary · check original wording'}</small>
          <blockquote>{e.text||e.title}</blockquote>
          {e.url&&/^https?:\/\//i.test(e.url)?<a href={e.url} target="_blank" rel="noopener noreferrer">{e.source} ↗</a>:<small>Original unavailable · {e.source}</small>}
        </details>)}
      </div>}
      <div className={css.grid}>
        {matches.map((r,i)=><button key={r.t} data-early-symbol={r.t} data-i={i} aria-current={r.t===selected}
          onClick={()=>{pick(r.t);requestAnimationFrame(()=>proof.current?.scrollIntoView({block:'nearest'}))}}>
          <b>{r.t} · {r.evidence[0].label}</b><small>₹{fmt(r.mc)} Cr</small>
          <span>{r.n}</span>
          {r.research&&<>
            <span className={css.callout}>{r.research.headline}</span>
            <span>{r.evidence[0].review?.note.split('. ')[0]??r.research.caution}</span>
            {r.research.cfo!=null&&r.research.cfo<=0&&<span className={css.cash}>Operating cash ₹{fmt(r.research.cfo)} Cr · {r.research.year}</span>}
          </>}
          <small>{stamp(r.date)} · {r.status==='signal'?'Signal':'Watch'}{r.evidence.length>1?' · '+r.evidence.length+' changes':''}</small>
        </button>)}
      </div>
    </>}
  </div>;
}

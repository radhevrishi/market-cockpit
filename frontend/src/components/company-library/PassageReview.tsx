'use client';
import { useEffect, useMemo, useState } from 'react';
import { catalystPassage, betLink, companyQuestion, companyQuestions, conditions, evidenceStatus, latestReviews, libraryLink,
  observe, positions, readEvents, related, reviewKey, samePassage, toRef, type Observation, type ReviewEvent } from '@/lib/bets-passage-review';
import type { Bet, BetMarket, QId } from '@/lib/bets';
import type { Commitment } from '@/lib/library-history';

type Scope={market:BetMarket;ticker:string};
type Evidence={rows:Commitment[];unavailable:number};
type ResponseBody={ok:boolean; market:BetMarket; entry:{t:string}|null; history:Evidence; missing:string[]};
const storageError='Cannot read or save review history in this browser. Original answers are unchanged.';
const control={font:'inherit',color:'inherit',border:'1px solid var(--mc-border-2)',background:'var(--mc-bg-1)',
  borderRadius:6,padding:'6px 9px',cursor:'pointer',maxWidth:'100%'};
const line={display:'flex',flexWrap:'wrap',alignItems:'center',gap:7,margin:'6px 0'} as const;

export function usePassageReviews({market,ticker}:Scope) {
  const key=reviewKey(market,ticker);
  const [record,setRecord]=useState<{key:string;items:ReviewEvent[];raw:string|null}>();
  const [problem,warn]=useState('');
  useEffect(()=>{
    function sync(event?:StorageEvent){
      if(event?.key && event.key!==key)return;
      try {
        const raw=localStorage.getItem(key);
        setRecord({key,raw,items:readEvents(raw,market,ticker)});
        warn('');
      } catch {setRecord(undefined);warn(storageError);}
    }
    sync();
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[key,market,ticker]);
  const items=record?.key===key?record.items:[];
  const active=useMemo(()=>latestReviews(items),[items]);
  function append(event:ReviewEvent){
    try {
      if(!record || record.key!==key || localStorage.getItem(key)!==record.raw) {
        warn('These reviews changed in another tab. Reload before saving.');return false;
      }
      const raw=JSON.stringify([...items,event]);
      const next=readEvents(raw,market,ticker);
      localStorage.setItem(key,raw);
      setRecord({key,items:next,raw});warn('');
      window.dispatchEvent(new Event('mc:bets-review-saved'));
      return true;
    } catch {warn(storageError);return false;}
  }
  return {active,items,append,problem,ready:record?.key===key};
}
type Reviews=ReturnType<typeof usePassageReviews>;

export function PassagePin({market,ticker,row,rows,requested,reviews,partial}:Scope & {
  row:Commitment; rows:Commitment[];requested:string|null;reviews:Reviews;partial:boolean;
}){
  const [q,setQ]=useState<QId>(companyQuestion(requested)?.id??'growth');
  const [position,setPosition]=useState<ReviewEvent['position']>(positions[1]);
  const [condition,setCondition]=useState<ReviewEvent['condition']>(conditions[1]);
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  const linked=[...reviews.active.values()].filter(x=>samePassage(x.target,row));
  async function pin(){
    setSaving(true);setError('');
    try {
      const seen=await observe(rows.filter(r=>related(row,r)),market,ticker);
      reviews.append({q,at:new Date().toISOString(),action:'pin',target:toRef(row),condition,position,seen});
    } catch {setError('Cannot verify the issuer or passage version. Check the original document.');}
    finally {setSaving(false);}
  }
  return <div>
    {linked.map(x=><div key={x.q} role="status"><b>Linked to Bets · {companyQuestion(x.q)?.short}</b> · {x.position} · {x.condition}{' '}
      <a href={betLink(market,ticker,x.q)}>Return to {companyQuestion(x.q)?.short} review</a></div>)}
    <details style={{marginTop:4}}>
      <summary style={{cursor:'pointer',color:'var(--mc-cyan)'}}>Pin to {companyQuestion(requested)?.short ?? 'a Bets question'}</summary>
      <div style={line}>
        <select style={control} aria-label="Bets question" value={q} onChange={e=>setQ(e.target.value as QId)}>
          {companyQuestions.map(x=><option key={x.id} value={x.id}>{x.short}</option>)}
        </select>
        <select style={control} aria-label="Effect on thesis" value={position} onChange={e=>setPosition(e.target.value as typeof position)}>
          {positions.map(x=><option key={x}>{x}</option>)}
        </select>
        <select style={control} aria-label="Review condition" value={condition} onChange={e=>setCondition(e.target.value as typeof condition)}>
          {conditions.map(x=><option key={x}>{x}</option>)}
        </select>
        <button style={control} type="button" disabled={saving||!reviews.ready} onClick={pin}>
          {saving?'Saving…':reviews.active.has(q)?'Replace pin and retain history':'Pin review condition'}
        </button>
      </div>
      <small>Saved in this browser. One active passage per question. A changed filing for this metric and period prompts a fresh check when you reopen Bets.</small>
      {partial&&<p>Some documents are unavailable. Your review covers only visible extracts.</p>}
      {error&&<p role="alert">{error}</p>}
    </details>
  </div>;
}

export function LinkedReviews({market,ticker,question,reviews}:Scope & {question?:QId;reviews:Reviews}){
  const {active,items,append,problem}=reviews;
  const [version,refresh]=useState(0);
  const [result,setResult]=useState<{rows:Commitment[];now:Observation[];partial:boolean}|null>();
  const need=active.size>0;
  useEffect(()=>{
    if(!need)return;
    const controller=new AbortController();
    const reload=()=>refresh(n=>n+1);
    setResult(undefined);
    async function load(){
      try {
        const data=await readEvidence(market,ticker,controller.signal);
        const rows=data.history.rows.filter(r=>[...active.values()].some(p=>related(p.target,r)));
        const now=await observe(rows,market,ticker);
        if(!controller.signal.aborted)setResult({rows,now,partial:data.history.unavailable>0});
      } catch {if(!controller.signal.aborted)setResult(null);}
    }
    void load();
    window.addEventListener('focus',reload);
    window.addEventListener('pageshow',reload);
    return ()=>{controller.abort();window.removeEventListener('focus',reload);window.removeEventListener('pageshow',reload);};
  },[active,market,ticker,need,version]);
  if(!items.length&&!problem)return null;
  return <section id="question-review" style={{padding:'8px 0',overflowWrap:'anywhere',scrollMarginTop:100}} aria-label="Linked filing reviews">
    {problem&&<div role="alert">{problem}</div>}
    {need&&<div style={line}><b>Filing reviews</b>
      <button type="button" style={control} onClick={()=>refresh(n=>n+1)}>Refresh evidence</button>
      <small>Local to this browser. Reviews leave scores, manual ticks and original answers unchanged.</small>
    </div>}
    {need&&result===undefined&&<p role="status">Checking current filing versions…</p>}
    {need&&result===null&&<p role="alert">Evidence unavailable. Review status cannot be verified.</p>}
    {[...active.values()].sort((a,b)=>Number(b.q===question)-Number(a.q===question)).map(pin=>{
      const state=result&&evidenceStatus(pin,result.now,result.rows,result.partial);
      const current=result?.rows.find(r=>samePassage(pin.target,r));
      const q=companyQuestion(pin.q)!;
      const save=(action:'review'|'stop')=>append({...pin,action,at:new Date().toISOString(),seen:action==='review'&&state?state.relevant:pin.seen});
      return <article key={q.id} style={{padding:'8px 10px',marginBottom:6,borderLeft:'3px solid var(--mc-'+(state?.state==='Reviewed'?'cyan':'warn')+')',background:'var(--mc-bg-2)'}}>
        <div role="status"><b>{q.short} · {state?.state??'Unverified'}</b> · {pin.position} · {pin.condition}</div>
        <a href={libraryLink(market,ticker,q.id,pin.target)}>Pinned {pin.target.metric} · {pin.target.period} · {pin.target.date.slice(0,10)}</a>
        {current&&<div>“{current.quote}” · {current.hold || current.outcome?.text || current.change}</div>}
        {state?.reason&&<div><b>{state.reason}</b></div>}
        {state?.changed.filter(r=>r!==current).map(r=><div key={r.doc+':'+r.index}>
          <a href={libraryLink(market,ticker,q.id,r)}>{r.date.slice(0,10)} · {r.change} · check passage</a> “{r.quote}” {r.hold||r.outcome?.text}
        </div>)}
        {state?.partial&&<div>Partial coverage · some extracts are missing. Review applies only to the evidence on file.</div>}
        {state?.unavailable&&<div>Coverage incomplete or the pinned version is unavailable. Verify the source and pin the current passage.</div>}
        <div style={line}>
          {state&&!state.unavailable&&state.state!=='Reviewed'&&<button style={control} type="button" onClick={()=>save('review')}>{state.partial?'Mark available evidence reviewed':'Mark this evidence reviewed'}</button>}
          <a href={libraryLink(market,ticker,q.id)}>Compare all commitments</a>
          <button type="button" style={control} onClick={()=>save('stop')}>Stop tracking</button>
        </div>
      </article>;
    })}
    {!!items.length&&<details><summary style={{cursor:'pointer'}}>Filing review history · {items.length}</summary>
      {items.slice().reverse().map((x,i)=><div key={i} style={{padding:'4px 0'}}>
        {new Date(x.at).toLocaleString()} · {companyQuestion(x.q)?.short} · {{pin:'Pinned',review:'Reviewed',stop:'Stopped'}[x.action]} · {x.position} · {x.condition} ·{' '}
        <a href={libraryLink(market,ticker,x.q,x.target)}>{x.target.metric} {x.target.period} · extraction {x.target.version}</a>
        {x.seen.filter(a=>!samePassage(x.target,a.ref)).map(a=><div key={a.digest}>Also on file · <a href={libraryLink(market,ticker,x.q,a.ref)}>{a.ref.date.slice(0,10)} · extraction {a.ref.version}</a></div>)}
      </div>)}
    </details>}
  </section>;
}

/** A disappeared company still has a decision record, independent of discovery. */
export function OutsideListReviews({market,ticker}:Scope) {
  const reviews=usePassageReviews({market,ticker});
  return <LinkedReviews market={market} ticker={ticker} reviews={reviews}/>;
}

export function ReviewDirectory({market}:{market:BetMarket}){
  const [records,setRecords]=useState<{market:BetMarket;list:{ticker:string;events:ReviewEvent[]}[];failed:boolean}>();
  useEffect(()=>{
    const prefix=reviewKey(market,'');
    function read(){
      const list:{ticker:string;events:ReviewEvent[]}[]=[];
      let failed=false;
      try {
        for(let i=0;i<localStorage.length;i++){
          const key=localStorage.key(i);
          if(!key?.startsWith(prefix))continue;
          const ticker=key.slice(prefix.length);
          try {
            const events=readEvents(localStorage.getItem(key),market,ticker);
            if(events.length)list.push({ticker,events});
          } catch {failed=true;}
        }
      } catch {failed=true;}
      setRecords({market,list,failed});
    }
    const sync=(e:StorageEvent)=>{if(!e.key||e.key.startsWith(prefix))read();};
    read();
    window.addEventListener('storage',sync);
    window.addEventListener('mc:bets-review-saved',read);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('mc:bets-review-saved',read);};
  },[market]);
  if(!records||records.market!==market||!records.list.length&&!records.failed)return null;
  return <details style={{margin:'10px 0'}}>
    <summary style={{cursor:'pointer'}}>Filing reviews on this browser · {records.list.length} {records.list.length===1?'company':'companies'}</summary>
    {records.failed&&<p role="status">Some saved reviews could not be read.</p>}
    <p className="sm">Open a company to check current filings, including companies outside the current list.</p>
    <div style={line}>{records.list.map(({ticker,events})=>{
      const active=latestReviews(events);
      return <a style={control} key={ticker} href={betLink(market,ticker,events.at(-1)!.q)}>{ticker} · {active.size
        ? [...active.keys()].map(q=>companyQuestion(q)?.short).join(', ') : 'History'}</a>;
    })}</div>
  </details>;
}

async function readEvidence(market:BetMarket,ticker:string,signal:AbortSignal){
  const res=await fetch('/api/v1/company-library?'+new URLSearchParams({market,ticker}),{
    cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
  if(!res.ok) throw Error();
  const data=await res.json() as ResponseBody;
  if(!data.ok || data.market!==market || data.entry?.t!==ticker || !Array.isArray(data.history?.rows) ||
    data.missing.includes('documents'))throw Error();
  return data;
}

export function CatalystSources({market,ticker,cats}:Scope & {cats:Bet['cats']}){
  const [request,load]=useState(0);
  const [response,setResponse]=useState<ResponseBody|null>();
  useEffect(()=>{
    if(!request)return;
    const c=new AbortController();
    setResponse(undefined);
    readEvidence(market,ticker,c.signal).then(data=>{
      if(!c.signal.aborted)setResponse(data);
    }).catch(()=>{if(!c.signal.aborted)setResponse(null);});
    return ()=>c.abort();
  },[market,ticker,request]);
  const open=cats.filter(c=>!c.done);
  if(!open.length)return null;
  return <div style={{marginTop:8}}>
    <button type="button" style={control} disabled={!!request&&response===undefined} onClick={()=>load(n=>n+1)}>
      {request&&response===undefined?'Checking filings…':'Find exact catalyst passages'}
    </button>
    {response===null&&<div role="alert">Library evidence unavailable. Check the original source.</div>}
    {response&&open.map((cat,i)=>{
      const match=catalystPassage(response.history.rows,cat,market,ticker);
      return <div key={i} style={{padding:'6px 0',overflowWrap:'anywhere'}}>
        <div>{cat.d?.slice(0,10)} · {cat.t}</div>
        {match?<a href={libraryLink(market,ticker,'edge',match)}>Open exact passage · {match.period} · {match.change}</a>:
          <span>No unique match among available commitments. </span>}
        {cat.url&&/^https?:\/\//i.test(cat.url)&&<a href={cat.url} target="_blank" rel="noopener noreferrer"> Original filing ↗</a>}
      </div>;
    })}
  </div>;
}

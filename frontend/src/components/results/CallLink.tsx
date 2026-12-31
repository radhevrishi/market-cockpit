'use client';
import {useEffect,useState} from 'react';
import {reviewGet} from '@/lib/review-fetch';
import {patterns,stages} from '@/lib/patterns';
import {symbolKey} from '@/lib/transformation-rank';
import {nextStep} from '@/lib/transformation-view';
import {financialPhrases} from '@/lib/call-brief';
import type {IssuerBrief,BriefSource} from '@/lib/call-brief';

type Props={market:'IN'|'US';ticker:string;defaultOpen?:boolean;inline?:boolean;onRecovered?:()=>void};
const pct=(v?:number)=>v==null?'Unknown':(v>0?'+':'')+v+'%';
const docLabel=(d:BriefSource)=>d.kind==='TRANSCRIPT'?'Call':d.kind==='PRESENTATION'?'Presentation':'Results release';

function CallPanel({market,ticker,defaultOpen=false,inline=false,onRecovered}:Props){
 const [active,toggle]=useState(defaultOpen||inline),[data,set]=useState<IssuerBrief>(),[failed,fail]=useState(false),[attempt,retry]=useState(0);
 const [selected,select]=useState(''),[busy,wait]=useState(false),[message,say]=useState('');
 const query='market='+market+'&ticker='+encodeURIComponent(ticker);
 const route=(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?');
 useEffect(()=>toggle(defaultOpen||inline),[defaultOpen,inline]);
 useEffect(()=>{
  if(!active)return;
  const ctrl=new AbortController();
  fail(false);set(undefined);
  void reviewGet('/api/v1/results-calls?brief=1&'+query,ctrl.signal).then(async res=>{
   const x=await res.json();
   if(!res.ok||x.market!==market||x.ticker!==ticker||x.result&&symbolKey(x.result.t)!==symbolKey(ticker)||!Array.isArray(x.documents)||!Array.isArray(x.warnings))throw Error();
   if(!ctrl.signal.aborted)set(x);
  }).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
  return ()=>ctrl.abort();
 },[query,market,ticker,active,attempt]);
 const docs=data?.documents??[],d=docs.find(doc=>doc.url===selected)||docs[0],r=data?.result;
 const entries=d?.scan.entries??[];
 const ids=[...new Set(entries.flatMap(e=>e.ids))].sort((a,b)=>a-b);
 const risks=entries.filter(e=>e.kind==='Risk'),plans=entries.filter(e=>e.kind==='Outlook');
 const figures=entries.filter(e=>e.kind!=='Risk'&&e.kind!=='Outlook'&&/\d/.test(e.text))
  .sort((a,b)=>(b.text.match(/\d+%/g)?.length??0)-(a.text.match(/\d+%/g)?.length??0));
 async function read(doc:BriefSource){
  if(busy)return;
  wait(true);say('');
  try{
   const res=await fetch('/api/v1/results-calls',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,ticker,day:doc.day,url:doc.url}),signal:AbortSignal.timeout(105000)});
   if(!res.ok||!(await res.json()).ok)throw Error();
   retry(v=>v+1);onRecovered?.();
  }catch{say('PDF could not be read. Open the source to verify.')}finally{wait(false)}
 }
 const phrases=[...new Set(figures.flatMap(e=>financialPhrases(e.text)))].slice(0,8);
 const passage=(e:typeof entries[number])=><div key={e.text} style={{paddingBlock:4}}><strong>{e.kind==='Risk'||e.kind==='Outlook'?e.kind:e.topic}</strong> · {e.speaker||'Speaker unverified'} · {e.text.split(/((?:INR |USD |₹|\$)?[+-]?\d[\d,.]*\s*(?:%|bps|crores?|million|billion|MW))/ig).map((part,i)=>i%2?<b key={i}>{part}</b>:part)}</div>;
 return <div style={{fontSize:13,margin:'4px 0',minWidth:0,overflowWrap:'anywhere',whiteSpace:'normal'}}>
  {!inline&&<button type="button" className="mc-cc-btn" aria-expanded={active} onClick={()=>toggle(v=>!v)}>{active?'▾ Hide call review':'▸ Call review'}</button>}
  {active&&<section aria-label={ticker+' call and transformations'} style={{padding:10,lineHeight:1.55,border:'1px solid var(--mc-border-2)',borderRadius:8,maxHeight:inline?'none':'min(48vh,480px)',overflow:'auto'}}>
   <div style={{display:'flex',gap:12,flexWrap:'wrap'}}><b>{ticker} · {market}</b>
    {!inline&&r&&<a href={route+'view=calls&ticker='+encodeURIComponent(ticker)}>Full evidence ↗</a>}
    <a href={'/concall-intel?tab=library&'+query}>Library ↗</a>
    {r&&<a href={route+'view=analytics&ticker='+encodeURIComponent(ticker)}>Transformations ↗</a>}
    <a href={'/bets?market='+market+'&symbol='+encodeURIComponent(ticker)}>Bets questions ↗</a>
   </div>
   {failed?<button type="button" onClick={()=>retry(i=>i+1)}>Could not load call data · Retry</button>:!data?'Checking disclosures…':<>
    {data.warnings.map(x=><div key={x} role="status">{x}</div>)}
    {r&&!inline&&<div style={{paddingBlock:6}}><b>Latest result · {r.q} · {r.fd} · {r.tier} · {r.pts} pts</b>
     <div>Sales YoY {pct(r.sg)} · Profit {r.turn==='profit'?'back to profit':r.turn?'loss':pct(r.pg)}{!r.fin&&<> · Operating margin {r.om==null?'unknown':r.om+'%'}{r.om!=null&&r.omp!=null?' ('+(r.om-r.omp).toFixed(1)+' pp YoY)':''} · CFO/PAT {r.cash==null?'unknown':r.cash+'×'}</>}</div>
     <div>Since reaction vs index {r.sx==null?'unknown':r.sx+' pp'}{r.gd&&' · Guidance '+r.gd}</div>
    </div>}
    {!r&&<div>No current graded result. Filing evidence is separate.</div>}
    {!docs.some(x=>x.kind==='TRANSCRIPT')&&<div>No indexed call found for this listing. {docs.length?'Showing company filings instead.':'Check Library for other disclosures.'}</div>}
    {d&&<>
     <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBlock:6}}>{docs.map(x=><button type="button" key={x.url} className="mc-cc-btn" style={{fontWeight:d===x?700:400,padding:5,border:'1px solid '+(d===x?'var(--mc-accent)':'var(--mc-border-2)')}} aria-pressed={x===d} disabled={busy} onClick={()=>{select(x.url);say('')}}>{docLabel(x)} · {x.day}</button>)}</div>
     <a href={d.url} target="_blank" rel="noopener noreferrer">Original {docLabel(d).toLowerCase()} ↗</a> · {d.day}{r&&d.day<r.fd?' · Predates latest result':''} · {d.excerptOnly?'Retained excerpts only':'Stored text'}{d.scan.limited?' · Selected passages':''}
     {d.canRead&&<div><button className="mc-cc-btn" onClick={()=>read(d)} disabled={busy}>{busy?'Reading original…':'Scan original PDF for all 15 patterns'}</button> {message}</div>}
     {!entries.length&&<p>No reliable figures or transformation matches in the available text.</p>}
     {!!phrases.length&&<div style={{display:'flex',flexWrap:'wrap',gap:6,marginBlock:8}}>{phrases.map(text=><strong style={{background:'var(--mc-bg-1)',border:'1px solid var(--mc-border-2)',padding:'4px 8px',borderRadius:5}} key={text}>{text.replace(/ also has\s*-*\s*there is a growth of /i,' growth ').replace(/ has increased by /i,' growth ')}</strong>)}</div>}
     <div><b>{ids.length} of {patterns.length} transformation patterns mentioned</b> · Text matches only. No driver points added.</div>
     {ids.map(i=>{const e=entries.find(x=>x.ids.includes(i))!;
      return <details key={i}><summary style={{cursor:'pointer'}}><b>{patterns[i]}</b> · {e.stages.map(n=>stages[n-1]).join(', ')||'Check execution'}</summary>
       {entries.filter(x=>x.ids.includes(i)).map(passage)}<b>Verify next</b> · {nextStep[i]}</details>})}
     {risks.slice(0,1).map(passage)}{plans.slice(0,1).map(passage)}
     {figures.filter(e=>!financialPhrases(e.text).length).slice(0,2).map(passage)}
     {entries.length>0&&<details><summary style={{cursor:'pointer'}}>All retained evidence · {entries.length} passages · {risks.length} risk mentions · {plans.length} outlook statements</summary>{entries.map(passage)}</details>}
     {ids.length<patterns.length&&<details><summary style={{cursor:'pointer'}}>No supporting match in this text · {patterns.length-ids.length}</summary>{patterns.filter((_,i)=>!ids.includes(i)).join(' · ')}</details>}
    </>}
   </>}
  </section>}
 </div>
}
export default function CallLink(props:Props){return <CallPanel key={props.market+':'+props.ticker} {...props}/>}

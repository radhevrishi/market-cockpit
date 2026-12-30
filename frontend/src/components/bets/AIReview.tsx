'use client';
import {useEffect,useRef,useState} from 'react';
import {topics,type Batch} from '@/lib/bet-review';

const api='/api/v1/bets/review';
export default function AIReview({market,at,count,open}:{market:string;at:string;count:number;open:(t:string)=>void}){
 const ref=useRef<Batch|null>(null),controller=useRef<AbortController|null>(null);
 const [job,setJob]=useState<Batch|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const [query,search]=useState(''),[topic,filter]=useState('All'),[limit,more]=useState(15);
 const [refresh,reload]=useState(0),[stopping,stop]=useState(false);
 useEffect(()=>{
   let timer:ReturnType<typeof setTimeout>;
   const ctrl=new AbortController();
   async function read(){
     try{
       const prev=ref.current;
       const params=new URLSearchParams({market,at,id:prev?.id??'',offset:String(prev?.results.length??0)});
       const r=await fetch(api+'?'+params,{cache:'no-store',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(15000)])});
       const data=await r.json();
       if(!r.ok)throw Error(data?.error||'Progress unavailable.');
       if(ctrl.signal.aborted)return;
       if(data?.offset&&prev)data.results=prev.results.concat(data.results);
       ref.current=data;setJob(data);
       if(data?.phase==='running')timer=setTimeout(read,8000);
       else stop(false);
     }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Refresh progress.')}
   }
   void read();
   return ()=>{ctrl.abort();clearTimeout(timer);controller.current?.abort()};
 },[market,at,refresh]);
 async function act(action:string){
   if(controller.current)return;
   const ctrl=new AbortController();controller.current=ctrl;setBusy(action);setError('');
   try{
     const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,at,action,count,id:job?.id}),signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(25000)])});
     if(!r.ok)throw Error((await r.json())?.error||'Check progress before retrying.');
     if(action==='pause')stop(true);
   }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Check saved progress.')}
   finally{controller.current=null;if(!ctrl.signal.aborted){setBusy('');reload(v=>v+1)}}
 }
 const rows=job?.results??[],running=job?.phase==='running';
 const n=(state:string)=>rows.filter(r=>r.state===state).length;
 const failed=n('failed'),done=job?.phase==='complete'&&!failed;
 const matches=rows.filter(x=>x.ticker.includes(query.trim().toUpperCase())&&(topic==='All'||topic===x.state||x.findings.some(y=>y.topic===topic)));
 return <section style={{padding:'10px 2px',overflowWrap:'anywhere'}}>
   <div className="bx-line"><strong>Company by company</strong>
   <button className="rb-b" disabled={!count||!!busy||done||stopping} onClick={()=>act(running?'pause':job?'resume':'start')}>
   {busy?'Saving…':stopping?'Pausing…':running?'Pause':done?'Review complete':job?'Continue with the other '+(count-rows.length+failed):'Read all '+count+' companies'}</button>
   <small>Includes companies below the 200-day EMA. Lists hidden points, risks and the next thing to check for each company. It does not compare them; the review above does. Up to {Math.ceil(count/3)} AI requests from your budget, only when you click.</small></div>
   {error&&<div role="alert">{error} <button disabled={!!busy} onClick={()=>{setError('');reload(x=>x+1)}}>Try again</button></div>}
   {job&&<>
     <progress value={rows.length} max={job.total} style={{width:'100%'}}/>
     <div role="status">{running?'Reading':job.phase==='paused'?'Paused':'Finished'}: {rows.length} of {job.total}. {n('missing')?n('missing')+' without papers. ':''}{failed?failed+' answers did not match the papers. ':''}{job.note}</div>
     <small>AI reading of the company’s own papers. Check it against the linked source. It changes no answer in the list.</small>
     <div className="bx-line"><input placeholder="Find ticker" aria-label="Find reviewed ticker" value={query} onChange={e=>search(e.target.value)}/>
       <select aria-label="AI evidence" value={topic} onChange={e=>filter(e.target.value)}>{['All',...topics,'missing','failed','cached','checked'].map(v=><option key={v} value={v}>{({missing:'No papers on file',failed:'Did not match',cached:'Read before',checked:'Read now'} as Record<string,string>)[v]??v}</option>)}</select>
       <b>{matches.length} matches</b></div>
     {matches.slice(0,limit).map(x=><details key={x.ticker} style={{paddingBlock:7,borderTop:'1px solid var(--mc-border, rgba(128,140,160,.35))'}}>
       <summary style={{cursor:'pointer'}}><strong>{x.ticker}</strong> · {x.state==='missing'?'No papers on file':x.state==='failed'?'Answer did not match the papers':x.findings.length?x.findings.map(y=>y.topic).join(' · '):'Nothing proven found'} </summary>
       {x.date&&<small>Read {new Date(x.date).toLocaleString()} </small>}
       <button className="rb-b" onClick={()=>open(x.ticker)}>Open the company</button>
       {x.findings.map(y=><div key={y.topic} style={{marginBlock:9}}><b>{y.topic}</b><div>{y.analysis}</div>
       {y.citation&&<small>“{y.citation.quote}” · {y.citation.date||'no date'} · {y.citation.url?<a href={y.citation.url} target="_blank" rel="noopener noreferrer">{y.citation.src} ↗</a>:y.citation.src}</small>}</div>)}
     </details>)}
     {matches.length>limit&&<button onClick={()=>more(v=>v+30)}>Show more</button>}
   </>}
 </section>
}

'use client';
import {useEffect,useMemo,useState} from 'react';
import {archiveTicker,ARCHIVE_MAX_TICKERS,type ArchiveEvent,type ArchiveMarket,type ArchiveSource} from '@/lib/research-archive';
import {sharedFetchJson} from '@/lib/tab-shared-fetch';
type Target={market:ArchiveMarket;ticker:string};
type Reply={ok:boolean;events:ArchiveEvent[];unavailable:ArchiveSource[];from:string;to:string};
export default function ResearchArchive({targets,title='Research evidence',compact=false}:{targets:readonly Target[];title?:string;compact?:boolean}){
 const key=useMemo(()=>JSON.stringify([...new Set(targets.flatMap(t=>{const s=archiveTicker(t.ticker);return s?[t.market+':'+s]:[]}))].sort()),[targets]);
 const [open,setOpen]=useState(false);
 const [data,setData]=useState<{key:string;events:ArchiveEvent[];warnings:string[];covered:number;total:number}|null>(null);
 const [kind,setKind]=useState('all'),[query,setQuery]=useState(''),[all,setAll]=useState(false);
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!open)return;
  const ctl=new AbortController();
  const ids=JSON.parse(key) as string[];
  const read=async()=>{
   const events:ArchiveEvent[]=[],warnings:string[]=[];let covered=0;
   for(const market of ['IN','US'] as const){
    const ts=ids.filter(t=>t.startsWith(market+':')).map(t=>t.slice(3));
    for(let i=0;i<ts.length;i+=ARCHIVE_MAX_TICKERS){
     if(ctl.signal.aborted)return;
     const chunk=ts.slice(i,i+ARCHIVE_MAX_TICKERS);
     const r=await sharedFetchJson<Reply>('/api/v1/command-center/events?market='+market+'&tickers='+encodeURIComponent(chunk.join(',')),60000,ctl.signal);
     if(!r?.ok){warnings.push(market+' '+chunk.length+' symbols: archive unavailable');continue}
     covered+=chunk.length;
     events.push(...r.events);if(r.unavailable.length)warnings.push(market+': '+r.unavailable.join(', '));
    }
   }
   if(!ctl.signal.aborted)setData({key,events:events.sort((a,b)=>b.date.localeCompare(a.date)||a.ticker.localeCompare(b.ticker)),warnings:[...new Set(warnings)],covered,total:ids.length});
  };
  setData(null);void read().catch(()=>{if(!ctl.signal.aborted)setData({key,events:[],warnings:['Archive request failed'],covered:0,total:ids.length})});
  return()=>ctl.abort();
 },[key,open,retry]);
 const current=data?.key===key?data:null;
 const kinds=useMemo(()=>[...new Set(current?.events.map(e=>e.kind)??[])].sort(),[current]);
 const visible=(current?.events??[]).filter(e=>(kind==='all'||e.kind===kind)&&(!query||[e.ticker,e.headline,e.kind].join(' ').toLowerCase().includes(query.toLowerCase())));
 return <section style={{border:'1px solid var(--mc-border-1)',borderRadius:8,padding:compact?6:10}}>
 <button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} style={{background:'transparent',color:'inherit',border:0,fontWeight:800,cursor:'pointer',padding:0}}>{open?'▾':'▸'} {title}</button>
 {open&&<>
 <p style={{fontSize:12,opacity:.8,margin:'6px 0'}}>Shared archived evidence: strong/blockbuster results, filing intelligence and official transformation events. Last 180 calendar days; up to 60 entries per symbol. No new AI reads. Not a complete filing history or automatic thesis verdict.</p>
 {!current?<div role="status">Reading archive…</div>:<>
 <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',fontSize:12}}>
 <span>{current.covered}/{current.total} symbols queried · {current.events.length} archived entries</span>
 <button type="button" onClick={()=>setRetry(v=>v+1)}>Refresh</button>
 <select aria-label="Event type" value={kind} onChange={e=>{setKind(e.target.value);setAll(false)}}><option value="all">All event types</option>{kinds.map(k=><option key={k}>{k}</option>)}</select>
 <input aria-label="Filter research evidence" value={query} onChange={e=>{setQuery(e.target.value);setAll(false)}} placeholder="Ticker or event"/>
 </div>
 {current.warnings.length>0&&<p role="status" style={{fontSize:12,color:'#D97706'}}>Partial coverage: {current.warnings.join('; ')}</p>}
 {!visible.length?<p style={{fontSize:12}}>No matching archived entries. This does not establish that there were no material events.</p>:<div style={{maxHeight:compact?250:420,overflow:'auto'}}>
 {(all?visible:visible.slice(0,20)).map(e=><div key={e.market+':'+e.ticker+':'+e.id} style={{padding:'8px 0',borderTop:'1px solid var(--mc-border-1)',fontSize:13}}>
 <b>{e.date} · {e.market}:{e.ticker} · {e.kind}</b><div>{e.url?<a href={e.url} target="_blank" rel="noreferrer">{e.headline}</a>:e.headline}</div>
 <small style={{opacity:.75}}>{e.sources.join(' · ')}{e.verification?' · '+e.verification:''}{!e.url?' · source link unavailable':''}</small>
 </div>)}</div>}
 {visible.length>20&&<button type="button" onClick={()=>setAll(v=>!v)}>{all?'Show 20':`Show all ${visible.length}`}</button>}
 </>}
 </>}
 </section>;
}

'use client';
import {useCallback,useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {reviewGet} from '@/lib/review-fetch';
import {trend,symbolKey,finite,rank,type ResearchAnswer,type Suggestion} from '@/lib/transformation-rank';
import {patterns,stages,evidenceLabels} from '@/lib/patterns';
import {isTop,PHASE,type ListItem,type BookMarket} from '@/lib/results-book';

type Snapshot={at:string;by:Map<string,number>};
const cached=new Map<BookMarket,Snapshot>();
const pending=new Map<BookMarket,Promise<Snapshot>>();
const listeners=new Set<()=>void>();
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
const switches=new Map<BookMarket,boolean>();
function snapshot(m:BookMarket){
 const current=pending.get(m);
 if(current)return current;
 const p=reviewGet('/api/v1/results-trend?market='+m,AbortSignal.timeout(45000),'no-cache').then(async r=>{
  const j=await r.json();
  if(!r.ok||j?.market!==m||!Array.isArray(j.rows))throw Error();
  const by=new Map<string,number>();
  for(const a of j.rows){
   if(!Array.isArray(a)||typeof a[0]!=='string'||trend(a[1],a[2])==='unknown')continue;
   const gap=(a[1]/a[2]-1)*100;
   if(finite(gap))by.set(symbolKey(a[0]),gap);
  }
  if(!by.size)throw Error();
  const out={by,at:String(j.at)};
  cached.set(m,out);listeners.forEach(fn=>fn());return out;
 }).finally(()=>pending.delete(m));
 pending.set(m,p);return p;
}
export function useTrendGate(m:BookMarket){
 const enabled=useSyncExternalStore(subscribe,()=>switches.get(m)??true,()=>true);
 const data=useSyncExternalStore(subscribe,()=>cached.get(m),()=>undefined);
 const [failed,setFailed]=useState(false),[attempt,retry]=useState(0);
 useEffect(()=>{
  let alive=true;
  const refresh=()=>{if(document.visibilityState!=='hidden')void snapshot(m).then(()=>{if(alive)setFailed(false)},()=>{if(alive)setFailed(true)})};
  refresh();const timer=setInterval(refresh,300000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[m,attempt]);
 const state=useCallback((t:string)=>{const gap=data?.by.get(symbolKey(t));return gap==null?'unknown' as const:gap>0?'above' as const:'below' as const},[data]);
 const pass=useCallback((t:string)=>!enabled||state(t)==='above',[enabled,state]);
 return {enabled,state,pass,failed,data,retry:()=>retry(n=>n+1),toggle:()=>{switches.set(m,!enabled);listeners.forEach(fn=>fn())}};
}
type Gate=ReturnType<typeof useTrendGate>;
export function TrendControl({gate,symbols}:{gate:Gate;symbols:readonly string[]}){
 const counts={above:0,below:0,unknown:0};
 for(const s of new Set(symbols.map(symbolKey).filter(Boolean)))counts[gate.state(s)]++;
 return <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'6px 14px',padding:'10px 12px',border:'1px solid var(--mc-border-2)',borderRadius:10,fontSize:12,margin:'8px 0'}}>
  <label style={{cursor:'pointer',fontWeight:700}}><input type="checkbox" checked={gate.enabled} onChange={gate.toggle}/> Above 200 EMA</label>
  {gate.data?<><strong>{counts.above} above</strong><span>{counts.below} at or below</span><span>{counts.unknown} unverified</span><span>Snapshot {gate.data.at.slice(0,10)}</span></>:!gate.failed&&'Checking daily prices…'}
  {gate.failed&&<span role="alert">{gate.data?'Using saved prices.':'EMA unavailable. Turn off to see all.'} <button type="button" onClick={gate.retry}>Retry</button></span>}
 </div>;
}

const style=`
.tx-board{font-size:13px;line-height:1.55;min-width:0}
.tx-board .tx-line{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.tx-board .tx-line>*{min-width:0;max-width:100%}
.tx-board :is(input,select,button){font:inherit;color:inherit;padding:6px 10px;border:1px solid var(--mc-border-2);background:var(--mc-bg-0);border-radius:8px}
.tx-board button{cursor:pointer}.tx-board button:disabled{opacity:.6;cursor:default}
.tx-board button[aria-pressed=true]{background:#12655b;color:white}
.tx-board .tx-row{padding:12px;border:1px solid var(--mc-border-2);margin:8px 0;border-radius:12px;overflow-wrap:anywhere}
.tx-board .tx-rank{min-width:58px;text-align:center;padding:6px;color:#0b665a;background:#dcf4ea;font-size:19px;font-weight:750;border-radius:9px}
.tx-board .tx-pill{background:var(--mc-bg-1);padding:3px 7px;border-radius:5px;font-size:12px}
.tx-board summary{cursor:pointer;font-weight:650;margin-top:8px}.tx-board p{margin:5px 0}
.tx-board .tx-source{border-left:3px solid #599995;margin:10px 0;padding-left:9px}
.tx-board .tx-risk{color:#943b12;background:#fff0d9;border-radius:5px;padding:3px 7px}
.tx-board .tx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:5px;margin:9px 0}
.tx-board .tx-grid button{text-align:left}
`;
const pct=(x:unknown)=>finite(x)?x.toFixed(1)+'%':'—';
export function Transformations({market,rows,gate,isNew,version,review}:{market:BookMarket;rows:ListItem[];gate:Gate;isNew:(r:ListItem)=>boolean;version:string;review:(s:string)=>void}){
 const [data,setData]=useState<ResearchAnswer|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
 const [query,search]=useState(''),[pattern,choose]=useState(-1),[stage,setStage]=useState(0),[filter,setFilter]=useState('All'),[limit,more]=useState(40);
 const [sort,setSort]=useState('Score'),[busy,setBusy]=useState(false);
 const url='/api/v1/results-transformations';
 useEffect(()=>{
  const ctrl=new AbortController();
  void reviewGet(url+'?market='+market,ctrl.signal).then(async r=>{
   const j=await r.json();if(!r.ok||!Array.isArray(j?.rows))throw Error(j?.error||'No evidence response.');
   if(!ctrl.signal.aborted){setData(j);setError('')}
  }).catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message))});
  return ()=>ctrl.abort();
 },[market,version,attempt]);
 async function enrich(){
  if(!data||busy)return;
  setBusy(true);setError('');
  try{
   const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,v:data.v,at:data.at,count:data.eligible}),signal:AbortSignal.timeout(95000)});
   const j=await r.json();
   if(!r.ok||!Array.isArray(j?.ai))throw Error(j?.error||'Invalid AI response.');
   setData(old=>old===data?{...old,ai:j.ai}:old);
  }catch(e){setError(e instanceof Error?e.message:'Review interrupted.')}finally{setBusy(false)}
 }
 const all=useMemo(()=>{
  const by=new Map(data?.rows.map(r=>[r.t,r])),ai=new Map<string,Suggestion>(data?.ai?.map(a=>[a.t,a]));
  return rows.flatMap(r=>{
   const t=symbolKey(r.t),x=by.get(t);
   if(!x)return [];
   return [{r,x,lead:ai.get(t),...rank(r,x.cash,x.roce,x.facts)}];
  });
 },[rows,data]);
 const filters:Record<string,(a:typeof all[number])=>boolean>={
  All:()=>true,'Priority':a=>a.priority,'3+ drivers':a=>a.count>=3,'Conviction grades':a=>isTop(a.r.tier),
  'New beats':a=>isNew(a.r),'Near support':a=>a.r.ph==='READY','Evidence gaps':a=>!a.count,'AI leads':a=>!!a.lead,
 };
 const matched=all.filter(a=>(filters[filter]?.(a)??true)&&(pattern<0||a.ids.includes(pattern))&&(!stage||a.milestones.includes(stage))&&
  [a.r.t,a.r.c,a.r.sec].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  .sort((a,b)=> (sort==='Drivers'?b.count-a.count:sort==='Newest'?b.r.fd.localeCompare(a.r.fd):sort==='Sales'?(b.r.sg??-Infinity)-(a.r.sg??-Infinity):0)||(sort==='Score'?Number(b.priority)-Number(a.priority):0)||b.score-a.score||b.r.pts-a.r.pts);
 return <section className="tx-board"><style>{style}</style>
  <h2>Transformation analytics</h2>
  <p>One result per company. Conviction grades come from the earnings list. The EMA switch applies here. Other list filters stay on the list.</p>
  {error&&<p role="alert">{error} <button onClick={()=>retry(i=>i+1)}>Retry data</button></p>}
  {!data?!error&&<p>Matching results with company disclosures…</p>:<>
   <p>{data.at?'Company text updated '+data.at.slice(0,10):'Company text unavailable. Showing earnings evidence only.'} · {all.filter(a=>a.count>0).length} of {all.length} with a pattern {version!==data.v?<button onClick={()=>retry(i=>i+1)}>Evidence refresh pending · retry</button>:null}</p>
   <div className="tx-line">{Object.entries(filters).map(([k,test])=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);more(40)}}>{k} · {all.filter(test).length}</button>)}</div>
   <details><summary>Explore all 15 transformations {pattern>=0?' · '+patterns[pattern]:''}</summary>
    <div className="tx-grid">{patterns.map((p,i)=><button key={p} aria-pressed={i===pattern} onClick={()=>choose(pattern===i?-1:i)}>{p} · {all.filter(a=>a.ids.includes(i)).length}</button>)}</div>
   </details>
   <div className="tx-line" style={{marginTop:10}}>
    <input type="search" value={query} aria-label="Company or sector" placeholder="Company or sector" onChange={e=>search(e.target.value)}/>
    <select aria-label="Milestone" value={stage} onChange={e=>setStage(Number(e.target.value))}><option value={0}>All milestones</option>{stages.map((s,i)=><option key={s} value={i+1}>{i+1} · {s}</option>)}</select>
    <select aria-label="Rank by" value={sort} onChange={e=>setSort(e.target.value)}>{['Score','Drivers','Sales','Newest'].map(s=><option key={s}>{s}</option>)}</select>
    <button onClick={()=>{choose(-1);setStage(0);setFilter('All');search('');more(40)}}>Reset</button>
   </div>
   <details><summary>How ranking and priority work</summary><p>Priority reviews appear first when sorting by score. Research score out of 100. Up to 25 for distinct drivers, 20 for execution, 20 for growth and margin, 15 for cash conversion and ROCE, 10 for raised guidance and 10 for trailing P/E. Missing checks earn no points. Related patterns share credit. Grade, technical phase and AI suggestions add no points.</p>
   <p>Priority requires a top grade, 3 drivers, sales growth ≥15%, profit growth ≥20%, CFO/PAT ≥0.8, ROCE ≥15%, positive P/E ≤50 and no listed flags. Financial companies need separate analysis. Milestones refer to individual statements from the past year. Scores are untested research heuristics.</p></details>
   <p>{data.ai?'AI review saved · '+data.ai.length+' tentative leads across the market':data.eligible?<><button disabled={busy||!data.configured||version!==data.v} onClick={enrich}>{busy?'Reviewing…':'AI · check '+data.eligible+' evidence gaps'}</button> {data.configured?'One metered call for up to 12 top-grade names across the market, including hidden names. Only unmatched excerpts are sent.':'AI unavailable.'}</>:'No unmatched excerpts eligible for AI.'}</p>
   <b>{matched.length} matches</b>
   {!matched.length&&<p>No results. Reset the filters or check the EMA exclusions.</p>}
   {matched.slice(0,limit).map(({r,x,lead,score,priority,risks,points,ids,count,margin,checks})=><article className="tx-row" key={r.t}>
    <div className="tx-line"><span className="tx-rank">{score}</span><div style={{flex:1}}><b>{r.t} · {r.c}</b><br/>{r.fd} · {r.tier} · {PHASE[r.ph].label} {r.gd?'· Guidance '+r.gd:''} {isNew(r)?'· New beat':''}</div>
    {priority&&<b>Priority review</b>}<b>{count} drivers</b>
    {isTop(r.tier)?<button onClick={()=>review(r.t)}>Open result</button>:<a href={(market==='US'?'/us-':'/')+'earnings-opportunities?ticker='+encodeURIComponent(r.t)}>Earnings</a>}</div>
    <p>Sales {pct(r.sg)} · Profit {pct(r.pg)} · Margin Δ {margin??'—'} pp · CFO/PAT {x.cash??'—'} · ROCE {pct(x.roce)} · P/E {r.pe??'—'} · vs 200 EMA {pct(gate.data?.by.get(x.t))}</p>
    <div className="tx-line">{ids.map(id=><button key={id} aria-pressed={pattern===id} onClick={()=>choose(pattern===id?-1:id)}>{patterns[id]}</button>)}{!ids.length&&<span>No matched pattern in dated evidence</span>}
    {risks.map(w=><span className="tx-risk" key={w}>{w}</span>)}</div>
    {x.facts.some(f=>f.stage)&&<p>Latest dated milestone · {(()=>{const f=x.facts.filter(f=>f.stage).sort((a,b)=>b.date.localeCompare(a.date))[0];return f?.stage?f.date+' · '+stages[f.stage-1]:''})()}</p>}
    {lead&&<p>AI lead to verify · {patterns[lead.id]} · {x.gap?.date} · “{lead.text}”</p>}
    <details><summary>Evidence · {checks.length}/11 checks · score breakdown</summary>
     <p>{Object.entries(points).map(([k,v])=>k+' '+v).join(' · ')}</p>
     {x.url&&<a href={x.url} target="_blank" rel="noopener noreferrer">Open result filing ↗</a>}
     <div className="tx-line">{evidenceLabels.map((s,i)=><span className="tx-pill" key={s}>{checks.includes(i)?'✓':'—'} {s}</span>)}</div>
     {[...x.facts].sort((a,b)=>b.date.localeCompare(a.date)).map((f,i)=><div key={i} className="tx-source"><b>{f.date} · {f.source}</b> {f.stage&&<> · {f.stage}/10 {stages[f.stage-1]}</>}<p>{f.patterns.map(id=>patterns[id]).join(' · ')}</p>{f.text}</div>)}
    </details>
   </article>)}
   {matched.length>limit&&<button onClick={()=>more(n=>n+40)}>Show 40 more</button>}
  </>}
 </section>
}

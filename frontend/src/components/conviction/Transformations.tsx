'use client';
import {useStageTwo,StageTwoControl} from '@/components/StageTwoFilter';
import {BridgeDesk} from '../research/TestDesk';
import {useResearchRefresh} from './useResearchRefresh';
import {marketDate} from '@/lib/exchange-calendar';
import {decision,lanes,researchOrder} from '@/lib/conviction-decisions';
import {useAskScope} from '../useAskScope';
import {useCallback,useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {reviewGet} from '@/lib/review-fetch';
import {trend,symbolKey,finite,type Research,type ResearchAnswer,type Suggestion} from '@/lib/transformation-rank';
import {patterns,stages,evidenceLabels} from '@/lib/patterns';
import {PHASE,type ListItem,type BookMarket} from '@/lib/results-book';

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
   const gap=Number(((a[1]/a[2]-1)*100).toFixed(9));
   if(finite(gap))by.set(symbolKey(a[0]),gap);
  }
  if(!by.size)throw Error();
  const out={by,at:String(j.at)};
  cached.set(m,out);listeners.forEach(fn=>fn());return out;
 }).finally(()=>pending.delete(m));
 pending.set(m,p);return p;
}
export function useTrendGate(m:BookMarket,stageScope=''){
 const stage=useStageTwo(m,stageScope);
 const enabled=useSyncExternalStore(subscribe,()=>switches.get(m)??true,()=>true);
 const data=useSyncExternalStore(subscribe,()=>cached.get(m),()=>undefined);
 const [failed,setFailed]=useState(false),[attempt,retry]=useState(0);
 useResearchRefresh(()=>{if(failed)retry(n=>n+1)},failed?60000:300000);
 useEffect(()=>{
  let alive=true;
  const refresh=()=>{if(document.visibilityState!=='hidden')void snapshot(m).then(()=>{if(alive)setFailed(false)},()=>{if(alive)setFailed(true)})};
  refresh();const timer=setInterval(refresh,300000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[m,attempt]);
 const state=useCallback((t:string)=>{const gap=data?.by.get(symbolKey(t));return gap==null?'unknown' as const:gap>0?'above' as const:'below' as const},[data]);
 const pass=useCallback((t:string)=>(!enabled||state(t)==='above')&&stage.pass(t),[enabled,state,stage.pass]);
 return {stage,stageScope,enabled,state,pass,failed,data,retry:()=>retry(n=>n+1),toggle:()=>{switches.set(m,!enabled);listeners.forEach(fn=>fn())}};
}
type Gate=ReturnType<typeof useTrendGate>;
export function TrendControl({gate,symbols}:{gate:Gate;symbols:readonly string[]}){
 const [expanded,expand]=useState(false);
 const [band,setBand]=useState('Near EMA');
 const members=useMemo(()=>[...new Set(symbols.map(symbolKey).filter(Boolean))].filter(t=>gate.stage.pass(t)).map(t=>({t,gap:gate.data?.by.get(t)})).sort((a,b)=>(a.gap??Infinity)-(b.gap??Infinity)||a.t.localeCompare(b.t)),[symbols,gate.data,gate.stage.pass]);
 const bands:Record<string,typeof members>={
  'Near EMA':members.filter(({gap:g})=>finite(g)&&g>0&&g<=5),
  'Above 5%':members.filter(({gap:g})=>finite(g)&&g>5),
  'At or below':members.filter(({gap:g})=>finite(g)&&g<=0),
  'Unverified':members.filter(({gap:g})=>g==null),
 };
 return <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'6px 14px',padding:'10px 12px',border:'1px solid var(--mc-border-2)',borderRadius:10,fontSize:12,margin:'8px 0'}}>
  <label style={{cursor:'pointer',fontWeight:700}}><input type="checkbox" checked={gate.enabled} onChange={gate.toggle}/> Above 200 EMA</label>
  {gate.stageScope&&<StageTwoControl gate={gate.stage}/>}
  {gate.data?<><strong>{bands['Near EMA'].length+bands['Above 5%'].length} above</strong>
   <button type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'Hide EMA breakdown':'Review EMA distances'} · {bands['Near EMA'].length} within 5%</button>
   <span>Snapshot {gate.data.at.slice(0,10)}</span>
   {expanded&&<div style={{flexBasis:'100%'}}>
    <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{Object.entries(bands).map(([name,list])=><button type="button" key={name} aria-pressed={name===band} style={{fontWeight:name===band?800:400,textDecoration:name===band?'underline':'none'}} onClick={()=>setBand(name)}>{name} · {list.length}</button>)}</div>
    <p>Price vs daily EMA 200 before other filters. Near EMA means above by up to 5%. This breakdown leaves your results unchanged.</p>
    <div style={{maxHeight:160,overflow:'auto',display:'flex',gap:8,flexWrap:'wrap'}}>{bands[band].length?bands[band].map(({t,gap})=><span key={t} style={{padding:5,background:'var(--mc-bg-1)',borderRadius:5}}>{t} {finite(gap)?(gap>0?'+':'')+(Math.abs(gap)<.01&&gap!==0?gap.toPrecision(2):gap.toFixed(2))+'%':'—'}</span>):'No companies in this range.'}</div>
   </div>}
  </>:!gate.failed&&'Checking daily prices…'}
  {gate.failed&&<span role="alert">{gate.data?'Using saved prices.':'EMA unavailable. Turn off to see all.'} <button type="button" onClick={gate.retry}>Retry</button></span>}
 </div>;
}

import {journey,candidate,compare,fields,initial,ranges,restored,value,bounds,fits,csv,type Item,type Field,type Query} from '@/lib/transformation-view';
import {type ReactNode} from 'react';
const css=`
.tx .tx-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:7px;margin:6px 0}
.tx .tx-strip button{display:grid;gap:3px;align-content:start;text-align:left;padding:9px 10px;overflow-wrap:anywhere;border-radius:8px}
.tx .tx-strip b{font-size:16px;line-height:1.2}
.tx .tx-strip span{font-size:11px}
.tx .tx-strip button[aria-pressed=false]:enabled span{color:var(--mc-text-3)}
.tx .tx-strip button[aria-pressed=false]:enabled{background:var(--mc-bg-1)}
.tx .tx-strip button:disabled{opacity:.72}
.tx .tx-list{display:grid;gap:8px}
.tx .tx-brief{display:grid;grid-template-columns:minmax(105px,.7fr) minmax(200px,1.45fr) minmax(170px,1fr) minmax(215px,1.65fr);gap:8px 17px;align-items:start;overflow-wrap:anywhere;font-size:12px}
.tx .tx-brief>div{display:grid;gap:3px;align-content:start}
.tx .tx-brief strong{font-size:15px;line-height:1.3}
.tx .tx-brief .tx-tag{font-size:11px;color:var(--mc-text-3);font-weight:650}
.tx .tx-brief .tx-warning{color:var(--mc-warn,#ae6112);font-weight:700}
.tx .tx-brief .tx-source{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tx .tx-brief .tx-figures{grid-template-columns:1fr 1fr;gap:4px 8px}
.tx .tx-figures span{display:grid;gap:1px}
.tx .tx-figures b{font-size:14px}
.tx .tx-item{border:1px solid var(--mc-border-2);border-left:4px solid var(--mc-border-2);border-radius:8px;background:var(--mc-bg-0);padding:11px 12px;min-width:0}
.tx .tx-item[data-state=ready]{border-left-color:#14806a}
.tx .tx-item[data-state=early]{border-left-color:#367ad0}
.tx .tx-item[data-state=risk]{border-left-color:#cb690c}
.tx .tx-item .tx-actions{display:flex;flex-wrap:wrap;gap:5px 12px;align-items:center;margin-top:8px;font-size:12px}
.tx .tx-actions a,.tx .tx-item details a{color:var(--mc-info);text-decoration:underline}
.tx .tx-actions button{padding:4px 8px;font-weight:650}
.tx .tx-item summary{font-size:12px}
.tx details.tx-extra{border-top:1px solid var(--mc-border-2);margin:5px 0}
.tx .tx-source strong{font-size:inherit}
@media(max-width:890px){.tx .tx-brief{grid-template-columns:1fr 1.5fr}.tx .tx-strip{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:560px){.tx .tx-brief{display:flex;flex-direction:column;gap:9px}.tx .tx-brief>div{width:100%}.tx .tx-brief .tx-figures{grid-template-columns:repeat(4,minmax(0,1fr));background:var(--mc-bg-1);padding:6px;border-radius:5px}.tx .tx-figures small{font-size:10px}.tx .tx-strip button{padding:6px;font-size:12px}.tx .tx-strip span{font-size:10px}.tx .tx-brief .tx-name{display:flex;align-items:center;gap:4px 8px;flex-wrap:wrap}.tx .tx-item{padding:9px}.tx .tx-brief .tx-name small{flex-basis:100%}}

.tx .ladder{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px;margin:6px 0}
.tx .ladder span{text-align:center;border-radius:4px;padding:4px 0;font-weight:650;background:var(--mc-bg-1);color:var(--mc-text-3)}
.tx .ladder .hit{background:#12645b;color:white}
.tx .ladder .metricHit{background:#dbeafe;color:#1e40af}
.tx .proof-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:8px}
.tx .proof-grid>div{border:1px solid var(--mc-border-2);border-radius:8px;padding:9px}
.tx .proof-grid button{margin:2px}

.tx .steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:7px;margin:12px 0}
.tx .steps>div{background:var(--mc-bg-1);padding:10px;border-radius:8px;font-size:12px}
.tx .steps b{display:block;font-size:14px;margin:3px 0}
.tx .story{overflow-wrap:anywhere}
.tx .review{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(224px,100%),1fr));gap:6px;margin-block:8px}
.tx .review>div{border-left:3px solid var(--mc-border-2);background:var(--mc-bg-1);padding:7px 10px}
.tx .review b,.tx .review small{display:block}
.tx .review .attention{border-color:var(--mc-warn,#b65d00)}
.tx .review .ready{border-color:var(--mc-bullish,#178a65)}
.tx .review .excerpt{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.tx .story a{color:var(--mc-info);text-decoration:underline}
.tx .stats.compact button{flex:0 1 auto;padding:5px 10px;display:inline-flex;gap:6px;align-items:center}
.tx .stats.compact b{font-size:14px}
.tx .story strong{font-size:16px}
.tx .story .source{background:var(--mc-bg-1);padding:10px}

.tx{font-size:13px;font-variant-numeric:tabular-nums;line-height:1.5;min-width:0;color:var(--mc-text-1)}
.tx :is(input,select,button){border:1px solid var(--mc-border-2);background:var(--mc-bg-0);color:inherit;border-radius:7px;font:inherit;padding:6px 9px;min-width:0;max-width:100%}
.tx button:hover,.tx summary:hover{color:var(--mc-info)}.tx button[aria-pressed=true]{background:#12645b;color:white;border-color:#12645b}
.tx button:disabled{opacity:.55;cursor:default}.tx summary{cursor:pointer;font-weight:650;padding:7px 0}
.tx small,.tx .muted{color:var(--mc-text-3);font-size:12px}
.tx .line{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}
.tx .box{padding:12px;background:var(--mc-bg-0);border:1px solid var(--mc-border-2);border-radius:11px;margin:9px 0;min-width:0}
.tx .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:7px}
.tx .grid label{display:grid;gap:3px;font-size:12px}
.tx .grid label>*{width:100%;font-size:13px}
.tx .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:12px;align-items:start}
.tx .metric{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:10px 0;gap:10px 6px;border-block:1px solid var(--mc-border-2);margin:12px 0}
.tx .metric b{font-size:15px;display:block;overflow-wrap:anywhere}
.tx .badge{border-radius:6px;padding:3px 7px;background:var(--mc-bg-1);font-size:12px}
.tx .good{background:#dbf4eb;color:#08604f}.tx .bad{background:#fff0d9;color:#88420f}
.tx .number{font-size:21px;font-weight:700;letter-spacing:-.03em}
.tx .bar{display:flex;gap:2px;height:7px;border-radius:4px;overflow:hidden;background:var(--mc-bg-1)}
.tx .bar i{display:block;background:#147d72}
.tx .scroll{overflow:auto;max-height:68vh;border:1px solid var(--mc-border-2);border-radius:10px}
.tx table{border-collapse:separate;border-spacing:0;width:100%;font:inherit;text-align:right;white-space:nowrap}
.tx th,.tx td{padding:9px;border-bottom:1px solid var(--mc-border-2);background:var(--mc-bg-0)}
.tx th{position:sticky;top:0;background:var(--mc-bg-1);z-index:2;font-weight:650}
.tx th:first-child,.tx td:first-child{position:sticky;left:0;z-index:1;text-align:left;box-shadow:1px 0 var(--mc-border-2)}
.tx th:first-child{z-index:3}.tx th button,.tx td button{border:0;background:transparent;padding:2px 3px;font-weight:650}
.tx th[aria-sort]:not([aria-sort=none]){box-shadow:inset 0 -3px #14958c}
.tx .ticket{display:block;max-width:190px;overflow:hidden;text-overflow:ellipsis}
.tx .source{padding:5px 10px;margin:9px 0;border-left:3px solid #358e86;overflow-wrap:anywhere}
.tx .tools{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
.tx .stats button{flex:1 0 110px;display:grid;gap:2px;text-align:left;padding:9px}
.tx .stats b{font-size:18px}.tx .stats button[aria-pressed=true] small{color:white}
@media(max-width:600px){.tx .metric{grid-template-columns:repeat(3,minmax(0,1fr))}.tx .ticket{max-width:112px}.tx .stats button{flex:1 0 90px}.tx .box{padding:9px}.tx .grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
const columns=Object.keys(fields) as Field[];
const display=(a:Item,k:Field)=>{
 const v=value(a,k);
 if(typeof v==='string')return v||'—';
 if(!finite(v))return '—';
 if(k==='mc')return v.toLocaleString('en-US',{maximumFractionDigits:0});
 return String(+v.toFixed(2))+(fields[k].endsWith('%')?'%':'');
};
const metrics:Field[]=['sg','pg','margin','accel','cash','roce','pe','gap','rs','sx','pts','mc'];
function coverage(a:Item){
 return a.x.callTopics?.length&&!a.count?'Call evidence only · no scored driver':!a.x.dated?(a.x.undated?'Undated text only':'No recent dated text'):a.count?'Pattern found':'Read · no pattern matched';
}
function Ladder({a}:{a:Item}){
 const j=journey(a);
 const label=(n:number)=>a.milestones.includes(n)?'Dated disclosure':j.metrics.includes(n)?'Company figures only':'No match';
 return <div>
  <div className="line"><b>{a.filed} independent by filing</b> · {a.count} through latest evidence · {a.checks.length}/11 text checks</div>
  <div className="ladder">{stages.map((s,i)=><span key={s} className={a.milestones.includes(i+1)?'hit':j.metrics.includes(i+1)?'metricHit':''} title={s+' · '+label(i+1)} aria-label={s+' · '+label(i+1)}>{i+1}</span>)}</div>
  <details><summary>10 milestones · green disclosures, blue company figures</summary>
   <small>Separate initiatives can reach different stages. Blank steps have no match in the available evidence.</small>
   {stages.map((s,i)=>{
    const f=j.facts.find(f=>f.observed?.includes(i+1)||f.stage===i+1);
    return <div key={s} className="source"><b>{i+1} · {s}</b> · {label(i+1)}
     {f&&<div>{f.date} · {f.source} · {f.text} {f.url&&<a href={f.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}</div>}
     {j.metrics.includes(i+1)&&<div>{a.r.fd} · {i===6?'Sales growth Δ '+display(a,'accel'):'Operating margin Δ '+display(a,'margin')} pp</div>}
    </div>
   })}
   <div className="line">{evidenceLabels.map((s,i)=><span className={'badge '+(a.checks.includes(i)?'good':'')} key={i}>{a.checks.includes(i)?'✓ ':'— '}{s}</span>)}</div>
  </details>
  {j.reasons.length>0&&<small>Outside priority · {j.reasons.join(' · ')}</small>}
 </div>
}
function LazyDetails({summary,children,className}:{summary:ReactNode;children:ReactNode;className?:string}){
 const [expanded,setExpanded]=useState(false);
 return <details className={className} onToggle={e=>setExpanded(e.currentTarget.open)}><summary>{summary}</summary>{expanded&&children}</details>;
}
function PeerMap({rows,choose,inspect}:{rows:Item[];choose:(id:number)=>void;inspect:(ticker:string)=>void}){
 const peers=useMemo(()=>patterns.map((_,id)=>rows.filter(a=>journey(a).topics.includes(id)).sort((a,b)=>Number(b.ids.includes(id))-Number(a.ids.includes(id))||b.filed-a.filed||b.score-a.score)),[rows]);
 return <details className="box"><summary>Company map · {peers.filter(list=>list.length).length}/15 transformations with leads</summary>
  <p>Each company can appear in several groups. Select a ticker to see all its changes. A disclosure match is a text signal. A project or notice alone earns no driver points.</p>
  <div className="proof-grid">{peers.map((list,id)=><div key={id}>
   <button disabled={!list.length} onClick={()=>choose(id)}><b>{id+1} · {patterns[id]}</b> ({list.length})</button>
   <div><small>{list.filter(a=>a.ids.includes(id)).length} disclosure matches</small></div>
   {list.slice(0,5).map(a=><button key={a.r.t} onClick={()=>inspect(a.r.t)} title={journey(a).title}>{a.r.t} · {a.ids.includes(id)?'text':'lead'} · {journey(a).topics.length} themes</button>)}
   {list.length>5&&<button onClick={()=>choose(id)}>View all {list.length} →</button>}
  </div>)}</div>
 </details>
}
function Brief({a,choose}:{a:Item;choose?:(i:number)=>void}){
 const j=journey(a),{r,x}=a;
 const source=j.latestSource;
 const heading=j.latestKind==='Notice'?'Unconfirmed notice':j.latestKind==='Project'?'Project update':j.latestKind==='Disclosure'?'Disclosure match':j.level;
 const names=(ids:number[])=>ids.map(id=>patterns[id]).join(' · ');
 const profit=r.turn==='profit'?'Back to profit':r.turn?'Loss':display(a,'pg');
 const flags=[...new Set([...a.risks,...j.economics.gaps])];
 return <div className="story">
  <div className="line"><strong>{j.title}</strong>{a.changed&&<span className={j.blocked?'badge bad':'badge'}>New disclosure</span>}
   {j.after&&<span className="badge bad">After results</span>}</div>
  <div className="review">
   <div>
    <small>{heading} {j.event&&' · '+j.event}</small>
    <b>{a.filed} independent by filing · {a.count} now</b>
    {source?<><span className="excerpt">{source.text}</span>{source.url&&<a href={source.url} target="_blank" rel="noopener noreferrer">Original source ↗</a>}</>:<span>{coverage(a)}</span>}
   </div>
   <div className={j.economics.pass?'ready':'attention'}>
    <small>Economics · {j.economics.pass?'Thresholds met':'Check gaps'} · {r.fd}</small>
    <b>Sales {display(a,'sg')} · Profit {profit}</b>
    <div>{r.fin?'Separate financial-sector checks':<>CFO/PAT {display(a,'cash')}{finite(x.cash)?'×':''} · ROCE {display(a,'roce')}</>}</div>
    <div>P/E {display(a,'pe')} · Margin Δ {display(a,'margin')} pp</div>
    {j.economics.gaps.length>0&&<b>{j.economics.gaps[0]}</b>}
   </div>
   <div className={a.risks.length?'attention':''}>
    <small>Next check</small>
    {a.risks.length>0&&<span className="badge bad">{a.risks[0]}</span>}
    <b>{j.follow}</b><small>{j.caveat}</small>
   </div>
  </div>
  {j.filedTopics.length>0&&<div>By filing · {names(j.filedTopics)}</div>}
  {j.laterTopics.length>0&&<div>Later disclosures · {names(j.laterTopics)}</div>}
  {j.leadTopics.length>0&&<div>Leads only · {names(j.leadTopics)} · no driver points</div>}
  {flags.length>1&&<div className="line">{flags.slice(1).map(w=><span className="badge bad" key={w}>{w}</span>)}</div>}
  <details>
   <summary>Evidence timeline and thresholds · {j.events.length} dated records · {a.checks.length}/11 text checks</summary>
   <Timeline a={a} choose={choose}/>
  </details>
 </div>
}
function CallTopics({a}:{a:Item}){
 const {call,callTopics}=journey(a);
 if(!call.length)return null;
 return <div className="source">
   <b>{callTopics.length} of 15 {call.some(c=>c.state==='lead')?'call or presentation':'call'} patterns · no driver points</b>
   <div><small>Call reports, plans and text leads count once per pattern. Text leads can include presentations. Risk alone adds no match.</small></div>
   {call.map((item,i)=><div key={i} style={{paddingBlock:4}}>
    <b>{patterns[item.id]} · {item.state==='reported'?'Reported':item.state==='plan'?'Planned':item.state==='risk'?'Risk':'Text lead'}</b>
    <div>{item.text}</div>
    <small>{item.date} · {item.url?<a href={item.url} target="_blank" rel="noopener noreferrer">{item.source} ↗</a>:item.source}</small>
   </div>)}
 </div>;
}
function Timeline({a,choose}:{a:Item;choose?:(i:number)=>void}){
 const j=journey(a),{r}=a;
 return <div className="story">
   <CallTopics a={a}/>
   <small>Newest first. Project and notice dates can coincide with a disclosure. Only independent disclosure matches count as drivers.</small>
   {j.events.filter(e=>!e.kind.startsWith('Call ')).map((e,i)=><div className="source" key={i}>
    <b>{e.date} · {e.kind==='Notice'?'Unconfirmed notice':e.kind}</b> · {e.source.source}
    {a.filing&&<span> · {e.date>a.filing?'After results':e.date===a.filing?'Filing day':'Before results'}</span>}
    <div>{e.source.text}</div>
    {e.source.url&&<a target="_blank" rel="noopener noreferrer" href={e.source.url}>Source ↗</a>}
   </div>)}
   {j.projects.map((p,i)=><div key={i} className="source"><b>{p.product} · {p.stage}</b>
    <div>{[p.amount,p.scale,p.use!=null?'Utilisation '+p.use+'%':'',p.due?'Target '+p.due:'',p.delays?p.delays+' delays':''].filter(Boolean).join(' · ')}</div>
    <small>{p.source} · {p.first} → {p.date}</small> {p.url&&<a href={p.url} target="_blank" rel="noopener noreferrer">Project source ↗</a>}</div>)}
   <Ladder a={a}/>
   <div>Sales acceleration {display(a,'accel')} pp · Debt/equity {display(a,'de')} · Forensic {display(a,'forensic')} · Pledge {display(a,'pledge')}</div>
   <div>Valuation hurdle · {j.hurdle==null?'EPS hurdle unknown':j.hurdle.toFixed(1)+'% EPS CAGR for 3× in five years at '+Math.min(30,r.pe!)+'× exit P/E'}</div>
   <small>Thresholds require sales growth ≥15%, profit growth ≥20%, CFO/PAT ≥0.8×, ROCE ≥15% and positive P/E ≤50×. Check incremental ROIC separately.</small>
  {choose&&j.topics.length>0&&<div className="line">Find peers {j.topics.map(i=><button key={i} onClick={()=>choose(i)}>{patterns[i]} ↗</button>)}</div>}
 </div>
}

function FirstLook({a}:{a:Item}){
 const j=journey(a),d=decision(a);
 return <section aria-label="First in current order" style={{background:'var(--mc-bg-1)',borderLeft:'4px solid '+(j.blocked?'#c16918':'#14806a'),borderRadius:9,padding:'10px 12px',marginTop:8,overflowWrap:'anywhere'}}>
  <div style={{display:'flex',gap:'4px 12px',alignItems:'center',flexWrap:'wrap'}}>
   <button type="button" onClick={()=>document.getElementById('thesis-'+a.r.t)?.scrollIntoView({block:'start'})}><b>{a.r.t} ↓</b></button>
   <strong>{j.bucket} · {d.theme}</strong><span>{d.source} {j.event}</span>
  </div>
  <div style={{marginTop:4}}>Sales {display(a,'sg')} YoY · {a.r.turn?a.r.turn==='profit'?'Back to profit':'Loss':'Profit '+display(a,'pg')+' YoY'} · {d.caution}</div>
 </section>;
}
function QuickThesis({a}:{a:Item}){
 const j=journey(a),d=decision(a),r=a.r;
 const signed=(x:number|null|undefined,unit:string)=>finite(x)?(x>0?'+':'')+(+x.toFixed(2))+unit:'—';
 const topics=j.filedTopics.map(i=>patterns[i]);
 const figures=[
  ['Sales YoY',signed(r.sg,'%')],
  ['Profit YoY',r.turn==='profit'?'Recovery':r.turn?'Loss':signed(r.pg,'%')],
  [r.fin?'P/E':'Margin Δ',r.fin?finite(r.pe)?r.pe+'×':'—':signed(a.margin,' pp')],
  [r.fin?'vs index':'CFO/PAT',r.fin?signed(r.sx,' pp'):finite(a.x.cash)?display(a,'cash')+'×':'—'],
 ];
 return <div className="tx-brief">
   <div className="tx-name">
    <strong>{r.t}</strong>
    <b>{j.bucket}</b>
    <span>{a.score}/100 research</span>
    <small>{r.tier} · {r.pts} pts</small>
    <small>{r.q&&r.q+' · '}{r.fd}</small>
   </div>
   <div>
    <span className="tx-tag">{d.source} {j.event} {j.after&&' · After results'}</span>
    <strong>{d.theme}</strong>
    {j.latestSource&&<span className="tx-source">{j.latestSource.text}</span>}
    {topics.length>0&&<small>By filing · {topics.slice(0,2).join(' · ')}{topics.length>2?' +'+(topics.length-2):''}</small>}
    <span>{a.filed} independent by filing · {a.count} now</span>
    {!!j.call.length&&<small>{j.callTopics.length}/15 {j.callCounts.lead?'call or presentation':'call'} patterns · {j.callCounts.reported} reported · {j.callCounts.plan} planned{j.callCounts.lead?' · '+j.callCounts.lead+' text lead'+(j.callCounts.lead===1?'':'s'):''} · {j.callCounts.risk} risk{j.callCounts.risk===1?'':'s'}</small>}
   </div>
   <div className="tx-figures">{figures.map(([k,v])=><span key={k}><small>{k}</small><b>{v}</b></span>)}</div>
   <div>
    <span className={'tx-tag'}>What to check next</span>
    <b className={d.flag?'tx-warning':''}>{d.caution}</b>
    <span>{j.follow}</span>
    {!r.fin&&<small>ROCE {display(a,'roce')} · P/E {finite(r.pe)?r.pe+'×':'—'} · Sales Δ {signed(d.pace,' pp')}</small>}
   </div>
 </div>;
}

function Card({a,market,pick,checked,full}:{a:Item;market:BookMarket;pick:()=>void;checked:boolean;full:(r:ListItem,close:()=>void)=>ReactNode}){
 const {r,x,score,signals,risks,lead}=a;
 const [expanded,expand]=useState(false);
 const facts=[...x.facts].sort((a,b)=>b.date.localeCompare(a.date));
 const milestone=facts.find(f=>f.stage);
 const pending=metrics.filter(k=>!finite(value(a,k)));
 return <article className="box" style={{margin:0}}>
  <div className="line"><strong style={{fontSize:17}}>{r.t}</strong><span className="badge">{r.tier}</span>{a.fresh&&<span className="badge good">New beat</span>}
   <button style={{marginLeft:'auto'}} aria-pressed={checked} onClick={pick}>{checked?'Selected':'Compare'}</button></div>
  <b>{r.c}</b><div className="muted">{[r.sec,r.q,r.fd].filter(Boolean).join(' · ')}</div>
  <div className="line"><span className="number">{score}</span><small>/100 research</small><b>{a.count} driver{a.count===1?'':'s'}</b><span className="badge">{PHASE[r.ph].label}</span>{a.priority&&<b>Priority review</b>}</div>
  <div className="bar"><i style={{width:score+'%'}}/></div>
  <div className="metric">{metrics.map(k=><div key={k}><small>{k==='mc'?(market==='IN'?'Cap ₹ Cr':'Cap $M'):fields[k]}</small><b>{display(a,k)}</b></div>)}</div>
  <b>Reported changes</b>
  <div className="line">{signals.length?signals.map(s=><span className="badge good" key={s}>{s}</span>):<small>No positive change met the selected thresholds.</small>}</div>
  {journey(a).active&&<Brief a={a}/>}
  <b>Scored disclosures</b>
  <div className="line">{a.ids.length?a.ids.map(i=><span className="badge" key={i}>{patterns[i]}</span>):<small>{coverage(a)} · {x.dated??0} dated excerpts</small>}</div>
  {milestone?.stage&&<p>Latest milestone · {milestone.date} · {stages[milestone.stage-1]}</p>}
  {lead&&<p>AI suggestion to verify · {patterns[lead.id]} · {x.gap?.date} · “{lead.text}”</p>}
  <b>Review next</b>
  <div className="line">{risks.map(w=><span key={w} className="badge bad">{w}</span>)}{!risks.length&&<small>{PHASE[r.ph].note}</small>}</div>
  {!!r.miss?.length&&<div>{r.ok==='unknown'?'Unverified':'Preset checks'} · {r.miss.join(' · ')}</div>}
  {!!pending.length&&<small>Unavailable · {pending.map(k=>fields[k]).join(', ')}</small>}
  <details><summary>Evidence and score · {a.checks.length}/11 text checks</summary>
   <div className="line">{Object.entries(a.points).map(([k,v])=><span className="badge" key={k}>{k} {v}</span>)}</div>
   <div>{x.dated??0} dated excerpts · {x.undated??0} undated · {x.expired??0} outside one year</div>
   <div className="line">{evidenceLabels.map((s,i)=><span className={'badge '+(a.checks.includes(i)?'good':'')} key={i}>{a.checks.includes(i)?'✓ ':'— '}{s}</span>)}</div>
   {facts.map((f,i)=><div className="source" key={i}><b>{f.date} · {f.source}</b>{f.stage&&<> · {f.stage}/10 {stages[f.stage-1]}</>}<div>{f.patterns.map(id=>patterns[id]).join(' · ')}</div>{f.text} {f.url&&<a href={f.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}</div>)}
   {x.gap&&<p>Unclassified excerpt · {x.gap.date} · {x.gap.text}</p>}
  </details>
  <div className="line"><button onClick={()=>expand(!expanded)} aria-expanded={expanded}>{expanded?'Close result':'Open result & entry plan'}</button>
   {x.url&&<a href={x.url} target="_blank" rel="noopener noreferrer">Result filing ↗</a>}</div>
  {expanded&&full(r,()=>expand(false))}
 </article>
}
const groups:Record<string,(a:Item)=>boolean>={
 'Shortlist':a=>journey(a).active,
 ...Object.fromEntries(lanes.map(bucket=>[bucket,(a:Item)=>journey(a).active&&journey(a).bucket===bucket])),
 'New disclosures':a=>a.changed,
 'Call patterns':a=>journey(a).callTopics.length>0,
 'Call risks':a=>journey(a).call.some(s=>s.state==='risk'),

 'Economics pass':a=>journey(a).economics.pass,
 'Economic gaps':a=>!journey(a).economics.pass,
 'Notice only':a=>journey(a).level==='Notice only',
 '3+ by filing':a=>a.filed>=3,
 'Orders or first sales':a=>a.milestones.some(i=>i===5||i===6),
 'Repeat demand':a=>a.milestones.includes(9)||a.ids.includes(12),
 'After results':a=>journey(a).after,
 'Capacity':a=>journey(a).topics.includes(4),
 'Multiple themes':a=>journey(a).topics.length>=2,


 All:()=>true,'3+ drivers':a=>a.count>=3,'Pattern found':a=>a.count>0,
 'Growth + margin':a=>a.signals.includes('Sales + profit growth')&&a.signals.includes('Margin expanded'),
 'New beats':a=>a.fresh,'No dated text':a=>!a.x.dated&&!a.x.callTopics?.length,'AI leads':a=>!!a.lead,
};
export function Transformations({market,rows,gate,isNew,version,lastDay,full,cardsOnly=false,refreshBook}:{refreshBook?:()=>void;market:BookMarket;rows:ListItem[];gate:Gate;isNew:(r:ListItem)=>boolean;version:string;lastDay?:string|null;full:(r:ListItem,close:()=>void)=>ReactNode;cardsOnly?:boolean}){
 const [q,setQ]=useState(initial),[group,setGroup]=useState('Shortlist'),[limit,more]=useState(40);
 const [mode,setMode]=useState(cardsOnly?'Detailed cards':'Theses'),[selected,select]=useState<string[]>([]),[focus,open]=useState('');
 const [order,orderBy]=useState('Research order');
 const [linked,setLinked]=useState('');
 useEffect(()=>{
  const u=new URLSearchParams(location.search),t=symbolKey(u.get('ticker')??'');
  if(!cardsOnly&&t&&u.get('view')==='analytics'){setQ({...initial,q:t});setGroup('All');setLinked(t);open(t)}
 },[cardsOnly]);
 const [busy,setBusy]=useState(false),[notice,say]=useState('');
 const saveKey='mc:research:filters:v2:'+market;
 const update=(patch:Partial<Query>)=>{if('q' in patch)setLinked('');setQ(old=>({...old,...patch}));more(40);open('');say('')};
 const reset=()=>{update(initial);setGroup('All');orderBy('Research order')};
 const toggle=(i:number)=>update({ids:q.ids.includes(i)?q.ids.filter(id=>id!==i):[...q.ids,i]});
 const [response,setData]=useState<(ResearchAnswer&{market:BookMarket})|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
 const data=response?.market===market?response:null;
 const url='/api/v1/results-transformations';
 const aligned=data?.v===version?data:null;
 useResearchRefresh(()=>retry(n=>n+1),error||data&&!aligned?60000:300000);
 useEffect(()=>{
  if(data&&!aligned)refreshBook?.();
 },[data,aligned,refreshBook]);
 useEffect(()=>{
  const ctrl=new AbortController();
  void reviewGet(url+'?market='+market+'&v='+encodeURIComponent(version),ctrl.signal,'no-cache',{timeoutMs:30000}).then(async r=>{
   const j=await r.json();if(!r.ok||j?.market&&j.market!==market||!Array.isArray(j?.rows)||!j.rows.every((row:Research)=>typeof row?.t==='string'&&Array.isArray(row.facts))||!Array.isArray(j.warnings))throw Error(j?.error||'No evidence response.');
   if(!ctrl.signal.aborted){setData({...j,market});setError('')}
  }).catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message))});
  return ()=>ctrl.abort();
 },[market,version,attempt]);
 async function enrich(){
  if(!data||busy)return;
  setBusy(true);setError('');
  try{
   const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,v:data.v,at:data.at,count:data.eligible,batchId:data.batchId}),signal:AbortSignal.timeout(95000)});
   const j=await r.json();
   if(!r.ok||!Array.isArray(j?.ai))throw Error(j?.error||'Invalid AI response.');
   setData(old=>old===data?{...old,eligible:0}:old);retry(i=>i+1);
  }catch(e){setError(e instanceof Error?e.message:'Review interrupted.')}finally{setBusy(false)}
 }
 const all=useMemo(()=>{
  if(!aligned)return [];
  const by=new Map(aligned?.rows.map(r=>[r.t,r])),ai=new Map<string,Suggestion>(aligned?.ai?.map(a=>[a.t,a]));
  return rows.map(r=>{
   const t=symbolKey(r.t),x=by.get(t)??{t,cash:null,roce:null,url:null,facts:[]};
   return candidate(r,x,gate.data?.by.get(t),isNew(r),ai.get(t),lastDay);
  });
 },[rows,aligned,gate.data,isNew,lastDay]);
 const pool=useMemo(()=>{
  if(cardsOnly)return all;
  const now=Date.parse(marketDate(market,new Date()));
  return all.filter(a=>(!linked||symbolKey(a.r.t)===linked)&&fits(a,q,now)).sort((a,b)=>compare(a,b,q.sort,q.asc));
 },[q,all,cardsOnly,market,linked]);
 const matched=useMemo(()=>{
  if(cardsOnly)return pool;
  const list=pool.filter(groups[group]);
  if(mode!=='Theses'||order==='Column order')return list;

  return list.sort((a,b)=>{
   const l=journey(a),r=journey(b);
   if(order==='Independent drivers')return b.filed-a.filed||b.count-a.count||b.score-a.score;
   if(order==='Newest disclosure')return r.event.localeCompare(l.event);
   if(order==='Lowest EPS hurdle')return (l.hurdle??Infinity)-(r.hurdle??Infinity);
   return researchOrder(a,b);
  });
 },[pool,group,mode,order,cardsOnly]);
 useAskScope(market,matched.map(a=>a.r),matched.some(a=>a.r.t===focus)?focus:undefined,cardsOnly?null:{
  label:'Transformation analytics · '+group,asOf:aligned?.at??undefined,
  facts:{qualified:matched.filter(a=>a.top).length,graded:matched.length,incomplete:!aligned||!!error||!!aligned.warnings.length,
    cuts:matched.filter(a=>a.r.gd==='lowered').map(a=>a.r.t),
    values:matched.map(({r,x})=>({t:r.t,pts:r.pts,pg:r.turn?undefined:r.pg,sg:r.sg,sx:r.sx,om:r.fin?undefined:r.om,cash:r.fin?undefined:x.cash??undefined})),
    research:matched.map(a=>({t:a.r.t,patterns:a.ids.map(id=>patterns[id]),ready:a.priority,summary:a.score+'/100 research · '+a.filed+' drivers by filing · '+journey(a).bucket+' · '+journey(a).reasons.join(', '),next:journey(a).follow}))}
 });
 const chosen=selected.map(t=>all.find(a=>a.r.t===t)).filter((a):a is Item=>!!a);
 const pick=(t:string)=>{
  if(selected.includes(t))select(selected.filter(s=>s!==t));
  else if(chosen.length<4)select([...chosen.map(a=>a.r.t),t]);
  else say('Select up to four companies. Remove one to add another.');
 };
 const detail=matched.find(a=>a.r.t===focus);
 const card=(a:Item)=><Card key={a.r.t} a={a} market={market} pick={()=>pick(a.r.t)} checked={selected.includes(a.r.t)} full={full}/>;
 const sortBy=(k:Field)=>update({sort:k,asc:q.sort===k?!q.asc:k==='t'||k==='pe'});
 const download=()=>{
  const link=document.createElement('a'),url=URL.createObjectURL(new Blob(['\ufeff',csv(matched,market)],{type:'text/csv;charset=utf-8'}));
  link.href=url;link.download=market+'-transformation-research.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 };
 const save=()=>{try{localStorage.setItem(saveKey,JSON.stringify({q,group,mode,order}));say('Screen saved on this device.')}catch{say('Device storage unavailable.')}};
 const restore=()=>{try{
  const prefs=JSON.parse(localStorage.getItem(saveKey)||'null');
  if(!prefs)return say('No screen saved for this market.');
  update(restored(prefs.q));setGroup(Object.prototype.hasOwnProperty.call(groups,prefs.group)?prefs.group:'All');setMode(['Theses','Detailed cards','Table'].includes(prefs.mode)?prefs.mode:'Theses');orderBy(prefs.order||'Research order');
 }catch{say('Could not load saved filters.')}};
 const switchGroup=(k:string)=>{setGroup(k);more(40);open('')};
 const laneMap=useMemo(()=>lanes.map(k=>{
  const items=pool.filter(groups[k]).sort(researchOrder);
  return {k,items};
 }),[pool]);
 const core=['All','Shortlist','New disclosures','Call patterns','Economics pass','Notice only'];
 const groupButton=(k:string)=><button type="button" key={k} aria-pressed={group===k} onClick={()=>switchGroup(k)}><b>{pool.filter(groups[k]).length}</b>{k}</button>;
 const sectors=useMemo(()=>[...new Set(all.map(a=>a.r.sec).filter((s):s is string=>!!s))].sort(),[all]);
 return <section className="tx"><style>{css}</style>
 {error&&<p role="alert">{error} {aligned?'Showing the last successful review. ':''}Retrying automatically. <button onClick={()=>retry(i=>i+1)}>Retry data</button></p>}
 {data&&!aligned&&<p role="status">Earnings changed. Evidence will refresh automatically. <button onClick={()=>retry(i=>i+1)}>Retry now</button></p>}
 {!data&&!error&&<p role="status">Matching company disclosures and results…</p>}
 {data?.warnings?.map(w=><p key={w} className="bad">{w}</p>)}
 {aligned&&<>
 {!cardsOnly&&<>
  <div className="line"><strong className="number">Transformation analytics</strong>
    <button className="tools" onClick={reset}>Reset filters</button></div>
  <div className="muted">{all.length} earnings results {gate.stage.enabled?"in Stage 2 ":""}{gate.enabled?'above EMA 200':'with EMA filter off'} · {all.filter(a=>a.top).length} top grades · {data?all.filter(a=>a.x.dated||a.x.callTopics?.length).length+' with dated text':'Checking text'} · {data?.checkedAt?'Checked '+new Date(data.checkedAt).toLocaleString():''}{data?.at?' · Text archive '+data.at.slice(0,10):''}. {lastDay?'New disclosures are dated after '+lastDay+'.':''}</div>
  {market==='IN'&&<BridgeDesk rows={matched.map(a=>a.r)} at={aligned.at??'Evidence time unavailable'} show={t=>{update({...initial,q:t});setGroup('All');setMode('Theses');open(t)}}/>}
  {mode==='Theses'&&matched.length>0&&<FirstLook a={matched[0]}/>}
  {aligned&&<section aria-label="Transformation decisions">
   <div className="tx-strip">{laneMap.map(({k,items})=><button type="button" key={k} disabled={!items.length&&group!==k} aria-pressed={group===k} onClick={()=>switchGroup(group===k?'Shortlist':k)}>
    <b>{items.length}</b>{k}<span>{items.slice(0,2).map(a=>a.r.t).join(' · ')||'None'}</span>
   </button>)}</div>
   <small>{pool.filter(groups.Shortlist).length} shortlisted after filters · Each appears once above. Select a group to review its evidence.</small>
  </section>}
  <div className="line stats compact">{core.filter(k=>k===group||k==='All'||k==='Shortlist'||pool.some(groups[k])).map(groupButton)}
   {!core.includes(group)&&!lanes.some(k=>k===group)&&groupButton(group)}
  </div>
  <div>
   <div className="line"><input type="search" style={{flex:'1 1 220px'}} aria-label="Search companies" placeholder="Ticker, sector, pattern or comma-separated list" value={q.q} onChange={e=>{update({q:e.target.value});if(group==='Shortlist')setGroup('All')}}/>
    <select aria-label="Review filter" value={group} onChange={e=>switchGroup(e.target.value)}>{Object.entries(groups).map(([k,test])=><option key={k} value={k}>{k} ({pool.filter(test).length})</option>)}</select>
   </div>
   <LazyDetails className="tx-extra" summary={<>Refine and compare · All 15 transformations {q.ids.length?' · '+q.ids.length+' selected':''}</>}>
  <div className="line"><button onClick={save}>Save screen</button><button onClick={restore}>Load saved</button></div>
  {aligned&&<PeerMap rows={all} choose={id=>{update({...initial,ids:[id]});setGroup('All');setMode('Theses')}} inspect={t=>{update({...initial,q:t});setGroup('All');setMode('Theses');open(t);requestAnimationFrame(()=>document.getElementById('thesis-'+t)?.scrollIntoView({block:'start'}))}}/>}
   <div className="line">
    <select aria-label="Grade" value={q.tier} onChange={e=>update({tier:e.target.value})}><option value="">All grades</option><option value="Top">Conviction grades</option>{['BLOCKBUSTER','STRONG','MIXED','AVOID'].map(k=><option key={k}>{k}</option>)}</select>
    <select aria-label="Sector" value={q.sector} onChange={e=>update({sector:e.target.value})}><option value="">All sectors</option>{sectors.map(k=><option key={k}>{k}</option>)}</select>
    <select aria-label="Phase" value={q.phase} onChange={e=>update({phase:e.target.value})}><option value="">All phases</option>{Object.entries(PHASE).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select>
    <select aria-label="Risk" value={q.risk} onChange={e=>update({risk:e.target.value})}><option value="">All risks</option><option value="clear">No listed flags</option><option value="flagged">Has risk flags</option><option value="pass">Preset passed</option></select>
   </div>
   <details><summary>Advanced filters · {ranges.filter(k=>q.numbers[k]).length} numeric limits</summary>
    <div className="grid">
     <label>Result age<select value={q.days} onChange={e=>update({days:e.target.value})}><option value="">Full season</option>{[7,14,30,60,90].map(d=><option key={d} value={d}>{d} days</option>)}</select></label>
     <label>Reported change<select value={q.signal} onChange={e=>update({signal:e.target.value})}><option value="">Any change</option>{['Margin expanded','Sales accelerated','Guidance raised','Back to profit','Sales + profit growth'].map(k=><option key={k}>{k}</option>)}</select></label>
     <label>Evidence and economics<select value={q.coverage} onChange={e=>update({coverage:e.target.value})}><option value="">Any coverage</option><option value="economic">Economics pass</option><option value="gap">Economic gaps</option><option value="notice">Any notice</option><option value="noticeOnly">Unconfirmed notice only</option><option value="later">Post-result driver</option><option value="missing">No dated text</option><option value="checked">Read without match</option><option value="undated">Has undated excerpts</option></select></label>
     <label>Stage<select value={q.stage} onChange={e=>update({stage:e.target.value})}><option value="">All milestones</option>{stages.map((s,i)=><option key={s} value={i+1}>{i+1} · {s}</option>)}</select></label>
     {ranges.map(k=><label key={k}>{bounds[k]}{k==='mc'?(market==='IN'?' ₹ Cr':' $M'):''}<input type="number" step="any" placeholder="Any" value={q.numbers[k]??''} onChange={e=>update({numbers:{...q.numbers,[k]:e.target.value}})}/></label>)}
    </div><small>Active numeric limits exclude unknown values. Sales Δ compares the latest two YoY growth rates in percentage points.</small>
   </details>
   <details><summary>Explore all 15 transformations · {q.ids.length} selected</summary>
    <div className="line"><button aria-pressed={!q.join} onClick={()=>update({join:false})}>Match any</button><button aria-pressed={q.join} onClick={()=>update({join:true})}>Match all</button></div>
    <div className="grid">{patterns.map((p,i)=><button key={p} aria-pressed={q.ids.includes(i)} onClick={()=>toggle(i)}>{p} · {all.filter(a=>journey(a).topics.includes(i)).length}</button>)}</div>
    <small>Topics include preliminary filings, projects and unscored call evidence. Only scored disclosures earn driver points.</small>
   </details>
   </LazyDetails>
   <div className="line">
    {(['tier','sector','phase','risk'] as const).map(k=>q[k]&&<button key={k} onClick={()=>update({[k]:''})}>{k} · {q[k]} ×</button>)}
    {q.ids.map(i=><button key={i} onClick={()=>toggle(i)}>{patterns[i]} ×</button>)}
    {ranges.filter(k=>q.numbers[k]).map(k=><button key={k} onClick={()=>update({numbers:{...q.numbers,[k]:''}})}>{bounds[k]} {q.numbers[k]} ×</button>)}
    {(['stage','days','coverage','signal'] as const).map(k=>q[k]&&<button key={k} onClick={()=>update({[k]:''})}>{k} · {q[k]} ×</button>)}
   </div>
  </div>
 </>}
 {linked&&!all.some(a=>symbolKey(a.r.t)===linked)&&<p role="status">{linked} is outside these results. {gate.enabled||gate.stage.enabled?'Check the active trend filters above.':''}</p>}
 <div className="line"><b aria-live="polite">{matched.length} {matched.length===1?'match':'matches'}</b>
 {!cardsOnly&&<>
  {mode==='Theses'&&<select aria-label="Thesis order" value={order} onChange={e=>orderBy(e.target.value)}>{['Research order','Independent drivers','Newest disclosure','Lowest EPS hurdle','Column order'].map(k=><option key={k}>{k}</option>)}</select>}
  {(mode!=='Theses'||order==='Column order')&&<><select value={q.sort} aria-label="Sort results" onChange={e=>sortBy(e.target.value as Field)}>{columns.map(k=><option key={k} value={k}>{fields[k]}</option>)}</select>
  <button onClick={()=>sortBy(q.sort)}>{q.asc?'Ascending ↑':'Descending ↓'}</button></>}
  {['Theses','Table','Detailed cards'].map(k=><button key={k} aria-pressed={mode===k} onClick={()=>{setMode(k);open('')}}>{k}</button>)}
 </>}
 <div className="tools"><button disabled={!matched.length} onClick={download}>Export filtered CSV</button></div></div>
 {notice&&<p role="status">{notice}</p>}
 {chosen.length>0&&<div className="box">
  <div className="line"><b>Compare · {chosen.length}/4</b>{chosen.map(a=><button key={a.r.t} onClick={()=>pick(a.r.t)}>{a.r.t} ×</button>)}<button onClick={()=>select([])}>Clear comparison</button></div>
  {chosen.length>1&&<div className="scroll"><table><thead><tr><th>Measure</th>{chosen.map(a=><th key={a.r.t}>{a.r.t}</th>)}</tr></thead><tbody>
   {columns.filter(k=>k!=='t').map(k=><tr key={k}><td>{fields[k]}</td>{chosen.map(a=><td key={a.r.t}>{display(a,k)}</td>)}</tr>)}
   {['Drivers','Flags','Changes','All themes','Milestones','Review next'].map((l,i)=><tr key={l}><td>{l}</td>{chosen.map(a=><td key={a.r.t} style={{whiteSpace:'normal',minWidth:140}}>{[a.ids.map(id=>patterns[id]),a.risks,a.signals,journey(a).topics.map(id=>patterns[id]),a.milestones.map(n=>stages[n-1]),[journey(a).follow]][i].join(' · ')||'—'}</td>)}</tr>)}
  </tbody></table></div>}
 </div>}
 {!matched.length&&<p>No results in this selection. {cardsOnly?'Check the list filters above.':<button onClick={reset}>Clear filters</button>}</p>}
 {mode==='Theses'?<div className="tx-list">{matched.slice(0,limit).map(a=><article className="tx-item" data-state={decision(a).state} id={'thesis-'+a.r.t} key={a.r.t}>
  <QuickThesis a={a}/>
  <div className="tx-actions">
   <button aria-expanded={focus===a.r.t} onClick={()=>open(focus===a.r.t?'':a.r.t)}>{focus===a.r.t?'Close':'Full evidence'}</button>
   <button aria-pressed={selected.includes(a.r.t)} onClick={()=>pick(a.r.t)}>Compare</button>
   <a href={(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=calls&ticker='+encodeURIComponent(a.r.t)}>Call evidence ↗</a>
   <a href={'/command-center?'+new URLSearchParams({market,ticker:a.r.t,view:'calls'})}>Chart and call ↗</a>
   {journey(a).latestSource?.url&&<a href={journey(a).latestSource?.url} target="_blank" rel="noopener noreferrer">Original source ↗</a>}
   <small>{a.r.c} · {PHASE[a.r.ph].label}</small>
  </div>
  <LazyDetails summary={<>Timeline, peers and sources · {journey(a).events.length} dated records{journey(a).callTopics.length?' · '+journey(a).callTopics.length+' call patterns':''}</>}>
   <div className="line">
    {a.x.url&&<a href={a.x.url} target="_blank" rel="noopener noreferrer">Result filing ↗</a>}
    <a href={'/bets?market='+market+'&symbol='+encodeURIComponent(a.r.t)}>Bets questions ↗</a>
    <a href={'/concall-intel?tab=library&market='+market+'&ticker='+encodeURIComponent(a.r.t)}>Commitments ↗</a>
   </div>
   <Timeline a={a} choose={i=>{update({q:'',ids:[i]});setGroup('All');document.querySelector('.tx')?.scrollIntoView()}}/>
  </LazyDetails>
  {focus===a.r.t&&card(a)}
 </article>)}</div>:mode==='Detailed cards'?<div className="cards">{matched.slice(0,limit).map(card)}</div>:<>
 {detail&&<div className="box tx-open"><button onClick={()=>open('')}>Close {detail.r.t}</button>{card(detail)}</div>}
 <small>Choose a ticker for evidence. Select up to four to compare. Market cap in {market==='IN'?'₹ crore':'$ million'}.</small>
 <div className="scroll"><table aria-label="Transformation rankings">
 <thead><tr>{(['t',...columns.filter(k=>k!=='t')] as Field[]).map(k=><th key={k} aria-sort={q.sort===k?q.asc?'ascending':'descending':'none'}><button onClick={()=>sortBy(k)}>{fields[k]} {q.sort===k?q.asc?'↑':'↓':''}</button></th>)}<th>Driver evidence</th></tr></thead>
 <tbody>{matched.slice(0,limit).map(a=><tr key={a.r.t}>
  <td><input type="checkbox" aria-label={'Compare '+a.r.t} checked={selected.includes(a.r.t)} onChange={()=>pick(a.r.t)}/> <button onClick={()=>{open(focus===a.r.t?'':a.r.t);requestAnimationFrame(()=>document.querySelector('.tx .tx-open')?.scrollIntoView({block:'nearest'}))}}>{a.r.t}</button>
  <small className="ticket" title={a.r.c}>{a.r.c}</small></td>
  {columns.filter(k=>k!=='t').map(k=><td key={k}><span className={k==='score'?(a.risks.length?'badge bad':'badge good'):''}>{display(a,k)}</span>
   {k==='score'&&<small style={{display:'block'}}>{a.r.tier}</small>}
   {k==='count'&&<small style={{display:'block'}}>{a.priority?'Priority':PHASE[a.r.ph].label}</small>}
   {k==='checks'&&<small style={{display:'block'}}>{a.x.dated??0} dated</small>}</td>)}
  <td>{journey(a).topics.map(i=>patterns[i]+(a.ids.includes(i)?'':' (lead)')).join(' · ')||coverage(a)}</td>
 </tr>)}</tbody></table></div></>}
 {matched.length>limit&&<button onClick={()=>more(limit+40)}>Show {Math.min(40,matched.length-limit)} more</button>}
 {!cardsOnly&&<>
  <details><summary>Evidence, ranking and priority rules</summary>
   <p>Research score out of 100. Driver breadth 25, execution 20, earnings 20, cash conversion and ROCE 15, raised guidance 10, valuation 10. Unknown inputs earn no points. Only dated disclosures count toward drivers. Related labels share credit. The score is a research heuristic.</p>
   <p>Priority requires a top grade, three independent drivers by filing, sales growth ≥15%, profit growth ≥20%, CFO/PAT ≥0.8, ROCE ≥15%, P/E above zero and ≤50, and no listed flags. Delayed projects, pledge ≥10% or forensic scores below 50 block priority when reported. The result can be empty. Financial companies require separate analysis. Early evidence highlights one or two drivers at filing with a top grade, accelerating growth, margin gains and quality checks.</p>
  </details>
  {aligned&&data&&<details><summary>AI evidence review · {data.reviewed} checked · {data.ai?.length??0} suggestions · {data.waiting} pending</summary>
    {data.eligible>0&&<button onClick={enrich} disabled={busy||!data.configured||data.v!==version}>{busy?'Reviewing…':'Check next '+data.eligible+' with AI'}</button>}
    {data.v!==version&&<button onClick={()=>retry(i=>i+1)}>Refresh evidence</button>}
    <small>{!data.configured?'AI unavailable. ':''}One metered call per click. Covers unmatched dated excerpts from top grades across this market, including hidden companies. Suggestions never change scores.</small>
  </details>}
 </>}
 </>}
 </section>
}

'use client';
import {DeliveryReview,deliveryContext} from './DeliveryReview';
import CallScoreBasis from './CallScoreBasis';
import CallLink from './CallLink';
import {promiseSummary,promiseStatus} from '@/lib/promise-review';
import {isSecondary} from '@/lib/call-secondary';
import {callNumbers} from '@/lib/call-numbers';
import {useAskScope} from '@/components/useAskScope';
import {useEffect,useMemo,useState,useRef} from 'react';
import {labels,weights,evidenceLabel,rankable,type CallRow} from '@/lib/call-review';
import type {ListItem,BookMarket} from '@/lib/results-book';
import {readBook} from '@/components/charts/useBookWatchlistSync';
import {cachedRank,loadRank,rankingURL,invalidateRanks,ResultChanged,type Ranking} from '@/lib/call-ranking-client';
import {reviewGet} from '@/lib/review-fetch';
import {marginDelta,symbolKey} from '@/lib/transformation-rank';


const colors=['#386cd3','#dc773c','#40aa94','#dea139','#8760be'];
const signed=(x:number|null)=>x==null?'—':(x>0?'+':'')+x.toFixed(1);
const css=`
.callview{font-size:13px;line-height:1.5;font-variant-numeric:tabular-nums;color:var(--mc-text-1);min-width:0}
.callview .cv-first{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(224px,100%),1fr));gap:7px;margin:9px 0}
.callview .cv-first button{display:flex;flex-direction:column;text-align:left;align-items:flex-start;line-height:1.45;gap:3px;padding:8px 11px;background:var(--mc-bg-1);border:1px solid var(--mc-border-2);border-radius:8px;white-space:normal;overflow-wrap:anywhere;color:inherit}
.callview .cv-first button:hover{border-color:var(--mc-info)}
.callview .cv-first b{font-size:14px}
.callview .cv-first button:first-child{border-inline-start:3px solid #d88a37}
.callview .cv-wrap{overflow:auto;max-height:70vh;border:1px solid var(--mc-border-2);border-radius:11px}
.callview table{width:100%;border-spacing:0;border-collapse:separate;text-align:right;font-size:13px}
.callview :is(th,td){white-space:nowrap;padding:9px;border-bottom:1px solid var(--mc-border-2);background:var(--mc-bg-0)}
.callview th{position:sticky;top:0;z-index:2;background:var(--mc-bg-1)}
.callview :is(th,td):first-child:not([colspan]){position:sticky;left:0;text-align:left;z-index:1}
.callview th:first-child:not([colspan]){z-index:3}
.callview button,.callview input,.callview select{color:inherit;background:var(--mc-bg-0);border:1px solid var(--mc-border-2);border-radius:7px;padding:7px 10px;font:inherit;max-width:100%}
.callview button{cursor:pointer}.callview th button,.callview td button{border:0;background:transparent;padding:0;font-weight:650}
.callview button[aria-pressed=true]{color:white;background:#12645b}
.callview small{color:var(--mc-text-3);display:block;font-size:12px}
.callview .cv-line{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0}
.callview .cv-bar{height:9px;display:flex;width:155px;border-radius:4px;overflow:hidden;background:var(--mc-bg-1)}
.callview .cv-bar i{display:block;height:100%}
.callview .cv-card{white-space:normal;text-align:left;max-width:100%;overflow-wrap:anywhere}
.callview .cv-reader{margin:12px 0 20px;scroll-margin-top:94px;padding:clamp(9px,1.6vw,22px);border:1px solid var(--mc-border-2);background:var(--mc-bg-0);border-radius:12px;text-align:left}
.callview .cv-reader-nav{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:12px}
.callview .cv-reader-nav b{font-size:18px;margin-right:auto}
.callview .cv-reader button:disabled{opacity:.55;cursor:default}
.callview .cv-reader .cv-metrics b{display:block;font-size:18px;font-weight:680;letter-spacing:-.3px}
.callview .cv-reader .cv-metrics{grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))}
.callview .cv-evidence{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(204px,100%),1fr));gap:7px}
.callview .cv-evidence section{background:var(--mc-bg-1);border-radius:7px;padding:10px}
.callview .cv-evidence p{margin:6px 0}
.callview a{text-decoration:underline;color:var(--mc-info)}
.callview .cv-cell{display:inline-block;padding:3px 8px;border-radius:6px;min-width:40px;text-align:center;font-weight:700}
.callview details{margin:10px 0}.callview summary{cursor:pointer;font-weight:600}

.callview .cv-board{background:var(--mc-bg-0);border:1px solid var(--mc-border-2);border-radius:14px;padding:12px 16px;margin-bottom:12px}
.callview .cv-board .cv-line{margin:0;gap:12px}
.callview .cv-pills{display:flex;align-items:center;gap:6px;overflow:auto;padding:3px 0;margin:6px 0}
.callview .cv-pills>*{flex-shrink:0}
.callview .cv-pills button{border-radius:24px;padding:5px 11px;font-size:12px}
.callview .cv-pills button[aria-pressed=true]{background:#3167cf;border-color:#3167cf}
.callview .cv-scale{display:flex;gap:2px;min-width:540px}
.callview .cv-scale button{border:0;border-top:6px solid;border-radius:0;text-align:left;background:transparent;padding:4px 0;font-size:12px}
.callview .cv-scale b{display:block;font-size:16px}
.callview .cv-board{margin:12px 0}
.callview .cv-ticker em{background:#202939}
.callview .cv-wrap tr[data-leading=true] td:not([colspan]){background:color-mix(in srgb,#386cd3 8%,var(--mc-bg-0))}
.callview .cv-wrap td.cv-note{white-space:normal;text-align:left;min-width:210px;max-width:380px}
.callview .cv-wrap .cv-factor{padding:7px 4px}
.callview .cv-wrap td.cv-num{padding:6px}
.callview .cv-figure{white-space:normal;width:126px;text-align:left;overflow-wrap:anywhere;line-height:1.28}
.callview .cv-figure small{display:block;font-size:11.5px;margin-top:3px}
.callview .cv-figure .cv-quote{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.callview .cv-figure b{font-size:14px}
.callview .cv-scale button{flex:1;min-width:110px}
.callview .cv-scale{min-width:610px}
.callview .cv-scale button small{display:block}
.callview .cv-pills input{margin-left:auto;border-radius:24px;padding:5px 11px;width:200px}
.callview .cv-tools>*{flex-shrink:0}
.callview .cv-tools input{flex:1;min-width:145px}
.callview .cv-tools button,.callview .cv-tools select{border-radius:20px}
.callview .cv-tools button[aria-pressed=true]{background:#2059ae}
.callview .cv-wrap td:not([colspan]){cursor:pointer;padding:6px 8px}
.callview .cv-wrap tr:is(:hover,[data-open=true]) td:not([colspan]){background:color-mix(in srgb,#2871ce 9%,var(--mc-bg-0))}
.callview .cv-bar{height:18px;width:clamp(116px,19vw,300px);gap:2px;background:transparent}
.callview .cv-bar span{min-width:0;background:var(--mc-border-2);border-radius:2px;overflow:hidden}
.callview .cv-ticker{display:flex;align-items:center;gap:6px;text-align:left}
.callview .cv-ticker em{font-style:normal;font-size:10px;color:white;background:#235e58;border-radius:4px;padding:1px 5px}
.callview .cv-sub{max-width:175px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.callview .cv-total{font-weight:750;font-size:16px}
.callview .cv-cell{display:block;min-width:32px;padding:5px;font-size:14px}
.callview .cv-factor{text-align:center;border-top:4px solid}
.callview .cv-factor button{font-size:12px}
.callview .cv-foot{display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap;margin:8px 0}
.callview .cv-foot details{margin:0}
@media(max-width:840px){.callview .cv-kpi strong{font-size:16px}.callview .cv-kpi button{font-size:11px;padding:5px}.callview .cv-board{padding:9px}.callview .cv-sub{max-width:112px}.callview .cv-visual{display:none}.callview .cv-kpi{grid-template-columns:repeat(5,1fr);overflow:auto}}
@media(max-width:620px){.callview :is(td,th){padding:7px 5px}.callview .cv-bar{width:98px}}
`;
function NumberCell({a,i}:{a:CallRow;i:number}){
 const {score,detail,text}=callNumbers(a,i);
 const comparison=i===4&&(a.checks?.length||a.comparisons?.length);
 const showAll=comparison||i===4&&a.pending?.length||i===1&&(a.guidanceSource||text&&text.length<=105);
 const compact=comparison&&a.checks?.length>1?a.checks[0]:undefined;
 return <div className="cv-figure" title={[detail,text,...a.parts[i].notes].filter(Boolean).join(' · ')}>
  <b style={{color:score?'inherit':'var(--mc-text-3)'}}>{score??'Unscored'}</b>
  <small>{detail}</small>
  {compact?<small>{compact.metric} · {compact.goal} target → {compact.reported} actual<br/>+ {a.checks.length-1+(a.comparisons?.length??0)} more</small>
   :text&&<small className={showAll?undefined:'cv-quote'}>{text}</small>}
 </div>
}
function delivery(a:CallRow){
 const p=promiseSummary(a);
 if(a.checks?.length||a.comparisons?.length)return <>{(a.checks??[]).map(c=><div key={c.metric+c.period} style={{paddingBlock:4}}>
  <b>{c.metric} · {c.verdict}</b>
  <div>{c.period} · <a href={c.before.url+'#page='+c.before.page} onClick={e=>e.stopPropagation()} target="_blank" rel="noopener noreferrer">{c.goal} target ↗</a>
   {' → '}<a href={c.after.url+'#page='+c.after.page} onClick={e=>e.stopPropagation()} target="_blank" rel="noopener noreferrer">{c.reported} actual ↗</a></div>
 </div>)} {a.comparisons?.map(c=><div key={c.metric+c.period} style={{paddingBlock:4}}><b>{c.metric} · {c.met?'Met':'Missed'}</b>
  <div>{c.period} · <a href={c.url} onClick={e=>e.stopPropagation()} target="_blank" rel="noopener noreferrer">{c.goal} target ↗</a> → {c.reported} actual</div></div>)}</>;
 if(p.matched)return <><b>{p.label}</b>{a.parts[4].notes.join(' · ')}</>;
 const {guidance}=p;
 if(!p.item&&guidance)return <><b>Outlook to verify · Unscored</b><div>{guidance}</div>
  {a.guidanceSource&&<a href={a.guidanceSource} onClick={e=>e.stopPropagation()} target="_blank" rel="noopener noreferrer">Call page ↗</a>}
  <small>Check the source, period and metric before comparing.</small></>;
 if(!p.item)return <><b>{p.label}</b><div>{p.milestone?.text||'No comparable promise in the available text.'}</div><small>Check an earlier dated call for a measurable deadline.</small></>;
 const {d,reason}=p.item;
 return <><a href={d.url} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()}>{d.day} ↗</a> · <b>{p.label}</b> · {d.day<a.fd?'Before result':'Current disclosure'}{d.period?' · '+d.period:''}<div>{d.quote||d.text}</div><small>{reason}</small></>;
}
const sections=['Ranking','Accelerating','Slowing','Guidance raised','Review risks','Transcripts','Prior targets','New results','Milestones','No current transcript'];
const sorts=['Evidence points','Coverage','Conviction points','Latest filing','Sales Δ',...labels];
type PromiseLine={outcome?:string;date:string|null;status:string;line:string;url:string|null};
function History({market,ticker}:{market:BookMarket;ticker:string}){
 const [items,set]=useState<PromiseLine[]|null>(null),[failed,fail]=useState(false),[attempt,retry]=useState(0);
 useEffect(()=>{
  const ctrl=new AbortController();
  fail(false);set(null);
  void reviewGet('/api/v1/results-calls?history=1&market='+market+'&ticker='+encodeURIComponent(ticker),ctrl.signal).then(async r=>{
   const j=await r.json();
   if(!r.ok||!Array.isArray(j.history))throw Error();
   if(!ctrl.signal.aborted)set(j.history);
  }).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
  return ()=>ctrl.abort();
 },[market,ticker,attempt]);
 return failed?<button onClick={()=>retry(i=>i+1)}>Retry target history</button>:!items?<small>Checking prior guidance…</small>:items.length?<details>
  <summary>Additional company records · {items.length} unscored</summary>
  <small>These extracts may include reported figures or questions. Only verified comparisons above count toward delivery.</small>
  {items.map((x,i)=>{
   const unmatched=x.status==='NOT_COMPARABLE';
   const label=unmatched?'No comparable outcome':x.status==='NO_ACTUAL'?'Outcome unverified':x.status==='STATEMENT'?'Prior statement':'Ledger status · '+x.status.replace(/_/g,' ').toLowerCase();
   return <div key={i} style={{paddingBlock:8,borderBottom:'1px solid var(--mc-border-2)'}}>
    <b>{x.date||'Undated'} · {label}</b> {x.url&&/^https?:\/\//i.test(x.url)&&<a target="_blank" rel="noopener noreferrer" href={x.url}>Source ↗</a>}
    <div>{x.line}</div>
    {unmatched?<small>Period, scope or units could not be matched. No delivery verdict.</small>:x.outcome&&<small>{x.outcome}</small>}
   </div>
  })}
 </details>:<small>No additional target history available.</small>
}
function Proof({a,r,market,onOpen,refresh,promises}:{promises:boolean;refresh:()=>void;a:CallRow;r:ListItem;market:BookMarket;onOpen:()=>void}){
 const {summary,guidance}=deliveryContext(a);
 const url=(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=analytics&ticker='+encodeURIComponent(r.t);
 return <div className="cv-card">
  <strong>{r.c} · {r.tier}{r.q&&' · '+r.q} · filed {a.fd}</strong>
  <div className="cv-line"><span>{a.call?(a.links.some(l=>l.day===a.call&&isSecondary(l.url))?'Automated transcript · call date ':a.links.some(l=>l.day===a.call&&/\.zip$/i.test(l.url))?'Issuer ZIP timestamp ':'Transcript filed ')+a.call:a.related?a.related.label+' · '+a.related.day:'No transcript matched to this result'}{a.prior?' · '+a.prior+' earlier':''} · {a.coverage?'Evidence covers '+a.coverage+' of 100 points':'Unscored · no comparable inputs'}</span>
   <a href={'/command-center?view=calls&market='+market+'&ticker='+encodeURIComponent(r.t)}>Command Center ↗</a>
   <button onClick={onOpen}>Open result & entry plan ↗</button><a href={url}>Transformations</a>
   <a href={'/concall-intel?tab=library&market='+market+'&ticker='+encodeURIComponent(r.t)}>Company Library</a>
   <a href={'/bets?market='+market+'&symbol='+encodeURIComponent(r.t)}>Bets questions</a></div>
  <div style={{borderLeft:'3px solid '+(a.risks.length?'#d88a37':'#198575'),padding:'8px 11px',background:'var(--mc-bg-1)',marginBlock:8}}>
    <b>{a.risks.length?'Check first':'Next evidence'}</b> · {a.risks.length?a.risks.slice(0,2).join(' · '):a.next!=null?'Compare next quarter with the stated sales target.':!a.call?'Check the company release for the call transcript.':'Verify management milestones against the next filing.'}
    <div>{summary}</div>
  </div>
  <div className="cv-evidence cv-metrics">
   {a.now!=null&&<section><small>Sales growth YoY{a.prev!=null?' · previous → latest':r.q?.startsWith('H')?' · half year':' · latest quarter'}</small><b>{a.prev!=null?signed(a.prev)+'% → ':''}{signed(a.now)}%</b>{a.delta!=null?<span> · {signed(a.delta)} pp</span>:a.prev==null&&!r.q?.startsWith('H')?<small>Previous YoY unavailable</small>:null}</section>}
   {r.turn?<section><small>Net profit</small><b>{r.turn==='profit'?'Back to profit':'Loss reported'}</b></section>:r.pg!=null&&<section><small>Net profit growth YoY</small><b>{signed(r.pg)}%</b></section>}
   {!r.fin&&r.om!=null&&<section><small>Operating margin</small><b>{r.om.toFixed(1)}%</b>{marginDelta(r)!=null&&<span> · {signed(marginDelta(r))} pp</span>}</section>}
   {!r.fin&&r.cash!=null&&<section><small>{r.salesEvidence?'Annual cash flow / net profit':'Cash flow / net profit'}</small><b>{r.cash}×</b>{r.cash<.8&&!r.salesEvidence&&<span>Check cash conversion</span>}</section>}
  </div>
  <CallScoreBasis a={a} r={r} market={market}/>
  <DeliveryReview checks={a.checks} pending={a.pending} comparisons={a.comparisons}/>
  {!promises&&<CallLink market={market} ticker={a.t} inline onRecovered={refresh}/>}
  <details key={'targets'+promises} open={promises}>
  <summary>Promises and guidance · {summary}</summary>
  {!a.checks?.length&&!a.pending?.length&&!a.targetsOnFile.length&&!a.parts[4].available&&!a.context[1]&&!a.guide&&!a.guidanceFigures?.length&&!a.promises.length&&!a.comparisons?.length&&<p>No comparable targets on file. Read the outlook in the selected disclosure.</p>}
  {!!a.parts[4].available&&!a.checks?.length&&!a.comparisons?.length&&<p><b>Graded comparison</b> · {a.parts[4].notes.join(' · ')}</p>}
  {a.guidanceFigures?.map((g,i)=><p key={'guide'+i}><a href={g.url} target="_blank" rel="noopener noreferrer">{g.day} ↗</a> · {g.period} · {g.status} · {g.text}</p>)}
  {a.promises.map(p=><p key={p.day}><b>Milestone to verify · {p.day}</b> {p.text} · Unscored pending outcome evidence</p>)}
  {guidance&&<p><b>Guidance on file</b> · {guidance} {a.guidanceSource&&<a href={a.guidanceSource} target="_blank" rel="noopener noreferrer">Call source ↗</a>}</p>}
  {!!a.targetsOnFile.length&&<div><b>Target timeline · unscored</b>
   <div>Prior statements and new outlook are shown separately. Only the matched comparisons above earn delivery points.</div>
   {a.targetsOnFile.map((item,i)=>{
     const check=promiseStatus(item,a.fd);
     return <div key={i} style={{paddingBlock:7,borderBottom:'1px solid var(--mc-border-2)'}}>
      <a href={item.url} target="_blank" rel="noopener noreferrer">{item.day} ↗</a> · {item.day<a.fd?'Before result':'Current disclosure'} · <b>{check.label}</b> {item.period}
      <div>{item.text}</div>{item.quote&&item.quote!==item.text&&<details><summary>Source wording</summary>{item.quote}</details>}
      <small>{check.reason}</small>
     </div>
   })}</div>}
  </details>
  {promises&&<CallLink market={market} ticker={a.t} inline onRecovered={refresh}/>}
  {!!a.excerpts.length&&<details><summary>Stored excerpts · {a.excerpts.length}</summary>{a.excerpts.map((text,i)=><p key={i}>{text}</p>)}</details>}
  <details><summary>{a.coverage?'How the call earned points · '+a.earned+' of '+a.coverage+' assessed':'Why this result is unscored'}</summary>
  <div className="cv-evidence">{a.parts.map((p,i)=>!p.available?null:<section key={i} style={{borderTop:'3px solid '+colors[i]}}>
   <b>{labels[i]} · {p.available?p.points+' / '+p.available:'—'}</b>
   {p.notes.filter(note=>!note.startsWith('Sales YoY ')).map((note,j)=><p key={j}>{note}</p>)}
  </section>)}</div>
  {a.coverage<100&&<details><summary>Unassessed evidence</summary>{a.parts.map((p,i)=>p.available<weights[i]&&<p key={i}>{labels[i]} · {weights[i]-p.available} points unavailable · {p.available?["Next-quarter target missing","Consensus or revision missing","Estimate pair or analyst evidence missing","Tone incomplete","No comparable target"][i]:a.missing[i]}</p>)}</details>}
  </details>
  <History market={market} ticker={a.t}/>
  <p><b>Check next</b> · {a.risks.length?a.risks.join(' · '):a.next!=null?'Compare next quarter with the stated sales target.':!a.call?'Check the company release for the call transcript.':'Verify management milestones against the next filing.'}</p>
  <div className="cv-line">{a.filing&&/^https?:\/\//i.test(a.filing)&&<a target="_blank" rel="noopener noreferrer" href={a.filing}>Result filing</a>}{a.links.map((x,i)=><a key={i} target="_blank" rel="noopener noreferrer" href={x.url}>{isSecondary(x.url)?'Automated transcript':x.kind.replace(/_/g,' ')} · {x.day}{x.day.length===7?' (month only)':''}</a>)}</div>
 </div>
}
function QuickResults({rows,query,search,select}:{rows:ListItem[];query:string;search:(s:string)=>void;select:(s:string)=>void}){
 const options=useMemo(()=>{
  const q=query.trim().toLowerCase();
  return rows.filter(r=>!q||[r.t,r.c,r.sec].join(' ').toLowerCase().includes(q))
   .sort((a,b)=>Number(b.t.toLowerCase()===q)-Number(a.t.toLowerCase()===q)||b.pts-a.pts||a.t.localeCompare(b.t)).slice(0,8);
 },[rows,query]);
 return <section aria-label="Open a result while calls load">
  <b>Open a company now</b>
  <div>These are Conviction results. Call scores appear when the evidence is ready.</div>
  <input type="search" value={query} aria-label="Find a company while loading" placeholder="Ticker, company or sector" style={{width:'100%',maxWidth:390,padding:8,marginBlock:8}} onChange={e=>search(e.target.value)}/>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,210px),1fr))',gap:6}}>
   {options.map(r=><button type="button" key={r.t} style={{textAlign:'left',whiteSpace:'normal',overflowWrap:'anywhere'}} onClick={()=>select(r.t)}>
    <b>{r.t} · {r.pts} pts</b><small>{r.c} · {r.q||r.fd}</small>
   </button>)}
   {!options.length&&<p>No results match these filters.</p>}
  </div>
 </section>;
}
type CallReviewProps={market:BookMarket;rows:ListItem[];version:string;show:(t:string)=>void;isNew:(r:ListItem)=>boolean;holdings?:Set<string>|null;trendReady?:boolean;refreshBook?:()=>void};
export default function CallReview({market,rows,version,show,isNew,holdings,trendReady=true,refreshBook}:CallReviewProps){
 const [result,set]=useState<{url:string;data:Ranking}|null>(null),[error,fail]=useState(''),[run,rerun]=useState(0),[busy,wait]=useState(false);
 const retry=()=>{invalidateRanks(market);rerun(n=>n+1)};
 const [direct,setDirect]=useState<{market:BookMarket;ticker:string}>();
 const [localHeld,setHeld]=useState<Set<string>|null>(null),[owns,own]=useState('All'),[query,search]=useState(''),[focus,open]=useState(''),[group,choose]=useState(0),[sort,order]=useState(0),[asc,flip]=useState(false),[limit,more]=useState(40),[min,coverage]=useState(0),[top,grade]=useState(false),[twenty,shortlist]=useState(false);
 useEffect(()=>{
  const t=new URLSearchParams(location.search).get('ticker')?.trim().toUpperCase()||'';
  setDirect({market,ticker:t});
  search(t);open(t);
  if(holdings!==undefined)return;
  let alive=true,seq=0;
  const refresh=async()=>{const id=++seq;const b=await readBook(market).catch(()=>null);if(alive&&id===seq)setHeld(b?.ok?new Set(b.items.map(x=>symbolKey(x.t).replace(/-/g,'.'))):null)};
  void refresh();window.addEventListener('mc:portfolio:updated',refresh);window.addEventListener('mc:vault:restored',refresh);
  return ()=>{alive=false;window.removeEventListener('mc:portfolio:updated',refresh);window.removeEventListener('mc:vault:restored',refresh)};
 },[market]);
 // Only the original deep link is scoped. Editing or clearing the search
 // re-enables ticker, company and sector search across the complete list.
 const scope=direct?.market===market?direct.ticker:null;
 const held=useMemo(()=>holdings===undefined?localHeld:holdings&&new Set([...holdings].map(t=>symbolKey(t).replace(/-/g,'.'))),[localHeld,holdings]);
 const url=useMemo(()=>scope===null||(!scope&&(!trendReady||rows.length===0))?'':rankingURL(market,scope,rows),[market,scope,rows,trendReady]);
 const refreshed=useRef('');
 useEffect(()=>{
  if(!url){wait(false);fail('');return}
  let alive=true,pending=false,at=0,followups=0,interval=900000;
  let followup:ReturnType<typeof setTimeout>|undefined;
  const load=async()=>{
   if(pending||document.hidden||at&&Date.now()-at<interval)return;
   pending=true;fail('');
   try{
    const hit=cachedRank(version,url);
    if(!hit)wait(true);
    const data=hit??await loadRank(market,version,url);
    if(alive){
     set({url,data});
     interval=data.warnings.length||data.refreshing?120000:900000;
     clearTimeout(followup);
     // Keep the readable last result on screen, then pick up the completed
     // refresh. Prevent retries in background tabs or on a failed refresh.
     if(data.refreshing&&followups<4){
      at=0;
      followup=setTimeout(load,[4000,10000,20000,30000][followups++]);
     }else{at=Date.now();followups=0}
    }
   }catch(e){
    if(!alive)return;
    at=Date.now();interval=60000;
    if(e instanceof ResultChanged&&refreshBook&&refreshed.current!==version){
     refreshed.current=version;refreshBook();
     fail('New results arrived. Refreshing the list…');
    }else fail('Could not load matching call evidence. You can still open a company below.');
   }finally{pending=false;if(alive)wait(false)}
  };
  void load();const timer=setInterval(load,60000);document.addEventListener('visibilitychange',load);
  return ()=>{alive=false;clearTimeout(followup);clearInterval(timer);document.removeEventListener('visibilitychange',load)};
 },[market,version,run,url,refreshBook]);
 const [comparable,compare]=useState(false),[factor,view]=useState(-1),[filters,toggleFilters]=useState(false),[expanded,expand]=useState(true),[includeAll,include]=useState(false);
 const current=result?.url===url&&result.data.version===version&&result.data.market===market?result.data:null;
 const [bucket,setBucket]=useState('All evidence');
 const records=useMemo(()=>{
  const by=new Map(current?.rows.map(a=>[a.t,a]));
  return rows.flatMap(r=>{
   const a=by.get(r.t),mine=held?.has(symbolKey(r.t).replace(/-/g,'.'));
   if(!a||(comparable&&!(a.parts[0].available===20&&a.parts[2].available===6&&a.parts[3].available===15&&a.coverage===41))||a.fd!==r.fd||a.coverage<min||(top&&!['STRONG','BLOCKBUSTER'].includes(r.tier))||![r.t,r.c,r.sec].join(' ').toLowerCase().includes(query.trim().toLowerCase()))return [];
   return [{r,a,mine,review:promiseSummary(a),flags:[true,(a.delta??0)>0,(a.delta??0)<0,a.direction>0,!!a.risks.length,!!a.call,!!a.parts[4].available||!!a.pending?.length||a.targetsOnFile?.some(x=>x.day<a.fd),isNew(r),a.promises.length>0,!a.call]}];
  });
 },[current,rows,held,min,top,query,isNew,comparable]);
 // A missing-transcript audit must also include rows whose only known input
 // is sales. Keep these out of the default score comparison.
 const pool=useMemo(()=>includeAll||query.trim()||group===9?records:records.filter(({a})=>rankable(a)||a.guide||a.related||a.call&&a.links.some(l=>l.kind==='TRANSCRIPT'&&l.day===a.call)),[records,includeAll,query,group]);
 const candidates=useMemo(()=>pool.filter(x=>x.flags[group]&&(factor<0||factor===4||x.a.parts[factor].available>0||!!x.a.context?.[factor])),[pool,group,factor]);
 function inBucket(x:typeof candidates[number],key:string){
  const all=[...(x.a.checks??[]),...(x.a.comparisons??[])];
  if(key==='Missed')return all.some(c=>!c.met);
  if(key==='Not due')return x.a.pending?.some(d=>d.status==='future');
  if(key==='Needs confirmation')return x.a.pending?.some(d=>d.status!=='future');
  return key==='All evidence'||x.review.category===key;
 }
 const filtered=useMemo(()=>factor===4&&bucket!=='All evidence'?candidates.filter(x=>inBucket(x,bucket)):candidates,[candidates,factor,bucket]);
 const owned=filtered.filter(x=>x.mine).length;
 const list=useMemo(()=>{
  const val=({r,a,review}:typeof pool[number])=>sort===9?review.weight:sort===0?a.parts.slice(1).some(p=>p.available)||a.next!=null&&a.now!=null?a.earned:null:sort===1?a.coverage:sort===2?r.pts:sort===3?Date.parse(r.fd):sort===4?a.delta:a.parts[sort-5]?.available?a.parts[sort-5].points:null;
  const sorted=filtered.filter(x=>owns==='All'||(held&&x.mine===(owns==='Held'))).sort((x,y)=>{
   const a=val(x),b=val(y);
   return (a==null?b==null?0:1:b==null?-1:(asc?1:-1)*(a-b))||y.a.coverage-x.a.coverage||y.r.pts-x.r.pts||x.r.t.localeCompare(y.r.t);
  });
  return twenty?sorted.slice(0,20):sorted;
 },[filtered,sort,asc,owns,held,twenty]);
 const verified=list.flatMap(({a})=>[...(a.checks??[]),...(a.comparisons??[])]);
 const awaiting=list.flatMap(({a})=>a.pending??[]);
 const future=awaiting.filter(t=>t.status==='future').length;
 const askRows=useMemo(()=>list.map(x=>x.r),[list]);
 const details=useMemo(()=>({label:'Call Review · '+(factor===4?'Promises':sections[group]),asOf:current?.at,
  facts:{qualified:list.filter(x=>['STRONG','BLOCKBUSTER'].includes(x.r.tier)).length,graded:list.length,incomplete:!!error||!!current?.warnings.length,
    cuts:list.filter(x=>x.a.direction<0).map(x=>x.r.t),values:list.filter(x=>x.a.coverage>0).map(({a,r})=>({t:r.t,pts:a.earned,sg:r.sg,pg:r.turn?undefined:r.pg,sx:r.sx,cash:r.fin?undefined:r.cash})),
    research:list.map(({r,a})=>({t:r.t,coverage:a.coverage,summary:(a.coverage?a.earned+'/'+a.coverage+' assessed':'Unscored')+' · '+a.parts.map((_,i)=>{const value=callNumbers(a,i);return labels[i]+' '+(value.score??'unscored')+' '+value.detail}).join(' · ')}))}
 }),[list,factor,group,current,error]);
 useAskScope(market,askRows,list.some(x=>x.r.t===focus)?focus:undefined,details);
 const reader=useRef<HTMLElement>(null),ranking=useRef<HTMLDivElement>(null);
 const position=list.findIndex(x=>x.r.t===focus);
 const active=list[position];
 // The linked reader mounts after the first company response. Bring it
 // into view once, without re-focusing during refreshes or filter edits.
 const linkedReader=useRef('');
 const linked=scope&&active?.r.t===scope?market+':'+scope:'';
 useEffect(()=>{
  if(!linked||linkedReader.current===linked)return;
  const frame=requestAnimationFrame(()=>{
   if(!reader.current)return;
   linkedReader.current=linked;
   reader.current.focus({preventScroll:true});
   reader.current.scrollIntoView({block:'start'});
  });
  return ()=>cancelAnimationFrame(frame);
 },[linked]);
 function readCompany(ticker:string){
  open(ticker);
  requestAnimationFrame(()=>{reader.current?.focus({preventScroll:true});reader.current?.scrollIntoView({block:'start'})});
 }
 function back(){
  if(scope){
   setDirect({market,ticker:''});search('');
   const page=new URL(location.href);
   if(page.searchParams.has('ticker')){
    page.searchParams.delete('ticker');window.history.replaceState(window.history.state,'',page);
   }
  }
  if(position>=limit)more(position+1);
  open('');
  requestAnimationFrame(()=>ranking.current?.querySelectorAll<HTMLButtonElement>('.cv-ticker')[position]?.focus());
 }
 const select=(i:number)=>{if(i===9&&factor!==4){switchView(4);return}order(i);flip(i===sort?!asc:false);more(40)};
 const clear=()=>{setBucket('All evidence');compare(false);view(-1);include(false);expand(true);toggleFilters(false);shortlist(false);own('All');setDirect({market,ticker:''});search('');choose(0);grade(false);coverage(0);open('');more(40);order(0);flip(false)};
 const head=(i:number,name:string)=><th key={name} aria-sort={sort===i?asc?'ascending':'descending':'none'}><button onClick={()=>select(i)}>{name} {sort===i?asc?'↑':'↓':''}</button></th>;
 const counts=sections.map((_,i)=>(i===9?records:pool).filter(x=>x.flags[i]).length);
 const unscored=records.length-pool.length;
 const advanced=[min>0,includeAll,top,group!==0].filter(Boolean).length;
 const leaders=factor<0&&!asc&&sort===0?list.filter(({a})=>a.hasVoice&&a.coverage>=35).slice(0,3).map(x=>x.r.t):[];
 const names=['Acceleration','Beat & guide','Analyst surprise','Management','Promises'];
 const switchView=(i:number)=>{setBucket('All evidence');view(i);if(i!==4)open('');order(i<0?0:5+i);flip(false);more(40)};
 // This is a shortcut into the filtered list. It does not award points or
 // change the ranking, and a company is offered once per review.
 const pointers:{t:string;label:string;line:string;held:boolean}[]=[];
 const point=(label:string,test:(row:typeof list[number])=>boolean,describe:(row:typeof list[number])=>string)=>{
  const found=list.find(x=>test(x)&&!pointers.some(p=>p.t===x.r.t));
  if(found)pointers.push({t:found.r.t,label,line:describe(found),held:!!found.mine});
 };
 const comparisons=(a:CallRow)=>[...(a.checks??[]),...(a.comparisons??[])];
 const targetLine=({a}:typeof list[number])=>{
  const pairs=comparisons(a),item=pairs.find(c=>!c.met)??pairs[0];
  return item.metric+' · '+item.period+' · '+item.goal+' target → '+item.reported+' actual';
 };
 if(!scope&&!active){
  if(factor<0||factor===4){
   point('Check delivery',({a})=>comparisons(a).some(c=>!c.met),targetLine);
   if(factor===4){
    point('Needs confirmation',({a})=>!!a.pending?.some(d=>d.status!=='future'),({a})=>{const pending=a.pending.find(d=>d.status!=='future')!;return pending.period+' · '+pending.text.slice(0,105)});
    point('Matched outcome',({a})=>!!comparisons(a).length&&comparisons(a).every(c=>c.met),targetLine);
   }
  }
  if(factor<0){
   point('Held with flags',x=>!!x.mine&&!!x.a.risks.length,x=>x.a.risks.slice(0,2).join(' · '));
   point('Guidance cut',x=>x.a.direction<0,x=>x.a.guide?.slice(0,115)||'Recheck guidance against the previous target.');
   if(pointers.length<2)point('Review risk',x=>!!x.a.risks.length,x=>x.a.risks.slice(0,2).join(' · '));
   point('Sales accelerating',x=>!!x.a.call&&(x.a.delta??0)>0&&x.a.prev!=null&&x.a.now!=null&&x.a.now>0&&!x.a.risks.length,x=>signed(x.a.prev)+'% → '+signed(x.a.now)+'% YoY · '+signed(x.a.delta)+' pp');
  }
  if(factor>=0&&factor<4){
   for(const risk of [true,false]){
    point(risk?'Review risk':'First assessed in order',x=>!!x.a.parts[factor].available&&!!x.a.risks.length===risk,x=>[risk?x.a.risks[0]:null,callNumbers(x.a,factor).detail].filter(Boolean).join(' · '));
   }
  }
 }
 return <section className="callview"><style>{css}</style>
  <div style={{fontWeight:760,fontSize:21,letterSpacing:'-.4px'}}>{leaders.length>1?leaders.join(' · ')+' lead on assessed call points':factor>=0?names[factor]+' evidence':'Earnings call review'}</div>
  <small>{market} · {leaders.length>1?'Ranked by points earned. Coverage varies. ':''}Call points and Conviction grades are independent. Select a row for sources.</small>
  <div className="cv-board">
   <div className="cv-line"><div><strong>{current?'Last check '+new Date(current.at).toLocaleString():!trendReady?'Checking daily EMA prices…':error?'Evidence temporarily unavailable':scope?'Opening '+scope+'…':rows.length?'Matching calls to '+rows.length+' graded results…':'No results under these filters'}</strong>
   {current&&<small>{records.length} filings · {counts[5]} transcripts ({pool.filter(x=>x.a.call&&x.a.links.some(l=>l.day===x.a.call&&isSecondary(l.url))).length} automated) · {counts[9]} without a current call{unscored>0?' · '+unscored+' sales-only or unscored hidden':''} · {counts[1]} accelerating · {counts[2]} slowing · {counts[4]} with risks</small>}</div>
   <button style={{marginLeft:'auto',background:'#3167cf',borderRadius:24,color:'white'}} disabled={busy} onClick={()=>retry()}>{busy?'Checking…':'Check updates'}</button></div>
  </div>
  {current&&focus&&query.trim().toUpperCase()===focus&&!rows.some(r=>r.t===focus)&&<div><b>{focus} is outside this filtered results list.</b><CallLink market={market} ticker={focus} inline onRecovered={()=>retry()}/></div>}
  {!current&&trendReady&&!!rows.length&&!scope&&<QuickResults rows={rows} query={query} search={search} select={ticker=>{
   setDirect({market,ticker});search(ticker);open(ticker);
  }}/>}
  {!current&&scope&&<button type="button" onClick={clear}>Show all companies</button>}
  {busy&&current&&!scope&&<p role="status">Updating company rankings…</p>}
  {error&&<p role="alert">{error} {current?'Showing last successful review.':''} <button onClick={()=>retry()}>Retry</button></p>}
  {current?.warnings.map(w=><p role="alert" key={w}>{w}</p>)}
  {current&&<>
   <div className="cv-pills" aria-label="Call views">{['Ranking',...names].map((name,i)=><button key={name} aria-pressed={factor===i-1} onClick={()=>switchView(i-1)}>{name}</button>)}</div>
   {!!pointers.length&&<section className="cv-first" aria-label="Call review priorities">{pointers.slice(0,3).map(p=>
     <button type="button" key={p.t} onClick={()=>readCompany(p.t)}><small>{p.label}{p.held?' · Held':''}</small><b>{p.t} →</b><span>{p.line}</span></button>
   )}</section>}
   {factor===4&&<div style={{borderLeft:'3px solid #8760be',padding:'8px 12px',marginBlock:8}}>
    <strong>What did management commit to?</strong>
    <p style={{marginBlock:5}}>{list.some(x=>x.review.matched)?'Compare guidance with the reported outcome.':'No verified delivery comparison in this selection.'} Each comparison uses the same metric, business and period. Annual goals require full-year results. Conditional plans stay unscored. New targets cannot explain a result already reported.</p>
    <div className="cv-line" role="status" style={{gap:18,marginBlock:8}}>
     <div><strong>{verified.length} comparisons</strong><br/>{verified.filter(c=>c.met).length} met · {verified.filter(c=>!c.met).length} missed</div>
     <div><strong>{list.filter(x=>x.a.checks?.length||x.a.comparisons?.length).length} companies</strong><br/>with matched outcomes</div>
     <div><strong>{awaiting.length} unscored targets</strong><br/>{future} not due · {awaiting.length-future} need confirmation</div>
    </div>
    <div className="cv-pills" style={{flexWrap:'wrap'}}>{['All evidence','Compared','Missed','Not due','Needs confirmation','Earlier target','New outlook','Needs evidence'].map(k=><button key={k} aria-pressed={bucket===k} onClick={()=>{setBucket(k);open('');more(40)}}>{k} · {candidates.filter(x=>inBucket(x,k)&&(owns==='All'||held&&x.mine===(owns==='Held'))).length}</button>)}</div>
    <small>Filters count companies. A company can have a missed target and a future goal. Only matched outcomes count toward the 10 delivery points. Select a row for the full timeline.</small>
   </div>}
   <details><summary style={{cursor:'pointer',fontSize:12}}>Factor weights and coverage</summary>
   <div style={{overflowX:'auto'}}><div className="cv-scale">{weights.map((w,i)=><button key={i} style={{borderColor:colors[i]}} onClick={()=>switchView(i)}>{names[i]} · {w} pts<b>{list.filter(x=>x.a.parts[i].available>0).length} / {list.length}</b><small>companies scored</small></button>)}</div></div>
   </details>
   <div className="cv-pills"><small>Sort by</small>{['Call points','Conviction',...names].map((l,i)=>{
    const id=i===0?0:i===1?2:i+3;
    return <button key={l} aria-pressed={sort===id} onClick={()=>select(id)}>{l}{sort===id?asc?' ↑':' ↓':''}</button>
   })}</div>
   <div className="cv-pills" style={{flexWrap:"wrap"}}><small>Show</small>{['All','Held','Not held'].map((l,i)=><button key={l} disabled={i>0&&!held} aria-pressed={owns===l} onClick={()=>own(l)}>{l} {i===0?filtered.length:held?i===1?owned:filtered.length-owned:'—'}</button>)}
    <input type="search" placeholder="Ticker, company or sector" aria-label="Search call reviews" value={query} onChange={e=>{setDirect({market,ticker:''});search(e.target.value)}}/>
    {market==='IN'&&<button aria-pressed={comparable} title="Same 41 available points for sales acceleration, analyst language and management" onClick={()=>compare(!comparable)}>Compare like for like</button>}
    <button aria-pressed={twenty} onClick={()=>shortlist(!twenty)}>First 20</button>
    <button aria-pressed={group===9} onClick={()=>{choose(group===9?0:9);switchView(-1)}}>Missing calls · {counts[9]}</button>
    <button aria-expanded={filters} onClick={()=>toggleFilters(!filters)}>Filters {advanced||''} {filters?'▴':'▾'}</button>
    {factor<0&&<button aria-pressed={!expanded} onClick={()=>expand(!expanded)}>{expanded?'Compact view':'Show score columns'}</button>}
    <button onClick={clear}>Reset</button>
   </div>
   {filters&&<div className="cv-line">
    <select aria-label="Review group" value={group} onChange={e=>choose(+e.target.value)}>{sections.map((x,i)=><option key={i} value={i}>{x} · {counts[i]}</option>)}</select>
    <select aria-label="Minimum coverage" value={min} onChange={e=>coverage(+e.target.value)}>{[0,20,40,60,80,100].map(n=><option key={n} value={n}>{n?'Coverage ≥ '+n:'Any coverage'}</option>)}</select>

    <label><input type="checkbox" checked={includeAll} onChange={e=>include(e.target.checked)}/> Include sales-only and unscored</label>
    <label><input type="checkbox" checked={top} onChange={e=>grade(e.target.checked)}/> Top grades</label>
    <select aria-label="Order reviews" value={sort} onChange={e=>select(+e.target.value)}>{sorts.map((s,i)=><option key={s} value={i}>{s}</option>)}</select>
    <button onClick={()=>flip(!asc)}>{asc?'Ascending ↑':'Descending ↓'}</button>
   </div>}
   {factor>=0&&<small>{['Reported sales growth and next-quarter guidance','Consensus comparisons and guidance revisions','Forward estimates and analyst questions','Quantified statements and management tone','Actual results against prior targets'][factor]} · {list.filter(x=>x.a.parts[factor].available).length} scored · {list.filter(x=>!x.a.parts[factor].available).length} for follow-up. Follow-up items carry no points.</small>}
   {comparable&&<small>Same 41 points assessed for every row · Sales acceleration 20 · Analyst language 6 · Management 15</small>}
  <div className="cv-foot"><small aria-live="polite">{list.length} {list.length===1?'company':'companies'} · {list.filter(x=>x.a.hasVoice).length} with speakers · {held?list.filter(x=>x.mine).length+' held':'Holdings unavailable'} · Earned / assessed points · Unscored means no comparable input</small>
  <details><summary>How scoring works</summary>
  <div className="cv-line">{labels.map((l,i)=><button key={l} aria-pressed={sort===5+i} style={{borderTop:'4px solid '+colors[i]}} onClick={()=>select(5+i)}>{l} · {weights[i]}</button>)}</div>

   <p>Each column shows earned / assessed points. The five counts above show coverage of the displayed list. A total appears only with evidence beyond reported sales. Unscored records and source excerpts carry no points. Each colored segment represents points earned on the same 100-point scale. Missing inputs never earn points and are never rescaled. Filter by coverage to compare similar records. Conviction points remain separate.</p>
   <p>Sales growth acceleration 20 and next quarter guidance 10. Consensus EPS 7, sales 5 and sales or earnings guide change 13 (a reiterated guide earns 6 and a raise without a figure earns 9). Next fiscal year EPS and revenue revisions 7 each plus analyst language 6. Quantified management statements 10 and confidence vs concerns 5. Delivery awards up to 10 points for the share of matched targets met. Repeated forecasts of the same measure count once. An explicit range includes both endpoints. With no matched target, an existing graded guidance comparison can supply this factor.</p>
   <p>Transcripts are matched by ticker and filing window (0–30 days). The automatic check searches earlier calls 35–400 days before filing. Full-year targets require a matching annual result. Dated milestones require evidence of completion or delay. Speaker labels and phrase counts are heuristics. Releases may contribute guidance but cannot establish analyst tone. No unreported milestones are assumed. Cached for up to 15 minutes.</p>
  </details>
   </div>
   {active&&<section ref={reader} tabIndex={-1} aria-label={focus+' call review'} className="cv-reader">
    <div className="cv-reader-nav">
     <b>{active.r.t} · Call review</b>
     <small>{position+1} of {list.length}</small>
     <button disabled={position<1} onClick={()=>readCompany(list[position-1].r.t)}>Previous company</button>
     <button disabled={position+1>=list.length} onClick={()=>readCompany(list[position+1].r.t)}>Next company</button>
     <button onClick={back}>Back to ranking</button>
    </div>
    <Proof key={market+':'+focus} promises={factor===4} refresh={()=>retry()} a={active.a} r={active.r} market={market} onOpen={()=>show(focus)}/>
    <button onClick={back}>Close review</button>
   </section>}
   {!list.length?<p>{factor>=0&&!filtered.length?'No assessed '+names[factor].toLowerCase()+' evidence in this selection. Missing inputs are left unscored.':'No matches. Check the EMA and ownership filters.'} <button onClick={clear}>Clear review filters</button></p>:<div ref={ranking} className="cv-wrap"><table aria-label="Earnings evidence ranking">
    <thead><tr><th>Company</th><th className={factor>=0?"":"cv-visual"} style={{textAlign:'left'}}>{factor<0?'Points by factor':names[factor]}</th>{head(0,'Earned / assessed')}{head(2,'Conviction')}{expanded&&factor<0&&names.map((l,i)=><th key={l} className="cv-factor" style={{borderTopColor:colors[i]}} aria-sort={sort===i+5?asc?'ascending':'descending':'none'}><button onClick={()=>select(i+5)}>{l}{sort===i+5?asc?' ↑':' ↓':''}<small>{weights[i]}%</small></button></th>)}{factor>=0&&<th>Evidence</th>}{(!expanded||factor>=0)&&<>{head(4,'Sales Δ pp')}<th>Review</th></>}</tr></thead>
    <tbody>{list.slice(0,limit).map(({a,r,mine},k)=>{
     const scored=a.parts.slice(1).some(p=>p.available)||a.next!=null&&a.now!=null;
     const signal=factor===4?promiseSummary(a).category:a.related?.label??a.risks[0]??(a.direction>0?'Guide raised':a.promises.length?'Milestone':a.hasVoice?'Speakers':a.excerpts.length?'Excerpts':a.call?'Read PDF':'Results');
     return <tr key={r.t} data-leading={k<3&&sort===0&&!asc&&scored} data-open={focus===r.t} onClick={()=>focus===r.t?back():readCompany(r.t)}>
     <td><button className="cv-ticker" aria-label={r.t+(focus===r.t?' · Close call review':' · Open call review')} aria-expanded={focus===r.t}><span style={{opacity:.6,fontWeight:400}}>{k+1}</span>{r.t}{mine&&<em>HELD</em>}{isNew(r)&&<em>NEW</em>}</button><small className="cv-sub" title={r.c}>{r.c}</small></td>
     <td className={factor>=0?"":"cv-visual"}>{factor>=0?<NumberCell a={a} i={factor}/>:<div className="cv-bar" aria-label={evidenceLabel(a)}>{a.parts.map((p,i)=><span key={i} style={{flex:p.points||0,display:p.points?undefined:"none"}} title={labels[i]+(p.available?' · '+p.points+' earned of '+p.available+' assessed':' · Unassessed')}><i style={{width:'100%',background:colors[i]}}/></span>)}<span style={{flex:100-a.earned,background:'transparent'}}/></div>}</td>
     <td title={evidenceLabel(a)}><b className="cv-total">{scored?a.earned+(a.coverage<100?' / '+a.coverage:' / 100'):'—'}</b><small>{scored?a.coverage===100?'Complete':(100-a.coverage)+' pts unknown':a.coverage?'Sales only':'Unscored'}</small></td>
     <td title={r.tier}><b>{r.pts}</b><small style={{fontSize:10}}>{r.tier}</small></td>
     {expanded&&factor<0&&a.parts.map((p,i)=><td className="cv-num" key={i}><NumberCell a={a} i={i}/></td>)}
     {factor>=0&&<td className="cv-note">{factor===4?delivery(a):a.parts[factor].available?a.parts[factor].notes.join(' · '):a.context[factor]}</td>}
     {(!expanded||factor>=0)&&<><td>{signed(a.delta)}</td><td><span style={{color:a.risks.length?'var(--mc-danger, #c55632)':'inherit'}}>{signal}</span></td></>}
    </tr>})}</tbody>
   </table></div>}
   {list.length>limit&&<button onClick={()=>more(limit+40)}>Show more companies</button>}
  </>}
 </section>
}

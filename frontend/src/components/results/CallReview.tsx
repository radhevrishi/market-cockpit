'use client';
import {useEffect,useMemo,useState,Fragment} from 'react';
import {labels,weights,evidenceLabel,rankable,type CallRow} from '@/lib/call-review';
import type {ListItem,BookMarket} from '@/lib/results-book';
import {readBook} from '@/components/charts/useBookWatchlistSync';
import {reviewGet} from '@/lib/review-fetch';
import {exchangePdf} from '@/lib/call-evidence';
import {symbolKey} from '@/lib/transformation-rank';

type Payload={market:BookMarket;version:string;at:string;rows:CallRow[];warnings:string[]};
const colors=['#2871ce','#b85b18','#078274','#8051b0','#a87808'];
const signed=(x:number|null)=>x==null?'—':(x>0?'+':'')+x.toFixed(1);
const css=`
.callview{font-size:13px;line-height:1.5;font-variant-numeric:tabular-nums;color:var(--mc-text-1);min-width:0}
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
.callview .cv-card{white-space:normal;text-align:left;max-width:min(91vw,1180px);position:sticky;left:0;overflow-wrap:anywhere}
.callview .cv-evidence{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(204px,100%),1fr));gap:7px}
.callview .cv-evidence section{background:var(--mc-bg-1);border-radius:7px;padding:10px}
.callview .cv-evidence p{margin:6px 0}
.callview a{text-decoration:underline;color:var(--mc-info)}
.callview .cv-cell{display:inline-block;padding:3px 8px;border-radius:6px;min-width:40px;text-align:center;font-weight:700}
.callview details{margin:10px 0}.callview summary{cursor:pointer;font-weight:600}

.callview .cv-board{background:var(--mc-bg-0);border:1px solid var(--mc-border-2);border-radius:14px;padding:12px 16px;margin-bottom:12px}
.callview .cv-board .cv-line{margin:0;gap:12px}
.callview .cv-kpi{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;margin:12px 0 0}
.callview .cv-kpi button{text-align:left;padding:7px 10px;border-color:transparent;background:var(--mc-bg-1);line-height:1.35}
.callview .cv-kpi strong{display:block;font-size:19px}
.callview .cv-kpi button[aria-pressed=true]{background:#2059ae}
.callview .cv-tools>*{flex-shrink:0}
.callview .cv-tools input{flex:1;min-width:145px}
.callview .cv-tools button,.callview .cv-tools select{border-radius:20px}
.callview .cv-tools button[aria-pressed=true]{background:#2059ae}
.callview .cv-wrap td:not([colspan]){cursor:pointer;padding:6px 8px}
.callview .cv-wrap tr:is(:hover,[data-open=true]) td:not([colspan]){background:color-mix(in srgb,#2871ce 9%,var(--mc-bg-0))}
.callview .cv-bar{height:13px;width:clamp(115px,14vw,250px);gap:2px;background:transparent}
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
@media(max-width:620px){.callview :is(td,th){padding:7px 5px}.callview .cv-bar{width:98px}.callview .cv-card{max-width:78vw}}
`;
const sections=['Ranking','Accelerating','Slowing','Guidance raised','Review risks','Transcripts','Prior targets','New results','Milestones'];
const sorts=['Evidence points','Coverage','Conviction points','Latest filing','Sales Δ',...labels];
type PromiseLine={outcome?:string;date:string|null;status:string;line:string;url:string|null};
function History({market,ticker}:{market:BookMarket;ticker:string}){
 const [items,set]=useState<PromiseLine[]|null>(null),[failed,fail]=useState(false),[attempt,retry]=useState(0);
 useEffect(()=>{
  const ctrl=new AbortController();
  fail(false);
  void reviewGet('/api/v1/results-calls?history=1&market='+market+'&ticker='+encodeURIComponent(ticker),ctrl.signal).then(async r=>{
   const j=await r.json();
   if(!r.ok||!Array.isArray(j.history))throw Error();
   if(!ctrl.signal.aborted)set(j.history);
  }).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
  return ()=>ctrl.abort();
 },[market,ticker,attempt]);
 return failed?<button onClick={()=>retry(i=>i+1)}>Retry target history</button>:!items?<small>Checking prior guidance…</small>:items.length?<details open>
  <summary>Management statements · {items.length}</summary>
  <small>From company records, separate from the score. Check the source for the target period.</small>
  {items.map((x,i)=><p key={i}><b>{x.date} · {x.status==='NO_ACTUAL'?'Outcome unverified':x.status.replace(/_/g,' ')}</b> {x.line} {x.outcome&&<small>{x.outcome}</small>} {x.url&&/^https?:\/\//i.test(x.url)&&<a target="_blank" rel="noopener noreferrer" href={x.url}>Source ↗</a>}</p>)}
 </details>:<small>No comparable target history available.</small>
}
function Transcript({a,market,refresh}:{a:CallRow;market:BookMarket;refresh:()=>void}){
 const [busy,wait]=useState(false),[message,say]=useState('');
 const doc=a.links.find(x=>x.kind==='TRANSCRIPT'&&x.day===a.call);
 async function read(){
  if(!doc||busy)return;
  wait(true);say('');
  try{
   const res=await fetch('/api/v1/results-calls',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,ticker:a.t,day:doc.day,url:doc.url}),signal:AbortSignal.timeout(105000)});
   const j=await res.json();
   if(!res.ok||!j.ok)throw Error(j.error||'Document unavailable.');
   say(j.speakers?'Speaker evidence recovered.':j.lines?'Recovered excerpts only.':'No reliable speaker text or operating figures found.');
   refresh();
  }catch(e){say(e instanceof Error?e.message:'Retry the source.')}finally{wait(false)}
 }
 if(!a.call)return null;
 return <div>
  {!a.hasVoice&&<p>{a.recovered?'Speaker attribution remains unclear.':'Speaker analysis pending.'}</p>}
  {doc&&exchangePdf(doc.url)&&!a.recovered&&!a.hasVoice&&<button type="button" disabled={busy} onClick={read}>{busy?'Reading transcript…':'Read original transcript PDF'}</button>}
  {message&&<span role="status"> {message}</span>}
  {!!a.excerpts.length&&<details open><summary>Transcript excerpts · {a.excerpts.length}</summary><small>Unscored excerpts may include questions.</small>{a.excerpts.map((text,i)=><p key={i}>{text}</p>)}</details>}
 </div>
}
function Proof({a,r,market,onOpen,refresh}:{refresh:()=>void;a:CallRow;r:ListItem;market:BookMarket;onOpen:()=>void}){
 const url=(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=analytics&ticker='+encodeURIComponent(r.t);
 return <div className="cv-card">
  <strong>{r.c} · {r.tier} · {r.q} · filed {a.fd}</strong>
  <div className="cv-line"><span>{a.call?'Transcript filed '+a.call:'Transcript missing from portal'}{a.prior?' · '+a.prior+' earlier':''} · Evidence covers {a.coverage} of 100 points</span>
   <button onClick={onOpen}>Open result & entry plan ↗</button><a href={url}>Transformations</a></div>
  <div className="cv-evidence">
   {a.now!=null&&<section><small>Sales growth YoY · previous → latest</small><b>{a.prev!=null?signed(a.prev)+'% → ':''}{signed(a.now)}%</b>{a.delta!=null&&<span> · {signed(a.delta)} pp</span>}</section>}
   {r.pg!=null&&<section><small>Net profit growth YoY</small><b>{signed(r.pg)}%</b></section>}
   {r.om!=null&&<section><small>Operating margin</small><b>{r.om.toFixed(1)}%</b>{r.omp!=null&&<span> · {signed(r.om-r.omp)} pp</span>}</section>}
  </div>
  {a.promises.map(p=><p key={p.day}><b>Milestone to verify · {p.day}</b> {p.text} · Unscored pending outcome evidence</p>)}
  {a.guide&&<p>{a.guide}</p>}
  <Transcript a={a} market={market} refresh={refresh}/>
  <div className="cv-evidence">{a.parts.map((p,i)=>!p.available?null:<section key={i} style={{borderTop:'3px solid '+colors[i]}}>
   <b>{labels[i]} · {p.available?p.points+' / '+p.available:'—'}</b>
   {p.notes.filter(note=>!note.startsWith('Sales YoY ')).map((note,j)=><p key={j}>{note}</p>)}
  </section>)}</div>
  {a.coverage<100&&<details><summary>Unassessed evidence</summary>{a.parts.map((p,i)=>p.available<weights[i]&&<p key={i}>{labels[i]} · {weights[i]-p.available} points unavailable</p>)}</details>}
  <History market={market} ticker={a.t}/>
  <p><b>Check next</b> · {a.risks.length?a.risks.join(' · '):a.next!=null?'Compare next quarter with the stated sales target.':!a.call?'Check the company release for the call transcript.':'Verify management milestones against the next filing.'}</p>
  <div className="cv-line">{a.filing&&/^https?:\/\//i.test(a.filing)&&<a target="_blank" rel="noopener noreferrer" href={a.filing}>Result filing</a>}{a.links.map((x,i)=><a key={i} target="_blank" rel="noopener noreferrer" href={x.url}>{x.kind.replace(/_/g,' ')} · {x.day<a.fd?x.day.slice(0,7):x.day}</a>)}</div>
 </div>
}
export default function CallReview({market,rows,version,show,isNew}:{market:BookMarket;rows:ListItem[];version:string;show:(t:string)=>void;isNew:(r:ListItem)=>boolean}){
 const [data,set]=useState<Payload|null>(null),[error,fail]=useState(''),[run,retry]=useState(0),[busy,wait]=useState(false);
 const [held,setHeld]=useState<Set<string>|null>(null),[owns,own]=useState('All'),[query,search]=useState(''),[focus,open]=useState(''),[group,choose]=useState(0),[sort,order]=useState(0),[asc,flip]=useState(false),[limit,more]=useState(40),[min,coverage]=useState(0),[top,grade]=useState(false),[twenty,shortlist]=useState(false);
 useEffect(()=>{
  let alive=true,seq=0;
  const refresh=async()=>{const id=++seq;const b=await readBook(market).catch(()=>null);if(alive&&id===seq)setHeld(b?.ok?new Set(b.items.map(x=>symbolKey(x.t).replace(/-/g,'.'))):null)};
  void refresh();window.addEventListener('mc:portfolio:updated',refresh);window.addEventListener('mc:vault:restored',refresh);
  const t=new URLSearchParams(location.search).get('ticker');
  if(t){search(t);open(t)}
  return ()=>{alive=false;window.removeEventListener('mc:portfolio:updated',refresh);window.removeEventListener('mc:vault:restored',refresh)};
 },[market]);
 useEffect(()=>{
  const ctrl=new AbortController();let pending=false,at=0;
  const load=async()=>{
   if(pending||document.hidden||Date.now()-at<900000)return;
   pending=true;wait(true);
   try{
    const res=await reviewGet('/api/v1/results-calls?market='+market,ctrl.signal,'no-cache');
    const x=await res.json();
    if(!res.ok||x?.market!==market||x.version!==version||!Array.isArray(x.rows)||!Array.isArray(x.warnings)||!x.rows.every((r:CallRow)=>typeof r?.t==='string'&&Array.isArray(r.parts)&&r.parts.length===5&&r.parts.every(p=>Number.isFinite(p?.points)&&Array.isArray(p.notes))&&Array.isArray(r.risks)&&Array.isArray(r.links)))throw Error();
    if(!ctrl.signal.aborted){set(x);fail('');at=Date.now()}
   }catch{if(!ctrl.signal.aborted)fail('Could not match this earnings snapshot.')}
   finally{pending=false;if(!ctrl.signal.aborted)wait(false)}
  };
  void load();const timer=setInterval(load,900000);document.addEventListener('visibilitychange',load);
  return ()=>{ctrl.abort();clearInterval(timer);document.removeEventListener('visibilitychange',load)};
 },[market,version,run]);
 const [filters,toggleFilters]=useState(false),[expanded,expand]=useState(true),[includeAll,include]=useState(false);
 const current=data?.version===version?data:null;
 const pool=useMemo(()=>{
  const by=new Map(current?.rows.map(a=>[a.t,a]));
  return rows.flatMap(r=>{
   const a=by.get(r.t),mine=held?.has(symbolKey(r.t).replace(/-/g,'.'));
   if(!a||(!includeAll&&!query.trim()&&!rankable(a))||a.fd!==r.fd||a.coverage<min||(top&&!['STRONG','BLOCKBUSTER'].includes(r.tier))||(owns!=='All'&&(!held||mine!==(owns==='Held')))||![r.t,r.c,r.sec].join(' ').toLowerCase().includes(query.trim().toLowerCase()))return [];
   return [{r,a,mine,flags:[true,(a.delta??0)>0,(a.delta??0)<0,r.gd==='raised',!!a.risks.length,!!a.call,!!a.parts[4].available,isNew(r),a.promises.length>0]}];
  });
 },[current,rows,held,min,top,owns,query,isNew,includeAll]);
 const list=useMemo(()=>{
  const val=({r,a}:typeof pool[number])=>sort===0?a.parts.slice(1).some(p=>p.available)||a.next!=null?a.earned:null:sort===1?a.coverage:sort===2?r.pts:sort===3?Date.parse(r.fd):sort===4?a.delta:a.parts[sort-5]?.available?a.parts[sort-5].points:null;
  const sorted=pool.filter(x=>x.flags[group]).sort((x,y)=>{
   const a=val(x),b=val(y);
   return (a==null?b==null?0:1:b==null?-1:(asc?1:-1)*(a-b))||y.a.coverage-x.a.coverage||y.r.pts-x.r.pts||x.r.t.localeCompare(y.r.t);
  });
  return twenty?sorted.slice(0,20):sorted;
 },[pool,sort,asc,group,twenty]);
 const select=(i:number)=>{order(i);flip(i===sort?!asc:false);more(40)};
 const clear=()=>{include(false);expand(true);toggleFilters(false);shortlist(false);own('All');search('');choose(0);grade(false);coverage(0);open('');more(40);order(0);flip(false)};
 const head=(i:number,name:string)=><th key={name} aria-sort={sort===i?asc?'ascending':'descending':'none'}><button onClick={()=>select(i)}>{name} {sort===i?asc?'↑':'↓':''}</button></th>;
 const counts=sections.map((_,i)=>pool.filter(x=>x.flags[i]).length);
 const advanced=[min>0,includeAll,top,![0,1,2,4,5].includes(group)].filter(Boolean).length;
 return <section className="callview"><style>{css}</style>
  <div className="cv-board">
   <div className="cv-line"><strong style={{fontSize:18}}>Earnings call review</strong><small>{market} · {current?'Checked '+new Date(current.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'Matching results…'}</small><button style={{marginLeft:'auto'}} disabled={busy} onClick={()=>retry(i=>i+1)}>{busy?'Checking…':'Check updates'}</button></div>
   {current&&<div className="cv-kpi">{[0,1,2,4,5].map(i=><button key={i} onClick={()=>{choose(i===group?0:i);more(40)}} aria-pressed={group===i}><strong>{counts[i]}</strong>{sections[i]}</button>)}</div>}
  </div>
  {error&&<p role="alert">{error} {current?'Showing last successful review.':''} <button onClick={()=>retry(i=>i+1)}>Retry</button></p>}
  {current?.warnings.map(w=><p role="alert" key={w}>{w}</p>)}
  {current&&<>
   <div className="cv-line cv-tools">
    <input type="search" placeholder="Find ticker, company or sector" aria-label="Search call reviews" value={query} onChange={e=>search(e.target.value)}/>
    <select aria-label="Holdings" value={owns} onChange={e=>own(e.target.value)}><option value="All">All holdings statuses</option><option disabled={!held}>Held</option><option disabled={!held}>Not held</option></select>
    <button aria-pressed={twenty} onClick={()=>shortlist(!twenty)}>First 20</button>
    <button aria-expanded={filters} onClick={()=>toggleFilters(!filters)}>Filters {advanced||''} {filters?'▴':'▾'}</button>
    <button aria-pressed={!expanded} onClick={()=>expand(!expanded)}>{expanded?'Compact view':'Show score columns'}</button>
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
   <div className="cv-foot"><small aria-live="polite">{list.length} {list.length===1?'company':'companies'} · {list.filter(x=>x.a.hasVoice).length} with speakers · {held?list.filter(x=>x.mine).length+' held':'Holdings unavailable'} · * Partial score · — Unassessed</small>
  <details><summary>How scoring works</summary>
  <div className="cv-line">{labels.map((l,i)=><button key={l} aria-pressed={sort===5+i} style={{borderTop:'4px solid '+colors[i]}} onClick={()=>select(5+i)}>{l} · {weights[i]}</button>)}</div>

   <p>Each column shows earned points. An asterisk marks partial assessment. A total appears only with evidence beyond reported sales. A dash means unassessed. Bar segments fill against their fixed maximum. Missing inputs never earn points and are never rescaled. Filter by coverage to compare similar records. Conviction points remain separate.</p>
   <p>Sales growth acceleration 20 and next quarter guidance 10. Consensus EPS 7, sales 5 and guide change 13. Next fiscal year EPS and revenue revisions 7 each plus analyst language 6. Quantified management statements 10 and confidence vs concerns 5. Delivery 10 for meeting prior sales midpoints, or the existing graded guidance comparison.</p>
   <p>Transcripts are matched by ticker and filing window (0–30 days). Earlier calls are checked only for matching quarterly targets. Speaker labels and phrase counts are heuristics. Releases may contribute guidance but cannot establish analyst tone. No unreported milestones are assumed. Cached for up to 15 minutes.</p>
  </details>
   </div>
   {!list.length?<p>No matches. Check the EMA setting or <button onClick={clear}>Clear review filters</button></p>:<div className="cv-wrap"><table aria-label="Earnings evidence ranking">
    <thead><tr><th>Company</th><th className="cv-visual" style={{textAlign:'left'}}>Points by factor</th>{head(0,'Call pts')}{head(2,'CB')}{expanded&&labels.map((l,i)=><th key={l} className="cv-factor" style={{borderTopColor:colors[i]}} aria-sort={sort===i+5?asc?'ascending':'descending':'none'}><button onClick={()=>select(i+5)}>{l}{sort===i+5?asc?' ↑':' ↓':''}<small>{weights[i]}%</small></button></th>)}{head(4,'Sales Δ pp')}<th>Review</th></tr></thead>
    <tbody>{list.slice(0,limit).map(({a,r,mine},k)=>{
     const scored=a.parts.slice(1).some(p=>p.available)||a.next!=null;
     const signal=a.risks[0]??(r.gd==='raised'?'Guide raised':a.promises.length?'Milestone':a.hasVoice?'Speakers':a.excerpts.length?'Excerpts':a.call?'Read PDF':'Results');
     return <Fragment key={r.t}><tr data-open={focus===r.t} onClick={()=>open(focus===r.t?'':r.t)}>
     <td><button className="cv-ticker" aria-expanded={focus===r.t}><span style={{opacity:.6,fontWeight:400}}>{k+1}</span>{r.t}{mine&&<em>HELD</em>}{isNew(r)&&<em>NEW</em>}</button><small className="cv-sub" title={r.c}>{r.c}</small></td>
     <td className="cv-visual"><div className="cv-bar" aria-label={evidenceLabel(a)}>{a.parts.map((p,i)=><span key={i} style={{flex:weights[i]}} title={labels[i]+(p.available?' · '+p.points+' earned of '+p.available+' assessed':' · Unassessed')}><i style={{width:p.points*100/weights[i]+'%',background:colors[i]}}/></span>)}</div></td>
     <td title={evidenceLabel(a)}><b className="cv-total">{scored?a.earned+(a.coverage<100?'*':''):'—'}</b><small>{scored?a.coverage+'% covered':a.coverage?'Sales only':'Unscored'}</small></td>
     <td title={r.tier}><b>{r.pts}</b></td>
     {expanded&&a.parts.map((p,i)=><td key={i}><span title={p.available?p.points+' earned of '+p.available+' assessed':'Unassessed'} className="cv-cell" style={{background:p.available?colors[i]+Math.round(15+66*p.points/weights[i]).toString(16).padStart(2,'0'):'transparent'}}>{p.available?p.points+(p.available<weights[i]?'*':''):'—'}</span></td>)}
     <td>{signed(a.delta)}</td><td><span style={{color:a.risks.length?'var(--mc-danger, #c55632)':'inherit'}}>{signal}</span></td>
    </tr>{focus===r.t&&<tr><td colSpan={expanded?11:6}><Proof refresh={()=>retry(n=>n+1)} a={a} r={r} market={market} onOpen={()=>show(r.t)}/></td></tr>}</Fragment>})}</tbody>
   </table></div>}
   {list.length>limit&&<button onClick={()=>more(limit+40)}>Show more companies</button>}
  </>}
 </section>
}

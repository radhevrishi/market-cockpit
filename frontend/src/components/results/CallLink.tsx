'use client';
import {inCallWindow} from '@/lib/call-window';
import {FilingContext} from './CallScoreBasis';
import {EvidenceFinder,ReadingGuide,EquipmentContext,EquipmentOutlook,isEquipmentReview} from './CallReadingGuide';
import {DeliveryReview} from './DeliveryReview';
import {ResultEvidence,hasAnswers,ReaderQuestions,ReaderTop,ReaderSummary,RetainedQuestions,readerStyle,type ReadingPage} from './CommandCallReader';
import {useEffect,useState,useRef} from 'react';
import {reviewGet} from '@/lib/review-fetch';
import {CallHighlights,highlight,pageUrl,readingStyle,line,distinctFacts,type Entry} from './CallHighlights';
import {ReviewedCall,hasReview} from './ReviewedCall';
import {previousQuarter,presentation,quarterGrowth,type FilingPrecision} from '@/lib/results-filing-precision';
import {isSecondary} from '@/lib/call-secondary';
import {patternEvidence} from '@/lib/call-transformation';
import {stages} from '@/lib/patterns';
import {symbolKey} from '@/lib/transformation-rank';
import {nextStep} from '@/lib/transformation-view';
import {isCallQuestion,headlineFigures,growthDifferences} from '@/lib/call-brief';
import type {IssuerBrief,BriefSource} from '@/lib/call-brief';

type Props={market:'IN'|'US';ticker:string;defaultOpen?:boolean;inline?:boolean;embedded?:boolean;onRecovered?:()=>void};
const pct=(v?:number)=>v==null?'Unknown':(v>0?'+':'')+v+'%';
const archiveDate=(url:string)=>/^https:\/\/www\.mcxindia\.com\/.*\.zip$/i.test(url);
const docLabel=(d:BriefSource)=>archiveDate(d.url)?'Issuer ZIP':isSecondary(d.url)?'Automated transcript':d.kind==='TRANSCRIPT'?'Call':d.kind==='PRESENTATION'?'Presentation':d.kind==='OTHER_COMPANY_DOC'?'Prepared remarks':'Results release';

const exactDay=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s);
const sourceDay=(s:string)=>/^\d{4}-\d{2}$/.test(s)?s+' · month only, no exact filing date':s;


// Preserve unanchored answers in the transcript. A range without a subject
// or a description of today's sales mix is unsafe as forward guidance.
const outlook=(e:Entry)=>e.kind==='Outlook'&&!/^it will range between|\bif you break up\b/i.test(e.text);
const interim=/\b(?:six months|first half|half year|H1|H2)\b/i;
const passage=(e:Entry)=>line(e);

function PatternList({source}:{source?:BriefSource}){
 const excerpts=source?.excerptOnly;
 const rows=patternEvidence(source);
 const evidence=rows.filter(x=>x.state&&x.state!=='risk');
 const ordered=['reported','plan','lead','outlook'].flatMap(state=>evidence.filter(x=>x.state===state));
 const risks=rows.filter(x=>x.state==='risk');
 const [filter,choose]=useState('All');
 // The main count assigns each pattern a single state. In the filters, a
 // reported improvement can still have a risk or a future plan worth reading.
 const all=[...ordered,...risks,...rows.filter(x=>!x.state)];
 const groups=[
  {name:'All',items:all},
  {name:'Reported',items:ordered.filter(x=>x.state==='reported')},
  {name:'Plans',items:ordered.filter(x=>x.state==='plan'||x.notes.some(n=>n.state==='plan'))},
  {name:'Text leads',items:ordered.filter(x=>x.state==='lead'||x.state==='outlook')},
  {name:'Risks',items:all.filter(x=>x.notes.some(n=>n.state==='risk'))},
 ].filter(x=>x.items.length);
 const current=groups.find(g=>g.name===filter)??groups[0];
 const assessed=!!source&&(source.scan.entries.length>0||source.scan.lines>0||!!source.notes);
 const url=source?.url??'';
 const label={reported:'Reported',plan:'Planned',risk:'Risk',lead:'Text lead',outlook:'Lead · verify'};
 return <section tabIndex={-1} data-reading="patterns" aria-label="Transformation evidence">
  {excerpts&&<div role="status" style={{color:'var(--mc-warn)'}}>Incomplete scan · only retained excerpts were checked. Missing matches may appear in the full document.</div>}
  <div className="cr-heading"><strong>{evidence.length?evidence.length+' of '+rows.length+' transformation patterns with evidence':excerpts?'No pattern found in the excerpts':assessed?'No positive transformation evidence identified':'Transformation evidence unavailable'}</strong>
   <span className="cr-caption">Selected document only · no driver points</span>
  </div>
  {!!(evidence.length+risks.length)&&<div className="cr-status">{(['reported','plan','lead','outlook','risk'] as const).flatMap(type=>{
    const n=rows.filter(x=>x.state===type).length;
    return n?[n+' '+(type==='risk'?'risk only':label[type].toLowerCase())]:[];
   }).join(' · ')}</div>}
  {groups.length>1&&<div className="cr-filters" role="group" aria-label="Filter transformation evidence">
   {groups.map(g=><button type="button" key={g.name} aria-pressed={g===current} onClick={()=>choose(g.name)}>{g.name} {g.items.length}</button>)}
  </div>}
  <div className="cr-caption" role="status">{current.name==='All'?'Each pattern counts once. Plans need confirmation. A reported change can also carry a risk.':
    current.name==='Risks'?'Showing patterns with a risk, including risks alongside reported progress. Risks add no positive match.':
    current.name==='Plans'?'Showing patterns with planned changes. Check for completion in the next disclosure.':
    current.name==='Reported'?'Showing changes the company reported. Check whether they persist.':
    'These passages suggest a change. Verify the wording and figures in the source.'}</div>
  <ul aria-label="Transformation patterns" className="cr-patterns">
   {current.items.map(({name,i,hits,state,notes},position)=>{
    const check=i===3&&notes.some(n=>/automation|robotics/i.test(n.why))
      ?'Check commissioning dates, output per worker and the effect on unit costs.':nextStep[i];
    const milestones=[...new Set(hits.filter(hit=>hit.kind!=='Outlook').flatMap(hit=>hit.stages.map(n=>stages[n-1])).filter(Boolean))];
    return <li key={i} data-match={!!state} data-first-empty={!state&&position===ordered.length+risks.length&&assessed?'true':undefined} data-evidence={state} style={{borderLeftColor:state==='risk'?'#d28a3a':state==='plan'?'#5387dc':undefined}}>

     {!state&&assessed&&position===ordered.length+risks.length&&<div className="cr-remaining">No supporting passage · {rows.length-position} {rows.length-position===1?'pattern':'patterns'}</div>}
     <details>
      <summary><strong>{name}</strong>{(!!state||!assessed||excerpts)&&<> · <span>{state?label[state]:assessed?'No match in excerpts':'Unavailable'}</span></>}</summary>
      {!state&&assessed&&<div>No supporting passage identified here. Check the original and earlier filings.</div>}
      {state==='outlook'&&<div>Export momentum mentioned in the outlook. Verify reported export sales before judging execution.</div>}
      {!!milestones.length&&<div>{milestones.join(' · ')}</div>}
      {hits.map(passage)}
      {!hits.length&&notes.length>0&&<div>See the linked pages below for management’s wording and the scope of each figure.</div>}
      {!state&&<div style={{paddingBottom:8}}><b>Verify next</b> · {check}</div>}
     </details>
     {notes.map((n,k)=><div key={k} className={n.state==='risk'?'cr-caution':undefined} style={{marginBottom:6}}>
       {n.state!==state&&<b>{label[n.state]} · </b>}{highlight(n.why)}{' '}
       <a href={pageUrl(url,n.page)} target="_blank" rel="noopener noreferrer">{docLabel(source!)} p. {n.page} ↗</a>
     </div>)}
     {state&&!notes.length&&hits.length>0&&<div>{highlight(hits[0].text)}</div>}
     {state&&<div className="cr-verify"><b>Verify next</b> · {check}</div>}
    </li>;
   })}
  </ul>
 </section>;
}
function FilingReconciliation({filing:f,roundedPAT}:{filing:FilingPrecision;roundedPAT:boolean}){
 const money=(x:number)=>x.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const rounded=(pair:typeof f.sales,rate:number|null)=>{
  const current=Math.round(pair.current/100),prior=Math.round(pair.prior/100);
  if(rate==null||quarterGrowth(current,prior)?.yoy!==rate)return null;
  return '₹'+current+' Cr vs ₹'+prior+' Cr';
 };
 const sales=rounded(f.sales,f.graded.sg),profit=rounded(f.pat,f.graded.pg);
 return <div data-testid="filing-reconciliation" style={{marginBlock:8,borderLeft:'3px solid var(--mc-accent)',paddingInline:8}}>
  <b>Consolidated quarter · sales {pct(f.sales.yoy)} · PAT {pct(f.pat.yoy)}</b>
  <div>Net sales growth · Q1 {pct(previousQuarter.sales.yoy)} → Q2 {pct(f.sales.yoy)} · +{(f.sales.yoy-previousQuarter.sales.yoy).toFixed(1)} pp</div>
  {roundedPAT&&<div>Call PAT {pct(Math.round(f.pat.yoy))} matches the filing rounded to a whole percent.</div>}
  <div>Original grade inputs · sales {pct(f.graded.sg??undefined)} · profit {pct(f.graded.pg??undefined)}. The grade and conviction score are unchanged.</div>
  <details>
   <summary style={{cursor:'pointer',paddingBlock:4}}>Reconcile figures · ₹ lakh</summary>
   <div>Q1 FY27 sales · {money(previousQuarter.sales.current)} vs {money(previousQuarter.sales.prior)} · <a href={previousQuarter.source} target="_blank" rel="noopener noreferrer">Q1 filing p. 5 ↗</a></div>
   <div>Three months ended {f.periodEnd} versus {f.priorEnd}. Growth uses the original amounts before rounding.</div>
   <dl style={{marginBlock:6}}>
    {([['Net sales',f.sales],['Total income',f.totalIncome],['PBT',f.pbt],['PAT',f.pat]] as const).map(([label,pair])=>
     <div key={label} style={{display:'flex',justifyContent:'space-between',gap:6,flexWrap:'wrap'}}>
      <dt>{label}</dt><dd style={{margin:0}}>{money(pair.current)} vs {money(pair.prior)} · <b>{pct(pair.yoy)}</b></dd>
     </div>)}
   </dl>
   {(sales||profit)&&<div>Rounding the amounts to whole crores before calculating growth reproduces these grade inputs.
    {sales&&<div>Sales · {sales} → {pct(f.graded.sg??undefined)}</div>}
    {profit&&<div>PAT · {profit} → {pct(f.graded.pg??undefined)}</div>}
   </div>}
  </details>
  <a href={f.source+'#page='+f.page} target="_blank" rel="noopener noreferrer">NSE filing · {f.filed} · page {f.page} ↗</a>
 </div>;
}

function CallPanel({market,ticker,defaultOpen=false,inline=false,embedded=false,onRecovered}:Props){
 const [page,setPage]=useState<ReadingPage>('Summary');
 const panel=useRef<HTMLElement>(null);
 function openPage(next:ReadingPage){
  setPage(next);
  if(panel.current)panel.current.scrollTop=0;
 }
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
 const docs=data?.documents??[],r=data?.result;
 const currentDocs=docs.filter(doc=>doc.kind==='TRANSCRIPT'&&!doc.periodMismatch&&!doc.excerptOnly&&exactDay(doc.day)&&
   (!r||inCallWindow(doc.day,r.fd,r.q,doc.timing)));
 const preferred=docs.find(doc=>doc.kind==='TRANSCRIPT'&&doc.score&&!doc.periodMismatch&&!!r&&inCallWindow(doc.day,r.fd,r.q,doc.timing))??currentDocs.find(doc=>!isSecondary(doc.url)&&(doc.notes||hasReview(doc)))??currentDocs.find(doc=>!isSecondary(doc.url))??currentDocs[0];
 const d=docs.find(doc=>doc.url===selected)||preferred||docs.find(doc=>doc.notes&&!doc.periodMismatch&&(!r||doc.day>=r.fd))||docs[0];
 // Only the active reader requests a missing older transcript. Keep the
 // summary on screen and ignore late answers after switching disclosures.
 useEffect(()=>{
  if(!embedded||!active||!d?.canEnrich||data?.ticker!==ticker||data.market!==market)return;
  const ctrl=new AbortController();
  const timer=setTimeout(()=>{
   void fetch('/api/v1/results-calls',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({market,ticker,day:d.day,url:d.url,enrich:true}),
    signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(75000)])})
   .then(res=>res.ok?res.json():null).then(x=>{
    if(!x?.ok||!x.automated||ctrl.signal.aborted)return;
    set(prev=>prev===data?{...prev,documents:prev.documents.map(doc=>doc!==d?doc:{
     ...doc,automated:x.automated,canEnrich:false,
     ...(x.scan&&doc.excerptOnly?{scan:x.scan,canRead:false,excerptOnly:false}:{})
    })}:prev);
   }).catch(()=>{/* Keep existing evidence and the original source link. */});
  },400);
  return ()=>{clearTimeout(timer);ctrl.abort()};
 },[active,embedded,data,d,market,ticker]);
 const entries=(d?.scan.entries??[]).filter(e=>!isCallQuestion(e.text)&&!/(?:inaudible question|question inaudible)/i.test(e.text));
 const risks=entries.filter(e=>e.kind==='Risk'),plans=entries.filter(outlook);
 const figures=entries.filter(e=>e.kind!=='Risk'&&e.kind!=='Outlook'&&!/\b(?:never guided|competitors?|trying to get)\b/i.test(e.text)&&/\d/.test(e.text))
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
 const priorDay=r&&d&&exactDay(d.day)&&exactDay(r.fd)&&d.day<r.fd;
 const outsideWindow=!!(r&&d&&exactDay(d.day)&&exactDay(r.fd)&&!priorDay&&!inCallWindow(d.day,r.fd,r.q,d.kind==='TRANSCRIPT'?d.timing:undefined));
 const currentCall=preferred??docs.find(x=>x.kind==='TRANSCRIPT');
 const latest=!!(r&&d&&d.kind==='TRANSCRIPT'&&exactDay(d.day)&&!outsideWindow&&!priorDay&&!d.periodMismatch&&currentCall===d);
 const earlier=latest?docs.filter(x=>x.kind==='TRANSCRIPT'&&x.day<r!.fd&&exactDay(x.day)&&!x.periodMismatch&&!isSecondary(x.url)):[];
 const filing=r?.filingPrecision;
 const precision=filing&&filing.market===market&&filing.ticker===ticker&&filing.filed===r.fd?filing:undefined;
 const comparisons=r&&d?.kind==='TRANSCRIPT'&&!outsideWindow&&!d.periodMismatch&&!priorDay&&currentCall===d
   ? [...new Set(figures.flatMap(e=>growthDifferences(headlineFigures(e.text),r)))] : [];
 // Apply whole-percent rounding only when the quoted PAT value itself
 // is a whole number. Leave unrelated sales or profit differences visible.
 const roundedPAT=!!precision&&comparisons.some(line=>line.endsWith('Call PAT '+pct(Math.round(precision.pat.yoy))));
 const differences=roundedPAT&&precision?comparisons.filter(line=>!line.endsWith('Call PAT '+pct(Math.round(precision.pat.yoy)))):comparisons;
 const income=latest&&precision?figures.map(e=>e.text.match(/total income of the company for this quarter has a growth of ([\d.]+)% over last year same quarter/i)).find(Boolean):null;
 const reviewed=!!(latest&&precision&&d&&hasReview(d));
 const reviewedFigures=reviewed&&figures.find(e=>e.text.includes('EBITDA has increased by 103.8% then PBT by 123%, PAT by 117%')&&e.text.includes('growth of 117% over last year')&&e.text.includes('INR 25.69 crores'));

 const phrases=(ticker==='BHARTIARTL'&&d?.day==='2026-11-12'||ticker==='KMEW'&&d?.day==='2026-11-16')?[]:[...new Set(figures.filter(e=>!interim.test(e.text)).flatMap(e=>headlineFigures(e.text)))].slice(0,8);
 const selectedFacts=d&&!reviewed&&!d.notes?distinctFacts(entries):[];
 const inHighlights=!!(d?.notes||selectedFacts.length&&phrases.length<2);
 const shortList=!selectedFacts.length&&!d?.notes&&!reviewedFigures&&phrases.length<2?figures.slice(0,2):[];
 const change=entries.find(e=>e.ids.length&&e.kind==='Reported'&&!selectedFacts.includes(e)&&!shortList.includes(e));
 const equipment=!!(market==='IN'&&ticker==='ACE'&&d&&isEquipmentReview(d)&&!d.periodMismatch);
 const machines=latest&&r?.salesEvidence?.guidance.source===d?.url&&!!r?.salesEvidence&&r.salesEvidence.guidance.day===d?.day;
 const outlookPoints=d?.release?.points.filter(x=>x.kind!=='Reported')??[];
 const voices=!!(outlookPoints.length||machines||equipment||change||risks.length||plans.length);
 const priorGuidance=earlier.some(x=>x.scan.entries.some(y=>outlook(y)&&/\d/.test(y.text)))&&<details key={'history:'+d.url}>
      <summary style={{cursor:'pointer',paddingBlock:6}}>Earlier guidance to check against this result</summary>
      <small>Compare the same period, business and units. These statements have no delivery credit.</small>
      {earlier.map(x=>{
       const earlierPlans=x.scan.entries.filter(y=>outlook(y)&&/\d/.test(y.text));
       return earlierPlans.length?<div key={x.url}><a href={x.url} target="_blank" rel="noopener noreferrer">{x.day} ↗</a>{earlierPlans.map(passage)}</div>:null;
      })}
     </details>;
 const reader=embedded&&!!d;
 const show=(part:ReadingPage)=>!reader||page==='All'||page===part;
 const links=!inline&&<div className={reader?'rd-links':undefined} style={{display:'flex',gap:'3px 12px',fontSize:reader?13:12,flexWrap:'wrap'}}><b>{ticker} · {market}</b>
    {r&&<a href={route+'view=calls&ticker='+encodeURIComponent(ticker)}>Full evidence ↗</a>}
    <a href={'/concall-intel?tab=library&'+query}>Library ↗</a>
    {r&&<a href={route+'view=analytics&ticker='+encodeURIComponent(ticker)}>Transformations ↗</a>}
    <a href={'/bets?market='+market+'&symbol='+encodeURIComponent(ticker)}>Bets questions ↗</a>
   </div>;
 return <div style={{fontSize:13,margin:'4px 0',minWidth:0,overflowWrap:'anywhere',whiteSpace:'normal'}}>
  <style>{readingStyle}{embedded&&readerStyle}</style>
  {!inline&&!embedded&&<button type="button" className="mc-cc-btn" aria-expanded={active} onClick={()=>toggle(v=>!v)}>{active?'▾ Hide call review':'▸ Call review'}</button>}
  {active&&<section ref={panel} tabIndex={0} className={reader?"call-read rd":"call-read"} data-contained={!inline} aria-label={ticker+' call and transformations'} style={{padding:reader?0:10,lineHeight:1.55,border:'1px solid var(--mc-border-2)',borderRadius:8,maxHeight:inline?'none':embedded?'min(80dvh,940px)':'min(55vh,620px)',overflow:'auto'}}>
   <div className={reader?'rd-body':undefined}>
   {!reader&&links}
   {failed?<button type="button" onClick={()=>retry(i=>i+1)}>Could not load call data · Retry</button>:!data?<span role="status">Checking disclosures…</span>:<>
    {reader?<ReaderTop source={d} page={page} open={openPage} brief={data} latest={latest} voices={voices} reviewed={reviewed} disabled={busy}
     select={url=>{select(url);say('');openPage('Summary')}}/>:d&&<ReadingGuide voices={voices}/>}
    <div data-reading="overview" tabIndex={-1}>
    {d?.issuerTicker&&d.issuerTicker!==ticker&&<div role="status"><strong>Issuer filing under {d.issuerTicker}</strong> · Price and grade stay with {ticker}.</div>}
    {data.warnings.map(x=><div key={x} role="status">{x}</div>)}
    {show("Numbers")&&<>
    {r&&!inline&&<div style={{paddingBlock:6}}><b>{precision?'Latest result':'Latest graded result'} · {r.q} · {r.fd} · {r.tier}{r.fc!=null?' ('+r.fc+'/100)':''} · Conviction {r.pts} pts</b>
     <div className="cr-result">
      {r.sg!=null&&<span>Sales YoY <b>{pct(r.sg)}</b></span>}
      {(r.pg!=null||r.turn)&&<span>Profit YoY <b>{r.turn==='profit'?'back to profit':r.turn?'loss':pct(r.pg)}</b></span>}
      {!r.fin&&r.om!=null&&<span>Operating margin <b>{r.om}%</b>{r.omp!=null?' ('+(r.om-r.omp).toFixed(1)+' pp YoY)':''}</span>}
      {!r.fin&&r.cash!=null&&<span>CFO/PAT <b>{r.cash}×</b></span>}
      {r.sx!=null&&<span>Since reaction vs index <b>{r.sx} pp</b></span>}
      {r.guidanceSource&&r.gl&&!r.salesEvidence?<span>{r.gl} <a href={r.guidanceSource} target="_blank" rel="noopener noreferrer">Source ↗</a></span>:r.gd&&<span>Guidance <b>{r.gd}</b></span>}
     </div>
    </div>}
    {!inline&&r?.salesEvidence&&<FilingContext r={r}/>}
    {!inline&&precision&&<FilingReconciliation filing={precision} roundedPAT={roundedPAT}/>}
    </>}
    {embedded&&r&&!latest&&show('Summary')&&<ResultEvidence brief={data}/>}
    {!r&&<div>No current graded result. Filing evidence is separate.</div>}
    {!docs.some(x=>x.kind==='TRANSCRIPT')&&<div>No indexed call found for this listing. {docs.length?'Showing company filings instead.':'Check Library for other disclosures.'}</div>}
     {d&&!reader&&<div className="cr-docs" style={{display:'flex',gap:6,flexWrap:'wrap',marginBlock:6}}>{docs.map(x=><button type="button" key={x.url} className="mc-cc-btn" style={{whiteSpace:'normal',maxWidth:'100%',fontWeight:d===x?700:400,padding:5,border:'1px solid '+(d===x?'var(--mc-accent)':'var(--mc-border-2)')}} aria-pressed={x===d} disabled={busy} onClick={()=>{select(x.url);say('')}}>{docLabel(x)} · {sourceDay(x.day)}</button>)}</div>}
    </div>
    {d&&<>
     {d.kind!=='TRANSCRIPT'&&d.notes&&<div role="status">{d.notice?<><b>Call cancelled</b> · <a href={d.notice} target="_blank" rel="noopener noreferrer">Cancellation notice ↗</a></>:<b>No current transcript located</b>} · Figures below come from the {docLabel(d).toLowerCase()}. No speaker or delivery points.</div>}
     {archiveDate(d.url)&&<div role="status">Issuer ZIP · date reflects the archived file timestamp. The exchange filing date is unconfirmed.</div>}
     {ticker==='BHARTIARTL'&&d.day==='2026-11-12'&&<div role="status">Joint Bharti Airtel and Bharti Hexacom call. Verify the company and segment in the original passage.</div>}
     {isSecondary(d.url)&&<div role="status">StockScans automated transcript · call date · figures paraphrased from the linked pages. Verify against the company filing. No speaker or delivery points.</div>}
     {show("Sources")&&<div className="cr-caption"><a href={d.url} target="_blank" rel="noopener noreferrer">{isSecondary(d.url)?'Open':'Original'} {docLabel(d).toLowerCase()} ↗</a> · {sourceDay(d.day)}{priorDay?' · Predates latest result':''} · {isSecondary(d.url)?'Secondary source':d.notes?'Reviewed pages':d.excerptOnly?'Retained excerpts only':'Stored text'}{d.scan.limited?' · Selected passages':''}</div>}
     {reader&&priorDay&&!show('Sources')&&<div role="status"><strong>{d.kind==='TRANSCRIPT'?'Historical call':'Historical filing'}</strong> · Predates latest result ({r?.q} · {r?.fd}). {d.kind==='TRANSCRIPT'&&!preferred?'No matching current transcript. ':''}This document has no current call score.</div>}
     {outsideWindow&&<div role="status">Later call · more than 30 days after the graded result. Excluded from this quarter’s score.</div>}
     {inline&&precision&&<details><summary>Why the grade uses different growth rates · reconcile the NSE figures</summary>
      <FilingReconciliation filing={precision} roundedPAT={roundedPAT}/>
     </details>}
     {reader&&page==='Summary'&&<>
      {reviewed&&precision?<section className="rd-summary" aria-label="Call summary">
       <h3>Key takeaways</h3>
       <p className="rd-lead">EBITDA doubled year on year, but margin fell from Q1. Exports grew more than 75% while their share of sales stayed below plan.</p>
       <ul>
        <li><strong>Growth</strong> · EBITDA rose 103.8% to ₹22.20 crore. <a href={presentation+'#page=12'} target="_blank" rel="noopener noreferrer">Deck p. 12</a></li>
        <li><strong>Margins</strong> · 22.00% vs 17.12% last year and 23.80% last quarter. <a href={presentation+'#page=12'} target="_blank" rel="noopener noreferrer">Deck p. 12</a></li>
        <li><strong>Growth drivers</strong> · Exports made up 34–35% of sales against an expected 38–40%. Domestic growth kept the share down. <a href={pageUrl(d.url,12)} target="_blank" rel="noopener noreferrer">Call p. 12</a></li>
        <li><strong>Order book</strong> · Alkop tested 38 parts. The potential ₹50–60 crore in annual sales depends on orders. <a href={presentation+'#page=13'} target="_blank" rel="noopener noreferrer">Deck p. 13</a></li>
        <li><strong>Capacity</strong> · Management planned a robotic cell for November and a wider rollout from January to April. <a href={presentation+'#page=14'} target="_blank" rel="noopener noreferrer">Deck p. 14</a></li>
       </ul>
       <p className="rd-watch"><b>Watch next</b> · Check cash conversion, signed orders and the export mix. <button type="button" className="rd-action" onClick={()=>openPage('Numbers')}>Compare with the filing ›</button></p>
       {hasAnswers(d)&&<button type="button" className="rd-action" onClick={()=>openPage('Q&A')}>Read selected Q&A ›</button>}
      </section>:<ReaderSummary source={d} open={openPage}/>}
      {voices&&!d.notes&&!d.automated?.points.length&&!reviewed&&!selectedFacts.length&&<div className="cr-pair">{[...risks.slice(0,1),...plans.slice(0,1)].map(passage)}</div>}
      {d.excerptOnly&&!d.release?.points.length&&<p className="rd-muted">Incomplete scan · open Sources to check the original document.</p>}
     </>}
     {reader&&show('Q&A')&&<ReaderQuestions source={d}/>}
     {show("Numbers")&&latest&&r&&!r.salesEvidence&&!r.fin&&r.cash!=null&&r.cash<.8&&<div style={{marginBlock:6}}><b>Check cash conversion</b> · CFO/PAT {r.cash}× is below 0.8×. Check receivables and inventory in the next cash flow statement.</div>}
     {show("Numbers")&&income&&precision&&Math.abs(Number(income[1])-precision.totalIncome.yoy)>.1&&<div role="status"><b>Total income differs</b> · Call {income[1]}% vs filing {precision.totalIncome.yoy}% YoY. The call’s rate matches revenue from operations in the <a href={presentation+'#page=12'} target="_blank" rel="noopener noreferrer">deck p. 12 ↗</a> (₹100.88 Cr vs ₹63.62 Cr). The filing reports total income separately.</div>}
     {d.periodMismatch&&<div role="status" style={{color:'var(--mc-warn)'}}>This document names a different reporting period. Figures are shown separately from the latest result.</div>}
     {differences.length>0&&<div role="status" style={{paddingBlock:6,color:'var(--mc-warn)'}}>
      <strong>Growth rates differ · comparison unverified</strong>
      {differences.map(diff=><div key={diff}>{diff}</div>)}
      Check the period and reporting basis in both sources. The reason for the difference is unknown.
     </div>}
     {show("Sources")&&d.canRead&&<div><button className="mc-cc-btn" onClick={()=>read(d)} disabled={busy}>{busy?'Reading original…':'Scan original PDF for all 15 patterns'}</button> {message}</div>}
     {!entries.length&&!d.notes&&!d.release?.points.length&&!d.automated?.points.length&&<p>No reliable figures or transformation matches in the available text.</p>}
     {show('Numbers')&&<>
     {market==='IN'&&ticker==='KMEW'&&d.day==='2026-11-16'&&d.url==='https://nsearchives.nseindia.in/corporate/KMEW_16112026182103_Earnings_Call_-_Transcript-s.pdf'&&d.kind==='TRANSCRIPT'&&<div><b>H1 FY27 · six months</b> · ₹186.21 Cr operating revenue and ₹84.27 Cr PAT cover the half year. Keep these separate from the quarterly result.</div>}
     {equipment&&<EquipmentContext source={d}/>}
     {d.release?.points.some(x=>x.kind==='Reported')?<section aria-label="Figures from the earnings release">
       <h3>Reported figures</h3>
       {d.release.points.filter(x=>x.kind==='Reported').map((x,i)=><p key={i}><strong>{x.title}</strong> · {highlight(x.body)}</p>)}
       <a href={d.url} target="_blank" rel="noopener noreferrer">Check original figures ↗</a>
     </section>:reviewed&&precision?<ReviewedCall source={d} filing={precision}/>:<CallHighlights source={d} withFigures={inHighlights} facts={selectedFacts}/>}
     {!d.release?.points.length&&!!figures.length&&<div data-testid={inHighlights?undefined:'call-figures'} style={{marginBlock:10}}>
      {reviewedFigures?<><strong>Figures in this call</strong> · {reviewedFigures.speaker||'Speaker unverified'} · YoY growth and cash balance
       <div className="cr-numbers">
        {[['EBITDA','+103.8%'],['PBT','+123%'],['PAT','+117%'],['EPS','+117%'],['Cash, bank and mutual funds','₹25.69 Cr']].map(([label,value])=><div key={label}><span className="cr-caption">{label}</span><b>{value}</b></div>)}
       </div>
      </>:!d.notes&&phrases.length>1?<><strong>Figures in this {docLabel(d).toLowerCase()}</strong>
       <div style={{display:'flex',flexWrap:'wrap',gap:'4px 12px',fontSize:14,marginBlock:4}}>
        {phrases.map(text=><strong style={{overflowWrap:'anywhere'}} key={text}>{text}</strong>)}
       </div>
       <small>{[...new Set(figures.filter(e=>!interim.test(e.text)&&headlineFigures(e.text).some(x=>phrases.includes(x))).map(e=>e.speaker||'Speaker unverified'))].join(' · ')}</small>
      </>:shortList.map(passage)}
      <details key={'numbers:'+d.url}><summary>Read the figures in context</summary>{figures.map(passage)}</details>
     </div>}
     {reader&&!r&&!figures.length&&!d.notes&&!d.release?.points.length&&<p>No verified financial figures for this disclosure.</p>}
     </>}
     {reader&&page==='Summary'&&voices&&<button type="button" className="rd-action" onClick={()=>openPage('Outlook')}>Risks and outlook ›</button>}
     {show('Promises')&&<>
     {reader&&page==='Promises'&&reviewed&&precision&&<ReviewedCall source={d} filing={precision}/>}
     {reader&&page==='Promises'&&(!latest||!data.ledger||!((data.ledger.checks?.length??0)+(data.ledger.pending?.length??0)+(data.ledger.comparisons?.length??0)))&&<p>No verified comparison for this disclosure. Guidance alone earns no delivery points.</p>}
     {!inline&&latest&&data.ledger&&<DeliveryReview {...data.ledger}/>}
     {reader&&page==='Promises'&&<>
       {priorGuidance}
       {plans.length>0&&<section aria-label="Guidance in this call"><h3>Guidance in this call</h3>
         <p className="rd-muted">These statements still need a result for the same measure and period.</p>
         {plans.map(passage)}
       </section>}
     </>}
     {!inline&&!preferred&&outsideWindow&&!d.periodMismatch&&d===currentCall&&!!data.ledger?.pending.length&&
      <section aria-label="Earlier commitments outside the scoring window">
       <p>These earlier targets remain open. This later call is outside the scoring window.</p>
       <DeliveryReview pending={data.ledger.pending}/>
      </section>}
     </>}
     {show("Outlook")&&voices&&<section tabIndex={-1} data-reading="voices" aria-label="Management commentary">
      <div className="cr-heading"><strong>{equipment||machines?'Risks and outlook':d.kind==='TRANSCRIPT'?'From the call':'From the disclosure'}</strong>
       <span className="cr-caption">{equipment||machines?'Summarized from the transcript':'Selected passages'} · Outlook carries no delivery points</span>
      </div>
      {outlookPoints.length?<div>
       {outlookPoints.map((x,i)=><p key={i}><strong>{x.title}</strong> · {highlight(x.body)}</p>)}
       <a href={d.url} target="_blank" rel="noopener noreferrer">Read the earnings release ↗</a>
      </div>:machines?<div className="cr-pair">
        <div className="cr-voice" data-type="Risk"><header><strong>Risk · Land approval</strong><span>Rupesh Mehta</span></header>
         <p>The <b>60-acre</b> proposal is waiting on government policy. Construction is already under way on the separate <b>13-acre</b> site.</p><a href={d.url+'#page=14'} target="_blank" rel="noopener noreferrer">Call p. 14 ↗</a></div>
        <div className="cr-voice" data-type="Risk"><header><strong>Cash collection</strong><span>Rupesh Mehta</span></header>
         <p>Some corporate buyers pay the final <b>10–20%</b> after commissioning. Track collections as deliveries grow.</p><a href={d.url+'#page=9'} target="_blank" rel="noopener noreferrer">Call p. 9 ↗</a></div>
       </div>:equipment?<EquipmentOutlook source={d}/>:<>
     {(change||risks.length>0)&&<div className="cr-pair">
      {change&&line(change,'What changed')}
      {risks.slice(0,1).map(passage)}
     </div>}
     {risks.length>1&&<details key={'risk:'+d.url}><summary>Other risk mentions · {risks.length-1}</summary>{risks.slice(1).map(passage)}</details>}
     {plans.length>0&&<div style={{paddingBlock:6}}>
      <div className="cr-pair">{plans.slice(0,2).map(passage)}</div>
      {plans.length>2&&<details key={'plans:'+d.url}><summary>Other forward statements · {plans.length-2}</summary>{plans.slice(2).map(passage)}</details>}
     </div>}
      </>}
     </section>}
     {show('Transformations')&&<PatternList key={'patterns:'+d.url} source={d}/>}
     {show('Sources')&&<>
     {reader&&<RetainedQuestions source={d}/>}
     <section data-reading="sources" tabIndex={-1} aria-label="Source passages">
      <div className="cr-heading"><strong>Source passages</strong><a href={d.url} target="_blank" rel="noopener noreferrer">{docLabel(d)} · {sourceDay(d.day)} ↗</a></div>
     <EvidenceFinder source={d} entries={entries} key={d.url}/>
     {priorGuidance}
     {entries.length>0&&<details key={'passages:'+d.url}><summary style={{cursor:'pointer',paddingBlock:5}}>{d.release?.points.length?'Filing evidence':'All retained evidence'} · {entries.length} passages · {risks.length} risk mentions · {plans.length} outlook statements</summary>{entries.map(passage)}</details>}
     </section></>}
    </>}
    {!d&&<PatternList/>}
   </>}
  {reader&&links}
  </div>
  </section>}
 </div>
}
export default function CallLink(props:Props){return <CallPanel key={props.market+':'+props.ticker} {...props}/>}

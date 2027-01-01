import {issuerClasses,releaseFor,recoverRelease} from '@/lib/us-issuer-release';
import {usReleaseBrief,nonResultsRelease} from '@/lib/us-release-brief';
import {indiaComparisons,indiaEstimateKey,type Trail} from '@/lib/india-call-consensus';
import {usCallKind,secVoice} from '@/lib/us-call-kind';
import {followUpEnd,readAnnualTrail} from '@/lib/us-annual-trail';
import {usEasternDate} from '@/lib/us-earnings-dates';
import {inCallWindow} from '@/lib/call-window';
import {RankingCache,rankingVersion,requestedSymbols,selectRanking} from '@/lib/call-ranking-cache';
import {isSecondary} from '@/lib/call-secondary';
import {matchesSource} from '@/lib/call-source';
import {scanCall,type IssuerBrief} from '@/lib/call-brief';
import {listItem} from '@/lib/results-book';
import {getDoc} from '@/lib/guidance-docs-store';
import {callIssuer,validDay,activeLedger,inResultWindow,pdfAliases,recoveryKeys,type CallSource} from '@/lib/call-discovery';
import {documentQuality,usefulScan,retainedText,retainedScans,scanStoredText,type Recovered} from '@/lib/call-retained';
import {reviewedNotes,reviewedSignals,relatedDisclosure,reviewedFiling,reviewedLedger} from '@/lib/verified-call-sources';

import {checkRateLimit} from '@/lib/rateLimit';
import {readTextStore} from '@/lib/ai-screeners/text-store';
import {hasSiteSession} from '@/lib/site-session';
import {autoKey,currentBrief,generateBrief,storedBrief,type AutoBrief} from '@/lib/call-auto';
import {concallScore,resultReview} from '@/lib/concall-score';
import {readArchiveBriefs} from '@/lib/call-backfill';
import {readCallPdf} from '@/lib/call-auto-pdf';
import {kvSetNX,kvSetDurable,kvGet,kvMGet,kvSet,kvExistsMany,kvBackend} from '@/lib/kv';
import {getBook} from '@/lib/results-book-server';
import type {BookAnswer,BookMarket} from '@/lib/results-book';


import {reviewCall,type Commitment,type Document} from '@/lib/call-review';
import {readVoice,transcriptLines,exchangePdf,type Annual} from '@/lib/call-evidence';
import {decodeText,docKey,type StoredDoc} from '@/lib/guidance-docs-store';
import type {GuidanceExtractResult} from '@/lib/guidance-docs-types';
import {symbolKey} from '@/lib/transformation-rank';
import {yieldToServer} from '@/lib/screener/yield';
export const dynamic='force-dynamic';
export const maxDuration=120;

import {sources,publicEvidence,measured} from '@/lib/call-sources-server';
const issuer=callIssuer;
async function recoveredPdf(m:BookMarket,d:CallSource){
 const reviewed=publicEvidence(m,d);
 if(reviewed)return reviewed;
 const versions=await kvMGet<Recovered>(recoveryKeys(m,d)).catch(()=>[]);
 return versions.find(x=>usefulScan(x?.scan))??versions.find(x=>x?.lines?.length||x?.scan?.entries?.length);
}

async function issuerBrief(m:BookMarket,ticker:string){
 const warning=new Set<string>();
 const records=new Map<string,Commitment[]>();
 const names=m==='US'?issuerClasses(ticker):[ticker];
 const [book,all]=await Promise.all([getBook(m).catch(()=>null),sources({market:m,rows:names.map(t=>({t}))},warning,records)]);
 const sorted=all.filter(d=>issuer(m,d.ticker)===issuer(m,ticker));
 if(!book)warning.add('Results currently unavailable.');
 const r=book?.rows.find(x=>x.t===ticker);
 const calls=sorted.filter(x=>x.kind==='TRANSCRIPT').sort((a,b)=>b.filedAt.slice(0,10).localeCompare(a.filedAt.slice(0,10))||
  Number(!!publicEvidence(m,b))-Number(!!publicEvidence(m,a)));
 const reviewed=(x:CallSource)=>m==='IN'&&!isSecondary(x.url)&&!!reviewedNotes(ticker,x.filedAt.slice(0,10),x.url)&&
   (!r||x.filedAt.slice(0,10)>=r.fd);
 // Reserve the reviewed original even when there are several later exchange mirrors.
 calls.sort((a,b)=>Number(reviewed(b))-Number(reviewed(a)));
 const choices=calls.filter((x,i)=>calls.findIndex(y=>y.filedAt.slice(0,10)===x.filedAt.slice(0,10))===i).slice(0,3);
 // Check alternative exchange copies for the same dates as well.
 for(const x of calls)if(choices.length<6&&!choices.includes(x)&&choices.some(y=>y.filedAt.slice(0,10)===x.filedAt.slice(0,10)))choices.push(x);
 for(const kind of ['PRESENTATION','RESULTS_RELEASE',...(m==='US'?['OTHER_COMPANY_DOC']:[])]){
  const d=m==='US'&&kind==='RESULTS_RELEASE'?releaseFor(ticker,all,r):sorted.find(x=>x.kind===kind&&(kind!=='OTHER_COMPANY_DOC'||usCallKind({url:x.url,title:x.label})==='OTHER_COMPANY_DOC'));
  if(d&&!choices.some(c=>c.url===d.url))choices.push(d);
 }
 const bundled=choices.map(d=>storedBrief(m,d));
 const keys=choices.flatMap((d,i)=>d.kind==='TRANSCRIPT'&&!bundled[i]&&!isSecondary(d.url)?[autoKey(m,d)]:[]);
 const cached=keys.length?await kvMGet<AutoBrief>(keys).catch(()=>[]):[];
 const byKey=new Map(keys.map((k,i)=>[k,cached[i]]));
 const archiveSources=choices.filter((d,i)=>d.docId.startsWith('archive:')&&d.kind==='TRANSCRIPT'&&!bundled[i]&&!currentBrief(byKey.get(autoKey(m,d)))&&exchangePdf(d.url));
 const restored=await readArchiveBriefs(m,archiveSources).catch(()=>new Map<string,AutoBrief>());
 const candidates=await Promise.all(choices.map(async (d,i)=>{
  const day=d.filedAt.slice(0,10),id=d.docId;
  const [stored,pdf,g]=await Promise.all([
   id.startsWith("archive:")?null:getDoc(id).catch(()=>null),
   recoveredPdf(m,d),
   id.startsWith('archive:')?null:kvGet<GuidanceExtractResult>('guidance-extract:v1:'+id).catch(()=>null),
  ]);
  const doc=stored&&matchesSource(m,d,stored)?stored:null;
  const excerpts=g&&matchesSource(m,d,g)&&g.status==='ok'&&Array.isArray(g.rows)?g.rows.map(x=>x?.quote):[];
  const kind=m==='US'&&d.kind==='TRANSCRIPT'?usCallKind({url:d.url,title:doc?.title||d.label,text:doc?.text}):d.kind;
  const transcript=kind==='TRANSCRIPT';
  let full=!transcript?undefined:usefulScan(pdf?.scan)?pdf?.scan:usefulScan(doc?.callScan)?doc?.callScan:undefined;
  const eligible=transcript&&!isSecondary(d.url);
  const saved=byKey.get(autoKey(m,d));
  const recovered=restored.get(autoKey(m,d));
  let automated=eligible?(bundled[i]??(currentBrief(doc?.callBrief)?doc.callBrief:currentBrief(saved)?saved:recovered)):undefined;
  const consider=(raw:string,scan:NonNullable<Recovered['scan']>)=>{
   if(automated)return;
   const candidate=generateBrief(raw,scan);
   if(currentBrief(candidate))automated=candidate;
  };
  if(doc&&eligible&&(!full||!automated)){
   const raw=retainedText(doc,doc.text??'');
   if(raw){
    const local=scanStoredText(m,ticker,day,d.url,raw).scan;
    if(!full&&usefulScan(local))full=local;
    consider(raw,local);
   }else{
    const archive=await retainedScans(m,[doc],warning,consider);
    full??=archive.get(id)?.scan;
   }
  }
  const text=[doc?.text,...excerpts,...(d.excerpts||[]),...(pdf?.lines||[]),
    ...(doc?.callScan?.entries??[]).map(x=>x.text),...(pdf?.scan?.entries??[]).map(x=>x.text),
    m==='US'&&transcript?secVoice(ticker,day,d.url)?.management?.quote:undefined,doc?.callVoice?.management?.quote,pdf?.voice?.management?.quote].filter(Boolean).join('\n\n');
  const rawFiling=!transcript&&m==='US'&&doc?.text&&!doc.text.includes('\n[…]\n')&&(!doc.originalChars||doc.originalChars<=doc.text.length)?doc.text:undefined;
  const release=m==='US'&&kind==='RESULTS_RELEASE'?doc?.releaseBrief??usReleaseBrief(doc?.text??text,{ticker:d.ticker||ticker,day,url:d.url}):undefined;
  const scan=full??scanCall(rawFiling??text,transcript);
  const canEnrich=eligible&&(!automated||(automated===recovered&&!automated.questions.length))&&exchangePdf(d.url)&&((m==='US')===(new URL(d.url).hostname==='www.sec.gov'));
  // Only rank complete, attributed sentences from partial scans. Never pair
  // analyst and management snippets that have lost their original order.
  if(!automated&&eligible&&scan.entries.length)consider('',scan);
  const source={...d,label:[d.label,doc?.title,doc?.periodHint].filter(Boolean).join(' ')};
  const periodMismatch=!!r&&validDay(day)&&day>=r.fd&&inCallWindow(day,r.fd,r.q,source.timing)&&!inResultWindow(source,r.fd,r.q||null);
  return {day,issuerTicker:m==='US'&&d.ticker!==ticker?d.ticker||undefined:undefined,
   unrelated:m==='US'&&kind==='RESULTS_RELEASE'&&nonResultsRelease(doc?.text,d.url),timing:d.timing,url:d.url,kind,scan,release,periodMismatch,automated,canEnrich,
   signals:m==='IN'&&transcript&&!periodMismatch?reviewedSignals(ticker,day,d.url):undefined,
   notes:m==='IN'&&transcript&&!periodMismatch?reviewedNotes(ticker,day,d.url):undefined,excerptOnly:!full&&!rawFiling,canRead:transcript&&exchangePdf(d.url)&&!full};
 }));
 // Use the same evidence and revision rules as the ranking, even when
 // Command Center opens directly and the market cache is still cold.
 const call=book&&r?(await build({...book,rows:[r]},[],sorted,records)).rows[0]:undefined;
 const scored=candidates.filter(d=>!d.unrelated).map(({unrelated,...d})=>({...d,score:concallScore(call,r,d)}));
 const priority=(d:typeof scored[number])=>Number(!!d.score)*32+Number(!isSecondary(d.url)&&!d.excerptOnly&&!d.periodMismatch)*16+Number(!!d.notes)*8+Number(!d.periodMismatch)*4+Number(!d.excerptOnly)*2+Number(!!d.scan.entries.length)+Number(!!d.automated?.questions.length)*0.5;
 const documents:IssuerBrief["documents"]=scored.sort((a,b)=>b.day.localeCompare(a.day)||priority(b)-priority(a)).filter((d,i,all)=>all.findIndex(x=>x.kind===d.kind&&x.day===d.day)===i);
 const release=m==='IN'&&r?reviewedFiling(ticker,r.fd):undefined;
 if(release){
  const same=documents.findIndex(doc=>doc.url===release.url);
  const old=same<0?undefined:documents.splice(same,1)[0];
  documents.unshift(old?.scan.entries.length?{...release,scan:old.scan}:release);
 }
 if(m==='US'){
  const ready=documents.some(d=>d.kind==='RESULTS_RELEASE'&&d.release?.points.length&&(!r||Math.abs(Date.parse(d.day)-Date.parse(r.fd))<=5*86400000));
  if(!ready&&r&&!documents.some(d=>d.score)){
   const saved=await recoverRelease(r);
   if(saved){
    const same=documents.find(d=>d.url===saved.url&&d.kind==='RESULTS_RELEASE');
    if(same)same.release=saved.release;
    else documents.unshift({...saved,kind:'RESULTS_RELEASE',scan:scanCall(saved.release.points.map(x=>x.body).join('\n'),false),excerptOnly:true,canRead:false});
   }
  }
  // Prefer the earnings statement over cover pages and same-day slides.
  // Never displace an actual current transcript.
  const selected=documents.find(d=>d.kind==='RESULTS_RELEASE'&&d.release?.points.length&&(!r||Math.abs(Date.parse(d.day)-Date.parse(r.fd))<=5*86400000));
  if(selected&&!documents.some(d=>d.kind==='TRANSCRIPT'&&(!r||d.day>=r.fd)))documents.unshift(...documents.splice(documents.indexOf(selected),1));
 }
 const ledger=call?{checks:call.checks,pending:call.pending,comparisons:call.comparisons}:undefined;
 const body:IssuerBrief={market:m,ticker,documents,ledger,resultReview:r?resultReview(r,m):undefined,warnings:[...warning],result:r?listItem(r):undefined};
 return Response.json(body,{headers:{'Cache-Control':'private, no-store'}});
}

async function indexedCalls(market:BookMarket,docs:StoredDoc[]){
 try{
  const {dbQuery}=await import('@/lib/db');
  const found=await dbQuery<{id:string}>(`
   SELECT doc_id AS id FROM search_doc
   WHERE market=$1 AND doc_id=ANY($2::text[]) AND kind='TRANSCRIPT' AND source_level='full'`,
   [market,docs.map(d=>d.docId)]);
  const ids=new Set(found.map(r=>r.id));
  return docs.filter(d=>ids.has(d.docId));
 }catch{return docs}
}
async function build(book:BookAnswer,timing:string[],found?:CallSource[],records=new Map<string,Commitment[]>()){
 let stage=performance.now();
 function mark(name:string){
  const now=performance.now();
  timing.push(name+';dur='+Math.round(now-stage));
  stage=now;
 }
 const market=book.market,warning=new Set<string>();
 const entries=found??await sources(book,warning,records,timing);
 mark('discovery');
 const results=new Map(book.rows.map(r=>[issuer(market,r.t),r]));
 const identity=new Map<string,CallSource>();
 const selected=new Map<string,Document[]>(),keys=new Map<string,Document>();
 const months=new Map<string,Document[]>();
 const isReviewed=(d:CallSource)=>market==='IN'&&d.kind==='TRANSCRIPT'&&!isSecondary(d.url)&&
  !!reviewedNotes(callIssuer(market,d.ticker),d.filedAt.slice(0,10),d.url);
 // Materialise sort keys once. Comparing a pair previously recreated the
 // reviewed pages and parsed speaker quotations on every sort comparison.
 let start=performance.now();
 const ranked=[];
 for(const d of entries){
  if(performance.now()-start>10){await yieldToServer();start=performance.now()}
  ranked.push({d,date:d.filedAt.slice(0,10),reviewed:Number(isReviewed(d)),evidence:Number(!!publicEvidence(market,d))});
 }
 const byDate=ranked.sort((a,b)=>b.reviewed-a.reviewed||b.date.localeCompare(a.date)||b.evidence-a.evidence).map(x=>x.d);
 for(const d of byDate){
  if(performance.now()-start>10){await yieldToServer();start=performance.now()}
  const t=callIssuer(market,d.ticker),r=results.get(t);
  if(!t||!r||keys.has(d.docId)||!['TRANSCRIPT','PRESENTATION','RESULTS_RELEASE'].includes(d.kind))continue;
  const day=d.filedAt.slice(0,10),fd=r.fd;
  const kind=market==='US'&&d.kind==='TRANSCRIPT'?usCallKind({url:d.url,title:d.label}):d.kind;
  const doc:Document={day,timing:d.timing,kind,url:d.url,rows:[],lines:d.excerpts};
  if(market==='US'&&kind==='TRANSCRIPT')doc.voice=secVoice(t,day,d.url);
  if(day.length===7){
   const links=months.get(t)??[];
   if(links.length<3){links.push(doc);months.set(t,links);}
   continue;
  }
  if(!inResultWindow(d,fd,r.q||null))continue;
  const list=selected.get(t)??[];
  if(list.filter(x=>x.kind===kind&&Math.abs(Date.parse(day)-Date.parse(x.day))<35*86400000).length>=3||
    (day<fd&&list.filter(x=>x.day<fd).length>=12))continue;
  identity.set(d.docId,d);list.push(doc);keys.set(d.docId,doc);selected.set(t,list);
 }
 async function batch<T>(ids:string[],key:(id:string)=>string,apply:(id:string,v:T)=>void,limit=75){
  const read=(i:number)=>kvMGet<T>(ids.slice(i,i+limit).map(key)).catch(()=>{warning.add('Some evidence could not be loaded.');return []});
  let next=ids.length?read(0):undefined;
  for(let i=0;i<ids.length;i+=limit){
   const chunk=ids.slice(i,i+limit);
   const values=await (next??read(i));
   next=i+limit<ids.length&&kvBackend()==='pg'?read(i+limit):undefined;
   let start=performance.now();
   for(let j=0;j<values.length;j++){
    const value=values[j];
    if(value)apply(chunk[j],value);
    // One market batch can contain 75 full transcripts. Keep single-issuer
    // and unrelated page requests moving while its CPU work runs.
    if(performance.now()-start>10){await yieldToServer();start=performance.now()}
   }
   await yieldToServer();
  }
 }
 const ids=[...keys.keys()].filter(id=>!id.startsWith("archive:"));
 // Most discovery pointers have no extract. An index-only existence
 // lookup skips those misses without relying on the extraction queue's state.
 const guides=(async()=>{
  const key=(id:string)=>'guidance-extract:v1:'+id;
  const mask=ids.length>75&&kvBackend()==='pg'?await kvExistsMany(ids.map(key)).catch(()=>null):null;
  await batch<GuidanceExtractResult>(mask?ids.filter((_,i)=>mask[i]):ids,key,(id,x)=>{
   if(matchesSource(market,identity.get(id)!,x)&&x.status==='ok'&&Array.isArray(x.rows))keys.get(id)!.rows=x.rows.filter(g=>g&&typeof g.quote==='string'&&g.quote.trim()&&typeof g.period==='string');
  },kvBackend()==='pg'?150:75);
 })();
 const pending:StoredDoc[]=[];
 const excluded=new Set<Document>();
 const verified=new Set<string>(),freshScans=new Set<string>();
 const texts=batch<StoredDoc>(ids.filter(id=>keys.get(id)?.kind==='TRANSCRIPT'),docKey,(id,d)=>{
  if(!matchesSource(market,identity.get(id)!,d))return;
  try{
   const doc=keys.get(id)!;
   const source=identity.get(id)!;
   const r=results.get(callIssuer(market,d.ticker));
   const label=[source.label,d.title,d.periodHint].filter(Boolean).join(' ');
   if(!r||!inResultWindow({...source,label},r.fd,r.q)){
    excluded.add(doc);return;
   }
   verified.add(id);
   const text=d.text??(d.textGz?decodeText(d.textGz):'');
   if(market==='US'){
    doc.kind=usCallKind({url:d.url,title:d.title,text});
    if(doc.kind!=='TRANSCRIPT'){doc.voice=undefined;return}
   }
   const raw=retainedText(d,text);
   const cached=raw&&!usefulScan(d.callScan)?scanStoredText(market,d.ticker,doc.day,d.url,raw):undefined;
   const scan=usefulScan(d.callScan)?d.callScan:cached?.scan;
   if(usefulScan(scan))freshScans.add(id);
   else pending.push({...d,text:undefined,textGz:undefined});
   doc.statements=scan?.entries;
   doc.voice=doc.voice??d.callVoice??(cached?cached.voice:raw?readVoice(raw):undefined);
   doc.lines=[...transcriptLines(text),...((scan??d.callScan)?.entries??[]).map(x=>x.text),...(doc.lines??[])];
  }catch{warning.add('Some transcript passages could not be read.')}
 });
 const transcripts=async()=>{
 await texts;
 const calls=[...keys.keys()].filter(id=>keys.get(id)?.kind==='TRANSCRIPT');
 if(calls.length){
  // The text archive contains the entire market. Only verified documents
  // without a current scan consume those older excerpts.
  const textArchive=pending.length?readTextStore(market).catch(()=>null):null;
  function applyPdf(id:string,item:Recovered){
   const d=keys.get(id)!;
   if(excluded.has(d)||!Array.isArray(item.lines)||freshScans.has(id)&&!usefulScan(item.scan))return;
   if(usefulScan(item.scan))d.statements=item.scan?.entries;
   d.voice=usefulScan(item.scan)?item.voice??d.voice:d.voice??item.voice;d.lines=[...item.lines,...(item.scan?.entries??[]).map(x=>x.text),...(d.lines??[])];d.recovered=usefulScan(item.scan);
  }
  const variants=new Map(calls.map(id=>[id,recoveryKeys(market,identity.get(id)!)]));
  // Most recovered-PDF keys are absent. One index-only existence check
  // avoids dozens of serial reads of missing keys. Fall back on errors.
  const allKeys=[...variants.values()].flat();
  const mask=allKeys.length>75&&kvBackend()==='pg'?await kvExistsMany(allKeys).catch(()=>null):null;
  const archive=await textArchive;
  for(const id of calls){
   const doc=keys.get(id)!,old=archive?.docs?.[id];
   if(verified.has(id)&&!freshScans.has(id)&&Array.isArray(old))doc.lines=[...(doc.lines??[]),...old.filter(x=>Array.isArray(x)&&x[0]===doc.day&&typeof x[1]==='string').map(x=>x[1].slice(0,450))];
  }
  const known=mask?new Set(allKeys.filter((_,i)=>mask[i])):null;
  for(let i=0;i<4;i++){
   const eligible=calls.filter(id=>{
    const ref=variants.get(id)?.[i];
    return !!ref&&!keys.get(id)?.recovered&&(!known||known.has(ref));
   });
   await batch<Recovered>(eligible,id=>variants.get(id)![i],applyPdf);
  }
  for(const id of calls){
   const doc=keys.get(id)!;
   if(freshScans.has(id)||doc.recovered){
    if(!doc.voice&&!excluded.has(doc))doc.voice=publicEvidence(market,identity.get(id)!)?.voice;
    continue;
   }
   const evidence=publicEvidence(market,identity.get(id)!);
   if(evidence)applyPdf(id,evidence);
  }
  // A bounded batch is a memory limit, not a cap on eligible firms.
  // Avoid re-reading duplicate exchange copies covered by a verified PDF.
  const dayKey=(id:string)=>callIssuer(market,identity.get(id)?.ticker)+'|'+keys.get(id)!.day;
  const covered=new Set(calls.filter(id=>keys.get(id)?.recovered&&!excluded.has(keys.get(id)!)).map(dayKey));
  const missing=pending.filter(d=>!covered.has(dayKey(d.docId)));
  mark('documents');
  timing.push('candidates;desc="'+missing.length+'"');
  // Avoid repeated full-text table joins for documents without an index.
  // Keep the original validated chunk read authoritative for every hit.
  const available=missing.length>32?await indexedCalls(market,missing):missing;
  timing.push('indexed;desc="'+available.length+'"');
  for(let i=0;i<available.length;i+=16){
   const retained=await retainedScans(market,available.slice(i,i+16),warning);
   for(const [id,{scan,voice}] of retained){
    const doc=keys.get(id)!;
    doc.statements=scan.entries;
    doc.voice??=voice;
    doc.lines=[...scan.entries.map(e=>e.text),...(doc.lines??[])];
    freshScans.add(id);
   }
   await yieldToServer();
  }
 }
 };
 const annual=new Map<string,Annual[]>();
 const indiaPrints=new Map<string,import('@/lib/call-evidence').PrintEvidence>();
 // An older print can already have a complete before/after pair, even
 // when the graded row has no release-day estimate. Test PG keys in bulk.
 const estimates=(async()=>{
  if(market==='IN'){
   const names=[...selected.keys()];
   const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
   const mask=kvBackend()==='pg'&&names.length>75?await kvExistsMany(names.map(indiaEstimateKey)).catch(()=>null):null;
   await batch<Trail>(names.filter((_,i)=>!mask||mask[i]),indiaEstimateKey,(t,data)=>{
    const row=results.get(t);
    if(!row||!Array.isArray(data.observations)||!Array.isArray(data.history))return;
    const matched=indiaComparisons(row,data,today);
    if(matched){
     annual.set(t,matched.annual);
     indiaPrints.set(t,matched.print);
    }
   });
   return;
  }
  const today=usEasternDate();
  const eligible=new Map(book.rows.map(r=>[symbolKey(r.t),r]));
  const names=[...eligible.keys()];
  const key=(t:string)=>'us-est:v2:'+t;
  const mask=kvBackend()==='pg'&&names.length>75?await kvExistsMany(names.map(key)).catch(()=>null):null;
  const due=new Map<string,string>();
  await batch<Record<string,{ticker:string;annualTrail?:Annual[]}>>(names.filter((_,i)=>!mask||mask[i]),key,(t,idx)=>{
   const trail=readAnnualTrail(idx,t);
   if(!trail.length)return;
   annual.set(t,trail);
   const r=eligible.get(t)!;
   const end=followUpEnd(r.callPrint?.annual?[...trail,r.callPrint.annual]:trail,r.fd,today);
   if(end)due.set(t,end);
  },200);
  if(due.size)void import('@/lib/us-estimate-snapshot').then(m=>m.followAnnualEstimates(due)).catch(()=>{});
 })();
 await Promise.all([measured('guides',guides,timing),measured('texts',texts,timing),
  measured('transcripts',transcripts(),timing),estimates]);
 mark('archive');
 const quality=new Map<Document,number>();
 for(const [id,d] of keys)quality.set(d,(isSecondary(d.url)?1:documentQuality(d,freshScans.has(id)))+(isReviewed(identity.get(id)!)?16:0));
 const rows=[];
 start=performance.now();
 for(const r of book.rows){
  if(performance.now()-start>10){await yieldToServer();start=performance.now()}
  const t=issuer(market,r.t),docs:Document[]=[];
  for(const d of (selected.get(t)??[]).sort((a,b)=>quality.get(b)!-quality.get(a)!)){
   if(excluded.has(d))continue;
   const better=docs.find(x=>x.kind===d.kind&&Math.abs(Date.parse(d.day)-Date.parse(x.day))<35*86400000);
   if(!better)docs.push(d);
   else if(!isSecondary(d.url)&&!isSecondary(better.url)&&better.day===d.day&&d.rows.length&&!better.rows.length){
    Object.assign(better,{rows:d.rows,guidanceUrl:d.url});
   }
  }
  const print=indiaPrints.get(t);
  const item=reviewCall(print?{...r,callPrint:{...print,...r.callPrint}}:r,market,docs,annual.get(t),records.get(t),market==='IN'?reviewedLedger(t,r.fd,r.q):undefined);
  if(market==='IN'&&!item.call)item.related=relatedDisclosure(t,r.fd);
  for(const d of months.get(t)??[])item.links.push({day:d.day,url:d.url,kind:d.kind});
  rows.push(item);
 }
 mark('scoring');
 return {market,at:new Date().toISOString(),version:book.v,rows,warnings:[...warning]};
}
type Ranking=Awaited<ReturnType<typeof build>>;
const cache={IN:new RankingCache<Ranking>(),US:new RankingCache<Ranking>()};
// Include the same issuer aliases the market pass uses to discover records,
// then project back to precisely the symbols requested by the client.
function scopeBook(book:BookAnswer,wanted:Set<string>|null){
 if(!wanted)return book;
 const included=new Set(selectRanking(book.rows,wanted).map(r=>issuer(book.market,r.t)));
 return {...book,rows:book.rows.filter(r=>included.has(issuer(book.market,r.t)))};
}
export async function GET(req:Request){
 if(!await hasSiteSession(req))return Response.json({error:'Sign in again.'},{status:403});
 const m=new URL(req.url).searchParams.get('market');
 if(m!=='IN'&&m!=='US')return Response.json({error:'Invalid market'},{status:400});
 try{
  const params=new URL(req.url).searchParams;
  if(params.get('brief')==='1'){
   const ticker=params.get('ticker')||'';
   if(!/^[A-Z0-9][A-Z0-9&._-]{0,29}$/.test(ticker))return Response.json({error:'Invalid ticker'},{status:400});
   return await issuerBrief(m,ticker);
  }
  const start=performance.now(),timing:string[]=[];
  const book=await getBook(m);
  const loaded=performance.now();
  if(!book)throw Error();
  if(params.get('history')==='1'){
   const ticker=params.get('ticker')||'';
   if(!book.rows.some(r=>r.t===ticker))return Response.json({error:'No matching result'},{status:404});
   const [{loadLedger},{deriveGuidanceLedger}]=await Promise.all([import('@/lib/thesis/evidence-store'),import('@/lib/thesis/guidance-ledger')]);
   const ledger=await loadLedger(ticker);
   const history=ledger?.market===m&&issuer(m,ledger.ticker)===issuer(m,ticker)?deriveGuidanceLedger(activeLedger(ledger)).flatMap(x=>x.history.map((step,i)=>({
    date:step.source.publication_date?.slice(0,7),status:i===x.history.length-1?x.status:'STATEMENT',
    line:step.source.quote?.trim().slice(0,360)||step.value,url:step.source.source_url||null,
    outcome:i===x.history.length-1&&x.actual_source?x.line:null
   }))).sort((a,b)=>(b.date||'').localeCompare(a.date||'')).slice(0,15):[];
   return Response.json({history},{headers:{'Cache-Control':'private, no-store'}});
  }
  // A direct company link should never wait for every ledger and document
  // in the market. Scope all source reads, retaining the exact grade version.
  // Never publish the single-company response in the market cache.
  function respond(data:Awaited<ReturnType<typeof build>>,state:'hit'|'miss'|'pending'|'ticker'|'refreshing'|'retry'){
   const scored=performance.now();
   const res=Response.json(data,{headers:{'Cache-Control':'private, no-store','X-Call-Cache':state}});
   const sent=performance.now();
   res.headers.set('Server-Timing',[`book;dur=${Math.round(loaded-start)}`,`calls;dur=${Math.round(scored-loaded)}`,...timing,`json;dur=${Math.round(sent-scored)}`].join(', '));
   return res;
  }
  const ticker=params.get('ticker')?.trim();
  let wanted:Set<string>|null;
  try{wanted=ticker?new Set([symbolKey(ticker)]):requestedSymbols(params.get('tickers'))}
  catch{return Response.json({error:'Request up to 1000 tickers.'},{status:400})}
  const scoped=scopeBook(book,wanted);
  if(!scoped.rows.length)return respond({market:m,version:book.v,at:new Date().toISOString(),rows:[],warnings:[]},ticker?'ticker':'miss');
  if(ticker){
   const body=await build(scoped,timing);
   return respond({...body,rows:selectRanking(body.rows,wanted)},'ticker');
  }
  const scope=wanted?JSON.stringify(scoped.rows.map(r=>r.t)):'';
  const hit=cache[m].read(rankingVersion(book),scope,full=>build(full?book:scoped,timing));
  const result=await hit.task;
  const warnings=hit.state==='refreshing'?['Showing the last completed review while new evidence loads.']:
    hit.state==='retry'?['The latest check was incomplete. Showing the previous review.']:result.warnings;
  return respond({...result,warnings,version:book.v,rows:selectRanking(result.rows,wanted)},hit.state);
 }catch{return Response.json({error:'Call evidence is unavailable. Retry shortly.'},{status:503})}
}

// Old scans can contain useful metrics without speaker turns. Enrich them
// separately so a slow exchange never delays opening the existing summary.
const enriching=new Map<string,Promise<ResponseData|null>>();
type ResponseData={automated:AutoBrief;scan?:Recovered['scan']};
async function enrich(m:BookMarket,d:CallSource):Promise<ResponseData|null>{
 const key=autoKey(m,d);
 const old=storedBrief(m,d)??await kvGet<AutoBrief>(key).catch(()=>null);
 if(currentBrief(old))return {automated:old};
 const pending=enriching.get(key);
 if(pending)return pending;
 if(!checkRateLimit('call-enrich',12,60000).allowed)return null;
 const task=(async()=>{
  if(!await kvSetNX(key+':open',1,1800))return null;
  const archive=(await readArchiveBriefs(m,[d]).catch(()=>new Map<string,AutoBrief>())).get(key);
  if(archive?.questions.length){
   await kvSetDurable(key,archive,180*86400);
   return {automated:archive};
  }
  let fallback=archive;
  for(const url of pdfAliases(d.url)){
   const text=await readCallPdf(url).catch(()=>null);
   if(!text)continue;
   const scan=scanCall(text);
   const automated=generateBrief(text,scan);
   if(!automated.points.length&&!automated.questions.length)continue;
   if(!automated.questions.length){
    if(!fallback||automated.points.length>fallback.points.length)fallback=automated;
   }else await kvSetDurable(key,automated,180*86400);
   if(usefulScan(scan)){
    const evidence={scan,voice:readVoice(text),lines:transcriptLines(text)};
    await kvSetNX(recoveryKeys(m,d)[0],evidence,180*86400);
   }
   if(automated.questions.length)return {automated,scan:usefulScan(scan)?scan:undefined};
  }
  return fallback?{automated:fallback}:null;
 })().finally(()=>enriching.delete(key));
 enriching.set(key,task);
 return task;
}

const inFlight=new Map<string,Promise<Recovered>>();
export async function POST(req:Request){
 if(req.headers.get('sec-fetch-site')!=='same-origin'||!req.headers.get('content-type')?.startsWith('application/json')||!await hasSiteSession(req))return Response.json({error:'Sign in again.'},{status:403});
 const q=await req.json().catch(()=>null);
 const m:unknown=q?.market;
 if((m!=='IN'&&m!=='US')||typeof q?.ticker!=='string')return Response.json({error:'Invalid company.'},{status:400});
 try{
  if(!/^[A-Z0-9][A-Z0-9&._-]{0,29}$/.test(q.ticker))return Response.json({error:'Invalid issuer'},{status:400});
  const entries=await sources({market:m,rows:[{t:q.ticker}]},new Set());
  const d=entries.find(x=>callIssuer(m,x.ticker)===issuer(m,q.ticker)&&x.kind==='TRANSCRIPT'&&x.filedAt.slice(0,10)===q.day&&pdfAliases(x.url).includes(q.url));
  if(!d||!exchangePdf(d.url))return Response.json({error:'Open the source filing to check this document.'},{status:404});
  if(q.enrich===true){
   if((m==='US')!==(new URL(d.url).hostname==='www.sec.gov'))return Response.json({ok:false});
   const data=await enrich(m,d);
   return Response.json({ok:!!data,...data},{headers:{'Cache-Control':'private, no-store'}});
  }
  const key=recoveryKeys(m,d)[0];
  let result=await recoveredPdf(m,d);
  if(!result||!usefulScan(result.scan)){
   let task=inFlight.get(key);
   if(!task){
    if(!checkRateLimit('call-pdf',5,60000).allowed)return Response.json({error:'Try again in one minute.'},{status:429});
    task=(async()=>{
     const {extractPdfText}=await import('@/lib/pdf-text-extractor');
     const read=(url:string)=>extractPdfText(url,{maxBytes:10000000,timeoutMs:10000,parseTimeoutMs:16000}).catch(()=>null);
     let saved:Recovered|undefined;
     for(const url of pdfAliases(q.url)){
      const pdf=await read(url);
      if(!pdf?.text||pdf.source==='FAILED')continue;
      const item={scan:scanCall(pdf.text),voice:readVoice(pdf.text),lines:transcriptLines(pdf.text)};
      if(!saved||usefulScan(item.scan)||item.lines.length>saved.lines.length)saved=item;
      if(usefulScan(item.scan))break;
     }
     if(!saved)throw Error();
     await kvSet(key,saved,90*86400);
     return saved;
    })().finally(()=>inFlight.delete(key));
    inFlight.set(key,task);
   }
   result=await task;
  }
  cache[m].clear();
  return Response.json({ok:true,speakers:!!(result.voice?.management||result.voice?.analysts),lines:result.lines.length});
 }catch{return Response.json({error:'Could not read the PDF. Retry or open the source directly.'},{status:503})}
}

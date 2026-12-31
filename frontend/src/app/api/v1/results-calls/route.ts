import {rankingVersion,requestedSymbols,selectRanking} from '@/lib/call-ranking-cache';
import {isSecondary} from '@/lib/call-secondary';
import {matchesSource} from '@/lib/call-source';
import {scanCall,type IssuerBrief} from '@/lib/call-brief';
import {listItem} from '@/lib/results-book';
import {getDoc} from '@/lib/guidance-docs-store';
import {callIssuer,archiveSymbols,validDay,archivedCall,manifestCall,activeLedger,ledgerCalls,distinctCalls,inResultWindow,pdfAliases,recoveryKeys,type CallSource} from '@/lib/call-discovery';
import {documentQuality,usefulScan,retainedText,retainedScans,scanStoredText,type Recovered} from '@/lib/call-retained';
import {verifiedCallSources,verifiedEvidence,isCallNotice,reviewedNotes,reviewedSignals,verifiedDay,relatedDisclosure,reviewedFiling,reviewedLedger} from '@/lib/verified-call-sources';
import {CONCALL_FEED_KEY,CONCALL_FEED_LASTGOOD_KEY} from '@/lib/concall-feed';
import {checkRateLimit} from '@/lib/rateLimit';
import {readTextStore} from '@/lib/ai-screeners/text-store';
import {hasSiteSession} from '@/lib/site-session';
import {kvGet,kvMGet,kvSet,kvExistsMany,kvBackend} from '@/lib/kv';
import {getBook} from '@/lib/results-book-server';
import type {BookAnswer,BookMarket} from '@/lib/results-book';
import type {CompanyLedger} from "@/lib/thesis/evidence-ledger";
import {deriveGuidanceLedger} from "@/lib/thesis/guidance-ledger";
import {reviewCall,type Commitment,type Document} from '@/lib/call-review';
import {filingPdf,readVoice,transcriptLines,exchangePdf,type Annual} from '@/lib/call-evidence';
import {decodeText,docKey,DOCS_INDEX_KEY,type StoredDoc} from '@/lib/guidance-docs-store';
import type {GuidanceDocIndex,GuidanceExtractResult} from '@/lib/guidance-docs-types';
import {symbolKey} from '@/lib/transformation-rank';
import {yieldToServer} from '@/lib/screener/yield';
export const dynamic='force-dynamic';
export const maxDuration=120;

type CallBook={market:BookMarket;rows:{t:string}[]};
const ledgerKey=(t:string)=>'evidence:ledger:v1:'+t;
const issuer=(m:BookMarket,t:string)=>callIssuer(m,t);
async function ledgers(book:CallBook,today:string,warning:Set<string>,records?:Map<string,Commitment[]>){
 const entries:CallSource[]=[],market=book.market;
 const candidates=[...new Set(book.rows.flatMap(r=>[issuer(market,r.t),symbolKey(r.t)]).filter(Boolean))];
 const have=candidates.length>1&&kvBackend()==='pg'?await kvExistsMany(candidates.map(ledgerKey)).catch(()=>null):null;
 const ids=candidates.filter((_,i)=>!have||have[i]);
 const loaded=new Set<string>();
 // Project each batch immediately. Never keep thousands of full ledgers in memory.
 for(let i=0;i<ids.length;i+=32){
  const batch=ids.slice(i,i+32);
  const values=await kvMGet<CompanyLedger>(batch.map(ledgerKey)).catch(()=>{warning.add('Company filing history unavailable.');return []});
  values.forEach((ledger,j)=>{
   const key=issuer(market,batch[j]);
   if(!ledger||ledger.market!==market||issuer(market,ledger.ticker)!==key||loaded.has(key))return;
   try{
    const calls=ledgerCalls(market,key,ledger,today);
    entries.push(...calls);loaded.add(key);
    if(!records)return;
    const items:Commitment[]=[];
    for(const entry of deriveGuidanceLedger(activeLedger(ledger))){
     for(const step of entry.history){
      const day=step.source.publication_date?.slice(0,10),url=step.source.source_url;
      if(!day||!validDay(day)||day>today||!url||!step.value||!/^https?:\/\//i.test(url))continue;
      if(market==='IN'&&pdfAliases(filingPdf(url)||url).some(isCallNotice))continue;
      const month=calls.find(c=>c.filedAt.length===7&&pdfAliases(c.url).includes(filingPdf(url)||url));
      if(month)continue; // a placeholder first of a month is not an observation date
      const record={day,text:entry.label+' · '+step.value.slice(0,190),url,
       quote:step.source.quote?.trim().slice(0,450)||undefined,period:entry.target_period||undefined};
      items.push(record);
     }
    }
    if(items.length)records.set(key,items);
   }catch{warning.add('Some earlier company records were unreadable.');}
  });
  await yieldToServer();
 }
 return entries;
}

type Filing={symbol:string;day:string;url:string;title:string;detail:string};
type FeedRow={symbol:string;subject:string;detail?:string;company_name?:string;filing_datetime:string;attachment_urls:string[]};
// Cache only public exchange pointers, never results, account data or raw feed blobs.
let feedCache:{until:number;task:Promise<CallSource[]>}|undefined;
function feedCalls(today:string){
 if(feedCache&&Date.now()<feedCache.until)return feedCache.task;
 const task=(async()=>{
  const keys=['corp-filings:v1:latest',CONCALL_FEED_KEY(30),CONCALL_FEED_LASTGOOD_KEY];
  const found:CallSource[]=[];
  for(const key of keys){
   const f=await kvGet<{filings:FeedRow[]}>(key).catch(()=>null);
   if(!Array.isArray(f?.filings))continue;
   for(let i=0;i<f.filings.length;i++){
    if(i&&i%1000===0)await yieldToServer();
    const x=f.filings[i];
    if(!x?.symbol||!Array.isArray(x.attachment_urls)||!/transcript/i.test(x.subject+' '+x.detail))continue;
    for(const url of x.attachment_urls){
     const d=archivedCall('IN',{ticker:x.symbol,title:x.subject,detail:x.detail,company:x.company_name,
       date:x.filing_datetime,url},today);
     if(d){found.push(d);break;}
    }
   }
   if(key===CONCALL_FEED_KEY(30)&&f.filings.length)break;
  }
  return distinctCalls('IN',found);
 })();
 feedCache={until:Date.now()+5*60000,task};
 task.catch(()=>{if(feedCache?.task===task)feedCache=undefined;});
 return task;
}

async function exchangeCalls(book:CallBook,today:string,warning:Set<string>){
 if(book.market!=='IN')return [];
 const wanted=new Set(book.rows.map(r=>issuer('IN',r.t)));
 const entries:CallSource[]=[];
 const feed=feedCalls(today).catch(()=>{warning.add('Cached exchange feed unavailable.');return []});
 try{
  const {dbQuery}=await import('@/lib/db');
  const files=await dbQuery<Filing>(`
   SELECT symbol,to_char(d,'YYYY-MM-DD') AS day,url,title,text AS detail FROM filing_archive
   WHERE market='IN' AND d BETWEEN current_date-365 AND current_date AND symbol=ANY($1::text[])
   AND url IS NOT NULL AND concat_ws(' ',title,text) ~* 'transcript'
   ORDER BY d DESC,id LIMIT 12000`,[archiveSymbols('IN',book.rows.map(r=>r.t))]);
  if(files.length===12000)warning.add('Exchange archive reached its disclosure limit. Earlier calls may be missing.');
  let start=performance.now();
  for(const f of files){
   if(performance.now()-start>10){await yieldToServer();start=performance.now()}
   const d=archivedCall('IN',{ticker:f.symbol,date:f.day,url:f.url,title:f.title,detail:f.detail},today);
   if(d)entries.push(d);
  }
 }catch{warning.add('Exchange archive unavailable. Retry for additional transcripts.');}
 for(const row of verifiedCallSources){
  if(!wanted.has(issuer('IN',row.ticker)))continue;
  const d=manifestCall(row,today);
  if(d)entries.push(d);
 }
 return [...entries,...await feed].filter(d=>wanted.has(callIssuer('IN',d.ticker)));
}

async function sources(book:CallBook,warning:Set<string>,records?:Map<string,Commitment[]>){
 const market=book.market,today=new Date().toISOString().slice(0,10);
 const wanted=new Set(book.rows.map(r=>issuer(market,r.t)));
 const [index,history,files]=await Promise.all([
  kvGet<GuidanceDocIndex>(DOCS_INDEX_KEY).catch(()=>null),
  ledgers(book,today,warning,records),exchangeCalls(book,today,warning)
 ]);
 if(!Array.isArray(index?.rows))warning.add('Guidance index unavailable. Some documents may be missing.');
 const entries=(Array.isArray(index?.rows)?index.rows:[]).filter(d=>d?.market===market&&
   wanted.has(callIssuer(market,d.ticker))&&typeof d.docId==='string'&&typeof d.filedAt==='string'&&
   validDay(d.filedAt.slice(0,10))&&Date.parse(d.filedAt)<=Date.now()&&/^https?:\/\//i.test(d.url))
   .map(d=>({ticker:d.ticker,docId:d.docId,kind:String(d.kind),filedAt:d.filedAt,url:filingPdf(d.url)||d.url}));
 const all=[...entries,...history,...files].filter(d=>market!=='IN'||!pdfAliases(d.url).some(isCallNotice));
 // A record keyed by the call date can otherwise displace the dated exchange PDF.
 return distinctCalls(market,market==='IN'?all.filter(d=>{
  const published=verifiedDay(callIssuer(market,d.ticker),d.url);
  return !published||d.kind!=='TRANSCRIPT'||published===d.filedAt.slice(0,10);
 }):all);
}

function publicEvidence(m:BookMarket,d:CallSource):Recovered|undefined{
 if(m==='IN'&&d.kind==='TRANSCRIPT')for(const url of pdfAliases(d.url)){
  const item=verifiedEvidence(callIssuer(m,d.ticker),d.filedAt.slice(0,10),url);
  if(usefulScan(item?.scan))return item;
 }
 return undefined;
}

async function recoveredPdf(m:BookMarket,d:CallSource){
 const reviewed=publicEvidence(m,d);
 if(reviewed)return reviewed;
 const versions=await kvMGet<Recovered>(recoveryKeys(m,d)).catch(()=>[]);
 return versions.find(x=>usefulScan(x?.scan))??versions.find(x=>x?.lines?.length||x?.scan?.entries?.length);
}

async function issuerBrief(m:BookMarket,ticker:string){
 const warning=new Set<string>();
 const [book,sorted]=await Promise.all([getBook(m).catch(()=>null),sources({market:m,rows:[{t:ticker}]},warning)]);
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
 for(const kind of ['PRESENTATION','RESULTS_RELEASE']){
  const d=sorted.find(x=>x.kind===kind);
  if(d&&!choices.some(c=>c.url===d.url))choices.push(d);
 }
 const candidates=await Promise.all(choices.map(async d=>{
  const day=d.filedAt.slice(0,10),id=d.docId;
  const [stored,pdf,g]=await Promise.all([
   id.startsWith("archive:")?null:getDoc(id).catch(()=>null),
   recoveredPdf(m,d),
   id.startsWith('archive:')?null:kvGet<GuidanceExtractResult>('guidance-extract:v1:'+id).catch(()=>null),
  ]);
  const doc=stored&&matchesSource(m,d,stored)?stored:null;
  const excerpts=g&&matchesSource(m,d,g)&&g.status==='ok'&&Array.isArray(g.rows)?g.rows.map(x=>x?.quote):[];
  const transcript=d.kind==='TRANSCRIPT';
  let full=usefulScan(pdf?.scan)?pdf?.scan:usefulScan(doc?.callScan)?doc?.callScan:undefined;
  if(doc&&transcript&&!full){
   const raw=retainedText(doc,doc.text??'');
   const local=raw?scanStoredText(m,ticker,day,d.url,raw).scan:undefined;
   full=usefulScan(local)?local:(await retainedScans(m,[doc],warning)).get(id)?.scan;
  }
  const text=[doc?.text,...excerpts,...(d.excerpts||[]),...(pdf?.lines||[]),
    ...(doc?.callScan?.entries??[]).map(x=>x.text),...(pdf?.scan?.entries??[]).map(x=>x.text),
    doc?.callVoice?.management?.quote,pdf?.voice?.management?.quote].filter(Boolean).join('\n\n');
  const scan=full??scanCall(text,transcript);
  const source={...d,label:[d.label,doc?.title,doc?.periodHint].filter(Boolean).join(' ')};
  const periodMismatch=!!r&&validDay(day)&&day>=r.fd&&Date.parse(day)-Date.parse(r.fd)<=30*86400000&&!inResultWindow(source,r.fd,r.q||null);
  return {day,url:d.url,kind:d.kind,scan,periodMismatch,
   signals:m==='IN'&&transcript&&!periodMismatch?reviewedSignals(ticker,day,d.url):undefined,
   notes:m==='IN'&&transcript&&!periodMismatch?reviewedNotes(ticker,day,d.url):undefined,excerptOnly:!full,canRead:transcript&&exchangePdf(d.url)&&!full};
 }));
 const priority=(d:typeof candidates[number])=>Number(!isSecondary(d.url)&&!d.excerptOnly&&!d.periodMismatch)*16+Number(!!d.notes)*8+Number(!d.periodMismatch)*4+Number(!d.excerptOnly)*2+Number(!!d.scan.entries.length);
 const documents:IssuerBrief["documents"]=candidates.sort((a,b)=>b.day.localeCompare(a.day)||priority(b)-priority(a)).filter((d,i,all)=>all.findIndex(x=>x.kind===d.kind&&x.day===d.day)===i);
 const release=m==='IN'&&r?reviewedFiling(ticker,r.fd):undefined;
 if(release){
  const same=documents.findIndex(doc=>doc.url===release.url);
  const old=same<0?undefined:documents.splice(same,1)[0];
  documents.unshift(old?.scan.entries.length?{...release,scan:old.scan}:release);
 }
 const body:IssuerBrief={market:m,ticker,documents,ledger:m==='IN'&&r?reviewedLedger(ticker,r.fd,r.q):undefined,warnings:[...warning],result:r?listItem(r):undefined};
 return Response.json(body,{headers:{'Cache-Control':'private, no-store'}});
}

async function build(book:BookAnswer,timing:string[]){
 let stage=performance.now();
 function mark(name:string){
  const now=performance.now();
  timing.push(name+';dur='+Math.round(now-stage));
  stage=now;
 }
 const market=book.market,warning=new Set<string>();
 const records=new Map<string,Commitment[]>();
 const entries=await sources(book,warning,records);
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
  const doc:Document={day,kind:d.kind,url:d.url,rows:[],lines:d.excerpts};
  if(day.length===7){
   const links=months.get(t)??[];
   if(links.length<3){links.push(doc);months.set(t,links);}
   continue;
  }
  if(!inResultWindow(d,fd,r.q||null))continue;
  const list=selected.get(t)??[];
  if(list.filter(x=>x.kind===d.kind&&Math.abs(Date.parse(day)-Date.parse(x.day))<35*86400000).length>=3||
    (day<fd&&list.filter(x=>x.day<fd).length>=6))continue;
  identity.set(d.docId,d);list.push(doc);keys.set(d.docId,doc);selected.set(t,list);
 }
 async function batch<T>(ids:string[],key:(id:string)=>string,apply:(id:string,v:T)=>void){
  for(let i=0;i<ids.length;i+=75){
   const chunk=ids.slice(i,i+75);
   const values=await kvMGet<T>(chunk.map(key)).catch(()=>{warning.add('Some evidence could not be loaded.');return []});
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
 const guides=batch<GuidanceExtractResult>(ids,id=>'guidance-extract:v1:'+id,(id,x)=>{
  if(matchesSource(market,identity.get(id)!,x)&&x.status==='ok'&&Array.isArray(x.rows))keys.get(id)!.rows=x.rows.filter(g=>g&&typeof g.quote==='string'&&g.quote.trim()&&typeof g.period==='string');
 });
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
   const raw=retainedText(d,text);
   const cached=raw&&!usefulScan(d.callScan)?scanStoredText(market,d.ticker,doc.day,d.url,raw):undefined;
   const scan=usefulScan(d.callScan)?d.callScan:cached?.scan;
   if(usefulScan(scan))freshScans.add(id);
   else pending.push({...d,text:undefined,textGz:undefined});
   doc.voice=d.callVoice??(cached?cached.voice:raw?readVoice(raw):undefined);
   doc.lines=[...transcriptLines(text),...((scan??d.callScan)?.entries??[]).map(x=>x.text),...(doc.lines??[])];
  }catch{warning.add('Some transcript passages could not be read.')}
 });
 const calls=[...keys.keys()].filter(id=>keys.get(id)?.kind==='TRANSCRIPT');
 const transcripts=async()=>{
 if(calls.length){
  await texts;
  // The text archive contains the entire market. Only verified documents
  // without a current scan consume those older excerpts.
  const textArchive=pending.length?readTextStore(market).catch(()=>null):null;
  function applyPdf(id:string,item:Recovered){
   const d=keys.get(id)!;
   if(excluded.has(d)||!Array.isArray(item.lines)||freshScans.has(id)&&!usefulScan(item.scan))return;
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
  for(const id of calls)if(!freshScans.has(id)&&!keys.get(id)?.recovered){
   const evidence=publicEvidence(market,identity.get(id)!);
   if(evidence)applyPdf(id,evidence);
  }
  // A bounded batch is a memory limit, not a cap on eligible firms.
  // Avoid re-reading duplicate exchange copies covered by a verified PDF.
  const dayKey=(id:string)=>callIssuer(market,identity.get(id)?.ticker)+'|'+keys.get(id)!.day;
  const covered=new Set(calls.filter(id=>keys.get(id)?.recovered&&!excluded.has(keys.get(id)!)).map(dayKey));
  const missing=pending.filter(d=>!covered.has(dayKey(d.docId)));
  mark('documents');
  for(let i=0;i<missing.length;i+=16){
   const retained=await retainedScans(market,missing.slice(i,i+16),warning);
   for(const [id,{scan,voice}] of retained){
    const doc=keys.get(id)!;
    doc.voice??=voice;
    doc.lines=[...scan.entries.map(e=>e.text),...(doc.lines??[])];
    freshScans.add(id);
   }
   await yieldToServer();
  }
 }
 };
 const annual=new Map<string,Annual[]>();
 // Only collect history for a dated annual observation or a result still inside the post-print window.
 const eligible=market==='US'?book.rows.filter(r=>r.callPrint?.annual||Date.now()-Date.parse(r.fd)<=22*86400000).map(r=>symbolKey(r.t)):[];

 const estimates=batch<Record<string,{annualTrail?:Annual[]}>>(eligible,t=>'us-est:v2:'+t,(t,idx)=>{
  const trail=idx[Object.keys(idx).sort().pop()||'']?.annualTrail;
  if(Array.isArray(trail))annual.set(t,trail.filter(x=>typeof x?.day==='string'&&typeof x.end==='string'));
 });
 await Promise.all([guides,texts,transcripts(),estimates]);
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
  const item=reviewCall(r,market,docs,annual.get(t),records.get(t),market==='IN'?reviewedLedger(t,r.fd,r.q):undefined);
  if(market==='IN'&&!item.call)item.related=relatedDisclosure(t,r.fd);
  for(const d of months.get(t)??[])item.links.push({day:d.day,url:d.url,kind:d.kind});
  rows.push(item);
 }
 mark('scoring');
 return {market,at:new Date().toISOString(),version:book.v,rows,warnings:[...warning]};
}
const cache=new Map<BookMarket,{v:string;expiry:number;ready:boolean;task:ReturnType<typeof build>}>();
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
  function respond(data:Awaited<ReturnType<typeof build>>,state:'hit'|'miss'|'pending'|'ticker'){
   const scored=performance.now();
   const res=Response.json(data,{headers:{'Cache-Control':'private, no-store','X-Call-Cache':state}});
   const sent=performance.now();
   res.headers.set('Server-Timing',[`book;dur=${Math.round(loaded-start)}`,`calls;dur=${Math.round(scored-loaded)}`,...timing,`json;dur=${Math.round(sent-scored)}`].join(', '));
   return res;
  }
  const ticker=params.get('ticker')?.trim();
  if(ticker){
   const rows=book.rows.filter(r=>symbolKey(r.t)===symbolKey(ticker));
   const body:Awaited<ReturnType<typeof build>>=rows.length?await build({...book,rows},timing):
     {market:m,version:book.v,at:new Date().toISOString(),rows:[],warnings:[]};
   return respond(body,'ticker');
  }
  let wanted:Set<string>|null;
  try{wanted=requestedSymbols(params.get('tickers'))}
  catch{return Response.json({error:'Request up to 1000 tickers.'},{status:400})}
  const version=rankingVersion(book);
  let hit=cache.get(m);
  const state=!hit||hit.v!==version||hit.expiry<Date.now()?'miss':hit.ready?'hit':'pending';
  if(!hit||state==='miss'){
   const task=build(book,timing);
   const entry={v:version,expiry:Date.now()+900000,ready:false,task};
   cache.set(m,entry);
   hit=entry;
   task.then(()=>{entry.ready=true},()=>{if(cache.get(m)===entry)cache.delete(m)});
  }
  const result=await hit.task;
  if(result.warnings.length)hit.expiry=Math.min(hit.expiry,Date.now()+30000);
  return respond({...result,version:book.v,rows:selectRanking(result.rows,wanted)},state);
 }catch{return Response.json({error:'Call evidence is unavailable. Retry shortly.'},{status:503})}
}

const inFlight=new Map<string,Promise<Recovered>>();
export async function POST(req:Request){
 if(req.headers.get('sec-fetch-site')!=='same-origin'||!req.headers.get('content-type')?.startsWith('application/json')||!await hasSiteSession(req))return Response.json({error:'Sign in again.'},{status:403});
 const q=await req.json().catch(()=>null);
 const m=q?.market;
 if((m!=='IN'&&m!=='US')||typeof q?.ticker!=='string')return Response.json({error:'Invalid company.'},{status:400});
 try{
  if(!/^[A-Z0-9][A-Z0-9&._-]{0,29}$/.test(q.ticker))return Response.json({error:'Invalid issuer'},{status:400});
  const entries=await sources({market:m,rows:[{t:q.ticker}]},new Set());
  const d=entries.find(x=>callIssuer(m,x.ticker)===issuer(m,q.ticker)&&x.kind==='TRANSCRIPT'&&x.filedAt.slice(0,10)===q.day&&pdfAliases(x.url).includes(q.url));
  if(!d||!exchangePdf(d.url))return Response.json({error:'Open the source filing to check this document.'},{status:404});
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
  cache.delete(m);
  return Response.json({ok:true,speakers:!!(result.voice?.management||result.voice?.analysts),lines:result.lines.length});
 }catch{return Response.json({error:'Could not read the PDF. Retry or open the source directly.'},{status:503})}
}

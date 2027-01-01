import {autoKey,currentBrief,generateBrief,storedBrief,type AutoBrief} from './call-auto';
import {readCallPdf} from './call-auto-pdf';
import {scanCall} from './call-brief';
import type {GuidanceDocIndex} from './guidance-docs-types';
import {verifiedCallSources} from './verified-call-sources';
import {CONCALL_FEED_KEY,CONCALL_FEED_LASTGOOD_KEY} from './concall-feed';
import {isSecondary} from './call-secondary';
import {sources,publicEvidence} from './call-sources-server';
import {callIssuer,inResultWindow,recoveryKeys,pdfAliases,type CallSource} from './call-discovery';
import {exchangePdf,transcriptLines} from './call-evidence';
import {scanStoredText,usefulScan,retainedText,retainedScans} from './call-retained';
import {DOCS_INDEX_KEY,getDoc,type StoredDoc} from './guidance-docs-store';
import {matchesSource} from './call-source';
import {kvGet,kvSetNX,kvSetDurable,kvExistsMany} from './kv';
import type {BookAnswer,BookMarket} from './results-book';
import {yieldToServer} from './screener/yield';

export function recoveryQueue(book:BookAnswer,entries:CallSource[]){
 const rows=new Map(book.rows.map(r=>[callIssuer(book.market,r.t),r]));
 const current:CallSource[]=[],prior:CallSource[]=[];
 for(const d of entries){
  if(d.kind!=='TRANSCRIPT'||!exchangePdf(d.url)||publicEvidence(book.market,d))continue;
  const r=rows.get(callIssuer(book.market,d.ticker));
  if(!r||!inResultWindow(d,r.fd,r.q))continue;
  (d.filedAt.slice(0,10)<r.fd?prior:current).push(d);
 }
 // Alternate backfills with new calls. A busy results day must not starve older evidence.
 const queue:CallSource[]=[];
 for(let i=0;i<Math.max(current.length,prior.length);i++){
  if(current[i])queue.push(current[i]);
  if(prior[i])queue.push(prior[i]);
 }
 return queue;
}
async function recover(d:CallSource,key:string){
 const doc=d.docId.startsWith('archive:')?null:await getDoc(d.docId);
 let text:string|undefined;
 if(doc){
  if(!matchesSource('IN',d,doc)||usefulScan(doc.callScan))return 'stored';
  text=retainedText(doc,doc.text??'');
 }
 if(!text){
  const {extractPdfText}=await import('./pdf-text-extractor');
  for(const url of pdfAliases(d.url)){
   if(!exchangePdf(url))continue;
   const pdf=await extractPdfText(url,{maxBytes:10000000,timeoutMs:10000,parseTimeoutMs:16000}).catch(()=>null);
   if(pdf?.text&&pdf.source!=='FAILED'){text=pdf.text;break}
  }
 }
 if(!text)return 'retry';
 const parsed=scanStoredText('IN',d.ticker,d.filedAt.slice(0,10),d.url,text);
 if(!usefulScan(parsed.scan))return 'retry';
 await kvSetDurable(key,{...parsed,lines:transcriptLines(text)},180*86400);
 return 'saved';
}
export async function refreshCallEvidence(book:BookAnswer){
 if(book.market!=='IN'||!await kvSetNX('call:backfill:lock',1,480))return;
 const started=Date.now(),warning=new Set<string>();
 const entries=await sources(book,warning,undefined,undefined,true);
 const queue=recoveryQueue(book,entries);
 const cursorKey='call:backfill:cursor';
 const last=await kvGet<string>(cursorKey);
 const resume=last?queue.findIndex(d=>d.docId===last)+1:0;
 if(resume>0)queue.push(...queue.splice(0,resume));
 let cursor:string|undefined;
 const counters={candidates:queue.length,saved:0,stored:0,retry:0};
 for(let i=0;i<queue.length;i+=200){
  const batch=queue.slice(i,i+200);
  const keys=batch.map(d=>recoveryKeys('IN',d)[0]);
  const skip=await kvExistsMany(keys.flatMap(k=>[k,k+':checked']));
  if(!skip)throw Error('No evidence index');
  for(let j=0;j<batch.length;j++){
   if(skip[2*j]||skip[2*j+1])continue;
   const key=keys[j];
   if(!await kvSetNX(key+':checked',1,6*3600))continue;
   cursor=batch[j].docId;
   const result=await recover(batch[j],key).catch(()=>'retry' as const);
   counters[result]++;
   if(result==='stored')await kvSetDurable(key+':checked',1,7*86400);
   if(counters.saved+counters.retry>=24||counters.stored>=150||Date.now()-started>120000)break;
   await yieldToServer();
  }
  if(counters.saved+counters.retry>=24||counters.stored>=150||Date.now()-started>120000)break;
 }
 if(cursor)await kvSetDurable(cursorKey,cursor,86400);
 console.log('[call-evidence]',JSON.stringify({...counters,warnings:[...warning]}));
}

// Command Center briefs have a separate lifecycle from the evidence that
// contributes to scores. An old scan can still be useful for scoring without
// containing a single analyst question or its answer.
const usable=(x?:AutoBrief):x is AutoBrief=>currentBrief(x)&&(x.points.length>0||x.questions.length>0);

async function indexedCallText(doc:StoredDoc){
 let body:string|undefined;
 await retainedScans(doc.market,[doc],new Set(),text=>{body=text});
 return body;
}

export async function recoverBrief(market:BookMarket,d:CallSource,read={
 doc:getDoc, indexed:indexedCallText, pdf:readCallPdf,
}):Promise<AutoBrief|undefined>{
 if(d.kind!=='TRANSCRIPT'||isSecondary(d.url)||!callIssuer(market,d.ticker))return;
 const doc=d.docId.startsWith('archive:')?null:await read.doc(d.docId);
 if(doc&&!matchesSource(market,d,doc))return;
 if(usable(doc?.callBrief))return doc.callBrief;
 const generate=(text:string)=>{
  if(text.length>500000||text.includes('[…]'))return;
  const brief=generateBrief(text,scanCall(text));
  return usable(brief)?brief:undefined;
 };
 if(doc){
  const text=retainedText(doc,doc.text??'')||await read.indexed(doc).catch(()=>undefined);
  const local=text&&generate(text);
  if(local)return local;
 }
 for(const url of pdfAliases(d.url)){
  if(!exchangePdf(url)||(market==='US')!==(new URL(url).hostname==='www.sec.gov'))continue;
  const text=await read.pdf(url);
  const brief=text&&generate(text);
  if(brief)return brief;
 }
 return undefined;
}

// Bound ledger and archive discovery as well as network reads. Include a
// rotating slice of issuers without a result or a Conviction Beats entry.
export function briefIssuers(names:string[],last:string|null,size=100){
 const distinct=[...new Set(names.filter(Boolean))].sort();
 const start=last?distinct.findIndex(t=>t>last):0;
 return distinct.slice(Math.max(start,0),Math.max(start,0)+size);
}

async function issuerInventory(market:BookMarket,book:BookAnswer|null){
 const index=await kvGet<GuidanceDocIndex>(DOCS_INDEX_KEY);
 const docs=(index?.rows??[]).filter(d=>d.market===market&&d.kind==='TRANSCRIPT');
 const names=docs.map(d=>d.ticker||'');
 const priority=names.slice(0,8);
 if(market==='IN'){
  names.push(...verifiedCallSources.map(d=>d.ticker));
  type Feed={filings?:{symbol:string;subject:string;detail?:string}[]};
  for(const key of ['corp-filings:v1:latest',CONCALL_FEED_KEY(30),CONCALL_FEED_LASTGOOD_KEY]){
   const feed=await kvGet<Feed>(key);
   const calls=(feed?.filings??[]).filter(r=>r?.symbol&&/transcript/i.test(r.subject+' '+r.detail)).map(r=>r.symbol);
   priority.push(...calls.slice(0,6));
   names.push(...calls);
   if(key===CONCALL_FEED_KEY(30)&&feed?.filings?.length)break;
  }
 }
 if(book?.market===market)names.push(...book.rows.map(r=>r.t));
 names.push(...await historicalIssuers(market));
 return {names:names.map(t=>callIssuer(market,t)),priority:priority.map(t=>callIssuer(market,t))};
}

// The roster of archived symbols changes much less frequently than the feed.
// Cache identifiers only and never record an unavailable database as empty.
const rosters:Partial<Record<BookMarket,{until:number;names:string[]}>>={};
async function historicalIssuers(market:BookMarket){
 const old=rosters[market];
 if(old&&old.until>Date.now())return old.names;
 const {dbQuery}=await import('./db');
 const names:string[]=[];
 // Fetch identifiers only. sources() validates the issuer, market, publication
 // and exchange attachment, and eliminates notices and duplicate entries.
 const ledger=await dbQuery<{t:string}>(`SELECT substr(k,length('evidence:ledger:v1:')+1) AS t
  FROM kv_store WHERE k LIKE 'evidence:ledger:v1:%' AND (exp IS NULL OR exp>now())`).catch(()=>[]);
 names.push(...ledger.map(r=>r.t));
 if(market==='IN'){
  const history=await dbQuery<{symbol:string}>(`SELECT DISTINCT symbol FROM filing_archive
   WHERE market='IN' AND d BETWEEN current_date-480 AND current_date AND url IS NOT NULL`).catch(()=>[]);
  names.push(...history.map(r=>r.symbol));
 }
 if(names.length)rosters[market]={until:Date.now()+6*3600000,names};
 return names;
}

type BriefCursor={last:string;after?:string};
export function briefQueue(market:BookMarket,entries:CallSource[],batch:string[],previous?:BriefCursor){
 const order=new Map(batch.map((t,i)=>[t,i]));
 const eligible=entries.filter(d=>d.kind==='TRANSCRIPT'&&!isSecondary(d.url)&&!usable(storedBrief(market,d)));
 const backlog=eligible.filter(d=>order.has(callIssuer(market,d.ticker)))
  .sort((a,b)=>order.get(callIssuer(market,a.ticker))!-order.get(callIssuer(market,b.ticker))!);
 const start=previous?.after?backlog.findIndex(d=>autoKey(market,d)===previous.after)+1:0;
 const live=eligible.filter(d=>!order.has(callIssuer(market,d.ticker)));
 // Alternate by source so a busy filing day cannot monopolise the time limit.
 const work:{d:CallSource;cursor?:BriefCursor}[]=[];
 for(let i=0;i<Math.max(backlog.length-start,live.length);i++){
  const d=backlog[start+i];
  if(d){
   // Restart at this issuer and continue after this exact document, even
   // when a single company accounts for more than one whole pass.
   const pos=order.get(callIssuer(market,d.ticker))!;
   work.push({d,cursor:{last:batch[pos-1]??previous?.last??'',after:autoKey(market,d)}});
  }
  if(live[i])work.push({d:live[i]});
 }
 return work;
}
export async function refreshCallBriefs(market:BookMarket,book:BookAnswer|null){
 const prefix='call:brief:job:'+market;
 if(!await kvSetNX(prefix+':lock',1,480))return;
 const started=Date.now(),warning=new Set<string>();
 const {names,priority}=await issuerInventory(market,book);
 const previous=await kvGet<BriefCursor>(prefix+':cursor');
 const batch=briefIssuers(names,previous?.last??null);
 if(!batch.length)return;
 const rows=[...new Set([...priority,...batch].filter(Boolean))].map(t=>({t}));
 const entries=await sources({market,rows},warning);
 const work=briefQueue(market,entries,batch,previous??undefined);
 const keys=work.map(({d})=>autoKey(market,d));
 const skip=await kvExistsMany(keys.flatMap(k=>[k,k+':checked']));
 if(!skip)throw Error('Brief index unavailable');
 let tried=0,saved=0;
 let cursor=previous,paused=false;
 for(let i=0;i<work.length;i++){
  if(tried>=24||Date.now()-started>120000){paused=true;break}
  cursor=work[i].cursor??cursor;
  if(skip[2*i]||skip[2*i+1])continue;
  if(!await kvSetNX(keys[i]+':checked',1,6*3600))continue;
  tried++;
  const result=await recoverBrief(market,work[i].d).catch(()=>undefined);
  if(result){
   await kvSetDurable(keys[i],result,180*86400);
   saved++;
  }
  await yieldToServer();
 }
 if(!paused)cursor={last:batch[batch.length-1]};
 if(cursor)await kvSetDurable(prefix+':cursor',cursor,7*86400);
 console.log('[call-brief]',JSON.stringify({market,companies:rows.length,candidates:work.length,tried,saved,paused,warnings:[...warning]}));
}

import {probeLateCover,recordCover,coverIndexKey,type CoverIndex} from './call-cover-index';
import {autoKey,currentBrief,generateBrief,storedBrief,type AutoBrief} from './call-auto';
import {createHash} from 'node:crypto';
import {overlapTail} from './doc-search/chunker';
import {readCallPdf} from './call-auto-pdf';
import {scanCall} from './call-brief';
import type {GuidanceDocIndex} from './guidance-docs-types';
import {verifiedCallSources} from './verified-call-sources';
import {CONCALL_FEED_KEY,CONCALL_FEED_LASTGOOD_KEY} from './concall-feed';
import {isSecondary} from './call-secondary';
import {sources,publicEvidence} from './call-sources-server';
import {callIssuer,inResultWindow,recoveryKeys,pdfAliases,validDay,manifestCall,type CallSource} from './call-discovery';
import {exchangePdf,transcriptLines} from './call-evidence';
import {scanStoredText,usefulScan,retainedText,retainedScans} from './call-retained';
import {DOCS_INDEX_KEY,getDoc,docKey,decodeText,type StoredDoc} from './guidance-docs-store';
import {matchesSource} from './call-source';
import {kvGet,kvMGet,kvSetNX,kvSetDurable,kvExistsMany} from './kv';
import type {BookAnswer,BookMarket} from './results-book';
import {yieldToServer} from './screener/yield';

export function recoveryQueue(book:BookAnswer,entries:CallSource[]){
 const rows=new Map(book.rows.map(r=>[callIssuer(book.market,r.t),r]));
 const current:CallSource[]=[],prior:CallSource[]=[];
 for(const d of entries){
  if(d.kind!=='TRANSCRIPT'||!exchangePdf(d.url)||publicEvidence(book.market,d))continue;
  const r=rows.get(callIssuer(book.market,d.ticker));
  if(!r||!inResultWindow(d,r.fd,r.q)&&!(book.market==='IN'&&probeLateCover(d,r.fd,r.q)))continue;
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
async function recover(d:CallSource,key:string,covers:CoverIndex){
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
 const proof=recordCover(covers,d,text);
 if(proof){
  // Persist the guard before making any newly parsed evidence available.
  await kvSetDurable(coverIndexKey,covers,480*86400);
  if(proof.forwarded)return 'stored';
 }
 const parsed=scanStoredText('IN',d.ticker,d.filedAt.slice(0,10),d.url,text);
 if(!usefulScan(parsed.scan))return 'retry';
 await kvSetDurable(key,{...parsed,lines:transcriptLines(text)},180*86400);
 return 'saved';
}
export async function refreshCallEvidence(book:BookAnswer){
 if(book.market!=='IN'||!await kvSetNX('call:backfill:lock',1,480))return;
 const started=Date.now(),warning=new Set<string>();
 const entries=await sources(book,warning,undefined,undefined,true);
 const names=entries.filter(d=>d.kind==='TRANSCRIPT'&&!isSecondary(d.url)).map(d=>callIssuer('IN',d.ticker));
 void import('./india-call-snapshots').then(m=>m.collectIndiaEstimates(names)).catch(()=>console.warn('[india-call-estimates] pass unavailable'));
 const queue=recoveryQueue(book,entries);
 const covers=await kvGet<CoverIndex>(coverIndexKey)??{};
 for(const [key,c] of Object.entries(covers))if(!validDay(c.day)||Date.now()-Date.parse(c.day)>481*86400000)delete covers[key];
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
   const result=await recover(batch[j],key,covers).catch(()=>'retry' as const);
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

function fromTranscript(text:string){
 if(!text.trim()||text.length>500000||text.includes('[…]'))return;
 const brief=generateBrief(text,scanCall(text));
 return usable(brief)?brief:undefined;
}

// Collector IDs are only lookup keys. An archive pointer must independently
// match the exchange attachment, company and filing date on every source.
type Identity=Pick<StoredDoc,'docId'|'ticker'|'market'|'kind'|'filedAt'|'url'>;
type IndexedCall=Identity & {chars:number;indexed:string;parts:string[];complete:boolean};
const collectorId=(url:string)=>createHash('sha1').update(url).digest('hex').slice(0,20);
function sameArchive(d:CallSource,url:string,x:Identity){
 if(typeof x.filedAt!=='string'||!Number.isFinite(Date.parse(x.filedAt)))return false;
 const date=x.filedAt.slice(0,10);
 return x.market==='IN'&&x.kind==='TRANSCRIPT'&&x.url===url&&x.docId===collectorId(url)&&
  callIssuer('IN',x.ticker)===callIssuer('IN',d.ticker)&&validDay(date)&&
  (date===d.filedAt||date.slice(0,7)===d.filedAt);
}
const archiveReader={
 docs:(ids:string[])=>kvMGet<StoredDoc>(ids.map(docKey)),
 async indexed(ids:string[]){
  const {dbQuery}=await import('./db');
  // search_doc can outlive both the capped guidance index and its KV document.
  // The unique (doc_id,seq) constraint plus count and endpoints rules out gaps.
  return dbQuery<IndexedCall>(`
    SELECT d.doc_id AS "docId",d.ticker,d.market,d.kind,d.url,d.chars,
           to_char(d.filed_at,'YYYY-MM-DD') AS "filedAt",d.indexed_at::text AS indexed,
           (count(*)=d.chunk_count AND min(c.seq)=0 AND max(c.seq)=d.chunk_count-1
            AND max(length(c.body))<=10000) AS complete,
           array_agg(left(c.body,10000) ORDER BY c.seq) AS parts
    FROM search_doc d JOIN search_chunk c ON d.doc_id=c.doc_id AND c.market=d.market
       AND c.ticker=d.ticker AND c.kind=d.kind AND c.filed_at=d.filed_at
    WHERE d.market='IN' AND d.doc_id=ANY($1::text[]) AND d.source_level='full'
       AND d.kind='TRANSCRIPT' AND d.chars BETWEEN 1 AND 500000 AND d.chunk_count BETWEEN 1 AND 128
       AND c.seq BETWEEN 0 AND 127
    GROUP BY d.doc_id`,[ids]);
 },
};

// Display only. Never promote a recovered summary to scoring evidence.
export async function readArchiveBriefs(market:BookMarket,entries:CallSource[],read=archiveReader){
 const briefs=new Map<string,AutoBrief>();
 if(market!=='IN')return briefs;
 const today=new Date().toISOString().slice(0,10);
 const sources=entries.filter(d=>d.docId.startsWith('archive:')&&d.kind==='TRANSCRIPT'&&d.ticker&&
  /^https:\/\/www\.bseindia\.com\/xml-data\/corpfiling\/Attach(?:Live|His)\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.pdf$/i.test(d.url)&&
  manifestCall({day:d.filedAt,url:d.url,ticker:d.ticker},today)?.docId===d.docId);
 for(let i=0;i<sources.length;i+=8){
  const refs=sources.slice(i,i+8).flatMap(d=>pdfAliases(d.url).map(url=>({d,url,id:collectorId(url),key:autoKey(market,d)})));
  const ids=[...new Set(refs.map(r=>r.id))];
  const docs=await read.docs(ids).catch(()=>[]);
  const byId=new Map(ids.map((id,j)=>[id,docs[j]]));
  const consider=(key:string,b?:AutoBrief)=>{
   if(!usable(b))return;
   const old=briefs.get(key);
   if(!old||(!old.questions.length&&(b.questions.length||b.points.length>old.points.length)))briefs.set(key,b);
  };
  for(const {id,key,d,url} of refs){
   const doc=byId.get(id);
   if(!doc||!sameArchive(d,url,doc))continue;
   consider(key,doc.callBrief);
   if(briefs.get(key)?.questions.length)continue;
   let raw=typeof doc.text==='string'?doc.text:'';
   if(doc.textEnc==='gz64'&&doc.textGz){
    try{raw=decodeText(doc.textGz)}catch{raw=''}
   }
   const text=retainedText(doc,raw);
   if(text)consider(key,fromTranscript(text));
   if(!briefs.has(key)&&doc.callScan&&usefulScan(doc.callScan))consider(key,generateBrief('',doc.callScan));
  }
  const pending=refs.filter(r=>!briefs.get(r.key)?.questions.length);
  if(!pending.length)continue;
  const rows=await read.indexed([...new Set(pending.map(r=>r.id))]).catch(()=>[]);
  for(const {d,id,key,url} of pending){
   const x=rows.find(row=>row.docId===id),doc=byId.get(id);
   if(!x||!x.complete||!sameArchive(d,url,x)||!Number.isFinite(Date.parse(x.indexed))||x.chars<1||x.chars>500000)continue;
   if(doc&&(!sameArchive(d,url,doc)||x.filedAt!==doc.filedAt.slice(0,10)||
     !(Date.parse(x.indexed)>=Date.parse(doc.collectedAt))||x.chars<(doc.originalChars||0)))continue;
   if(!Array.isArray(x.parts)||!x.parts.length||x.parts.some(s=>typeof s!=='string'||!s.trim()||s.length>10000))continue;
   const text=x.parts.map((part,j)=>{
    const carry=j?overlapTail(x.parts[j-1]):'';
    return carry&&part.startsWith(carry+'\n')?part.slice(carry.length+1):part;
   }).join('\n\n');
   // Search chunks retain turn order but omit physical page separators.
   consider(key,fromTranscript(text.replace(/\f/g,'\n')));
   await yieldToServer();
  }
 }
 return briefs;
}

type BriefReader={doc:typeof getDoc;indexed:typeof indexedCallText;pdf:typeof readCallPdf;archive?:typeof readArchiveBriefs};
export async function recoverBrief(market:BookMarket,d:CallSource,read:BriefReader={
 doc:getDoc, indexed:indexedCallText, pdf:readCallPdf,archive:readArchiveBriefs,
}):Promise<AutoBrief|undefined>{
 if(d.kind!=='TRANSCRIPT'||isSecondary(d.url)||!callIssuer(market,d.ticker))return;
 const doc=d.docId.startsWith('archive:')?null:await read.doc(d.docId);
 if(doc&&!matchesSource(market,d,doc))return;
 if(usable(doc?.callBrief))return doc.callBrief;
 let fallback:AutoBrief|undefined;
 if(d.docId.startsWith('archive:')&&read.archive){
  fallback=(await read.archive(market,[d])).get(autoKey(market,d));
  if(fallback?.questions.length)return fallback;
 }
 if(doc){
  const text=retainedText(doc,doc.text??'')||await read.indexed(doc).catch(()=>undefined);
  const local=text&&fromTranscript(text);
  if(local)return local;
 }
 for(const url of pdfAliases(d.url)){
  if(!exchangePdf(url)||(market==='US')!==(new URL(url).hostname==='www.sec.gov'))continue;
  const text=await read.pdf(url).catch(()=>undefined);
  const brief=text&&fromTranscript(text);
  if(brief){
   if(brief.questions.length)return brief;
   if(!fallback||brief.points.length>fallback.points.length)fallback=brief;
  }
 }
 return fallback;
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
 const candidates=work.filter((_,i)=>!skip[2*i]&&!skip[2*i+1]).slice(0,24).map(x=>x.d);
 const archived=await readArchiveBriefs(market,candidates);
 const read={doc:getDoc,indexed:indexedCallText,pdf:readCallPdf,archive:async()=>archived};
 let tried=0,saved=0;
 let cursor=previous,paused=false;
 for(let i=0;i<work.length;i++){
  if(tried>=24||Date.now()-started>120000){paused=true;break}
  cursor=work[i].cursor??cursor;
  if(skip[2*i]||skip[2*i+1])continue;
  if(!await kvSetNX(keys[i]+':checked',1,6*3600))continue;
  tried++;
  const result=await recoverBrief(market,work[i].d,read).catch(()=>undefined);
  if(result){
   // A blocked PDF can become readable later. Keep excerpts eligible to upgrade.
   await kvSetDurable(keys[i],result,archived.get(keys[i])===result&&!result.questions.length?86400:180*86400);
   saved++;
  }
  await yieldToServer();
 }
 if(!paused)cursor={last:batch[batch.length-1]};
 if(cursor)await kvSetDurable(prefix+':cursor',cursor,7*86400);
 console.log('[call-brief]',JSON.stringify({market,companies:rows.length,candidates:work.length,tried,saved,paused,warnings:[...warning]}));
}

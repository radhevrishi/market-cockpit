import {sources,publicEvidence} from './call-sources-server';
import {callIssuer,inResultWindow,recoveryKeys,pdfAliases,type CallSource} from './call-discovery';
import {exchangePdf,transcriptLines} from './call-evidence';
import {scanStoredText,usefulScan,retainedText} from './call-retained';
import {getDoc} from './guidance-docs-store';
import {matchesSource} from './call-source';
import {kvGet,kvSetNX,kvSetDurable,kvExistsMany} from './kv';
import type {BookAnswer} from './results-book';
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

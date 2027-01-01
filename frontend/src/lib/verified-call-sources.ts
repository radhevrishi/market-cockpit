import {forwardedFiling} from './exchange-call-proof';
import index from './india-call-index.json';
import extracts from './india-call-evidence.json';
import reviews from './reviewed-call-notes.json';
import type {CallNotes,CallScan} from './call-brief';
import type {Voice} from './call-evidence';
import {secondaryCalls} from './call-secondary';
import {CALL_SCAN_VERSION} from './call-brief';
import signals from './reviewed-call-signals.json';
import other from './reviewed-other-disclosures.json';
import type {BriefSource,CallSignal} from './call-brief';
import targets from './reviewed-call-targets.json';
import {compareTarget,type Ledger,type PendingTarget} from './delivery-checks';
// Server-only filing inventory. Only use an extract on the same listing, day and
// source URL. The digest keys the local, reproducible extraction for that PDF.

const primary=index.sources.filter(d=>!forwardedFiling(d.url,d.ticker,d.day,'TRANSCRIPT'));
export const verifiedCallSources=[...primary,...secondaryCalls];
const notices=new Set(index.notices);
export const isCallNotice=(url:string)=>notices.has(url)||forwardedFiling(url);
const byReview=new Map(reviews.map(r=>[r.pdfSha256,r]));
const bySource=new Map(primary.map(d=>[JSON.stringify([d.ticker,d.day,d.url]),d.pdfSha256]));
const data=extracts as unknown as Record<string,{scanTextSha256?:string;scan:CallScan;voice?:Voice}>;

// A source URL alone cannot establish that the stored text was extracted
// from the same pages. Compare the exact input to scanCall / readVoice.
export function indexedText(ticker:string,day:string,url:string,textDigest:string){
 const key=bySource.get(JSON.stringify([ticker,day,url]));
 const doc=key?data[key]:undefined;
 return textDigest&&doc?.scanTextSha256===textDigest&&doc.scan.version===CALL_SCAN_VERSION?doc:undefined;
}
export function verifiedEvidence(ticker:string,day:string,url:string){
 const alt=secondaryCalls.find(d=>d.ticker===ticker&&d.url===url&&d.day===day);
 if(alt){
   const entries=alt.facts.map((text,i)=>({text,ids:i===1&&alt.lead!=null?[alt.lead]:[],stages:[],topic:ticker==='APOLLOHOSP'&&i===1?'Healthcare services':'Call summary',speaker:'StockScans automated transcript',kind:'Excerpt' as const}));
   return {scan:{entries,version:CALL_SCAN_VERSION,lines:entries.length,limited:true},lines:[] as string[],voice:undefined};
 }
 const key=bySource.get(JSON.stringify([ticker,day,url]));
 if(!key||!data[key])return;
 const {scan,voice}=data[key];
 // The transcript parser counts statements by line. For the supporting
 // quotation prefer a complete, attributed sentence from the same PDF.
 const quote=scan.entries.find(e=>e.kind==='Reported'&&e.speaker&&e.text.length<=360&&
   /\b(?:sales|revenue|ebitda|pbt|eps|pat|profit|turnover)\b/i.test(e.text)&&
   /\b(?:increased|grew|recorded|declined|delivered|reached|stood at)\b/i.test(e.text)&&/\d/.test(e.text));
 const management=voice?.management;
 return {scan,voice:quote&&management?.facts?{...voice,management:{...management,quote:quote.text}}:voice,lines:[] as string[]};
}

// A revised file or another filing from the same day needs a fresh review.
// Keep literal PDF anchors on the server for repeatable page-level audits.
export function reviewedNotes(ticker:string,day:string,url:string):CallNotes|undefined{
 const digest=bySource.get(JSON.stringify([ticker,day,url]));
 const doc:(CallNotes & {ticker:string;day:string})|undefined=digest?byReview.get(digest):extras.get(signature(ticker,day,url));
 if(!doc||doc.ticker!==ticker||doc.day!==day)return;
 const {callDay,lead,questions,watch}=doc;
 return {
  ...(callDay&&{callDay}),...(lead&&{lead}),
  ...(questions&&{questions:questions.map(({question,answer,page})=>({question,answer,page}))}),
  watch,points:doc.points.map(({title,body,page,extraPages})=>({title,body,page,...(extraPages&&{extraPages})})),
 };
}


const signature=(t:string,day:string,url:string)=>JSON.stringify([t,day,url]);
const published=new Map(primary.map(d=>[signature(d.ticker,'',d.url),d.day]));
const extras=new Map(other.map(d=>[signature(d.ticker,d.day,d.url),d]));
const bySignal=new Map(signals.map(d=>[d.pdfSha256,d]));
export function verifiedDay(ticker:string,url:string){
 return published.get(signature(ticker,'',url));
}
export function reviewedSignals(ticker:string,day:string,url:string):CallSignal[]|undefined{
 const key=signature(ticker,day,url);
 const sha=bySource.get(key);
 const doc=sha?bySignal.get(sha):extras.get(key);
 if(!doc||doc.ticker!==ticker||doc.day!==day)return;
 return doc.signals.flatMap(({id,state,why,page})=>{
  if(!Number.isInteger(id)||id<0||id>=15||!Number.isInteger(page)||page<1||
    (state!=='reported'&&state!=='plan'&&state!=='risk'))return [];
  return [{id,state,why,page}];
 });
}

// When a company published results without a call, keep its release available
// without creating transcript, speaker or delivery evidence.
export function reviewedFiling(ticker:string,fd:string):BriefSource|undefined{
 const doc=other.find(d=>d.ticker===ticker&&d.result===fd&&d.kind!=='TRANSCRIPT');
 if(!doc)return;
 const {day,kind,url,notice}=doc;
 return {day,kind,url,notice,canRead:false,excerptOnly:false,notes:reviewedNotes(ticker,day,url),
  signals:reviewedSignals(ticker,day,url),scan:{lines:0,limited:true,entries:[]}};
}
const later=new Map([['BEML','2026-11-05'],['VADILALIND','2026-10-30']]);
export function relatedDisclosure(ticker:string,fd:string){
 if(later.get(ticker)===fd){
  const doc=primary.find(x=>x.ticker===ticker&&x.day>fd);
  if(doc)return {label:'Later call',day:doc.day,url:doc.url};
 }
 const doc=reviewedFiling(ticker,fd);
 if(doc)return {label:doc.notice?'Call cancelled':doc.kind==='PRESENTATION'?'Presentation only':'Results only',day:doc.day,url:doc.url};
 return undefined;
}


export function reviewedLedger(ticker:string,fd:string,q?:string|null):Ledger{
 const quarter=q?.trim().toUpperCase().replace(/^Q([1-4])\s*FY\s*(?:20)?(\d\d)$/,'Q$1 FY$2')??'';
 const checks=targets.comparisons.flatMap(row=>{
  const check=compareTarget(row,ticker,fd,quarter);
  return check?[check]:[];
 });
 // The original filing period is pinned for reproducibility. Carry unclosed
 // annual commitments into later prints until the matching full year is reported.
 const pending:PendingTarget[]=[];
 for(const row of targets.open){
  if(row.ticker!==ticker||row.fd>fd||row.day>=fd)continue;
  const carry=row.fd<fd&&/^FY\d{2}$/.test(row.period)&&/^Q[1-4] FY\d{2}$/.test(quarter)&&quarter.endsWith(row.period);
  if(!carry&&(row.fd!==fd||quarter!==row.asOf))continue;
  pending.push(carry?{...row,status:quarter.startsWith('Q4')?'unresolved':row.status,
   reason:quarter.startsWith('Q4')?'Look for a comparable full-year disclosure.':row.reason}:row);
 }
 return {checks,pending};
}

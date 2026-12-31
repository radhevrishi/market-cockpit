// Server-only filing inventory. Only use an extract on the same listing, day and
// source URL. The digest keys the local, reproducible extraction for that PDF.
import index from './india-call-index.json';
import extracts from './india-call-evidence.json';
import reviews from './reviewed-call-notes.json';
import type {CallNotes,CallScan} from './call-brief';
import type {Voice} from './call-evidence';

import {secondaryCalls} from './call-secondary';
import {CALL_SCAN_VERSION} from './call-brief';
export const verifiedCallSources=[...index.sources,...secondaryCalls];
const notices=new Set(index.notices);
export const isCallNotice=(url:string)=>notices.has(url);
const bySource=new Map(index.sources.map(d=>[JSON.stringify([d.ticker,d.day,d.url]),d.pdfSha256]));
const data=extracts as unknown as Record<string,{scan:CallScan;voice?:Voice}>;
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
 const doc=digest&&reviews.find(r=>r.pdfSha256===digest&&r.ticker===ticker&&r.day===day);
 if(!doc)return;
 return {watch:doc.watch,points:doc.points.map(({title,body,page})=>({title,body,page}))};
}

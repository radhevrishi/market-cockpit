import {inCallWindow,type CallTiming} from './call-window';
import {manifestTiming,forwardedTranscript,forwardedFiling,exchangeCallTiming} from './exchange-call-proof';
import {createHash} from 'node:crypto';
import type {ExpectedSource} from './call-source';
import type {BookMarket} from './results-book';
import type {CompanyLedger} from './thesis/evidence-ledger';
import {filingPdf} from './call-evidence';
import {classifyConcallFiling} from './concall-feed';
import {bareSymbol,feedDateIso} from './thesis/filing-dates';
import {namesOtherCompany} from './filing-leak';
import {resolveTicker} from './bse-nse-mapping';
import {quarter} from './call-review';
import {symbolKey} from './transformation-rank';

export type CallSource=ExpectedSource & {timing?:CallTiming; label?:string; excerpts?:string[]};
export function callIssuer(market:BookMarket,symbol:string|null|undefined){
 const s=String(symbol??'').trim().toUpperCase();
 if(market==='US')return /^(?:NSE|BSE):|\.(?:NS|BO)$/.test(s)?'':s.replace(/^(NYSE|NASDAQ):/,'');
 if(/^(?:NYSE|NASDAQ):/.test(s))return '';
 const t=bareSymbol(symbolKey(s));
 return resolveTicker(t).nseSymbol||t;
}
export function archiveSymbols(market:BookMarket,tickers:string[]){
 const tickersByAlias=new Set<string>();
 for(const t of tickers){
  const key=callIssuer(market,t);
  if(!key)continue;
  tickersByAlias.add(key);
  tickersByAlias.add(symbolKey(t));
  if(market==='IN'){
   const code=resolveTicker(key).bseCode;
   if(code)tickersByAlias.add(code);
  }
 }
 return [...tickersByAlias];
}

export function validDay(day:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
}
function publication(raw:string,url:string,market:BookMarket){
 const d=feedDateIso(raw,url);
 if(!d||!validDay(d))return null;
 if(market==='IN'&&/^\d{4}-\d\d-\d\dT/.test(raw)&&/(?:Z|[+-]\d\d:\d\d)$/.test(raw)){
  const ms=Date.parse(raw);
  if(!Number.isFinite(ms))return null;
  return new Date(ms+330*60_000).toISOString().slice(0,10);
 }
 return d;
}
export function transcriptLabel(subject:string,detail=''){
 const words=(subject+' '+detail).replace(/\s+/g,' ');
 if(!/\btranscripts?\b/i.test(words)||/\b(?:invitation|intimation of schedule|scheduled to be held|will be available|will be uploaded|transcripts? (?:will|shall|would|to) be|annual general meeting|AGM|EGM|cancelled)\b/i.test(words))return false;
 const result=classifyConcallFiling(subject,detail);
 return result.is_transcript&&result.is_concall;
}

type ArchiveInput={ticker:string;url:string;date:string;title:string;detail?:string;company?:string;monthOnly?:boolean};
export function archivedCall(m:BookMarket,x:ArchiveInput,today:string):CallSource|null{
 const ticker=callIssuer(m,x.ticker);
 if(!ticker||!transcriptLabel(x.title,x.detail)||namesOtherCompany(x.detail,x.company,ticker)||
   namesOtherCompany(x.title,x.company,ticker))return null;
 const url=filingPdf(x.url);
 if(!url||(new URL(url).hostname==='www.sec.gov')!==(m==='US'))return null;
 const day=publication(x.date,url,m);
 if(!day||day>today)return null;
 const filedAt=x.monthOnly?day.slice(0,7):day;
 const label=[x.title,x.detail].filter(Boolean).join(' ');
 if(m==='IN'&&(forwardedFiling(url,ticker,filedAt,'TRANSCRIPT')||forwardedTranscript(label)))return null;
 const pointer=archivePointer(ticker,filedAt,url,label);
 const timing=m==='IN'&&!x.monthOnly?exchangeCallTiming(ticker,filedAt,url,label):undefined;
 if(timing)pointer.timing=timing;
 return pointer;
}

function archivePointer(ticker:string,filedAt:string,url:string,label:string):CallSource{
 return {ticker,docId:'archive:'+ticker+':'+createHash('sha256').update(url).digest('hex'),
    kind:'TRANSCRIPT',filedAt,url,label};
}

// For the server-bundled manifest only. A link to an issuer website does not
// authorize server-side fetching. POST still requires an exchange PDF.
export function manifestCall(row:{ticker:string;url:string;day:string;pdfSha256?:string},today:string){
 if(forwardedFiling(row.url,row.ticker,row.day,'TRANSCRIPT'))return;
 const ticker=callIssuer('IN',row.ticker);
 const date=row.day.length===7?row.day+'-01':row.day;
 if(!ticker||!validDay(date)||date>today||!/^https:\/\//i.test(row.url))return;
 const source=archivePointer(ticker,row.day,row.url,'Earnings call transcript');
 const timing=manifestTiming(row);
 if(timing)source.timing=timing;
 return source;
}

// Validate each fact too. Old ledgers may contain statements filed under a
// different symbol, or revisions retained in the active array.
export function activeLedger(ledger:CompanyLedger){
 const key=callIssuer(ledger.market,ledger.ticker);
 const periods=Object.fromEntries(Object.entries(ledger.periods).map(([name,p])=>[name,{
  ...p,facts:(p.facts??[]).filter(f=>f?.record_status!=='SUPERSEDED'&&!f?.superseded_by&&
    !!key&&callIssuer(ledger.market,f?.ticker)===key)
 }]));
 return {...ledger,periods};
}

export function ledgerCalls(m:BookMarket,ticker:string,ledger:CompanyLedger,today:string){
 const key=callIssuer(m,ticker);
 if(!key||ledger.market!==m||callIssuer(m,ledger.ticker)!==key)return [];
 const out:CallSource[]=[];
 for(const p of Object.values(ledger.periods)){
  for(const d of p.documents??[]){
   if(!d?.url)continue;
   const source=archivedCall(m,{ticker:key,date:d.date_iso||'',url:d.url,title:d.kind,detail:d.label,
     monthOnly:/screener\.in/i.test(d.source||'')&&/^[A-Za-z]+ 20\d\d$/.test(d.period||'')},today);
   if(!source)continue;
   // Only the active, explicitly sourced statements are context. These are
   // neither a transcript reconstruction nor evidence for speaker scoring.
   source.excerpts=[...new Set((p.facts??[]).filter(f=>f.source_document_id===d.id&&!!d.id&&
    callIssuer(m,f.ticker)===key&&f.record_status!=='SUPERSEDED'&&!f.superseded_by&&typeof f.source_quote==='string'&&f.source_quote.trim()&&
    (!f.source_url||filingPdf(f.source_url)===source.url)&&(!f.source_date||f.source_date.startsWith(source.filedAt.slice(0,10))))
     .map(f=>f.source_quote.trim()).filter(q=>q.length<=450))].slice(0,8);
   out.push(source);
  }
 }
 return out;
}

// A day from the exchange supersedes a month placeholder. Prefer an indexed
// document for the same URL so its extracted guidance remains available.
export function distinctCalls(m:BookMarket,entries:CallSource[]){
 const found=new Map<string,CallSource>();
 for(const d of entries){
  const issuer=callIssuer(m,d.ticker);
  if(!issuer||!d.url)continue;
  const url=d.url.replace('/AttachLive/','/AttachHis/');
  const key=JSON.stringify([issuer,d.kind,url,d.filedAt.slice(0,7)]);
  const old=found.get(key);
  if(!old){found.set(key,{...d});continue;}
  const priority=(x:CallSource)=>Number(!x.docId.startsWith('archive:'))*2+Number(x.filedAt.length>=10);
  const a=priority(d)-priority(old);
  const winner=a>0||(!a&&d.filedAt>old.filedAt)?d:old;
  const loser=winner===d?old:d;
  const sameDate=!loser.filedAt.slice(7)||loser.filedAt.slice(0,10)===winner.filedAt.slice(0,10);
  const timing=winner.timing??(sameDate?loser.timing:undefined);
  found.set(key,{...winner,...(timing?{timing}:{}),label:[winner.label,loser.label].filter(Boolean).join(' '),excerpts:sameDate?
    [...new Set([...(winner.excerpts??[]),...(loser.excerpts??[])])].slice(0,8):winner.excerpts});
 }
 return [...found.values()].sort((a,b)=>b.filedAt.localeCompare(a.filedAt)||
  Number(a.docId.startsWith('archive:'))-Number(b.docId.startsWith('archive:'))||a.url.localeCompare(b.url));
}

export function inResultWindow(d:CallSource,fd:string,q:string|null){
 const day=d.filedAt.slice(0,10);
 if(!validDay(day)||!validDay(fd))return false;
 const offset=(Date.parse(day)-Date.parse(fd))/86400000;
 if(offset<0)return offset<=-35&&offset>=-400&&d.kind==='TRANSCRIPT';
 if(!inCallWindow(day,fd,q,d.kind==='TRANSCRIPT'?d.timing:undefined))return false;
 return matchesQuarterLabel(d,q);
}

export function matchesQuarterLabel(d:CallSource,q:string|null){
 const expected=quarter(q);
 const stated=d.label?.replace(/[-’]/g,' ').match(/\b(?:Q[1-4]\s*(?:FY|CY)\s*'?(?:20)?\d{2}|(?:FY|CY)\s*'?(?:20)?\d{2}\s*Q[1-4])\b/gi)??[];
 return !stated.length||!!expected&&stated.every(t=>{
  const parsed=quarter(t.replace(/'/g,''));
  return parsed?.index===expected.index&&parsed.basis===expected.basis;
 });
}

export function pdfAliases(url:string){
 const other=url.startsWith('https://www.bseindia.com/xml-data/corpfiling/Attach')?
   (url.includes('/AttachHis/')?url.replace('/AttachHis/','/AttachLive/'):url.replace('/AttachLive/','/AttachHis/')):url;
 return url===other?[url]:[url,other];
}

export function recoveryKeys(market:BookMarket,d:CallSource){
 const archive=d.docId.startsWith('archive:');
 const keys:string[]=[];
 for(const url of pdfAliases(d.url)){
  const id=archive?'archive:'+d.ticker+':'+createHash('sha256').update(url).digest('hex'):d.docId;
  keys.push('call:source:v2:'+createHash('sha256')
   .update(JSON.stringify([market,d.ticker,id,d.filedAt,d.kind,url])).digest('hex'));
  // Old archive IDs are SHA-256 of a single immutable exchange URL, scoped to
  // the issuer. Never inherit a recovery from a legacy unqualified docId.
  if(archive&&market==='IN')keys.push('call:source:v1:'+id);
 }
 return keys.sort((a,b)=>Number(a.includes(":v1:"))-Number(b.includes(":v1:")));
}

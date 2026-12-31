import { holdingKey, needs, readOf, type DriverRow, type HoldingRead } from './portfolio-health';
import { isCashFund } from './tradebook/core';
import type { LibEntry, LibLine, LibMarket } from './company-library';
import type { Commitment } from './library-history';
import { archiveDate, archiveUrl } from './research-archive';

export const BOOK_PREFIX='mc:holding-review:v1:';
export const libraryPath=(market:LibMarket,ticker:string)=>'/concall-intel?'+new URLSearchParams({tab:'library',market,ticker});
export const bookDay=(market:LibMarket,at=Date.now())=>new Intl.DateTimeFormat('sv-SE',{timeZone:market==='IN'?'Asia/Kolkata':'America/New_York'}).format(at);
export const nextDay=(day:string)=>new Date(Date.parse(day)+86400000).toISOString().slice(0,10);

// A change detector only. Never persist quantities, prices, quotations or document URLs.
function fingerprint(parts:unknown[]) {
 const text=JSON.stringify(parts);
 let a=5381,b=2166136261;
 for(let i=0;i<text.length;i++){a=Math.imul(a,33)^text.charCodeAt(i);b=Math.imul(b^text.charCodeAt(i),16777619)}
 return [a,b].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
}
type Issue={key:string;version:string;category:string};
type Evidence={date:string;url:string;description:string;rank:number;line?:LibLine};
function evidence(entry:LibEntry|undefined,today:string) {
 const out:Evidence[]=[];
 const recent=(date:string|null):date is string=>!!date&&archiveDate(date)===date&&date<=today&&Date.parse(today)-Date.parse(date)<30*86400000;
 for(const line of Array.isArray(entry?.lines)?entry.lines:[]){
  const url=archiveUrl(line?.url);
  if(!line||[line.text,line.metric,line.period,line.quote].some(v=>typeof v!=='string')||
     line.before!=null&&typeof line.before!=='string')continue;
  if(!url||!recent(line.date)||line.check||!line.text||!line.metric||!line.period||!['LOWERED','RAISED','INITIAL'].includes(line.move??'')) continue;
  const direction=line.move==='LOWERED'?'lowered':line.move==='RAISED'?'raised':'initial';
  const description=[line.period,line.metric,line.worked?'implied growth':'guidance',direction,line.before?line.before+' → '+line.text:line.text].join(' ');
  out.push({date:line.date,url,description,rank:line.move==='LOWERED'?1:4,line});
 }
 const doc=entry?.last,url=archiveUrl(doc?.url);
 if(doc&&url&&recent(doc.date)&&!out.some(e=>e.url===url)&&['RESULTS_RELEASE','TRANSCRIPT','PRESENTATION'].includes(doc.kind))
  out.push({date:doc.date,url,rank:5,description:doc.kind==='RESULTS_RELEASE'?'Results release':doc.kind==='TRANSCRIPT'?'Call transcript':'Company presentation'});
 return out.sort((a,b)=>a.rank-b.rank||b.date.localeCompare(a.date)||a.description.localeCompare(b.description));
}

export function holdingQueue(market:LibMarket,rows:readonly DriverRow[],reads:ReadonlyMap<string,HoldingRead>,entries:ReadonlyMap<string,LibEntry>,today:string) {
 const reasons=new Map(needs(rows,reads).map(n=>[n.symbol,n]));
 return rows.flatMap(row=>{
  const {symbol}=row;
  if(isCashFund(symbol))return [];
  const ticker=market==='IN'?holdingKey(symbol):symbol.toUpperCase();
  const signals=evidence(entries.get(ticker),today),lead=signals[0];
  const need=reasons.get(symbol),h=readOf(reads,symbol),exit=h?.exit;
  if(!lead&&!need&&!row.stale)return [];
  const rank=Math.min(lead?.rank??99,need?[0,2,3,6,7][need.rank]:99,row.stale?2:99);
  const category=['Sell signal','Guidance cut','Price coverage','Trend','Guidance','New document','Trend','Exposure'][rank];
  const why=[need?.why,row.stale?'Stale quote':'',lead?.description].filter(Boolean).join(' · ');
  const key=BOOK_PREFIX+market+':'+fingerprint([symbol.toUpperCase()]);
  const version=fingerprint([key,row.quantity,row.cmp>0,!!row.stale,row.weight>=20?Math.floor(row.weight/5):0,need?.rank,h?.stage,h?.health,
    exit?.status,exit?.ref,exit?.exitDate,exit?.count,exit?.vsLinePct!=null&&exit.vsLinePct<0,
    signals.map(e=>[e.date,e.url,e.description,e.line?.quote,e.line?null:entries.get(ticker)?.last?.id])]);
  return [{key,version,category,why,symbol,ticker,rank,value:row.currentValue,signals}];
 }).sort((a,b)=>a.rank-b.rank||b.value-a.value||a.symbol.localeCompare(b.symbol));
}
export type HoldingIssue=ReturnType<typeof holdingQueue>[number];
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Review={version:string;at:number;next:string;category:string};
const digest=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{16}$/.test(s);
function validReview(v:Review,now:number) {
 return v&&digest(v.version)&&Number.isSafeInteger(v.at)&&v.at>0&&v.at<=now&&typeof v.category==='string'&&v.category.length<40&&!!v.next&&archiveDate(v.next)===v.next;
}
export function readHoldingReview(store:StorageLike,key:string,now=Date.now()):Review|null {
 try {const v=JSON.parse(store.getItem(key)??'null');return validReview(v,now)?v:null}catch{return null}
}
export function reviewState(issue:Issue,prior:Review|null,today:string) {
 return !prior?'new':prior.version!==issue.version?'changed':prior.next<=today?'due':'reviewed';
}
export function saveHoldingReview(store:StorageLike,issue:Issue,prior:Review|null,next:string|null,at=Date.now()){
 try{
  if(!/^mc:holding-review:v1:(IN|US):[a-f0-9]{16}$/.test(issue.key))return false;
  const raw=store.getItem(issue.key);
  if(raw!==(prior?JSON.stringify(prior):null))return false;
  if(next===null){store.removeItem(issue.key);return store.getItem(issue.key)===null}
  const review={version:issue.version,at,next,category:issue.category};
  if(!validReview(review,at)||next<bookDay(issue.key.startsWith(BOOK_PREFIX+'IN:')?'IN':'US',at))return false;
  const value=JSON.stringify(review);
  store.setItem(issue.key,value);
  return store.getItem(issue.key)===value;
 }catch{return false}
}

type Detail={market?:string;entry?:Pick<LibEntry,'t'|'lines'>;history?:{rows:Pick<Commitment,'url'|'date'|'period'|'quote'|'doc'|'version'|'index'>[]}};
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();
export function resolvePassage(path:string,line:LibLine,data:Detail) {
 const params=new URLSearchParams(path.split('?')[1]);
 if(data?.market!==params.get('market')||data.entry?.t!==params.get('ticker')||!line.quote)return path;
 // The list truncates long quotations. First recover a unique complete line,
 // then require a unique matching extraction in that same document.
 const lines=data.entry?.lines.filter(x=>x.url===line.url&&x.period===line.period&&x.date===line.date&&x.metric===line.metric&&x.text===line.text&&
   (x.quote===line.quote||line.quote.endsWith(' …')&&x.quote.startsWith(line.quote.slice(0,-2))));
 if(lines?.length!==1)return path;
 const matches=data.history?.rows.filter(r=>r.url===line.url&&archiveDate(r.date)===line.date&&r.period===line.period&&
  clean(r.quote)===clean(lines[0].quote)&&r.doc&&r.version&&Number.isInteger(r.index)&&r.index>=0);
 if(matches?.length!==1)return path;
 const {doc,version,period,index}=matches[0];
 return path+'&'+new URLSearchParams({doc,version,period,passage:String(index)});
}

export const BOOK_HANDOFF='mc:book-chart:pending:v1';
type Handoff=Issue&{prior:Review|null;why:string;at:number;from:string;ticker:string};
export function passHolding(store:StorageLike,x:HoldingIssue,prior:Review|null,from:string,at=Date.now()) {
 const {key,version,category,why,ticker}=x;
 store.setItem(BOOK_HANDOFF,JSON.stringify({key,version,category,why:why.slice(0,320),ticker,prior,at,from}));
}
export function readHandoff(store:StorageLike,list:{market:LibMarket;selected:string;from:string;at:number},now=Date.now()):Handoff|null{
 try{
  const v:Handoff=JSON.parse(store.getItem(BOOK_HANDOFF)??'null');
  if(!v||v.from!==list.from||v.ticker!==list.selected||!Number.isSafeInteger(v.at)||v.at>now||now-v.at>1800000||
    list.at<v.at-30000||!v.key.startsWith(BOOK_PREFIX+list.market+':')||!digest(v.version)||
    typeof v.category!=='string'||typeof v.why!=='string'||(v.prior!==null&&!validReview(v.prior,now)))return null;
  return v;
 }catch{return null}
}

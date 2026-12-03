// Shared read model for archived research; not a new grading or AI engine.
export type ArchiveMarket='IN'|'US';
export type ArchiveSource='graded earnings'|'filing intelligence'|'transformation archive';
export interface ArchiveEvent {id:string;market:ArchiveMarket;ticker:string;date:string;kind:string;label:string;headline:string;url:string|null;sources:ArchiveSource[];verification?:string}
export const ARCHIVE_MAX_TICKERS=40;
export const ARCHIVE_SOURCES:ArchiveSource[]=['graded earnings','filing intelligence','transformation archive'];
export function archiveTicker(v:unknown):string|null{
 if(typeof v!=='string')return null;
 const t=v.trim().toUpperCase().split('@')[0].replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/,'').replace(/\.(NS|BO)$/,'');
 return /^[A-Z0-9.&_-]{1,24}$/.test(t)?t:null;
}
export function archiveDate(v:unknown):string|null{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(v))return null;
 const d=v.slice(0,10),ms=Date.parse(d);
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===d?d:null;
}
export function archiveUrl(v:unknown):string|null{
 if(typeof v!=='string')return null;
 try{const u=new URL(v);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return null;u.hash='';return u.href}catch{return null}
}
export function mergeArchive(events:readonly ArchiveEvent[],from:string,to:string):ArchiveEvent[]{
 const map=new Map<string,ArchiveEvent>();
 for(const e of events){
  if(!archiveTicker(e.ticker)||!archiveDate(e.date)||e.date<from||e.date>to||!e.headline.trim())continue;
  // Same company, date, kind AND source document. Different claims or periods
  // on one date are not merged merely because their headlines resemble one another.
  const key=JSON.stringify([e.market,e.ticker,e.date,e.kind,e.url??e.headline,e.kind==='EARNINGS'?e.headline:'']);
  const old=map.get(key);
  map.set(key,old?{...old,sources:[...new Set([...old.sources,...e.sources])],verification:old.verification??e.verification}:{...e});
 }
 return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.ticker.localeCompare(b.ticker)||a.id.localeCompare(b.id));
}

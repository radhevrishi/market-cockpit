import {createHash} from 'node:crypto';
import type {BookAnswer} from './results-book';
import {symbolKey} from './transformation-rank';

// A quote refresh changes book.v, but does not change call evidence. Include
// every row field used by build / reviewCall and the order of the ranking.
// Hash once per immutable market snapshot, not once per tab or filter change.
const fingerprints=new WeakMap<BookAnswer['rows'],string>();
export function rankingVersion(book:BookAnswer){
 let digest=fingerprints.get(book.rows);
 if(!digest){
  const hash=createHash('sha256');
  for(const r of book.rows)hash.update(JSON.stringify([r.t,r.fd,r.q,r.sg,r.sq,r.gd,r.gl,r.guidanceSource,r.url,r.callPrint,r.reportedSales,r.reportedEps,r.filingPrecision,r.prevSalesYoy,r.prevSalesSource,r.salesBasis,r.salesEvidence]));
  digest=hash.digest('hex');
  fingerprints.set(book.rows,digest);
 }
 return book.market+':'+digest;
}

// Only shape a completed ranking. A filtered response never becomes the
// market cache. Empty input deliberately selects zero companies.
export function requestedSymbols(raw:string|null){
 if(raw===null)return null;
 const names=raw.split(',');
 if(names.length>1000||raw.length>32000)throw new RangeError('Too many symbols');
 return new Set(names.map(symbolKey).filter(Boolean));
}
export function selectRanking<T extends {t:string}>(rows:T[],wanted:Set<string>|null){
 return wanted?rows.filter(r=>wanted.has(symbolKey(r.t))):rows;
}

type Reading={warnings:string[];at:string};
type Entry<T>={value?:T;pending?:Promise<T>;fresh:number;until:number;retry:number};
type CacheState='hit'|'miss'|'pending'|'refreshing'|'retry';
const minute=60_000;
const freshFor=15*minute;
const staleLimit=45*minute;

// The full market and each screen have independent cold reads. A screen can
// reuse a complete market answer, but never substitutes for the full book.
// Cached values contain public company evidence only. A successful PDF
// recovery invalidates every scope, including any in-flight refresh.
export class RankingCache<T extends Reading>{
 private entries=new Map<string,Entry<T>>();
 private version='';
 clear(){this.entries.clear()}
 read(version:string,scope:string,build:(full:boolean)=>Promise<T>,now=Date.now()):{task:Promise<T>;state:CacheState}{
  if(this.version!==version){this.clear();this.version=version}
  const all=this.entries.get('');
  const exact=this.entries.get(scope);
  if(scope&&all?.value&&all.fresh>now&&(!exact?.value||exact.fresh<all.fresh))scope='';
  else if(scope&&!exact&&all?.value&&all.until>now)scope='';
  // Limit a flurry of distinct filters to two independent screen builds.
  // Excess requests join a single market build; single-issuer links bypass
  // this queue and remain usable even during a cold start.
  if(scope&&!this.entries.has(scope)){
   const active=[...this.entries].filter(([key,e])=>key&&e.pending).length;
   if(active>=2)scope='';
   else if(this.entries.size>=4){
    for(const [key,e] of this.entries)if(key&&!e.pending){this.entries.delete(key);break}
   }
  }
  let entry=this.entries.get(scope);
  if(entry?.value&&now<entry.fresh)return {task:Promise.resolve(entry.value),state:'hit'};
  if(!entry){entry={fresh:0,until:0,retry:0};this.entries.set(scope,entry)}
  const stale=entry.value&&entry.until>now?entry.value:undefined;
  const previous=entry.pending;
  if(!previous&&(!stale||now>=entry.retry)){
   const target=entry;
   target.pending=build(!scope);
   target.pending.then(result=>{
    target.pending=undefined;
    // Do not trade known good data for a partial background response.
    if(result.warnings.length&&stale){target.retry=Date.now()+30_000;return}
    const at=Date.now();
    target.value=result;
    target.fresh=at+(result.warnings.length?30_000:freshFor);
    target.until=result.warnings.length?target.fresh:at+staleLimit;
    target.retry=0;
   },()=>{
    target.pending=undefined;
    target.retry=Date.now()+30_000;
    if(!stale&&this.entries.get(scope)===target)this.entries.delete(scope);
   });
  }
  if(stale)return {state:entry.pending?'refreshing':'retry',task:Promise.resolve(stale)};
  return {state:previous?'pending':'miss',task:entry.pending!};
 }
}

import type {BookMarket} from './results-book';
import type {CallRow} from './call-review';
import {reviewGet} from './review-fetch';

export type Ranking={refreshing?:boolean;market:BookMarket;version:string;at:string;rows:CallRow[];warnings:string[]};
export function rankingURL(market:BookMarket,scope:string,rows:readonly {t:string}[]){
 const base='/api/v1/results-calls?market='+market;
 if(scope)return base+'&ticker='+encodeURIComponent(scope);
 if(!rows.length||rows.length>1000)return base;
 const tickers=[...new Set(rows.map(r=>r.t))].sort();
 if(tickers.some(t=>!t||t.includes(',')))return base;
 const list=tickers.map(encodeURIComponent).join(',');
 return list.length<=6400?base+'&tickers='+list:base;
}

// Session memory only. Limit large responses, reuse concurrent reads during
// tab changes, and never show a ranking from a different result revision.
const cache=new Map<string,{expires:number;data:Ranking}>();
const reads=new Map<string,Promise<Ranking>>();
const generation={IN:0,US:0};
export const keyFor=(version:string,url:string)=>url+'|'+version;
export function invalidateRanks(market:BookMarket){
 generation[market]++;
 for(const key of cache.keys())if(key.startsWith('/api/v1/results-calls?market='+market))cache.delete(key);
}
export function cachedRank(version:string,url:string){
 const key=keyFor(version,url);
 const entry=cache.get(key);
 if(entry&&entry.expires>Date.now())return entry.data;
 cache.delete(key);
 return undefined;
}
export class ResultChanged extends Error {}
export function loadRank(market:BookMarket,version:string,url:string){
 const epoch=generation[market],key=keyFor(version,url);
 const id=epoch+'|'+key;
 const active=reads.get(id);
 if(active)return active;
 const task=(async()=>{
  const res=await reviewGet(url,AbortSignal.timeout(60000),'no-cache',{timeoutMs:55000});
  if(!res.ok)throw Error('Call evidence unavailable');
  const data:Ranking=await res.json();
  if(data?.market!==market||!Array.isArray(data.rows)||!Array.isArray(data.warnings)||
    !data.rows.every(r=>typeof r?.t==='string'&&Array.isArray(r.parts)&&r.parts.length===5&&r.parts.every(p=>Number.isFinite(p?.points)&&Number.isFinite(p.available)&&p.points>=0&&p.points<=p.available&&Array.isArray(p.notes))&&Array.isArray(r.risks)&&Array.isArray(r.links)))throw Error('Invalid ranking');
  if(data.version!==version)throw new ResultChanged();
  // A fast stale response can finish before the reader mounts. Bridge
  // that handoff, expiring before its first scheduled refresh at 4s.
  if(res.headers?.get('X-Call-Cache')==='refreshing')data.refreshing=true;
  if(epoch===generation[market]&&(data.refreshing||!data.warnings.length)){
   cache.delete(key);
   cache.set(key,{data,expires:Date.now()+(data.refreshing?2000:180000)});
   while(cache.size>4)cache.delete(cache.keys().next().value!);
  }
  return data;
 })().finally(()=>reads.delete(id));
 reads.set(id,task);
 return task;
}

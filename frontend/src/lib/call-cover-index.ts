import {createHash} from 'node:crypto';
import {exchangeCallTiming,forwardedTranscript} from './exchange-call-proof';
import {callIssuer,matchesQuarterLabel,type CallSource,validDay} from './call-discovery';
import type {CallTiming} from './call-window';

// This is a tiny public metadata index, not a document cache. Only the
// existing locked recovery job writes it. No PDF text or account data.
export const coverIndexKey='call:exchange-cover:v1';
export type CoverIndex=Record<string,{day:string;timing?:CallTiming;forwarded?:true}>;
function key(d:CallSource){
 return createHash('sha256').update(JSON.stringify([callIssuer('IN',d.ticker),d.filedAt.slice(0,10),d.url])).digest('hex');
}
export function attachCovers(docs:CallSource[],covers:CoverIndex|null,forwarded?:Set<string>){
 if(!covers||!Object.keys(covers).length)return docs;
 return docs.flatMap(d=>{
  if(d.kind!=='TRANSCRIPT')return [d];
  const found=covers[key(d)];
  if(found?.forwarded){forwarded?.add(d.url);return [];}
  return found?.timing?[{...d,timing:found.timing}]:[d];
 });
}
export function recordCover(index:CoverIndex,d:CallSource,text:string):CoverIndex[string]|undefined{
 const day=d.filedAt.slice(0,10);
 if(!validDay(day)||d.kind!=='TRANSCRIPT')return;
 if(forwardedTranscript(text))return index[key(d)]={day,forwarded:true};
 const timing=exchangeCallTiming(callIssuer('IN',d.ticker),day,d.url,text);
 if(timing)return index[key(d)]={day,timing};
 return undefined;
}

// Only the recovery job probes this seven-day tail. Ranking still requires
// the actual issuer, explicit matching quarter and confirmed event date.
export function probeLateCover(d:CallSource,fd:string,q:string|null){
 if(d.kind!=='TRANSCRIPT'||d.timing||!q||!validDay(fd)||!validDay(d.filedAt.slice(0,10)))return false;
 const day=d.filedAt.slice(0,10);
 const lag=(Date.parse(day)-Date.parse(fd))/86400000;
 if(!(lag>30&&lag<=37)||!/^https:\/\/(?:nsearchives|archives)\.nseindia\.(?:in|com)\/corporate\//.test(d.url))return false;
 return matchesQuarterLabel(d,q);
}

import {kvGetStrict,kvExistsMany,kvSetDurable,kvSetNX} from './kv';
import {indiaEstimateKey,observe,type Trail} from './india-call-consensus';
import {indiaQuoteSummary} from './us-prices';

export function rotateIssuers(names:string[],last:string|null,limit:number){
 const sorted=[...new Set(names.filter(t=>/^[A-Z0-9][A-Z0-9&-]{0,28}$/.test(t)&&!/^\d+$/.test(t)))].sort();
 const i=last?sorted.findIndex(t=>t>last):0;
 return (i>0?sorted.slice(i).concat(sorted.slice(0,i)):sorted).slice(0,limit);
}
// Reuse the background transcript inventory. Never run on a page request.
// Each successful symbol is revisited at most once per day. Move on even
// after a provider failure, and yield quickly during an upstream outage.
export async function collectIndiaEstimates(names:string[]){
 const cursor='in-call-consensus:cursor';
 if(!names.length||!await kvSetNX(cursor+':lock',1,480))return;
 const list=rotateIssuers(names,await kvGetStrict<string>(cursor),120);
 let last='',checked=0,saved=0,errors=0;
 const start=Date.now();
 const recent=await kvExistsMany(list.map(t=>indiaEstimateKey(t)+':seen'));
 for(const [index,ticker] of list.entries()){
  if(checked>=20||Date.now()-start>45000||errors>=3)break;
  last=ticker;
  const key=indiaEstimateKey(ticker);
  if(recent?.[index]||!await kvSetNX(key+':seen',1,3600))continue;
  checked++;
  try{
   const raw=await indiaQuoteSummary(ticker);
   if(!raw){errors++;continue}
   const day=new Date(Date.now()+19800000).toISOString().slice(0,10);
   const item=observe(ticker,day,raw,await kvGetStrict<Trail>(key));
   if(item){await kvSetDurable(key,item,180*86400);saved++}
   await kvSetDurable(key+':seen',1,24*3600);
  }catch{errors++}
 }
 if(last)await kvSetDurable(cursor,last,7*86400);
 if(checked)console.log('[india-call-estimates]',JSON.stringify({checked,saved,errors}));
}

import {IPO_SCREEN,isIpoWinner} from '../screener/ipo-winner-route';

export const favoriteKey=(market:'IN'|'US') => `mc:screen-finder:v1:${market}-stars` as const;
export const FAVORITE_KEYS=[favoriteKey('IN'),favoriteKey('US')] as const;

function normalized(list:unknown):string[]{
  if(!Array.isArray(list))return [];
  const ids=list.filter((v):v is string=>typeof v==='string'&&!!v.trim()).map(v=>v.trim());
  return [...new Set(ids.map(id=>isIpoWinner(id)?IPO_SCREEN:id))];
}
export function parseStars(raw:string|null):string[]{
  try{return normalized(JSON.parse(raw??'[]'))}catch{return []}
}

// An ID absent on one side is a removal only if the device has seen it
// before. On first sync preserve both sets. Keep explicit reordering and
// append independent additions. The finder limits shortcuts, never storage.
export function mergeStars(local:unknown,remote:unknown,base?:unknown){
  const here=normalized(local),there=normalized(remote),before=normalized(base);
  if(!Array.isArray(local))return there;
  if(!Array.isArray(remote))return here;
  const prior=new Set(before),a=new Set(here),b=new Set(there);
  const localOrder=here.filter(k=>prior.has(k));
  const remoteOrder=there.filter(k=>prior.has(k));
  const reordered=(set:Set<string>,ids:string[])=>before.filter(k=>set.has(k)).some((k,i)=>ids[i]!==k);
  // A concurrent reorder is resolved consistently in favour of the published order.
  const remoteFirst=reordered(b,remoteOrder)||(!reordered(a,localOrder)&&before.length>0);
  return [...new Set(remoteFirst?[...there,...here]:[...here,...there])].filter(k=>!prior.has(k)||(a.has(k)&&b.has(k)));
}

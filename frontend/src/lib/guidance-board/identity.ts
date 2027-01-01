import {isRangeEqual,periodLabel,sameGuide,transaction} from './comparison';
import type {GbRecord} from './types';

type Identity = Pick<GbRecord,'d'|'ch'> & Partial<Pick<GbRecord,'id'|'m'|'t'|'upstreamId'|'also'>>;
export const originId=(r:Pick<GbRecord,'upstreamId'|'id'>)=>r.upstreamId??r.id;

/** The extractor keys on the first metric code, period and date. OTHER in
 * particular is shared by many unrelated KPIs. Use all the comparable
 * targets and both endpoints, independent of sorting, source mirrors, score
 * or review status. Keep the unshortened key for deduplication and React. */
export function disclosureKey(r:Identity){
  const targets=r.ch?.length?r.ch.map(c=>JSON.stringify([
    c.m,c.name,periodLabel(c.per),c.basis??'UNSTATED',c.scope??'unspecified',c.u,c.cur,c.pct,
    transaction(c.quote??''),c.m==='OTHER'&&c.name==='Other measure'?c.quote?.trim():null,c.b,c.a,
  ])):[...(r.also??[])];
  return JSON.stringify([r.m,r.t,r.d,r.upstreamId??r.id,[...new Set(targets)].sort()]);
}

export function distinctDisclosures<T extends Identity>(rows:readonly T[]):T[]{
  const seen=new Set<string>();
  return rows.filter(r=>{
    if(!r.id)return true;
    const key=disclosureKey(r);
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}

// Compact deterministic suffix, using the same two FNV seeds as guidance events.
function suffix(key:string){
  let a=2166136261,b=3266489917;
  for(let i=0;i<key.length;i++){
    const c=key.charCodeAt(i);
    a=Math.imul(a^c,16777619);
    b=Math.imul(b^c,16777619);
  }
  return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');
}

/** Preserve existing ids unless they collide. If a partial refresh only
 * contains one member, its stored siblings still identify this family. */
export function uniqueDisclosures<T extends GbRecord>(rows:readonly T[],history:readonly GbRecord[]=[]):T[]{
  const distinct=distinctDisclosures(rows);
  const split=new Set<string>(),seen=new Set<string>();
  for(const records of [distinct,history]){
    seen.clear();
    for(const r of records){
      const id=originId(r);
      if(r.upstreamId||seen.has(id))split.add(id);
      seen.add(id);
    }
  }
  return distinct.map(r=>{
    const id=originId(r);
    if(!id||!split.has(id)||r.upstreamId)return r;
    return {...r,upstreamId:id,id:id+'~'+suffix(disclosureKey(r))};
  });
}

/** A matching feed id does not imply the queue row was already ingested. */
export function coversFirst(o:GbRecord,r:GbRecord){
  if(o.m!==r.m||o.t!==r.t||o.d!==r.d)return false;
  return r.ch.length?r.ch.every(c=>o.ch.some(v=>sameGuide(v,c)&&isRangeEqual(c.a,v.a))):
    !!r.also.length&&o.src.u===r.src.u&&r.also.every(x=>o.also.includes(x));
}

import {createHash} from 'node:crypto';
import type {GbRecord} from './types';
import checked from './india-disclosures.json';

// The primary key also includes the extracted figures. A parser fix, changed
// target or amended disclosure invalidates this exact historical decision.
export function readingKey(r:GbRecord){
  // Ranking may permute two equally significant metrics. Canonicalize
  // only their order. A changed value, quote, period or count still fails.
  const payload=r.ch.map(c=>JSON.stringify([c.m,c.per,c.b,c.a,c.quote])).sort();
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0,28);
}
// A filing can have two parses under one event ID (live and archive links).
const byReading=new Map(checked.map(x=>[x.id+'|'+x.fingerprint,x]));
const location=(url:string)=>url.split('#')[0].replace('/AttachHis/','/AttachLive/').replace('nsearchives.nseindia.com/','nsearchives.nseindia.in/');

export function reviewDisclosure(r:GbRecord,today:string):GbRecord{
  if(r.m!=='IN'||r.k!=='UNSURE'||!r.src.u||!r.ch.length||r.d>today)return r;
  const x=byReading.get((r.upstreamId??r.id)+'|'+readingKey(r));
  if(!x||x.ticker!==r.t||x.indexed!==r.d||location(x.origin)!==location(r.src.u)||
     x.day>x.filed||x.filed>today)return r;
  const u=x.page?x.url+'#page='+x.page:x.url;
  const n=x.page?'Company disclosure · p. '+x.page:'Transcript excerpt · secondary source';
  // Exclude the rejected calculation from revision, price, delivery and
  // forecast history. Keep both document references and the dated quote.
  return {id:r.id,m:r.m,t:r.t,n:r.n,d:x.day,k:'CONTEXT',first:r.first,fl:[],
    src:{n,u,ty:r.src.ty,primary:!!x.page},why:x.detail,also:[x.category],text:[x.excerpt],ch:[],
    audit:{indexed:r.d,filed:x.filed,original:r.src.u,category:x.category}};
}

export function collapseReviews(rows:GbRecord[]){
  const seen=new Set<string>();
  return rows.filter(r=>{
    if(r.k!=='CONTEXT')return true;
    const key=JSON.stringify([r.m,r.t,r.d,r.audit?.category??r.review,r.why?.split(' Originally indexed')[0]]);
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  }).map(r=>r.k==='CONTEXT'?{...r,px:undefined,est:undefined,beat:undefined,jv:undefined,initialPe:undefined}:r);
}

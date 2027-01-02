import {sameGuide,isRangeEqual} from './comparison';
import {disclosureKey} from './identity';
import type {GbRecord,GbChange} from './types';

// The public board rolls off at 120 days. A prior may be another 130 days
// older than the earliest visible revision. Keep only the quoted comparisons,
// never stale prices, grades, AI answers or inferred delivery.
const DAY=86400000;
export function retainTargets(previous:readonly GbRecord[], current:readonly GbRecord[], cutoff:string,today:string) {
  const from=new Date(Date.parse(cutoff)-130*DAY).toISOString().slice(0,10);
  const out=new Map<string,GbRecord>();
  for(const [rows,older] of [[previous,true],[current,false]] as const){
    for(const r of rows){
      // In-window rows must be read afresh: a correction must not be undone
      // by the old cached version. Only roll forward out-of-window targets.
      if(r.m!=='IN'||r.k!=='INITIATE'||!r.t||!r.d||r.d<from||r.d>today||
        (older&&r.d>=cutoff)||!r.ch?.length||!r.src?.u||!r.src.primary)continue;
      if(!r.ch.some(c=>c.quote&&c.per&&c.per.startsWith('FY')))continue;
      const item:GbRecord={id:r.id,m:r.m,t:r.t,n:r.n,d:r.d,k:r.k,src:r.src,review:r.review,
        first:r.first,also:[],fl:[],why:'',ch:r.ch.map(c=>({...c,quote:(c.quote?.length??0)>800?undefined:c.quote}))};
      out.set(disclosureKey(item),item);
    }
  }
  return [...out.values()].sort((a,b)=>b.d.localeCompare(a.d)||a.id.localeCompare(b.id)).slice(0,2000);
}

export function archivedPriors(rows:readonly GbRecord[],cutoff:string) {
  const by=new Map<string,GbRecord[]>();
  for(const r of rows){
    if(r.m!=='IN'||!r.d||r.d>=cutoff||r.k==='CONTEXT')continue;
    const t=r.t.toUpperCase();
    if(!by.has(t))by.set(t,[]);
    by.get(t)!.push(r);
  }
  return (r:GbRecord,c:GbChange)=>{
    if(r.m!=='IN'||r.k!=='INITIATE'||r.d<cutoff)return;
    const matches=(by.get(r.t.toUpperCase())??[]).flatMap(prev=>
      prev.ch.filter(x=>sameGuide(c,x)).map(guide=>({prev,guide}))).sort((a,b)=>b.prev.d.localeCompare(a.prev.d));
    const top=matches[0];
    if(!top||Date.parse(r.d)-Date.parse(top.prev.d)>130*DAY)return;
    // Never walk past a disagreement to find a more convenient comparator.
    if(matches.some(x=>x.prev.d===top.prev.d&&(x.guide.review||x.prev.review?.length||
      x.prev.k==='UNSURE'||!isRangeEqual(x.guide.a,top.guide.a))))return;
    return top;
  };
}

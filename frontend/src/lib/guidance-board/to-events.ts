// Adapt checked board disclosures for Focus. Never let a superseded or
// quarantined revision back in through a duplicate of the original event.
import type { GuidanceEvent } from '../guidance-upgrades-types';
import { fromEvent, moved, sameGuide } from './normalise';
import type { GbChange, GbRow } from './types';

const point = (v:[number,number], c:GbChange, raw?:string) => ({
  metric:c.m, low:v[0],high:v[1], midpoint:(v[0]+v[1])/2, unit:c.pct?'%':c.u,
  currency:c.pct?undefined:c.cur,isGrowthRate:c.pct,period:c.per,raw:raw||'',basis:c.basis,
});
const PART = /same[- ](?:store|property|restaurant|shop|center|centre)|comparable[- ](?:store|restaurant|sales)|like[- ]for[- ]like|\bcomps?\b|\brental\b|\bsegment\b|\bdivision\b/i;
export function boardEvent(r:GbRow):GuidanceEvent {
  return {
    guidance_event_id:r.id,market:r.m,ticker:r.t,company:r.n,announcement_date:r.d,verification:'VERIFIED',
    taxonomy:r.k==='RAISE'?'formal_upgrade':'downgrade',classification:r.k==='RAISE'?'RAISE':'DOWNGRADE',
    primarySourceUrl:r.src?.u,whyNowDriver:r.why,
    changes:r.ch.filter(c=>!c.review&&!!c.b&&(c.m!=='OTHER'||!!c.name&&c.name!=='Other measure')).map(c=>({
      metric:c.m,boardMetric:c.name,before:c.b?point(c.b,c,c.priorQuote):null,after:point(c.a,c,c.quote),
      direction:!moved(c)?'FLAT':c.d!>0?'UP':'DOWN',absoluteChange:c.absolute??null,
      percentageChange:c.pct?null:c.d,percentagePointChange:c.pct?c.d:null,
      part:c.scope==='segment'||c.scope==='standalone'||PART.test(c.quote||(r.text??[]).join(' ')),
    })),
  } as unknown as GuidanceEvent;
}
export function focusEvents(rows:readonly GbRow[],window:readonly GuidanceEvent[]):GuidanceEvent[]{
  const ids=new Set(rows.map(r=>r.id)),day=new Set(rows.map(r=>r.m+':'+r.t+':'+r.d));
  const board=rows.filter(r=>(r.k==='RAISE'||r.k==='CUT')&&!r.newer&&!r.research?.expired&&r.ch.some(c=>c.m!=='OTHER'||!!c.name&&c.name!=='Other measure')).map(boardEvent);
  const added=window.filter(e=>{
    if(ids.has(e.guidance_event_id)||day.has(e.market+':'+String(e.ticker||'').toUpperCase()+':'+e.announcement_date?.slice(0,10)))return false;
    if(!e.classification)return true; // legacy events have no board representation
    const read=fromEvent(e,'');
    if(!read||!['RAISE','CUT'].includes(read.k))return false;
    return !rows.some(r=>r.t===read.t&&r.m===read.m&&r.d>read.d&&r.k!=='UNSURE'&&r.k!=='INITIATE'&&read.ch.some(c=>r.ch.some(o=>sameGuide(c,o))));
  });
  return [...board,...added];
}

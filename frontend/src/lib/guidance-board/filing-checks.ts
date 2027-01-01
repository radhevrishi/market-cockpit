import checks from './filing-checks.json';
import {sameGuide,isRangeEqual} from './comparison';
import { measure } from './normalise';
import type { GbChange,GbRecord } from './types';

// A bounded public evidence supplement. Dates refer to the call, not the
// later upload. Only rows with two exact comparable ranges enter the board.
// Never apply corrections by ticker alone or to a later company statement.
export function reviewedRates(records:readonly GbRecord[],today:string,first:string):GbRecord[]{
  const out:GbRecord[]=[];
  for(const entry of checks){
    if(!entry.pairs||!entry.quote||!entry.url||entry.day>today||(entry.filed&&entry.filed>today))continue;
    const nearby=records.filter(r=>r.t===entry.t&&r.m==='IN'&&(r.d===entry.day||r.src.u?.split('#')[0]===entry.url.split('#')[0]));
    const ch:GbChange[]=[];
    for(const [name,l,h,x,y] of entry.pairs){
      if(typeof name!=='string'||typeof l!=='number'||typeof h!=='number'||typeof x!=='number'||typeof y!=='number'||l>h||x>y||x<=l||y<=h)continue;
      const m=name==='Net profit growth'?'NET_PROFIT':name==='EBIT growth'?'EBIT':'OTHER';
      const b:[number,number]=[l,h],a:[number,number]=[x,y];
      const change=measure(m,true,b,a);
      ch.push({name,m,per:'FY27',basis:'UNSTATED',scope:'unspecified',pct:true,u:'%',cur:'',b,a,
        ...change,absolute:change.d,bps:change.d==null?null:Math.round(change.d*100),yoy:true,
        quote:entry.quote,priorQuote:entry.priorQuote});
    }
    const missing=ch.filter(c=>!nearby.some(r=>r.k!=='UNSURE'&&r.ch.some(o=>sameGuide(c,o)&&!o.review&&
      !!o.b&&isRangeEqual(o.b,c.b!)&&isRangeEqual(o.a,c.a))));
    if(missing.length)out.push({id:'checked:IN:'+entry.t+':'+entry.day,m:'IN',t:entry.t,n:entry.n,d:entry.day,k:'RAISE',ch:missing,
      also:[],src:{n:'Reviewed transcript',u:entry.url,ty:'TRANSCRIPT'},text:[entry.quote],why:'',fl:[],first});
  }
  return out;
}

// A transcript filed after the call can appear under two dates. Conflicting
// numbers for one identical measure disqualify both readings until review.
export function withReviewedRates(records:readonly GbRecord[],today:string,first:string):GbRecord[]{
  const added=reviewedRates(records,today,first);
  const disputes=new Set<GbRecord>();
  for(const a of added)for(const r of records){
    if(r.m!==a.m||r.t!==a.t||(r.d!==a.d&&r.src.u?.split('#')[0]!==a.src.u?.split('#')[0]))continue;
    if(!a.ch.some(c=>r.ch.some(o=>sameGuide(c,o)&&(!isRangeEqual(c.a,o.a)||o.b&&!isRangeEqual(c.b!,o.b)))))continue;
    disputes.add(a);disputes.add(r);
  }
  const reason='Conflicting readings of a reviewed transcript';
  return [...records,...added].map(r=>disputes.has(r)?{...r,k:'UNSURE',review:[...r.review??[],reason],
    ch:r.ch.map(c=>({...c,review:reason,d:null,e:null,absolute:null,bps:null}))}:r);
}

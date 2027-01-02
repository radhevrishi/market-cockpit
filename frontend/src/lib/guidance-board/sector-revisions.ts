import {indiaRevisionPairs} from '../guidance-india-revision';
import {parseTranscript} from '../radar-speakers';
import {measure,mid} from './normalise';
import type {GbChange} from './types';

type Band=[number,number];

export function disclosedPair(name:string,per:string,u:string,b:Band,a:Band,quote:string,m:GbChange['m']='OTHER'):GbChange{
  const pct=u==='%';
  const absolute=Math.round((mid(a)-mid(b))*1e8)/1e8;
  return {m,name,per,u,b,a,cur:u==='Cr'?'₹':'',pct,quote,priorQuote:quote,absolute,...measure(m,pct,b,a),
    ...(m==='REVENUE_GROWTH'?{yoy:true}:{}),
    ...(pct&&/^(?:ROA|ROE|NIM|EBITDA margin)$/.test(name)?{bps:Math.round(absolute*100)}:{})};
}

// Closed, explicitly labelled ranges only. The order of old and new is
// different in each layout. Keep bookings and profitability out of sales.
export function sectorRevisions(q:string):GbChange[]{
  const bank=/^We (?:raised|are raising|have raised) our profitability guidance for FY\s*['’]?(?:20)?(\d\d), ROA of (\d+(?:\.\d+)?)% to (\d+(?:\.\d+)?)% versus (\d+(?:\.\d+)?)% to (\d+(?:\.\d+)?)% earlier and ROE of (\d+(?:\.\d+)?)% to (\d+(?:\.\d+)?)% versus (\d+(?:\.\d+)?)% to (\d+(?:\.\d+)?)% earlier\.$/i.exec(q);
  const booking=/^(?:Accordingly, )?we are revising our FY\s*['’]?(?:20)?(\d\d) bookings growth guidance upwards from our earlier stated range of (\d+(?:\.\d+)?)% to (\d+(?:\.\d+)?)%, which was about INR\s*([\d,]+) crores to INR\s*([\d,]+) crores to the range of INR\s*([\d,]+) crores to INR\s*([\d,]+) crores, translating into (\d+(?:\.\d+)?)% to (\d+(?:\.\d+)?)% year-on-year growth\.$/i.exec(q);
  const x=bank??booking;
  if(!x||x.slice(2).some(s=>s.includes(',')&&!/^\d{1,3}(?:,\d{3})+$/.test(s)))return [];
  const per='FY'+x[1];
  const [a,b,c,d,e,f,g,h]=x.slice(2).map(s=>Number(s.replace(/,/g,'')));
  const changes=bank?[
    disclosedPair('ROA',per,'%',[c,d],[a,b],q),
    disclosedPair('ROE',per,'%',[g,h],[e,f],q),
  ]:[
    disclosedPair('Bookings',per,'Cr',[c,d],[e,f],q),
    disclosedPair('Bookings growth',per,'%',[a,b],[g,h],q),
  ];
  return changes.every(({a,b,pct})=>b&&b[0]>0&&b[1]>=b[0]&&a[1]>=a[0]&&a[0]>b[0]&&a[1]>b[1]&&
    Number.isFinite(a[1])&&(!pct||!bank||a[1]<=100))?changes:[];
}

// Shared by ingestion and reprocessing. Do not retain analyst suggestions,
// unlabeled sector statements or inconsistent pairs within a single call.
export function indiaRevisionQuotes(raw:string):string[]{
  const quotes=new Set(indiaRevisionPairs(raw).map(p=>p.after.comparisonText).filter((q):q is string=>!!q&&q.length<=800));
  if(/(?:bookings\s+growth|profitability)\s+guidance/i.test(raw)){
    const text=raw.replace(/\s+/g,' ').trim(),p=parseTranscript(text);
    const byPeriod=new Map<string,string|null>();
    if(p.ok)for(const t of p.turns){
      if(t.role!=='MANAGEMENT')continue;
      for(const q of text.slice(t.start,t.end).trim().split(/(?<=[.!?])\s+/)){
        if(q.length>800)continue;
        const [c]=sectorRevisions(q);
        if(!c)continue;
        const key=c.name+'|'+c.per;
        byPeriod.set(key,byPeriod.has(key)&&byPeriod.get(key)!==q?null:q);
      }
    }
    for(const q of byPeriod.values())if(q)quotes.add(q);
  }
  return [...quotes].slice(0,4);
}

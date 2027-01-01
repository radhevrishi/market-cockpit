export const sections=[
  ['today','Today'],['book','My book'],['ideas','Ideas'],['change','Business change'],['news','News'],['check','Review'],['research','More research'],
] as const;
export type HomeSection=typeof sections[number][0];
export const rooms=[
  ['watch','Watchlist','Your watchlist and the next seven days of results'],
  ['signals','News signals','In play and corporate news, with tracked companies first'],
  ['ranks','Rankings','Compare saved India and US setups with your filters'],
  ['movers','Movers','Price leaders and laggards, with drivers where available'],
  ['events','Filings','Special situations and reported business changes'],
  ['themes','Themes','Supply constraints, industry shifts and related companies'],
  ['risk','Sizing','Market context, position size and valuation'],
  ['checks','Alerts & data','Unread alerts, data coverage and signal outcomes'],
  ['tools','Shortcuts','Saved links, rearrangeable favourites and tools'],
] as const;
export type HomeRoom=typeof rooms[number][0];
export function homeLocation(hash:string):{section:HomeSection;room:HomeRoom}{
 const id=hash.replace(/^#/,'').replace(/^home-/,'');
 const room=rooms.find(([code])=>id==='research-'+code)?.[0];
 if(room||id==='data-freshness')return {section:'research',room:room??'checks'};
 const section=id==='act'?'book':sections.find(([key])=>id===key)?.[0]??'today';
 return {section,room:'watch'};
}

import {parseListSymbol} from './instrument-id';
/** A US-prefixed name must not select the same ticker on NSE. */
export function indiaWatch(raw:unknown):string[]{
  if(!Array.isArray(raw))return [];
  const tickers=new Set<string>();
  for(const item of raw){
    const value=typeof item==='string'?item:item?.ticker??item?.symbol;
    if(typeof value!=='string'||item?.market==='US')continue;
    const {t,m}=parseListSymbol(value);
    if(t&&m!=='US')tickers.add(t);
  }
  return [...tickers];
}
export function eventDay(iso:string,day:string){
  const n=(Date.parse(iso.slice(0,10))-Date.parse(day))/86400000;
  return Number.isInteger(n)&&n>=0&&n<=7?n:null;
}
export function recentNews(stamp:unknown,now:number,hours:number){
  if(typeof stamp!=='string')return false;
  const age=now-Date.parse(stamp);
  return age>=0&&age<hours*3600000;
}

import {weekCloseMs} from '../completed-weeks';
import type {ScreenMarket,ScreenRow} from './types';

export type StageMarket=ScreenMarket;
export type StageState='pass'|'other'|'unknown';
export type StageBatch={market:StageMarket;at:string;week:string;rows:Array<[string,number]>;unknown:number};
const WEEK=7*86400000;
export function stageWeek(m:StageMarket,now:number) {
  const close=weekCloseMs(now,m);
  const end=now<close?weekCloseMs(now-WEEK,m):close;
  return {end,week:new Date(end).toISOString().slice(0,10),next:now<close?close:weekCloseMs(now+WEEK,m)};
}

// This snapshot is keyed by NSE symbol in India. A numeric BSE code or a
// separate BSE listing cannot borrow the weekly stage of another security.
export function stageSymbol(ticker:string,market:StageMarket,exchange?:string) {
  let t=String(ticker??'').trim().toUpperCase();
  const ok=(x:string)=>market==='IN'?['IN','NSE'].includes(x):['US','NYSE','NASDAQ','AMEX','NYSEARCA','NYSEAMERICAN'].includes(x);
  if(exchange&&!ok(exchange.trim().toUpperCase()))return '';
  const colon=t.indexOf(':');
  if(colon>=0){
    if(!ok(t.slice(0,colon)))return '';
    t=t.slice(colon+1);
  }
  if(market==='IN')t=t.replace(/\.NS$/,'');
  if(!/^[A-Z0-9][A-Z0-9.&_-]{0,29}$/.test(t)||/^\d+$/.test(t)||/\.(?:BO|NS)$/.test(t))return '';
  return t;
}
const isWeekly=(n:unknown):n is number=>n===1||n===2||n===3||n===4;
type Input=Pick<ScreenRow,'t'|'twSt'|'sesD'|'scanAt'|'scanLive'|'exch'>;
export function weeklyStages(market:StageMarket,at:string,input:readonly Input[],now=Date.now()):StageBatch|null {
  const {end,week}=stageWeek(market,now),built=Date.parse(at);
  if(!Number.isFinite(built)||built<end||built>now+60_000)return null;
  const from=Math.floor(end/86400000),until=Math.floor(built/86400000);
  const seen=new Set<string>(),readings=new Map<string,number>();
  for(const row of input){
    const t=stageSymbol(row?.t,market);
    if(!t)continue;
    if(seen.has(t)){readings.delete(t);continue;}
    seen.add(t);
    if(market==='IN'&&row.exch?.length&&!row.exch.includes('NSE'))continue;
    // The screener computes twSt solely from completed exchange weeks.
    // sesD remains the most recent completed session even during live trading.
    const d=row.sesD??(row.scanAt&&!row.scanLive?Date.parse(row.scanAt)/86400000:NaN);
    if(!Number.isInteger(d)||d<from||d>until||!isWeekly(row.twSt))continue;
    readings.set(t,row.twSt);
  }
  return readings.size?{market,at,week,rows:[...readings],unknown:input.length-readings.size}:null;
}

export function parseStageBatch(raw:StageBatch,m:StageMarket,now=Date.now()){
  const {end,week}=stageWeek(m,now);
  const built=Date.parse(raw?.at);
  if(raw?.market!==m||raw.week!==week||!Number.isFinite(built)||built<end||built>now+60_000||
    !Number.isInteger(raw.unknown)||raw.unknown<0||!Array.isArray(raw.rows)||!raw.rows.length)return null;
  const map=new Map<string,StageState>();
  for(const pair of raw.rows){
    if(!Array.isArray(pair)||pair.length!==2||!isWeekly(pair[1])||!pair[0]||
      stageSymbol(pair[0],m)!==pair[0]||map.has(pair[0]))return null;
    map.set(pair[0],pair[1]===2?'pass':'other');
  }
  return {market:m,week,at:raw.at,unknown:raw.unknown,map};
}

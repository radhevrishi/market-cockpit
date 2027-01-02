import {lastCompletedSession} from '../exchange-calendar';
import {validAdr,type AdrStatus} from '../adr';
import {stageSymbol} from './stage-two';
import type {ScreenMarket,ScreenRow} from './types';

type Input=Pick<ScreenRow,'adrP'|'sesD'|'scanAt'|'scanLive'|'cc'|'pxConflict'|'exch'>;
export type AdrReading={value:number|null;date:string|null;status:AdrStatus};
export type AdrBatch={market:ScreenMarket;at:string;session:string;rows:Array<[string,number]|[string,null,string]>};
const active=new Map<ScreenMarket,{minute:number;session:string}>();
// Shared across direct snapshot rows. Avoid constructing an Intl formatter per US company.
export function adrSession(m:ScreenMarket){
  const minute=Math.floor(Date.now()/60_000);
  let item=active.get(m);
  if(!item||item.minute!==minute){
    item={minute,session:lastCompletedSession(m,new Date())};
    active.set(m,item);
  }
  return item.session;
}
function validDate(day:unknown):day is string {
  return typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
}
const missing:AdrReading={value:null,date:null,status:'unknown'};
// Top-level studies can include a live candle. In that case cc alone is
// the previous completed session's value. US quote-only cc has no studies.
export function adrReading(row:Input|null|undefined,market:ScreenMarket,session=adrSession(market)):AdrReading{
  if(!row||row.pxConflict||(market==='IN'&&row.exch?.length&&!row.exch.includes('NSE')))return missing;
  const day=row.sesD;
  const date=typeof day==='number'&&Number.isInteger(day)&&day>0&&day<100000?
    new Date(day*86400000).toISOString().slice(0,10):!row.scanLive&&validDate(row.scanAt)?row.scanAt:null;
  if(!date||date>session)return missing;
  const live=!!row.scanLive||!!row.scanAt&&row.scanAt>date;
  if(row.scanAt&&(!validDate(row.scanAt)||row.scanAt<date||live&&row.scanAt===date))return missing;
  const value=live?row.cc?.adrP:row.adrP;
  if(!validAdr(value))return missing;
  return date<session?{value:null,date,status:'stale'}:{value,date,status:'current'};
}

export function adrBatch(market:ScreenMarket,at:string,session:string,rows:readonly (Input&{t:string})[]):AdrBatch{
  const seen=new Set<string>(),out=new Map<string,AdrReading>();
  for(const row of rows){
    const t=stageSymbol(row?.t,market);
    if(!t)continue;
    if(seen.has(t)){out.delete(t);continue;}
    seen.add(t);
    const item=adrReading(row,market,session);
    if(item.date)out.set(t,item);
  }
  const batch:AdrBatch={market,at,session,rows:[]};
  for(const [t,r] of out){
    if(r.value!==null)batch.rows.push([t,r.value]);
    else if(r.date)batch.rows.push([t,null,r.date]);
  }
  return batch;
}
export function readAdrBatch(body:AdrBatch,m:ScreenMarket,session:string){
  if(body?.market!==m||body.session!==session||!Array.isArray(body.rows)||!Number.isFinite(Date.parse(body.at)))return null;
  const values=new Map<string,AdrReading>();
  for(const pair of body.rows){
    if(!Array.isArray(pair))return null;
    const [t,value,date]=pair;
    if(!t||t!==stageSymbol(t,m)||values.has(t))return null;
    if(value===null&&validDate(date)&&date<session)values.set(t,{value,date,status:'stale'});
    else if(pair.length===2&&validAdr(value))values.set(t,{value,date:session,status:'current'});
    else return null;
  }
  return {values,at:body.at,session};
}

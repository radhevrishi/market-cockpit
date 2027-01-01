import {createHash} from 'node:crypto';
import {kvGet,kvSet,kvSetNX} from '../kv';
import {lastCompletedSession,marketDate} from '../exchange-calendar';
import {getSnapshot} from './snapshot-cache';
import {liquid} from '../command-center/screens';
import {readBoard} from '../guidance-board/server';
import {restoreSavedBook} from '../results-book-server';
import {hiddenCandles} from './hidden-candles';
import {hiddenStrength,matchedSuffix} from './hidden-strength';
import {candidates,guidanceSignal,latestResults,quarter,snapshotBasis} from './hidden-research';
import {optionalPaused} from '../ops-controls';
import type {HiddenPayload,HiddenRow} from './hidden-types';
import {yieldToServer} from './yield';

type Cached={sessionCount:number;hash:string;payload:HiddenPayload};
const KEY='hidden-strength:IN:v1';
const HISTORY=245;
let local:{at:number;payload:HiddenPayload|null}|undefined;
let pending:Promise<HiddenPayload|null>|undefined;
const recent=(value?:string)=>!!value&&Date.parse(value)<=Date.now()+60_000&&Date.now()-Date.parse(value)<36*3600000;
async function build(asOf:string,today:string){
  const cached=await kvGet<Cached>(KEY).catch(()=>null);
  const old=cached?.payload;
  const previous=old&&old.asOf<=asOf?old:null;
  if(await optionalPaused('external'))return previous?{...previous,notes:['Refresh paused. Showing the saved scan.',...previous.notes]}:null;
  if(previous?.asOf===asOf&&Date.now()-Date.parse(previous.builtAt)<65000)return previous;
  const [snap,board,book]=await Promise.all([getSnapshot('IN'),readBoard('IN',true).catch(()=>null),restoreSavedBook('IN').catch(()=>null)]);
  if(!snap?.rows.length||!Number.isFinite(Date.parse(snap.builtAt))||Date.parse(snap.builtAt)>Date.now()+60000)throw Error('Missing screener snapshot');
  const freshUniverse=recent(snap.builtAt)||marketDate('IN',new Date(snap.builtAt))>=asOf;
  const universe=new Map<string,(typeof snap.rows)[number]>();
  const excluded=new Set<string>();
  for(const s of snap.rows){
    const t=s.t?.trim().toUpperCase();
    if(!t)continue;
    if(universe.has(t)||s.pxConflict)excluded.add(t);
    universe.set(t,s);
  }
  const earnings=latestResults(recent(book?.builtAt)?book?.rows??[]:[],asOf);
  const guidance=candidates(recent(board?.sourceAt)?board?.rows??[]:[],asOf,today);
  const names=[...universe.keys()].filter(t=>!excluded.has(t)).sort();
  const inputs=new Map(names.map(t=>{
    const s=universe.get(t)!;
    return [t,{...snapshotBasis(s,asOf),liquid:liquid(s,'IN')}] as const;
  }));
  const hash=createHash('sha256').update(JSON.stringify([asOf,today,freshUniverse,recent(book?.builtAt),recent(board?.sourceAt),
    names.map(t=>{const r=earnings.get(t);return [t,inputs.get(t),r?.fd,r?.tm,r?.sg,r?.pg,r?.q,r?.turn,r?.cadence,r?.precisionExcluded,r?.url];}),
    [...guidance.values()].map(g=>[g.t,g.d,g.ch,g.src.u,g.research?.risks,g.research?.watch])])).digest('hex');
  const reuse=cached?.hash===hash&&cached.payload.asOf===asOf?cached.sessionCount:0;
  if(cached&&reuse>=HISTORY)return cached.payload;
  // Workers and the web process share a lease. No extra service, one bulk
  // archive per trading session and no per-ticker price provider requests.
  if(!await kvSetNX(KEY+':lease',true,60))return previous;
  const prices=await hiddenCandles(names,asOf,HISTORY,reuse);
  const {stocks,index,sessions,notes}=prices;
  if(reuse>0&&sessions===reuse&&!stocks.size)return previous;
  if(!stocks.size||index.at(-1)?.d!==asOf||previous?.asOf===asOf&&
      (sessions<(cached?.sessionCount??0)||stocks.size<previous.priced*0.9))throw Error('Insufficient coverage');
  if(!freshUniverse)notes.push('Older Command Center universe. Multiple Crash Survivors withheld pending current turnover.');
  if(!recent(board?.sourceAt))notes.push('Guidance unavailable or over 36 hours old. Matches withheld.');
  if(!recent(book?.builtAt))notes.push('Results unavailable or over 36 hours old. Earnings matches withheld.');
  if(excluded.size)notes.push(excluded.size+' duplicates or conflicting quotes excluded.');
  const rows:HiddenRow[]=[];
  let priced=0,eligible=0,conflicts=0;
  for(const t of names){
    const s=inputs.get(t)!,bars=stocks.get(t);
    if(!bars||bars.at(-1)?.d!==asOf)continue;
    const snapshotClose=s.close;
    if(snapshotClose!=null&&snapshotClose>0&&Math.abs(snapshotClose/bars[bars.length-1].c-1)>0.02){conflicts++;continue;}
    const valid=matchedSuffix(bars,index);
    if(valid<2)continue;
    if(++priced%200===0)await yieldToServer();
    const record=earnings.get(t);
    const signals:HiddenRow['signals']=hiddenStrength(bars,index,quarter(record,s.earnD,asOf));
    if(freshUniverse&&valid>=121&&s.liquid)eligible++;
    if(signals.multiple&&(!freshUniverse||!s.liquid))delete signals.multiple;
    if(signals.earnings&&record?.url&&/^https?:\/\//i.test(record.url))signals.earnings.url=record.url;
    const g=guidance.get(t);
    if(g){
      const signal=guidanceSignal(g,bars,index,asOf,today);
      if(signal)signals.guidance=signal;
    }
    if(!Object.keys(signals).length)continue;
    const px=bars[bars.length-1].c;
    rows.push({t,n:s.n||t,px,chg:100*(px/bars[bars.length-2].c-1),signals});
  }
  if(!priced||previous?.asOf===asOf&&priced<previous.priced*0.9)throw Error('Price history incomplete');
  if(conflicts)notes.push(conflicts+' excluded for conflicting same-session closing prices.');
  notes.push('NSE daily files · '+sessions+' sessions · '+eligible+' liquid stocks with 121 continuous closes. Individual screens require different histories.');
  const payload:HiddenPayload={ok:true,sessions,asOf,builtAt:new Date().toISOString(),universe:universe.size,priced,rows,notes,
    snapshotAt:snap.builtAt,guidanceAt:board?.sourceAt,earningsAt:book?.builtAt};
  await kvSet(KEY,{sessionCount:sessions,hash,payload} satisfies Cached,7*86400);
  return payload;
}
export async function scanHidden(now=new Date()){
  const asOf=lastCompletedSession('IN',now);
  if(pending)return pending;
  if(local&&Date.now()-local.at<60000&&(!local.payload||local.payload.asOf===asOf))return local.payload;
  pending=build(asOf,marketDate('IN',now)).catch(async()=>{
    const old=(await kvGet<Cached>(KEY).catch(()=>null))?.payload??local?.payload;
    return old&&old.asOf<=asOf?{...old,notes:['Refresh incomplete. Showing the last saved scan.',...old.notes]}:null;
  }).then(payload=>{local={at:Date.now(),payload};return payload;}).finally(()=>{pending=undefined;});
  return pending;
}

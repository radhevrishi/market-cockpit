/** Durable portfolio revision boundary. No production writes from tests. */
import {createHash} from 'node:crypto';
import {kvGetPortfolioDurable,kvSetVersioned} from './kv';
import type {SnapshotHolding,SnapshotCursor} from './broker-snapshot';
import type {AutoScope} from './zerodha-auto-plan';
import {dropSeriesTwins} from './holding-twins';
import { CHAT_ID } from './config';
export class PortfolioConflict extends Error {}
export interface PortfolioState {holdings:SnapshotHolding[];updatedAt:string;version:number;exists:boolean;snapshotCursor?:SnapshotCursor;autoScope?:AutoScope}
type SavedPortfolio=Omit<PortfolioState,'exists'>&{hash:string};
export function decodePortfolioState(raw:unknown):PortfolioState {
 const empty={holdings:[],updatedAt:new Date(0).toISOString(),version:0,exists:false};
 if(raw===null)return empty;
 if(Array.isArray(raw)){
  if(raw.some(x=>typeof x!=='string'||!x.trim()))throw Error('Invalid legacy portfolio');
  return {...empty,exists:true,holdings:raw.map(symbol=>({symbol:symbol.trim().toUpperCase(),entryPrice:0,quantity:0,weight:0,addedAt:empty.updatedAt}))};
 }
 if(!raw||typeof raw!=='object')throw Error('Invalid portfolio record');
 const x=raw as Partial<SavedPortfolio>;
 if(!Array.isArray(x.holdings)||x.holdings.some(h=>!h||typeof h.symbol!=='string'))throw Error('Invalid portfolio holdings');
 const version=x.version??0;
 if(!Number.isSafeInteger(version)||version<0||(version>0&&typeof x.hash!=='string'))throw Error('Invalid portfolio revision');
 return {holdings:x.holdings,updatedAt:x.updatedAt??empty.updatedAt,version,exists:true,...(x.snapshotCursor?{snapshotCursor:x.snapshotCursor}:{}),...(x.autoScope?{autoScope:x.autoScope}:{})};
}
export function requirePortfolioRevision(current:number,expected:unknown,required:boolean){
 if(expected===undefined&&!required)return;
 if(typeof expected!=='number'||!Number.isSafeInteger(expected)||expected<0||expected!==current)throw new PortfolioConflict('Portfolio changed or revision missing; reload before saving.');
}
export async function readPortfolioState(key:string):Promise<PortfolioState>{
 const state=decodePortfolioState(await kvGetPortfolioDurable(key));
 // zzz1447 — the same shares stored under two series labels (KABRAEXTRU, KABRAEXTRU-BE) count once
 const holdings=dropSeriesTwins(state.holdings);
 return holdings===state.holdings?state:{...state,holdings};
}
/**
 * Same account and revision boundary as GET /api/portfolio. The browser vault can
 * lag a broker sync, even after a refresh. An explicit empty book is authoritative.
 */
export async function readIndiaHoldings(read = readPortfolioState): Promise<SnapshotHolding[]> {
  const book = await read(`portfolio:${CHAT_ID || 'default'}`);
  if (!book.exists || book.holdings.some(h => !h.symbol.trim() || !Number.isFinite(Number(h.quantity)))) {
    throw new Error('India holdings unavailable');
  }
  return book.holdings;
}
export async function savePortfolioState(key:string,base:PortfolioState,holdings:SnapshotHolding[],updatedAt=new Date().toISOString(),snapshotCursor=base.snapshotCursor,write:typeof kvSetVersioned=kvSetVersioned,autoScope=base.autoScope):Promise<PortfolioState>{
 // Validate every writer at the persistence boundary without rewriting notes or weights.
 normalizePortfolioReplacement(holdings);
 if(!Number.isFinite(holdings.reduce((sum,h)=>sum+h.entryPrice*h.quantity,0)))throw new InvalidPortfolioReplacement('Portfolio value exceeds numeric limits. No portfolio changes saved.');
 const digest=(h:SnapshotHolding[],c?:SnapshotCursor,a?:AutoScope)=>createHash('sha256').update(JSON.stringify({holdings:h,snapshotCursor:c,autoScope:a})).digest('hex');
 const hash=digest(holdings,snapshotCursor,autoScope);
 const next:SavedPortfolio={holdings,updatedAt,version:base.version+1,hash,...(snapshotCursor?{snapshotCursor}:{}),...(autoScope?{autoScope}:{})};
 const result=await write(key,next,base.version);
 if(!result.ok||!result.row)throw new PortfolioConflict('Concurrent portfolio update; reload before saving.');
 const saved=decodePortfolioState(result.row);
 if(result.row.hash!==hash||digest(saved.holdings,saved.snapshotCursor,saved.autoScope)!==hash||(!result.unchanged&&saved.version!==next.version)||(result.unchanged&&saved.version<base.version))throw Error('Durable portfolio acknowledgement does not match the requested state.');
 return saved;
}

export class InvalidPortfolioReplacement extends Error {}
/** Full replacement is all-or-nothing. Preserve the existing canonical format,
 * numeric strings, zero-valued watch-only holdings and explicit empty lists.
 * Never turn a malformed row into a missing holding or a fabricated ticker. */
export function normalizePortfolioReplacement(input:unknown,now=new Date().toISOString()):SnapshotHolding[]{
 if(!Array.isArray(input))throw new InvalidPortfolioReplacement('Expected a complete holdings array.');
 const seen=new Set<string>();
 return input.map((raw,i)=>{
  const fail=(field:string):never=>{throw new InvalidPortfolioReplacement('Invalid '+field+' on holding row '+(i+1)+'. No portfolio changes saved.');};
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('holding');
  const symbol=typeof raw.symbol==='string'?raw.symbol.trim().toUpperCase():'';
  if(!/^[A-Z0-9&-]+$/.test(symbol)||seen.has(symbol))return fail('or duplicate symbol');
  seen.add(symbol);
  const number=(field:string)=>{
   const value=raw[field];
   if(value==null||value==='')return 0;
   if(typeof value!=='number'&&typeof value!=='string')return fail(field);
   const n=Number(value);
   if(!Number.isFinite(n)||n<0)return fail(field);
   return n;
  };
  if(raw.addedAt&&typeof raw.addedAt!=='string')return fail('addedAt');
  if(raw.notes&&typeof raw.notes!=='string')return fail('notes');
  return {symbol,entryPrice:number('entryPrice'),quantity:number('quantity'),weight:number('weight'),addedAt:raw.addedAt||now,notes:raw.notes||''};
 });
}

/** Normalize before deriving weights; reject overflow instead of persisting
 * non-finite numbers (which JSON would silently serialize as null). */
export function finalizePortfolioMutation(input:unknown,now=new Date().toISOString()):SnapshotHolding[]{
 const holdings=normalizePortfolioReplacement(input,now);
 const total=holdings.reduce((sum,h)=>sum+h.entryPrice*h.quantity,0);
 if(!Number.isFinite(total))throw new InvalidPortfolioReplacement('Portfolio value exceeds numeric limits. No portfolio changes saved.');
 if(total>0)for(const h of holdings){
  if(h.weight===0)h.weight=Math.round((h.entryPrice*h.quantity/total)*10000)/100;
 }
 return holdings;
}

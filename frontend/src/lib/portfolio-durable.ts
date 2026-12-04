/** Durable portfolio revision boundary. No production writes from tests. */
import {createHash} from 'node:crypto';
import {kvGetPortfolioDurable,kvSetVersioned} from './kv';
import type {SnapshotHolding,SnapshotCursor} from './broker-snapshot';
export class PortfolioConflict extends Error {}
export interface PortfolioState {holdings:SnapshotHolding[];updatedAt:string;version:number;exists:boolean;snapshotCursor?:SnapshotCursor}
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
 return {holdings:x.holdings,updatedAt:x.updatedAt??empty.updatedAt,version,exists:true,...(x.snapshotCursor?{snapshotCursor:x.snapshotCursor}:{})};
}
export function requirePortfolioRevision(current:number,expected:unknown,required:boolean){
 if(expected===undefined&&!required)return;
 if(typeof expected!=='number'||!Number.isSafeInteger(expected)||expected<0||expected!==current)throw new PortfolioConflict('Portfolio changed or revision missing; reload before saving.');
}
export async function readPortfolioState(key:string):Promise<PortfolioState>{
 return decodePortfolioState(await kvGetPortfolioDurable(key));
}
export async function savePortfolioState(key:string,base:PortfolioState,holdings:SnapshotHolding[],updatedAt=new Date().toISOString(),snapshotCursor=base.snapshotCursor,write:typeof kvSetVersioned=kvSetVersioned):Promise<PortfolioState>{
 const hash=createHash('sha256').update(JSON.stringify({holdings,snapshotCursor})).digest('hex');
 const next:SavedPortfolio={holdings,updatedAt,version:base.version+1,hash,...(snapshotCursor?{snapshotCursor}:{})};
 const result=await write(key,next,base.version);
 if(!result.ok||!result.row)throw new PortfolioConflict('Concurrent portfolio update; reload before saving.');
 return decodePortfolioState(result.row);
}

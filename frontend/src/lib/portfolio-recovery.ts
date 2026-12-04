import type {SnapshotHolding} from './broker-snapshot';
type RecoveryStorage=Pick<Storage,'getItem'|'setItem'>;

/** Preserve each distinct unsynced draft, including an explicit empty list.
 * Never overwrite malformed history or report a failed write as saved. */
export function appendPortfolioRecovery(storage:RecoveryStorage,key:string,draft:readonly SnapshotHolding[],at=new Date().toISOString()):void{
 const raw=storage.getItem(key);
 const history:unknown=raw===null?[]:JSON.parse(raw);
 if(!Array.isArray(history)||history.some(x=>!x||typeof x!=='object'||!Array.isArray(x.holdings)||typeof x.at!=='string'))throw Error('Recovery history is unreadable');
 const serialized=JSON.stringify(draft);
 if(history.some(x=>JSON.stringify(x.holdings)===serialized))return;
 storage.setItem(key,JSON.stringify([...history,{at,holdings:draft}]));
}

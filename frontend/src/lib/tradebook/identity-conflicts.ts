import type {Trade} from './core';
type Economics=Pick<Trade,'key'|'symbol'|'side'|'qty'|'price'>;
/** ISIN may be absent from one export; identity and execution economics may not disagree.
 * Never overwrite either execution when a conflict requires owner reconciliation. */
export function assertCompatibleExecutions(incoming:readonly Economics[],stored:readonly Economics[]=[]){
 const seen=new Map<string,Economics>();
 for(const t of [...stored,...incoming]){
  const old=seen.get(t.key);
  if(old&&(old.symbol!==t.symbol||old.side!==t.side||Number(old.qty)!==Number(t.qty)||Number(old.price)!==Number(t.price)))throw Error('Trade execution identity conflict; no batch changes saved.');
  seen.set(t.key,t);
 }
}

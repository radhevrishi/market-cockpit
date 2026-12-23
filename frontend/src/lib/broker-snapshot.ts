/**
 * Strict, local broker snapshot format. No credential fields, no network,
 * no trade actions. Existing holdings are reconciled, never averaged in.
 * Absent symbols are retained: a statement can cover only one account.
 */
import {seriesBase,isSeriesTwin} from './holding-twins';
export interface BrokerPosition {symbol:string;exchange:'NSE'|'BSE';entryPrice:number;quantity:number}
export interface SnapshotHolding {symbol:string;entryPrice:number;quantity:number;weight:number;addedAt:string;notes?:string}
export const SNAPSHOT_MAX_BYTES=200_000;
export const SNAPSHOT_MAX_ROWS=500;
/** Check file type BEFORE size: a Console Excel tradebook belongs in Tradebook. */
export function snapshotUploadError(name:string,size:number):string|null{
 if(/\.(xlsx|xls|xlsm)$/i.test(name)||/tradebook/i.test(name))return 'This is a tradebook or Excel file. Open Portfolio → Tradebook to upload historical trades. Automatic Zerodha sync needs no file.';
 if(!/\.csv$/i.test(name))return 'Select a normalized holdings CSV, or use Connect Zerodha without an attachment.';
 if(!Number.isFinite(size)||size<=0)return 'The holdings CSV is empty or invalid.';
 if(size>SNAPSHOT_MAX_BYTES)return 'Holdings CSV exceeds 200 KB. For historical tradebooks use Portfolio → Tradebook; for current holdings use Connect Zerodha without a file.';
 return null;
}
export type SnapshotResult={ok:true;positions:BrokerPosition[];asOf:string}|{ok:false;error:string};
const positive=(s:string)=>/^\d+(?:\.\d+)?$/.test(s)&&Number.isFinite(Number(s))&&Number(s)>0;
const dateOk=(s:string)=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString().replace('.000Z','Z')===s;
export function parseIndiaSnapshot(text:string,now=Date.now()):SnapshotResult{
 const fail=(error:string):SnapshotResult=>({ok:false,error});
 if(typeof text!=='string'||text.length>SNAPSHOT_MAX_BYTES)return fail('Snapshot exceeds size limit.');
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>s.trim());
 if(lines[0]!=='symbol,exchange,quantity,average_price,as_of')return fail('Expected the normalized holdings CSV header (symbol,exchange,quantity,average_price,as_of). For historical trades use Portfolio → Tradebook; direct Zerodha sync needs no file.');
 if(lines.length<2||lines.length>SNAPSHOT_MAX_ROWS+1)return fail('Snapshot is empty or exceeds 500 positions.');
 const positions:BrokerPosition[]=[],seen=new Set<string>();let asOf='';
 for(const [i,line] of lines.slice(1).entries()){
  const cols=line.split(',');if(cols.length!==5)return fail('Invalid column count on row '+(i+2)+'.');
  const [symbol,exchange,quantity,price,at]=cols;
  if(!/^[A-Z0-9][A-Z0-9&-]{0,29}$/.test(symbol)||(exchange!=='NSE'&&exchange!=='BSE'))return fail('Invalid Indian listing on row '+(i+2)+'.');
  if(seen.has(symbol))return fail('Duplicate symbol or exchange ambiguity on row '+(i+2)+'.');
  if(!positive(quantity)||!Number.isSafeInteger(Number(quantity))||Number(quantity)>1e9||!positive(price)||Number(price)>1e9)return fail('Invalid quantity or average cost on row '+(i+2)+'.');
  if(!dateOk(at)||Date.parse(at)>now+60_000||now-Date.parse(at)>7*86400_000||(asOf&&asOf!==at))return fail('Snapshot timestamp is stale, future-dated or inconsistent.');
  // The legacy India book has no exchange discriminator. Do not silently
  // map BSE-only instruments to an NSE quote.
  if(exchange!=='NSE')return fail('BSE holding needs manual listing reconciliation; the India book uses NSE symbols.');
  seen.add(symbol);asOf=at;positions.push({symbol,exchange,quantity:Number(quantity),entryPrice:Number(price)});
 }
 return {ok:true,positions,asOf};
}
export function reconcileIndiaSnapshot(current:readonly SnapshotHolding[],positions:readonly BrokerPosition[],now:string){
 const key=(s:string)=>s.trim().toUpperCase();
 const bySymbol=new Map<string,SnapshotHolding>();
 for(const h of current){const k=key(h.symbol);if(bySymbol.has(k))throw Error('Existing duplicate holding requires manual reconciliation.');bySymbol.set(k,h);}
 const seen=new Set<string>();const added:string[]=[],changed:string[]=[],unchanged:string[]=[],relabeled:string[]=[];
 // zzz1447 — the broker renames a share when its series changes (KABRAEXTRU → KABRAEXTRU-BE). When the book holds the company under
 // one other label and the broker does not list that label, it is the same row: updated under its own name, never added a second time.
 const listed=new Set(positions.map(p=>key(p.symbol)));
 const rowFor=(k:string)=>{
  if(bySymbol.has(k))return k;
  const same=[...bySymbol.keys()].filter(x=>seriesBase(x)===seriesBase(k)&&!listed.has(x)&&!seen.has(x));
  return same.length===1?same[0]:k;
 };
 for(const p of positions){
  const listedAs=key(p.symbol);if(seen.has(listedAs))throw Error('Duplicate snapshot holding.');
  const k=rowFor(listedAs);seen.add(listedAs);seen.add(k);if(k!==listedAs)relabeled.push(k);
  const old=bySymbol.get(k);
  if(!old)added.push(k);else if(old.quantity!==p.quantity||old.entryPrice!==p.entryPrice)changed.push(k);else unchanged.push(k);
  bySymbol.set(k,old?{...old,quantity:p.quantity,entryPrice:p.entryPrice}:{symbol:k,quantity:p.quantity,entryPrice:p.entryPrice,weight:0,addedAt:now});
 }
 // a second row of the same shares left by an earlier sync goes away
 for(const h of current){
  const k=key(h.symbol);if(seen.has(k))continue;
  const twin=[...bySymbol.entries()].find(([x,y])=>x!==k&&seen.has(x)&&isSeriesTwin(y,h));
  if(twin){bySymbol.delete(k);seen.add(k);changed.push(twin[0]);}
 }
 const absent=current.filter(h=>!seen.has(key(h.symbol))).map(h=>h.symbol);
 return {holdings:[...bySymbol.values()],added,changed,unchanged,absent,relabeled};
}

/** Preview is pure and binds the proposed import to a specific server revision
 * and account. The caller must enforce the same checks inside an atomic write. */
export interface SnapshotCursor {account:string;asOf:string;fingerprint:string}
export function previewBrokerSnapshot(current:readonly SnapshotHolding[],text:string,account:string,revision:number,cursor:SnapshotCursor|null,now=Date.now()){
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(account)||!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid account or portfolio revision.');
 const parsed=parseIndiaSnapshot(text,now);
 if(!parsed.ok)throw Error(parsed.error);
 const fingerprint=JSON.stringify([...parsed.positions].sort((a,b)=>a.symbol.localeCompare(b.symbol)));
 if(cursor){
  if(cursor.account!==account)throw Error('Snapshot belongs to a different account scope.');
  if(parsed.asOf<cursor.asOf)throw Error('Snapshot predates the last accepted snapshot.');
  if(parsed.asOf===cursor.asOf&&fingerprint!==cursor.fingerprint)throw Error('Conflicting snapshot at the same timestamp.');
 }
 return {...reconcileIndiaSnapshot(current,parsed.positions,new Date(now).toISOString()),revision,cursor:{account,asOf:parsed.asOf,fingerprint},duplicate:cursor?.asOf===parsed.asOf&&cursor.fingerprint===fingerprint};
}

/** Recompute a confirmed preview against the locked, authoritative state.
 * This pure contract does not persist anything. Callers must hold the same
 * transaction/version guard across this check and the holdings/cursor write.
 * A replay is a no-op even if manual edits followed the original import.
 */
export interface BrokerConfirmation {revision:number;cursor:SnapshotCursor}
export function confirmBrokerSnapshot(current:readonly SnapshotHolding[],text:string,account:string,revision:number,cursor:SnapshotCursor|null,confirmation:BrokerConfirmation,now=Date.now()){
 if(confirmation.revision!==revision)throw Error('Portfolio changed after preview; preview again.');
 const next=previewBrokerSnapshot(current,text,account,revision,cursor,now);
 if(confirmation.cursor.account!==next.cursor.account||confirmation.cursor.asOf!==next.cursor.asOf||confirmation.cursor.fingerprint!==next.cursor.fingerprint)throw Error('Snapshot changed after preview; preview again.');
 if(next.duplicate)return { ...next,holdings:[...current],added:[],changed:[],apply:false as const };
 return {...next,apply:true as const};
}

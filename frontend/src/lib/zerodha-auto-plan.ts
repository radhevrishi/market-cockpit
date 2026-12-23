/** Pure account-scoped reconciliation; never interpret an empty/invalid snapshot as a sell. */
import {previewBrokerSnapshot,parseIndiaSnapshot,type SnapshotHolding,type SnapshotCursor} from './broker-snapshot';
export type AutoScope={accountHash:string;alias:string;revision:number;managed:string[];missing:Record<string,number>;lastSync:string};
export type AutoBase={holdings:SnapshotHolding[];version:number;snapshotCursor?:SnapshotCursor;autoScope?:AutoScope};
// The minimum separation for deletion evidence is NOT a polling interval.
export const MIN_ABSENCE_MS=15*60_000;
const berlinClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
/** Strictly future 08:00/12:00 Berlin wall-clock slot; CET/CEST handled by IANA rules.
 * Both Berlin offsets are whole hours. Search UTC hour boundaries, not fixed UTC cron hours.
 */
export function nextBerlinSync(now:number):number{
 if(!Number.isFinite(now))throw Error('Invalid sync clock.');
 const hour=3600_000;
 for(let t=(Math.floor(now/hour)+1)*hour;t<=now+48*hour;t+=hour){
  const time=berlinClock.format(t);
  if(time==='08:00'||time==='12:00')return t;
 }
 throw Error('Could not resolve Berlin sync slot.');
}
export function planAutoSnapshot(base:AutoBase,csv:string,accountHash:string,alias:string,now=Date.now(),reenroll=false,protect:ReadonlySet<string>=new Set()){
 let old=base.autoScope;
 if(old&&(old.accountHash!==accountHash||old.alias!==alias))throw Error('Different broker account; automatic sync paused.');
 if(old&&old.revision!==base.version){if(!reenroll)throw Error('Portfolio edited outside auto-sync; review before resuming.');old=undefined;}
 const p=previewBrokerSnapshot(base.holdings,csv,alias,base.version,base.snapshotCursor??null,now);
 const parsed=parseIndiaSnapshot(csv,now);
 if(!parsed.ok)throw Error('Invalid holdings snapshot.');
 const observed=Date.parse(parsed.asOf);
 if(!Number.isFinite(observed)||Math.abs(now-observed)>120_000)throw Error('Automatic snapshot must be freshly observed.');
 // A replay must not re-enroll or overwrite a manual edit at the same observation time.
 if(p.duplicate)throw Error('Automatic snapshot already accepted; wait for a new observation.');
 if(old&&(!Array.isArray(old.managed)||old.managed.length>500||new Set(old.managed).size!==old.managed.length||!old.managed.every(x=>typeof x==='string'&&/^[A-Z0-9][A-Z0-9&-]{0,29}$/.test(x))||!old.missing||typeof old.missing!=='object'||Array.isArray(old.missing)||!Object.entries(old.missing).every(([k,v])=>old!.managed.includes(k)&&Number.isSafeInteger(v)&&v>0&&v<=now)||!Number.isFinite(Date.parse(old.lastSync))))throw Error('Automatic scope revision metadata is invalid.');
 const present=new Set(parsed.positions.map(x=>x.symbol));
 const managed=new Set(old?.managed??[]);
 const missing:Record<string,number>={};
 const removed:string[]=[];
 // Require a second complete nonempty snapshot at least 15 minutes later.
 // Unknown positions, including any pre-existing positions absent at enrollment,
 // are NEVER deleted by this integration.
 // zzz1447 — a holding the broker now lists under another series label (KABRAEXTRU as KABRAEXTRU-BE) is present, not sold
 for(const symbol of p.relabeled)managed.add(symbol);
 const relabeled=new Set(p.relabeled);
 for(const symbol of managed){
  if(present.has(symbol)||relabeled.has(symbol))continue;
  // zzz1384 — a holding the broker listed but we could not read (BSE, pledged, MTF…) is kept as it is: never counted absent.
  if(protect.has(symbol))continue;
  const since=old?.missing[symbol];
  if(typeof since==='number'&&observed-since>=MIN_ABSENCE_MS)removed.push(symbol);
  else missing[symbol]=since??observed;
 }
 if(removed.length>Math.max(1,Math.floor(managed.size/4)))throw Error('Large holdings disappearance; automatic sync paused for review.');
 for(const symbol of removed)managed.delete(symbol);
 for(const symbol of present)managed.add(symbol);
 const removeSet=new Set(removed);
 const holdings=p.holdings.filter(h=>!removeSet.has(h.symbol.toUpperCase()));
 const scope:AutoScope={accountHash,alias,revision:base.version+1,managed:[...managed].sort(),missing,lastSync:new Date(now).toISOString()};
 return {holdings,cursor:p.cursor,scope,added:p.added.length,changed:p.changed.length,removed:removed.length,pending:Object.keys(missing).length};
}
export function nextKiteExpiry(now:number){
 // Next 06:00 IST, with a conservative one-minute margin.
 const ist=new Date(now+330*60_000);
 let at=Date.UTC(ist.getUTCFullYear(),ist.getUTCMonth(),ist.getUTCDate(),0,29);
 if(at<=now)at+=86400_000;
 return Math.min(at,now+24*60*60_000);
}

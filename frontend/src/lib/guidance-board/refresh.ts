import type {GbPayload} from './types';

const HOUR=3_600_000;
type Stamp=Pick<GbPayload,'builtAt'|'sourceAt'>;
export function refreshState(p:Stamp,now:number) {
  function late(date:string){
    const age=now-Date.parse(date);
    return !Number.isFinite(age)||age < -5*60_000 ||age>=3*HOUR;
  }
  const board=late(p.builtAt),source=late(p.sourceAt);
  return {board,source,warning:source?'Disclosure refresh overdue. New filings may be missing.':
    board?'Board refresh overdue. Prices and scores may be stale.':null};
}

// Scheduled builds remain hourly. If the scheduler stalls, one interactive
// request can restart a build. A persistent failure cannot cause a retry loop.
export function allowRecovery(passive:boolean,p:Stamp|null,lastAttempt:number|undefined,now:number){
  if(passive)return false;
  if(p&&!refreshState(p,now).board)return false;
  const wait=p?30*60_000:60_000;
  return lastAttempt==null||now-lastAttempt>=wait;
}

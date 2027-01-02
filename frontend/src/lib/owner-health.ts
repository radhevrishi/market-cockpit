import type { AiBudgetStatus } from './ai-quotas';
import type { JobRow } from './job-words';
import type { WatchResult } from './data-watch';

export type Health='healthy'|'degraded'|'critical';
export type Scope='ai'|'jobs'|'external'|'readOnly';
export interface Switches{
  controls:Record<Scope,boolean>&{revision:number;at:string|null};
  history:{key:Scope;paused:boolean;at:string}[];
}
export type JobSummary=Pick<JobRow,'name'|'last'|'ok'|'next'|'paused'|'running'|'off'>;
export type MailRow={name:string;session:string;state:string;at:string|null;attempts:number|null;daily:number|null;monthly:number|null};
export type Snapshot={
  generated_at:string;overall_status:Health;
  db:{size:number;connections:number;rollbacks:number;deadlocks:number;reset:string|null;sessions:number;ms:number;baseline:{at:string;size:number}|null}|null;
  scheduler:boolean|null;jobs:JobSummary[];
  scans:{market:string;builtAt:string}[];
  watch:Pick<WatchResult,'ran_at'|'fails'|'warns'|'healed'|'checks'>|null;
  mail:MailRow[];
  budget:AiBudgetStatus|null;
  billing:{from:string;to:string;observed:string;usage:number;bill:number;forecast:number;hardCap:boolean;softCap:boolean;aiSpend:number|null;aiMonth:string|null};
  backup:{volume:string;exported:string|null;scheduled:boolean};
  deployment:{current:string|null;previous:string|null;uptime:number;rss:number};
  resources?:{since:string;rows:Array<{name:string;requests:number;validated:number;bytes:number;ms:number;errors:number}>;cache?:{mb:number;hits:number;storeReads:number;evictions:number}};
  traffic:{since:string;anon:number;owner:number;service:number}|null;
};
export function attention(s:Snapshot,ops:Switches|null|undefined) {
  const critical:string[]=[], warnings:string[]=[];
  const now=Date.parse(s.generated_at);
  const old=(time:string|undefined,hours:number)=>!time||!Number.isFinite(Date.parse(time))||
    Date.parse(time)>now||now-Date.parse(time)>hours*3600000;
  if(!s.db)critical.push('Database metrics unavailable. Check the connection and Railway service logs.');
  if(s.watch?.fails)critical.push(s.watch.fails+' failed data checks. Review the affected feeds before using prices or results.');
  if(old(s.watch?.ran_at,36))warnings.push('No recent Data Watch report. Check the data-watch job.');
  else if(s.watch?.warns)warnings.push(s.watch.warns+' data warnings. Review coverage before acting.');
  for(const m of ['IN','US'])if(old(s.scans.find(x=>x.market===m)?.builtAt,96))warnings.push(m+' screener build is missing or over four days old.');
  const failed=s.jobs.filter(j=>!j.paused&&!j.off&&j.ok===false);
  if(failed.length)warnings.push(failed.length+' failed jobs. Check the latest failure before retrying.');
  if(!s.jobs.some(j=>j.last)||!s.scheduler)warnings.push('No local scheduler or successful job history confirmed. Check Automatic jobs.');
  if(s.mail.some(m=>['retry','limit','blocked'].includes(m.state)))warnings.push('Email delivery needs review. Verify receipts before resending.');
  if(!s.budget||s.budget.state!=='ok')warnings.push('AI budget '+(s.budget?.state??'unavailable')+'. Check limits and reservations.');
  if(ops===null)warnings.push('Workload controls unavailable. Confirm the current state before retrying.');
  if(ops?.controls.readOnly)warnings.push('Read-only mode is active. API changes are restricted.');
  else if(ops&&(ops.controls.ai||ops.controls.jobs||ops.controls.external))warnings.push('A workload pause is active. Review controls before resuming.');
  if(!s.backup.scheduled)warnings.push('No scheduled volume backup confirmed. Enable backups and test a separate restore.');
  if(!s.billing.hardCap)warnings.push('No Railway hard cap confirmed. Review usage and set a spending alert.');
  return {status:(critical.length?'critical':warnings.length?'degraded':'healthy') as Health,critical,warnings};
}

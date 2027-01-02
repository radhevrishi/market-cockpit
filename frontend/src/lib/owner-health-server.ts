import { getPool } from './db';
import { kvMGet, kvUsageSnapshot } from './kv';
import { fetchMeterReport } from './fetch-meter';
import { jobList } from './job-list';
import { aiBudgetStatus } from './anthropic-meter';
import { lastCompletedSession } from './exchange-calendar';
import { attention, type Snapshot, type MailRow } from './owner-health';
import type { WatchResult } from './data-watch';

let baseline:{at:string;size:number}|null=null;
const validTime=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
async function database(){
  const pool=getPool();
  if(!pool)return null;
  const start=Date.now();
  const query={text:`SELECT pg_database_size(current_database())::float8 AS size,
    numbackends AS connections,xact_rollback::float8 AS rollbacks,deadlocks::float8 AS deadlocks,
    stats_reset AS reset,(SELECT count(*)::int FROM owner_site_session WHERE expires_at>now()) AS sessions
    FROM pg_stat_database WHERE datname=current_database()`,query_timeout:4000};
  const result=await pool.query(query);
  const d=result.rows[0];
  if(!d||!Number.isFinite(d.size))return null;
  if(!baseline)baseline={size:d.size,at:new Date().toISOString()};
  return {size:d.size,connections:d.connections,rollbacks:d.rollbacks,deadlocks:d.deadlocks,
    sessions:d.sessions,reset:d.reset?.toISOString()??null,ms:Date.now()-start,baseline};
}
async function scans(){
  const query={text:"SELECT market,built_at FROM screener_snapshot WHERE market IN ('IN','US')",query_timeout:4000};
  const result=await getPool()?.query(query);
  return (result?.rows??[]).map(r=>({market:String(r.market),builtAt:new Date(r.built_at).toISOString()}));
}
type Receipt={state:string;session:string;attempts:number;at:string;usage?:{dailyUsed?:number;monthlyUsed?:number}};
async function receipts(now:Date):Promise<{watch:Snapshot['watch'];mail:MailRow[]}>{
  const mailKeys=(['IN','US'] as const).flatMap(m=>{
    const session=lastCompletedSession(m,now);
    return [{name:m+' support',session,key:'support-mail:v2:'+m+':'+session},{name:m+' IPO VWAP',session,key:'ipo-vwap-mail:v1:'+m+':'+session}];
  });
  const [last,...rows]=await kvMGet<WatchResult|Receipt>(['data-watch:last',...mailKeys.map(x=>x.key)]);
  const w=last as WatchResult|null;
  const watch=w&&validTime(w.ran_at)&&Array.isArray(w.checks)?{
    ran_at:w.ran_at,fails:w.fails,warns:w.warns,healed:w.healed,
    // Provider errors can contain credentials. Only include structured fields,
    // plus the scanner's locally generated coverage counts.
    checks:w.checks.map(x=>({id:x.id,name:x.name,level:x.level,ms:x.ms,detail:x.id==='screen-inputs'?x.detail:''})),
  }:null;
  return {watch,mail:mailKeys.map(({name,session},i)=>{
    const r=rows[i] as Receipt|null,match=r?.session===session?r:null;
    return {name,session,state:match?.state??'No receipt',attempts:match?.attempts??null,at:validTime(match?.at),
      daily:match?.usage?.dailyUsed??null,monthly:match?.usage?.monthlyUsed??null};
  })};
}
async function safe<T>(work:Promise<T>,fallback:T):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([work,new Promise<T>(resolve=>{timer=setTimeout(()=>resolve(fallback),8000);})]);}
  catch{return fallback;}finally{clearTimeout(timer);}
}
async function read(now:Date):Promise<Snapshot>{
  const [db,lists,jobs,mail,budget]=await Promise.all([
    safe(database(),null),safe(scans(),[]),safe(jobList(now),null),safe(receipts(now),{mail:[],watch:null}),safe(aiBudgetStatus(),null),
  ]);
  const meter=fetchMeterReport(0);
  const resources=(globalThis as any).__MC_RESOURCE_SNAPSHOT__?.();
  if(resources) { const {mb,hits,storeReads,evictions}=kvUsageSnapshot().readCache; resources.cache={mb,hits,storeReads,evictions}; }
  const version=process.env.RAILWAY_GIT_COMMIT_SHA;
  const snapshot:Snapshot={
    resources,
    generated_at:new Date().toISOString(),overall_status:'degraded',db,scans:lists,...mail,budget,
    jobs:(jobs?.jobs??[]).map(({name,last,ok,next,paused,running,off})=>({name,last,ok,next,paused,running,off})),
    scheduler:jobs?.scheduler??null,
    // Dated Railway observations. Never extrapolate, refresh the date, or
    // treat a backup export as proof that a volume can be restored.
    billing:{from:'2026-12-29',to:'2027-01-29',observed:'2027-01-01',usage:2.51,bill:5,forecast:11.04,
      softCap:false,hardCap:false,aiMonth:jobs?.ai?.month??null,aiSpend:budget&&budget.state!=='unavailable'?jobs?.ai?.spent??null:null},
    backup:{volume:'2026-12-13',scheduled:false,exported:validTime(jobs?.backup)},
    deployment:{current:version&&/^[a-f0-9]{7,64}$/i.test(version)?version.slice(0,12):null,previous:null,
      uptime:Math.floor(process.uptime()),rss:process.memoryUsage().rss},
    traffic:meter.installed?{since:meter.since,anon:meter.trafficByWho.anon??0,owner:meter.trafficByWho.owner??0,service:meter.trafficByWho.service??0}:null,
  };
  snapshot.overall_status=attention(snapshot,undefined).status;
  return snapshot;
}
// Collapse concurrent reads after authorization. Never cache HTTP responses.
let memo:{at:number;data:Snapshot}|undefined,pending:Promise<Snapshot>|undefined;
export async function ownerSnapshot(){
  if(memo&&Date.now()-memo.at<60_000)return memo.data;
  return pending??=(read(new Date()).then(data=>{memo={at:Date.now(),data};return data;}).finally(()=>{pending=undefined;}));
}

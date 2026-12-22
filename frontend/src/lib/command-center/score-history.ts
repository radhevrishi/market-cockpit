// Immutable forward score observations. No historical scores are reconstructed from today's universe.
import type {ScreenRow,ScreenMarket} from '../screener/types';
import {buyScore,BUY_SCORE_VERSION} from './buy-score';
import {rsRanks} from '../screener/rs-rank';
import {addDays,isTradingDay,marketDate,prevTradingDay,sessionCloseUtc,lastCompletedSession} from '../exchange-calendar';
/** One record per version of the rules: scores of two versions are never mixed (zzz1434; the v1 days stay stored). */
export const SCORE_HISTORY_KIND=`cc-score-v${BUY_SCORE_VERSION}`;
export type ScorePoint=[ticker:string,score:number|null,gross:number|null];
export interface ScoreDay {date:string;observedAt:string;universe:number;/** zzz1409d — companies with a score */scored?:number;points:ScorePoint[]}
type Previous={prevD?:string|null;prevClose?:number|null};
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function captureDay(m:ScreenMarket,rows:readonly ScreenRow[],previous:(t:string)=>Previous|undefined,now:Date):ScoreDay|null{
 const date=marketDate(m,now),close=sessionCloseUtc(m,date);
 // Only a genuinely observed, same-date, completed snapshot. No retroactive weekend/overnight backfill.
 if(close===null||now.getTime()<close+15*60000||lastCompletedSession(m,now)!==date)return null;
 const prev=prevTradingDay(m,date),ranks=rsRanks(rows),points:ScorePoint[]=[];
 const seen=new Set<string>();
 for(const r of rows){
  if(seen.has(r.t))continue;seen.add(r.t);
  if(!positive(r.scanPx)||r.scanAt!==date||r.scan?.session!=='completed'||r.scan.asOf!==date||r.cc||r.pxLive||r.pxConflict||!positive(r.sma50)){
   points.push([r.t,null,null]);continue;
  }
  const p=previous(r.t);
  const gross=p?.prevD===prev&&positive(p.prevClose)?r.scanPx/p.prevClose:null;
  const rs=r.rsR??ranks.get(r.t.toUpperCase())??null;
  const score=buyScore({...r,px:r.scanPx},rs,now).score;
  points.push([r.t,score,positive(gross)?gross:null]);
 }
 const scored=points.filter(p=>p[1]!==null).length;
 return scored?{date,observedAt:now.toISOString(),universe:seen.size,scored,points}:null;
}
/** zzz1409d — India: the first build after the close has only a few companies with that day's close (NSE's price file comes out in the
 *  evening), and that first read was kept for good, so the India record stayed empty. A later build of the SAME session replaces the
 *  record while it covers clearly more companies; prices are that session's close either way, so nothing is known in advance. */
export const FULL_COVERAGE=0.9;
export const replacesDay=(stored:{scored:number|null;universe:number|null}|null,next:Pick<ScoreDay,'scored'>):boolean=>
 !stored||(next.scored??0)>Math.max(0,stored.scored??0)*1.02;
export interface Outcome {grade:string;horizon:5|20|60;matured:number;known:number;missing:number;pending:number;mean:number|null;median:number|null;winRate:number|null;/** zzz1409d — against the middle company of the same day */excess:number|null;beat:number|null;days:number}
export function summarizeHistory(m:ScreenMarket,days:readonly ScoreDay[],now:Date){
 const asOf=lastCompletedSession(m,now);
 const sorted=[...new Map(days.filter(d=>d.date<=asOf).map(d=>[d.date,d])).values()].sort((a,b)=>a.date.localeCompare(b.date));
 const sessions:string[]=[];
 if(sorted.length)for(let d=sorted[0].date;d<=asOf;d=addDays(d,1))if(isTradingDay(m,d))sessions.push(d);
 const indices=new Map(sessions.map((d,i)=>[d,i]));
 const series=new Map<string,{i:number;score:number|null;gross:number|null}[]>();
 for(const day of sorted){
  const i=indices.get(day.date);if(i===undefined)continue;
  for(const [t,score,gross] of day.points){const a=series.get(t)??[];a.push({i,score,gross});series.set(t,a);}
 }
 const buckets=new Map<string,{grade:string;horizon:5|20|60;matured:number;pending:number;returns:number[];obs:{i:number;v:number}[]}>();
 for(const grade of ['A','B','C','D'])for(const horizon of [5,20,60] as const)buckets.set(grade+':'+horizon,{grade,horizon,matured:0,pending:0,returns:[],obs:[]});
 const perDay=new Map<string,number[]>(); // every scored company's return from one day, all grades
 for(const rows of series.values()){
  const sums:number[]=[],segments:number[]=[];let segment=0,sum=0;
  for(let k=0;k<rows.length;k++){
   if(!k||rows[k].i!==rows[k-1].i+1||!positive(rows[k].gross)){segment++;sum=0;}else sum+=Math.log(rows[k].gross!);
   segments.push(segment);sums.push(sum);
  }
  const byIndex=new Map(rows.map((r,k)=>[r.i,k]));
  for(let k=0;k<rows.length;k++){
   const r=rows[k];if(typeof r.score!=='number'||!Number.isFinite(r.score))continue;
   const grade=r.score>=75?'A':r.score>=60?'B':r.score>=45?'C':'D';
   for(const h of [5,20,60] as const){
    const b=buckets.get(grade+':'+h)!;
    if(r.i+h>=sessions.length){b.pending++;continue;}
    b.matured++;
    const j=byIndex.get(r.i+h);
    if(j!==undefined&&segments[j]===segments[k]){
     const v=100*Math.expm1(sums[j]-sums[k]);if(Number.isFinite(v)){b.returns.push(v);b.obs.push({i:r.i,v});const dk=r.i+':'+h,all=perDay.get(dk)??[];all.push(v);perDay.set(dk,all);}
    }
   }
  }
 }
 const mid=(a:number[])=>{const x=[...a].sort((p,q)=>p-q);return x.length?(x[Math.floor((x.length-1)/2)]+x[Math.floor(x.length/2)])/2:null;};
 const dayMid=new Map([...perDay].map(([k,a])=>[k,mid(a)!]));
 const outcomes:Outcome[]=[...buckets.values()].map(({returns,obs,...b})=>{
  returns.sort((a,b)=>a-b);const n=returns.length;
  const ex=obs.map(o=>o.v-dayMid.get(o.i+':'+b.horizon)!);
  return {...b,known:n,missing:b.matured-n,mean:n?returns.reduce((a,b)=>a+b,0)/n:null,median:n?(returns[Math.floor((n-1)/2)]+returns[Math.floor(n/2)])/2:null,winRate:n?100*returns.filter(v=>v>0).length/n:null,
   excess:mid(ex),beat:n?100*ex.filter(v=>v>0).length/n:null,days:new Set(obs.map(o=>o.i)).size};
 });
 return {asOf,from:sorted[0]?.date??null,to:sorted.at(-1)?.date??null,capturedDays:sorted.length,expectedDays:sessions.length,universeObservations:sorted.reduce((n,d)=>n+d.universe,0),scoredObservations:sorted.reduce((n,d)=>n+d.points.filter(p=>p[1]!==null).length,0),outcomes};
}

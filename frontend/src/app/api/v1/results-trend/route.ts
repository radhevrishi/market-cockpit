import {dbQuery} from '@/lib/db';
import {getSnapshot} from '@/lib/screener/snapshot-cache';
import {lastCompletedSession} from '@/lib/exchange-calendar';
import {completedLevels,levelCoverage} from '@/lib/screener/trend-levels';
import {adrBatch} from '@/lib/screener/adr-snapshot';
import {weeklyStages,stageWeek} from '@/lib/screener/stage-two';
import {trend} from '@/lib/transformation-rank';
export const dynamic='force-dynamic';
// Older checked snapshots do not retain the NSE anchor without a cross.
// Share a single read of the small listing directory saved by the build.
// No on-demand exchange requests and no per-company lookups.
type Directory = Record<string,string>;
let saved: {at: string; until: number; read: Promise<Directory>; usable:boolean} | undefined;
function nseListings(at: string) {
 if (saved && saved.at === at && Date.now() < saved.until) return saved.read;
 const read = dbQuery<{data:Directory}>(`SELECT data FROM sec_frame_cache WHERE key = 'nse-listing-dates'`)
   .then(rows=>rows[0]?.data ?? {}).catch(()=>({}));
 saved = {at,until:Date.now()+30_000,read,usable:false};
 void read.then(listings=>{
   if(saved?.read===read && Object.keys(listings).length>1000){
     saved.usable=true;
     saved.until=Date.now()+1_800_000;
   }
 });
 return read;
}

export async function GET(req:Request){
 const query=new URL(req.url).searchParams;
 const market=query.get('market')==='US'?'US':'IN';
 if(query.has('stage')&&(query.get('stage')!=='2'||query.get('market')!==market)){
   return Response.json({error:'Expected stage 2 and a valid market'},{status:400});
 }
 if(query.has('adr')&&(query.get('adr')!=='1'||query.get('market')!==market||query.has('stage')||query.has('levels'))){
   return Response.json({error:'Expected ADR and a valid market'},{status:400});
 }
 const snap=await getSnapshot(market).catch(()=>null);
 if(!snap?.rows?.length)return Response.json({error:'Missing price snapshot'},{status:503});
 if(query.get('adr')==='1'){
   const headers={'Cache-Control':'private, no-store'};
   const session=lastCompletedSession(market,new Date());
   if(query.get('since')===snap.builtAt&&query.get('session')===session)
     return new Response(null,{status:204,headers});
   return Response.json(adrBatch(market,snap.builtAt,session,snap.rows),{headers});
 }
 if(query.get('stage')==='2'){
   const headers={'Cache-Control':'private, no-store'};
   const now=Date.now();
   if(query.get('since')===snap.builtAt&&query.get('week')===stageWeek(market,now).week)
     return new Response(null,{status:204,headers});
   const batch=weeklyStages(market,snap.builtAt,snap.rows,now);
   return batch?Response.json(batch,{headers}):Response.json({error:'Weekly stage unavailable'},{status:503,headers});
 }
 if(query.get('levels')==='1'){
   const session=lastCompletedSession(market,new Date());
   const needsListings=market==='IN' && snap.rows.some(r=>r.ipoCross?.state==='checked' &&
     r.ipoCross.session===session && !r.ipoCross.hit && !r.ipoCross.levelGap && r.ipoCross.latest===undefined && r.avwapIpoSt==='ipo');
   const stable=!needsListings || (saved?.at===snap.builtAt && saved.usable && saved.until>Date.now());
   if(stable && query.get('since')===snap.builtAt && query.get('session')===session){
     return new Response(null,{status:204,headers:{'Cache-Control':'private, no-store'}});
   }
   const levels=completedLevels(snap.rows,market,session,needsListings?await nseListings(snap.builtAt):undefined);
   return Response.json({market,at:snap.builtAt,session,levels,coverage:levelCoverage(levels)},{headers:{'Cache-Control':'private, no-store'}});
 }
 const rows=snap.rows.flatMap(r=>{
   const ema=r?.ema200;
   return r?.t&&trend(r.px,ema)!=='unknown'?[[r.t,r.px,ema]]:[];
 });
 return Response.json({market,at:snap.builtAt,rows},{headers:{'Cache-Control':'private, max-age=120'}});
}

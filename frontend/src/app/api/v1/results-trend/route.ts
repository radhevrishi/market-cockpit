import {getSnapshot} from '@/lib/screener/snapshot-cache';
import {trend} from '@/lib/transformation-rank';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const market=new URL(req.url).searchParams.get('market')==='US'?'US':'IN';
 const snap=await getSnapshot(market).catch(()=>null);
 if(!snap?.rows?.length)return Response.json({error:'Missing price snapshot'},{status:503});
 const rows=snap.rows.flatMap(r=>{
   const ema=(r as {ema200?:number}).ema200;
   return r?.t&&trend(r.px,ema)!=='unknown'?[[r.t,r.px,ema]]:[];
 });
 return Response.json({market,at:snap.builtAt,rows},{headers:{'Cache-Control':'private, max-age=120'}});
}

import { hasSiteSession } from '@/lib/site-session';
import { ownerSnapshot } from '@/lib/owner-health-server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=20;
const response=(body:unknown,status:number)=>Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie','X-Content-Type-Options':'nosniff',
}});
export async function GET(request:Request){
  try{
    if(!await hasSiteSession(request))return response({error:'Owner session required.'},403);
    return response(await ownerSnapshot(),200);
  }catch{return response({error:'System readings are temporarily unavailable.'},503);}
}

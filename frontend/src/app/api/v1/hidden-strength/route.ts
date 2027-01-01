import {scanHidden} from '@/lib/screener/hidden-server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=80;
export async function GET(req:Request){
  const data=await scanHidden();
  const headers={'Cache-Control':'private, no-store'};
  if(!data)return Response.json({ok:false,error:'Waiting for verified NSE closes.'},{status:503,headers:{...headers,'Retry-After':'70'}});
  return Response.json(new URL(req.url).searchParams.get('brief')==='1'?{...data,rows:data.rows.length}:data,{headers});
}

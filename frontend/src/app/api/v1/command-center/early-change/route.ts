import {readEarlyChange} from '@/lib/screener/early-change-server';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};

// Protected by the portal session or service-key gate in proxy.ts.
export async function GET(req:Request){
  const market=new URL(req.url).searchParams.get('market');
  if(market!==null&&market!=='IN')return Response.json({ok:false,error:'India only'},{status:400,headers});
  const history=new URL(req.url).searchParams.get('history');
  if(history!==null&&!/^[A-Z0-9.&_-]{1,24}$/.test(history))return Response.json({ok:false,error:'Invalid ticker'},{status:400,headers});
  try{
    if(history){
      const {readHistory}=await import('@/lib/screener/early-links');
      return Response.json(await readHistory(history),{headers});
    }
    return Response.json({ok:true,...await readEarlyChange()},{headers});
  }catch{
    return Response.json({ok:false,error:'Early business change sources unavailable. Try again shortly.'},{status:503,headers});
  }
}

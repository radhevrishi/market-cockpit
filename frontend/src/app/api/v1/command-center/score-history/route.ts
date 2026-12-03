import {NextRequest,NextResponse} from 'next/server';
import {readScoreHistory} from '@/lib/command-center/score-history-server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){
 const market=req.nextUrl.searchParams.get('market');
 if(market!=='US'&&market!=='IN')return NextResponse.json({ok:false,error:'Invalid market'},{status:400});
 try{return NextResponse.json({ok:true,...await readScoreHistory(market)},{headers:{'Cache-Control':'private, max-age=300'}});}
 catch{return NextResponse.json({ok:false,error:'Score archive unavailable'},{status:503});}
}

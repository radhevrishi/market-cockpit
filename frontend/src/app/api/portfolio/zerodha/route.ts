import {NextRequest,NextResponse} from 'next/server';
import {expectedToken,safeEqual,SITE_COOKIE} from '@/lib/site-auth';
import {KITE_ORIGIN,KITE_FLOW_COOKIE,KITE_FLOW_TTL,kiteCredentials,kiteLoginUrl,kiteSameOrigin,kiteCallbackValid,kiteFlows,exchangeAndReadKite,exchangeKiteSession} from '@/lib/zerodha-web-flow';
import {beginAutoSync,autoSyncStatus,stopAutoSync} from '@/lib/zerodha-auto-sync';
import {readPortfolioState} from '@/lib/portfolio-durable';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
const path='/api/portfolio/zerodha';
const cookieOptions={httpOnly:true,secure:true,sameSite:'lax' as const,path,maxAge:KITE_FLOW_TTL/1000};
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers});
async function owner(req:NextRequest){
 const want=await expectedToken(),got=req.cookies.get(SITE_COOKIE)?.value;
 return want&&got&&safeEqual(want,got)?want:null;
}
function clear(res:NextResponse){res.cookies.set(KITE_FLOW_COOKIE,'',{...cookieOptions,maxAge:0});return res}
function back(status:'ready'|'failed'){return NextResponse.redirect(KITE_ORIGIN+'/portfolio?zerodha='+status,{status:303,headers});}
export async function POST(req:NextRequest){
 const id=await owner(req);
 if(!id)return json({error:'Sign into Market Cockpit first.'},403);
 if(!kiteSameOrigin(req.headers.get('origin')))return json({error:'Invalid request origin.'},403);
 try{
  const raw=await req.text();
  if(raw.length>4096)return json({error:'Invalid login request.'},400);
  const body=JSON.parse(raw);
  if(body?.action==='start'){
   const useConfigured=body.configured===true;
   const credentials=kiteCredentials(useConfigured?{apiKey:process.env.KITE_API_KEY,apiSecret:process.env.KITE_API_SECRET,expectedUserId:process.env.KITE_EXPECTED_USER_ID}:body);
   if(body.auto===true){
    if(body.singleAccount!==true||typeof body.alias!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(body.alias))return json({error:'Automatic sync requires single-account consent and a valid alias.'},400);
    const base=await readPortfolioState('portfolio:'+(process.env.NEXT_PUBLIC_CHAT_ID??'5057319640'));
    if(!Number.isSafeInteger(body.baseVersion)||body.baseVersion!==base.version)return json({error:'Portfolio changed; reload before automatic enrollment.'},409);
    if(base.snapshotCursor&&base.snapshotCursor.account!==body.alias)return json({error:'Use the exact account alias previously confirmed.'},409);
    credentials.auto={alias:body.alias,revision:base.version};
   }
   const state=kiteFlows.start(id,credentials,req.cookies.get(KITE_FLOW_COOKIE)?.value);
   const res=json({ok:true,loginUrl:kiteLoginUrl(credentials.apiKey,state)});
   res.cookies.set(KITE_FLOW_COOKIE,state,cookieOptions);return res;
  }
  if(body?.action==='status'){
   const base=await readPortfolioState('portfolio:'+(process.env.NEXT_PUBLIC_CHAT_ID??'5057319640'));
   return json({ok:true,status:autoSyncStatus(),alias:base.autoScope?.alias??base.snapshotCursor?.account??null,lastSaved:base.autoScope?.lastSync??null,enrolled:!!base.autoScope&&base.autoScope.revision===base.version,configured:!!(process.env.KITE_API_KEY&&process.env.KITE_API_SECRET&&process.env.KITE_EXPECTED_USER_ID)});
  }
  if(body?.action==='stop'){stopAutoSync();return json({ok:true,status:autoSyncStatus()});}
  if(body?.action==='result'){
   const state=req.cookies.get(KITE_FLOW_COOKIE)?.value;
   const result=state?kiteFlows.takeResult(state,id):null;
   if(!result)return clear(json({error:'Connection expired or interrupted. Connect Zerodha again.'},409));
   if('error' in result)return clear(json({error:result.error},400));
   if('autoResult' in result)return clear(json({ok:true,autoResult:result.autoResult,status:autoSyncStatus()}));
   return clear(json({ok:true,csv:result.csv}));
  }
  return json({error:'Invalid request.'},400);
 }catch{return json({error:'Check the API key, API secret and user ID, then try again.'},400);}
}
export async function GET(req:NextRequest){
 const id=await owner(req);
 if(!id)return json({error:'Market Cockpit login expired. Sign in, then connect Zerodha again.'},403);
 const q=req.nextUrl.searchParams,state=req.cookies.get(KITE_FLOW_COOKIE)?.value;
 if(!kiteCallbackValid(q.get('mc_state'),state,q.get('status'),q.get('request_token')))return back('failed');
 const credentials=kiteFlows.takeCredentials(state!,id);
 if(!credentials)return clear(back('failed'));
 try{
  if(credentials.auto){
   const session=await exchangeKiteSession(credentials,q.get('request_token')!);
   const status=await beginAutoSync(id,session,credentials.auto.alias,credentials.auto.revision);
   kiteFlows.complete(state!,id,{autoResult:status.state});
  }else{
   const csv=await exchangeAndReadKite(credentials,q.get('request_token')!);
   kiteFlows.complete(state!,id,{csv});
  }
 }catch(e){
  // Only return safe fixed diagnostics; provider bodies, tokens and account IDs
  // are never logged or returned. The existing adapter emits fixed messages.
  const msg=e instanceof Error?e.message:'';
  const safe=/^(?:Holding \d+ requires manual reconciliation; no snapshot generated\.|Empty or oversized broker holdings; no snapshot generated\.|Kite account mismatch; no snapshot generated\.|Kite request failed \(HTTP \d{3}\); no snapshot generated\.|Zerodha login exchange refused \(HTTP \d{3}\)\. Check your API credentials and connect again\.)$/.test(msg)?msg:'Zerodha connection or holdings validation failed. Check credentials and settled NSE holdings, then reconnect.';
  try{kiteFlows.complete(state!,id,{error:safe})}catch{return clear(back('failed'))}
 }
 const res=back('ready');res.cookies.set(KITE_FLOW_COOKIE,state!,cookieOptions);return res;
}

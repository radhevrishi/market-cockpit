import {hasSiteSession} from '@/lib/site-session';
import {applyControl,controlState} from '@/lib/ops-controls';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const reply=(status:number,body:object)=>Response.json({ok:status===200,...body},{status,headers:{'Cache-Control':'private, no-store'}});
const denied=()=>reply(403,{error:'Owner session required'});
const unavailable=()=>reply(503,{error:'Control store unavailable. Check status before trying again.'});
export async function GET(req:Request){
  if(!await hasSiteSession(req))return denied();
  try{return reply(200,await controlState(true));}catch{return unavailable();}
}
export async function POST(req:Request){
  if(!await hasSiteSession(req))return denied();
  const h=req.headers;
  if(h.get('x-mc-control')!=='1'||!/^application\/json\b/i.test(h.get('content-type')||''))return denied();
  try{
    const origin=new URL(h.get('origin')||'');
    if(origin.host!==(h.get('host')||new URL(req.url).host)||!['https:','http:'].includes(origin.protocol)
      ||(h.has('sec-fetch-site')&&h.get('sec-fetch-site')!=='same-origin'))return denied();
  }catch{return denied();}
  if(!/^[1-9]\d{0,3}$/.test(h.get('content-length')||'')||Number(h.get('content-length'))>1024)return reply(413,{error:'Invalid control request size'});
  const body=await req.json().catch(()=>null);
  try{
    const result=await applyControl(body);
    return result?reply(200,result):reply(409,{error:'Check the current state and confirm the change again.'});
  }catch{return unavailable();}
}

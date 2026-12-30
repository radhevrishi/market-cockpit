import {hasSiteSession} from '@/lib/site-session';
import {kvGet,kvSet,kvSetNX} from '@/lib/kv';
import {checkRateLimit} from '@/lib/rateLimit';
import {anthropicMessages,modelConfigured} from '@/lib/anthropic-meter';
import {fenceDoc} from '@/lib/ai-fence';
import {readBets,rawKey} from '@/lib/bets-server';
import type {Raw} from '@/lib/bets-catalyst';
import {topics,verifyReview} from '@/lib/bet-review';

const fail=(error:string,status:number)=>Response.json({error},{status});
export async function POST(req:Request){
  try{
    if(!req.headers.get('content-type')?.startsWith('application/json')||
       req.headers.get('sec-fetch-site')!=='same-origin'||!(await hasSiteSession(req)))return fail('Sign in as the owner.',403);
    const {market,ticker,action,at}=await req.json().catch(()=>null)??{};
    if(action!=='review'||(market!=='IN'&&market!=='US')||typeof ticker!=='string'||! /^[A-Z0-9&._-]{1,32}$/.test(ticker))return fail('Select one company.',400);
    if(!checkRateLimit('bets-review',8,60000).allowed)return fail('Wait a minute before another review.',429);
    const board=await readBets(market),b=board?.bets.find(v=>v.t===ticker);
    if(!board||!b||at!==board.at)return fail('Refresh this scan first.',409);
    const key=['bets-review','v1',market,ticker,board.at].join(':');
    const saved=await kvGet<{rows:ReturnType<typeof verifyReview>}>(key);
    if(saved?.rows)return Response.json({...saved,cached:true});
    const raw=(await kvGet<Record<string,{raw:Raw[]}>>(rawKey(market)))?.[ticker]?.raw??[];
    const docs=[...b.cats.map(c=>({...c,text:c.t})),...raw].filter(x=>x?.own&&typeof x.text==='string'&&x.text.trim().length>=12)
      .sort((a,b)=>String(b.d).localeCompare(String(a.d)));
    const evidence=Array.from(new Map(docs.map(x=>[x.text,{...x,text:x.text.slice(0,480)}])).values()).slice(0,24);
    if(!evidence.length)return fail('No company excerpts available. No AI call made.',422);
    if(!modelConfigured())return fail('AI provider unavailable.',503);
    if(!await kvSetNX(key+':lock',1,90))return fail('Review in progress. Try again shortly.',429);
    const schema={type:'object',additionalProperties:false,required:['findings'],properties:{findings:{type:'array',items:{type:'object',additionalProperties:false,required:['topic','source','quote','analysis'],properties:{
      topic:{type:'string',enum:topics},source:{type:'integer'},quote:{type:'string'},analysis:{type:'string'}
    }}}}};
    const response=await anthropicMessages('bets-review',{
      model:'claude-haiku-4-5-20251001',max_tokens:1800,
      system:'Review public excerpts only. For each supported topic give one finding, 1-based source number and exact 12-260 character quote. Omit unsupported topics. In 300 characters distinguish evidence from inference, plans from completed events and specify a measurable falsifier or next filing to check. Test orders against execution, utilisation against cash, guidance against actual delivery. No price calls or invented dates.',
      messages:[{role:'user',content:fenceDoc(JSON.stringify({market,ticker,scan:at,excerpts:evidence.map((x,i)=>({source:i+1,date:x.d,text:x.text}))}))}],
      tools:[{name:'review',description:'Source-linked diligence',input_schema:schema}],tool_choice:{type:'tool',name:'review'}
    },{signal:AbortSignal.timeout(60000),run:{ticker,promptVersion:'bets-v1'}});
    if(!response.ok)return fail('AI unavailable. Check usage limits and provider status.',503);
    const result=(await response.json()).content?.find((x:{type:string;name:string})=>x.type==='tool_use'&&x.name==='review');
    const value={rows:verifyReview(result?.input?.findings,evidence),at:new Date().toISOString(),count:evidence.length};
    await kvSet(key,value,7*86400).catch(()=>null);
    return Response.json(value);
  }catch{return fail('Review unavailable. Check usage before retrying.',503)}
}

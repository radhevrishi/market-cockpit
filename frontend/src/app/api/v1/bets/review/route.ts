import {createHash,randomUUID} from 'node:crypto';
import {hasSiteSession} from '@/lib/site-session';
import {kvGetDurable as get,kvSetDurable as save,kvGet,kvSetNX,kvMGet} from '@/lib/kv';
import {checkRateLimit} from '@/lib/rateLimit';
import {anthropicMessages,modelConfigured,activeModel} from '@/lib/anthropic-meter';
import {fenceDoc} from '@/lib/ai-fence';
import {readBets,rawKey} from '@/lib/bets-server';
import type {Raw} from '@/lib/bets-catalyst';
import type {BetMarket,Bet} from '@/lib/bets';
import {topics,evidenceFor,remaining,phaseOf,batchFindings,type Batch,type Reviewed} from '@/lib/bet-review';

export const runtime='nodejs';
const ttl=7*86400;
const fail=(error:string,status:number)=>Response.json({error},{status});
const keyFor=(m:BetMarket,at:string)=>'bets-all:v2:'+m+':'+at;
const fields={type:'object',additionalProperties:false,required:['topic','source','quote','analysis'],properties:{
 topic:{type:'string',enum:topics},source:{type:'integer'},quote:{type:'string'},analysis:{type:'string'}
}};
const schema={type:'object',additionalProperties:false,required:['companies'],properties:{companies:{type:'array',items:{
 type:'object',additionalProperties:false,required:['ticker','findings'],properties:{ticker:{type:'string'},findings:{type:'array',items:fields}}
}}}};
type Item={ticker:string;docs:Raw[];cache:string};
async function ask(market:BetMarket,items:Item[]){
 return anthropicMessages('bets-review',{
   model:'claude-haiku-4-5-20251001',max_tokens:1400*items.length,
   system:'Review each company independently. Return every ticker exactly once, with an empty findings array if unsupported. Never transfer evidence between tickers. For each supported topic give one finding with a local 1-based source number and exact 12-220 character quote. Distinguish plans from execution and orders from cash. Look for hidden catalysts, utilisation, price or mix gains, customer dependence, guidance delivery and disconfirming evidence. In under 280 characters per finding explain the inference and next measurable filing check. No invented dates, estimates or investment calls.',
   messages:[{role:'user',content:fenceDoc(JSON.stringify({market,companies:items.map(({ticker,docs})=>({ticker,excerpts:docs.map((x,i)=>({source:i+1,date:x.d,text:x.text}))}))}))}],
   tools:[{name:'review',description:'Diligence by ticker',input_schema:schema}],tool_choice:{type:'tool',name:'review'}
 },{signal:AbortSignal.timeout(75000),run:{promptVersion:'bets-all-v2'}});
}
async function run(key:string,market:BetMarket,job:Batch,bets:Bet[]){
 const current=async()=> (await get<Batch>(key))?.id===job.id;
 async function checkpoint(phase:Batch['phase'],note=''){
   if(!await current())return false;
   job.phase=phase;job.note=note;job.updated=Date.now();
   await save(key,job,ttl);
   return true;
 }
 try{
   const raw=await kvGet<Record<string,{raw:Raw[]}>>(rawKey(market));
   if(!raw){await checkpoint('paused','Source archive unavailable. Resume when the scan has finished.');return}
   const todo:Item[]=[];
   for(const b of bets){
     const rows=raw[b.t]?.raw;
     const docs=evidenceFor([...b.cats.map(c=>({...c,text:c.t})),...(Array.isArray(rows)?rows:[])]);
     if(!docs.length){job.results.push({ticker:b.t,state:'missing',date:'',findings:[]});continue}
     const hash=createHash('sha256').update(JSON.stringify([activeModel(),docs])).digest('hex');
     todo.push({ticker:b.t,docs,cache:['bets-evidence','v2',market,b.t,hash].join(':')});
   }
   const cached=await kvMGet<Reviewed>(todo.map(x=>x.cache));
   const pending=todo.filter(({ticker},i)=>{
     const hit=cached[i];
     if(!hit||hit.ticker!==ticker||hit.state!=='checked'||!Array.isArray(hit.findings))return true;
     job.results.push({...hit,state:'cached'});return false;
   });
   if(!await checkpoint('running'))return;
   for(let i=0;i<pending.length;i+=3){
     if(!await current())return;
     if(await get('bets-stop:'+job.id)){await checkpoint('paused','Paused after the current group.');return}
     const group=pending.slice(i,i+3);
     const res=await ask(market,group);
     if(!res.ok){
       await checkpoint('paused',res.status===402?'Monthly AI budget reached.':res.status===429?'Rate limit reached. Resume later.':'Provider unavailable. Check usage before resuming.');
       return;
     }
     const answer=(await res.json()).content?.find((x:{type:string;name:string})=>x.type==='tool_use'&&x.name==='review')?.input?.companies;
     if(!Array.isArray(answer)){await checkpoint('paused','Incomplete provider response. Check usage before resuming.');return}
     for(const x of group){
       const findings=batchFindings(x.ticker,answer,x.docs);
       const result:Reviewed={ticker:x.ticker,state:findings?'checked':'failed',date:new Date().toISOString(),findings:findings??[]};
       if(findings)await save(x.cache,result,ttl);
       job.results.push(result);
     }
     if(!await checkpoint('running'))return;
   }
   await checkpoint('complete');
 }catch{await checkpoint('paused','Review interrupted. Check AI usage before resuming.').catch(()=>false)}
}

// Read-only progress. No paid work is started from a page view or poll.
export async function GET(req:Request){
 try{
   if(!await hasSiteSession(req))return fail('Owner sign-in required.',403);
   const p=new URL(req.url).searchParams,m=p.get('market'),at=p.get('at');
   if((m!=='IN'&&m!=='US')||!at||at.length>40||!Number.isFinite(Date.parse(at)))return fail('Invalid scan.',400);
   const job=await get<Batch>(keyFor(m,at));
   const offset=job&&p.get('id')===job.id?Math.max(0,Number(p.get('offset'))||0):0;
   return Response.json(job?{...job,phase:phaseOf(job,Date.now()),offset,results:job.results.slice(offset)}:null,{headers:{'Cache-Control':'private, no-store'}});
 }catch{return fail('Could not read review progress.',503)}
}
export async function POST(req:Request){
 try{
   if(!req.headers.get('content-type')?.startsWith('application/json')||req.headers.get('sec-fetch-site')!=='same-origin'||!(await hasSiteSession(req)))return fail('Owner sign-in required.',403);
   const {market,action,at,id,count}=await req.json().catch(()=>null)??{};
   if((market!=='IN'&&market!=='US')||typeof at!=='string'||at.length>40||!['start','resume','pause'].includes(action))return fail('Select a scan.',400);
   if(!checkRateLimit('bets-all',12,60000).allowed)return fail('Wait one minute.',429);
   const key=keyFor(market,at);
   const prev=await get<Batch>(key);
   if(action==='pause'){
     if(!prev||prev.id!==id)return fail('Refresh progress.',409);
     await save('bets-stop:'+prev.id,true,ttl);return Response.json({ok:true});
   }
   if(prev&&phaseOf(prev,Date.now())==='running')return Response.json({ok:true});
   if(prev&&(action!=='resume'||id!==prev.id))return fail('Load the existing review first.',409);
   const board=await readBets(market);
   if(!board||board.at!==at||!board.bets.length)return fail('Refresh the scan first.',409);
   const byTicker=new Map(board.bets.map(b=>[b.t,b]));
   if(count!==byTicker.size)return fail('Company count changed. Reload before starting.',409);
   const results=prev?.results.filter(x=>x.state!=='failed')??[];
   const todo=remaining([...byTicker.keys()],results).map(t=>byTicker.get(t)!);
   if(!todo.length)return Response.json({ok:true});
   if(!modelConfigured())return fail('AI provider unavailable.',503);
   if(!await kvSetNX(key+':start:'+(prev?.id??'first'),1,120))return fail('Another review is starting. Refresh progress.',409);
   const job:Batch={id:randomUUID(),phase:'running',updated:Date.now(),total:byTicker.size,results,note:''};
   await save(key,job,ttl);
   void run(key,market,job,todo);
   return Response.json({ok:true},{status:202});
 }catch{return fail('Unable to start or pause. Check saved progress.',503)}
}

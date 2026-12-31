import {hasSiteSession} from '@/lib/site-session';
import {kvGet,kvMGet} from '@/lib/kv';
import {getBook} from '@/lib/results-book-server';
import type {BookAnswer,BookMarket} from '@/lib/results-book';
import {reviewCall,type Document} from '@/lib/call-review';
import {readVoice,type Annual} from '@/lib/call-evidence';
import {decodeText,docKey,DOCS_INDEX_KEY,type StoredDoc} from '@/lib/guidance-docs-store';
import type {GuidanceDocIndex,GuidanceExtractResult} from '@/lib/guidance-docs-types';
import {symbolKey} from '@/lib/transformation-rank';
import {yieldToServer} from '@/lib/screener/yield';
export const dynamic='force-dynamic';
export const maxDuration=120;

async function build(book:BookAnswer){
 const market=book.market,warning=new Set<string>();
 const index=await kvGet<GuidanceDocIndex>(DOCS_INDEX_KEY).catch(()=>null);
 if(!Array.isArray(index?.rows))warning.add('Document index unavailable. Only result data can be evaluated.');
 const dates=new Map(book.rows.map(r=>[symbolKey(r.t),r.fd]));
 const selected=new Map<string,Document[]>(),keys=new Map<string,Document>();
 const entries=Array.isArray(index?.rows)?index.rows.filter(d=>d?.market===market&&typeof d.docId==='string'&&typeof d.filedAt==='string'&&d.filedAt.slice(0,10)<=new Date().toISOString().slice(0,10)).sort((a,b)=>b.filedAt.localeCompare(a.filedAt)):[];
 for(const d of entries){
  const t=symbolKey(d.ticker||''),fd=dates.get(t);
  if(!fd||keys.has(d.docId)||!['TRANSCRIPT','PRESENTATION','RESULTS_RELEASE'].includes(d.kind))continue;
  const day=d.filedAt.slice(0,10),offset=(Date.parse(day)-Date.parse(fd))/86400000;
  if(!Number.isFinite(offset)||offset>30||offset< -220||(offset<0&&(offset> -35||d.kind!=='TRANSCRIPT')))continue;
  const list=selected.get(t)??[];
  if(list.some(x=>x.kind===d.kind&&Math.abs(Date.parse(day)-Date.parse(x.day))<35*86400000)||list.filter(x=>x.day<fd).length>=2)continue;
  const doc:Document={day,kind:d.kind,url:typeof d.url==='string'?d.url:'',rows:[]};
  list.push(doc);keys.set(d.docId,doc);selected.set(t,list);
 }
 async function batch<T>(ids:string[],key:(id:string)=>string,apply:(id:string,v:T)=>void){
  for(let i=0;i<ids.length;i+=75){
   const chunk=ids.slice(i,i+75);
   const values=await kvMGet<T>(chunk.map(key)).catch(()=>{warning.add('Some evidence could not be loaded.');return []});
   values.forEach((v,j)=>{if(v)apply(chunk[j],v)});
   await yieldToServer();
  }
 }
 const ids=[...keys.keys()];
 await batch<GuidanceExtractResult>(ids,id=>'guidance-extract:v1:'+id,(id,x)=>{
  if(x.market===market&&x.docId===id&&x.status==='ok'&&Array.isArray(x.rows))keys.get(id)!.rows=x.rows.filter(g=>g&&typeof g.quote==='string'&&g.quote.trim()&&typeof g.period==='string');
 });
 await batch<StoredDoc>(ids.filter(id=>keys.get(id)?.kind==='TRANSCRIPT'),docKey,(id,d)=>{
  if(d.docId!==id||d.market!==market||d.kind!=='TRANSCRIPT')return;
  try{
   const doc=keys.get(id)!;
   doc.voice=d.callVoice??readVoice(d.text??(d.textGz?decodeText(d.textGz):''));
  }catch{warning.add('Some transcript passages could not be read.')}
 });
 const annual=new Map<string,Annual[]>();
 if(market==='US')await batch<Record<string,{annualTrail?:Annual[]}>>([...dates.keys()],t=>'us-est:v2:'+t,(t,idx)=>{
  const trail=idx[Object.keys(idx).sort().pop()||'']?.annualTrail;
  if(Array.isArray(trail))annual.set(t,trail.filter(x=>typeof x?.day==='string'&&typeof x.end==='string'));
 });
 const rows=book.rows.map(r=>reviewCall(r,market,selected.get(symbolKey(r.t))??[],annual.get(symbolKey(r.t))));
 return {market,at:new Date().toISOString(),version:book.v,rows,warnings:[...warning]};
}
const cache=new Map<BookMarket,{v:string;expiry:number;task:ReturnType<typeof build>}>();
export async function GET(req:Request){
 if(!await hasSiteSession(req))return Response.json({error:'Sign in again.'},{status:403});
 const m=new URL(req.url).searchParams.get('market');
 if(m!=='IN'&&m!=='US')return Response.json({error:'Invalid market'},{status:400});
 try{
  const book=await getBook(m);
  if(!book)throw Error();
  const params=new URL(req.url).searchParams;
  if(params.get('history')==='1'){
   const ticker=params.get('ticker')||'';
   if(!book.rows.some(r=>r.t===ticker))return Response.json({error:'No matching result'},{status:404});
   const [{loadLedger},{deriveGuidanceLedger}]=await Promise.all([import('@/lib/thesis/evidence-store'),import('@/lib/thesis/guidance-ledger')]);
   const ledger=await loadLedger(ticker);
   const history=ledger?.market===m&&symbolKey(ledger.ticker)===symbolKey(ticker)?deriveGuidanceLedger(ledger).sort((a,b)=>(b.date||'').localeCompare(a.date||'')).slice(0,15).map(x=>({date:x.date,status:x.status,line:x.line,url:x.source?.source_url||null})):[];
   return Response.json({history},{headers:{'Cache-Control':'private, no-store'}});
  }
  let hit=cache.get(m);
  if(!hit||hit.v!==book.v||hit.expiry<Date.now()){
   const task=build(book);
   hit={v:book.v,expiry:Date.now()+900000,task};
   cache.set(m,hit);
   task.catch(()=>{if(cache.get(m)?.task===task)cache.delete(m)});
  }
  const result=await hit.task;
  if(result.warnings.length)hit.expiry=Math.min(hit.expiry,Date.now()+30000);
  const ticker=new URL(req.url).searchParams.get('ticker');
  const body=ticker?{...result,rows:result.rows.filter(r=>symbolKey(r.t)===symbolKey(ticker))}:result;
  return Response.json(body,{headers:{'Cache-Control':'private, no-store'}});
 }catch{return Response.json({error:'Call evidence is unavailable. Retry shortly.'},{status:503})}
}

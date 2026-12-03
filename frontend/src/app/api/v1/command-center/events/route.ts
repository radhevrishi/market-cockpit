import {NextRequest,NextResponse} from 'next/server';
import {kvGet} from '@/lib/kv';
import {dbQuery} from '@/lib/db';
import {ensureSchema} from '@/lib/db-migrate';
import {marketDate,addDays} from '@/lib/exchange-calendar';
import {archiveTicker,archiveDate,archiveUrl,mergeArchive,ARCHIVE_MAX_TICKERS,type ArchiveEvent,type ArchiveSource} from '@/lib/research-archive';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const str=(v:unknown)=>typeof v==='string'?v:'';
export async function GET(req:NextRequest){
 const market=req.nextUrl.searchParams.get('market');
 const multi=req.nextUrl.searchParams.get('tickers');
 const input=multi===null?[req.nextUrl.searchParams.get('ticker')??'']:multi.split(',');
 if((market!=='IN'&&market!=='US')||input.length>ARCHIVE_MAX_TICKERS||input.some(t=>!archiveTicker(t)))return NextResponse.json({ok:false,error:'Invalid market or listing list (maximum 40)'},{status:400});
 const tickers=[...new Set(input.map(t=>archiveTicker(t)!))],keys=new Set(tickers);
 const now=marketDate(market,new Date()),since=addDays(now,-180),events:ArchiveEvent[]=[],unavailable:ArchiveSource[]=[],earningsDates:{ticker:string;date:string;source:string}[]=[];
 const add=(e:Omit<ArchiveEvent,'market'>)=>{if(keys.has(e.ticker))events.push({...e,market})};
 try{
  const doc=await kvGet<any>(market==='IN'?'bench:server:v1':'bench:us:server:v1');
  if(!Array.isArray(doc?.entries))unavailable.push('graded earnings');
  else for(const r of doc.entries){
   const t=archiveTicker(r.ticker),d=archiveDate(r.filing_date),tier=str(r.tier).toUpperCase();
   if(!t||!keys.has(t)||!d)continue;
   if(tier&&d>=since&&d<=now)earningsDates.push({ticker:t,date:d,source:'graded results filing date'});
   if(!['STRONG','BLOCKBUSTER'].includes(tier))continue;
   add({id:'eo:'+t+':'+d+':'+str(r.quarter)+':'+tier,ticker:t,date:d,kind:'EARNINGS',label:tier==='BLOCKBUSTER'?'BB':'E',headline:tier+' earnings '+str(r.quarter),url:archiveUrl(r.pdf_url||r.source_url),sources:['graded earnings']});
  }
 }catch{unavailable.push('graded earnings')}
 let database=false;try{database=await ensureSchema()}catch{}
 if(!database)unavailable.push('filing intelligence','transformation archive');
 else {
  const [intel,tg]=await Promise.allSettled([
   dbQuery<any>("SELECT * FROM (SELECT id,ticker,event_date::text AS date,event_type,verification,headline,source_url,ROW_NUMBER() OVER(PARTITION BY ticker ORDER BY event_date DESC,id) AS rn FROM intel_event WHERE market=ANY($1) AND ticker=ANY($2) AND event_date >= $3::date AND status='CARD') x WHERE rn<=100",[market==='IN'?['IN','INDIA']:['US','USA'],tickers,since]),
   dbQuery<any>("SELECT * FROM (SELECT id,ticker,event_date::text AS date,data,ROW_NUMBER() OVER(PARTITION BY ticker ORDER BY event_date DESC NULLS LAST,id) AS rn FROM transformational_event WHERE market=$1 AND ticker=ANY($2) AND session_date >= $3::date AND data->>'evidence'='official' AND coalesce(data->>'needsCheck','')='') x WHERE rn<=100",[market,tickers,since])
  ]);
  if(intel.status==='rejected')unavailable.push('filing intelligence');
  else for(const r of intel.value){const d=archiveDate(r.date),t=archiveTicker(r.ticker),kind=str(r.event_type);if(d&&t&&kind&&str(r.headline))add({id:'intel:'+r.id,ticker:t,date:d,kind,label:/GUIDANCE/.test(kind)?'G':'F',headline:str(r.headline)+' · '+kind,url:archiveUrl(r.source_url),verification:str(r.verification)||undefined,sources:['filing intelligence']});}
  if(tg.status==='rejected')unavailable.push('transformation archive');
  else for(const r of tg.value){const d=archiveDate(r.date),t=archiveTicker(r.ticker),x=r.data;if(!d||!t||!x||x.needsCheck||x.evidence!=='official')continue;
   const kind=str(x.kind);if(kind==='RESULTS'&&keys.has(t)&&d>=since&&d<=now)earningsDates.push({ticker:t,date:d,source:'official archived results'});add({id:'tg:'+r.id,ticker:t,date:d,kind,label:kind==='ORDERS'?'O':kind==='GUIDANCE'?'G':kind==='RESULTS'?'E':'F',headline:str(x.headline),url:archiveUrl(x.sourceUrl),verification:'official archive',sources:['transformation archive']});
  }
 }
 const counts=new Map<string,number>();
 const merged=mergeArchive(events,since,now).filter(e=>{const n=counts.get(e.ticker)??0;counts.set(e.ticker,n+1);return n<60});
 return NextResponse.json({ok:true,market,tickers,from:since,to:now,events:merged.sort((a,b)=>a.date.localeCompare(b.date)),earningsDates:[...new Map(earningsDates.map(e=>[e.ticker+':'+e.date,e])).values()].sort((a,b)=>a.date.localeCompare(b.date)),unavailable},{headers:{'Cache-Control':'private, max-age=300'}});
}

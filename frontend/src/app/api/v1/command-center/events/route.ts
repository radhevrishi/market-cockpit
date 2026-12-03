import {NextRequest,NextResponse} from 'next/server';
import {kvGet} from '@/lib/kv';
import {dbQuery} from '@/lib/db';
import {ensureSchema} from '@/lib/db-migrate';
import {marketDate,addDays} from '@/lib/exchange-calendar';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Event={id:string;date:string;kind:string;label:string;headline:string;url:string|null};
const str=(v:unknown)=>typeof v==='string'?v:'';
const day=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}/.test(v)?v.slice(0,10):null;
const url=(v:unknown)=>typeof v==='string'&&/^https?:\/\//i.test(v)?v:null;
export async function GET(req:NextRequest){
 const market=req.nextUrl.searchParams.get('market'),ticker=(req.nextUrl.searchParams.get('ticker')||'').trim().toUpperCase();
 if((market!=='IN'&&market!=='US')||!/^[A-Z0-9.&_-]{1,24}$/.test(ticker))return NextResponse.json({ok:false,error:'Invalid listing'},{status:400});
 const now=marketDate(market,new Date()),since=addDays(now,-180),events:Event[]=[],unavailable:string[]=[];
 const add=(e:Event)=>{if(e.date>=since&&e.date<=now&&e.headline)events.push(e)};
 try{
  const doc=await kvGet<any>(market==='IN'?'bench:server:v1':'bench:us:server:v1');
  if(!Array.isArray(doc?.entries))unavailable.push('graded earnings');
  else for(const r of doc.entries){
   const t=str(r.ticker).split('@')[0].replace(/^(NSE|BSE):/,'').replace(/\.(NS|BO)$/,'').toUpperCase();
   const d=day(r.filing_date),tier=str(r.tier).toUpperCase();
   if(t!==ticker||!d||!['STRONG','BLOCKBUSTER'].includes(tier))continue;
   add({id:'eo:'+ticker+':'+d,date:d,kind:'EARNINGS',label:tier==='BLOCKBUSTER'?'BB':'E',headline:tier+' earnings '+str(r.quarter),url:url(r.pdf_url||r.source_url)});
  }
 }catch{unavailable.push('graded earnings')}
 try{
  if(!await ensureSchema())throw Error('Database unavailable');
  const [intel,tg]=await Promise.all([
   dbQuery<any>("SELECT id,event_date::text AS date,event_type,verification,materiality,headline,source_url FROM intel_event WHERE market=ANY($1) AND ticker=$2 AND event_date >= $3::date AND status='CARD' ORDER BY event_date DESC LIMIT 100",[market==='IN'?['IN','INDIA']:['US','USA'],ticker,since]),
   dbQuery<any>("SELECT id,event_date::text AS date,data FROM transformational_event WHERE market=$1 AND ticker=$2 AND session_date >= $3::date ORDER BY session_date DESC LIMIT 100",[market,ticker,since])
  ]);
  for(const r of intel){const d=day(r.date),kind=str(r.event_type);if(d&&kind)add({id:'intel:'+r.id,date:d,kind,label:/GUIDANCE/.test(kind)?'G':'F',headline:str(r.headline)+' · '+kind+(r.verification?' · '+r.verification:''),url:url(r.source_url)});}
  for(const r of tg){const d=day(r.date),x=r.data;if(!d||!x||x.needsCheck||x.evidence!=='official')continue;
   const kind=str(x.kind);add({id:'tg:'+r.id,date:d,kind,label:kind==='ORDERS'?'O':kind==='GUIDANCE'?'G':kind==='RESULTS'?'E':'F',headline:str(x.headline),url:url(x.sourceUrl)});
  }
 }catch{unavailable.push('filing and transformational archives')}
 const unique=new Map<string,Event>();
 for(const e of events){const key=e.date+'|'+e.kind+'|'+(e.url||e.headline);if(!unique.has(key))unique.set(key,e);}
 return NextResponse.json({ok:true,events:[...unique.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-60),unavailable},{headers:{'Cache-Control':'private, max-age=300'}});
}

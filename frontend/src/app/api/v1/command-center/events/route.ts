import { classifyNse } from '@/lib/command-center/event-feed';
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
 // zzz1329 — ?feed=1: the company's full official event history (NSE / SEC, up to 3 years) + the app's archives, for one listing
 if(req.nextUrl.searchParams.get('feed')==='1')return feedGET(req);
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

// ── zzz1329 feed mode ────────────────────────────────────────────────────────────────────────────────────────────────────
async function feedGET(req:NextRequest){
 const market=req.nextUrl.searchParams.get('market');
 const ticker=archiveTicker(req.nextUrl.searchParams.get('ticker')??'');
 if((market!=='IN'&&market!=='US')||!ticker)return NextResponse.json({ok:false,error:'Invalid market or ticker'},{status:400});
 const days=Math.max(30,Math.min(1095,Number(req.nextUrl.searchParams.get('days'))||730));
 const now=marketDate(market,new Date()),since=addDays(now,-days);
 const {officialEvents}=await import('@/lib/command-center/event-feed-server');
 const {dedupeFeed}=await import('@/lib/command-center/event-feed');
 const sources:Record<string,string>={};
 const [off,arch,grades]=await Promise.all([
  officialEvents(market,ticker,since,now),
  archiveFeed(market,ticker,since,now).catch((e:any)=>({events:[] as any[],unavailable:['archives: '+String(e?.message||e).slice(0,60)]})),
  market==='IN'?import('@/lib/graded-session-index').then(g=>g.lookupGraded([ticker])).catch(()=>null):Promise.resolve(null),
 ]);
 sources[market==='IN'?'NSE announcements':'SEC filings']=off.error||`${off.events.length} filings`;
 const ev:any[]=[...off.events,...arch.events].filter(e=>e.date>=since && e.date<=now).map(e=>({...e}));
 // results grade from the graded sessions (every tier, ~6 months), laid on the results filing of that day
 const gradeByDate=new Map<string,string>();
 for(const g of grades?.entries??[]){const d=archiveDate(g.fd);if(d && d>=since && d<=now)gradeByDate.set(d,`${g.tier}${g.q?' · '+g.q:''}`);}
 for(const g of arch.events)if(g.kind==='RESULTS'&&g.grade&&g.date<=now)gradeByDate.set(g.date,g.grade);
 // The grade belongs to the published result. Never transfer it across dates or onto an amendment.
 const {markerLabel}=await import('@/lib/command-center/event-feed');
 for(const e of ev)if(e.kind==='RESULTS'&&!e.grade&&markerLabel(e)!=='Rev')e.grade=gradeByDate.get(e.date);
 // a graded results day with no official filing in the feed (NSE answered thin) still shows
 for(const [d,g] of gradeByDate)if(d>=since&&!ev.some(e=>e.kind==='RESULTS'&&e.date===d&&e.grade))ev.push({id:'grade:'+d,date:d,kind:'RESULTS',title:'Results graded',grade:g,importance:3,source:'graded',url:null});
 sources['app archives']=arch.unavailable.length?arch.unavailable.join('; '):`${arch.events.length} records`;
 if(market==='IN')sources['results grades']=grades?`${gradeByDate.size} graded quarters`:'not readable';
 // zzz1368 — another company's filing line is never this company's event (the 1 Dec L&T leak); entities decoded for display
 const {dropOtherCompany}=await import('@/lib/filing-leak');
 const own=await (await import('@/lib/filing-leak-server')).companyNameOf(market,ticker).catch(()=>null);
 const dec=(x:any)=>typeof x==='string'?x.replace(/&amp;/gi,'&').replace(/&#0?39;|&apos;/gi,"'").replace(/&quot;/gi,'"'):x;
 const {kept,dropped}=dropOtherCompany(ev.map(e=>({...e,title:dec(e.title),detail:dec(e.detail)})),own,ticker);
 if(dropped.length)sources['left out']=`${dropped.length} filing${dropped.length>1?'s':''} of other companies`;
 const events=dedupeFeed(kept);
 // how complete the filing history is: "big moves with no filing" is only meaningful when the filings were really read
 const offDates=off.events.filter((e:any)=>!String(e.id||'').startsWith('pit:')).map((e:any)=>e.date).filter(Boolean).sort();
 const filingsFrom=off.error?null:market==='US'?since:(offDates[0]||null);
 return NextResponse.json({ok:true,market,ticker,from:since,to:now,events,sources,error:off.error,filingsFrom,...(req.nextUrl.searchParams.get('debug')==='1'?{raw:off.raw,sample:off.sample}:{})},{headers:{'Cache-Control':'private, max-age=600'}});
}
async function archiveFeed(market:'IN'|'US',ticker:string,since:string,now:string){
 const events:any[]=[],unavailable:string[]=[];
 try{
  const doc=await kvGet<any>(market==='IN'?'bench:server:v1':'bench:us:server:v1');
  for(const r of Array.isArray(doc?.entries)?doc.entries:[]){const d=archiveDate(r.filing_date),tier=str(r.tier).toUpperCase();if(archiveTicker(r.ticker)!==ticker||!d||d<since)continue;
   events.push({id:'eo:'+d,date:d,kind:'RESULTS',title:'Results graded',grade:`${tier}${r.quarter?' · '+str(r.quarter):''}`,importance:3,source:'graded',url:archiveUrl(r.pdf_url||r.source_url)});}
 }catch{unavailable.push('graded earnings')}
 let database=false;try{database=await ensureSchema()}catch{}
 if(!database){unavailable.push('filing intelligence','transformation archive');return{events,unavailable};}
 const [intel,tg]=await Promise.allSettled([
  dbQuery<any>("SELECT id,event_date::text AS date,event_type,verification,headline,source_url FROM intel_event WHERE market=ANY($1) AND ticker=$2 AND event_date >= $3::date AND status='CARD' ORDER BY event_date DESC LIMIT 200",[market==='IN'?['IN','INDIA']:['US','USA'],ticker,since]),
  dbQuery<any>("SELECT id,event_date::text AS date,data FROM transformational_event WHERE market=$1 AND ticker=$2 AND session_date >= $3::date AND data->>'evidence'='official' AND coalesce(data->>'needsCheck','')='' ORDER BY event_date DESC NULLS LAST LIMIT 200",[market,ticker,since]),
 ]);
 if(intel.status==='rejected')unavailable.push('filing intelligence');
 else for(const r of intel.value){const d=archiveDate(r.date),k=str(r.event_type);if(!d||!k||d>now)continue;
  const g=/GUIDANCE/.test(k);events.push({id:'intel:'+r.id,date:d,kind:g?'GUIDANCE':/ORDER/.test(k)?'ORDER':/CAPEX|CAPACITY/.test(k)?'CAPACITY':/RESULT|EARN/.test(k)?'RESULTS':'OTHER',
   title:(/^guidance[ _]/i.test(str(r.headline))&&str(r.headline).length<32?'':str(r.headline).slice(0,140))||(g?(/DOWNGRADE|CUT/.test(k)?'Guidance lowered':/UPGRADE|RAISE/.test(k)?'Guidance raised — figures on Guidance Upgrades':'Guidance given'):k.replace(/_/g,' ').toLowerCase()),detail:k.replace(/_/g,' ').toLowerCase(),tone:/UPGRADE|RAISE/.test(k)?'pos':/DOWNGRADE|CUT/.test(k)?'neg':null,importance:g?3:2,source:'filing intelligence',url:archiveUrl(r.source_url)});}
 if(tg.status==='rejected')unavailable.push('transformation archive');
 else for(const r of tg.value){const d=archiveDate(r.date),x=r.data;if(!d||!x||d>now)continue;const k0=str(x.kind),k=k0==='ORDERS'&&classifyNse('Press Release',str(x.headline)).kind==='RESULTS'?'RESULTS':k0;   // zzz1408: a results release that mentions orders
  events.push({id:'tg:'+r.id,date:d,kind:k==='ORDERS'?'ORDER':k==='GUIDANCE'?'GUIDANCE':k==='RESULTS'?'RESULTS':k==='CAPACITY'?'CAPACITY':'OTHER',title:str(x.headline).slice(0,160),
   importance:k==='RESULTS'?3:2,tone:k==='RESULTS'?null:'pos',source:'transformation archive',url:archiveUrl(x.sourceUrl)});}
 return{events,unavailable};
}

import {matchesSource,type ExpectedSource} from '@/lib/call-source';
import {scanCall,type IssuerBrief,type CallScan} from '@/lib/call-brief';
import {listItem} from '@/lib/results-book';
import {getDoc} from '@/lib/guidance-docs-store';
import {createHash} from 'node:crypto';
import {checkRateLimit} from '@/lib/rateLimit';
import {readTextStore} from '@/lib/ai-screeners/text-store';
import {hasSiteSession} from '@/lib/site-session';
import {kvGet,kvMGet,kvSet} from '@/lib/kv';
import {getBook} from '@/lib/results-book-server';
import type {BookAnswer,BookMarket} from '@/lib/results-book';
import type {CompanyLedger} from "@/lib/thesis/evidence-ledger";
import {bareSymbol} from "@/lib/thesis/filing-dates";
import {deriveGuidanceLedger} from "@/lib/thesis/guidance-ledger";
import {reviewCall,type Commitment,type Document} from '@/lib/call-review';
import {filingPdf,readVoice,transcriptLines,exchangePdf,type Voice,type Annual} from '@/lib/call-evidence';
import {decodeText,docKey,DOCS_INDEX_KEY,type StoredDoc} from '@/lib/guidance-docs-store';
import type {GuidanceDocIndex,GuidanceExtractResult} from '@/lib/guidance-docs-types';
import {symbolKey} from '@/lib/transformation-rank';
import {yieldToServer} from '@/lib/screener/yield';
export const dynamic='force-dynamic';
export const maxDuration=120;

type Recovered={scan?:CallScan;voice?:Voice;lines:string[]};
// Older exchange-only keys already bind the Indian ticker and SHA-256 of
// the PDF URL. Keep those passages on migration, never adopt an old bare doc ID.
const legacyArchive=(m:BookMarket,d:ExpectedSource)=>m==='IN'&&d.docId==='archive:'+d.ticker+':'+createHash('sha256').update(d.url).digest('hex');
const recoveryKey=(market:BookMarket,d:ExpectedSource)=>'call:source:v2:'+createHash('sha256')
 .update(JSON.stringify([market,d.ticker,d.docId,d.filedAt,d.kind,d.url])).digest('hex');
// Supplement the document index with exchange disclosures, never client URLs.
async function sources(book:{market:BookMarket;rows:{t:string}[]},warning:Set<string>,single=false){
 const market=book.market;
 const index=await kvGet<GuidanceDocIndex>(DOCS_INDEX_KEY).catch(()=>null);
 if(!Array.isArray(index?.rows))warning.add('Guidance index unavailable. Some documents may be missing.');
 const today=new Date().toISOString().slice(0,10);
 const entries=(Array.isArray(index?.rows)?index.rows:[]).filter(d=>d?.market===market&&(!single||symbolKey(d.ticker||'')===symbolKey(book.rows[0].t))&&typeof d.docId==='string'&&typeof d.filedAt==='string'&&d.filedAt.slice(0,10)<=today)
 .map(d=>({ticker:d.ticker,docId:d.docId,kind:String(d.kind),filedAt:d.filedAt,url:filingPdf(d.url)||d.url||''})).sort((a,b)=>b.filedAt.localeCompare(a.filedAt));
 const add=(ticker:string,day:string,raw:string)=>{
  const url=filingPdf(raw);
  if(!url||!Number.isFinite(Date.parse(day))||day>today)return;
  entries.push({ticker,docId:'archive:'+ticker+':'+createHash('sha256').update(url).digest('hex'),kind:'TRANSCRIPT',filedAt:day,url});
 };
 if(single){
  const t=symbolKey(book.rows[0].t);
  try{
   const {loadLedger}=await import('@/lib/thesis/evidence-store');
   const ledger=await loadLedger(t);
   if(ledger?.market===market&&symbolKey(ledger.ticker)===t){
    for(const period of Object.values(ledger.periods))for(const d of period.documents||[]){
     if(!d.date_iso||!d.url||!/transcript/i.test(d.kind+' '+d.label)||/invitation|intimation of schedule|will be available/i.test(d.label||''))continue;
     add(t,d.date_iso.slice(0,10),d.url);
    }
   }
  }catch{warning.add('Company filing history unavailable.')}
 }
 if(market!=='IN')return entries;
 try{
  const {dbQuery}=await import('@/lib/db');
  const files=await dbQuery<{symbol:string;day:string;url:string}>(`
   SELECT symbol,to_char(d,'YYYY-MM-DD') AS day,url FROM filing_archive
   WHERE market='IN' AND d BETWEEN current_date-365 AND current_date AND symbol=ANY($1::text[])
   AND url IS NOT NULL AND title ~* 'transcript' AND title !~* 'invitation|intimation of schedule|will be available'
   ORDER BY d DESC,id LIMIT 12000`,[book.rows.map(r=>symbolKey(r.t))]);
  if(!files)throw Error();
  for(const f of files)add(f.symbol,f.day,f.url);
 }catch{warning.add('Exchange archive unavailable. Retry for additional transcripts.')}
 // Public exchange documents omitted from the original feed. Screener MENONBE
 // consolidated Concalls, Nov/Jul/May 2026. Prior filing dates known to month only.
 for(const [date,id] of [['2026-11-03','94248125-0875-4d70-98c7-9d80d586709a'],['2026-07-01','9bbda2ff-57d7-415d-8ecb-d282f064ab21'],['2026-05-01','df155569-d824-43e5-905b-5b9c544a09b5']]){
  add('MENONBE',date,'https://www.bseindia.com/xml-data/corpfiling/AttachHis/'+id+'.pdf');
 }
 return entries;
}
async function issuerBrief(m:BookMarket,ticker:string){
 const key=symbolKey(ticker),warning=new Set<string>();
 const [book,entries]=await Promise.all([getBook(m).catch(()=>null),sources({market:m,rows:[{t:key}]},warning,true)]);
 if(!book)warning.add('Results currently unavailable.');
 const r=book?.rows.find(x=>symbolKey(x.t)===key);
 const sorted=entries.filter(d=>symbolKey(d.ticker||'')===key&&/^https?:\/\//i.test(d.url)&&
   !(d.docId.startsWith('archive:MENONBE:')&&['2026-07-01','2026-05-01'].includes(d.filedAt)))
   .sort((a,b)=>b.filedAt.localeCompare(a.filedAt)||Number(a.docId.startsWith('archive:'))-Number(b.docId.startsWith('archive:')));
 const calls=sorted.filter(x=>x.kind==='TRANSCRIPT');
 const choices=[...calls.filter((x,i)=>calls.findIndex(y=>y.url===x.url||y.filedAt.slice(0,10)===x.filedAt.slice(0,10))===i).slice(0,3)];
 for(const kind of ['PRESENTATION','RESULTS_RELEASE']){
  const d=sorted.find(x=>x.kind===kind);
  if(d&&!choices.some(c=>c.url===d.url))choices.push(d);
 }
 const documents=await Promise.all(choices.map(async d=>{
  const day=d.filedAt.slice(0,10),id=d.docId;
  const [stored,recovered,g]=await Promise.all([
   getDoc(id).catch(()=>null),
   kvGet<Recovered>(recoveryKey(m,d)).catch(()=>null),
   id.startsWith('archive:')?null:kvGet<GuidanceExtractResult>('guidance-extract:v1:'+id).catch(()=>null),
  ]);
  const pdf=recovered??(legacyArchive(m,d)?await kvGet<Recovered>('call:source:v1:'+id).catch(()=>null):null);
  const doc=stored&&matchesSource(m,d,stored)?stored:null;
  const excerpts=g&&matchesSource(m,d,g)&&g.status==='ok'&&Array.isArray(g.rows)?g.rows.map(x=>x?.quote):[];
  const text=[doc?.text,...excerpts,...(pdf?.lines||[]),doc?.callVoice?.management?.quote,pdf?.voice?.management?.quote].filter(Boolean).join('\n\n');
  const scan=doc?.callScan??pdf?.scan??scanCall(text,d.kind==='TRANSCRIPT');
  return {day,url:d.url,kind:d.kind,scan,excerptOnly:!pdf?.scan&&!doc?.callScan,canRead:d.kind==='TRANSCRIPT'&&exchangePdf(d.url)&&!pdf?.scan&&!doc?.callScan};
 }));
 const body:IssuerBrief={market:m,ticker,documents,warnings:[...warning],result:r?listItem(r):undefined};
 return Response.json(body,{headers:{'Cache-Control':'private, no-store'}});
}

async function build(book:BookAnswer){
 const market=book.market,warning=new Set<string>();
 const entries=await sources(book,warning);
 const dates=new Map(book.rows.map(r=>[symbolKey(r.t),r.fd]));
 const identity=new Map<string,ExpectedSource>();
 const selected=new Map<string,Document[]>(),keys=new Map<string,Document>();
 for(const d of entries){
  const t=symbolKey(d.ticker||''),fd=dates.get(t);
  if(!fd||keys.has(d.docId)||!['TRANSCRIPT','PRESENTATION','RESULTS_RELEASE'].includes(d.kind))continue;
  const day=d.filedAt.slice(0,10),offset=(Date.parse(day)-Date.parse(fd))/86400000;
  if(d.docId.startsWith('archive:MENONBE:')&&['2026-07-01','2026-05-01'].includes(day)&&offset>=0)continue;
  if(!Number.isFinite(offset)||offset>30||offset< -220||(offset<0&&(offset> -35||d.kind!=='TRANSCRIPT')))continue;
  const list=selected.get(t)??[];
  if(list.some(x=>x.kind===d.kind&&Math.abs(Date.parse(day)-Date.parse(x.day))<35*86400000)||(day<fd&&list.filter(x=>x.day<fd).length>=2))continue;
  const doc:Document={day,kind:d.kind,url:typeof d.url==='string'?d.url:'',rows:[]};
  identity.set(d.docId,d);list.push(doc);keys.set(d.docId,doc);selected.set(t,list);
 }
 async function batch<T>(ids:string[],key:(id:string)=>string,apply:(id:string,v:T)=>void){
  for(let i=0;i<ids.length;i+=75){
   const chunk=ids.slice(i,i+75);
   const values=await kvMGet<T>(chunk.map(key)).catch(()=>{warning.add('Some evidence could not be loaded.');return []});
   values.forEach((v,j)=>{if(v)apply(chunk[j],v)});
   await yieldToServer();
  }
 }
 const ids=[...keys.keys()].filter(id=>!id.startsWith("archive:"));
 const guides=batch<GuidanceExtractResult>(ids,id=>'guidance-extract:v1:'+id,(id,x)=>{
  if(matchesSource(market,identity.get(id)!,x)&&x.status==='ok'&&Array.isArray(x.rows))keys.get(id)!.rows=x.rows.filter(g=>g&&typeof g.quote==='string'&&g.quote.trim()&&typeof g.period==='string');
 });
 const verified=new Set<string>(),freshScans=new Set<string>();
 const texts=batch<StoredDoc>(ids.filter(id=>keys.get(id)?.kind==='TRANSCRIPT'),docKey,(id,d)=>{
  if(!matchesSource(market,identity.get(id)!,d))return;
  try{
   verified.add(id);
   if(d.callScan)freshScans.add(id);
   const doc=keys.get(id)!;
   const text=d.text??(d.textGz?decodeText(d.textGz):'');
   doc.voice=d.callVoice??readVoice(text);
   doc.lines=[...transcriptLines(text),...(d.callScan?.entries??[]).map(x=>x.text)];
  }catch{warning.add('Some transcript passages could not be read.')}
 });
 const calls=[...keys.keys()].filter(id=>keys.get(id)?.kind==='TRANSCRIPT');
 const transcripts=async()=>{
 if(calls.length){
  const [archive]=await Promise.all([readTextStore(market).catch(()=>null),texts]);
  for(const id of calls){
   const doc=keys.get(id)!,old=archive?.docs?.[id];
   if(verified.has(id)&&!freshScans.has(id)&&Array.isArray(old))doc.lines=[...(doc.lines??[]),...old.filter(x=>Array.isArray(x)&&x[0]===doc.day&&typeof x[1]==='string').map(x=>x[1].slice(0,450))];
  }
  function applyPdf(id:string,item:Recovered){
   const d=keys.get(id)!;
   if(freshScans.has(id)||!Array.isArray(item.lines))return;
   d.voice=d.voice??item.voice;d.lines=[...item.lines,...(item.scan?.entries??[]).map(x=>x.text),...(d.lines??[])];d.recovered=true;
  }
  await batch<Recovered>(calls,id=>recoveryKey(market,identity.get(id)!),applyPdf);
  await batch<Recovered>(calls.filter(id=>!keys.get(id)?.recovered&&legacyArchive(market,identity.get(id)!)),id=>'call:source:v1:'+id,applyPdf);
 }
 };
 const annual=new Map<string,Annual[]>();
 // Only collect history for a dated annual observation or a result still inside the post-print window.
 const eligible=market==='US'?book.rows.filter(r=>r.callPrint?.annual||Date.now()-Date.parse(r.fd)<=22*86400000).map(r=>symbolKey(r.t)):[];

 const estimates=batch<Record<string,{annualTrail?:Annual[]}>>(eligible,t=>'us-est:v2:'+t,(t,idx)=>{
  const trail=idx[Object.keys(idx).sort().pop()||'']?.annualTrail;
  if(Array.isArray(trail))annual.set(t,trail.filter(x=>typeof x?.day==='string'&&typeof x.end==='string'));
 });
 await Promise.all([guides,texts,transcripts(),estimates]);
 // Read company evidence once per cached review, in small batches. Never fan out per row.
 const records=new Map<string,Commitment[]>();
 const candidates=[...selected.keys()];
 for(let i=0;i<candidates.length;i+=16){
  await batch<CompanyLedger>(candidates.slice(i,i+16),t=>'evidence:ledger:v1:'+bareSymbol(t),(t,ledger)=>{
   try{
    if(ledger.market!==market||symbolKey(ledger.ticker)!==t)return;
    const fd=dates.get(t)!;
    const docs=selected.get(t)!;
    for(const period of Object.values(ledger.periods)){
     for(const d of period.documents||[]){
      const day=d.date_iso?.slice(0,10),url=filingPdf(d.url);
      if(!day||!url||!(/transcript/i.test(d.kind+' '+d.label))||day>=fd||docs.some(x=>x.url===url))continue;
      docs.push({day,url,kind:'TRANSCRIPT',rows:[]});
     }
    }
    const items:Commitment[]=[];
    for(const entry of deriveGuidanceLedger(ledger)){
     for(const step of entry.history){
      const day=step.source.publication_date?.slice(0,10);
      if(!day||!step.source.source_url||!step.value)continue;
      items.push({day,text:entry.label+' · '+step.value.slice(0,190),url:step.source.source_url});
     }
    }
    records.set(t,items);
   }catch{warning.add('Some earlier company records were unreadable.')}
  });
 }
 const rows=book.rows.map(r=>reviewCall(r,market,selected.get(symbolKey(r.t))??[],annual.get(symbolKey(r.t)),records.get(symbolKey(r.t))));
 return {market,at:new Date().toISOString(),version:book.v,rows,warnings:[...warning]};
}
const cache=new Map<BookMarket,{v:string;expiry:number;task:ReturnType<typeof build>}>();
export async function GET(req:Request){
 if(!await hasSiteSession(req))return Response.json({error:'Sign in again.'},{status:403});
 const m=new URL(req.url).searchParams.get('market');
 if(m!=='IN'&&m!=='US')return Response.json({error:'Invalid market'},{status:400});
 try{
  const params=new URL(req.url).searchParams;
  if(params.get('brief')==='1'){
   const ticker=params.get('ticker')||'';
   if(!/^[A-Z0-9][A-Z0-9&._-]{0,29}$/.test(ticker))return Response.json({error:'Invalid ticker'},{status:400});
   return await issuerBrief(m,ticker);
  }
  const book=await getBook(m);
  if(!book)throw Error();
  if(params.get('history')==='1'){
   const ticker=params.get('ticker')||'';
   if(!book.rows.some(r=>r.t===ticker))return Response.json({error:'No matching result'},{status:404});
   const [{loadLedger},{deriveGuidanceLedger}]=await Promise.all([import('@/lib/thesis/evidence-store'),import('@/lib/thesis/guidance-ledger')]);
   const ledger=await loadLedger(ticker);
   const history=ledger?.market===m&&symbolKey(ledger.ticker)===symbolKey(ticker)?deriveGuidanceLedger(ledger).flatMap(x=>x.history.map((step,i)=>({
    date:step.source.publication_date?.slice(0,7),status:i===x.history.length-1?x.status:'STATEMENT',
    line:step.source.quote?.trim().slice(0,360)||step.value,url:step.source.source_url||null,
    outcome:i===x.history.length-1&&x.actual_source?x.line:null
   }))).sort((a,b)=>(b.date||'').localeCompare(a.date||'')).slice(0,15):[];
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

const inFlight=new Map<string,Promise<Recovered>>();
export async function POST(req:Request){
 if(req.headers.get('sec-fetch-site')!=='same-origin'||!req.headers.get('content-type')?.startsWith('application/json')||!await hasSiteSession(req))return Response.json({error:'Sign in again.'},{status:403});
 const q=await req.json().catch(()=>null);
 const m=q?.market;
 if((m!=='IN'&&m!=='US')||typeof q?.ticker!=='string')return Response.json({error:'Invalid company.'},{status:400});
 try{
  if(!/^[A-Z0-9][A-Z0-9&._-]{0,29}$/.test(q.ticker))return Response.json({error:'Invalid issuer'},{status:400});
  const entries=await sources({market:m,rows:[{t:q.ticker}]},new Set(),true);
  const d=entries.find(x=>symbolKey(x.ticker??'')===symbolKey(q.ticker)&&x.kind==='TRANSCRIPT'&&x.filedAt.slice(0,10)===q.day&&x.url===q.url);
  if(!d||!exchangePdf(d.url))return Response.json({error:'Open the source filing to check this document.'},{status:404});
  const key=recoveryKey(m,d);
  let result=await kvGet<Recovered>(key);
  if(!result?.scan){
   let task=inFlight.get(key);
   if(!task){
    if(!checkRateLimit('call-pdf',5,60000).allowed)return Response.json({error:'Try again in one minute.'},{status:429});
    task=(async()=>{
     const {extractPdfText}=await import('@/lib/pdf-text-extractor');
     const read=(url:string)=>extractPdfText(url,{maxBytes:10000000,timeoutMs:10000,parseTimeoutMs:16000}).catch(()=>null);
     let pdf=await read(d.url);
     if(!pdf?.text&&d.url.startsWith('https://www.bseindia.com/xml-data/corpfiling/Attach'))pdf=await read(d.url.includes('/AttachHis/')?d.url.replace('/AttachHis/','/AttachLive/'):d.url.replace('/AttachLive/','/AttachHis/'));
     if(!pdf?.text||pdf.source==='FAILED')throw Error();
     const saved={scan:scanCall(pdf.text),voice:readVoice(pdf.text),lines:transcriptLines(pdf.text)};
     await kvSet(key,saved,90*86400);
     return saved;
    })().finally(()=>inFlight.delete(key));
    inFlight.set(key,task);
   }
   result=await task;
  }
  cache.delete(m);
  return Response.json({ok:true,speakers:!!(result.voice?.management||result.voice?.analysts),lines:result.lines.length});
 }catch{return Response.json({error:'Could not read the PDF. Retry or open the source directly.'},{status:503})}
}

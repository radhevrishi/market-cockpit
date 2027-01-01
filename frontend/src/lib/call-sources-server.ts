import {excludeForwarded,coverIndexKey,type CoverIndex} from './call-cover-index';
import {kvGet} from './kv';
import {filingPdf} from './call-evidence';
import {DOCS_INDEX_KEY} from './guidance-docs-store';
import type {GuidanceDocIndex} from './guidance-docs-types';
import {CONCALL_FEED_KEY,CONCALL_FEED_LASTGOOD_KEY} from './concall-feed';
import {callIssuer,archiveSymbols,validDay,archivedCall,manifestCall,distinctCalls,pdfAliases,type CallSource} from './call-discovery';
import {verifiedCallSources,verifiedEvidence,isCallNotice,verifiedDay} from './verified-call-sources';
import {usefulScan,type Recovered} from './call-retained';
import type {BookMarket} from './results-book';
import {yieldToServer} from './screener/yield';
import {ledgers} from './call-ledger-reader';
import type {Commitment} from './call-review';

type CallBook={market:BookMarket;rows:{t:string}[]};
const issuer=(m:BookMarket,t:string)=>callIssuer(m,t);
type Filing={symbol:string;day:string;url:string;title:string;detail:string};
type FeedRow={symbol:string;subject:string;detail?:string;company_name?:string;filing_datetime:string;attachment_urls:string[]};
// Cache only public exchange pointers, never results, account data or raw feed blobs.
let feedCache:{until:number;task:Promise<CallSource[]>}|undefined;
function feedCalls(today:string){
 if(feedCache&&Date.now()<feedCache.until)return feedCache.task;
 const task=(async()=>{
  const keys=['corp-filings:v1:latest',CONCALL_FEED_KEY(30),CONCALL_FEED_LASTGOOD_KEY];
  const found:CallSource[]=[];
  for(const key of keys){
   const f=await kvGet<{filings:FeedRow[]}>(key).catch(()=>null);
   if(!Array.isArray(f?.filings))continue;
   for(let i=0;i<f.filings.length;i++){
    if(i&&i%1000===0)await yieldToServer();
    const x=f.filings[i];
    if(!x?.symbol||!Array.isArray(x.attachment_urls)||!/transcript/i.test(x.subject+' '+x.detail))continue;
    for(const url of x.attachment_urls){
     const d=archivedCall('IN',{ticker:x.symbol,title:x.subject,detail:x.detail,company:x.company_name,
       date:x.filing_datetime,url},today);
     if(d){found.push(d);break;}
    }
   }
   if(key===CONCALL_FEED_KEY(30)&&f.filings.length)break;
  }
  return distinctCalls('IN',found);
 })();
 feedCache={until:Date.now()+5*60000,task};
 task.catch(()=>{if(feedCache?.task===task)feedCache=undefined;});
 return task;
}

async function exchangeCalls(book:CallBook,today:string,warning:Set<string>){
 if(book.market!=='IN')return [];
 const wanted=new Set(book.rows.map(r=>issuer('IN',r.t)));
 const entries:CallSource[]=[];
 const feed=feedCalls(today).catch(()=>{warning.add('Cached exchange feed unavailable.');return []});
 try{
  const {dbQuery}=await import('@/lib/db');
  const files=await dbQuery<Filing>(`
   SELECT symbol,to_char(d,'YYYY-MM-DD') AS day,url,title,text AS detail FROM filing_archive
   WHERE market='IN' AND d BETWEEN current_date-480 AND current_date AND symbol=ANY($1::text[])
   AND url IS NOT NULL AND concat_ws(' ',title,text) ~* 'transcript'
   ORDER BY d DESC,id LIMIT 12000`,[archiveSymbols('IN',book.rows.map(r=>r.t))]);
  if(files.length===12000)warning.add('Exchange archive reached its disclosure limit. Earlier calls may be missing.');
  let start=performance.now();
  for(const f of files){
   if(performance.now()-start>10){await yieldToServer();start=performance.now()}
   const d=archivedCall('IN',{ticker:f.symbol,date:f.day,url:f.url,title:f.title,detail:f.detail},today);
   if(d)entries.push(d);
  }
 }catch{warning.add('Exchange archive unavailable. Retry for additional transcripts.');}
 for(const row of verifiedCallSources){
  if(!wanted.has(issuer('IN',row.ticker)))continue;
  const d=manifestCall(row,today);
  if(d)entries.push(d);
 }
 return [...entries,...await feed].filter(d=>wanted.has(callIssuer('IN',d.ticker)));
}

export async function measured<T>(name:string,task:Promise<T>,timing?:string[]){
 const start=performance.now();
 try{return await task}finally{timing?.push(name+';dur='+Math.round(performance.now()-start))}
}
export async function sources(book:CallBook,warning:Set<string>,records?:Map<string,Commitment[]>,timing?:string[],background=false){
 const market=book.market,today=new Date().toISOString().slice(0,10);
 const wanted=new Set(book.rows.map(r=>issuer(market,r.t)));
 const [index,history,files,covers]=await Promise.all([
  measured('index',kvGet<GuidanceDocIndex>(DOCS_INDEX_KEY).catch(()=>null),timing),
  background?[]:measured('ledgers',ledgers(book,today,warning,records,{timing}),timing),
  measured('filings',exchangeCalls(book,today,warning),timing),
  market==='IN'?kvGet<CoverIndex>(coverIndexKey).catch(()=>{warning.add('Exchange timing index unavailable.');return null}):null
 ]);
 if(!Array.isArray(index?.rows))warning.add('Guidance index unavailable. Some documents may be missing.');
 // Suppress the same forwarded disclosure in the archive and ledger too.
 const rows=Array.isArray(index?.rows)?index.rows:[];
 const forwarded=new Set(rows.filter(d=>d?.market===market&&d.forwarded&&typeof d.url==='string').map(d=>filingPdf(d.url)||d.url));
 const entries=rows.filter(d=>d?.market===market&&
   wanted.has(callIssuer(market,d.ticker))&&typeof d.docId==='string'&&typeof d.filedAt==='string'&&
   validDay(d.filedAt.slice(0,10))&&Date.parse(d.filedAt)<=Date.now()&&/^https?:\/\//i.test(d.url))
   .map(d=>({ticker:d.ticker,docId:d.docId,kind:String(d.kind),filedAt:d.filedAt,timing:d.timing,url:filingPdf(d.url)||d.url}));
 const blocked=(url:string)=>pdfAliases(url).some(u=>isCallNotice(u)||forwarded.has(u));
 const raw=[...entries,...history,...files];
 const all=market==='IN'?excludeForwarded(raw,covers,forwarded).filter(d=>!blocked(d.url)):raw;
 // A cached ledger can outlive a correction to the original disclosure.
 // Suppress its target records as well as the document and its score.
 if(market==='IN'&&records)for(const [ticker,items] of records){
  const valid=items.filter(i=>!blocked(filingPdf(i.url)||i.url));
  if(valid.length!==items.length)records.set(ticker,valid);
 }
 // A record keyed by the call date can otherwise displace the dated exchange PDF.
 return distinctCalls(market,market==='IN'?all.filter(d=>{
  const published=verifiedDay(callIssuer(market,d.ticker),d.url);
  return !published||d.kind!=='TRANSCRIPT'||published===d.filedAt.slice(0,10);
 }):all);
}

export function publicEvidence(m:BookMarket,d:CallSource):Recovered|undefined{
 if(m==='IN'&&d.kind==='TRANSCRIPT')for(const url of pdfAliases(d.url)){
  const item=verifiedEvidence(callIssuer(m,d.ticker),d.filedAt.slice(0,10),url);
  if(usefulScan(item?.scan))return item;
 }
 return undefined;
}

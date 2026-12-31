import type {BookMarket} from './results-book';
import type {CompanyLedger} from './thesis/evidence-ledger';
import type {Commitment} from './call-review';
import {deriveGuidanceLedger} from './thesis/guidance-ledger';
import {callIssuer,activeLedger,ledgerCalls,validDay,pdfAliases,type CallSource} from './call-discovery';
import {filingPdf} from './call-evidence';
import {isCallNotice} from './verified-call-sources';
import {symbolKey} from './transformation-rank';
import {yieldToServer} from './screener/yield';
import {kvBackend,kvMGet,kvExistsMany} from './kv';
import {openLedgerCache} from './call-ledger-cache';

type CallBook={market:BookMarket;rows:readonly {t:string}[]};
const ledgerKey=(t:string)=>'evidence:ledger:v1:'+t;

function commitments(ledger:CompanyLedger,market:BookMarket,today:string,calls:CallSource[]){
 const items:Commitment[]=[];
 for(const entry of deriveGuidanceLedger(activeLedger(ledger))){
  for(const step of entry.history){
   const day=step.source.publication_date?.slice(0,10),url=step.source.source_url;
   if(!day||!validDay(day)||day>today||!url||!step.value||!/^https?:\/\//i.test(url))continue;
   if(market==='IN'&&pdfAliases(filingPdf(url)||url).some(isCallNotice))continue;
   const month=calls.find(c=>c.filedAt.length===7&&pdfAliases(c.url).includes(filingPdf(url)||url));
   if(month)continue;
   items.push({day,text:entry.label+' · '+step.value.slice(0,190),url,
    quote:step.source.quote?.trim().slice(0,450)||undefined,period:entry.target_period||undefined});
  }
 }
 return items;
}

type ReaderOptions={
 background?:boolean;
 timing?:string[];
 open?:typeof openLedgerCache;
 read?:(keys:string[])=>Promise<(CompanyLedger|null)[]>;
};
export async function ledgers(book:CallBook,today:string,warning:Set<string>,records?:Map<string,Commitment[]>,opts:ReaderOptions={}){
 const entries:CallSource[]=[],market=book.market;
 const candidates=[...new Set(book.rows.flatMap(r=>[callIssuer(market,r.t),symbolKey(r.t)]).filter(Boolean))];
 const cache=await (opts.open??openLedgerCache)(candidates,market,today);
 if(!cache&&opts.background)return entries;
 const have=!cache&&candidates.length>1&&kvBackend()==='pg'?await kvExistsMany(candidates.map(ledgerKey)).catch(()=>null):null;
 const ids=cache?.ids??candidates.filter((_,i)=>!have||have[i]);
 const misses=ids.filter(id=>!cache?.hits.has(id));
 opts.timing?.push('ledgerHits;desc="'+(cache?.hits.size??0)+'"','ledgerReads;desc="'+misses.length+'"');
 const loaded=new Set<string>();
 const take=opts.background?12:32;
 const read=(i:number)=>{
  const keys=misses.slice(i,i+take).map(ledgerKey);
  return (opts.read?opts.read(keys):kvMGet<CompanyLedger>(keys)).catch(()=>{warning.add('Company filing history unavailable.');return []});
 };
 // Merge derived hits and fresh ledgers in original issuer order. Batching
 // only the misses prevents hundreds of empty queries after a refresh.
 let pending=misses.length?read(0):undefined;
 let batch:(CompanyLedger|null)[]=[],cursor=0,start=performance.now();
 for(const id of ids){
  const key=callIssuer(market,id);
  const existing=cache?.hits.get(id);
  let ledger:CompanyLedger|null= null;
  if(!existing){
   if(cursor%take===0){
    batch=await (pending??read(cursor));
    pending=!opts.background&&cursor+take<misses.length&&kvBackend()==='pg'?read(cursor+take):undefined;
    if(opts.background)await new Promise(r=>setTimeout(r,45));
    else await yieldToServer();
   }
   ledger=batch[cursor++%take]??null;
  }
  if(loaded.has(key))continue;
  if(performance.now()-start>10){await yieldToServer();start=performance.now()}
  if(existing){
   if(!opts.background){
    entries.push(...existing.calls);
    if(existing.items.length)records?.set(key,existing.items);
   }
   loaded.add(key);continue;
  }
  if(!ledger||ledger.market!==market||callIssuer(market,ledger.ticker)!==key)continue;
  try{
   const calls=ledgerCalls(market,key,ledger,today);
   loaded.add(key);
   if(!opts.background)entries.push(...calls);
   if(!records&&!opts.background)continue;
   const items=commitments(ledger,market,today,calls);
   if(items.length)records?.set(key,items);
   cache?.remember(id,{calls,items});
  }catch{warning.add('Some earlier company records were unreadable.')}
 }
 if(cache){
  if(opts.background)await cache.flush();
  else void cache.flush().catch(()=>{});
 }
 return entries;
}

// Run only after a completed India book job, well past initial boot. No
// external fetches, no grading and no durable copy of private account state.
let warming=false,nextWarm=0;
export function warmLedgerSummaries(book:CallBook){
 if(warming||book.market!=='IN'||Date.now()<nextWarm||kvBackend()!=='pg')return;
 warming=true;
 const now=new Date();
 nextWarm=Math.min(+now+6*3600000,Date.parse(now.toISOString().slice(0,10)) + 86400000);
 void ledgers(book,now.toISOString().slice(0,10),new Set(),undefined,{background:true})
  .catch(()=>{nextWarm=Date.now()+3600000}).finally(()=>{warming=false});
}

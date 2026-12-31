import type {BookMarket} from './results-book';
import type {CallSource} from './call-discovery';
import {createHash} from 'node:crypto';
import {callIssuer,validDay} from './call-discovery';
import {filingPdf} from './call-evidence';
import type {Commitment} from './call-review';

export type LedgerProjection={calls:CallSource[];items:Commitment[]};
type Stored={id:string;day:string;market:BookMarket;stamp:string;data:LedgerProjection};
type Metadata={k:string;stamp:string;value:string|null};
type Query=(sql:string,args:unknown[])=>Promise<Metadata[]>;
const ledger='evidence:ledger:v1:';
const maxBytes=48*1024;
// Bump on changes to ledger parsing, exchange notices, or projection fields.
// Read only row identifiers on the original (potentially large) TOASTed ledger.
// Every update, including expiry changes, produces a different tuple.
const stamp="src.tableoid::text||':'||src.xmin::text||':'||src.ctid::text";
const lookup=`SELECT src.k, ${stamp} AS stamp,
  CASE WHEN octet_length(p.v)<=$3 THEN p.v END AS value
  FROM kv_store src LEFT JOIN kv_store p ON p.k=$2::text||src.k AND p.exp>now()
  WHERE src.k=ANY($1::text[]) AND (src.exp IS NULL OR src.exp>now())`;
const save=`INSERT INTO kv_store(k,v,exp)
  SELECT $1::text||src.k, p.body, least(src.exp,now()+interval '24 hours')
  FROM unnest($2::text[],$3::text[],$4::text[]) p(k,stamp,body)
  JOIN kv_store src ON src.k=p.k AND (${stamp})=p.stamp
  WHERE src.exp IS NULL OR src.exp>now()
  ORDER BY src.k
  ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v,exp=EXCLUDED.exp`;

// Store only the public, exchange-sourced fields consumed by Call Review.
// Never persist the source ledger, owner state, signed links or user notes.
function publicLink(url:string,market:BookMarket){
 if(typeof url!=='string'||!filingPdf(url))return false;
 const u=new URL(url);
 return (!u.search||/^\?Pname=[a-f0-9-]+\.pdf$/i.test(u.search))&&!u.hash&&
   (market==='US')===(u.hostname==='www.sec.gov');
}
const optional=(v:unknown)=>v==null||typeof v==='string';
function project(raw:LedgerProjection,id:string,market:BookMarket,today:string):LedgerProjection|null{
 if(!Array.isArray(raw?.calls)||!Array.isArray(raw?.items))return null;
 const calls:CallSource[]=[],items:Commitment[]=[];
 for(const d of raw.calls){
  if(!d||d.kind!=='TRANSCRIPT'||typeof d.ticker!=='string'||d.ticker!==callIssuer(market,id)||
     typeof d.filedAt!=='string'||typeof d.docId!=='string'||!publicLink(d.url,market)||!optional(d.label)||
     d.excerpts!==undefined&&(!Array.isArray(d.excerpts)||d.excerpts.length>8||d.excerpts.some(s=>typeof s!=='string'||s.length>450)))return null;
  const date=d.filedAt.length===7?d.filedAt+'-01':d.filedAt;
  if(!validDay(date)||date>today||d.docId!=='archive:'+d.ticker+':'+createHash('sha256').update(d.url).digest('hex'))return null;
  const {ticker,docId,kind,filedAt,url,label,excerpts}=d;
  calls.push({ticker,docId,kind,filedAt,url,label,excerpts});
 }
 for(const i of raw.items){
  if(!i||!publicLink(i.url,market)||typeof i.text!=='string'||typeof i.day!=='string'||!validDay(i.day)||i.day>today||!optional(i.quote)||!optional(i.period)||i.status!==undefined)return null;
  const {day,text,url,quote,period}=i;
  items.push({day,text,url,quote,period});
 }
 return {calls,items};
}

// Both dbQuery and kv-pg select DATABASE_URL, POSTGRES_URL, PG_URL in order.
// No additional pool or table. A migration or failed metadata read falls back
// to the canonical KV path. Missing cache records never mean missing evidence.
export async function openLedgerCache(ids:string[],market:BookMarket,today:string,query?:Query){
 if(ids.length<2||ids.length>12000)return null;
 try{
  if(!query){
   const kv=await import('./kv');
   if(kv.kvBackend()!=='pg'||await kv.kvMigrating())return null;
   query=(await import('./db')).dbQuery;
  }
  const db=query;
  const prefix='calls:public:v1:'+market+':';
  const hits=new Map<string,LedgerProjection>(),versions=new Map<string,string>();
  const writes=new Map<string,string>();
  const unique=[...new Set(ids)];
  let size=0,readSize=0;
  for(let i=0;i<unique.length;i+=256){
   const rows=await db(lookup,[unique.slice(i,i+256).map(id=>ledger+id),prefix,maxBytes]);
   for(const row of rows){
    const id=row.k.slice(ledger.length);
    versions.set(id,row.stamp);
    if(!row.value||readSize>=32*1024*1024)continue;
    readSize+=Buffer.byteLength(row.value);
    try{
     const cached=JSON.parse(row.value) as Stored;
     if(cached.id!==id||cached.market!==market||cached.day!==today||cached.stamp!==row.stamp)continue;
     const data=project(cached.data,id,market,today);
     if(data)hits.set(id,data);
    }catch{ /* corrupt entry: derive again from source */ }
   }
  }
  function remember(id:string,raw:LedgerProjection){
   const version=versions.get(id);
   if(!version||hits.has(id)||writes.has(id)||size>=16*1024*1024)return;
   try{
    const data=project(raw,id,market,today);
    if(!data)return;
    const body=JSON.stringify({id,market,day:today,stamp:version,data});
    const bytes=Buffer.byteLength(body);
    if(bytes>maxBytes)return;
    writes.set(id,body);size+=bytes;
   }catch{ /* cache only complete, well-formed projections */ }
  }
  async function flush(){
   const pending=[...writes].sort(([a],[b])=>a<b?-1:a>b?1:0);
   writes.clear();
   for(let i=0;i<pending.length;i+=64){
    const part=pending.slice(i,i+64);
    try{
     await db(save,[prefix,part.map(([id])=>ledger+id),part.map(([id])=>versions.get(id)),part.map(([,body])=>body)]);
    }catch{break} // Never make the ranking depend on a cache write.
   }
  }
  return {ids:unique.filter(id=>versions.has(id)),hits,remember,flush};
 }catch{return null}
}

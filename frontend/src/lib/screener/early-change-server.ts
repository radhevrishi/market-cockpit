import {addDays,marketDate} from '../exchange-calendar';
import {archiveDate,archiveUrl} from '../research-archive';
import {coNorm,namesOtherCompany} from '../filing-leak';
import {filingPdf} from '../call-evidence';
import {EARLY_SPECIAL_KEY,type earlySpecialFeed} from '../special-feed-projection';
import {recoverOrderProof,type DocumentReader} from './early-order-proof';
import {kvGet,kvMGet} from '../kv';
import {dbQuery} from '../db';
import {getSnapshot,type SnapshotData} from './snapshot-cache';
import {earlyChange,rankEarly,EARLY_LIMITS,type EarlyCompany,type EarlyEvent,type EarlyRow} from './early-change';
import {annualContext,attachReview,research,type EarlyFund,type Accounts} from './early-research';
import {linkedCodes,listingIndex,recoveredNotices,signedCopy,type ListingIndex} from './early-history';
import {yieldToServer} from './yield';

export interface EarlySource {
  name:string; count:number; first:string|null; last:string|null; available:boolean; truncated:boolean;
}
export interface EarlyScan {
  market:'IN'; asOf:string; from:string; builtAt:string; snapshotAt:string; capBasis:string; rows:(EarlyRow&{exchange:'BSE'|'NSE'})[];
  coverage:{linked?:number;linkedDocs?:number;mappingDay?:string;recovered:number;universe:number;eligible:number;companies:number;events:number;missingCap:number;overCap:number;
    stale:number;conflicts:number;sources:EarlySource[];
    bse:{available:boolean;observed:number;eligible:number;missingCap:number;stale:number;overCap:number;conflicts:number;unmatchedCodes:number}};
  notes:string[];
}

export type ArchivedChange={issuer?:string;ticker:string|null;day:string|null;title:string;text?:string|null;url:string|null;official:boolean;kind?:string};
type SourceBatch={items:ArchivedChange[];truncated?:boolean};
type Reader=(names:string[],from:string,to:string,at:number)=>Promise<SourceBatch>;
const limits=EARLY_LIMITS;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const text=(x:unknown)=>typeof x==='string'?x.replace(/\s+/g,' ').trim().slice(0,700):'';
function symbol(t:unknown){
  const value=typeof t==='string'?t.trim().toUpperCase():'';
  return /^[A-Z0-9.&_-]{1,24}$/.test(value)?value:'';
}

type BseObservation={advCr?:number|null;t:string;n:string|null;day:string|null;mc:number|null};
async function readBse(){
  return dbQuery<BseObservation>(`
    SELECT coalesce(payload#>>'{acc,bseCode}',ticker) AS t, payload#>>'{acc,n}' AS n,
           payload#>>'{acc,mcAt}' AS day, payload#>'{acc,mc}' AS mc
    FROM screener_store WHERE market='IN' AND kind='acc'
    AND coalesce(payload#>>'{acc,bseCode}',ticker) ~ '^[0-9]{6}$'
    ORDER BY ticker LIMIT 600`);
}
const numericCode=(t:string)=>/^\d{6}$/.test(t);
// The India build derives mc from reported crore shares and this row's
// completed close. A later build timestamp is not a substitute for pxAt.
function eligible(snapshot:SnapshotData,asOf:string,extra:BseObservation[]|null){
  const bse={available:!!extra,observed:extra?.length??0,eligible:0,missingCap:0,stale:0,overCap:0,conflicts:0,unmatchedCodes:0};
  const counts={bse,universe:snapshot.rows.length+bse.observed,missingCap:0,overCap:0,stale:0,conflicts:0};
  const companies=new Map<string,EarlyCompany>();
  const seen=new Set<string>(),duplicates=new Set<string>();
  for(const s of snapshot.rows){
    const t=symbol(s.t);
    if(seen.has(t))duplicates.add(t);
    seen.add(t);
  }
  const oldest=addDays(asOf,-limits.maxSizeAge);
  for(const s of snapshot.rows){
    const t=symbol(s.t);
    if(!t||numericCode(t)||duplicates.has(t)||s.pxConflict||s.exch?.length&&!s.exch.includes('NSE')){counts.conflicts++;continue;}
    if(!finite(s.mc)||s.mc<=0){counts.missingCap++;continue;}
    if(s.mc>limits.maxMcCr){counts.overCap++;continue;}
    const mcAt=archiveDate(s.pxAt);
    if(!mcAt||mcAt>asOf||mcAt<oldest){counts.stale++;continue;}
    companies.set(t,{t,n:s.n||t,sec:s.sec,mc:s.mc,mcAt,exchange:'NSE',advCr:s['adv$'],de:s.de,plg:s.plg,fsc:s.fsc,events:[]});
  }
  const names=new Set(snapshot.rows.map(s=>coNorm(s.n))),repeatedNames=new Set<string>();
  const codes=new Set<string>(),repeated=new Set<string>();
  for(const s of extra??[]){
    if(codes.has(s.t))repeated.add(s.t);
    codes.add(s.t);
    const name=coNorm(s.n??'');
    if(names.has(name))repeatedNames.add(name);
    names.add(name);
  }
  for(const s of extra??[]){
    const name=coNorm(s.n??'');
    if(!finite(s.mc)||s.mc<=0){bse.missingCap++;continue;}
    if(!numericCode(s.t)||!name||repeatedNames.has(name)||repeated.has(s.t)){bse.conflicts++;continue;}
    if(s.mc>limits.maxMcCr){bse.overCap++;continue;}
    const mcAt=archiveDate(s.day);
    if(!mcAt||mcAt>asOf||mcAt<oldest){bse.stale++;continue;}
    companies.set(s.t,{t:s.t,n:s.n!,exchange:'BSE',mc:s.mc,mcAt,advCr:s.advCr,events:[]});
    bse.eligible++;
  }
  for(const field of ['stale','overCap','missingCap','conflicts'] as const)counts[field]+=bse[field];
  return {companies,counts,codes};
}

function dateOf(stamp:unknown,at:number){
  if(typeof stamp!=='string'||!archiveDate(stamp))return null;
  if(stamp.length===10)return stamp;
  if(!/(?:Z|[+-]\d\d:\d\d)$/i.test(stamp))return null;
  const ms=Date.parse(stamp);
  return finite(ms)&&ms<=at?marketDate('IN',new Date(ms)):null;
}
function exchangeLink(input:unknown){
  if(typeof input!=='string')return null;
  const link=filingPdf(input);
  return link&&!link.startsWith('https://www.sec.gov/')?link:null;
}

export function recentFilings(raw:unknown):SourceBatch{
  const list=(raw as {filings?:unknown})?.filings;
  if(!Array.isArray(list))throw Error('Missing latest filings');
  const items:ArchivedChange[]=[];
  for(const r of list.slice(0,2000)){
    if(!r||!['NSE','BSE'].includes(r.exchange)||!Array.isArray(r.attachment_urls))continue;
    const url=r.attachment_urls.map(exchangeLink).find(Boolean)??exchangeLink(r.source_url);
    if(!url||(r.exchange==='BSE')!==(new URL(url).hostname==='www.bseindia.com')||
      (r.exchange==='BSE')!==numericCode(symbol(r.symbol)))continue;
    items.push({issuer:text(r.company_name),ticker:r.symbol,day:r.filing_datetime,title:text(r.subject),text:text(r.detail),url,official:true});
  }
  return {items,truncated:list.length>2000};
}

// Bounded, read-only bulk queries. No AI, per-symbol API fan-out or document
// downloads on open. The scheduled filing archive contains the exchange's
// own first 300 characters. Its generated category is not a management quote.
function archive(sql:string,limit:number):Reader{
  return async(names,from,to)=>{
    const rows=await dbQuery<ArchivedChange>(sql,[names,from,to,limit+1]);
    return {items:rows.slice(0,limit),truncated:rows.length>limit};
  };
}
const feeds:Record<string,Reader>={
  'NSE filings':archive(`
    SELECT symbol AS ticker,d::text AS day,kind,title,text,url,true AS official
    FROM filing_archive
    WHERE market='IN' AND symbol=ANY($1::text[]) AND d BETWEEN $2::date AND $3::date AND at<=now()
      AND id NOT LIKE 'BSE:%' AND url IS NOT NULL AND importance>=1 AND text IS NOT NULL AND kind<>'MEETING'
      AND (kind<>'INSIDER' OR text ~* 'control|open offer|board reconstitut|preferential|warrant|new promoter')
    ORDER BY d DESC,id LIMIT $4`,24000),
  'BSE archive':archive(`
    SELECT symbol AS ticker,d::text AS day,kind,title,text,url,true AS official
    FROM filing_archive WHERE market='IN' AND symbol=ANY($1::text[]) AND d BETWEEN $2::date AND $3::date
      AND id LIKE 'BSE:%' AND at<=now() AND url IS NOT NULL ORDER BY d DESC,id LIMIT $4`,12000),
  'NSE and BSE updates':async()=>recentFilings(await kvGet('corp-filings:v1:latest')),
  'Business Change':archive(`
    SELECT ticker,event_date::text AS day,data->>'kind' AS kind,data->>'headline' AS title,
           data->>'quote' AS text,data->>'sourceUrl' AS url,true AS official
    FROM transformational_event WHERE market='IN' AND ticker=ANY($1::text[])
      AND session_date BETWEEN $2::date AND $3::date AND event_date BETWEEN $2::date AND $3::date
      AND data->>'evidence'='official' AND coalesce(data->>'needsCheck','')=''
      AND data->>'sourceUrl' IS NOT NULL AND data->>'quote' IS NOT NULL
    ORDER BY event_date DESC,id LIMIT $4`,5000),
  'Guidance filings':archive(`
    SELECT ticker,source_date::text AS day,event_type AS kind,headline AS title,evidence AS text,
           source_url AS url,true AS official FROM intel_event
    WHERE market IN ('IN','INDIA') AND ticker=ANY($1::text[]) AND status='CARD'
      AND event_date BETWEEN $2::date AND $3::date AND source_date=event_date
      AND verification='VERIFIED' AND source_url IS NOT NULL AND evidence IS NOT NULL
    ORDER BY event_date DESC,id LIMIT $4`,3000),
  'Special Situations':async(_names,_from,_to,at)=>{
    const data=await kvGet<ReturnType<typeof earlySpecialFeed>>(EARLY_SPECIAL_KEY);
    if(!data||!Array.isArray(data.items)||!finite(data.at)||data.at>at||at-data.at>86400000)throw Error('No current gated feed');
    return data;
  },
};

// No ticker-by-ticker vendor requests. Only load annual tables for names
// which produced a candidate, at most once per scan. Use the same keys as
// the earnings book and reject ambiguous listings.
async function readFunds(tickers:string[]){
  return dbQuery<EarlyFund>(`
    SELECT split_part(upper(ticker), ':', 1) AS t, payload->>'basis' AS basis,
      to_char(updated_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS observed,
      payload#>'{raw,T,a}' AS annual, payload#>'{raw,T,cf}' AS cash
    FROM screener_store WHERE market='IN' AND kind='fund'
      AND split_part(upper(ticker), ':', 1)=ANY($1::text[]) LIMIT 601`,[tickers]);
}

export async function scanEarly(snapshot:SnapshotData,now:Date,readers:Record<string,Reader>=feeds,extra:BseObservation[]|null=[],readDocs?:DocumentReader,accountsReader?:typeof readFunds,index?:ListingIndex):Promise<EarlyScan>{
  const at=now.getTime(),asOf=marketDate('IN',now),from=addDays(asOf,-limits.days+1);
  const built=Date.parse(snapshot.builtAt);
  if(snapshot.market!=='IN'||!snapshot.rows.length||!finite(built)||built>at)throw Error('No India snapshot');
  const {companies,counts,codes}=eligible(snapshot,asOf,extra);
  const aliases=index?linkedCodes(index,asOf):new Map<string,string>();
  const linked=new Set<string>(),linkedDocs=new Set<string>();
  for(const [code,t] of aliases){
    // A cross-listed issuer keeps its one NSE observation. Never bypass
    // eligibility by re-entering it through an extra numeric account.
    if(companies.delete(code))counts.bse.eligible--;
    if(companies.has(t))linked.add(code);
  }
  const unmatched=new Set<string>();
  const names=[...companies.keys()];
  if(!names.length&&!counts.overCap)throw Error('No usable India market caps');
  const documents=new Map<string,Map<string,EarlyEvent[]>>();
  const sources:EarlySource[]=[],notes:string[]=[];
  if(index&&!linked.size)notes.push('Cross-listing evidence unavailable or expired. Numeric filings cannot be joined.');
  if(!extra)notes.push('Additional BSE accounts unavailable.');
  // Read sequentially so only one large batch is live at a time.
  for(const [name,read] of Object.entries(readers)){
    const info:EarlySource={name,count:0,first:null,last:null,available:false,truncated:false};
    sources.push(info);
    const keys=name==='BSE archive'?[...codes,...linked]:linked.size?[...names,...linked]:names;
    const batch=await read(keys,from,asOf,at).catch(()=>null);
    if(!batch){notes.push(name+' unavailable.');continue;}
    info.available=true;
    info.truncated=!!batch.truncated;
    if(info.truncated)notes.push(name+' reached its read limit. Older items may be missing.');
    for(let i=0;i<batch.items.length;i++){
      if(i&&i%200===0)await yieldToServer();
      const f=batch.items[i],original=symbol(f?.ticker),t=aliases.get(original)??original,company=companies.get(t);
      if(!company&&!numericCode(original))continue;
      const date=dateOf(f.day,at);
      if(!date||date<from||date>asOf)continue;
      const filing=exchangeLink(f.url);
      const copy=company&&f.official?signedCopy(original,company.n,date,f.url):undefined;
      if(numericCode(original)){
        if(!copy&&(!filing||!f.official||!/^https:\/\/www\.bseindia\.com\/xml-data\/corpfiling\/Attach(?:Live|His)\//i.test(filing)))continue;
        if(!codes.has(original)&&!aliases.has(original))unmatched.add(original);
        if(company&&f.issuer&&!numericCode(f.issuer)&&coNorm(f.issuer)!==coNorm(company.n))continue;
      }
      if(!company)continue;
      const detail=text(copy?.text??f.text),title=text(copy?.title??f.title);
      if((!detail&&!title)||namesOtherCompany(detail,company.n,t)||namesOtherCompany(title,company.n,t))continue;
      const url=copy?.url??filing??archiveUrl(f.url);
      if(!url||url.length>2048)continue;
      // The generated archive title can say 'Order' even for letters of
      // intent. Never promote that by itself to a completed business event.
      if(name==='NSE filings'&&!detail)continue;
      const entry:EarlyEvent={date,title:title||detail,text:detail||null,url,primary:f.official&&!!(copy||filing),
        source:copy?'BSE · signed issuer copy via StockScans':original!==t?'BSE · '+original:name,kind:f.kind};
      attachReview(t,entry,asOf);
      if(!documents.has(t))documents.set(t,new Map());
      const byDocument=documents.get(t)!;
      const key=filing?new URL(filing).pathname.toLowerCase().replace('/attachlive/','/attachhis/'):url;
      if(original!==t)linkedDocs.add(original+'|'+key);
      // One board meeting PDF can support separate exchange notices for a
      // resignation, appointment and fundraise. Preserve each same-day line.
      // Prefer the exact reviewed issuer, exchange attachment and filing
      // date over a misdated mirror. Otherwise retain the first publication.
      const existing=byDocument.get(key);
      if(!existing)byDocument.set(key,[entry]);
      else if(date!==existing[0].date){
        const reviewed=existing.some(e=>!!e.review);
        const prefer=reviewed===!!entry.review ? date<existing[0].date : !!entry.review;
        if(prefer)byDocument.set(key,[entry]);
      }else{
        const same=existing.findIndex(e=>(e.text||e.title)===(entry.text||entry.title));
        if(same<0)existing.push(entry);
        else if(entry.primary&&!existing[same].primary)existing[same]=entry;
      }
      info.count++;
      if(!info.first||date<info.first)info.first=date;
      if(!info.last||date>info.last)info.last=date;
    }
  }
  if(!sources.some(x=>x.available))throw Error('No available archives');
  let events=0;
  for(const [t,docs] of documents){
    const c=companies.get(t)!;
    c.includeSmallOrders=!!accountsReader;
    c.events=[...docs.values()].flat().sort((a,b)=>(b.text||b.title).length-(a.text||a.title).length);
    events+=docs.size;
  }
  if(at-built>72*3600000)notes.push('The India snapshot is more than three days old. Check the market cap dates.');
  if(!events)notes.push('No dated, linked evidence for eligible companies was available in this window.');
  counts.bse.unmatchedCodes=unmatched.size;
  // Classify in short slices. Each complete issuer is processed just once
  // so a later cancellation can invalidate an earlier announcement.
  const rows:EarlyScan['rows']=[];
  const observed=[...documents.keys()].map(t=>companies.get(t)!);
  let recovered=0;
  if(readDocs)try{recovered=await recoverOrderProof(observed,readDocs);}
  catch{notes.push('Cached order documents unavailable. Retained filing descriptions only.');}
  for(let i=0;i<observed.length;){
    const start=i;
    let size=0;
    while(i<observed.length&&size<200)size+=observed[i++].events.length;
    for(const row of earlyChange(observed.slice(start,i),asOf)){
      rows.push({...row,exchange:numericCode(row.t)?'BSE':'NSE'});
    }
    await yieldToServer();
  }
  const metrics=new Map(snapshot.rows.map(s=>[s.t,s]));
  const funds=new Map<string,Accounts|undefined>();
  if(accountsReader&&rows.length){
    const tickers=rows.filter(r=>r.exchange==='NSE').map(r=>r.t).sort();
    if(tickers.length>600)notes.push('Over 600 candidates. Some annual accounts were skipped.');
    try{
      const data=tickers.length?await accountsReader(tickers.slice(0,600)):[];
      if(data.length>600)throw Error('Ambiguous annual accounts');
      for(const f of data)funds.set(f.t,funds.has(f.t)?undefined:annualContext(f,asOf));
    }catch{funds.clear();notes.push('Annual accounts unavailable. Check order size and cash conversion.');}
  }
  for(const [i,row] of rows.entries()){
    const c=companies.get(row.t)!,a=funds.get(row.t);
    // Re-evaluate only issuers for which a sales denominator can change
    // order selection. All cancellations and earlier awards remain in play.
    if(a&&row.evidence.some(e=>e.kind==='order')){
      const [updated]=earlyChange([{...c,salesCr:a.sales}],asOf);
      if(updated)rows[i]={...updated,exchange:row.exchange};
    }
    research(rows[i],c,metrics.get(row.t),a,asOf);
  }
  rows.sort(rankEarly);
  return {market:'IN',asOf,from,builtAt:now.toISOString(),snapshotAt:snapshot.builtAt,rows,notes,
    capBasis:'NSE close × reported shares. BSE-only uses stored Screener.in market cap on its observation date. Both in ₹ crore.',
    coverage:{...counts,...(index?{linked:linked.size,linkedDocs:linkedDocs.size,mappingDay:index.day}:{}),recovered,eligible:names.length,companies:documents.size,events,sources}};
}

let recent:{until:number;result:EarlyScan}|undefined;
let pending:{key:string;task:Promise<EarlyScan>}|undefined;
export async function readEarlyChange(){
  const snap=await getSnapshot('IN');
  if(!snap)throw Error('India snapshot unavailable');
  const now=new Date(),date=marketDate('IN',now),key=snap.builtAt+'|'+date;
  if(recent&&recent.until>now.getTime()&&recent.result.snapshotAt===snap.builtAt&&recent.result.asOf===date)return recent.result;
  if(pending?.key===key)return pending.task;
  const task=Promise.all([readBse().catch(()=>null),listingIndex(date)]).then(([extra,index])=>
    scanEarly(snap,now,{...feeds,'NSE dated recovery':async(names,from,to)=>recoveredNotices(names,from,to,index)},extra,kvMGet,readFunds,index));
  pending={key,task};
  try{
    const result=await task;
    if(pending?.task===task)recent={result,until:Date.now()+(result.coverage.sources.every(s=>!s.count)?60000:300000)};
    return result;
  }finally{if(pending?.task===task)pending=undefined;}
}

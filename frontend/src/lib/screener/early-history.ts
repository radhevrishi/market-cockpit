// Server-only. The one-time exchange recovery is bounded by the same
// rolling dates and issuer checks as the continuously collected archive.
import {coNorm} from '../filing-leak';
import copies from '../../data/early-history/signed-copies.json';
import seed from '../../data/early-history/cross-listings.json';
import dated from '../../data/early-history/exchange-recovery.json';
import type {ArchivedChange} from './early-change-server';

export type ListingIndex={day:string;isins:Record<string,string>;codes:Record<string,string>};
const validIsin=(s:string)=>/^IN[A-Z0-9]{10}$/.test(s);
const validCode=(s:string)=>/^\d{6}$/.test(s);
const seedDay='2027-01-02';
const seedIndex={day:seedDay,isins:Object.fromEntries(seed.map(([t,i])=>[t,i])),codes:Object.fromEntries(seed.filter(r=>!!r[2]).map(([,i,c])=>[i,c]))};

export function linkedCodes(index:ListingIndex,asOf:string){
  const out=new Map<string,string>();
  const age=Date.parse(asOf)-Date.parse(index.day);
  if(!Number.isFinite(age)||age<0||age>30*86400000)return out;
  const seen=new Set<string>(),conflicts=new Set<string>();
  for(const [t,i] of Object.entries(index.isins)){
    const code=index.codes[i];
    if(!validIsin(i)||!validCode(code)||!t||validCode(t))continue;
    if(seen.has(code))conflicts.add(code);
    seen.add(code);out.set(code,t);
  }
  for(const code of conflicts)out.delete(code);
  return out;
}

// An exact date, exchange code, name and document must all agree. Never
// accept supplied wording from a mirror, or trust a host name alone.
export function signedCopy(t:string,n:string,day:string,url:string|null){
  if(!url||!validCode(t)||!coNorm(n))return;
  return copies.find(r=>r.t===t&&r.date===day&&coNorm(r.company)===coNorm(n)&&r.digest&&
    r.url.split('#')[0]===url.split('#')[0]);
}

export function recoveredNotices(names:string[],from:string,to:string,index:ListingIndex) {
  const wanted=new Set(names),items:ArchivedChange[]=[];
  if(to<seedDay||from>'2027-01-01')return {items};
  for(const [t,isin,at,text,file,domain] of dated){
    const day=new Date(Date.parse(at)+19800000).toISOString().slice(0,10);
    if(day<from||day>to||!wanted.has(t)||index.isins[t]!==isin)continue;
    items.push({ticker:t,day:at,title:'NSE announcement',text,url:'https://nsearchives.nseindia.'+domain+'/corporate/'+file,official:true});
  }
  return {items};
}

export function uniqueScripCodes(raw:unknown) {
  if(!Array.isArray(raw))throw Error('Missing BSE instrument list');
  const codes:Record<string,string>={},conflicts=new Set<string>();
  for(const r of raw){
    if(r?.exchange!=='BSE'||r.segment!=='BSE_EQ'||!validCode(r.exchange_token)||!validIsin(r.isin)||r.instrument_key!=='BSE_EQ|'+r.isin)continue;
    if(codes[r.isin]&&codes[r.isin]!==r.exchange_token)conflicts.add(r.isin);
    codes[r.isin]=String(r.exchange_token);
  }
  for(const isin of conflicts)delete codes[isin];
  return codes;
}
const key='early-bse:isin:v1';
export async function listingIndex(asOf:string):Promise<ListingIndex>{
  const {dbQuery}=await import('../db');
  const rows=await dbQuery<{key:string;data:Record<string,string>;day:string}>(`
    SELECT key,data,to_char(fetched_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day
    FROM sec_frame_cache WHERE key IN ('nse-equity-isin',$1) AND fetched_at<=now()
      AND fetched_at>now()-interval '30 days'`,[key]).catch(()=>[]);
  const nse=rows.find(x=>x.key==='nse-equity-isin'),bse=rows.find(x=>x.key===key);
  const recentNse=nse?.data&&Object.keys(nse.data).length>1000&&nse.day<=asOf?nse:undefined;
  const recentBse=bse?.data&&Object.keys(bse.data).length>2000&&bse.day<=asOf?bse:undefined;
  const day=[recentNse?.day??seedDay,recentBse?.day??seedDay].sort()[0];
  return {day,isins:recentNse?.data??seedIndex.isins,codes:recentBse?.data??seedIndex.codes};
}

// Called by the existing archive worker, never from a browser request.
// A failed or partial refresh leaves the previous good index intact.
export async function refreshListingIndex(){
  const {kvGet,kvSet}=await import('../kv');
  const retry=key+':attempt';
  if(await kvGet(retry))return;
  const {dbQuery}=await import('../db');
  if((await dbQuery("SELECT 1 FROM sec_frame_cache WHERE key=$1 AND fetched_at>now()-interval '7 days'",[key])).length)return;
  await kvSet(retry,true,86400);
  const res=await fetch('https://assets.upstox.com/market-quote/instruments/exchange/BSE.json.gz',{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!res.ok||!res.body)throw Error('BSE instrument source unavailable');
  const chunks:Buffer[]=[];
  let size=0;
  const reader=res.body.getReader();
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if((size+=value.length)>3000000){await reader.cancel();throw Error('Oversize instrument file');}
    chunks.push(Buffer.from(value));
  }
  const {gunzipSync}=await import('node:zlib');
  const data=uniqueScripCodes(JSON.parse(gunzipSync(Buffer.concat(chunks),{maxOutputLength:24000000}).toString()));
  if(Object.keys(data).length<5000)throw Error('Incomplete instrument list');
  await dbQuery(`INSERT INTO sec_frame_cache (key,data) VALUES ($1,$2)
    ON CONFLICT (key) DO UPDATE SET data=EXCLUDED.data,fetched_at=now()`,[key,JSON.stringify(data)]);
}

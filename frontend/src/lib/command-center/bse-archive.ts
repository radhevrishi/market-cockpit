import {filingPdf} from '../call-evidence';
import {marketDate,addDays} from '../exchange-calendar';
import {classifyNse} from './event-feed';
import type {archiveRowsOf} from './filing-archive';

type Row=ReturnType<typeof archiveRowsOf>['rows'][number];
const clean=(v:unknown)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,700):'';

// Keep the exchange code in storage. Only the reader with a current,
// unique ISIN link can attach evidence to another trading venue.
export function bseArchiveRows(payload:unknown,now:Date){
  const out=new Map<string,Row>();
  const items=(payload as {filings?:unknown})?.filings;
  if(!Array.isArray(items))return [];
  const from=addDays(marketDate('IN',now),-364);
  for(const f of items.slice(0,2000)){
    if(f?.exchange!=='BSE'||!Array.isArray(f.attachment_urls))continue;
    const symbol=clean(f.symbol),stamp=clean(f.filing_datetime);
    if(!/^\d{6}$/.test(symbol)||!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(stamp))continue;
    const at=new Date(stamp);
    if(!(at<=now))continue;
    const day=marketDate('IN',at);
    if(day<from)continue;
    const url=f.attachment_urls.filter((x:unknown)=>typeof x==='string').map((x:string)=>filingPdf(x)).find((x:string|null)=>x&&/^https:\/\/www\.bseindia\.com\/xml-data\/corpfiling\/Attach(?:Live|His)\/[0-9a-f-]{36}\.pdf$/i.test(x));
    if(!url)continue;
    const title=clean(f.subject),detail=clean(f.detail)||title;
    if(!detail)continue;
    const c=classifyNse(title,detail);
    if(c.importance<1&&!/order|commission|fund|production|facility|operations|launched|control|default|warrant|acquisition|executive|allotment|insolvency|turnaround|capacity|pledge|rating|resign/i.test(detail))continue;
    const id='BSE:'+symbol+':'+url.split('/').pop().toLowerCase();
    const earlier=out.get(id);
    if(!earlier||earlier[3]>at.toISOString())out.set(id,[id,'IN',symbol,at.toISOString(),day,c.kind,c.importance||1,c.tone,title.slice(0,150),detail,url]);
  }
  return [...out.values()];
}

export async function persistBseUpdates(now:Date){
  const {kvGet}=await import('../kv');
  const {dbQuery}=await import('../db');
  const rows=bseArchiveRows(await kvGet('corp-filings:v1:latest'),now);
  let count=0;
  for(let i=0;i<rows.length;i+=100){
    const part=rows.slice(i,i+100);
    const vals=part.map((_,k)=>'('+Array.from({length:11},(_,j)=>'$'+(k*11+j+1)).join(',')+')');
    const saved=await dbQuery(`INSERT INTO filing_archive (id,market,symbol,at,d,kind,importance,tone,title,text,url)
      VALUES ${vals.join(',')} ON CONFLICT(id) DO NOTHING RETURNING id`,part.flat());
    count+=saved.length;
  }
  return count;
}

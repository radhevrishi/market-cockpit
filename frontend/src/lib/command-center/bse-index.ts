// Link metadata only. A vendor headline is never evidence of execution.
import {marketDate} from '../exchange-calendar';
import {filingPdf} from '../call-evidence';
import {parseAnnouncements} from '../ai-gainers/screener-company';

export interface BseRef {code:string;t:string;at:string;day:string;title:string;url:string}
export function bseRefUrl(raw:string) {
  const resolved=filingPdf(raw);
  if(!resolved)return null;
  const file=resolved.match(/^https:\/\/www\.bseindia\.com\/xml-data\/corpfiling\/Attach(?:His|Live)\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.pdf)(?:#page=\d+)?$/i);
  return file?'https://www.bseindia.com/stockinfo/AnnPdfOpen.aspx?Pname='+file[1].toLowerCase():null;
}
export function pageReferences(t:string,html:string,now:Date):BseRef[]{
  const code=html.match(/\bBSE:\s*(\d{6})\b/i)?.[1];
  if(!code||html.match(/\bNSE:\s*([A-Z0-9&._-]+)\s*</i)?.[1].toUpperCase()!==t)return [];
  const out=new Map<string,BseRef>();
  const block=html.indexOf('company-announcements-tab');
  if(block<0)return [];
  // Notices without a synopsis use a span around the same timestamp.
  const fragment=html.slice(block,block+40000).replace(/<span class="ink-600 smaller">(?=\s*<time)/g,'<div class="ink-600 smaller">');
  for(const a of parseAnnouncements(fragment,now).slice(0,8)){
    const url=bseRefUrl(a.url);
    if(!url||!a.dateIso||!/(Z|[+-]\d\d:\d\d)$/.test(a.dateIso))continue;
    const at=new Date(a.dateIso);
    if(!(at<=now)||now.getTime()-at.getTime()>=365*86400000)continue;
    const title=a.subject.trim().slice(0,185);
    if(title&&!out.has(url))out.set(url,{t,code,title,url,day:marketDate('IN',at),at:at.toISOString()});
  }
  return [...out.values()];
}

// Store the references under a separate symbol namespace and zero importance.
// The scan, alerts and ordinary NSE archive never consume these as filings.
export async function saveReferences(records:BseRef[]){
  if(!records.length)return;
  const {dbQuery}=await import('../db');
  for(let i=0;i<records.length;i+=200){
    const part=records.slice(i,i+200);
    const values=part.map((_,k)=>'('+Array.from({length:11},(_,j)=>'$'+(k*11+j+1)).join(',')+')');
    await dbQuery(`INSERT INTO filing_archive(id,market,symbol,at,d,kind,importance,tone,title,text,url)
      VALUES ${values.join(',')} ON CONFLICT(id) DO NOTHING`,part.flatMap(r=>[
        'BREF:'+r.code+':'+r.url.split('=').pop(),'IN','BREF:'+r.code,r.at,r.day,'REFERENCE',0,null,r.title,r.t,r.url
      ]));
  }
}

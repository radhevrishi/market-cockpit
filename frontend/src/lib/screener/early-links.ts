import {archiveDate} from '../research-archive';
import {filingPdf} from '../call-evidence';
import {marketDate} from '../exchange-calendar';
import {bseRefUrl} from '../command-center/bse-index';
import {listingIndex,linkedCodes,recoveredNotices,type ListingIndex} from './early-history';
import links from '../../data/early-history/filing-links.json';
import reviews from '../../data/early-history/project-reviews.json';

export type Reference={date:string;venue:string;title:string;url:string};
export type FilingHistory={t:string;asOf:string;items:Reference[];code?:string;partial:boolean};
const clean=(s:string)=>s.replace(/\s+/g,' ').slice(0,200).trim();

export function buildHistory(t:string,asOf:string,index:ListingIndex,archived:Reference[],partial=false):FilingHistory{
  const isin=index.isins[t],code=linkedCodes(index,asOf).get(index.codes[isin])===t?index.codes[isin]:undefined;
  const byLink=new Map<string,Reference>();
  function add(row:Reference,local=false){
    const {date,venue,title}=row;
    if(!archiveDate(date)||date>asOf||!title||!row.url)return;
    const url=venue==='BSE'?code&&bseRefUrl(row.url):venue==='NSE'?
      /^https:\/\/(?:nsearchives|archives|www)\.nseindia\.(?:in|com)\//i.test(row.url)&&filingPdf(row.url):
      local&&/^https:\/\/assets\.stockscans\.in\/docs\/[a-z0-9]+\.pdf(?:#page=\d+)?$/i.test(row.url)&&row.url;
    if(!url)return;
    const key=url.split('#')[0].replace('nseindia.com/','nseindia.in/').toLowerCase();
    const prev=byLink.get(key);
    if(!prev||prev.date>date)byLink.set(key,{date,venue,title:clean(title),url});
  }
  // These dates belong to the separate document viewer. They cannot
  // supply a signal, change a score, or reset the 90-day clock.
  if(asOf>='2027-01-02'){
    for(const [ticker,id,bse,date,venue,title,url] of links){
      if(ticker===t&&id===isin&&(!bse||bse===code))add({date,venue,title,url},true);
    }
    const notices=recoveredNotices([t],'2026-07-07',asOf,index).items;
    for(const r of reviews)if(r.t===t&&r.available<=asOf&&r.date<=asOf&&
      notices.some(e=>e.url?.endsWith('/'+r.doc)&&e.day&&marketDate('IN',new Date(e.day))===r.date)){
      add({date:r.date,venue:'NSE',title:r.note,url:r.source});
    }
    for(const r of notices){
      if(r.url&&r.day&&r.text)add({date:marketDate('IN',new Date(r.day)),venue:'NSE',title:r.text,url:r.url});
    }
  }
  for(const item of archived)add(item);
  const items=[...byLink.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.venue.localeCompare(b.venue));
  return {t,asOf,items,code,partial};
}

export async function readHistory(t:string):Promise<FilingHistory>{
  const asOf=marketDate('IN',new Date()),index=await listingIndex(asOf);
  const code=index.codes[index.isins[t]];
  const {dbQuery}=await import('../db');
  const stored=await dbQuery<Reference>(`
    SELECT d::text AS date,CASE WHEN symbol=$1 THEN 'NSE' ELSE 'BSE' END AS venue,
      coalesce(nullif(title,''),'Filing') AS title,url FROM filing_archive
    WHERE market='IN' AND at<=now() AND url IS NOT NULL AND d<=CURRENT_DATE+1 AND
      ((symbol=$1 AND id LIKE 'NSE:%') OR (symbol=$2 AND id LIKE 'BSE:%') OR
        (symbol=$3 AND text=$1 AND id LIKE 'BREF:%'))
    ORDER BY d DESC,id LIMIT 501`,[t,code??null,code?'BREF:'+code:null]).catch(()=>null);
  return buildHistory(t,asOf,index,stored?.slice(0,500)??[],stored===null||stored.length>500);
}

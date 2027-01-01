import type {CallSource} from './call-discovery';
import {parseSecFilingIndexUrl} from './us-edgar-backfill';
import type {BookRow} from './results-book';
import {knownReleases,nonResultsRelease,usReleaseBrief,type ReleaseBrief} from './us-release-brief';
import type {FilingExhibit} from './us-guidance';
import {checkRateLimit} from './rateLimit';
import {kvGet,kvSetDurable,kvSetNX} from './kv';

// Only the issuer's public earnings release is shared. Quotations, grades,
// consensus, positions and transcript ratings always stay with the listing.
const dual=[
 {cik:1652044,tickers:['GOOG','GOOGL']},
 {cik:1067983,tickers:['BRK.A','BRK.B']},
];
const exhibit=/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/(\d{1,10})\/(\d{18})\/[a-z\d_.-]+\.(?:html?|txt)$/i;
export function issuerClasses(ticker:string){
 return dual.find(d=>d.tickers.includes(ticker))?.tickers??[ticker];
}
type Result=Pick<BookRow,'fd'|'url'>;
export function releaseFor(ticker:string,docs:CallSource[],result?:Result,now=new Date()){
 const today=now.toISOString().slice(0,10);
 const group=dual.find(d=>d.tickers.includes(ticker));
 const graded=parseSecFilingIndexUrl(result?.url);
 const items=docs.filter(d=>d.kind==='RESULTS_RELEASE'&&!nonResultsRelease(undefined,d.url)&&d.ticker&&issuerClasses(ticker).includes(d.ticker));
 const archived=new Set<string>();
 for(const t of issuerClasses(ticker))for(const {day,url} of knownReleases(t)){
  if(day>today)continue;
  archived.add([t,day,url].join('|'));
  if(!items.some(x=>x.ticker===t&&x.url===url&&x.filedAt.slice(0,10)===day))
   items.push({url,kind:'RESULTS_RELEASE',docId:'archive:'+t+':'+url,ticker:t,filedAt:day});
 }
 const eligible=items.filter(d=>{
  const cik=Number(exhibit.exec(d.url)?.[1]);
  if(group&&group.cik!==cik)return false;
  if(graded&&cik&&cik!==graded.cikNum)return false;
  return d.filedAt.slice(0,10)<=today;
 });
 // An 8-K supplement or a later unrelated capital raise may have been
 // indexed under the same label. Prefer the actual results-day exhibit.
 const points=(d:CallSource)=>{
  const day=d.filedAt.slice(0,10),distance=result?Math.abs(Date.parse(day)-Date.parse(result.fd))/86400000:0;
  const exact=archived.has([d.ticker,day,d.url].join('|'));
  return (result?(distance===0?64:distance<=5?32:0):0)+
   (exact&&distance<=5?16:0)+(/(?:supplement|slides|presentation|ex[-_.]?99[-_.]?2|[a-z]-20\d{6}\.htm)/i.test(d.url)?0:4)+
   Number(!d.docId.startsWith('archive:'))+Number(d.ticker===ticker);
 };
 return eligible.sort((a,b)=>(result?points(b)-points(a):0)||b.filedAt.slice(0,10).localeCompare(a.filedAt.slice(0,10))||
  points(b)-points(a))[0];
}

export function selectRelease(index:string,docs:FilingExhibit[]){
 const parsed=parseSecFilingIndexUrl(index);
 if(!parsed||!index.startsWith('https://www.sec.gov/'))return;
 const accepted=docs.filter(d=>{
  const m=exhibit.exec(d.url);
  return m&&Number(m[1])===parsed.cikNum&&m[2]===parsed.accession.replace(/-/g,'')&&
    /^EX-99(?:\.0?1)?$/i.test(d.type)&&d.size>0&&d.size<=4e6&&
    !/\b(?:transcript|slides|presentation|supplement|script|agreement)\b/i.test(d.description);
 });
 return accepted.length===1?accepted[0]:undefined;
}

type Saved={url:string;day:string;release:ReleaseBrief};
const running=new Map<string,Promise<Saved|undefined>>();
// Only cold single-company reads can request a missing exhibit. Use the
// existing SEC gate and a per-filing cooldown. Cache structured figures
// rather than keeping raw filing HTML. Never hold the reader for a slow SEC.
export async function recoverRelease(r:Result){
 const url=r.url,ref=parseSecFilingIndexUrl(url);
 if(!ref||!url?.startsWith('https://www.sec.gov/'))return;
 const key='us-reader:v1:'+ref.cikNum+':'+ref.accession+':'+r.fd;
 const cached=await kvGet<Saved>(key).catch(()=>null);
 if(cached?.day===r.fd&&cached.release?.points?.length)return cached;
 let pending=running.get(key);
 if(!pending){
  pending=(async()=>{
   if(!checkRateLimit('us-reader',12,60000).allowed||!await kvSetNX(key+':lock',1,1800))return;
   const {filingExhibits,secGet,htmlToText}=await import('./us-guidance');
   const chosen=selectRelease(url,await filingExhibits(url));
   if(!chosen)return;
   const html=await secGet(chosen.url);
   if(!html||html.length>4e6)return;
   const text=htmlToText(html);
   if(nonResultsRelease(text,chosen.url))return;
   if(!/\b(?:earnings|quarter(?:ly)?|financial results|Q[1-4])\b/i.test(text.slice(0,4500)))return;
   const release=usReleaseBrief(text);
   if(!release?.points.some(p=>p.kind==='Reported'&&['Growth','Profitability','Margins'].includes(p.title)))return;
   const out={day:r.fd,url:chosen.url,release};
   await kvSetDurable(key,out,180*86400);
   return out;
  })().catch(()=>undefined).finally(()=>running.delete(key));
  running.set(key,pending);
 }
 return Promise.race([pending,new Promise<undefined>(resolve=>setTimeout(()=>resolve(undefined),900))]);
}

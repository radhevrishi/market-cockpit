import {fy2,indianFiscalYear} from '../calendar-dates';
import {extractIndiaRevisions} from '../guidance-upgrades';
import type {GuidanceDocIndexRow} from '../guidance-docs-types';
import {filingStamp,isRangeEqual,sameGuide} from './comparison';
import {flagsOf,kindOf,measure,moved,stated,toChange} from './normalise';
import type {GbRecord,GbChange} from './types';
import archived from './annual-sources.json';
import {reviewedRevisions} from './india-reviewed-history';
import {sectorRevisions} from './sector-revisions';

type Source = {ticker:string;company:string;url:string;filedAt:string;held?:string;revisionQuotes:string[];aliases?:string[]};
const doc=(u?:string|null)=>(u??'').split('#')[0].replace('nsearchives.nseindia.com/','nsearchives.nseindia.in/');
const valid=(day:string)=>/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;

// Preserve both endpoints of the issuer's labelled table. Restrict this
// layout to the reviewed page. Growth percentages in brackets are YoY.
function table(q:string):GbChange[]{
  const x=/^Figures in ₹ Cr (FY\d\d) guidance \1 revised guidance ([\d,]+) - ([\d,]+) ([\d,]+)-([\d,]+) Revenue \([^)]+ YoY growth\) \([^)]+ YoY growth\) ([\d,]+) – ([\d,]+) ([\d,]+)-([\d,]+) EBITDA \([^)]+ YoY growth\) \([^)]+ YoY growth\) Capex ([\d,]+) - ([\d,]+) ([\d,]+) – ([\d,]+)$/.exec(q);
  if(!x)return [];
  const metrics=['REVENUE','EBITDA','OTHER'] as const;
  return metrics.map((m,i)=>{
    const [l,h,a1,a2]=x.slice(2+4*i,6+4*i).map(s=>Number(s.replace(/,/g,'')));
    const b:[number,number]=[l,h],a:[number,number]=[a1,a2];
    return {m,name:['Sales','EBITDA','Capex'][i],b,a,per:x[1],u:'Cr',cur:'₹',pct:false,quote:q,priorQuote:q,
      ...measure(m,false,b,a),absolute:(a1+a2-l-h)/2};
  });
}

export function annualRecords(docs:readonly GuidanceDocIndexRow[],today:string,first:string):GbRecord[]{
  const reviewed=reviewedRevisions(today,first);
  const sources:Source[]=[...archived];
  const indexed=new Map<string,Source>();
  for(const s of docs){
    if(s.market!=='IN'||s.kind!=='TRANSCRIPT'||s.forwarded||!s.ticker||!s.revisionQuotes?.length)continue;
    const key=s.ticker+'|'+doc(s.url);
    const prev=indexed.get(key);
    if(prev)prev.revisionQuotes=[...new Set([...prev.revisionQuotes,...s.revisionQuotes])].slice(0,4);
    else indexed.set(key,{...s,ticker:s.ticker,revisionQuotes:s.revisionQuotes,held:s.timing?.held});
  }
  sources.push(...indexed.values());
  const rows:GbRecord[]=[];
  const primary=new Map(reviewed.map(r=>[r.t+'|'+doc(r.src.u),r]));
  const equalPair=(c:GbChange,o:GbChange)=>!!o.b&&!!c.b&&isRangeEqual(o.b,c.b)&&isRangeEqual(o.a,c.a);
  for(const source of sources){
    const {ticker:t,company:n,url:u}=source;
    const key=t+'|'+doc(u),reviewedSource=primary.get(key);
    const filed=source.filedAt.slice(0,10),d=reviewedSource?.d??source.held??filed,stamp=filingStamp(u);
    if(!/^https:\/\//.test(u)||!valid(filed)||!valid(d)||filed>today||d>filed||Date.parse(filed)-Date.parse(d)>7*86400000||stamp&&stamp!==filed)continue;
    const fy=indianFiscalYear(Number(d.slice(0,4)),Number(d.slice(5,7)));
    const allowed=(c:GbChange)=>c.per==='FY'+fy2(fy)||c.per==='FY'+fy2(fy+1);
    const changes:GbChange[]=[];
    for(const text of source.revisionQuotes.slice(0,4)){
      if(!text||text.length>800)continue;
      if(source.aliases){changes.push(...table(text));continue;}
      const sector=sectorRevisions(text);
      if(sector.length){changes.push(...sector);continue;}
      for(const pair of extractIndiaRevisions(text)){
        const c=toChange(pair,'IN',d);
        if(c&&moved(c)&&stated(pair,'IN')&&c.b)changes.push({...c,priorQuote:c.quote});
      }
    }
    // A verified page can contain one of several independent measures.
    // Keep distinct additional pairs, preserving the original call date.
    // Never let one ambiguous pair discard an unrelated, valid revision.
    const candidates=changes.filter(allowed);
    const ch=candidates.filter((c,i)=>moved(c)&&!reviewedSource?.ch.some(o=>sameGuide(c,o)&&equalPair(o,c))&&!candidates.some((o,j)=>j!==i&&sameGuide(c,o)&&
        (j<i||!equalPair(c,o))));
    if(!ch.length)continue;
    const ty=source.aliases?'RESULTS_RELEASE':'TRANSCRIPT';
    rows.push({id:'annual:IN:'+t+':'+d+':'+doc(u).split('/').pop()+(reviewedSource?':additional':''),m:'IN',t,n,d,k:kindOf(ch,'UNSURE'),ch,first,
      src:{u,primary:true,ty,n:(source.aliases?'Company release':'Earnings call')+' · filed '+filed},
      also:[],text:[...new Set(ch.map(c=>c.quote!))],why:'',fl:flagsOf(ch.map(c=>c.quote).join(' '),ch)});
    primary.set(key,rows[rows.length-1]);
  }
  return [...rows,...reviewed];
}

// Replace a truncated reading only for the exact document and quote.
// A different document still goes through the normal conflict checks.
export function reconcileAnnual(input:readonly GbRecord[],annual:readonly GbRecord[]):GbRecord[]{
  if(!annual.length)return [...input];
  const out:GbRecord[]=[];
  for(const r of input){
    if(r.m!=='IN'){out.push(r);continue;}
    if(!r.ch.length){out.push(r);continue;}
    const sources=annual.filter(a=>a.t===r.t&&(doc(a.src.u)===doc(r.src.u)||
      archived.some(s=>s.ticker===r.t&&s.url===a.src.u&&s.aliases?.some(f=>doc(r.src.u).toLowerCase().endsWith('/'+f)))));
    if(!sources.length){out.push(r);continue;}
    const ch=r.ch.filter(c=>!sources.some(source=>source.ch.some(o=>o.m===c.m&&o.per===c.per&&(o.m!=='OTHER'||sameGuide(o,c))&&(
      (o.quote&&c.quote?.includes(o.quote)&&o.b&&c.b&&isRangeEqual(o.b,c.b)&&o.a[0]===c.a[0])||
      (source.src.ty==='RESULTS_RELEASE'&&isRangeEqual(o.a,c.a))))));
    if(!ch.length)continue;
    if(ch.length===r.ch.length){out.push(r);continue;}
    const k=ch.some(c=>c.review)?'UNSURE':ch.some(c=>c.b)?kindOf(ch,'REAFFIRM'):'INITIATE';
    out.push({...r,k,ch,text:ch.flatMap(c=>c.quote?[c.quote]:[]),review:ch.flatMap(c=>c.review?[c.review]:[])});
  }
  return [...out,...annual];
}

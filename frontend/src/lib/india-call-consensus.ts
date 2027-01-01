import {quarterEndDate} from './earnings/quarter-window';
import type {BookRow} from './results-book';
import type {Annual,PrintEvidence} from './call-evidence';

type Surprise={end:string;estimate:number;actual:number};
export type Trail={ticker:string;observations:Annual[];history:Surprise[]};
const dayMs=86400000;
const day=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const num=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
export const indiaEstimateKey=(ticker:string)=>'in-call-consensus:v1:'+ticker;

// Yahoo NSE earningsTrend is in rupees. Require symbol, exchange and
// currency confirmation, exact period ends and at least two contributors for forecasts.
// Vendor-reported historical EPS is reconciled to the filing below.
export function observe(ticker:string,today:string,raw:any,old?:Trail|null):Trail|undefined{
 if(!day(today)||raw?.price?.symbol!==ticker+'.NS'||raw.price.exchange!=='NSI'||raw.price.currency!=='INR'||
    raw.financialData?.financialCurrency!=='INR')return;
 const prev=old?.ticker===ticker?old:undefined;
 const observations=(prev?.observations??[]).filter(o=>day(o.day)&&o.day<=today&&Date.parse(today)-Date.parse(o.day)<150*dayMs);
 const history=new Map((prev?.history??[]).map(h=>[h.end,h]));
 const avg=(v:any)=>v?.numberOfAnalysts?.raw>=2&&num(v?.avg?.raw)?v.avg.raw as number:null;
 const trend=raw.earningsTrend?.trend;
 for(const x of Array.isArray(trend)?trend:[]){
  const end=x?.endDate;
  if(!day(end)||!['0q','+1q','0y','+1y'].includes(x.period))continue;
  const annual=x.period.endsWith('y');
  if(annual&&(!end.endsWith('-03-31')||end<=today))continue;
  if(trend.filter((v:any)=>v?.endDate===end&&
   (annual?['0y','+1y']:['0q','+1q']).includes(v.period)).length!==1)continue;
  const eps=avg(x.earningsEstimate),revenue=avg(x.revenueEstimate);
  if(eps==null&&revenue==null)continue;
  // Q4 and FY share the same end. Keep annual rows separate.
  const key=annual?end:'Q'+end;
  if(!observations.some(o=>o.end===key&&o.day===today))observations.push({day:today,end:key,eps,revenue});
 }
 const reports=raw.earningsHistory?.history;
 for(const x of Array.isArray(reports)?reports:[]){
  const end=x?.quarter?.fmt,estimate=x?.epsEstimate?.raw,actual=x?.epsActual?.raw;
  if(day(end)&&end<=today&&num(estimate)&&estimate>=.1&&num(actual))history.set(end,{end,estimate,actual});
 }
 if(!observations.length&&!history.size)return;
 return {ticker,observations,history:[...history.values()].sort((a,b)=>b.end.localeCompare(a.end)).slice(0,6)};
}

export function indiaComparisons(r:BookRow,data:Trail,today:string){
 if(!data||r.t!==data.ticker||!day(r.fd)||!day(today)||r.fd>today||!/^Q[1-4]\s*FY\s*(?:20)?\d\d$/i.test(r.q||''))return;
 const end=quarterEndDate(r.q!,new Date(r.fd))?.toISOString().slice(0,10);
 if(!end||end>=r.fd||Date.parse(r.fd)-Date.parse(end)>120*dayMs)return;
 const recent=data.observations.filter(o=>day(o.day)&&o.day<=today);
 const annual=recent.filter(o=>day(o.end)&&o.end.endsWith('-03-31')&&o.end>o.day);
 const print:PrintEvidence={};
 if(r.salesBasis==='consolidated'&&!r.fin){
  const before=recent.filter(x=>x.end==='Q'+end&&x.day<r.fd&&Date.parse(r.fd)-Date.parse(x.day)<=30*dayMs)
   .sort((a,b)=>b.day.localeCompare(a.day))[0];
  if(num(before?.revenue)&&before.revenue>0&&num(r.reportedSales)&&r.reportedSales>0){
   const ratio=r.reportedSales*1e7/before.revenue;
   if(ratio>=.25&&ratio<=4)print.sales=(ratio-1)*100;
  }
  // An adjusted EPS surprise is usable only if the period and vendor
  // actual independently reconcile to the filed EPS to the nearest paisa.
  const past=data.history.find(x=>x.end===end);
  if(past&&num(r.reportedEps)&&num(past.actual)&&Math.abs(past.actual-r.reportedEps)<.005&&num(past.estimate)&&past.estimate>=.1)
    print.eps=100*(past.actual/past.estimate-1);
 }
 return {annual,print};
}

import type {TradebookGrowthPoint,WindowReturn} from './core';

// A price index starts at the last close BEFORE the window, even when the
// account starts empty. No future, zero, or stale quote can fill either end.
export function annualIndexPrices(from:string,to:string,prices:readonly {t:number;c:number}[]){
 const day=86_400_000;
 const at=(date:number)=>{
  let i=prices.length-1;
  while(i>=0&&prices[i].t>date)i--;
  const p=prices[i];
  return p && date>=p.t && date-p.t<=7*day && Number.isFinite(p.c) && p.c>0?p:null;
 };
 const first=at(Date.parse(from)-day),last=at(Date.parse(to));
 if(!first||!last||last.t<=first.t)return null;
 const iso=(t:number)=>new Date(t).toISOString().slice(0,10);
 return {opening:first.c,closing:last.c,from:iso(first.t),to:iso(last.t)};
}

export function annualResult(row:WindowReturn,fiscal:boolean) {
 const year=Number(row.from.slice(0,4))-(fiscal&&row.from.slice(5,7)<'04'?1:0);
 const start=fiscal?year+'-04-01':year+'-01-01';
 const end=fiscal?(year+1)+'-03-31':year+'-12-31';
 const full=row.from===start&&row.to===end;
 const label=fiscal?'FY'+String(year+1).slice(-2):String(year);
 // Daily net purchases can count reinvested sale proceeds on later days.
 // Only compare the same cash flow convention with the same index convention.
 const base=row.startValue+row.invested;
 const complete=!row.estimated&&row.gain!=null;
 const divide=(value:number|null|undefined)=>complete&&value!=null&&Number.isFinite(value)&&Number.isFinite(base)&&base>0?value/base:null;
 const simple=divide(row.gain),benchmark=divide(row.bench?.gain);
 const marks=row.indexPrices;
 const indexReturn=marks&&marks.opening>0&&marks.closing>0&&Number.isFinite(marks.closing/marks.opening)
  ?marks.closing/marks.opening-1:null;
 return {indexReturn,label,full,partial:full?'':row.from!==start?'Partial':'To date',base,simple,benchmark,
  difference:simple!=null&&benchmark!=null?simple-benchmark:null,period:complete?row.simple:null};
}


// Older valuations kept daily cumulative index units but no funding flag.
// Work back from the window's own closing balance. Using the cumulative
// balance directly would leak earlier years' gains into the comparison.
export function restoreBenchmarkFunding(row:WindowReturn, history:readonly TradebookGrowthPoint[]):WindowReturn {
 const bench=row.bench;
 if(!bench||bench.borrowed!==undefined)return row;
 const days=history.filter(p=>p.d>=row.from&&p.d<=row.to);
 const end=days[days.length-1];
 let borrowed=bench.endValue < -0.005;
 if(!borrowed){
  if(!end||!end.ix||!Number.isFinite(end.indexUnits)||!Number.isFinite(bench.endValue))return row;
  const offset=bench.endValue/end.ix-end.indexUnits;
  borrowed=days.some(p=>p.ix!=null&&(p.indexUnits+offset)*p.ix < -0.005);
 }
 return {...row,bench:{...bench,borrowed}};
}

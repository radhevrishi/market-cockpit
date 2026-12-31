import type {WindowReturn} from './core';
export function annualResult(row:WindowReturn,fiscal:boolean) {
 const year=Number(row.from.slice(0,4))-(fiscal&&row.from.slice(5,7)<'04'?1:0);
 const start=fiscal?year+'-04-01':year+'-01-01';
 const end=fiscal?(year+1)+'-03-31':year+'-12-31';
 const full=row.from===start&&row.to===end;
 const label=fiscal?'FY'+String(year+1).slice(-2):String(year);
 // Gross capital can count reinvested sale proceeds more than once.
 // Only compare the same cash flow convention with the same index convention.
 const base=row.startValue+row.invested;
 const complete=!row.estimated&&row.gain!=null;
 const divide=(value:number|null|undefined)=>complete&&value!=null&&Number.isFinite(value)&&Number.isFinite(base)&&base>0?value/base:null;
 const simple=divide(row.gain),benchmark=divide(row.bench?.gain);
 return {label,full,partial:full?'':row.from!==start?'Partial':'To date',base,simple,benchmark,
  difference:simple!=null&&benchmark!=null?simple-benchmark:null,period:complete?row.simple:null};
}

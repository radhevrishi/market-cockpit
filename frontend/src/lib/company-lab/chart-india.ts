import { annualColumns } from './cash-three';
import type { InRaw } from '../screener/in-assemble';

// These tables come from a single company page. Reject duplicate periods,
// mismatched scopes and incomplete intervals before combining two series.
const fin=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
type Column=NonNullable<NonNullable<ReturnType<typeof annualColumns>>[number]>;
const stamp=(x:Column)=>Number(x.end.slice(0,4))*12+Number(x.end.slice(5,7));
export function indiaChartInputs(raw:Pick<InRaw,'T'>,scope:unknown) {
  const basis=scope==='consolidated'||scope==='standalone'?scope:'company accounts';
  function series(key:keyof InRaw['T'],...labels:string[]) {
    const table=raw.T?.[key];
    const cols=labels.map(l=>annualColumns(table??undefined,l,basis)).filter(x=>x!=null);
    if(cols.length!==1)return [];
    return cols[0].map(x=>x&&x.basis===basis&&fin(x.value)&&cols[0].filter(y=>y?.end===x.end).length===1?x:null);
  }
  const last=(xs:(Column|null)[])=>xs.at(-1);
  const a=series('a','sales','revenue'),q=series('q','sales','revenue');
  const fy=last(a),current=last(q);
  // A missing intervening result does not invalidate two disclosed YoY
  // endpoints. Establish quarterly cadence on both sides of any gap.
  const priorIndex=current?q.findIndex(x=>x!=null&&stamp(current)-stamp(x)===12):-1;
  const prior=q[priorIndex];
  const window=priorIndex<0?[]:q.slice(priorIndex);
  const follows=(x:typeof current,y:typeof current)=>!!x&&!!y&&stamp(y)-stamp(x)===3;
  const year=fy&&a.at(-2)&&stamp(fy)-stamp(a.at(-2)!)===12?fy:null;
  const fullQuarter=!!current&&!!prior&&window.length>=3&&window.length<=5&&
    window.every((x,i)=>!!x&&(!i||stamp(x)>stamp(window[i-1]!))&&(stamp(x)-stamp(prior))%3===0)&&
    (follows(q[priorIndex-1],prior)||follows(prior,window[1]))&&follows(window.at(-2),current);
  const growth=fullQuarter&&fin(current?.value)&&fin(prior?.value)&&prior.value>0 ?
    {value:Math.round((current.value/prior.value-1)*1000)/10,end:current.end,label:current.label,sales:current.value,priorSales:prior.value}:null;
  const cash=last(series('cf','free cash flow'));
  const fcf=year&&cash?.end===year.end&&fin(cash.value)&&fin(year.value)&&year.value>0?
    {cash:cash.value,sales:year.value,end:year.end,label:year.label}:null;
  const capital=last(series('bs','equity capital')),reserves=last(series('bs','reserves')),debt=last(series('bs','borrowings','borrowing'));
  const balance=capital&&reserves?.end===capital.end&&debt?.end===capital.end&&
    fin(capital.value)&&fin(reserves.value)&&fin(debt.value)&&debt.value>=0?
    {equity:capital.value+reserves.value,debt:debt.value,label:capital.label,end:capital.end}:null;
  const reported=last(series('r','roce %'));
  const roce=year&&reported?.end===year.end&&fin(reported.value)?{value:reported.value,label:year.label,end:year.end}:null;
  const checkCash=!fcf&&growth&&year&&fin(year.value)&&year.value>0&&basis!=='company accounts'&&
    raw.T.cf&&!Object.keys(raw.T.cf.rows).some(k=>k.trim().toLowerCase()==='free cash flow')
    ?{end:year.end,sales:year.value}:null;
  return {basis,growth,fcf,balance,roce,checkCash};
}
export type IndiaChartInputs=ReturnType<typeof indiaChartInputs>;

// A legacy snapshot may omit the FCF row even though the issuer published it.
// Only add that field from a matching page. Do not mix restatements or periods.
export function matchReportedCash(base:IndiaChartInputs,candidate:IndiaChartInputs) {
  if (!base.checkCash || !candidate.fcf || !candidate.growth || !base.growth ||
    base.basis!==candidate.basis || base.growth.end!==candidate.growth.end ||
    base.growth.value!==candidate.growth.value || base.growth.sales!==candidate.growth.sales ||
    base.growth.priorSales!==candidate.growth.priorSales || base.checkCash.end!==candidate.fcf.end ||
    base.checkCash.sales!==candidate.fcf.sales) return base;
  return {...base,fcf:candidate.fcf,checkCash:null};
}

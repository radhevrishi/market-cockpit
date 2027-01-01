import {bareSymbol} from './thesis/filing-dates';
import {quarterEndDate} from './earnings/quarter-window';
import {quarterGrowth} from './results-filing-precision';
import type {BookRow} from './results-book';

export interface StoredSales {
  ticker:string;
  basis:string|null;
  headers:string[]|null;
  sales:(number|null)[]|null;
}

// The results feed may include an exchange suffix such as IFBAGRO-BE.
// The stored page uses the bare company symbol. No company-name matching.
export const historySymbol=(t:string)=>bareSymbol(t.replace(/\.(NS|BO)$/i,''));

const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>0;

export function needsSalesHistory(row:BookRow){
  const n=row.sq.length;
  return row.prevSalesYoy==null&&!row.filingPrecision&&row.sg!=null&&positive(row.reportedSales)&&
    (!positive(row.sq[n-2])||!positive(row.sq[n-6]))&&/^Q[1-4]\s*FY\s*(?:20)?\d\d$/i.test(row.q??'');
}

function datedTable(row:BookRow,table:StoredSales){
  const {basis,headers,sales}=table;
  if(table.ticker!==historySymbol(row.t)||
    (basis!=='standalone'&&basis!=='consolidated')||(row.salesBasis&&row.salesBasis!==basis)||
    !Array.isArray(headers)||!Array.isArray(sales)||headers.length!==sales.length)return;
  const filed=new Date(row.fd),end=quarterEndDate(row.q!,filed);
  if(!end||!Number.isFinite(filed.getTime())||filed.toISOString().slice(0,10)!==row.fd||filed<end||+filed-+end>120*86400000)return;
  const at=(back:number)=>{
    const date=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-back,1));
    const label=monthNames[date.getUTCMonth()]+' '+date.getUTCFullYear();
    const i=headers.indexOf(label);
    return i>=0&&headers.lastIndexOf(label)===i?sales[i]:null;
  };
  return {at,basis} as const;
}

export function needsSalesBasis(row:BookRow){
  return row.salesBasis==null&&!row.precisionExcluded&&!row.filingPrecision&&!row.salesEvidence&&
    positive(row.reportedSales)&&Number.isFinite(row.sg)&&/^Q[1-4]\s*FY\s*(?:20)?\d\d$/i.test(row.q??'');
}

// A loose match can support a growth cross-check, but cannot establish
// reporting scope. Require the exact reported amount and the same YoY
// rounded to the grade's tenth of a point. Require quarterly cadence, and
// check any overlapping values at the precision retained by results-book.
export function datedSalesBasis(row:BookRow,table:StoredSales):BookRow['salesBasis']{
  if(!needsSalesBasis(row))return;
  const data=datedTable(row,table);
  if(!data)return;
  const {at,basis}=data;
  const now=at(0),lastYear=at(12),previous=at(3);
  if(!positive(now)||!positive(lastYear)||!positive(previous)||now!==row.reportedSales||
    quarterGrowth(now,lastYear)?.yoy!==row.sg)return;
  for(const [back,value] of [[0,now],[1,previous],[4,lastYear]] as const){
    const recorded=row.sq[row.sq.length-1-back];
    const compact=value>=100?Math.round(value):Math.round(value*100)/100;
    if(recorded!=null&&recorded!==compact)return;
  }
  return basis;
}

// Older India cards often have only four quarterly columns. The preceding
// quarter's YoY needs six. Use the existing company table, keyed by period,
// only when it also reproduces this filing's sales and growth. Never splice
// the earlier figures into the original series used to grade the company.
export function datedPreviousGrowth(row:BookRow,table:StoredSales){
  if(!needsSalesHistory(row))return;
  const data=datedTable(row,table);
  if(!data)return;
  const {at,basis}=data;
  const now=at(0),lastYear=at(12),previous=at(3),base=at(15);
  if(!positive(now)||!positive(lastYear)||!positive(previous)||!positive(base))return;
  const current=quarterGrowth(now,lastYear),prior=quarterGrowth(previous,base);
  if(!current||!prior||Math.abs(now-row.reportedSales!)>0.5||Math.abs(current.yoy-row.sg!)>0.11)return;
  const adjacent=row.sq[row.sq.length-2];
  if(adjacent!=null&&(!positive(adjacent)||Math.abs(adjacent-previous)>0.5))return;
  const source='https://www.screener.in/company/'+encodeURIComponent(table.ticker)+'/'+(basis==='consolidated'?'consolidated/':'')+'#quarters';
  return {prevSalesYoy:prior.yoy,prevSalesSource:source};
}

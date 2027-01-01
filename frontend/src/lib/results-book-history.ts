import {bareSymbol} from './thesis/filing-dates';
import {quarterEndDate} from './earnings/quarter-window';
import {quarterGrowth} from './results-filing-precision';
import type {BookRow} from './results-book';

export interface StoredSales {
  ticker:string;
  slug?:string;
  cadence?:'quarterly'|'half-yearly';
  basis:string|null;
  headers:string[]|null;
  sales:(number|null)[]|null;
  pat?:(number|null)[]|null;
  annualHeaders?:string[]|null;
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
  const labelAt=(back:number)=>{
    const date=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-back,1));
    return monthNames[date.getUTCMonth()]+' '+date.getUTCFullYear();
  };
  const at=(back:number)=>{
    const label=labelAt(back);
    const i=headers.indexOf(label);
    return i>=0&&headers.lastIndexOf(label)===i?sales[i]:null;
  };
  return {at,basis,labelAt,end:end.toISOString().slice(0,10)} as const;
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
  const source='https://www.screener.in/company/'+encodeURIComponent(table.slug||table.ticker)+'/'+(basis==='consolidated'?'consolidated/':'')+'#quarters';
  return {prevSalesYoy:prior.yoy,prevSalesSource:source};
}

export function needsDatedGrowth(row:BookRow){
  return row.cadence!=='half-yearly'&&!row.precisionExcluded&&!row.filingPrecision&&!row.salesEvidence&&!row.growthEvidence&&
    (row.sg==null||row.pg==null||row.pq.length<5)&&/^Q[1-4]\s*FY\s*(?:20)?\d\d$/i.test(row.q??'');
}

// A rounded sequence alone cannot identify the year-ago column. Require a
// dated run of consecutive quarters and corroboration from the same card.
// Do not change the grade or overwrite a reported metric or a filing review.
export function datedGrowth(row:BookRow,table:StoredSales):Partial<BookRow>|undefined{
  if(!needsDatedGrowth(row)||table.cadence==='half-yearly')return;
  const {sales,pat,annualHeaders}=table;
  if(!Array.isArray(table.headers)||!table.headers.every(h=>typeof h==='string')||!sales||
    !Array.isArray(pat)||pat.length!==table.headers.length)return;
  // Even a consolidated URL may serve a parent-only quarter, marked (S).
  // Resolve the scope per column. A switch of basis breaks the matched run.
  const standalone=(h:string)=>table.basis==='standalone'||/\s+\(S\)$/i.test(h);
  const strip=(h:string)=>h.replace(/\s+\(S\)$/i,'');
  const headers=table.headers.map(strip);
  const data=datedTable({...row,salesBasis:undefined},{...table,headers});
  if(!data||(row.reportedEnd&&row.reportedEnd!==data.end))return;
  const {labelAt}=data;
  const period=labelAt(0),prior=labelAt(12),i=headers.indexOf(period);
  if(i<2)return;
  const basis=standalone(table.headers[i])?'standalone':'consolidated';
  if(row.salesBasis&&row.salesBasis!==basis)return;
  let n=0;
  while(n<=i&&n<9){
    const label=labelAt(n*3);
    if(standalone(table.headers[i-n])!==(basis==='standalone')||headers[i-n]!==label||headers.lastIndexOf(label)!==i-n||headers.indexOf(label)!==i-n)break;
    n++;
  }
  if(n<5){
    // A six-month series is not quarterly, even with nine data points.
    if(n===1&&i>=2&&row.cadence!=='quarterly'&&[0,1,2].every(k=>{
      const j=i-k,label=labelAt(k*6);
      return headers.indexOf(label)===j&&headers.lastIndexOf(label)===j&&
        standalone(table.headers![j])===(basis==='standalone')&&
        row.sq[row.sq.length-k-1]===sales[j]&&row.pq[row.pq.length-k-1]===pat[j]&&
        Number.isFinite(sales[j])&&Number.isFinite(pat[j]);
    }))return {cadence:'half-yearly'};
    return;
  }
  const s=sales[i],p=pat[i],s0=sales[i-4],p0=pat[i-4];
  const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
  if(!finite(s)||s<0||!finite(p)||!finite(s0)||!finite(p0))return;
  if((row.reportedSales!=null&&row.reportedSales!==s)||(row.reportedPat!=null&&row.reportedPat!==p)||
    (row.priorSales!=null&&row.priorSales!==s0)||(row.priorPat!=null&&row.priorPat!==p0))return;
  const compact=(v:number)=>Math.abs(v)>=100?Math.round(v):Math.round(v*100)/100;
  const matches=(a:BookRow['sq'],b:BookRow['sq'])=>{
    let count=0;
    for(let k=0;k<Math.min(n,a.length);k++){
      const saved=a[a.length-1-k],v=b[i-k];
      if(saved!=null){
        if(!finite(v)||compact(v)!==saved)return -1;
        count++;
      }
    }
    return count;
  };
  const ns=matches(row.sq,sales),np=matches(row.pq,pat);
  if(ns<0||np<0)return;
  if(row.reportedSales==null&&row.sq[row.sq.length-1]!==compact(s))return;
  if(row.reportedPat==null&&row.pq[row.pq.length-1]!==compact(p))return;
  // Unless reporting scope was recorded, require overlapping histories
  // on both metrics, including an independently matched prior year.
  if(!row.salesBasis&&(ns<5||np<2||row.sq[row.sq.length-5]!==compact(s0)))return;
  const sg=quarterGrowth(s,s0)?.yoy,pg=quarterGrowth(p,p0)?.yoy;
  if((row.sg!=null&&row.sg!==sg)||(row.pg!=null&&row.pg!==pg))return;
  const patch:Partial<BookRow>={cadence:'quarterly'};
  if(row.sg==null&&sg!=null)patch.sg=sg;
  if(row.pg==null&&pg!=null&&row.turn!=='profit'&&row.turn!=='loss')patch.pg=pg;
  const history=pat.slice(i+1-n,i+1);
  if(n>row.pq.length&&history.every(finite))patch.pq=history.map(compact);
  if(!patch.pq&&patch.sg==null&&patch.pg==null)return;
  // A non-March issuer may call the same India-season quarter Q4. Show
  // both labels only after two consecutive unambiguous fiscal year ends.
  if(!period.startsWith('Mar ')&&Array.isArray(annualHeaders)){
    const annual=annualHeaders.filter(h=>typeof h==='string'&&standalone(h)===(basis==='standalone')).map(strip);
    const y=annual.indexOf(period);
    if(y>0&&annual[y-1]===prior&&annual.lastIndexOf(period)===y&&annual.indexOf(prior)===y-1)
      patch.issuerQuarter='Q4 FY'+period.slice(-2);
  }
  const source='https://www.screener.in/company/'+encodeURIComponent(table.slug||table.ticker)+'/'+(basis==='consolidated'?'consolidated/':'')+'#quarters';
  patch.growthEvidence={period,prior,basis,source,sg:patch.sg??undefined,pg:patch.pg??undefined,profitHistory:patch.pq?true:undefined};
  return patch;
}

// A company page collected alongside a filing is for display only. Match
// both reported amounts and every overlapping cell before attaching it.
// A month label alone never establishes whether a period is three or six months.
export function retainedFigures(row:BookRow,table:StoredSales):Partial<BookRow>|undefined{
  if(row.precisionExcluded||row.filingPrecision||row.salesEvidence||row.growthEvidence||!row.q)return;
  const {headers,sales,pat,slug,cadence}=table;
  if((cadence!=='quarterly'&&cadence!=='half-yearly')||
    (row.cadence==='half-yearly'&&cadence!=='half-yearly')||(row.cadence==='quarterly'&&cadence!=='quarterly')||
    (slug&&slug!==table.ticker&&!/^\d{6}$/.test(slug))||
    !Array.isArray(headers)||!Array.isArray(pat)||!Array.isArray(sales)||pat.length!==headers.length||
    !headers.every(h=>typeof h==='string'))return;
  const q=cadence==='half-yearly'?row.q.replace(/^H1\b/i,'Q2').replace(/^H2\b/i,'Q4'):row.q;
  if(!/^Q[1-4]\s*FY\s*(?:20)?\d\d$/i.test(q))return;
  const labels=headers.map(h=>h.replace(/\s+\(S\)$/i,''));
  const data=datedTable({...row,q,salesBasis:undefined},{...table,headers:labels});
  if(!data||(row.reportedEnd&&row.reportedEnd!==data.end))return;
  const {labelAt}=data,period=labelAt(0),prior=labelAt(12),i=labels.indexOf(period);
  if(i<1||labels.lastIndexOf(period)!==i)return;
  const scope=(j:number):'standalone'|'consolidated'=>table.basis==='standalone'||/\s+\(S\)$/i.test(headers[j])?'standalone':'consolidated';
  const basis=scope(i);
  if(row.salesBasis&&row.salesBasis!==basis)return;
  const s=sales[i],p=pat[i];
  const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
  const compact=(v:number)=>Math.abs(v)>=100?Math.round(v):Math.round(v*100)/100;
  if(!finite(s)||s<0||!finite(p)||
    (row.reportedSales!=null?row.reportedSales!==s:row.sq[row.sq.length-1]!==compact(s))||
    (row.reportedPat!=null?row.reportedPat!==p:row.pq[row.pq.length-1]!==compact(p)))return;
  const step=cadence==='quarterly'?3:6;
  let length=0;
  for(let k=0;k<=i&&k<9;k++){
    const j=i-k,label=labels[j];
    if(label!==labelAt(k*step)||labels.indexOf(label)!==j||labels.lastIndexOf(label)!==j||scope(j)!==basis)break;
    const sc=row.sq[row.sq.length-1-k],pc=row.pq[row.pq.length-1-k];
    const sv=sales[j],pv=pat[j];
    if(sc!=null&&(!finite(sv)||compact(sv)!==sc)||pc!=null&&(!finite(pv)||compact(pv)!==pc))return;
    length++;
  }
  const lastYear=labels.indexOf(prior);
  if(lastYear>=0){
    if(lastYear>=i||labels.lastIndexOf(prior)!==lastYear||scope(lastYear)!==basis||
      (row.priorSales!=null&&row.priorSales!==sales[lastYear])||(row.priorPat!=null&&row.priorPat!==pat[lastYear]))return;
    if(cadence==='half-yearly'&&i-lastYear===1){
      // Some recent listings present only the two comparable half years.
      const prevS=row.sq[row.sq.length-2],prevP=row.pq[row.pq.length-2];
      if(prevS!==sales[lastYear]||prevP!==pat[lastYear]||!finite(prevS)||!finite(prevP))return;
    }
  }
  if(cadence==='quarterly'){
    if(length<5)return;
    // A direct scrape may carry only four cells into the grade. Match
    // both exact current amounts, their date and the adjacent quarter on
    // both metrics before trusting its explicitly dated year-ago column.
    const short=row.sq.length>=2&&row.pq.length>=2&&row.reportedEnd===data.end&&
      row.reportedSales===s&&row.reportedPat===p&&finite(row.sq[row.sq.length-2])&&
      finite(row.pq[row.pq.length-2]);
    const patch=datedGrowth(short?{...row,salesBasis:basis}:row,table);
    if(!patch?.growthEvidence)return;
    return {...patch,reportedSales:s,reportedPat:p};
  }
  if(lastYear<0||!(length>=3||i-lastYear===1)||!finite(sales[lastYear])||!finite(pat[lastYear]))return;
  const source='https://www.screener.in/company/'+encodeURIComponent(slug||table.ticker)+'/'+(basis==='consolidated'?'consolidated/':'')+'#quarters';
  const patch:Partial<BookRow>={reportedSales:s,reportedPat:p,cadence,growthEvidence:{period,prior,basis,source,amounts:true}};
  const history=pat.slice(i+1-length,i+1);
  if(length>row.pq.length&&history.every(finite))patch.pq=history.map(compact);
  return patch;
}

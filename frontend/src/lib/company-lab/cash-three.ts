import {forensicLender, FR_MAX_AGE_DAYS} from '../forensic-risk';
import {reportingBasis} from './annual';
import type {AnnualRow} from './core';

export interface CashYear {end:string; label:string; cfo:number; pat:number}
export interface Cash3 {
  ratio:number|null;
  /** Same-unit complete pairs, oldest first, ending in the latest reported year. */
  years:CashYear[];
  reason?:string;
  basis?:string;
  unit?:string;
}

const day=86_400_000;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const iso=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
  Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const unavailableCash=(reason:string):Cash3=>({ratio:null,years:[],reason});
export const lenderReason='Operating cash is not comparable to profit for lenders, insurers or property trusts.';
export const oldReason='The latest annual accounts are more than 610 days old.';
const insufficient='Three consecutive full financial years of operating cash and profit are required.';

function conversion(years:CashYear[],basis:string,unit:string,now:number,reason?:string):Cash3{
  const latest=years[years.length-1];
  if(latest&&Date.parse(latest.end)>now)return unavailableCash('The latest financial year has not ended.');
  if(latest&&now-Date.parse(latest.end)>FR_MAX_AGE_DAYS*day)return unavailableCash(oldReason);
  const out:Cash3={ratio:null,years,basis,unit};
  if(reason||years.length!==3)return {...out,reason:reason||insufficient};
  const profit=years.reduce((a,y)=>a+y.pat,0),cash=years.reduce((a,y)=>a+y.cfo,0);
  // A mathematically zero PAT can retain an epsilon after decimal addition.
  const scale=years.reduce((a,y)=>a+Math.abs(y.pat),0);
  if(!finite(profit)||!finite(cash)||!finite(scale))return {...out,reason:'The reported totals are out of range.'};
  if(profit<=Number.EPSILON*scale)return {...out,reason:'Combined net profit over the three years is zero or negative.'};
  return finite(cash/profit)?{...out,ratio:cash/profit}:{...out,reason:'The cash conversion ratio is out of range.'};
}

const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
type Table={headers:string[];rows:Record<string,(number|null)[]>};
export function annualColumns(table:Table|undefined,metric:string,scope:string){
  if(!Array.isArray(table?.headers)||!table?.rows)return;
  const keys=Object.keys(table.rows).filter(k=>k.replace(/\s+/g,' ').trim().toLowerCase()===metric);
  const values=table.rows[keys[0]];
  if(keys.length!==1||!Array.isArray(values)||values.length!==table.headers.length)return;
  const columns=[];
  for(const [i,h] of table.headers.entries()){
    if(typeof h!=='string')return;
    if(/^TTM$/i.test(h.trim()))continue;
    const label=h.trim(),match=/^([A-Z][a-z]{2}) (\d{4})(?: \(S\))?$/.exec(label);
    const month=match?months.indexOf(match[1]):-1;
    // Keep an irregular period as a break in the series; never jump across it.
    if(!match||month<0){columns.push(null);continue}
    const end=new Date(Date.UTC(+match[2],month+1,0)).toISOString().slice(0,10);
    columns.push({end,label:match[1]+' '+match[2],basis:label.endsWith('(S)')?'standalone':scope,value:values[i]});
  }
  return columns;
}

export function indiaCash3(raw:any,scope:unknown,now=Date.now()):Cash3{
  if(forensicLender(raw?.sector,raw?.industry)||raw?.T?.a?.rows?.['Financing Profit']||raw?.T?.bs?.rows?.Deposits)
    return unavailableCash(lenderReason);
  const basis=scope==='consolidated'||scope==='standalone'?scope:'company accounts';
  const p=annualColumns(raw?.T?.a,'net profit',basis),c=annualColumns(raw?.T?.cf,'cash from operating activity',basis);
  if(!p||!c)return unavailableCash('Annual cash flow or net profit is missing, duplicated or misaligned.');
  const years:CashYear[]=[];
  const selected=p[p.length-1]?.basis??basis;
  const result=(why?:string)=>conversion(years,selected,'₹ crore',now,why);
  for(let k=0;k<3;k++){
    const a=p[p.length-1-k],b=c[c.length-1-k];
    if(a===undefined||b===undefined)return result(insufficient);
    if(!a||!b)return result('A period is shorter than a year or has an unrecognized fiscal label.');
    if(a.end!==b.end)return result('Operating cash and net profit cover different fiscal years.');
    if(a.basis!==selected||b.basis!==selected)return result('Standalone and consolidated accounts cannot be combined.');
    if(p.filter(x=>x?.end===a.end).length!==1||c.filter(x=>x?.end===a.end).length!==1)return result('Duplicate annual columns prevent a reliable comparison.');
    if(k>0&&(years[0].end.slice(5,7)!==a.end.slice(5,7)||+years[0].end.slice(0,4)!==+a.end.slice(0,4)+1))
      return result('A fiscal year is missing or the year-end month changed.');
    if(!finite(a.value)||!finite(b.value))return result('Operating cash or net profit is missing for '+a.label+'.');
    years.unshift({end:a.end,label:a.label,cfo:b.value,pat:a.value});
  }
  return result();
}

// SEC Company Facts may include the comparative year in several filings.
// Require the latest statements to agree on the start and end, statement
// version, currency, accounting framework and metric definition.
function latestFact(items:any,end:string){
  if(!Array.isArray(items))return;
  const annual=items.filter(x=>x?.end===end&&iso(x.start)&&finite(x.val)&&
    /^(10-K|20-F|40-F)(\/A)?$/.test(x.form)&&(!x.fp||x.fp==='FY')&&
    (!x.filed||iso(x.filed))&&Date.parse(end)-Date.parse(x.start)>=350*day&&Date.parse(end)-Date.parse(x.start)<=380*day);
  annual.sort((a,b)=>String(b.filed||'').localeCompare(String(a.filed||'')));
  const one=annual[0];
  if(!one||annual.some(x=>x.filed===one.filed&&(x.val!==one.val||x.start!==one.start)))return;
  return one;
}

export function usCash3(facts:any,rows:readonly Pick<AnnualRow,'end'|'label'>[],now=Date.now()):Cash3{
  const {tax,cur}=reportingBasis(facts),ifrs=tax==='ifrs-full';
  const items=(tag:string)=>facts?.facts?.[tax]?.[tag]?.units?.[cur];
  const cfo=items(ifrs?'CashFlowsFromUsedInOperatingActivities':'NetCashProvidedByUsedInOperatingActivities');
  const profitTags=ifrs?['ProfitLoss']:['NetIncomeLoss','ProfitLoss'];
  const years:CashYear[]=[];
  const result=(why?:string)=>conversion(years,ifrs?'SEC · IFRS':'SEC · US GAAP',cur+' million',now,why);
  let nextStart:string|undefined,profitTag:string|undefined;
  for(let k=0;k<3;k++){
    const r=rows[rows.length-1-k];
    if(!r)return result(insufficient);
    const {end,label}=r;
    if(!iso(end)||label!=='FY'+end.slice(0,4)||rows.filter(x=>x.end===end).length!==1)
      return result('The fiscal year is duplicated or not identifiable.');
    const cash=latestFact(cfo,end);
    const tag=profitTags.find(t=>latestFact(items(t),end));
    const profit=tag&&latestFact(items(tag),end);
    if(!cash||!profit)return result('Comparable full-year SEC operating cash or net income is missing for '+label+'.');
    if(cash.filed&&(cash.filed<end||Date.parse(cash.filed)>now))return result('The annual filing date does not match a completed report.');
    if(profitTag&&profitTag!==tag)return result('The reported net income definition changed.');
    if(cash.start!==profit.start||cash.filed!==profit.filed||cash.accn!==profit.accn||cash.form!==profit.form)
      return result('Cash flow and profit do not match the same annual filing and dates.');
    if(nextStart&&Date.parse(nextStart)-Date.parse(end)!==day)return result('Annual filing periods overlap or have a gap.');
    years.unshift({end,label,cfo:cash.val/1e6,pat:profit.val/1e6});
    nextStart=cash.start;
    profitTag=tag;
  }
  return result();
}

// Retain just the quarter and two comparable GAAP observations from the
// existing US grading join. This is contemporary evidence, not guidance,
// a delivery outcome, or a feature of the announcement backtest.
import type { GbRecord, GbRow } from './types';
import type { ScreenRow } from '../screener/types';

export interface UsObserved {
  ticker:string; url:string; filed:string; end:string;
  margin?:{now:number; prior:number};
  eps?:{now:number; prior:number};
}
const day=86_400_000;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function archive(x:unknown) {
  if(typeof x!=='string')return null;
  const m=/^https:\/\/(?:www\.)?sec\.gov\/Archives\/edgar\/data\/0*(\d+)\/(\d{18})\/[\w.-]+(?:[?#].*)?$/i.exec(x);
  return m?{issuer:m[1],accession:m[2]}:null;
}
const isUsd=(x:unknown)=>x==null||/^(?:USD|\$)$/i.test(String(x));
const sameFiling=(a:unknown,b:unknown)=>{
  const left=archive(a),right=archive(b);
  return !!left&&!!right&&left.issuer===right.issuer&&left.accession===right.accession;
};
function sameSubject(r:GbRecord,e:UsObserved){
  return r.m==='US'&&r.k==='RAISE'&&r.t===e.ticker&&r.d===e.filed&&iso(e.end)&&iso(e.filed)&&e.end<e.filed&&
    Date.parse(e.filed)-Date.parse(e.end)<=105*day&&sameFiling(r.src.u,e.url);
}
function reconcilesMargin(sales:unknown,income:unknown,pct:unknown):pct is number{
  // Reported dollars are rounded to the nearest $0.01M and margins to 1 bp.
  return finite(sales)&&sales>0&&finite(income)&&finite(pct)&&Math.abs(pct)<=100&&
    Math.abs(income-sales*pct/100)<=0.0051*(1+Math.abs(pct)/100+sales/100);
}
export function readUsObserved(r:GbRecord,input:unknown):UsObserved|undefined {
  const x=input as Record<string,unknown>|null;
  if(!x||typeof x.ticker!=='string'||!iso(x.filing_date)||!iso(x.period_end)||
    !/^Q[1-4](?: (?:C|F)Y(?:20)?\d{2})?$/.test(String(x.quarter??''))||
    ![x.currency,x.reporting_currency,x.prior_currency,x.currency_prev].every(isUsd)||
    x.non_comparable||x.period_mismatch||x.is_financial||x.restated||x.discontinued_operations)return;
  const url=[x.guidance_url,x.release_url,x.filing_url].find(u=>sameFiling(u,r.src.u));
  if(typeof url!=='string')return;
  const out:UsObserved={ticker:x.ticker.toUpperCase(),filed:x.filing_date,end:x.period_end,url};
  if(!sameSubject(r,out))return;
  if(x.period_end_prev!=null&&(!iso(x.period_end_prev)||
    Math.abs((Date.parse(out.end)-Date.parse(x.period_end_prev))/day-365)>9))return;
  // A preliminary EX-99 comparison qualifies only when both columns
  // were validated against the year-ago SEC facts by us-pr-financials.
  const matched=Array.isArray(x.prelim_matched)?x.prelim_matched:[];
  const prelim=!!(x.prelim||x.prelim_source||matched.length);
  const reported=prelim?matched.includes('revenue')&&matched.includes('operating_income')&&
    sameFiling(x.release_url,r.src.u)&&(!x.opm_basis||x.opm_basis==='reported'):x.opm_basis==='reported';
  if(reported&&reconcilesMargin(x.revenue_curr_musd,x.operating_income_curr_musd,x.opm_pct)&&
    reconcilesMargin(x.revenue_prev_musd,x.operating_income_prev_musd,x.opm_prev_pct)){
    out.margin={now:x.opm_pct,prior:x.opm_prev_pct};
  }
  // Never substitute adjusted EPS, a net-income proxy, an unknown split
  // basis, or a percentage on a loss. The two per-share amounts must
  // independently reconcile to the grader's explicit GAAP comparison.
  const pair=x.vs_guide as {split_factor?:unknown}|undefined;
  const blocked=x.eps_compare_blocked||x.eps_derived||x.split_factor||pair?.split_factor||
    (x.shares_curr!=null||x.shares_prev!=null)&&x.shares_curr!==x.shares_prev||
    /per-share comparison unavailable|stock split/i.test(String(x.caveat_tags??''));
  if(!blocked&&(!prelim||matched.includes('eps')&&sameFiling(x.release_url,r.src.u))&&
    [x.eps_currency,x.eps_prev_currency].every(isUsd)&&finite(x.eps_prev)&&x.eps_prev>0&&
    finite(x.eps_curr)&&finite(x.eps_gaap_yoy_pct)&&Math.abs((x.eps_curr/x.eps_prev-1)*100-x.eps_gaap_yoy_pct)<0.051){
    out.eps={now:x.eps_curr,prior:x.eps_prev};
  }
  return out.margin||out.eps?out:undefined;
}

export function eligibleUsObserved(r:GbRow,s:ScreenRow|undefined,today:string){
  const e=r.usEvidence,c=r.ch[r.head];
  if(!e||!sameSubject(r,e)||!c||c.review||(!c.pct&&!isUsd(c.cur))||c.scope==='segment'||c.scope==='standalone'||
    r.fl.some(x=>x==='deal'||x==='one-off')||!iso(today)||e.filed>today||Date.parse(today)-Date.parse(e.end)>150*day)return;
  if(s?.t&&s.t!==r.t)return;
  // Screener US quarters are calendar-frame labels. Avoid reviving a
  // superseded observation if a more recent reporting period is visible.
  if(s?.q){
    const q=/^Q([1-4]) (20\d\d)$/.exec(s.q);
    const end=new Date(e.end);
    if(!q||Date.UTC(+q[2],+q[1]*3,0)>end.getTime()+45*day)return;
  }
  return e;
}

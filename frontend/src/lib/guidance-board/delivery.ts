// Current research only. Never feed an outcome that was unavailable on the
// announcement date back into a historical event score.
import type { GbChange, GbMarket, GbRecord } from './types';
import type { PeriodSeries } from '../gu-skygold-facts';
import type { DeliveryCheck } from '../delivery-checks';

export interface DeliveryBase { value:number; period:string; source:string; url:string|null; asOf:string }
export interface DeliveryStats {
  score:number|null; n:number; met:number; beat:number; miss:number;
  periods:number; confidence:'None'|'Low'|'Moderate'|'High';
}
export interface GbDelivery extends DeliveryStats {
  history?:ReturnType<typeof operatingHistory>;
  operational?:DeliveryStats;
  hurdles?:Record<string,GrowthHurdle>;
  scenarios?:Record<string,RevenueScenario>;
  priorCalls?:Record<string,{period:string;text:string;day:string;prior:string;progress:string;filed:string;update:string}[]>;
  timeline: DeliveryLine[];
  bases: Record<string,DeliveryBase>;
}
export type DeliveryLine = {
  period:string; metric:string; basis:string; unit:string;
  day:string; resultDay:string; guideUrl:string; resultUrl:string|null;
  source:string; dated:'filed'|'observed'; quote?:string; outcome?:string;
  low:number; high:number; actual:number; verdict:'Met'|'Beat'|'Missed';
  original?:[number,number]; originalDay?:string; originalUrl?:string;
  goal?:string; reported?:string;
  operational?:boolean;
  revisions?:{day:string;low:number;high:number;url:string}[];
};
export interface DeliveryFacts {
  market:GbMarket; ticker:string; asOf:string; source:string; url:string|null;
  scope:'consolidated'|'standalone'; fyEndMonth:number;
  years:PeriodSeries|null; quarters:(PeriodSeries & {eps?:(number|null)[]})|null;
}
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const iso=(s:string)=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const link=(s:unknown):s is string=>typeof s==='string'&&/^https:\/\/[^/\s]+\//i.test(s);
const quarter=(s:string)=>/^Q[1-4] FY\d\d$/.test(s);
const year=(s:string)=>/^FY\d\d$/.test(s);
const DAY=86400000;
function period(s:unknown){
  const m=/^(Q[1-4])?\s*(FY|CY)\s*['’]?(?:20)?(\d\d)$/.exec(String(s??'').trim().toUpperCase());
  return m?(m[1]?m[1]+' ':'')+m[2]+m[3]:'';
}
function verdict(low:number,high:number,actual:number,us=false):DeliveryLine['verdict']{
  // Match compareToGuide on US point guidance. Otherwise only protect
  // against floating-point noise (e.g. 120 / 100 - 1 just below 20%).
  const tolerance=us&&low===high?Math.abs(low)*0.005:1e-10*Math.max(1,Math.abs(actual));
  return actual<low-tolerance?'Missed':actual>high+tolerance?'Beat':'Met';
}
export function reviewedLine(c:DeliveryCheck): DeliveryLine {
  const high=c.upper??c.target;
  const higherIsBetter=!/^(<|<=)/.test(c.op) && !/cost|expense|debt|decline|reduction/i.test(c.metric);
  const excess=higherIsBetter&&c.actual>high&&c.unit!=='milestone';
  return {period:c.period,metric:c.metric,basis:'Reviewed disclosure',unit:c.unit,
    day:c.before.day,guideUrl:c.before.url+'#page='+c.before.page,quote:c.before.anchor,
    resultDay:c.after.day,resultUrl:c.after.url+'#page='+c.after.page,outcome:c.after.anchor,
    low:c.target,high,actual:c.actual,goal:c.goal,reported:c.reported,
    verdict:c.met?(excess?'Beat':'Met'):'Missed',source:'Exchange filing',dated:'filed'};
}

// Only use completed quarterly pairings produced by the SEC release reader.
// It matches the prior release to the reporting quarter before storing actuals.
const usFields:Record<string,[string,string]> = {
  revenue:['Revenue','usd'],net_income:['Net income','usd'],operating_income:['Operating income','usd'],
  operating_margin:['Operating margin','pct'],gross_margin:['Gross margin','pct'],eps:['EPS','usd_share'],
};
const sec=(s:unknown):s is string=>typeof s==='string'&&/^https:\/\/(?:www\.)?sec\.gov\/Archives\//i.test(s);
export function usLines(input:unknown):{ticker:string;line:DeliveryLine}[] {
  const r=input as Record<string,any>;
  const t=r?.ticker, print=period(r?.fiscal_label??r?.quarter);
  const pair=r?.vs_guide;
  const url=[r?.release_url,r?.filing_url,r?.source_url].find(sec);
  if(!t||typeof t!=='string'||!url||!iso(r.filing_date)||!quarter(print)||!Array.isArray(pair?.for_quarter))return [];
  const out:{ticker:string;line:DeliveryLine}[]=[];
  for(const g of pair.for_quarter){
    const field=usFields[g?.metric];
    if(!field||field[1]!==g.unit||g.period!=='quarter'||g.refused||!['beat','in-line','missed'].includes(g.compare?.verdict))continue;
    if(g.basis!=='gaap'&&!(g.metric==='eps'&&g.basis==='adjusted')&&!(g.metric==='revenue'&&g.basis==null))continue;
    if(g.metric==='eps'&&pair.split_factor)continue;
    const at=period(g.guided_for_label);
    if((at!==print && !(g.guided_for_label===print.slice(0,2)||g.guided_for_label==='next quarter'))
      ||!sec(g.source_url)||g.source_url===url||!iso(g.guided_on)||g.guided_on!==pair.prior_filing_date)continue;
    const elapsed=(Date.parse(r.filing_date)-Date.parse(g.guided_on))/DAY;
    if(elapsed<35||elapsed>165||iso(r.period_end)&&(r.period_end<=g.guided_on||r.period_end>r.filing_date))continue;
    const {guide_low:a,guide_high:b,actual:v,guide_mid:mid}=g;
    if(!finite(a)||!finite(b)||!finite(v)||!finite(mid)||b<a||Math.abs((a+b)/2-mid)>1e-6*Math.max(1,Math.abs(mid)))continue;
    if(g.metric==='revenue'&&(a<=0||v<=0||v/mid>10||v/mid<0.1))continue;
    const divisor=g.unit==='usd'?1e6:1;
    const basis=g.basis==='adjusted'?'Adjusted':g.basis==='gaap'?'GAAP':'Reported';
    out.push({ticker:t.toUpperCase(),line:{
      metric:field[0],basis,period:print,unit:g.unit==='usd'?'$M':g.unit==='pct'?'%':'$/share',
      day:g.guided_on,guideUrl:g.source_url,resultDay:r.filing_date,resultUrl:url,source:'SEC release',dated:'filed',
      low:a/divisor,high:b/divisor,actual:v/divisor,verdict:verdict(a,b,v,true),
    }});
  }
  return out;
}

const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// Avoid guessing how a US retail fiscal year is named. With no filing-level
// fiscal label, use calendar-aligned US periods and Indian March fiscal years.
function fiscal(s:string,f:DeliveryFacts){
  const p=period(s);
  if(!p||!(quarter(p)||year(p)||f.market==='US'&&/^(Q[1-4] )?CY\d\d$/.test(p)))return null;
  if(f.fyEndMonth!==(f.market==='IN'?3:12))return null;
  const q=p.startsWith('Q')?Number(p[1]):0;
  const end=new Date(Date.UTC(2000+Number(p.slice(-2)),f.fyEndMonth-(q?3*(4-q):0),0));
  return {p,end:end.toISOString().slice(0,10),series:q?f.quarters:f.years,month:months[end.getUTCMonth()],y:end.getUTCFullYear()};
}
function scale(c:GbChange,m:GbMarket){
  if(c.pct)return c.u==='%'?1:null;
  if(m==='IN'&&/^(₹|Rs\.?|INR)$/i.test(c.cur))return /^(Cr|crores?)$/i.test(c.u)?1:c.u==='L Cr'?100000:null;
  if(m==='US'&&/^(\$|USD|US\$)$/i.test(c.cur))return /^(M|mn|million)$/i.test(c.u)?1:/^(B|bn|billion)$/i.test(c.u)?1000:c.u==='K'?0.001:null;
  return null;
}
function seriesMatch(c:GbChange,f:DeliveryFacts){
  if(c.review||!['REVENUE','REVENUE_GROWTH','NET_PROFIT'].includes(c.m))return null;
  if(c.scope!==f.scope&&!(c.scope==='unspecified'&&f.market==='US'&&c.basis==='GAAP'))return null;
  if(!['GAAP','REPORTED','UNSTATED'].includes(c.basis??'')||f.market==='US'&&c.basis==='UNSTATED')return null;
  if(c.pct&&!c.yoy||!c.pct&&c.m==='REVENUE_GROWTH')return null;
  if(/\b(organic|constant.currency|segment|domestic|export\w*|pro.forma|adjusted|non.gaap|cagr|qoq|run.rate|at least|more than|up to|less than|around|approximately|exclud\w*|subsidiar\w*)\b/i.test(c.quote??''))return null;
  return observedSeries(c,f);
}
function observedSeries(c:GbChange,f:DeliveryFacts){
  const fy=fiscal(c.per,f),factor=scale(c,f.market);
  if(!fy?.series||!Array.isArray(fy.series.labels)||!factor)return null;
  const s=fy.series,arr=c.m==='NET_PROFIT'?s.pat:s.sales;
  const value=(label:string)=>{
    const i=s.labels.indexOf(label);
    return i<0||s.labels.lastIndexOf(label)!==i?null:arr?.[i];
  };
  const last=value(fy.month+' '+(fy.y-1)),current=value(fy.month+' '+fy.y);
  const metric=(c.m==='NET_PROFIT'?'Net income':'Revenue')+(c.pct?' growth YoY':'');
  const actual=!finite(current)?null:!c.pct?current:finite(last)&&last>0?(current/last-1)*100:null;
  const unit=c.pct?'%':f.market==='IN'?'₹ Cr':'$M';
  return {fy,last,actual,metric,unit,factor};
}

export type GrowthHurdle = {
  period:string; unit:string; scope:string; through:string; quarters:number; asOf:string; source:string; url:string|null;
  low:number; high:number; target:number; ytd:number; achieved:number; remaining:number; runRate:number; previous:number;
  requiredGrowth:number; currentGrowth:number; historicalShare:number|null; seasons:number; peak:number;
  rating:'Comfortably achievable'|'Achievable'|'Demanding'|'Highly demanding'|null;
};

// Use completed quarters only. Never infer a missing quarter from a trailing
// total. The prior fiscal year must reconcile with the annual statement.
function growthHurdle(c:GbChange,f:DeliveryFacts,x:NonNullable<ReturnType<typeof seriesMatch>>,today:string):GrowthHurdle|null {
  const {fy,factor,last}=x,s=f.quarters;
  if(!s||!Array.isArray(s.labels)||!finite(last)||last<=0||fy.p.startsWith('Q')||
    !['REVENUE','REVENUE_GROWTH'].includes(c.m)||today>fy.end||Date.parse(today)-Date.parse(f.asOf)>100*DAY)return null;
  const amount=(n:number)=>c.pct?last*(1+n/100):n*factor;
  const low=amount(c.a[0]),high=amount(c.a[1]),target=(low+high)/2;
  if(!finite(target)||low<=0||target/last<0.1||target/last>10)return null;
  const quarter=(yearsAgo:number,index:number)=>{
    const date=new Date(Date.UTC(fy.y-yearsAgo,f.fyEndMonth-3*(3-index),0));
    const label=months[date.getUTCMonth()]+' '+date.getUTCFullYear(),i=s.labels.indexOf(label);
    const v=s.sales?.[i];
    return {label,end:date.getTime(),v:i>=0&&i===s.labels.lastIndexOf(label)&&date.getTime()<Date.parse(f.asOf)&&finite(v)&&v>0?v:null};
  };
  const cur=[0,1,2,3].map(q=>quarter(0,q)),n=cur.findIndex(q=>q.v==null);
  if(n<1||cur.slice(n).some(q=>q.v!=null)||Date.parse(today)-cur[n].end>100*DAY)return null;
  const ytd=cur.slice(0,n).reduce((a,q)=>a+q.v!,0);
  const prior:{elapsed:number;remaining:number;total:number;peak:number}[]=[];
  for(let i=1;i<=3;i++){
    const qs=[0,1,2,3].map(q=>quarter(i,q).v);
    if(!qs.every(finite))break;
    const total=qs.reduce((a,b)=>a+b,0),elapsed=qs.slice(0,n).reduce((a,b)=>a+b,0);
    if(!finite(total)||total<=elapsed||i===1&&Math.abs(total-last)>0.02*last)break;
    prior.push({elapsed,total,remaining:total-elapsed,peak:Math.max(...qs)});
  }
  if(!prior.length)return null;
  const previous=prior[0].remaining,remaining=Math.max(0,target-ytd),runRate=remaining/(4-n);
  const requiredGrowth=100*(remaining/previous-1),currentGrowth=100*(ytd/prior[0].elapsed-1);
  const achieved=100*ytd/target,peak=Math.max(...prior.map(y=>y.peak));
  const historicalShare=prior.length>=2?prior.reduce((sum,y)=>sum+100*y.elapsed/y.total,0)/prior.length:null;
  // A relative workload assessment, never a likelihood forecast.
  const gap=requiredGrowth-currentGrowth;
  const rating=historicalShare==null?null:gap>20||runRate>1.25*peak?'Highly demanding':
    gap>5||runRate>peak?'Demanding':gap<=-10&&achieved>=historicalShare?'Comfortably achievable':'Achievable';
  return {period:fy.p,unit:f.market==='IN'?'₹ Cr':'$M',scope:f.scope,through:cur[n-1].label,quarters:n,asOf:f.asOf,
    source:f.source,url:link(f.url)?f.url:null,low,high,target,ytd,achieved,remaining,runRate,previous,requiredGrowth,currentGrowth,
    historicalShare,seasons:prior.length,peak,rating};
}

// A stated full-year *growth* range does not, by itself, identify a YoY
// denominator. This helper returns only the published range, never a base.
const incompatible = /\b(?:organic|constant[- ]currenc\w*|constant fx|cc|segment|vertical|acquisition|merger|net of|underlying|domestic|export\w*|pro[- ]forma|adjusted|non[- ]gaap|cagr|qoq|run[- ]rate|at least|more than|up to|less than|around|approximately|roughly|about|over \d|exclud\w*|includ\w*|subsidiar\w*|quarterly|q[1-4]|h[12]|half[- ]year|per unit|volume|if|unless|subject to|may|could|aim|aspir\w*|potential|withdraw\w*|contingent)\b|[+~≈<>≤≥?]/i;
function plainAnnual(c:GbChange) {
  if(c.review||!year(c.per)||!['UNSTATED','REPORTED','GAAP'].includes(c.basis??'UNSTATED')||
    c.scope==='segment'||!c.quote||incompatible.test(c.quote)||!c.a.every(finite)||c.a[1]<c.a[0])return false;
  const years=new Set(Array.from(c.quote.matchAll(/\b(?:FY|fiscal(?: year)?)[ '’]*(?:20)?(\d\d)\b/gi),m=>'FY'+m[1]));
  return years.size===1&&years.has(c.per)&&/\b(?:revenue|sales|turnover|top[- ]line)\b/i.test(c.quote);
}
export function annualGrowthRange(c?:GbChange):[number,number]|null {
  if(!c||!c.pct||c.u!=='%'||c.m!=='REVENUE_GROWTH'||!plainAnnual(c)||
    !/\b(?:(?:revenue|sales|turnover|top[- ]line) growth|growth in (?:revenue|sales|turnover))\b/i.test(c.quote!)||
    c.a[0]<=-100)return null;
  const rates=Array.from(c.quote!.matchAll(/\b(\d+(?:\.\d+)?)\s*%/g),m=>Number(m[1]));
  return c.a.every(n=>rates.includes(n))?[...c.a]:null;
}

export type RevenueScenario = GrowthHurdle & {
  priorYear:string; priorSales:number; assumption:string; implied:[number,number];
};

// A company may disclose an annual amount AND rounded growth without
// identifying the accounting scope. Require both endpoints to reconcile
// to the same previous FY. This still does not prove reporting scope.
function confirmsAmount(c:GbChange,last:number,factor:number) {
  if(c.m!=='REVENUE'||c.pct||!c.quote||c.a[0]<=0||c.a[0]===c.a[1])return false;
  const q=c.quote.replace(/,/g,'');
  const amounts=Array.from(q.matchAll(/\b(\d+(?:\.\d+)?)\b/g),m=>Number(m[1]));
  if(!c.a.every(n=>amounts.includes(n)))return false;
  const rate=/(?:growth of\s+|Revenue\s*\([^)]*YoY growth\)\s*\()(\d+(?:\.\d+)?)\s*%\s*(?:to|[-–—])\s*(\d+(?:\.\d+)?)\s*%\s*(?:over the year|YoY growth|year[- ]on[- ]year)/gi;
  const pairs=[...q.matchAll(rate)];
  if(pairs.length!==1||/\b(?:EBITDA?|profit|margin|debt|capex|PAT|PBT)\b/i.test(q.slice(0,pairs[0].index)))return false;
  return c.a.every((a,i)=>{
    const text=pairs[0][i+1],step=10**(text.split('.')[1]?.length??0);
    return Math.round((a*factor/last-1)*100*step)===Math.round(Number(text)*step);
  });
}

// Model only the arithmetic of an explicit full-year revision in a primary
// disclosure. This separate channel never feeds an outcome or scoring base.
function annualScenario(r:GbRecord,c:GbChange,f:DeliveryFacts,today:string):RevenueScenario|null {
  if(f.market!=='IN'||r.src.primary!==true||r.review?.length||r.k!=='RAISE'||!c.b||!plainAnnual(c)||
    !link(f.url)||f.asOf<r.d||!['REVENUE','REVENUE_GROWTH'].includes(c.m))return null;
  if(!c.b.every(finite)||c.b[0]>c.b[1]||c.a[0]<c.b[0]||c.a[1]<c.b[1]||
    c.a[0]+c.a[1]<=c.b[0]+c.b[1])return null;
  const unspecified=!c.scope||c.scope==='unspecified';
  if(unspecified?f.scope!=='consolidated':c.scope!==f.scope)return null;
  if(c.pct&&!annualGrowthRange(c))return null;
  const x=observedSeries(c,f);
  if(!x||!finite(x.last)||x.last<=0||r.d>=x.fy.end||(!c.pct&&!confirmsAmount(c,x.last,x.factor)))return null;
  const h=growthHurdle(c,f,x,today);
  if(!h)return null;
  const assumptions:string[]=[];
  if(unspecified)assumptions.push('The disclosure does not specify reporting scope. This calculation assumes consolidated sales.');
  if(c.pct&&!c.yoy)assumptions.push('The growth comparison is unstated. This calculation uses the previous fiscal year.');
  if(!c.pct)assumptions.push('Both endpoints match the published growth range after rounding.');
  if(!assumptions.length)return null;
  return {...h,rating:null,priorYear:'FY'+String(x.fy.y-1).slice(-2),priorSales:x.last,
    assumption:assumptions.join(' '),implied:[100*(h.low/x.last-1),100*(h.high/x.last-1)]};
}

export function recordsDelivery(records:readonly GbRecord[],f:DeliveryFacts,today:string):{bases:GbDelivery['bases'];lines:DeliveryLine[];hurdles?:Record<string,GrowthHurdle>;scenarios?:Record<string,RevenueScenario>} {
  const bases:GbDelivery['bases']={}, lines:DeliveryLine[]=[],hurdles:Record<string,GrowthHurdle>={},scenarios:Record<string,RevenueScenario>={};
  if(!iso(f.asOf)||f.asOf>today)return {bases,lines};
  for(const r of records){
    if(r.t!==f.ticker||r.m!==f.market||!iso(r.d)||r.d>today||r.k==='UNSURE'||!link(r.src.u))continue;
    const guideUrl=r.src.u;
    const candidates:GrowthHurdle[]=[];
    r.ch.forEach((c,i)=>{
      const x=seriesMatch(c,f);
      if(!x||r.d>=x.fy.end||!finite(c.a[0])||!finite(c.a[1])||c.a[1]<c.a[0])return;
      const {fy,last,actual,metric,unit,factor}=x;
      const low=c.a[0]*factor,high=c.a[1]*factor;
      if(!c.pct&&c.m==='REVENUE'&&low<=0)return;
      if(!c.pct&&finite(last)&&last>0&&Date.UTC(fy.y-1,months.indexOf(fy.month)+1,0)<Date.parse(f.asOf)){
        bases[r.id+':'+i]={value:last/factor,period:fy.month+' '+(fy.y-1),asOf:f.asOf,source:f.source,url:f.url};
      }
      if(!r.review?.length){
        const h=growthHurdle(c,f,x,today);
        if(h)candidates.push(h);
      }
      if(!finite(actual)||Date.parse(today)-Date.parse(fy.end)>1096*DAY||f.asOf<=fy.end||!c.pct&&c.m==='REVENUE'&&(actual<=0||actual/high<0.1||actual/low>10))return;
      lines.push({period:f.market==='US'?fy.p.replace('CY','FY'):fy.p,metric,unit,basis:f.market==='US'?'GAAP':f.scope,day:r.d,resultDay:f.asOf,guideUrl,
        quote:c.quote,resultUrl:f.url,source:f.source,dated:'observed',low,high,actual,verdict:verdict(low,high,actual,f.market==='US')});
    });
    if(candidates.length===1)hurdles[r.id]=candidates[0];
    if(!candidates.length&&f.market==='IN'){
      const sales=r.ch.filter(c=>c.m==='REVENUE'||c.m==='REVENUE_GROWTH');
      if(sales.length===1){
        const h=annualScenario(r,sales[0],f,today);
        if(h)scenarios[r.id]=h;
      }
    }
  }
  return {bases,lines,...(Object.keys(hurdles).length?{hurdles}:{}),...(Object.keys(scenarios).length?{scenarios}:{})};

}

// One final target per period, measure and accounting basis. Reiterations
// contribute no additional votes. Disagreeing same-day guides stay unscored.
export function summarizeDelivery(lines:readonly DeliveryLine[],today:string,bases:GbDelivery['bases']={}):GbDelivery {
  const cutoff=new Date(Date.parse(today)-1096*DAY).toISOString().slice(0,10);
  const groups=new Map<string,DeliveryLine[]>();
  for(const x of lines){
    if(!iso(x.day)||!iso(x.resultDay)||x.day>=x.resultDay||x.resultDay>today||x.resultDay<cutoff||
      !link(x.guideUrl)||(x.resultUrl!==null&&!link(x.resultUrl))||!period(x.period)||!x.metric||!x.unit||!['Beat','Met','Missed'].includes(x.verdict)||![x.low,x.high,x.actual].every(finite)||x.low>x.high)continue;
    const k=[x.period,x.metric,x.basis==='Reported'&&x.metric==='Revenue'?'GAAP':x.basis,x.unit].join('|');
    const arr=groups.get(k)??[];
    arr.push(x);groups.set(k,arr);
  }
  const timeline:DeliveryLine[]=[];
  for(const items of groups.values()){
    const sorted=items.sort((a,b)=>a.day.localeCompare(b.day)||Number(a.dated==='filed')-Number(b.dated==='filed'));
    const first=sorted[0],last=sorted[sorted.length-1];
    if(items.some(x=>x.day===last.day&&(x.low!==last.low||x.high!==last.high||
      x.dated===last.dated&&x.actual!==last.actual)))continue;
    const line={...last};
    delete line.original;delete line.originalDay;delete line.originalUrl;
    if(first.day<last.day&&!items.some(x=>x.day===first.day&&(x.low!==first.low||x.high!==first.high))){
      line.original=[first.low,first.high];line.originalDay=first.day;line.originalUrl=first.guideUrl;
    }
    // Keep distinct earlier published targets, never a second vote for a repetition.
    const revisions:NonNullable<DeliveryLine['revisions']>=[];
    for(const x of sorted){
      if(items.some(y=>y.day===x.day&&(x.low!==y.low||x.high!==y.high)))continue;
      const prior=revisions[revisions.length-1];
      if(!prior||prior.low!==x.low||prior.high!==x.high)
        revisions.push({day:x.day,low:x.low,high:x.high,url:x.guideUrl});
    }
    if(revisions.length>1)line.revisions=revisions;
    line.operational=line.unit==='milestone'||!/(?:^|\b)(revenue|net income|net profit|EPS|operating income|EBITDA|margin|return on assets|other income)(?:\b|$)/i.test(line.metric);
    timeline.push(line);
  }
  timeline.sort((a,b)=>b.resultDay.localeCompare(a.resultDay)||b.day.localeCompare(a.day)||a.metric.localeCompare(b.metric));
  const recent=new Set([...new Set(timeline.filter(x=>/^Q/.test(x.period)).map(x=>x.period))].slice(0,12));
  const selected=timeline.filter(x=>!/^Q/.test(x.period)||recent.has(x.period));
  function stats(group:DeliveryLine[]):DeliveryStats{
    const n=group.length,periods=new Set(group.map(x=>x.period)).size;
    const miss=group.filter(x=>x.verdict==='Missed').length,beat=group.filter(x=>x.verdict==='Beat').length;
    return {n,periods,met:n-miss,beat,miss,score:n?Math.round(100*(n-miss+1)/(n+2)):null,
      confidence:!periods?'None':periods<4?'Low':periods<8?'Moderate':'High'};
  }
  return {...stats(selected.filter(x=>!x.operational)),operational:stats(selected.filter(x=>x.operational)),timeline:selected,bases};
}

// A small, auditable view of already stored quarters. Keep gaps, and never
// substitute net income for missing operating profit.
export function operatingHistory(f:DeliveryFacts,today:string) {
  const s=f.quarters;
  if(!s||!Array.isArray(s.labels)||!iso(f.asOf)||f.asOf>today)return;
  const rows=s.labels.flatMap((label,i)=>{
    const parts=label.split(' '),m=months.indexOf(parts[0]),rev=s.sales?.[i],op=s.op?.[i];
    if(m<0||parts.length!==2||!/^20\d\d$/.test(parts[1])||s.labels.indexOf(label)!==s.labels.lastIndexOf(label))return [];
    const end=Date.UTC(Number(parts[1]),m+1,0);
    if(end>=Date.parse(f.asOf)||Date.parse(today)-end>1096*DAY||!finite(rev)||rev<=0)return [];
    // Only the Indian quarterly table carries EPS in rupees. Keep its
    // reported PAT and EPS side by side, including negative values.
    const earnings=f.market==='IN'&&s.eps?.length===s.labels.length&&s.pat?.length===s.labels.length
      &&finite(s.eps[i])&&finite(s.pat[i])?{eps:s.eps[i],pat:s.pat[i]}:{};
    return [{label,end,rev,margin:finite(op)?Math.round(1000*op/rev)/10:null,...earnings}];
  }).sort((a,b)=>a.end-b.end).slice(-8);
  if(rows.length>=2)return {scope:f.scope,source:f.source,url:link(f.url)?f.url:null,asOf:f.asOf,rows};
  return undefined;
}

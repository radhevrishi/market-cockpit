import {marginDeltaOf,type TgItem} from './core';
import {facilityRead,orderRead,type developments} from './investigation';
import type {CupidCapex,CupidGuide} from './next-cupid';
import type {SinceAdded} from './since-added';

type Category='prom'|'fii'|'dii';
type ShareSeries={h:string[]} & Record<Category,(number|null)[]>;
export const owners={prom:'Promoter',fii:'FII',dii:'DII'} as const;
const quarter=(s:string)=>{
  const match=/^(Mar|Jun|Sep|Dec) (\d{4})$/.exec(s);
  return match?Number(match[2])*4+['Mar','Jun','Sep','Dec'].indexOf(match[1]):NaN;
};
/** Compare exactly adjacent quarters, keeping a missing cell unknown. */
export function holdingChanges(s:ShareSeries|null|undefined) {
  if(!Array.isArray(s?.h)) return null;
  const i=s.h.length-1, asOf=s.h[i], prev=s.h[i-1];
  if(!Number.isFinite(quarter(asOf)))return null;
  const prior=quarter(asOf)-quarter(prev)===1?prev:null;
  const values=(Object.keys(owners) as Category[]).map(k=>{
    const col=s[k];
    const v=(j:number)=>{const a=col?.[j];return col?.length===s.h.length&&a!=null&&a>=0&&a<=100&&Number.isFinite(a)?a:null};
    const now=v(i), before=prior?v(i-1):null;
    return {name:owners[k],now,delta:now==null||before==null?null:Math.round((now-before)*100)/100};
  });
  return {asOf,prior,values};
}

export const validDay=(v:unknown):v is string=>typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
type Excerpt={day:string;line:string;url:string|null};
export type CreditChange=Excerpt&{action:'Upgrade'|'Downgrade'};
export interface CompanyChanges {
  holdings:ReturnType<typeof holdingChanges>;
  guidance:Excerpt|null;
  capex:Excerpt|null;
  rating:CreditChange|null;
}
const source=(url:unknown)=>typeof url==='string'&&/^https?:\/\//i.test(url)?url:null;
export function ratingChange(day:string,line:string,url:unknown):CreditChange|null{
  if(!validDay(day) || !/\bratings?\b/i.test(line) || !/\b(?:credit|CRISIL|ICRA|CARE ratings|India Ratings|Acuit[eé]|Fitch|Moody.s|S&P|bank facilities)\b/i.test(line))return null;
  if(/\b(?:no|not|never|may|could|would|expected|proposed|potential|possible|outlook|if|watch|analyst)\b/i.test(line))return null;
  const up=/\bupgrade(?:d)?\b/i.test(line), down=/\bdowngrade(?:d)?\b/i.test(line);
  if(up===down)return null;
  return {day,line:line.slice(0,420),url:source(url),action:up?'Upgrade':'Downgrade'};
}

/** Uses only already-fetched ledgers. Keep a withdrawal visible even if the earlier statement is more detailed. */
export function companyChanges(today:string, holdings:CompanyChanges['holdings'],rating:CreditChange|null,guides:(CupidGuide&{url?:string})[],capex:(CupidCapex&{url?:string})[]):CompanyChanges {
  const latest=<T extends {date:string}>(xs:T[])=>xs.filter(a=>validDay(a?.date)&&a.date<=today).sort((a,b)=>b.date.localeCompare(a.date))[0];
  const g=latest(guides.filter(x=>x?.withdrawn || typeof x?.statement==='string'&&x.statement.trim()));
  const c=latest(capex.filter(x=>x?.headline||x?.text));
  return {holdings,rating:rating&&rating.day<=today?rating:null,
    guidance:g?{day:g.date,line:[g.withdrawn?'Withdrawn':g.revision,g.period,g.statement?.slice(0,360)].filter(Boolean).join(' · '),url:source(g.url)}:null,
    capex:c?{day:c.date,line:[c.stage,(c.headline||c.text).slice(0,320)].filter(Boolean).join(' · '),url:source(c.url)}:null};
}
export function materiality(history:ReturnType<typeof developments>,extra:CompanyChanges|undefined,asOf:string) {
  // One reason per signal. Adverse changes count equally. Don't promote a target or unverified order.
  const signals=new Set<string>();
  const fresh=(d:string|null|undefined)=>validDay(d)&&d<=asOf&&Date.parse(asOf)-Date.parse(d)<=90*86400000;
  for(const {report:x,review,issue} of history){
    if(x.evidence!=='official'||!fresh(x.eventDate))continue;
    if(issue)signals.add('Adverse update or revision');
    if(review||issue)continue;
    if(x.kind==='ORDERS'&&(orderRead(x).ratio??0)>=10)signals.add('Order ≥ 10% of annual sales');
    if(x.kind==='CAPACITY'&&facilityRead(x.quote||'').commissioned)signals.add('Commissioned capacity');
  }
  const last=history[history.length-1]?.report;
  if(last&&fresh(last.sessionDate)&&(last.factsSource==='screener'||last.evidence==='official')){
    const f=last.facts;
    if(Math.abs(f.revenueYoY??0)>=25)signals.add('Sales moved ≥ 25%');
    if(Math.abs(f.patYoY??0)>=40||/swung to a loss/i.test(last.factsNote??''))signals.add('Earnings swing');
    if(Math.abs(marginDeltaOf(f)??0)>=2-1e-8)signals.add('Margin moved ≥ 2 pp');
  }
  if(extra?.rating&&fresh(extra.rating.day))signals.add('Credit '+extra.rating.action.toLowerCase());
  if(extra?.holdings?.values.some(v=>Math.abs(v.delta??0)>=1)){
    const index=quarter(extra.holdings.asOf);
    const end=Date.UTC(Math.floor(index/4),(index%4+1)*3,0);
    if(end<=Date.parse(asOf)&&Date.parse(asOf)-end<=180*86400000)signals.add('Stake moved ≥ 1 pp');
  }
  return [...signals];
}

export function sinceSummary(moves:(SinceAdded|null|undefined)[]){
  const p=moves.flatMap(x=>x&&x.sessions>0&&Number.isFinite(x.pct)?[x.pct]:[]).sort((a,b)=>a-b);
  if(!p.length)return null;
  const n=p.length, mid=Math.floor(n/2);
  return {n,avg:Math.round(p.reduce((a,b)=>a+b,0)/n*10)/10,
    median:n%2?p[mid]:Math.round((p[mid-1]+p[mid])*50)/100,up:p.filter(v=>v>0).length,best:p[n-1],worst:p[0]};
}

import {dbQuery} from '../db';
import {forensicLender} from '../forensic-risk';
import {REV,quarterLabelForEnd,qLabel,qShift} from '../screener/sec-assemble';
import type {ScreenRow} from '../screener/types';
import {tickerToCik} from '../us-edgar';
import {researchFor,type QuarterSupport} from './research';
import type {GbRow} from './types';

// Current snapshot evidence only. These values can be restated after a
// release, so never attach them to a ledger record or an event-time study.
export interface SecFrame {issuer:string; key:string; cell:unknown; asof:string}
const day=86400000;
const span=(from:string,to:string)=>(Date.parse(to)-Date.parse(from))/day;
const iso=(s:unknown):s is string=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const income='NetIncomeLoss',eps='EarningsPerShareDiluted',op='OperatingIncomeLoss';
const concepts=[...REV.filter(x=>x!=='RevenuesNetOfInterestExpense'),income,eps,op];
const key=(tag:string,q:string)=>'us-gaap/'+tag+'/'+(tag===eps?'USD-per-shares':'USD')+'/'+q;
const issuer=(r:GbRow)=>/^https:\/\/(?:www\.)?sec\.gov\/Archives\/edgar\/data\/0*(\d+)\/\d{18}\/[\w.-]+(?:[?#].*)?$/i.exec(r.src.u??'')?.[1];
function periods(s:ScreenRow){
  const q=/^Q([1-4]) (20\d\d)$/.exec(s.q??'');
  return q?[0,-4,-1,-5].map(i=>qLabel(qShift({y:+q[2],q:+q[1]},i))):[];
}
function eligible(r:GbRow,s:ScreenRow|undefined,today:string):s is ScreenRow{
  const c=r.ch[r.head];
  return r.m==='US'&&r.k==='RAISE'&&!r.newer&&!r.research?.expired&&!!c&&!c.review&&!!c.b&&
    c.scope!=='standalone'&&c.scope!=='segment'&&(c.pct||c.cur==='$')&&!r.fl.some(f=>f==='deal'||f==='one-off')&&
    iso(r.d)&&iso(today)&&r.d<=today&&span(r.d,today)<120&&!!issuer(r)&&r.src.primary!==false&&
    !!s&&s.t===r.t&&!!periods(s).length&&finite(s.revQYoY);
}

type Entry={value:number;start:string;end:string};
const same=(a:Entry,b:Entry)=>a.start===b.start&&a.end===b.end;
const isYear=(a:Entry,b:Entry)=>[span(b.start,a.start),span(b.end,a.end)].every(n=>n>=356&&n<=374);

// No fiscal year minus three quarters, mixed concepts, margins based on
// loss percentages, or denominator substitutions. Reconcile the chosen
// revenue pair to the displayed listing even after SEC ticker validation.
export function quarterSupport(r:GbRow,s:ScreenRow|undefined,today:string,cik:number|null,frames:readonly SecFrame[]):QuarterSupport|undefined{
  if(!eligible(r,s,today)||!cik||issuer(r)!==String(cik))return;
  const [now,prior,previous,before]=periods(s);
  const items=new Map<string,Entry>();
  for(const f of frames){
    const x=f.cell;
    if(f.issuer!==String(cik)||!iso(f.asof)||f.asof>today||span(f.asof,today)>15||!Array.isArray(x)||
       !finite(x[0])||!iso(x[1])||!iso(x[2])||x[2]>=f.asof||span(x[1],x[2])<80||span(x[1],x[2])>100||
       !f.key.endsWith('/'+quarterLabelForEnd(x[2])))continue;
    if(items.has(f.key))return;
    items.set(f.key,{value:x[0],start:x[1],end:x[2]});
  }
  const get=(tag:string,q:string)=>items.get(key(tag,q));
  const candidates=REV.flatMap(tag=>{
    const a=get(tag,now),b=get(tag,prior);
    return a&&b&&a.value>0&&b.value>0&&isYear(a,b)?[{a,b,tag}]:[];
  }).sort((u,v)=>v.a.value-u.a.value);
  const sales=candidates[0];
  if(!sales||sales.a.end>=r.d||span(sales.a.end,r.d)>105||span(sales.a.end,today)>150||
     Math.abs(100*(sales.a.value/sales.b.value-1)-s.revQYoY!)>0.051||
     candidates.some(v=>v.a.value===sales.a.value&&v.b.value!==sales.b.value))return;
  const aligned=(tag:string,q:string,ref:Entry)=>{
    const x=get(tag,q);
    return x&&same(x,ref)?x.value:null;
  };
  const out:QuarterSupport={url:'https://data.sec.gov/api/xbrl/companyfacts/CIK'+String(cik).padStart(10,'0')+'.json',end:sales.a.end,priorEnd:sales.b.end};
  const a=aligned(op,now,sales.a),b=aligned(op,prior,sales.b);
  if(finite(a)&&finite(b)&&!forensicLender(s.sec,s.ind)&&!/insurance|real estate investment trust|\bREIT\b/i.test(s.ind??'')){
    const rounded=(n:number,d:number)=>Math.round(n/d*10000)/100;
    out.margin={now:rounded(a,sales.a.value),prior:rounded(b,sales.b.value)};
  }
  // Loss-to-profit comparisons have no growth percentage. As in India,
  // both EPS and net income must turn positive in two consecutive quarters.
  const prev=get(sales.tag,previous),beforePrev=get(sales.tag,before);
  const positive=(q:string,x:Entry,sign:number)=>[eps,income].every(tag=>{
    const v=aligned(tag,q,x);return finite(v)&&v*sign>0;
  });
  if(!finite(s.epsQYoY)&&prev&&beforePrev&&prev.value>0&&beforePrev.value>0&&isYear(prev,beforePrev)&&
    span(prev.end,sales.a.start)===1&&span(beforePrev.end,sales.b.start)===1&&
    positive(now,sales.a,1)&&positive(prior,sales.b,-1)&&positive(previous,prev,1)&&positive(before,beforePrev,-1)){
    out.turn='SEC diluted EPS $'+get(eps,prior)!.value+' → $'+get(eps,now)!.value+' at '+sales.a.end+
      '. Both GAAP EPS and net income turned positive YoY in two consecutive quarters. Half credit. No percentage on a loss.';
  }
  return out.margin||out.turn?out:undefined;
}

async function cached(keys:string[],ids:string[]){
  return dbQuery<SecFrame>(`
    SELECT e.key AS issuer,f.key,e.value AS cell,
           to_char(f.fetched_at AT TIME ZONE 'America/New_York','YYYY-MM-DD') AS asof
      FROM sec_frame_cache f CROSS JOIN LATERAL jsonb_each(f.data) e
      WHERE f.key=ANY($1::text[]) AND e.key=ANY($2::text[])`,[keys,ids]);
}
export async function attachUsQuarterEvidence(rows:GbRow[],snap:Map<string,ScreenRow>,today:string,built?:string,
    read=cached,lookup=tickerToCik):Promise<boolean>{
  if(!built||!Number.isFinite(Date.parse(built))||span(built.slice(0,10),today)>5)return false;
  const eligibleRows=rows.filter(r=>eligible(r,snap.get(r.t),today)&&r.research?.parts.some(p=>
    (p.name==='Margin'||p.name==='Earnings')&&p.points==null));
  if(!eligibleRows.length)return true;
  try{
    const wanted=eligibleRows.slice(0,250);
    const periodsNeeded=[...new Set(wanted.flatMap(r=>periods(snap.get(r.t)!)))];
    if(periodsNeeded.length>12)return false;
    const ids=[...new Set(wanted.map(r=>issuer(r)!))];
    // tickerToCik shares one SEC directory read across all callers for 24h.
    const [data,verified]=await Promise.all([read(periodsNeeded.flatMap(q=>concepts.map(tag=>key(tag,q))),ids),
      Promise.all(wanted.map(r=>lookup(r.t)))]);
    if(!data.length)return false;
    const byIssuer=new Map<string,SecFrame[]>();
    for(const f of data){
      if(!byIssuer.has(f.issuer))byIssuer.set(f.issuer,[]);
      byIssuer.get(f.issuer)!.push(f);
    }
    wanted.forEach((r,i)=>{
      const s=snap.get(r.t);
      const support=quarterSupport(r,s,today,verified[i],byIssuer.get(issuer(r)!)??[]);
      if(support)r.research=researchFor(r,s,today,r.research?.peer??null,built,support);
    });
    return eligibleRows.length===wanted.length;
  }catch{return false;}
}

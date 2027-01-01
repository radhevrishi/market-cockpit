import {rubric,type Criterion} from './call-coverage';
import {inCallWindow} from './call-window';
import {withManagementGuides} from './call-management-guides';
import {automaticPromises} from './automatic-promises';
import type {CallScan} from './call-brief';
import type {Ledger} from './delivery-checks';
import {isSecondary} from './call-secondary';
import {previousQuarter} from './results-filing-precision';
import {trackingRecords,isPastOrQuestion,outlookWording,canScoreGuidance} from './promise-review';
import {isCallQuestion} from './call-brief';
import {numericGuidance} from './call-numbers';
import type {BookMarket,BookRow} from './results-book';
import type {ExtractedGuidance as Guide} from './guidance-docs-types';
import type {Voice,Annual} from './call-evidence';
export type Commitment={reason?:string;status?:string;quote?:string;period?:string;day:string;text:string;url:string};
export type Document={timing?:import('./call-window').CallTiming;statements?:CallScan['entries'];guidanceUrl?:string;day:string;kind:string;url:string;rows:Guide[];voice?:Voice;lines?:string[];recovered?:boolean};
export const labels=['Acceleration','Beat & guide','Analysts','Management','Delivery'] as const;
export const weights=[30,25,20,15,10] as const;
const num=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const fmt=(x:number)=>String(Math.round(x*10)/10);
const pct=(x:number)=>fmt(x)+'%';
const days=(a:string,b:string)=>(Date.parse(a)-Date.parse(b))/86400000;
function mid(lo:unknown,hi:unknown){
 if(num(lo)&&num(hi))return hi>=lo?(hi+lo)/2:null;
 return num(lo)?lo:num(hi)?hi:null;
}
export function quarter(s:string|null){
 if(typeof s!=='string')return null;
 const swapped=s.trim().replace(/^(FY|CY)\s*(\d{2,4})[ -]*Q([1-4])$/i,'Q$3 $1$2');
 const m=/^F?Q([1-4])\s*(FY|CY)?\s*(?:20)?(\d{2})$/i.exec(swapped);
 return m?{index:Number(m[3])*4+Number(m[1]),basis:m[2]?.toUpperCase()||'FY'}:null;
}
// Reject scope and period mismatches even when extraction supplied a
// plausible period. A standalone Q1 token can contradict a Q2 label.
function comparableWording(text:string,period:string|null){
 if(!canScoreGuidance(text)||/\b(?:segment|exports?|standalone|subsidiary|constant[- ]currency|organic|annualised|adjusted|withdrawn|qoq|sequential|CAGR)\b/i.test(text))return false;
 const dest=quarter(period);
 const stated=text.match(/\b(?:Q[1-4]\s*(?:FY|CY)\s*(?:20)?\d{2}|(?:FY|CY)\s*(?:20)?\d{2}\s*Q[1-4])\b/gi)??[];
 if(stated.some(s=>quarter(s)?.index!==dest?.index||quarter(s)?.basis!==dest?.basis))return false;
 if(dest){
  const q=(dest.index-1)%4+1;
  for(const hit of text.matchAll(/\b(?:Q([1-4])|([1-4])Q)\b/gi))if(Number(hit[1]||hit[2])!==q)return false;
  for(const hit of text.matchAll(/\b(FY|CY)\s*['’]?(?:20)?(\d{2})\b/gi))
   if(hit[1].toUpperCase()!==dest.basis||Number(hit[2])!==Math.floor((dest.index-1)/4))return false;
  if(!stated.length&&/\b(?:FY|CY)\s*['’]?(?:20)?\d{2}\b/i.test(text))return false;
 }
 return !/\b(?:cancel\w*|suspend\w*|retract\w*|defer\w*|withdraw\w*)\b/i.test(text);
}
function target(g:Guide,market:BookMarket,base:number|null){
 if(!comparableWording(g.quote,g.period)||/\b(?:annual|full.year)\b/i.test(g.quote))return null;
 if(g.currency&&g.currency!==(market==='IN'?'INR':'USD'))return null;
 if(g.status==='WITHDRAWN'||g.status==='UNCLEAR'||g.basis==='ADJUSTED'||g.periodKind!=='QUARTER')return null;
 const n=mid(g.low,g.high);
 if(g.metric==='REVENUE_GROWTH'&&g.unit==='%'&&/\b(?:yoy|year.on.year|year.over.year)\b/i.test(g.quote))return n;
 if(g.metric!=='REVENUE'||!num(n)||n<=0||!num(base)||base<=0)return null;
 const factor=market==='IN'&&g.currency==='INR'&&g.unit==='crore'?1:market==='US'&&g.currency==='USD'?(g.unit==='million'?1:g.unit==='billion'?1000:0):0;
 return factor?100*(n*factor/base-1):null;
}
export function revision(series:Annual[],date:string){
 const before=series.filter(p=>days(date,p.day)>0&&days(date,p.day)<=30&&days(p.end,date)>0);
 const after=series.filter(p=>days(p.day,date)>=1&&days(p.day,date)<=21&&days(p.end,p.day)>0);
 // Select a matched horizon before breaking ties. For equal observation
 // days prefer the next fiscal year and keep the latest print on each side.
 const past=before.filter(p=>after.some(x=>x.end===p.end))
  .sort((a,b)=>b.day.localeCompare(a.day)||b.end.localeCompare(a.end))[0];
 if(!past)return;
 const now=after.filter(p=>p.end===past.end).sort((a,b)=>b.day.localeCompare(a.day))[0];
 if(!now||[past,now].some(p=>series.some(x=>x.end===p.end&&x.day===p.day&&(x.eps!==p.eps||x.revenue!==p.revenue))))return;
 const change=(x:unknown,y:unknown,min:number)=>num(x)&&num(y)&&x>=min?(y/x-1)*100:null;
 return {eps:change(past.eps,now.eps,.1),sales:change(past.revenue,now.revenue,1),from:past.day,to:now.day,end:past.end};
}
type Part={assessed?:Criterion[];points:number;available:number;notes:string[]};
export function reviewCall(r:BookRow,market:BookMarket,docs:Document[],history:Annual[]=[],records:Commitment[]=[],ledger?:Ledger){
 const parts:Part[]=labels.map(()=>({points:0,available:0,notes:[]}));
 function add(key:Criterion,points:number,note:string){
  const [i,max]=rubric[key];
  if(!num(points))return;
  (parts[i].assessed??=[]).push(key);
  parts[i].points+=Math.round(Math.max(0,Math.min(max,points)));
  parts[i].available+=max;parts[i].notes.push(note);
 }
 const half=/^H[12]\s*(?:FY|CY)/i.test(r.q||'');
 const series=half?[]:r.sq??[],n=series.length;
 const yoy=(i:number)=>{const a=series[i],b=series[i-4];return num(a)&&num(b)&&a>0&&b>0?Math.round(1000*(a/b-1))/10:null};
 const feedPrev=yoy(n-2);
 const prev=half?null:r.filingPrecision&&r.t===r.filingPrecision.ticker&&market===r.filingPrecision.market&&r.fd===r.filingPrecision.filed
   ?previousQuarter.sales.yoy:num(r.prevSalesYoy)?r.prevSalesYoy:feedPrev,now=num(r.sg)?r.sg:yoy(n-1);
 const delta=num(now)&&num(prev)?Math.round((now-prev)*10)/10:null;
 const byDate=withManagementGuides(docs,market,r).sort((a,b)=>b.day.localeCompare(a.day));
 const current=byDate.filter(d=>inCallWindow(d.day,r.fd,r.q,d.kind==='TRANSCRIPT'?d.timing:undefined));
 const call=current.find(d=>d.kind==='TRANSCRIPT');
 const voice=call&&!isSecondary(call.url)?call.voice:undefined;
 const q=quarter(r.q);
 // The US series may be absolute dollars while a result card is in millions.
 const baseAt=(i:number)=>{
  const raw=series[i],last=series[n-1],reported=r.reportedSales;
  if(!num(raw)||!num(last)||!num(reported)||reported<=0)return null;
  const divisor=[1,...(market==='US'?[1e6]:[1e7])].find(f=>Math.abs(last/f/reported-1)<.01);
  return divisor?raw/divisor:null;
 };
 const guide=(d:Document,offset:number,base:number|null)=>{
  if(isSecondary(d.url))return undefined;
  for(const g of d.rows){
   const dest=quarter(g.period);
   if(!q||!dest||dest.basis!==q.basis||dest.index!==q.index+offset)continue;
   const val=target(g,market,base);
   if(num(val))return {val,quote:g.quote,period:g.period};
  }
  return undefined;
 };
 const next=current.map(d=>guide(d,1,baseAt(n-4))).find(Boolean);
 if(num(delta)&&num(prev)&&num(now))add('trend',10+delta,'Sales YoY '+pct(prev)+' → '+pct(now)+' ('+fmt(delta)+' pp)');
 if(next&&num(now))add('outlook',5+(next.val-now)/2,next.period+' guided YoY '+pct(next.val)+' · '+next.quote);
 const e=half?undefined:r.callPrint;
 if(num(e?.sales))add('revenue',2.5+.5*e.sales,'Revenue vs consensus '+pct(e.sales));
 if(num(e?.eps))add('eps',3.5+.35*e.eps,'EPS vs consensus '+pct(e.eps));
 const figures=current.flatMap(d=>isSecondary(d.url)?[]:d.rows).filter(g=>comparableWording(g.quote,g.period)&&['REVENUE','REVENUE_GROWTH','EPS','ADJ_EPS','PAT'].includes(g.metric));
 const conflict=market==='IN'&&/^Guidance conflicting/i.test(r.gl||'');
 // Margin and AUM changes belong in the outlook. Do not turn them into
 // earnings revision points or suppress independent consensus evidence.
 const operating=market==='IN'&&!!r.guidanceSource&&/\b(?:margin|AUM)\b/i.test(r.gl||'');
 const raised=figures.filter(g=>['RAISED','LOWERED'].includes(g.status));
 const line=r.gl?.trim()||'';
 const overlay=market==='IN'?/^Guidance (raised|lowered|kept|reiterated|withdrawn|mixed)\b/i.exec(line)?.[1]?.toLowerCase():undefined;
 const kept=figures.some(g=>g.status==='REITERATED')||(!operating&&(overlay==='kept'||overlay==='reiterated'));
 const change=num(e?.change)?e.change:null;
 const signal=operating?undefined:overlay;
 const direction=conflict?0:['lowered','withdrawn','mixed'].includes(signal||'')||!operating&&r.gd==='lowered'||raised.some(g=>g.status==='LOWERED')?-1:signal==='raised'||!operating&&r.gd==='raised'||raised.length?1:0;
 if(!conflict&&(direction||num(change)||kept)){
  const score=direction<0?0:num(change)?6+change:direction>0?9:6;
  add('direction',score,'Guide '+(direction<0?'cut or mixed':num(change)?pct(change):direction>0?'raised':'reiterated')+(raised.length?' · '+[...new Set(raised.map(g=>g.period))].join(', '):e?.horizon?' · '+e.horizon:''));
 }
 if(overlay||conflict)parts[1].notes.push(line);
 const rev=revision(e?.annual?[...history,e.annual]:history,r.fd);
 if(rev)for(const [what,x] of [['sales',rev.sales],['EPS',rev.eps]] as const)if(num(x))add(what==='sales'?'salesRevision':'epsRevision',3.5+x,'FY ending '+rev.end+' '+what+' consensus '+pct(x)+' · '+rev.from+' → '+rev.to);
 const a=voice?.analysts,m=voice?.management;
 if(a)add('questions',3+1.5*(a.praise-a.concern),a.praise+' praise · '+a.concern+(a.concern===1?' concern':' concerns')+' · “'+a.quote+'”');
 if(m){
  add('outcomes',Math.min(5,m.facts)*2,m.facts+' quantified outcome statements · “'+m.quote+'”');
  if(m.confidence||m.risks)add('tone',2.5+m.confidence-m.risks,m.confidence+' confidence · '+m.risks+' risk phrases');
 }
 const prior:Document[]=[];
 for(const d of byDate)if(d.kind==='TRANSCRIPT'&&!isSecondary(d.url)&&days(r.fd,d.day)>=35&&days(r.fd,d.day)<=400&&prior.every(p=>p.day!==d.day||p.url!==d.url))prior.push(d);
 const checks=ledger?.checks??[];
 const {comparisons:targets,pending}=automaticPromises(r,market,prior,current,records,num(r.sg)?r.sg:null,ledger);
 const all=[...checks,...targets];
 if(all.length){
  const met=all.filter(c=>c.met).length;
  add('delivery',10*met/all.length,met+'/'+all.length+' targets met');
  for(const c of all)parts[4].notes.push(c.period+' '+c.metric+' · '+c.goal+' vs '+c.reported+' · '+(c.met?'Met':'Missed'));
 }else if(!half&&num(e?.guide))add('delivery',5+e.guide,'Reported vs prior guidance '+pct(e.guide)+' · graded filing');
 const earned=parts.reduce((s,p)=>s+p.points,0),coverage=parts.reduce((s,p)=>s+p.available,0);
 const promises=[...(call?[call]:[]),...prior].flatMap(d=>d.voice?.milestone&&!isPastOrQuestion(d.voice.milestone)?[{day:d.day,text:d.voice.milestone}]:[]);
 const priorYoy=yoy(n-3);
 const priorDelta=num(prev)&&num(priorYoy)?Math.round((prev-priorYoy)*10)/10:null;
 const risks=[conflict?'Conflicting guidance':null,checks.some(c=>!c.met)?'Operating target missed':null,direction<0||num(change)&&change<0?'Guidance cut':null,num(delta)&&delta< -2?'Sales slowing':null,targets.some(t=>!t.met&&t.diff>0)?'Above guidance range':targets.some(t=>!t.met)||!all.length&&num(e?.guide)&&e.guide<0?'Below guide':null,a&&a.concern>a.praise?'Analyst concerns':null,num(e?.eps)&&e.eps<0?'EPS miss':null].filter((s):s is string=>!!s);
 const links=[...current,...prior].filter(d=>/^https?:\/\//i.test(d.url)).map(d=>({day:d.day,url:d.url,kind:d.kind}));
 const excerpts=[...new Set([...(call?.rows??[]).map(g=>g.quote),...(call?.lines??[])])].filter(s=>!isCallQuestion(s)).slice(0,5);

 const targetsOnFile=trackingRecords([...prior,...current],records,r.fd);
 const guidanceFigures=numericGuidance(current.filter(d=>!isSecondary(d.url)));
 const outlook=conflict||operating?line:figures.find(g=>g.status!=='UNCLEAR')?.quote||
  (/^(?:Guidance (?:given|raised|kept|reiterated|mixed|withdrawn|lowered|cautious)|Standing guidance|Last guidance)/i.test(line)?line:null);
 const mention=excerpts.find(s=>outlookWording(s)&&/\d/.test(s)&&!s.includes('?'));
 const follow=pending[0]?.text||targetsOnFile[0]?.text||promises[0]?.text||outlook||mention|| (prior.length?'Prior transcript found. No matching quarterly target.':null);
 const context=[
  null,
  outlook||mention||guidanceFigures[0]?.text||null,
  null,null,follow||null
 ];
 const missing=[
  half?'Half-year disclosure · quarterly trend unavailable':'Need comparable sales history',
  outlook?'Guidance on file':mention?'Check wording':'No comparison',
  'No matched revisions or Q&A',
  call?'Check speakers':'No transcript',
  targetsOnFile.length?'Targets':promises.length?'Milestone':outlook?'Outlook':mention?'Check wording':prior.length?'No match':'No prior call'
 ];
 const hasVoice=!!(a||m);
 const original=r.salesEvidence?.graded.sg??r.filingPrecision?.graded.sg;
 const originalDelta=num(original)&&num(feedPrev)?Math.round((original-feedPrev)*10)/10:null;
 if(num(originalDelta)&&num(delta)&&originalDelta!==delta){
  const before=Math.round(Math.max(0,Math.min(20,10+originalDelta))),after=Math.round(Math.max(0,Math.min(20,10+delta)));
  parts[0].notes.push('Filing precision · sales acceleration '+fmt(originalDelta)+' → '+fmt(delta)+' pp · trend points '+before+' → '+after+' / 20');
 }
 return {checks,pending,prevSalesSource:r.prevSalesSource,guidanceSource:r.guidanceSource,related:undefined as {label:string;day:string;url:string}|undefined,t:r.t,fd:r.fd,guidanceFigures,comparisons:targets,context,missing,targetsOnFile,direction:operating&&overlay==='raised'?1:direction,excerpts,hasVoice,recovered:!!call?.recovered,promises,parts,earned,coverage,delta,priorDelta,prev,now,next:next?.val??null,risks,links,call:call?.day??null,guide:/no forward guidance|guidance direction not checked|no guidance yet|earlier calls are being looked up|no call or presentation/i.test(r.gl??'')?null:r.gl,filing:r.url,prior:prior.length};
}
export type CallRow=ReturnType<typeof reviewCall>;

export function evidenceLabel(a:CallRow){
 if(a.hasVoice)return 'Speaker evidence';
 if(a.excerpts.length)return 'Transcript excerpts';
 if(a.coverage===20&&a.parts[0].available===20)return 'Sales trend only';
 return a.coverage?'Results & guidance':'No scored inputs';
}
export function rankable(a:CallRow){
 return !!a.context?.[1]||!!a.context?.[4]||a.hasVoice||a.excerpts.length>0||a.parts.slice(1).some(p=>p.available>0)||a.next!=null;
}

import type {BookMarket,BookRow} from './results-book';
import type {Commitment,Document} from './call-review';
import type {ExtractedGuidance as Guide} from './guidance-docs-types';
import {isSecondary} from './call-secondary';
import {canScoreGuidance,mismatchedPeriod,outlookWording} from './promise-review';
import {meets,type AutoCheck,type Ledger,type PendingTarget,type Rule} from './delivery-checks';

const metrics:Record<string,string>={REVENUE:'Revenue',REVENUE_GROWTH:'Revenue growth YoY',EBITDA:'EBITDA',EBITDA_MARGIN:'EBITDA margin',PAT:'Profit after tax'};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const dated=(s:string)=>/^https:\/\//i.test(s)&&!isSecondary(s);
const otherScope=/\b(?:per employee|per unit|recurring|business|division|from our|from the|from [0-9]+|from INR|from Rs|organic|adjusted|normalised|normalized|constant[- ]currency|annualised|annualized|segment|subsidiar\w*|division|unit|domestic|international|export\w*|market share|industry|sector|product|capacity|plant|orders?|capex|volume|CAGR|sequential|QoQ|quarter.on.quarter|[1-2]H|H[12]|half|nine months|YTD|run.rate|incremental|excluding|approximately|around|roughly|about|nearly|maybe|hope|likely|could|may|tentative|not|below.zero|negative|decline\w*|down|drop\w*)\b/i;
const cancelled=/\b(?:withdraw\w*|withdrew|cancel\w*|suspend\w*|defer\w*|no longer|retract\w*)\b/i;
const periodToken=/\b(?:(?:Q[1-4]\s*)?(?:FY|CY)\s*['’]?(?:20)?\d{2}(?:\s*Q[1-4])?)\b/gi;
export function periodName(value?:string|null){
 const s=value?.trim().toUpperCase().replace(/[\s'’]/g,'').replace(/^(FY|CY)(\d{2,4})Q([1-4])$/,'Q$3$1$2');
 const hit=/^(Q[1-4])?(FY|CY)(?:20)?(\d{2})$/.exec(s||'');
 return hit?(hit[1]?hit[1]+' ':'')+hit[2]+hit[3]:null;
}
function explicitPeriod(text:string){
 const years=text.match(periodToken);
 if(years?.length!==1)return null;
 const period=periodName(years[0]);
 if(!period||mismatchedPeriod(text,period)||(/^Q/.test(period)?/\b(?:annual|full.year)\b/i:/\b(?:Q[1-4]|[1-4]Q|quarter\w*)\b/i).test(text))return null;
 return period;
}
function wording(text:string){
 const basis=/\bstandalone\b/i.test(text)?'standalone':/\b(?:consolidated|company.wide|overall)\b/i.test(text)?'consolidated':'';
 const hits=text.match(/\b(?:sales|revenues?|EBITDA(?: margins?)?|PAT|profit after tax)\b/gi);
 if(hits?.length!==1||basis==='standalone'&&/consolidated/i.test(text))return;
 const label=hits[0];
 const metric=/margin/i.test(label)?'EBITDA_MARGIN':/EBITDA/i.test(label)?'EBITDA':/profit|PAT/i.test(label)?'PAT':
  /\b(?:growth|grow|grew|increased?|rose|up)\b/i.test(text)&&text.includes('%')?'REVENUE_GROWTH':'REVENUE';
 if(metric==='REVENUE_GROWTH'&&!/\b(?:yoy|year.on.year|year.over.year)\b/i.test(text))return;
 if(metric==='EBITDA_MARGIN'&&/\b(?:by|growth|bps|points)\b/i.test(text))return;
 return {metric,basis};
}
// For raw language, require one number (or one explicit range), an exact
// period and a named accounting scope. Never infer a quarter from a date.
function parse(text:string,market:BookMarket,actual=false):Rule|undefined{
 const shape=wording(text);
 if(!shape?.basis||otherScope.test(text)||text.includes('?')||!explicitPeriod(text))return;
 if(actual?/guidance|targets?|outlook|estimate|forecast|expect/i.test(text)||outlookWording(text)||!/\b(?:was|were|stood at|reported|grew|reached|recorded|rose|came in at|increased)\b/i.test(text):!canScoreGuidance(text))return;
 const clean=text.replace(periodToken,'').replace(/(\d),(?=\d\d\d\b)/g,'$1');
 const m=/(\d+(?:\.\d+)?)\s*(?:(?:%|crores?)?\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*)?(%|crores?\b|million\b|billion\b)/i.exec(clean);
 if(!m||/\d/.test(clean.replace(m[0],''))||/[-−]\s*$/.test(clean.slice(0,m.index))||actual&&m[2])return;
 const unit=m[3].toLowerCase().replace('crores','crore');
 if(unit==='%'?!['REVENUE_GROWTH','EBITDA_MARGIN'].includes(shape.metric):['REVENUE_GROWTH','EBITDA_MARGIN'].includes(shape.metric))return;
 if(unit!=='%'&&/\b(?:improve|increase|grow|grew|rise|rose|change|expand|growth|increased)\s+(?:of|by)\b/i.test(clean))return;
 if(unit!=='%'&&(market==='IN'?unit!=='crore'||/USD|\$/i.test(text):unit==='crore'||!/(?:USD|\$)/i.test(text)))return;
 if(actual&&/\b(?:above|over|below|under|at least|more than|less than|exceed\w*)\b/i.test(clean.replace(/year.over.year/gi,'')))return;
 const target=Number(m[1]),upper=m[2]?Number(m[2]):null;
 if(upper!==null&&upper<=target||!Number.isFinite(target))return;
 return {...shape,unit,target,upper,op:operator(text,upper)};
}
function operator(text:string,upper:number|null){
 const s=text.replace(/year.over.year/gi,'');
 return upper!=null?'range':/\b(?:at most|up to|no more than)\b|≤/i.test(s)?'<=':/\b(?:below|under|less than)\b/i.test(s)?'<':
  /\b(?:over|above|more than|exceed\w*)\b/i.test(s)?'>':'>=';
}
function structured(g:Guide,market:BookMarket,period:string):Rule|undefined{
 const text=g.quote;
 const shape=wording(text);
 if(!shape||shape.metric!==g.metric||!canScoreGuidance(text)||otherScope.test(text)||mismatchedPeriod(text,period)||
  g.status==='UNCLEAR'||g.status==='WITHDRAWN'||g.basis==='ADJUSTED'||g.periodKind!==(period.startsWith('Q')?'QUARTER':'ANNUAL')||
  (g.currency&&g.currency!==(market==='IN'?'INR':'USD'))||!g.unit)return;
 if(explicitPeriod(text)!==period)return;
 const evidence=parse(text,market);
 if(!evidence||evidence.unit!==g.unit)return;
 if(g.unit==='%'?!['REVENUE_GROWTH','EBITDA_MARGIN'].includes(g.metric):
  ['REVENUE_GROWTH','EBITDA_MARGIN'].includes(g.metric)||!g.currency||(market==='IN'?g.unit!=='crore':!['million','billion'].includes(g.unit)))return;
 if(!finite(g.low)&&!finite(g.high))return;
 const target=g.low??g.high!,upper=g.high!=null&&g.high!==target?g.high:null;
 if(!finite(target)||target<0||upper!=null&&(!finite(upper)||upper<=target))return;
 const op=upper!=null?'range':g.low==null?'<=':operator(text,null);
 if(target!==evidence.target||upper!==evidence.upper||op!==evidence.op)return;
 return evidence;
}
const format=(v:number,unit:string)=>v.toLocaleString('en-IN',{maximumFractionDigits:4})+(unit==='%'?'%':' '+unit);
type Candidate={day:string;url:string;quote:string;period:string;rule:Rule;reviewed?:PendingTarget};
function outcome(r:BookRow,market:BookMarket,current:Document[],c:Candidate,now:number|null){
 const {metric,basis,unit}=c.rule;
 const matches=new Map<number,{value:number;actualDay:string;actualUrl:string|null;outcome:string}>();
 const label=metrics[metric];
 if(!label)return;
 if(!r.precisionExcluded&&r.url&&dated(r.url)&&r.url!==c.url&&c.period.startsWith('Q')&&(basis===r.salesBasis||market==='US'&&basis==='consolidated'&&!r.salesBasis)&&!(market==='US'&&basis==='standalone')){
  const value=metric==='REVENUE_GROWTH'?now:metric==='REVENUE'&&finite(r.reportedSales)?r.reportedSales/(unit==='billion'?1000:1):null;
  if(finite(value))matches.set(value,{value,actualDay:r.fd,actualUrl:r.url||null,outcome:c.period+' · '+label+' · '+format(value,unit)+' · graded result'});
 }
 if(!basis||!c.period.startsWith('Q')&&!/^Q4 /.test(periodName(r.q)||''))return matches.size===1?[...matches.values()][0]:undefined;
 for(const d of current){
  if(!dated(d.url)||d.url===c.url||d.day<r.fd||Date.parse(d.day)-Date.parse(r.fd)>30*86400000)continue;
  for(const entry of d.statements??[]){
   if(entry.kind!=='Reported'||!entry.speaker||explicitPeriod(entry.text)!==c.period)continue;
   const o=parse(entry.text,market,true);
   if(o?.basis===basis&&o.metric===metric&&o.unit===unit&&!matches.has(o.target))
    matches.set(o.target,{value:o.target,actualDay:d.day,actualUrl:d.url,outcome:entry.text});
  }
 }
 return matches.size===1?[...matches.values()][0]:undefined;
}
export function automaticPromises(r:BookRow,market:BookMarket,prior:Document[],current:Document[],records:Commitment[],now:number|null,ledger?:Ledger){
 const comparisons:AutoCheck[]=[],pending=[...(ledger?.pending??[])];
 const q=periodName(r.q);
 if(!q?.startsWith('Q'))return {comparisons,pending};
 const year=q.slice(3);
 const candidates:Candidate[]=[];
 const blocked=new Map<string,string>();
 function block(period:string,metric:string,day:string){
  if(metric==='REVENUE')block(period,'REVENUE_GROWTH',day);
  const k=period+metric;
  if((blocked.get(k)||'')<day)blocked.set(k,day);
 }
 function statement(day:string,url:string,text:string,record?:Commitment){
  const period=explicitPeriod(text);
  if(!period||!dated(url)||record?.period&&periodName(record.period)!==period)return;
  if(record?.status==='WITHDRAWN'||cancelled.test(text)){
   const metric=wording(text)?.metric;
   if(metric)block(period,metric,day);
   return;
  }
  if(!record&&!outlookWording(text)||record?.quote&&(!canScoreGuidance(record.quote)||!canScoreGuidance(record.text)))return;
  const rule=parse(text,market);
  if(rule)candidates.push({day,url,quote:text,period,rule});
  else if(/\b(?:lower|revis|rais|cut|reduc|updat|replac)\w*\b/i.test(text)){
   const metric=wording(text)?.metric;
   if(metric)block(period,metric,day);
  }
 }
 for(const d of prior){
  const age=(Date.parse(r.fd)-Date.parse(d.day))/86400000;
  if(d.kind!=='TRANSCRIPT'||!dated(d.url)||!(age>=35&&age<=400))continue;
  for(const g of d.rows){
   const period=periodName(g.period),url=d.guidanceUrl||d.url;
   if(!period||!dated(url))continue;
   const rule=structured(g,market,period);
   if(rule)candidates.push({day:d.day,url,quote:g.quote,period,rule});
   else if(['WITHDRAWN','RAISED','LOWERED','NARROWED'].includes(g.status)||cancelled.test(g.quote))block(period,g.metric,d.day);
  }
  for(const e of d.statements??[])if(e.speaker&&e.kind!=='Reported')statement(d.day,d.url,e.text);
 }
 for(const rec of records){
  const age=(Date.parse(r.fd)-Date.parse(rec.day))/86400000;
  if(age>=35&&age<=400&&rec.status!=='CHECK_PERIOD')statement(rec.day,rec.url,rec.quote||rec.text,rec);
 }
 for(const d of pending)if(d.rule)candidates.push({rule:d.rule,period:d.period,day:d.day,url:d.url+'#page='+d.page,quote:d.anchor,reviewed:d});
 const grouped=new Map<string,Candidate[]>();
 for(const c of candidates){
  const {period,rule}=c;
  const ahead=period.slice(-4)===year&&period.startsWith('Q')&&period>q;
  if(period!==q&&period!==year&&!ahead)continue;
  const key=period+rule.metric;
  if((blocked.get(key)||'')>=c.day)continue;
  if(ledger?.checks.some(x=>{
   if(x.period!==period||x.unit!==rule.unit||/QoQ|volume|segment/i.test(x.metric))return false;
   const name=x.metric.replace(/^(?:consolidated |standalone |total |company.wide )/i,'');
   const metric=/^(?:sales|revenue)(?: from operations)?$/i.test(name)?'REVENUE':
    /^(?:sales|revenue).*growth.*YoY/i.test(name)?'REVENUE_GROWTH':/^EBITDA margin$/i.test(name)?'EBITDA_MARGIN':
    /^EBITDA$/i.test(name)?'EBITDA':/^(?:PAT|profit after tax)$/i.test(name)?'PAT':null;
   return metric===rule.metric;
  }))continue;
  const items=grouped.get(key)??[];
  items.push(c);grouped.set(key,items);
 }
 for(const group of grouped.values()){
  const c=group.sort((a,b)=>b.day.localeCompare(a.day)||Number(!!b.reviewed)-Number(!!a.reviewed))[0];
  const {day,quote,url,period,rule}=c;
  const conflict=group.some(other=>other.day===day&&(['target','upper','unit','op','basis'] as const).some(k=>other.rule[k]!==rule[k]));
  const actual=conflict||period!==q&&period!==year?undefined:outcome(r,market,current,c,now);
  const priorRecord=pending.find(x=>x.period===period&&(x===c.reviewed||x.rule?.metric===rule.metric||
    x.day===day&&wording(x.anchor)?.metric===rule.metric));
  if(!actual){
   if(!priorRecord){
    const future=period!==q&&!q.startsWith('Q4');
    pending.push({automatic:true,day,url,period,anchor:quote,text:quote,page:0,pdfSha256:'',
     status:future&&!conflict?'future':'unresolved',reason:conflict?'Conflicting targets on the same day. Check the original wording.':
      future?(period===year?'Await the full year. A quarterly print cannot settle this target.':'The target quarter has yet to report.'):'The same period, measure, accounting basis and units need confirmation.'});
   }
   continue;
  }
  if(priorRecord)pending.splice(pending.indexOf(priorRecord),1);
  const {value,...source}=actual;
  const goal=rule.upper==null?rule.op.replace('>=','≥').replace('<=','≤')+format(rule.target,rule.unit):rule.target+'–'+format(rule.upper,rule.unit);
  const diff=value-(rule.upper!=null&&value>rule.upper?rule.upper:rule.target);
  comparisons.push({day,quote,url,period,metric:metrics[rule.metric],unit:rule.unit,goal,reported:format(value,rule.unit),
   diff:Number(diff.toFixed(4)),met:meets(rule,value),...source});
 }
 return {comparisons,pending};
}

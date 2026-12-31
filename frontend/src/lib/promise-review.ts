import type {CallRow, Commitment, Document} from './call-review';
import {isCallQuestion} from './call-brief';
import {isSecondary} from './call-secondary';

const intended=/\b(?:target(?:s|ing)?|expect(?:s|ed|ing)?|guidance|aim(?:ing)?|intend(?:s)?|projected|plan(?:s|ned|ning)?|commit(?:ted|ment)?|will|forecast|outlook|on track)\b/i;
const numbers=/\d[\d,.]*\s*(?:%|bps\b|crores?\b|lakh\b|million\b|billion\b|MW\b|units\b|tonnes?\b)|(?:INR|Rs\.?|₹|USD|\$)\s*\d/i;
const cancelled=/\b(?:cancel\w*|withdraw\w*|suspend\w*|retract\w*|revok\w*|defer\w*|discontinued|no longer)\b/i;
const annual=/\b(?:FY|CY)\s*['’]?(?:20)?\d{2}\b|\b(?:annual|full.year)\b/i;
const quarterly=/\b(?:Q[1-4]|[1-4]Q|quarter)\b/i;
const missingScope=/\b(?:segment|plant|export\w*|unit|subsidiary|project|capacity|utili[sz]ation|capex|facility|EBITDA|profit|PAT|EPS|debt|margin|orders?)\b/i;
// Distinguish the comparison to a past forecast from a fresh commitment.
// Tables often put an annualised run-rate immediately after the target.
const retrospective=/\b(?:secured|achieved|grew|grown|delivered|recorded|reported|spent|stood at|increased by|was|were|reached|we had (?:predicted|expected|forecast|guided)|(?:ahead of|above|below|against|exceeded|beat|met) (?:our |the )?(?:current |previous )?(?:guidance|target)|annualised\W+approaching|if you check our competitors)\b/i;
const renewed=/\b(?:we (?:now |still |also )?(?:expect|plan|aim|intend|target|will|anticipate)|we are (?:expecting|targeting|planning)|reaffirm\w*|reiterat\w*|(?:rais|increas|upgrad|lower|revis|maintain|retain)\w* (?:our |the )?[^.?!]{0,55}(?:guidance|target)|guidance (?:raised|lowered|kept|remains|unchanged|revised)|on track to)\b/i;
const analystAssumption=/\b(?:you (?:had |have |are )?(?:guided|raised|indicated|expect(?:ing)?|target(?:ing)?|anticipate|project(?:ing)?|plan(?:ning)?|suggest(?:ed)?|said)|your (?:growth |revenue |sales )?(?:guidance|target|outlook)|(?:am I|are we) (?:right|correct) in|(?:assuming|assume) (?:that )?you)\b/i;
const denied=/\b(?:(?:not|never|no longer|can(?:not|'t)|won['’]t|don['’]t|isn['’]t|aren['’]t) (?:currently |yet |really |explicitly )?(?:(?:our|a|the|company|giving|providing|give|provide|any|offering|issuing|setting|making|new|specific|formal) ){0,3}(?:guid(?:e|ing|ance)|targets?|targeting|expect(?:ing)?|commit(?:ting|ted|ment)?|forecast(?:ing)?|outlook|projecting|planning|assum(?:ing|e))|no (?:new |formal |specific )?(?:guidance|target|forecast)|(?:guidance|target|forecast) (?:has |is |was )?not (?:been )?(?:raised|given|provided|set|issued|revised))\b/i;
const conditional=/\b(?:if|unless|subject to|provided that|conditional (?:on|upon)|contingent (?:on|upon)|assuming|dependent on|depends on|in (?:a|the) (?:best|worst)[- ]case)\b/i;
export function isPastOrQuestion(s:string){
 return !s?.trim()||isCallQuestion(s)||analystAssumption.test(s)||denied.test(s)||
  (retrospective.test(s)&&!renewed.test(s)&&!cancelled.test(s));
}
// Conditional targets belong in the timeline but cannot establish a revision
// or a met/missed result unless the preconditions have been checked.
export function canScoreGuidance(s:string){
 return !isPastOrQuestion(s)&&!conditional.test(s)&&!cancelled.test(s);
}
export function outlookWording(s?:string|null){
 return !!s&&!isPastOrQuestion(s)&&(intended.test(s)||renewed.test(s));
}
// An extraction can carry a different period from the actual words. Keep
// the words available for review without attaching the disputed label.
export function mismatchedPeriod(text:string,period?:string|null){
 if(!period)return false;
 const q=period.match(/\bQ([1-4])\b/i)?.[1];
 if(q&&Array.from(text.matchAll(/\b(?:Q([1-4])|([1-4])Q)\b/gi)).some(m=>(m[1]||m[2])!==q))return true;
 const year=/\b(FY|CY)\s*['’]?(?:20)?(\d{2})\b/i.exec(period);
 return !!year&&Array.from(text.matchAll(/\b(FY|CY)\s*['’]?(?:20)?(\d{2})\b/gi))
  .some(m=>m[1].toUpperCase()!==year[1].toUpperCase()||m[2]!==year[2]);
}
export function trackingRecords(docs:Document[],records:Commitment[],fd:string){
 const grouped=new Map<string,Commitment>();
 function insert(d:Commitment){
  const day=(Date.parse(d.day)-Date.parse(fd))/86400000;
  if(!Number.isFinite(day)||day< -400||day>30||!/^https?:\/\//i.test(d.url)||isSecondary(d.url))return;
  const quote=d.quote?.trim();
  if(quote&&isPastOrQuestion(quote))return;
  // Retain ambiguous ledger labels for source inspection, never as targets.
  if(!quote&&!isCallQuestion(d.text)&&isPastOrQuestion(d.text))return;
  const key=d.day+'|'+(quote||d.text).toLowerCase().replace(/[.,!?]+$/,'').replace(/\s+/g,' ').trim();
  if(!grouped.has(key))grouped.set(key,mismatchedPeriod(quote||d.text,d.period)?{...d,period:undefined,status:'CHECK_PERIOD'}:d);
 }
 records.forEach(insert);
 for(const d of docs){
  for(const g of d.rows){
   if(!g.quote||!numbers.test(g.quote)||g.status==='UNCLEAR'||isPastOrQuestion(g.quote))continue;
   insert({day:d.day,text:g.quote,period:g.period,url:d.guidanceUrl||d.url,status:g.status});
  }
  for(const text of [...(d.lines||[]),d.voice?.milestone]){
   if(!text||text.length>640||!numbers.test(text)||!outlookWording(text))continue;
   if(!/\b(?:grow\w*|sales|revenues?|earnings|capex|margins?|capacity|product\w*|utili[sz]ation|orders?|commission\w*|invest\w*|exports?|debt|profit\w*|volume\w*)\b/i.test(text))continue;
   insert({day:d.day,url:d.url,text});
  }
 }
 const list=[...grouped.values()].sort((a,b)=>b.day.localeCompare(a.day));
 // Keep earlier statements visible even when the new call supplied many leads.
 return [...list.filter(x=>x.day<fd).slice(0,8),...list.filter(x=>x.day>=fd).slice(0,6)];
}
export function promiseStatus(d:Commitment,fd:string){
 if(d.status==='REVIEWED'&&d.reason)return {label:/^(FY|CY)/.test(d.period||'')?'Annual outlook':/^Q/.test(d.period||'')?'Quarterly target':'Milestone',reason:d.reason,weight:4};
 const body=d.quote||d.text,context=[body,d.period].filter(Boolean).join(' ');
 if(d.status==='CHECK_PERIOD')return {label:'Check period',reason:'The extracted period conflicts with the source wording. Confirm the deadline.',weight:1};
 if(d.status!=='REVIEWED'&&isPastOrQuestion(body))return {label:'Check source',reason:'No forward commitment confirmed in this wording.',weight:1};
 if(d.status==='WITHDRAWN'||cancelled.test(context))return {label:'Withdrawn or delayed',reason:'Find the replacement target before comparing.',weight:5};
 if(d.status!=='REVIEWED'&&conditional.test(body))return {label:'Conditional outlook',reason:'Check whether the stated condition was satisfied before comparing.',weight:2};
 if(quarterly.test(d.period??'')&&(d.status==='REVIEWED'||intended.test(body)))return {label:'Quarterly target',reason:'Verify the same quarter, business and units in the reported figures.',weight:4};
 if(d.status==='REVIEWED'&&!annual.test(d.period??''))return {label:'Operating milestone',reason:'Check the deadline against the later disclosure.',weight:4};
 if(!outlookWording(body)&&(!d.status||d.status==='UNCLEAR'))return {label:'Check source',reason:'Confirm this was a forward target and identify its deadline.',weight:1};
 if(annual.test(d.period||context)&&!quarterly.test(d.period||context))return {label:'Annual outlook',reason:'Compare with a full year on the same basis.',weight:3};
 if(missingScope.test(context))return {label:'Operating milestone',reason:'Check the stated metric in the next disclosure for this business.',weight:2};
 if(d.day>=fd)return {label:'New outlook',reason:'Issued with or after this result. Await a later filing.',weight:2};
 return {label:'Prior guidance',reason:'Check period, scope and units against the result before judging delivery.',weight:4};
}
// Evidence for a scored revision must describe that revision. A different
// metric from the same PDF, even if it is numeric, is not supporting evidence.
export function guidanceText(a:CallRow){
 const note=a.parts[1].notes.find(s=>s.startsWith('Guide '));
 const status=note?.startsWith('Guide raised')?'RAISED':note?.startsWith('Guide cut')?'LOWERED':note?.startsWith('Guide reiterated')?'REITERATED':null;
 const overlay=a.guide?.trim();
 const figures=a.guidanceFigures??[];
 if(overlay&&a.guidanceSource&&!status)return overlay;
 if(status){
  const revision=status==='RAISED'?/^Guidance raised\b/i:status==='LOWERED'?/^Guidance (?:lowered|mixed|withdrawn)\b/i:/^Guidance (?:kept|reiterated)\b/i;
  if(overlay&&!a.guidanceSource&&revision.test(overlay)&&outlookWording(overlay))return overlay;
  return figures.find(g=>g.status===status&&canScoreGuidance(g.text)&&outlookWording(g.text))?.text;
 }
 if(overlay&&outlookWording(overlay))return overlay;
 return figures.find(g=>outlookWording(g.text))?.text??(outlookWording(a.context?.[1])?a.context[1]:undefined);
}
export function promiseSummary(a:CallRow){
 const matched=a.parts[4].available>0;
 const reviewed:Commitment[]=(a.pending??[]).map(d=>({day:d.day,url:d.page?d.url+'#page='+d.page:d.url,text:d.text,period:d.period,status:'REVIEWED',reason:d.reason}));
 const items=[...reviewed,...(a.targetsOnFile??[])].map(d=>({d,...promiseStatus(d,a.fd)}))
   .sort((a,b)=>b.weight-a.weight||b.d.day.localeCompare(a.d.day));
 const first=items[0];
 const guidance=!matched&&!first?guidanceText(a):undefined;
 const milestone=a.promises.find(p=>outlookWording(p.text));
 const prior=items.filter(x=>x.d.day<a.fd);
 const item=items.find(x=>x.d.status==='REVIEWED')??prior.find(x=>x.weight>1)??first;
 const label=matched?(a.checks?.length||a.comparisons?.length?[...(a.checks??[]),...(a.comparisons??[])].every(c=>c.met)?'Met':'Missed':'Compared'):
   item?.label??(guidance?'Outlook to verify':milestone?'Milestone to verify':'No target extracted');
 const current=guidance&&!/^Guidance conflicting|^Last guidance|^Standing guidance/i.test(guidance);
 const category=matched?'Compared':prior.some(x=>x.weight>1)?'Earlier target':current||items.some(x=>x.d.day>=a.fd&&x.weight>1)?'New outlook':'Needs evidence';
 const weight=matched?100+a.parts[4].points:category==='Earlier target'?50+item!.weight:category==='New outlook'?30+(item?.weight??1):items.length?10:0;
 return {matched,category,item,label,weight,milestone,guidance};
}

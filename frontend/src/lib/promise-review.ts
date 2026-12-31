import type {CallRow, Commitment, Document} from './call-review';
import {isCallQuestion} from './call-brief';
import {isSecondary} from './call-secondary';

const intended=/\b(?:targets?|expects?|expecting|guidance|aim(?:ing)?|intend(?:s)?|projected|plan(?:s|ned)?|commit(?:ted|ment)?|will|forecast|outlook|on track)\b/i;
const numbers=/\d[\d,.]*\s*(?:%|bps\b|crores?\b|lakh\b|million\b|billion\b|MW\b|units\b|tonnes?\b)|(?:INR|Rs\.?|₹|USD|\$)\s*\d/i;
const cancelled=/\b(?:cancel\w*|withdraw\w*|suspend\w*|retract\w*|revok\w*|defer\w*|discontinued|no longer)\b/i;
const annual=/\b(?:FY|CY)\s*['’]?(?:20)?\d{2}\b|\b(?:annual|full.year)\b/i;
const quarterly=/\b(?:Q[1-4]|[1-4]Q|quarter)\b/i;
const missingScope=/\b(?:segment|plant|export\w*|unit|subsidiary|project|capacity|utili[sz]ation|capex|facility|EBITDA|profit|PAT|EPS|debt|margin|orders?)\b/i;
export function trackingRecords(docs:Document[],records:Commitment[],fd:string){
 const grouped=new Map<string,Commitment>();
 function insert(d:Commitment){
  const day=(Date.parse(d.day)-Date.parse(fd))/86400000;
  if(!Number.isFinite(day)||day< -220||day>30||!/^https?:\/\//i.test(d.url)||isSecondary(d.url))return;
  const quote=d.quote?.trim();
  if(quote&&isCallQuestion(quote))return;
  const key=d.day+'|'+(quote||d.text).toLowerCase().replace(/[.,!?]+$/,'').replace(/\s+/g,' ').trim();
  if(!grouped.has(key))grouped.set(key,d);
 }
 records.forEach(insert);
 for(const d of docs){
  for(const g of d.rows){
   if(!g.quote||!numbers.test(g.quote)||g.status==='UNCLEAR'||isCallQuestion(g.quote))continue;
   insert({day:d.day,text:g.quote,period:g.period,url:d.guidanceUrl||d.url,status:g.status});
  }
  for(const text of [...(d.lines||[]),d.voice?.milestone]){
   if(!text||/\b(?:we had (?:predicted|expected|forecast|guided)|if you check our competitors|will come to know that we (?:reported|recorded))\b/i.test(text)||text.length>640||isCallQuestion(text)||!intended.test(text)||!numbers.test(text))continue;
   if(!/\b(?:grow\w*|sales|revenues?|earnings|capex|margins?|capacity|product\w*|utili[sz]ation|orders?|commission\w*|invest\w*|exports?|debt|profit\w*|volume\w*)\b/i.test(text))continue;
   insert({day:d.day,url:d.url,text});
  }
 }
 const list=[...grouped.values()].sort((a,b)=>b.day.localeCompare(a.day));
 // Keep earlier statements visible even when the new call supplied many leads.
 return [...list.filter(x=>x.day<fd).slice(0,8),...list.filter(x=>x.day>=fd).slice(0,6)];
}
export function promiseStatus(d:Commitment,fd:string){
 const body=d.quote||d.text,context=[body,d.period].filter(Boolean).join(' ');
 if(d.status==='WITHDRAWN'||cancelled.test(context))return {label:'Withdrawn or delayed',reason:'Find the replacement target before comparing.',weight:5};
 if(d.status==='REVIEWED'&&!annual.test(d.period??''))return {label:'Operating milestone',reason:'Check the deadline against the later disclosure.',weight:4};
 if(isCallQuestion(body)||(!intended.test(body)&&!d.status&&!d.period))return {label:'Check source',reason:'Confirm this was a forward target and identify its deadline.',weight:1};
 if(annual.test(d.period||context)&&!quarterly.test(d.period||context))return {label:'Annual outlook',reason:'Compare with a full year on the same basis.',weight:3};
 if(missingScope.test(context))return {label:'Operating milestone',reason:'Check the stated metric in the next disclosure for this business.',weight:2};
 if(d.day>=fd)return {label:'New outlook',reason:'Issued with or after this result. Await a later filing.',weight:2};
 return {label:'Prior guidance',reason:'Check period, scope and units against the result before judging delivery.',weight:4};
}
export function promiseSummary(a:CallRow){
 const matched=a.parts[4].available>0;
 const reviewed:Commitment[]=(a.pending??[]).map(d=>({day:d.day,url:d.url+'#page='+d.page,text:d.text,period:d.period,status:'REVIEWED'}));
 const items=[...reviewed,...(a.targetsOnFile??[])].map(d=>({d,...promiseStatus(d,a.fd)}))
   .sort((a,b)=>b.weight-a.weight||b.d.day.localeCompare(a.d.day));
 const first=items[0];
 const prior=items.filter(x=>x.d.day<a.fd);
 const item=items.find(x=>x.d.status==='REVIEWED')??prior.find(x=>x.weight>1)??first;
 const label=matched?(a.checks?.length?a.checks.every(c=>c.met)&&!a.comparisons?.some(t=>t.diff<0)?'Met':'Missed':a.comparisons?.length?(a.comparisons.some(t=>t.diff<0)?'Below midpoint':'Met midpoint'):'Compared'):
   item?.label??(a.promises.length?'Milestone to verify':'No target extracted');
 const category=matched?'Compared':prior.some(x=>x.weight>1)?'Earlier target':items.some(x=>x.d.day>=a.fd&&x.weight>1)?'New outlook':'Needs evidence';
 const weight=matched?100+a.parts[4].points:category==='Earlier target'?50+item!.weight:category==='New outlook'?30+item!.weight:items.length?10:0;
 return {matched,category,item,label,weight};
}

import type { CallRow, Document } from './call-review';
import { isCallQuestion } from './call-brief';

const numeric=(s:string)=>typeof s==='string' && !isCallQuestion(s) &&
 /\d[\d,.]*(?:\s*[-–—]\s*\d[\d,.]*)?\s*(?:%|bps\b|basis points?\b|crores?\b|cr\b|lakhs?\b|lacs?\b|million\b|billion\b|mn\b|bn\b|tonnes?\b|MTPA\b|TPA\b|MW\b|GW\b|units\b)|(?:₹|\$|\bINR|\bUSD|\bRs\.?)\s*\d/i.test(s);

// Show the source's wording and units. Do not turn a number in a passage
// (which might be a segment or an annual plan) into a quarterly score.
export function numericGuidance(docs:Document[]){
 const seen=new Set<string>();
 return [...docs].sort((a,b)=>b.day.localeCompare(a.day)).flatMap(d=>d.rows.flatMap(g=>{
  if(!numeric(g.quote)||!/^https?:\/\//i.test(d.guidanceUrl||d.url)||g.quote.length>900)return [];
  const key=[d.day,g.period,g.status,g.quote.trim().replace(/\s+/g,' ')].join('|');
  if(seen.has(key))return [];
  seen.add(key);
  return [{period:g.period,status:g.status,day:d.day,url:d.guidanceUrl||d.url,text:g.quote}];
 })).slice(0,6);
}
export function callNumbers(a:CallRow,i:number){
 const p=a.parts[i];
 const score=p.available?p.points+' / '+p.available:null;
 const prior=a.targetsOnFile.filter(r=>r.day<a.fd);
 const current=a.targetsOnFile.length-prior.length;
 const numericPrior=prior.find(r=>numeric(r.text));
 const latest=a.guidanceFigures?.find(g=>numeric(g.text));
 const targets=a.comparisons??[];
 const first=p.notes[0];
 const signed=(n:number)=> (n>0?'+':'')+Number(n.toFixed(1));
 if(i===0)return {score,detail:a.delta!=null?signed(a.delta)+' pp YoY Δ':a.now!=null?signed(a.now)+'% sales YoY':'No sales base',
  text:a.next!=null&&a.now!=null?'Guided sales YoY '+signed(a.next)+'% · reported '+signed(a.now)+'%':undefined};
 if(i===1){
  const reported=first?.split(' · ')[0];
  const text=latest?.text??a.context[1];
  return {score,detail:reported||(latest?latest.period+' · '+latest.status:!text||isCallQuestion(text)?'No comparison':'Verify outlook'),
   text:text&&numeric(text)?text:!score&&a.now!=null?'Sales YoY '+signed(a.now)+'% · no beat estimate':undefined};
 }
 if(i===2)return {score,detail:first?.split(' · “')[0]||'No revisions or Q&A'};
 if(i===3)return {score,detail:first?.split(' · “')[0]||'No speaker data'};
 if(targets.length>1)return {score,detail:first,text:targets.map(t=>t.day+' · '+t.period+' '+t.val+'% target ('+signed(t.diff)+' pp)').join(' · ')+' vs '+a.now+'% actual'};
 const target=targets[0];
 if(target)return {score,detail:target.period+' · '+signed(target.diff)+' pp',text:target.val+'% target vs '+a.now+'% actual'};
 if(score)return {score,detail:first};
 return {score,detail:prior.length+' prior record'+(prior.length===1?'':'s')+' · '+a.prior+' call'+(a.prior===1?'':'s')+(current?' · '+current+' current':''),
  text:numericPrior?.text||a.targetsOnFile.find(x=>numeric(x.text))?.text||a.promises.find(x=>x.day<a.fd&&numeric(x.text))?.text||'No comparable outcome'};
}

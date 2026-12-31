import type { CallRow, Document } from './call-review';
import { isPastOrQuestion, mismatchedPeriod, guidanceText, promiseSummary } from './promise-review';

const numeric=(s:string)=>typeof s==='string' && !isPastOrQuestion(s) &&
 /\d[\d,.]*(?:\s*[-–—]\s*\d[\d,.]*)?\s*(?:%|bps\b|basis points?\b|crores?\b|cr\b|lakhs?\b|lacs?\b|million\b|billion\b|mn\b|bn\b|tonnes?\b|MTPA\b|TPA\b|MW\b|GW\b|units\b)|(?:₹|\$|\bINR|\bUSD|\bRs\.?)\s*\d/i.test(s);

// Show the source's wording and units. Do not turn a number in a passage
// (which might be a segment or an annual plan) into a quarterly score.
export function numericGuidance(docs:Document[]){
 const seen=new Set<string>();
 return [...docs].sort((a,b)=>b.day.localeCompare(a.day)).flatMap(d=>d.rows.flatMap(g=>{
  if(!numeric(g.quote)||mismatchedPeriod(g.quote,g.period)||!/^https?:\/\//i.test(d.guidanceUrl||d.url)||g.quote.length>900)return [];
  const key=[d.day,g.period,g.status,g.quote.trim().replace(/\s+/g,' ')].join('|');
  if(seen.has(key))return [];
  seen.add(key);
  return [{period:g.period,status:g.status,day:d.day,url:d.guidanceUrl||d.url,text:g.quote}];
 })).slice(0,6);
}
export function callNumbers(a:CallRow,i:number){
 const p=a.parts[i];
 const score=p.available?p.points+' / '+p.available:null;
 const first=p.notes[0];
 const signed=(n:number)=> (n>0?'+':'')+Number(n.toFixed(1));
 if(i===0)return {score,detail:a.delta!=null?signed(a.delta)+' pp YoY Δ':a.now!=null?signed(a.now)+'% sales YoY':'No sales base',
  text:a.next!=null&&a.now!=null?'Guided sales YoY '+signed(a.next)+'% · reported '+signed(a.now)+'%':undefined};
 if(i===1){
  const guidance=guidanceText(a);
  const consensus=p.notes.filter(x=>/^(?:Revenue|EPS) vs consensus/.test(x));
  const move=p.notes.find(x=>x.startsWith('Guide '));
  const detail=[...consensus,move].filter(Boolean).join(' · ');
  const operating=guidance&&/\b(?:margin|AUM|capex|capacity|order book)\b/i.test(guidance);
  const conflict=guidance&&/^Guidance conflicting/i.test(guidance);
  if(conflict)return {score,detail:detail||'Conflicting guidance',text:guidance.replace(/^Guidance conflicting · /i,'')};
  const excerpt=move?guidance?.replace(/^Guidance (?:raised|lowered|reiterated|kept)\s*[—–-]\s*/i,''):guidance;
  return {score,detail:detail||(operating?'Operating guidance':guidance?'Outlook to verify':'No comparison'),
   text:excerpt||
    (move?'Revision details unavailable':!score&&a.now!=null?'Sales YoY '+signed(a.now)+'% · no beat estimate':undefined)};
 }
 if(i===2)return {score,detail:first?.split(' · “')[0]||'No revisions or Q&A'};
 if(i===3)return {score,detail:first?.split(' · “')[0]||'No speaker data'};
 const targets=a.comparisons??[];
 if(a.checks?.length){
  const checked=a.checks.map(c=>c.metric+' · '+c.goal+' target → '+c.reported+' actual');
  const growth=targets.map(t=>t.period+' sales · '+t.val+'% target → '+a.now+'% actual');
  return {score,detail:first,text:[...checked,...growth].join(' · ')};
 }
 if(targets.length>1)return {score,detail:first,text:targets.map(t=>t.day+' · '+t.period+' '+t.val+'% target ('+signed(t.diff)+' pp)').join(' · ')+' vs '+a.now+'% actual'};
 const target=targets[0];
 if(target)return {score,detail:target.period+' · '+signed(target.diff)+' pp',text:target.val+'% target vs '+a.now+'% actual'};
 if(score)return {score,detail:first};
 const {item,milestone,guidance}=promiseSummary(a);
 if(item){
  const {d,label}=item;
  const prior=a.targetsOnFile.filter(r=>r.day<a.fd).length;
  const timing=d.day>=a.fd?'Current disclosure':d.status==='REVIEWED'?(a.pending.length>1?a.pending.length+' prior targets':'Prior call'):prior>1?prior+' prior records':'Prior record';
  return {score,detail:[timing,d.period,label].filter(Boolean).join(' · '),text:d.text};
 }
 if(guidance)return {score,detail:'Outlook to verify',text:guidance};
 if(milestone)return {score,detail:'Milestone to verify · '+milestone.day,text:milestone.text};
 return {score,detail:a.prior?'No comparable target':'No prior call on file',
  text:a.prior?a.prior+' earlier call'+(a.prior===1?'':'s')+' checked':undefined};
}

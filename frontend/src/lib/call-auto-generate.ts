import type {CallScan} from './call-brief';
import {autoSummary} from './call-auto-summary';
import {autoQuestions} from './call-auto-qa';

// Display-only extracts. Never feed an inferred topic, speaker or Q&A into scoring.
export const BRIEF_VERSION=1;
export type AutoBrief=ReturnType<typeof autoSummary>&{
 version:number;
 questions:ReturnType<typeof autoQuestions>;
};
export function currentBrief(x?:AutoBrief|null):x is AutoBrief{
 return !!x&&x.version===BRIEF_VERSION&&Array.isArray(x.lead)&&Array.isArray(x.points)&&Array.isArray(x.questions)&&(x.points.length>0||x.questions.length>0);
}
// Reserve space for distinct investor questions before repeating a topic.
// Keep question and answer together and restore transcript order for reading.
const themes=[
 /\b(?:guidance|outlook|target|growth|revenue|sales|demand)\b/i,
 /\b(?:margins?|profitability|ebitda|pricing|costs?)\b/i,
 /\b(?:capex|capacity|plant|utili[zs]ation|expansion)\b/i,
 /\b(?:orders?|backlog|tenders?|contracts?)\b/i,
 /\b(?:cash|debt|receivables?|working capital|inventory|borrowings?)\b/i,
 /\b(?:exports?|customers?|products?|drivers?|market share|risks?|delay)\b/i,
];
export function selectedExchanges(pairs:AutoBrief['questions']){
 if(pairs.length<=6)return pairs;
 const ranked=pairs.map((q,i)=>({
  i,theme:themes.findIndex(t=>t.test(q.question)),
  score:(/\d[\d,.]*\s*(?:%|bps|crore|million|billion|units|years|months)|[₹$]\s*\d/i.test(q.answer)?5:0)
   +(q.answer.length>=60?2:0)+(q.question.length<240?1:0)+(q.answer.length<=375?1:0),
 })).sort((a,b)=>b.score-a.score);
 const chosen=new Set<number>(),seen=new Set<number>();
 for(const {i,theme} of ranked){
  if(theme<0||seen.has(theme))continue;
  seen.add(theme);chosen.add(i);
 }
 for(const {i} of ranked)if(chosen.size<6)chosen.add(i);
 return pairs.filter((_,i)=>chosen.has(i));
}
export function generateBrief(text:string,scan:CallScan):AutoBrief{
 // Never splice a question and answer across a missing stretch of the transcript.
 const raw=text.includes('\n[…]\n')?'':text.slice(0,500000);
 const summary=autoSummary(raw,scan);
 return {version:BRIEF_VERSION,...summary,questions:raw?selectedExchanges(autoQuestions(raw)):[]};
}

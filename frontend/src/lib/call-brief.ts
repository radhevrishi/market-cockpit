import {classify,disputedOrder} from './patterns';
import {parseTranscript} from './radar-speakers';

const categories=[
 ['Cash & debt',/\b(?:cash|debt|borrowings?|working capital|receivables?|interest cost|inventory)\b/i],
 ['Profitability',/\b(?:ebitda|eps|pbt|pat|margin|profit|roce|roe)\b/i],
 ['Sales',/\b(?:revenue|sales|turnover|volume|exports?)\b/i],
 ['Execution',/\b(?:backlog|orders?|capex|capacity|utili[sz]ation|commissioning|dispatches|shipments|customers?)\b/i],
] as const;
const figure=/(?:\d[\d,.]*\s*(?:%|x\b|bps|crores?|cr\b|million|billion|mn\b|bn\b|tonnes?|units|MW\b|customers?|days\b)|[$₹]\s*\d|(?:INR|USD|Rs\.?)\s*\d)/i;
const future=/\b(?:will|would|may|could|plan(?:s|ned|ning)?|anticipate\w*|guidance|targets?|outlook|expect\w*|intends?|propos\w*|subject to|seeking|forecast)\b/i;
const concern=/\b(?:cancel\w*|withdraw\w*|delay\w*|slowdown|pressure|declin\w*|deteriorat\w*|weakness|headwinds?|postpon\w*|missed|impairment|shortfall|defer\w*|losses)\b/i;
type Entry={text:string;topic:string;ids:number[];stages:number[];speaker:string;kind:'Risk'|'Outlook'|'Reported'|'Excerpt'};
export type CallScan={entries:Entry[];lines:number;limited:boolean};
export type BriefSource={day:string;url:string;kind:string;scan:CallScan;excerptOnly:boolean;canRead:boolean};
export type IssuerBrief={market:'IN'|'US';ticker:string;documents:BriefSource[];warnings:string[];result?:import('./results-book').ListItem};

export function scanCall(raw:string,transcript=true):CallScan{
 const input=raw.slice(0,160000);
 const parsed=transcript?parseTranscript(input):null;
 const turns=parsed?.ok?parsed.turns.filter(t=>t.role==='MANAGEMENT'||t.role==='UNKNOWN')
  .map(t=>({body:input.slice(t.start,t.end),speaker:t.role==='MANAGEMENT'?t.speaker:''}))
  :[{body:input,speaker:transcript?'':'Company filing'}];
 const seen=new Set<string>(),hits:Entry[]=[];
 for(const turn of turns)for(const line of turn.body.split(/(?<!\bRs\.)(?<=[.!?])\s+|\n{2,}/)){
  const text=line.trim().replace(/\s+/g,' ');
  if(text.length<14||text.length>900||seen.has(text)||/\?|\b(?:my question|did I hear|congratulations|congrats|could you|can you|if I understand|you mentioned)\b/i.test(text))continue;
  seen.add(text);
  const observed=new Set<number>();
  const risk=concern.test(text)||disputedOrder(text);
  const plan=future.test(text);
  const ids=risk||plan?[]:classify(text,observed).patterns;
  const topic=categories.find(([,re])=>re.test(text))?.[0];
  if(!ids.length&&!observed.size&&!risk&&!(figure.test(text)&&(topic||plan)))continue;
  hits.push({text,ids,stages:[...observed],topic:topic??'Business update',speaker:turn.speaker,
   kind:risk?'Risk':plan?'Outlook':turn.speaker?'Reported':'Excerpt'});
 }
 // Reserve one passage for every matched pattern before limiting repeated observations.
 const unique=new Set<Entry>();
 const ordered=hits.sort((a,b)=>(b.text.match(/\d+[%]/g)?.length??0)-(a.text.match(/\d+[%]/g)?.length??0));
 for(const id of new Set(ordered.flatMap(h=>h.ids)))unique.add(ordered.find(h=>h.ids.includes(id))!);
 for(const [topic] of categories)for(const x of ordered.filter(h=>h.topic===topic&&figure.test(h.text)).slice(0,2))unique.add(x);
 for(const kind of ['Risk','Outlook'])for(const x of ordered.filter(h=>h.kind===kind).slice(0,3))unique.add(x);
 for(const x of ordered.filter(h=>h.stages.length).slice(0,4))unique.add(x);
 return {entries:[...unique],lines:seen.size,limited:input.length<raw.length||unique.size<hits.length};
}

// Keep exact short phrases, including their qualifier and unit. A rise in
// EBITDA is not equivalent to a change in the EBITDA margin.
export function financialPhrases(text:string){
 if(/[?]|\b(?:not|never|might|could|would|if|expect\w*|guidance|targets?|plan(?:s|ned|ning)?)\b/i.test(text))return [];
 const metric=/\b(?:EBITDA|PBT|PAT|EPS|sales|revenue|net profit|operating profit)(?:\s+margin)?\s+(?:(?:has |have )?(?:increased|grew|rose|fell|declined|expanded|contracted|up|down) (?:by |to )?|by |(?:also )?has\s*-*\s*there is a growth of )[-+]?\d+(?:\.\d+)?\s*(?:%|bps)(?!\s*(?:[-–]|to\b))|\bcash (?:and|&) bank balances?(?: including mutual funds)? (?:is|was|stood at) (?:INR|Rs\.?|₹|USD|\$)\s*[\d,.]+\s*(?:crores?|million|billion)(?:[- ]plus)?/gi;
 return Array.from(text.matchAll(metric),m=>m[0]);
}

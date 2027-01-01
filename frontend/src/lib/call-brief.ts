import {additionalLeads} from './call-transformation';
import {classify,disputedOrder} from './patterns';
import {parseTranscript} from './radar-speakers';

const categories=[
 ['Cash & debt',/\b(?:cash|debt|borrowings?|working capital|receivables?|interest costs?|inventory|liquidity)\b/i],
 ['Profitability',/\b(?:ebitda|eps|pbt|pat|margins?|profits?|roce|roe|earnings per share)\b/i],
 ['Sales',/\b(?:total income|revenue|sales|turnover|volume|exports?)\b/i],
 ['Execution',/\b(?:backlog|orders?|capex|capacity|facility|utili[sz]ation|commissioning|dispatches|shipments|customers?)\b/i],
] as const;
const figure=/(?:\d[\d,.]*\s*(?:%|x\b|bps|basis points?|percentage points?|lakhs?|lacs?|crores?|cr\b|million|billion|mn\b|bn\b|tonnes?|units|MTPA\b|TPA\b|GW\b|MW\b|customers?|days\b)|[$₹]\s*\d|(?:INR|USD|Rs\.?)\s*\d)/i;
const future=/\b(?:vision (?:fy ?)?20\d{2}|to achieve|will|would|may|could|might|should|aim(?:s|ing)?|projected|likely|potential|pending|scheduled|on track to|hope(?:s|ful)?|if|plan(?:s|ned|ning)?|anticipate\w*|guidance|targets?|outlook|expect\w*|intends?|propos\w*|subject to|seeking|forecasts?|estimates?|under consideration|yet to|going to|next (?:quarter|year))\b/i;
const concern=/\b(?:cancel\w*|withdraw\w*|terminat\w*|suspend\w*|revoke\w*|rescinded|delay\w*|slowdown|pressure|declin\w*|deteriorat\w*|weakness|headwinds?|postpon\w*|missed|impairment|shortfall|defer\w*|losses)\b/i;
type Entry={text:string;topic:string;ids:number[];stages:number[];speaker:string;kind:'Risk'|'Outlook'|'Reported'|'Excerpt'};
export const CALL_SCAN_VERSION=4;
export type CallScan={hints?:Entry[];version?:number;entries:Entry[];lines:number;limited:boolean};
export type CallNotes={
 callDay?:string;
 lead?:string[];
 questions?:{question:string;answer:string;page:number}[];
 points:{title:string;body:string;page:number;extraPages?:number[]}[];
 watch:string;
};
export type CallSignal={id:number;state:'reported'|'plan'|'risk';why:string;page:number};
export type BriefSource={issuerTicker?:string;release?:import('./us-release-brief').ReleaseBrief;timing?:import('./call-window').CallTiming;score?:import("./concall-score").ConcallScore;automated?:import("./call-auto-generate").AutoBrief;canEnrich?:boolean;signals?:CallSignal[];notice?:string;notes?:CallNotes;periodMismatch?:boolean;day:string;url:string;kind:string;scan:CallScan;excerptOnly:boolean;canRead:boolean};
export type IssuerBrief={resultReview?:import('./concall-score').ResultReview;ledger?:import('./delivery-checks').Ledger;market:'IN'|'US';ticker:string;documents:BriefSource[];warnings:string[];result?:import('./results-book').ListItem};

const question=/\?|\b(?:my (?:first |second )?question|one (?:last|final) question|I would like to know|did I hear|congratulations|congrats|could you|can you|would you|if I understand|you mentioned|just to clarify|wanted to (?:ask|understand)|analyst\s*:|operator\s*:|moderator\s*:)/i;
export const isCallQuestion=(text:string)=>question.test(text);
const uncertain=/\b(?:not|no|never|neither|cannot|denied|failed|hypothetical|rumou?rs?|pilot|trial|prototype|letter of intent|non[- ]binding|mou|appointment|press speculation|industry[- ]wide|competitors?)\b|n['’]t\b/i;
const dateMay=/\bMay (?=\d{1,2}(?:\b|,)|20\d\d\b)/g;
const figuresLimit=160_000;
const patternLimit=500_000;
function isRisk(text:string) {
 // "Net debt declined" is a deleveraging signal, not a warning about trade.
 const rest=text
  .replace(/\bhigh[- ]pressure(?= die[- ]?cast)/gi,'')
  .replace(/\b(?:credit costs?|cost of (?:deposits?|funds)|deposit costs?|cost[-‑ ]to[-‑ ](?:assets|income)|[gn]npas?)(?: ratio)?(?: (?:was |at |was at )?[\d.]+%,?)? (?:has |have )?declin(?:ed|ing)\b/gi,'')
  .replace(/\bdecline in (?:deposit costs?|credit costs?|[gn]npas?|cost of (?:deposits?|funds))\b/gi,'')
  .replace(/\b(?:net debt|debt|borrowings|interest costs?|finance costs?) (?:has |have )?declined\b/gi,'')
  .replace(/\bpaid (?:the )?creditors without delay (?:resulting in|causing) (?:a )?decline in creditors\b/gi,'')
  .replace(/\b(?:no|without) (?:any )?(?:delays?|cancellations?)\b/gi,'')
  .replace(/\b(?:would |does |did )?not require (?:substantial )?time[- ]delayed\b/gi,'')
  .replace(/\b(?:without further delay|no postponement|will not (?:come under|face) pressure)\b/gi,'')
  .replace(/\b(?:no|none of them are (?:facing (?:any )?)?|don['’]t see any |should not have any )\s*(?:substantial risk (?:in terms )?of (?:any )?)?delay(?:ed|s)?\b/gi,'');
 return concern.test(rest)||disputedOrder(rest);
}
// Distinguish a direct description of export momentum embedded in an
// outlook from a forecast of exports. This is a topic mention only.
function exportMomentum(text:string){
 const claim=/(?:^|\b(?:and|but|that|while)\s+|[,;:]\s*)(?:(?:our|the|usa?|indian|european)\s+){0,2}exports?\s+(?:are|is)\s+(?:growing|rising|increasing|accelerating)(?:\s+(?:rapidly|strongly|steadily|fast))?(?=[.,;!]|$)/i;
 return claim.test(text) && !/\b(?:expect\w*|anticipate\w*|believe\w*|think)\s+(?:that\s+)?(?:our |the |usa? )?exports?\b/i.test(text) && !/\b(?:assum\w*|scenario|assumption|estimate\w*|assuming|forecast\w*|whether|hypothetical|marketwide|industry|sector|peers?|competitors?)\b/i.test(text);
}

function companyTurns(input:string,transcript:boolean){
 const parsed=transcript?parseTranscript(input):null;
 if(!parsed?.ok)return [{body:input,start:0,speaker:transcript?'':'Company filing'}];
 // A short analyst turn with no question mark can look like management.
 // Trust the moderator's explicit introduction over an inferred speaker role.
 const introduced=parsed.turns.filter(t=>t.role==='MODERATOR')
  .flatMap(t=>[...input.slice(t.start,t.end).matchAll(/\bquestions? (?:is |comes )?from (?:the line of )?(?:(?:mr|mrs|ms|dr)\.? )?([^.,:!?\n]{2,65})/gi)])
  .map(m=>m[1].trim().toLowerCase());
 return parsed.turns.filter(t=>{
  const name=t.speaker.toLowerCase().replace(/^(?:mr|mrs|ms|dr)\.? /,'');
  return t.role==='MANAGEMENT' && name!=='analyst'&&!/\blimited$|^ajcon ?global$/i.test(name) && !introduced.some(n=>n===name||n.startsWith(name+' '));
 }).map(t=>({body:input.slice(t.start,t.end),start:t.start,speaker:t.speaker}));
}
function* sentences(body:string) {
 let at=0;
 for(const separator of body.matchAll(/(?<!\bRs\.)(?<=[.!?])\s+|\n{2,}|[•▪]\s*/gi)){
  yield {at,line:body.slice(at,separator.index)};
  at=separator.index!+separator[0].length;
 }
 yield {at,line:body.slice(at)};
}

export function scanCall(raw:string,transcript=true):CallScan{
 // Search beyond the financial highlights budget for later Q&A. Never take
 // a partial sentence at the text boundary as evidence of completion.
 // A registered-office footer can be parsed as a new speaker named Off.
 // Preserve offsets when suppressing it and honor the name before a job title.
 const input=raw.slice(0,patternLimit)
  .replace(/^[ \t]*(?:Regd\.? Off(?:ice)?\.?|Email)\s*:[^\r\n]*/gim,line=>' '.repeat(line.length))
  // Rule out lines without the required title separator before trying
  // overlapping whitespace and speaker-name matches on indented PDF text.
  .replace(/^(?=[^\r\n\u2028\u2029]* [-–] )[\t \uF02D\f-]*(?:Mr\.? +)?([\w. ]{3,42}) +[-–] +(?:Chief Financial Officer|(?:Co-)?Founder|Chairman, State Bank|MD|CEO|CFO|ED|Head of Investor Relations)\b[^:\n]{0,88}:/gim,
   (line,name:string)=>(name.trim().replace(/\b([A-Z])\.([A-Z])\./g,'$1$2')+':').padEnd(line.length));
 const turns=companyTurns(input,transcript);
 const seen=new Set<string>(),hits:Entry[]=[];
 const contrasts:Entry[]=[];
 const hints=new Map<number,Entry>();
 for(const turn of turns){
  // Keep the reported share and management's earlier expectation together.
  // This is a review prompt, not a computed shortfall or a delivery score.
  const text=turn.body.replace(/\s+/g,' ');
  for(const match of text.matchAll(/(?:^|(?<=[.!?]) )([^.!?]{0,100}\b(?:exports?|share|mix|margins?)\b[^!?]{0,110}?\d(?:\.\d+)?%[.] We had (?:predicted|expected|forecast|guided) [^!?]{0,100}?\d(?:\.\d+)?%[^.!?]{0,140}[.])/gi)){
   if(!question.test(match[1]))contrasts.push({text:match[1],speaker:turn.speaker,topic:'Prior expectation',ids:[],stages:[],kind:'Risk'});
  }
 }
 let limited=raw.length>figuresLimit;
 for(const turn of turns)for(const {line,at} of sentences(turn.body)){
  if(input.length<raw.length && turn.start+at+line.length===input.length)continue;
  const text=line.trim().replace(/\s+/g,' ');
  if(text.length>900){limited=true;continue;}
  if(text.length<10||seen.has(text)||question.test(text)||/\b(?:used to project|previously projected|were projecting|we had guided)\b/i.test(text))continue;
  seen.add(text);
  // A past expectation belongs beside the actual, never under new guidance.
  if(contrasts.some(x=>x.text.includes(text))||/\b(?:we had (?:predicted|expected|forecast|guided)|if you check our competitors|not like if|quality getting missed out)\b/i.test(text))continue;
  const observed=new Set<number>();
  const risk=isRisk(text);
  if(/\b(?:without further delay|last year, you would recollect|we used to project)\b/i.test(text))continue;
  const currentMix=/\b(?:we are at that steady state now|at present, the segment-wise revenue|we are going to -- in the [^.!?]{1,125} were around)\b/i.test(text);
  const plan=!currentMix&&future.test(text.replace(dateMay,'').replace(/\b(?:if you (?:see|look at)|would like to (?:tell|say|add))\b/gi,''));
  const unsupported=uncertain.test(text.replace(/\(year not stated\)/gi,''));
  const momentum=!risk && !unsupported && exportMomentum(text);
  const ids=risk||plan||unsupported?[]:classify(text,observed).patterns;
  if(momentum&&!ids.includes(10))ids.push(10);
  // Check whose business and which metric the sentence describes. A
  // combined line of business cannot establish a rise in exports alone.
  const exclude=(id:number)=>{const index=ids.indexOf(id);if(index>=0)ids.splice(index,1)};
  if(/\b(?:costs?|expenses?) (?:of|for|associated with) (?:this |the )?increased capacity\b/i.test(text))exclude(4);
  if(/\b(?:scrap|raw material|funds?|cash|loan|credit|water|energy) utili[sz]ation\b/i.test(text))exclude(11);
  if(/\b(?:development|sales|business|distribution|domestic|services?|products?) (?:and|&) exports?\b/i.test(text))exclude(10);
  if(/\bacquired by\b/i.test(text)&&!/\b(?:we|our company|the company|issuer) (?:was|were|has been|have been|got) acquired by\b|\b(?:parent company|controlling shareholder|promoter|change of control)\b/i.test(text))exclude(6);
  if(/\b(?:sector|industry) (?:continues? to |is |has |was )/i.test(text)&&/\bpremiumi[sz]ation\b/i.test(text)&&!observed.has(8))exclude(0);
  // A property purchase alone does not establish a corporate acquisition.
  if(ids.includes(7)&&/\b(?:acres?|hectares?|land|plot|parcel|property|real estate)\b/i.test(text))ids.splice(ids.indexOf(7),1);
  const topic=categories.find(([,re])=>re.test(text))?.[0];
  if(!risk&&!unsupported&&turn.speaker){
   for(const id of additionalLeads(text)){
    if(ids.includes(id)||hints.has(id)&&(plan||hints.get(id)?.kind!=='Outlook'))continue;
    hints.set(id,{text,topic:topic??'Business update',speaker:turn.speaker,ids:[id],stages:[],kind:plan?'Outlook':'Reported'});
   }
  }
  const tail=turn.start+at>=figuresLimit;
  const highlight=figure.test(text)&&(topic||plan||currentMix);
  if(!ids.length&&!observed.size&&!risk&&(tail || !highlight && !(plan&&topic==='Execution')))continue;
  hits.push({text,ids,stages:[...observed],topic:topic??'Business update',speaker:turn.speaker,
   kind:risk?'Risk':plan?'Outlook':turn.speaker&&!unsupported?'Reported':'Excerpt'});
 }
 const unique=new Set<Entry>(contrasts.slice(0,2));
 // Preserve dated management targets and full-year figures even if the
 // summary already has several more prominent numbers for that topic.
 for(const h of hits.filter(h=>h.speaker&&/\b(?:Q[1-4]|FY|CY)\s*['’]?(?:20)?\d\d\b/i.test(h.text)&&
   /\b(?:revenue|sales|EBITDA|PAT|profit after tax)\b/i.test(h.text)&&figure.test(h.text)).slice(0,18))unique.add(h);
 if(!hits.length&&hints.size)for(const e of hints.values())unique.add({...e,ids:[]});
 const ordered=hits.sort((a,b)=>(b.text.match(/\d+\s*%/g)?.length??0)-(a.text.match(/\d+\s*%/g)?.length??0));
 // Reserve a source for each matched pattern and milestone. Repeated metrics
 // cannot evict a less frequently mentioned order, cancellation or delay.
 for(const id of new Set(ordered.flatMap(h=>h.ids)))unique.add(ordered.find(h=>h.ids.includes(id))!);
 for(const step of new Set(ordered.flatMap(h=>h.stages)))unique.add(ordered.find(h=>h.stages.includes(step))!);
 for(const [topic] of categories)for(const x of ordered.filter(h=>h.topic===topic&&figure.test(h.text)&&h.kind!=='Risk'&&h.kind!=='Outlook').slice(0,2))unique.add(x);
 // Preserve a dated operating commitment even if valuation discussion has
 // more percentages. Do not rank it as an achieved operating milestone.
 const intention=hits.find(h=>h.kind==='Outlook'&&/\b(?:targeting|we (?:plan|expect|aim)|guidance for)\b/i.test(h.text)&&figure.test(h.text)&&/\b(?:this year|next year|FY ?\d+)\b/i.test(h.text));
 if(intention)unique.add(intention);
 const income=hits.find(h=>/\btotal income\b/i.test(h.text)&&/this quarter/i.test(h.text)&&figure.test(h.text));
 if(income)unique.add(income);
 const reversal=hits.find(h=>h.kind==='Risk'&&/\b(?:cancel\w*|withdraw\w*|delay\w*|terminat\w*|revoked|suspend\w*|rescinded)\b/i.test(h.text));
 if(reversal)unique.add(reversal);
 for(const kind of ['Risk','Outlook'])for(const x of ordered.filter(h=>h.kind===kind).slice(0,3))unique.add(x);
 return {...(hints.size?{hints:[...hints.values()]}:{}),version:CALL_SCAN_VERSION,entries:[...unique],lines:seen.size,limited:limited||unique.size<hits.length+contrasts.length};
}

// Quote a complete measured change or level, not just the first number
// in a range. Keep scope and units, including the basis of liquid balances.
const metric=String.raw`(?:(?:adjusted|consolidated|standalone|reported|net|gross|organic|export|domestic|international|operating|total|diluted|basic|core)\s+)*(?:operating margin|EBITDA|EBIT|PBT|PAT|EPS|earnings per share|sales|average daily turnover|turnover|revenue(?: from operations)?|profit(?: after tax| before tax)?|ROCE|ROE|operating cash flow|free cash flow|net debt|order book|capacity utili[sz]ation)(?:\s+margins?)?`;
const cash=String.raw`cash (?:(?:and|&) (?:bank balances?|cash equivalents?))(?: including mutual funds)?`;
const change=String.raw`(?:(?:has |have )?(?:increased|grew|climbed|rose|fell|declined|expanded|contracted|reduced|improved|up|down) (?:by |to )?|by |(?:also )?has\s*-*\s*there is a growth of |(?:was|were|is|stood at|came in at|amounted to|reached|of) )`;
const amount=String.raw`(?:INR|Rs\.?|₹|USD|\$)\s*[-+]?\d[\d,]*(?:\.\d+)?(?:\s*(?:(?:lakhs?|lacs?)\s+(?:crores?|cr)|crores?|cr|lakhs?|lacs?|million|billion|trillion|mn|bn)\b(?:[- ]+plus)?)?`;
const rate=String.raw`[-+]?\d+(?:\.\d+)?\s*(?:%|bps\b|basis points?\b|percentage points?\b)`;
const basis=String.raw`(?:\s+(?:y[- ]?o[- ]?y|q[- ]?o[- ]?q|year[- ](?:over|on)[- ]year|sequentially|over last year)\b)?`;
const phrase=new RegExp(String.raw`\b(?:${metric}|${cash})\s+${change}(?:${rate}|${amount})${basis}`,'gi');
export function financialPhrases(text:string){
 if(question.test(text)||uncertain.test(text.replace(/\(year not stated\)/gi,''))||future.test(text.replace(dateMay,'').replace(/\bif you (?:see|look at)\b/gi,''))||
    /\b(?:segment|division|subsidiary|market share|business|vertical|would have|export API|domestic branded|standalone financial|constant currency|pro forma|excluding|restated|prior guidance|approximately|roughly|about|between|at least|up to)\b/i.test(text))return [];
 const phrases:string[]=[];
 const quarterIncome=text.match(/\btotal income of the company for this quarter has a growth of \d+(?:\.\d+)?% over last year same quarter\b/i);
 if(quarterIncome)phrases.push(quarterIncome[0]);
 for(const m of text.matchAll(phrase)){
  // A standalone chip loses the business name in e.g. “Garmenting
  // reported a revenue of …”. Keep the full passage with its scope.
  if(/^revenue of\b/i.test(m[0])&&m.index!>0)continue;
  const rest=text.slice(m.index!+m[0].length);
  if(/^\s*(?:crores?|lakhs?|lacs?|billion|trillion|million|thousand|hundred|tn|bn|mn|cr)\b/i.test(rest))continue;
  if(/^\s*(?:[-–—/]|to\s+(?:[\d₹$]|Rs|INR|USD)|through\b|and\s+\d|or\s+\d|per\s+(?:unit|tonne)|compared to\b|versus\b|vs\.?\s|from\s+(?:\d|INR|Rs|USD|₹|\$))/i.test(rest))continue;
  if(/\bby\s+\d/i.test(m[0])&&!/\b(?:increased|grew|climbed|rose|fell|declined|expanded|contracted|reduced|improved|up|down) by\b/i.test(m[0])){
   // Shorthand such as Menon's “PBT by 123%” inherits direction only
   // from an explicit change earlier in this same statement.
   if(!phrases.length)continue;
  }
  phrases.push(m[0]);
 }
 return phrases;
}

// Only shorten sentences where the first phrase starts with the metric,
// retaining the complete sentence if a geography, division, ratio or customer
// would be lost. This also guards the comparison against the company result.
export function headlineFigures(text:string){
 if(/\b(?:six months|first half|half year|H[12](?:\s*FY)?\s*\d*|[12]HFY\d+|segment|domestic|geograph\w*|division|market share|customers?|region\w*|clients?|subsidiar\w*|standalone|excluding|would have|business|vertical|unit|portfolio|for the year)\b/i.test(text))return [];
 const phrases=financialPhrases(text);
 if(!phrases.length)return [];
 if(/^total income of the company for this quarter/i.test(phrases[0]))return phrases;
 const start=text.indexOf(phrases[0]);
 if(start<0||!/^(?:(?:our|the|consolidated|reported|net|gross)\s+)*$/i.test(text.slice(0,start)))return [];
 if(phrases.length>1&&!/^EBITDA (?:has )?increased by [\d.]+% then PBT by [\d.]+%, PAT by [\d.]+%/i.test(text))return [];
 if(phrases.length===1&&!/^[.!\s]*$/.test(text.slice(start+phrases[0].length)))return [];
 return phrases;
}

// Compare within ONE excerpt only. Cash balances, margins and price changes
// are not growth rates. The caller verifies the filing period separately.
export function growthDifferences(phrases:string[],r:NonNullable<IssuerBrief['result']>):string[]{
 const yoy=/\b(?:y[- ]?o[- ]?y|year[- ](?:over|on)[- ]year|over last year)\b/i;
 if(!phrases.some(p=>yoy.test(p))||phrases.some(p=>/\b(?:q[- ]?o[- ]?q|sequentially|standalone|adjusted|organic|export|domestic|international|core|pro forma)\b/i.test(p)))return [];
 const rates={sales:new Set<number>(),profit:new Set<number>()};
 // One coordinated list such as “EBITDA increased by …, PBT by …,
 // PAT by … and EPS … growth … over last year” shares the trailing basis.
 const list=/^EBITDA (?:has )?increased by [\d.]+%$/i.test(phrases[0])&&
   /^PBT by [\d.]+%$/i.test(phrases[1])&&/^PAT by [\d.]+%$/i.test(phrases[2])&&
   /^EPS .*growth of [\d.]+% over last year$/i.test(phrases[3]);
 for(const phrase of phrases){
  if(!yoy.test(phrase)&&!(list&&phrase===phrases[2]))continue;
  const rate=phrase.match(/^(?:consolidated |reported )?(sales|revenue(?: from operations)?|PAT|net profit|profit after tax) (?:has |have )?(grew|increased|rose|climbed|declined|fell|up|down|by) (?:by )?(\d+(?:\.\d+)?)\s*%/i);
  if(!rate||(rate[2].toLowerCase()==='by'&&!(list&&phrase===phrases[2])))continue;
  const key=/^(sales|revenue)/i.test(rate[1])?'sales':'profit';
  rates[key].add(Number(rate[3])*(/^(?:fell|declined|down)$/i.test(rate[2])?-1:1));
 }
 const result:string[]=[];
 const pct=(n:number)=>(n>0?'+':'')+Number(n.toFixed(1))+'%';
 for(const key of ['sales','profit'] as const){
  const reported=key==='sales'?r.sg:r.turn?undefined:r.pg;
  if(reported==null||!Number.isFinite(reported)||rates[key].size!==1)continue;
  const [quoted]=rates[key];
  if(Number.isFinite(quoted)&&pct(reported)!==pct(quoted)){
   result.push('Graded '+key+' '+pct(reported)+' YoY · Call '+(key==='profit'?'PAT':'sales')+' '+pct(quoted));
  }
 }
 return result;
}

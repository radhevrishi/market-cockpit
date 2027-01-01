import type {CallScan} from './call-brief';
import {parseTranscript} from './radar-speakers';

const topics=['Growth','Margins','Growth drivers','Order book','Capacity','Risk','Outlook'] as const;
type Topic=typeof topics[number];
type Kind='Reported'|'Risk'|'Outlook';
type Point={title:Topic;body:string;speaker:string;page?:number;kind:Kind};
type Summary={points:Point[];lead:string[];watch?:string};
type Candidate={body:string;speaker:string;page?:number;kind:Kind;score:number;topic:Topic};

const executive=/\b(?:CEO|CFO|MD|COO|CMD|management|chief (?:executive|financial|operating) officer|managing director|chairman|executive director)\b/i;
const excluded=/\b(?:analyst|research|participant|moderator|coordinator|operator|host|investor|question|limited|securities|unidentified|audience|meeting audio|presentation link|duration|disclaimer|unknown|unverified|company filing|automated transcript|classification|CIN|corporate office|registered office)\b/i;
const nameKey=(name:string)=>name.toLowerCase().replace(/^(?:mr|mrs|ms|dr|shri)\.?\s+/,'').replace(/[^a-z]/g,'');
const question=/\?|\b(?:questions?|can you|could you|would you|you (?:said|mentioned|guided)|congratulations|congrats|if I understand|wanted to (?:ask|understand)|thanks? for (?:taking (?:my|our)|the opportunity)|just to clarify)\b/i;

// Several publishers place the name in its own column or on a line above
// the speech. Keep all page boundaries, and leave ordinary colon layouts alone.
export function normalizeSpeakerLabels(text:string){
 // These PDF footers otherwise look exactly like a change of speaker.
 text=text.replace(/^[ \t]*(?:classification[ \t]*:[ \t]*(?:internal|public|private|confidential)|CIN[ \t]*:[ \t]*[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}|(?:registered|corporate) office[ \t]*:[^\r\n\f]{0,180})[ \t]*(?=[\r\n\f]|$)/gim,'');
 text=text.replace(/^([A-Z][A-Za-z. ]{1,40})['’]s opening remarks:[ \t]*$/gm,'$1 (Management):');
 if((text.match(/^[ \t]*(?:Moderator|Operator|Analyst|CEO|CFO|Management)\s*:/gim)??[]).length>=3)return text;
 return text.split('\f').map(page=>page.split('\n').map(line=>{
  const label=line.match(/^[ \t]*((?:(?:Mr|Mrs|Ms|Shri|Dr)\.? )?[A-Z][A-Za-z.'’-]{0,28}(?: [A-Z][A-Za-z.'’-]{0,28}){0,3})(.*)$/);
  if(!label||/\b(?:Limited|Ltd|India|Transcript|Call|Officer|Results|Disclaimer|Participants|Secretary|Director|Public Copy|Confidential)\b/i.test(label[1]))return line;
  const [,name,tail]=label;
  if(!name.includes(' ')&&!/^(?:Analyst|Moderator|Operator|Management|CEO|CFO|Participant)$/i.test(name))return line;
  if(!tail.trim()&&!/[.?!]$/.test(name))return name+':';
  if(/^[ \t]{2,}[A-Za-z]/.test(tail))return name+': '+tail.trimStart();
  if(/^\s*(?:[-–—] |\()/.test(tail)&&!tail.includes(':'))return name+' ('+(executive.test(tail)?'Management':'Participant')+'):';
  return line;
 }).join('\n')).join('\f');
}

// Resolve roles against the full call. Keep even one-off speaker labels as
// boundaries: the parser can omit a short analyst turn with no question mark.
function transcript(raw:string){
 const original=raw.slice(0,500_000).replace(/\r/g,'');
 const text=normalizeSpeakerLabels(original).replace(/\f/g,'\n\f\n')
  .replace(/\b(Analyst|Participant|Question)\s+\d{1,2}\s*:/gi,'$1:');
 const parsed=parseTranscript(text);
 const roles=new Map(Object.entries(parsed.roles).map(([name,role])=>[nameKey(name),role]));
 const headers=[...text.matchAll(/(?:^|(?<=[.!?]))[ \t]*((?:(?:Mr|Mrs|Dr|Ms|Shri)\.?[ \t]+)?[A-Z][A-Za-z.'’-]{0,28}(?:[ \t]+[A-Z][A-Za-z.'’-]{0,28}){0,4})(?:[ \t]*(?:[-–—,][ \t]*|\()([^:\n()]{2,76})\)?)?[ \t]*:[ \t]*/gm)].filter(m=>!/^(?:Business|Institutional Initiatives|summary|Outlook|Guidance|Revenue|Sales|Growth|EBITDA|Margin|Total|Net Profit|Performance|Financial Performance|Key Highlights|Order book|Profitability|Financials|Moderator Team|capacity)$/i.test(m[1]));
 const blocks=headers.map((m,i)=>({
  speaker:m[1].replace(/\s+/g,' '),role:m[2]||'',key:nameKey(m[1]),at:m.index!+m[0].length,
  body:text.slice(m.index!+m[0].length,headers[i+1]?.index),
 }));
 const head=original.slice(0,12000).replace(/\s+/g,' ').toLowerCase();
 const roster=nameKey(original.slice(0,12000).match(/\bmanagement\s*:\s*([\s\S]{0,1500}?)(?:\bmoderator\b|\banalysts?\s*:|\bpage \d)/i)?.[1]??'');
 const officers=new Set<string>();
 for(const {speaker,key} of blocks){
  if(key.length<6||!speaker.includes(' ')||officers.has(key))continue;
  const name=speaker.toLowerCase();
  const pos=Math.max(head.indexOf(name),head.indexOf(name+' - '),head.indexOf(name+' – '));
  if(pos>=0&&/^[ ,:–—-]*(?:[-–—] |the |group |executive |whole[- ]time |joint |co[- ]?)?(?:CEO|CFO|founder|chairman|MD|director|chief (?:financial|executive|operating) officer|managing director)\b/i.test(head.slice(pos+speaker.length,pos+speaker.length+55)))officers.add(key);
 }
 const blocked=new Set<string>();
 const approved=new Set(blocks.filter(b=>executive.test(b.speaker+' '+b.role)||officers.has(b.key)||b.key.length>=6&&roster.includes(b.key)).map(b=>b.key));
 const introduced=[...text.matchAll(/\bquestions?\s+(?:(?:is|comes|will be)\s+)?from\s+(?:the line of\s+)?(?:Mr\.?\s+|Ms\.?\s+)?([A-Za-z.'’-]+(?:[ \t]+[A-Za-z.'’-]+){0,3})/gi)].map(m=>nameKey(m[1]));
 for(const {speaker,role,key,body} of blocks){
  if(excluded.test(speaker)||/^(?:Q|DN|BSE|NSE|date|website|email|telephone|CIN|scrip code|subject|symbol)$/i.test(speaker)||(!executive.test(role)&&excluded.test(role))||(!approved.has(key)&&roles.get(key)==='ANALYST')||roles.get(key)==='MODERATOR'||
    introduced.some(name=>name===key||name.startsWith(key+'from')||name.startsWith(key+'of'))||
    (!approved.has(key)&&/\b(?:my (?:\w+ )?question|one last question|wanted to (?:ask|understand)|thank\w* (?:you )?for (?:taking (?:my|our)|the opportunity))\b/i.test(body.slice(0,280))))blocked.add(key);
 }
 const pages=[...text.matchAll(/\f/g)].map(m=>m.index!);
 let page=1;
 const turns=blocks.filter(({key,body})=>!blocked.has(key)&&
  (approved.has(key)||key.length>=3&&roles.get(key)==='MANAGEMENT'&&!question.test(body)));
 const passages=[];
 for(const turn of turns){
  while(page<=pages.length&&pages[page-1]<turn.at)page++;
  for(const [offset,part] of turn.body.split('\f').entries()){
   passages.push({speaker:turn.speaker,body:part,...(pages.length?{page:page+offset}:{})});
  }
 }
 return {passages,blocked};
}

const value=/(?:\d[\d,.]*\s*(?:%|percent\b|bps\b|basis points?\b|percentage points?\b|lakhs?\b|crores?\b|crs?\b|million\b|billion\b|mn\b|bn\b|[mg]w\b|m?tpa\b|tonnes?\b|units\b|beds\b|acres?\b|machines?\b|stores?\b|customers?\b)|[$₹€£]\s*\d|(?:INR|USD|Rs\.?)\s*\d)/i;
const ratio=/\d\s*(?:%|percent\b|bps\b|basis points?\b|percentage points?\b)/i;
const margin=/\b(?:margins?|NIMs?)\b/i;
const sales=/\b(?:revenues?|sales|turnover|top[- ]?line|(?:total|operating|net interest) income|NII|AUM|advances|loan book|disbursements?|premiums?)\b/i;
const earnings=/\b(?:EBITDA|EBIT|PBT|PAT|profits?|EPS|earnings per share|net income)\b/i;
const comparison=/\b(?:year[- ](?:over|on)[- ]year|y[- ]?o[- ]?y|q[- ]?o[- ]?q|last year|a year ago|previous year|sequentially|corresponding (?:period|quarter))\b/i;
const change=/\b(?:grew|growth|grown|increas\w*|rose|up|down|higher|lower|declin\w*|fell|dropped|doubled|tripled|expanded|contracted|flat|compared (?:to|with))\b/i;
const driver=/\b(?:growth drivers?|drove|driven by|led by|boosted|lifted|fuelled|supported by|attribut\w* to|on the back of|contributed to|on account of|due to)\b/i;
const segment=/\b(?:exports?|volumes?|shipments?|deliveries|segment|division|vertical|new (?:markets?|products?|customers?)|revenue from (?!operations))\b/i;
const headwind=/\b(?:fall|lower|fell|declin\w*|down|weaker|pressure|loss|drop\w*|negative|contracted)\b/i;
const orders=/\b(?:order[- ]?(?:book|intake|inflows?|backlog|wins?)|backlog|(?:new|firm|pending|outstanding|export|purchase|confirmed|fresh) orders?|orders? (?:are|of|worth|received|booked|secured|won|grew|rose|stood|reached)|(?:won|received|secured|booked) (?:a |an |the )?(?:new )?(?:orders?|contracts?))\b/i;
const capacity=/\b(?:capacit(?:y|ies)|(?:plant|factory|mill|refinery|pipeline) utili[sz]ation|(?:new|additional|expanded) (?:plant|factory|production line|facility|beds)|(?:plant|factory|facility|production line) (?:opened|started|commissioned|expansion)|commission(?:ed|ing)\b.{0,45}\b(?:plant|facility|production line|factory))\b/i;
const future=/\b(?:will|would|may|could|might|should|guidance|targets?|intent|intend\w*|outlook|aim\w*|plan(?:s|ned|ning)?|expect\w*|anticipate\w*|projects? to|projected|likely|potential|propos\w*|come into operation by|forecasts?|estimating|scheduled|subject to|if|on track to|going to|next (?:financial |fiscal )?(?:year|quarter)|yet to)\b|['’]ll\b/i;
const risk=/\b(?:delay(?:ed|s)?|postpon\w*|cancell?\w*|deferr\w*|slowdown|shortfalls?|headwinds?|margin pressure|demand (?:fell|declined|weakened)|weak(?:er)? demand|impairment|net loss|loss after tax)\b/i;
const quarter=/\b(?:q[1-4]|[1-4]q|quarter|quarterly)\b|\bq[1-4]fy/i;
const half=/\b(?:H[12]|[12]H|half[- ]year(?:ly)?|first half|six months|nine months)\b|\bH[12]fy/i;

function candidate(body:string,speaker:string,page?:number,sourceKind?:Kind):Candidate|undefined{
 if(/^\d{1,3} [A-Z][a-z]+ |\b(?:opening remarks|thank you|is that right|understood|just to make|as per your|last call|Mr\.|you mentioned)\b/i.test(body))return;
 if(/\b(?:not|no|none|never|without|neither|cannot)\b|n['’]t\b/i.test(body)&&(risk.test(body)||orders.test(body)||capacity.test(body)))return;
 if(body.length<12||body.length>275||!/^[A-Z0-9₹$]/.test(body)||!/[.!%]$/.test(body)||question.test(body))return;
 if(/^(?:yes|no|it|that|this(?! (?:year|quarter|month|fiscal|financial))|so that|correct|okay|sure|you|they|which|your|if I|as I said|we had guided)\b|\.\.\.|…|--|\b(?:inaudible|page \d+|competition|competitors?|peers?|hypothetical|rumou?rs?|industry[- ]wide|GDP|forward[- ]looking|used to project|previous(?:ly)? (?:guided|guidance)|regulatory guidance|prior guidance|had given|last time|had (?:projected|guided|predicted|expected)|non[- ]binding|letter of intent|unconfirmed)\b/i.test(body))return;
 if(/^(?:I think (?:you|the market)|Let us say|Like to answer|But then|Whatever|As you|What we|Basically|Apart from that|Our focus)\b/i.test(body))return;
 if(/\b(?:industry|sector|economy|market as a whole)\b/i.test(body)&&!/\b(?:our|we|company)\b/i.test(body))return;
 const measured=value.test(body);
 const growth=change.test(body)||/\d\s*%/.test(body)&&comparison.test(body);
 const business=sales.test(body)||earnings.test(body);
 const caution=risk.test(body);
 const projected=future.test(body.replace(/\bMay (?=\d)|\bif you (?:see|look at)\b/gi,''))||/\b(?:going forward|we are looking at|we['’]re looking at)\b/i.test(body);
 const kind=caution||sourceKind==='Risk'?'Risk':projected||sourceKind==='Outlook'?'Outlook':'Reported';
 let topic:Topic;
 // A revenue comparison can end with "driven by capacity additions".
 // The stated amount and rate describe sales, not installed capacity.
 const salesAt=body.search(sales);
 const revenueFirst=salesAt>=0&&salesAt<=45&&salesAt<body.search(capacity)
  &&measured&&growth&&comparison.test(body);
 if(orders.test(body)&&(measured&&!margin.test(body)||/\b(?:confirmed|won|received|secured|cancelled|booked)\b/i.test(body))&&!/\b(?:court|tax|tribunal|tenders?|bids?|RFQs?|pipeline|proposed|potential|expected orders?|no orders?)\b/i.test(body))topic='Order book';
 else if(margin.test(body)&&ratio.test(body)&&!/\bmargin of safety\b/i.test(body))topic='Margins';
 else if(revenueFirst)topic='Growth';
 else if(capacity.test(body)&&!/\b(?:financial|individual|borrowing|lending|debt|personal) capacity\b/i.test(body)&&
   (measured||/\b(?:commission\w*|expanded|opened|operational|installed|added|expansion)\b/i.test(body)))topic='Capacity';
 else if(driver.test(body)&&!/\b(?:structural growth|growth opportunities|country continues|sustainable growth|long[- ]term growth|market growth|cost growth|growth ambitions|growth story|growth drivers?[.!]$)/i.test(body)&&(/\bgrowth\b/i.test(body)||business)&&!headwind.test(body))topic='Growth drivers';
 else if(measured&&growth&&(business||/\b(?:deposits?|exports?(?! tax| duty)|volumes?|shipments?|deliveries)\b/i.test(body))
   &&!(/\bprices? (?:have |has )?(?:gone |come )?(?:up|down|rose|increased|fallen)\b/i.test(body)&&!sales.test(body)))topic='Growth';
 else if(caution&&body.length>=30)topic='Risk';
 else if(projected&&measured&&/\b(?:capex|capital expenditure|growth guidance|expansion|guidance|investment|budgeted)\b/i.test(body))topic='Outlook';
 else return;
 const score=(measured?12:0)+(quarter.test(body)?6:0)+(comparison.test(body)?5:0)+(half.test(body)?-7:0)
  +(kind==='Outlook'?-16:0)+(body.length<=175?3:0)+(page?1:0)
  +(topic==='Growth'?(sales.test(body)?8:0)+(/\bconsolidated\b/i.test(body)?5:0)-(segment.test(body)?7:0):0)
  +(topic==='Growth'&&/\b(?:revenue|net interest income|total income)\b/i.test(body)?4:0)
  +(topic==='Margins'&&/\b(?:EBITDA|operating|NIM)\b/i.test(body)?4:0)
   +(topic==='Capacity'&&/\b(?:commissioned|installed|operationalized|construction)\b/i.test(body)?12:0)
  +(topic==='Order book'&&/\border[- ]?book|backlog\b/i.test(body)?5:0);
 return {body,speaker,...(page?{page}:{}),kind,topic,score};
}

function split(body:string){
 return body.replace(/^\s*page \d+(?: of |\s*\/\s*)\d+\s*$/gim,'\n')
  .replace(/^[ \t]*(?:[•▪●\uf0b7\uf02d]|[a-z]\. |[ivx]{1,5}\. |o )[ \t]*/gm,'\n\n')
  .split(/(?<!\b(?:Rs|Mr|Ms|Dr|vs|e\.g|i\.e|U\.S)\.)(?<=[.!?])\s+|\n\s*\n/gi)
  .map(s=>s.trim().replace(/\s+/g,' ').replace(/^(?:And|So|Now|Well)[, ]+([a-z])/,(s,c)=>c.toUpperCase()))
  .filter(Boolean);
}

export function autoSummary(text:string,scan:CallScan):Summary{
 const {passages,blocked}=transcript(text);
 const byText=new Map<string,Candidate>();
 function consider(body:string,speaker:string,page?:number,kind?:Kind){
  if(byText.has(body))return;
  const item=candidate(body,speaker,page,kind);
  if(item)byText.set(body,item);
 }
 for(const p of passages){
  const lines=split(p.body);
  for(const [i,s] of lines.entries()){
   const next=lines[i+1];
   // Keep an immediately stated single-customer qualification with an order.
   const qualifier=next&&orders.test(s)&&/^(?:That|This|It) is (?:only |all )?(?:with|from|for) (?:one|a single) customer[.!]$/i.test(next);
   consider(qualifier?s+' '+next:s,p.speaker,p.page);
  }
 }
 for(const e of [...scan.entries,...(scan.hints??[])]){
  if(!e.speaker?.trim()||e.kind==='Excerpt'||excluded.test(e.speaker)||blocked.has(nameKey(e.speaker))||question.test(e.text))continue;
  const lines=split(e.text);
  if(lines.length===1)consider(lines[0],e.speaker,undefined,e.kind);
 }
 const ranked=[...byText.values()].sort((a,b)=>b.score-a.score);
 const used=new Set<Candidate>();
 const points:Point[]=[];
 for(const title of topics){
  let pick=ranked.find(x=>x.topic===title&&!used.has(x));
  if(!pick&&title==='Growth drivers')pick=ranked.find(x=>x.topic==='Growth'&&segment.test(x.body)&&!headwind.test(x.body)&&!used.has(x)&&x.kind==='Reported');
  if(!pick)continue;
  used.add(pick);
  points.push({title,body:pick.body,speaker:pick.speaker,kind:pick.kind,...(pick.page?{page:pick.page}:{})});
 }
 const lead:string[]=[];
 const keys=new Set<string>();
 for(const item of ranked){
  if(used.has(item)||item.kind!=='Reported'||item.body.length>170||!value.test(item.body)||half.test(item.body))continue;
  if(!['Growth','Margins','Growth drivers'].includes(item.topic))continue;
  const key=margin.test(item.body)?'Margins':sales.test(item.body)?'Sales':earnings.test(item.body)?'Earnings':'Operations';
  if(keys.has(key)||/^(?:like|but|as I|I |if |because|they|he |she |on that|given that|as mentioned)/i.test(item.body))continue;
  keys.add(key);
  lead.push(item.body);
  if(lead.length===2)break;
 }
 const checks:Partial<Record<Topic,string>>={
  'Order book':'Check how much of the order book converts into sales in the next reporting period.',
  Capacity:'Check commissioning dates and plant utilisation against the next operating update.',
  Margins:'Compare margins on the same basis when the next results are released.',
  Growth:'Compare growth for the same business and reporting period in the next results.',
  Outlook:'Compare the guidance with the reported result for the same period and measure.',
 };
 const next=(['Order book','Capacity','Margins','Growth','Outlook'] as const).find(t=>points.some(p=>p.title===t));
 return {points,lead,...(next?{watch:checks[next]}:{})};
}

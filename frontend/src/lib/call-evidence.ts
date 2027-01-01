import {speakerTurns} from './call-auto-qa';
import {parseTranscript} from './radar-speakers';

export interface Voice {
 milestone?:string;
 management?:{facts:number;confidence:number;risks:number;quote:string};
 analysts?:{praise:number;concern:number;quote:string};
}
const praise=/\b(?:congratulations|congrats|impressive|excellent|great (?:quarter|results|execution)|strong execution)\b/i;
const concern=/\b(?:concern(?:ed|s)?|downside|deteriorat\w*|disappoint\w*|missed|margin pressure|slowdown|weakness|delay(?:ed|s)?|headwinds?)\b/i;
const confidence=/\b(?:confident|on track|ahead of (?:plan|schedule)|strong visibility)\b/i;
const denial=/\b(?:not|no|never|lack|less|without|isn't|aren't)\s+(?:very |any |particularly )?$/i;
function affirmed(s:string,re:RegExp){
 const i=s.search(re);
 return i>=0&&!denial.test(s.slice(0,i));
}
const quantified=/(?:\d[\d,.]*\s*(?:%|bps\b|crores?\b|million\b|billion\b|units\b|tons?\b|customers?\b)|[$₹]\s*\d)/i;
// Some exchange PDFs place names above speech or in a left-hand column.
// The Q&A parser preserves even one-off names as boundaries. For scoring,
// require independent role evidence rather than inferring a role from style,
// how often the person speaks, or the absence of a question mark.
const normalize = (s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const officer=/^(?:(?:group|deputy|joint|executive|vice|president and|non executive|co) )*(?:managing director|chief (?:executive|operating|financial(?: and strategy)?) officer|whole time director|executive director|chairman|founder|md|cmd|ceo|cfo|coo)\b/;
const caller=/\b(?:questions? (?:(?:is|comes|will be) )?from (?:the line of )?|next in line (?:is )?)(?:(?:mr|mrs|ms|dr|shri) )?(.+)/;
// SEC exhibit tables arrive as "name | role | speech". Preserve that
// boundary even when the name belongs to an unknown/one-off participant.
// Also accept conventional U.S. standalone "Name -- Chief ... Officer".
function dialogue(text:string){
 return text.replace(/^([A-Z][A-Za-z.'’-]+(?: [A-Z][A-Za-z.'’-]+){0,4}) +\| +([^\n\f]+)$/gm,
  (_,name:string,tail:string)=>{
   const [first,...rest]=tail.split(' | ');
   if(/^(?:CEO|CFO|COO|Chief (?:Executive|Financial|Operating) Officer|Analyst|Operator|Moderator)$/i.test(first))return name+' ('+first+'): '+rest.join(' ');
   return name+': '+tail;
  })
  .replace(/^([A-Z][A-Za-z.'’-]+(?: [A-Z][A-Za-z.'’-]+){1,4})(?: *, +| +-- +)([^:\n\f]{2,80}) *:? *$/gm,
   (line,name:string,title:string)=>officer.test(normalize(title))||/\b(?:analyst|operator|moderator)\b/i.test(title)?name+' ('+title+'):':line)
  // Numbered headings are not speaker labels.
  .replace(/^(\s*\d+\. (?:Business|Institutional Initiatives|Financial Results|Profitability & Asset Quality)):[ \t]*$/gim,'$1.');
}
function layoutTurns(text:string){
 // Stop before callers introduce themselves as directors of other firms.
 const head=' '+normalize(text.slice(0,12000)).split(/\b(?:question and answer session begins|proceed (?:to|towards) (?:the )?q a session|first question|questions? (?:is )?from)\b/,1)[0]+' ';
 const all=speakerTurns(dialogue(text));
 if(all.length<4)return [];
 const management=new Set<string>(),analysts=new Set<string>(),hosts=new Set<string>();
 const checked=new Set<string>();
 for(const [i,t] of all.entries()){
  const {key,title}=t;
  if(/\b(?:operator|moderator|coordinator|host)\b/i.test(key+' '+title))hosts.add(key);
  if(/^(?:analyst|questioner|q)(?: \d+)?$/.test(key)||/\banalyst\b/i.test(title))analysts.add(key);
  const last=all[i-1];
  if(last&&hosts.has(last.key)){
   const introduced=normalize(last.text).match(caller)?.[1];
   if(introduced&&(introduced+' ').startsWith(key+' '))analysts.add(key);
  }
  if(/^(?:ceo|cfo|coo|md|management)$/.test(key))management.add(key);
  if(checked.has(key)||!key.includes(' ')||key.length<5||/\b(?:participants?|analysts?|limited|unknown|unidentified|investor|capital|securities)\b/.test(key))continue;
  checked.add(key);
  const token=' '+key+' ';
  // Require the printed title immediately after the exact name. An analyst
  // next to an executive in the participant list must not inherit that title.
  for(let at=head.indexOf(token);at>=0;at=head.indexOf(token,at+1)){
   const after=head.slice(at+token.length,at+token.length+80);
   if(officer.test(after))management.add(key);
   if(/^(?:analyst|investor(?! relations)|moderator|host)\b/.test(after))analysts.add(key);
  }
 }
 const turns=all.flatMap(t=>{
  const exec=management.has(t.key);
  // Omit both unassigned speakers and contradictory role evidence.
  if(hosts.has(t.key)||exec===analysts.has(t.key))return [];
  const body=t.text.replace(/\s+/g,' ').trim();
  if(exec&&/\b(?:my (?:first |second |next )?question|I wanted to (?:ask|understand)|thanks? for taking my|next question (?:is |comes )?from)\b/i.test(body))return [];
  return [{role:exec?'MANAGEMENT':'ANALYST',body}];
 });
 return turns.reduce((n,t)=>n+(t.role==='MANAGEMENT'?t.body.length:0),0)>=1500?turns:[];
}
const measure=/\b(?:revenues?|sales|ebitda|pbt|pat|eps|profits?|turnover|margins?|volumes?|orders?|cash|debt|income|growth|advances|deposits|nii|nim|npa|ebit|business|subscribers?|customers?)\b/i;
const standardFact=/\b(?:reported|grew|increased|achieved|delivered|declined|stood at|recorded|sold|reached|commissioned|reduced)\b/i;
const actual=/\b(?:grown|rose|fell|improved|expanded|contracted(?= by| to| \d)|stands? at|amounted to|came in at|up by|down by)\b/i;
const prospective=/\?|\b(?:expects?|expected|expecting|targets?|targeting|aims?|projected|forecasts?|plans?|planning|guidance|outlook|may|should|would|might|if|hope|likely|going to|next (?:quarter|year)|industry|assume|hypothetical|illustration|example|you said|you mentioned)\b/i;
function hasOutcome(line:string,layout:boolean){
 if(!quantified.test(line)||/\b(?:target|expect|will|could|forecast|plan)\b/i.test(line))return false;
 if(!layout)return standardFact.test(line)||/\b(?:was|were)\b/i.test(line);
 const measured=/\b(?:was|were) (?:at |up |down |about |around |only |almost |roughly |approximately |over |close to |now |INR ?|Rs\.? ?|USD ?|of )*[$₹\d]/i.test(line);
 return /[.!]$/.test(line)&&measure.test(line)&&!prospective.test(line)&&(standardFact.test(line)||actual.test(line)||measured);
}
// “As far as deposits are concerned” is a transition, not a risk.
function sentiment(line:string){
 return line.replace(/\b(?:as far as|as regards)[^.!?]{1,120}\b(?:is|are|was|were) concerned\b/gi,'')
  .replace(/\b(?:no|never|not|without|[a-z]+n['’]t)\b(?:[ ,]+[a-z]+){0,4}[ ,]+(?:concerns?|delays?|headwinds?|confident|slowdown|weakness|margin pressure)\b/gi,'')
  .replace(/\b(?:missed out|missed your|procedural delay|delay in starting|technical delay)\b/gi,'');
}
export function readVoice(text:unknown):Voice|undefined{
 if(typeof text!=='string'||text.length<100)return;
 const s=text.slice(0,120000);
 // A listed company can forward another issuer's entire transcript.
 if(/\b(?:information|intimation) received from [^,.;]{2,90}\b(?:limited|ltd)\b/i.test(s.slice(0,3500).replace(/\s+/g,' ')))return;
 const edgar=/^EX-?99\b/i.test(s.trimStart());
 const p=parseTranscript(s);
 const turns=p.ok?p.turns.map(t=>({role:t.role,body:s.slice(t.start,t.end)})):layoutTurns(s);
 if(!turns.length)return;
 const m={facts:0,confidence:0,risks:0,quote:''},a={praise:0,concern:0,quote:''};
 let milestone:string|undefined;
 const seen=new Set<string>();
 for(const t of turns){
  if(t.role!=='MANAGEMENT'&&t.role!=='ANALYST')continue;
  const lines=t.body.split(/(?<!\bRs\.)(?<=[.!?])\s+|\n+/);
  for(const raw of lines){
   const line=raw.trim().replace(/\s+/g,' ');
   if(!line||seen.has(line))continue;
   seen.add(line);
   const tone=p.ok?line:sentiment(line);
   if(t.role==='ANALYST'){
    // A caller asking about the reversal of a past headwind isn't flagging a new concern.
    const resolved=!p.ok&&/\b(?:had been a headwind|back out (?:the )?headwinds?|headwinds? (?:goes?|went) away)\b/i.test(tone);
    const bad=!resolved&&affirmed(tone,concern),good=affirmed(tone,praise);
    if(bad)a.concern++;
    if(good)a.praise++;
    if((bad||good)&&(!a.quote||bad))a.quote=line.slice(0,220);
   }else{
    if(!p.ok&&line.includes('?'))continue;
    if(!milestone&&/\b(?:trial|phase (?:[123]|i{1,3})|clinical|enrolment|enrollment|commissioning|launch)\b/i.test(line)&&/\b(?:plan|will|expect|target|anticipate|aim)\w*\b/i.test(line)&&/\b(?:20\d\d|fy\s*\d{2}|q[1-4])\b/i.test(line))milestone=line.slice(0,240);
    const fact=hasOutcome(line,!p.ok);
    if(fact)m.facts++;
    if(affirmed(tone,confidence))m.confidence++;
    if(affirmed(tone,concern))m.risks++;
    const bestFact=fact&&(p.ok&&!edgar||m.facts===1||m.quote.length>220&&line.length<=220);
    if(bestFact||(!m.quote&&(m.confidence||m.risks)))m.quote=line.slice(0,p.ok?220:360);
   }
  }
 }
 if(!m.quote&&!a.quote&&!milestone)return;
 return {milestone,management:m.quote?m:undefined,analysts:a.quote?a:undefined};
}
export type Annual={day:string;end:string;eps:number|null;revenue:number|null};
export type PrintEvidence={horizon?:string;sales?:number;annual?:Annual;eps?:number;guide?:number;change?:number};
export function printEvidence(e:any):PrintEvidence|undefined{
 const out:PrintEvidence={};
 if(Number.isFinite(e?.callRevenueBeat))out.sales=e.callRevenueBeat;
 if(typeof e?.callAnnual?.end==='string'&&typeof e.callAnnual.day==='string')out.annual=e.callAnnual;
 if(!e?.eps_basis_note&&Number.isFinite(e?.eps_estimate)&&e.eps_estimate>=.1&&Number.isFinite(e.eps_surprise_pct))out.eps=e.eps_surprise_pct;
 const average=(xs:unknown,read:(v:any)=>unknown)=>{
  if(!Array.isArray(xs))return;
  const valid=xs.filter(x=>/^(?:revenue|sales|eps|adj_eps)$/i.test(String(x?.metric))).map(read).filter((n):n is number=>typeof n==='number'&&Number.isFinite(n));
  return valid.length?valid.reduce((a,b)=>a+b,0)/valid.length:undefined;
 };
 const g=average(e?.vs_guide?.for_quarter,x=>x.guide_mid>0?x.compare?.delta_pct:null);
 const c=average(e?.guide_change,x=>x.direction==='raised'?Math.abs(x.delta_pct??NaN):x.direction==='lowered'?-Math.abs(x.delta_pct??NaN):null);
 if(Array.isArray(e?.guide_change)){
  const periods=e.guide_change.filter((x:any)=>x?.direction==='raised'&&typeof x.period_label==='string').map((x:any)=>x.period_label.slice(0,30));
  if(periods.length)out.horizon=[...new Set(periods)].slice(0,5).join(', ');
 }
 if(g!=null)out.guide=g;
 if(c!=null)out.change=c;
 return Object.keys(out).length?out:undefined;
}

// Keep unassigned transcript facts separate from attributed speaker evidence.
export function transcriptLines(raw:unknown){
 if(typeof raw!=='string')return [];
 const lines=raw.slice(0,160000).replace(/\s+/g,' ').split(/(?<!\bRs\.)(?<=[.!?])\s+/);
 const hits:string[]=[];
 for(const re of [/\b(?:order book|backlog|orders? received)\b/i,/\b(?:capacity|utilisation|utilization|capex|commissioned)\b/i,/\b(?:margins?|ebitda|cash flow)\b/i,/\b(?:target|expect|guidance|outlook)\b/i,/\b(?:revenue|sales|profit)\b/i]){
  const line=lines.find(s=>s.length>=30&&s.length<=450&&!s.includes('?')&&!hits.includes(s)&&re.test(s)&&quantified.test(s));
  if(line)hits.push(line);
 }
 return hits;
}
export function exchangePdf(s:string){
 try{
  const u=new URL(s);
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&['www.bseindia.com','nsearchives.nseindia.com','nsearchives.nseindia.in','archives.nseindia.com','www.nseindia.com','www.sec.gov'].includes(u.hostname)&&/\.pdf$/i.test(u.pathname);
 }catch{return false}
}

// Resolve BSE's viewer only for its documented UUID filenames.
export function filingPdf(raw:string){
 if(exchangePdf(raw))return raw;
 try{
  const u=new URL(raw),name=u.searchParams.get('Pname');
  if(u.origin==='https://www.bseindia.com'&&!u.username&&!u.password&&/^\/stockinfo\/AnnPdfOpen\.aspx$/i.test(u.pathname)&&name&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.pdf$/i.test(name))
   return u.origin+'/xml-data/corpfiling/AttachHis/'+name;
 }catch{}
 return null;
}

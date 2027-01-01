import {inCallWindow} from './call-window';
import {periodName} from './automatic-promises';
import {isSecondary} from './call-secondary';
import type {Document} from './call-review';
import type {ExtractedGuidance as Guide} from './guidance-docs-types';
import {canScoreGuidance} from './promise-review';
import type {BookMarket,BookRow} from './results-book';

type Result=Pick<BookRow,'q'|'fd'|'salesBasis'>;
const yearToken=/\b(?:Q[1-4]\s*)?(?:FY|CY)\s*['’]?(?:20)?\d{2}(?:\s*Q[1-4])?\b/gi;
const sales=/\b(?:revenues?|sales|top[- ]?line)\b/i;
const unrelated=/\b(?:adjusted|annualis\w*|annualiz\w*|basis points|bps|business|division|CAGR|constant[- ]currency|domestic|EBITDA?|EPS|exclud\w*|exports?|geograph\w*|incremental|industry|international|margin\w*|market share|mix|net income|order inflow|organic|overseas|PAT|per unit|pre[- ]sales|product|profit\w*|project|QoQ|quarter.on.quarter|run.rate|sector|segment\w*|sequential\w*|standalone|subsidiar\w*|vertical|volume\w*|YTD)\b/i;
const speakerAction=/\b(?:we (?:are |have |continue to )?(?:now |still |also )?|I would (?:also )?like to )(reiterat(?:e|ing|ed)|reaffirm(?:ing|ed)?|maintain(?:ing|ed)?|retain(?:ing|ed)?|rais(?:e|ing|ed)|upgrad(?:e|ing|ed)|increas(?:e|ing|ed)|lower(?:ing|ed)?|cut(?:ting)?|reduc(?:e|ing|ed)|revis(?:e|ing|ed)|expect(?:ing)?|anticipate|target(?:ing)?|forecast|guid(?:e|ing))\b/i;
const held=/^(?:reiterat|reaffirm|maintain|retain)/i;
const up=/^(?:rais|upgrad|increas)/i;
const down=/^(?:lower|cut|reduc)/i;
const revised=/^revis/i;

function readGuide(quote:string,speaker:string,market:BookMarket,result:Result,day:string):Guide|undefined {
 if(!speaker?.trim()||/^(?:analyst|unverified|moderator|speaker unverified|unknown|operator|company filing)$/i.test(speaker.trim())||quote.length>300||!sales.test(quote)||!canScoreGuidance(quote)||
    unrelated.test(quote)||/\b(?:may|might|could|hope|not|never|negative|decline\w*|drop\w*|decreas\w*|assum\w*|scenario|historical|previously|no longer|last year|a year ago)\b|n['’]t\b/i.test(quote))return;
 const match=speakerAction.exec(quote);
 if(!match||/\b(?:last quarter|previous quarter|last month|earlier this year|last call|in the past)\b/i.test(quote.slice(0,match.index)))return;
 const action=match[1];
 // A result or another metric can precede an explicit new forecast. Read
 // only the speaker's own forward clause, keeping the full quote for audit.
 const clause=quote.slice(match.index);
 const named=sales.test(clause)||/\bon the top[- ]?line,\s*$/i.test(quote.slice(0,match.index));
 if(!named||speakerAction.test(clause.slice(match[0].length)))return;
 if((up.test(action)||held.test(action)||down.test(action)||revised.test(action))&&!/\b(?:guidance|targets?|outlook|forecast)\b/i.test(clause))return;
 const current=periodName(result.q);
 if(!current?.startsWith('Q'))return;
 const labels=quote.match(yearToken)??[];
 if(labels.length>1)return;
 let period=periodName(labels[0]);
 // "This year" is resolvable only for an open Indian fiscal year whose
 // filing quarter and transcript date independently agree. Never infer Q4.
 if(!period&&market==='IN'&&/^Q[1-3] FY/.test(current)&&/\b(?:full|this|current)[- ](?:financial |fiscal )?year\b/i.test(clause)){
  const fy=Number(day.slice(0,4))+(Number(day.slice(5,7))>=4?1:0);
  if(current.endsWith('FY'+String(fy).slice(2)))period=current.slice(3);
 }
 if(!period||period.slice(-4,-2)!==current.slice(3,5))return;
 const quarterly=period.startsWith('Q');
 const yearDiff=Number(period.slice(-2))-Number(current.slice(-2));
 const rest=clause.replace(yearToken,'').replace(/\b(?:indicated |mentioned )last quarter\b/i,'');
 if(/\b(?:Q[1-4]|[1-4]Q|H[12]|half|quarter\w*|9M)\b/i.test(rest))return;
 if(!quarterly&&!labels.length&&/\b(?:Q[1-4]|[1-4]Q|H[12]|quarter(?:ly)?|half)\b/i.test(quote.slice(0,match.index))&&!/\bfull.year\b/i.test(rest))return;
 if(quarterly){
  if(yearDiff*4+Number(period[1])-Number(current[1])!==1||result.salesBasis==='standalone'||
     !/\b(?:consolidated|company.wide|overall)\b/i.test(clause)||
     /\b(?:annual|full.year|over|at least|more than|above|below|up to|around|roughly|about|plus)\b|\+/i.test(rest.replace(/year.over.year/gi,'')))return;
 }else if(yearDiff<0||yearDiff>1||yearDiff===0&&current.startsWith('Q4'))return;

 // Only a literal before → after pair can turn an unqualified "revising"
 // into a direction. A change *by* N points is not a new target of N%.
 let status:Guide['status']=up.test(action)?'RAISED':down.test(action)?'LOWERED':held.test(action)?'REITERATED':'NEW';
 let target=rest;
 const pair=/\bfrom (?:earlier )?(\d+(?:\.\d+)?)%\s*(plus )?to (?:around |about )?(\d+(?:\.\d+)?)%\s*(plus\b)?/i.exec(rest);
 if(status==='NEW'&&!revised.test(action)&&!labels.length)return;
 if(pair){
  const old=Number(pair[1]),next=Number(pair[3]);
  if(!!pair[2]!==!!pair[4]||old===next||!revised.test(action)&&(next>old?'RAISED':'LOWERED')!==status)return;
  status=next>old?'RAISED':'LOWERED';
  target=rest.replace(pair[0],pair[3]+'%');
 }else if(revised.test(action))return;
 else if(status==='RAISED'||status==='LOWERED'){
  // "to ~30%, from 26 to 30% earlier" — the trailing range is historical.
  const previous=/\bfrom (\d+(?:\.\d+)?)%?(?: to (\d+(?:\.\d+)?))?%/i.exec(rest);
  if(previous){
   const next=/\bto (?:around |about )?(\d+(?:\.\d+)?)%?(?: to (\d+(?:\.\d+)?))?%/i.exec(rest.slice(0,previous.index));
   if(!next)return;
   const before=Number(previous[1]),after=Number(next[1]);
   const beforeHigh=Number(previous[2]||before),afterHigh=Number(next[2]||after);
   if(beforeHigh<before||afterHigh<after)return;
   if(status==='RAISED'?after+afterHigh<=before+beforeHigh:after+afterHigh>=before+beforeHigh)return;
  }
  target=rest.replace(/,?\s+from (?:the )?(?:mid-teens|\d+(?:\.\d+)?%?(?: to \d+(?:\.\d+)?)?%)(?: earlier| indicated| mentioned)?[.\s]*$/i,'');
 }
 if(/\b(?:from|by(?=\s+(?:about |around )?(?:[\d₹$]|INR|USD))|of (?:the |our )?(?:total )?(?:revenue|sales)|earlier|last|ago|previou\w*)\b/i.test(target))return;
 const clean=target.replace(/(\d),(?=\d\d\d\b)/g,'$1');
 const amount=/(\d+(?:\.\d+)?)\s*(?:(%|crores?|million|billion)?\s*(?:-|–|to)\s*(?:(?:₹|INR|Rs\.?|\$|USD)\s*)?(\d+(?:\.\d+)?)\s*)?(%|crores?\b|million\b|billion\b)/i.exec(clean);
 if(!amount||/\d/.test(clean.replace(amount[0],''))||/[-−]\s*$/.test(clean.slice(0,amount.index)))return;
 const normal=(s:string)=>s.toLowerCase().replace('crores','crore');
 const unit=normal(amount[4]),low=Number(amount[1]),high=amount[3]?Number(amount[3]):null;
 if(amount[2]&&normal(amount[2])!==unit||high!=null&&high<=low)return;
 const pct=unit==='%';
 if(pct){
  if(/(?:₹|INR|\$|USD|crore|million|billion)/i.test(target))return;
  if(quarterly&&(!/\b(?:yoy|year.on.year|year.over.year)\b/i.test(clause)||!/\b(?:growth|grow)\b/i.test(clause)))return;
  if(!/\b(?:growth|grow|guidance|target)\b/i.test(clause))return;
 }else if(market==='IN'?unit!=='crore'||!/(?:INR|₹|Rs\.)/i.test(clause)||/\$|USD/i.test(clause):
    unit==='crore'||!/(?:USD|\$)/i.test(clause)||/₹|INR/i.test(clause))return;
 return {metric:pct?'REVENUE_GROWTH':'REVENUE',metricLabel:pct?'Revenue growth':'Revenue',
  period,periodKind:quarterly?'QUARTER':'ANNUAL',basis:'UNSTATED',currency:pct?null:market==='IN'?'INR':'USD',
  unit,low,high,status,quote,speaker,confidence:1};
}

// Supplement missing extraction rows on a primary, attributed current call.
// Never mutate shared scan objects or override existing guidance, including
// withdrawals. Prior delivery continues through its own stricter matcher.
export function withManagementGuides(docs:Document[],market:BookMarket,result:Result):Document[]{
 return docs.map(doc=>{
  if(!inCallWindow(doc.day,result.fd,result.q,doc.timing)||doc.kind!=='TRANSCRIPT'||!/^https:\/\//i.test(doc.url)||isSecondary(doc.url)||
      !doc.statements?.length||doc.guidanceUrl&&doc.guidanceUrl!==doc.url||
      doc.rows.some(g=>g.metric==='REVENUE'||g.metric==='REVENUE_GROWTH'))return doc;
  const found=new Map<string,Guide|null>();
  for(const entry of doc.statements){
   if(!entry.speaker||entry.kind!=='Outlook')continue;
   const g=readGuide(entry.text,entry.speaker,market,result,doc.timing?.held??doc.day);
   if(!g)continue;
   const prev=found.get(g.period);
   if(prev===undefined)found.set(g.period,g);
   else if(prev&&(prev.unit!==g.unit||prev.low!==g.low||prev.high!==g.high||prev.status!==g.status))found.set(g.period,null);
  }
  const guides=[...found.values()].filter((g):g is Guide=>!!g);
  if(!guides.length||doc.statements.some(e=>e.speaker&&sales.test(e.text)&&/\b(?:withdr\w*|cancel\w*|suspend\w*|retract\w*)\b/i.test(e.text)))return doc;
  return {...doc,rows:[...doc.rows,...guides]};
 });
}

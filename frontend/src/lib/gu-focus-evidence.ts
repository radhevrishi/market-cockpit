import {ambiguousGrowthWording} from './guidance-prior-match';
import {focusException} from './gu-focus-audit';
import {reviewedAnnualIssue} from './guidance-source-corrections';
import type {AiCheckResult} from './gu-ai-check';
import {rollingEnd} from './guidance-fiscal';

const yearOf=(s:string)=>/\b(FY|CY)\s*['’]?(?:20)?(\d{2})\b/i.exec(s);
const missing='The quote does not support the stated target.';
const numbers=(s:string)=>Array.from(s.replace(/,/g,'').matchAll(/\d+(?:\.\d+)?/g),x=>Number(x[0]));
const ambition=/\b(?:aspir\w+|ambitions?|potential|wish list|dream|would like to(?!\s+(?:reiterate|reaffirm|confirm)\b)|subject to (?:the )?(?:merger|acquisition)|if (?:the )?(?:merger|acquisition))\b/i;
const date=(d:string)=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;

function endOfTerm(r:AiCheckResult,day:string){
  const p=r.period??'';
  if(/[?]|\b(?:Q[1-4]|H[12]|quarter|half.year)\b/i.test(p))return null;
  const years=Array.from(p.matchAll(/\b(FY|CY)\s*['’]?(?:20)?(\d{2})\b/gi));
  const tail=years.at(-1),span=/(?:FY|CY)\s*(?:20)?\d{2}[-–/](?:20)?(\d{2})\b/i.exec(p);
  if(tail){
    if(years.some(x=>x[1].toUpperCase()!==tail[1].toUpperCase()))return null;
    const end=2000+Number(span?.[1]??tail[2]);
    return [end,tail[1].toUpperCase()==='CY'?end+'-12-31':r.market==='IN'?end+'-03-31':(end+1)+'-02-01'] as const;
  }
  const rel=/(?:^|\bnext\s+)(\d+)\s+years?\b/i.exec(p);
  if(!rel||Number(rel[1])!==r.years)return null;
  return [null,rollingEnd(day,Number(rel[1]))?.toISOString().slice(0,10)] as const;
}

// Re-evaluate persisted answers at read time. A re-check must not extend
// the guidance horizon or turn an old AI decision into permanent evidence.
export function focusHold(r:AiCheckResult,now:Date):string|null{
  const q=r.quote??'',doc=r.doc,day=doc?.filedAt?.slice(0,10)??'';
  if(!doc||!date(day)||Date.parse(doc.filedAt!)>now.getTime()||!Number.isFinite(Date.parse(doc.filedAt!))||
     !/^https?:\/\//i.test(doc.url??'')||!q||!r.quoteFound||!r.metric||!r.growthHow)return 'A dated source and a checked target are required.';
  if(r.market==='IN'){
    const reason=reviewedAnnualIssue(r.ticker,r.period??'',r.metric,doc.url,q,now);
    if(reason)return reason;
  }
  const wording=ambiguousGrowthWording(q,r.metric);
  if(wording)return wording;
  if((ambition.test(q)&&!/supported by our stated target/i.test(q))||r.evidence?.language==='ASPIRATIONAL'||/\?\s*$/.test(q))return 'Ambition, conditional target or question. Verify a company commitment.';
  if(/\b(?:division|segment|subsidiary)\b/i.test(q)&&!/\b(?:consolidated|company.wide|overall company)\b/i.test(q))return 'The quoted target may cover only part of the company.';
  const term=endOfTerm(r,day);
  if(!term?.[1])return 'No clear annual or multi-year period.';
  const today=new Date(now.getTime()+(r.market==='IN'?330:0)*60000).toISOString().slice(0,10);
  if(term[1]<today||term[1]<day)return 'Guidance period ended.';
  const lo=r.growthLow,hi=r.growthHigh??lo;
  if(lo==null||hi==null||!Number.isFinite(lo)||!Number.isFinite(hi)||lo>hi||hi>300)return 'Check the original range and units.';
  if(/\b(?:we had earlier guided|used to guide|no longer (?:give|provide)|withdrawn|maybe a net profit)\b/i.test(q))return 'Prior or tentative target. Verify current guidance.';
  const review=focusException(r.market,r.ticker??null,day,r.metric,r.period,(lo+hi)/2);
  if(review)return review.reason;
  const values=numbers(q);
  if(r.growthHow==='STATED'){
    const rates=Array.from(q.replace(/,/g,'').matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)?\s*(?:(?:to|[-–—])\s*(\d+(?:\.\d+)?)\s*)?(?:%|percent|per cent)/gi));
    const supported=rates.some(x=>Number(x[1])===lo&&Number(x[2]??x[1])===hi);
    const explicitSales=r.metric==='REVENUE'&&rates.some(x=>Number(x[1])===lo&&Number(x[2]??x[1])===hi&&
      /^\s*(?:year.on.year\s+)?(?:revenue|sales) growth\b/i.test(x.input!.slice(x.index!+x[0].length)));
    if(!supported||/\b(?:stake|contribution|utili[sz]ation|market share)\b/i.test(q)||
      (!explicitSales&&/\bmargin of\b/i.test(q)))return missing;
  }else{
    const base=yearOf(r.baseText??''),years=r.years??1;
    if(!base||!term[0]||term[0]-(2000+Number(base[2]))!==years||
       base[1].toUpperCase()!==yearOf(r.period??'')?.[1].toUpperCase())return 'The reported base year and target duration do not match.';
    const amounts=(s:string)=>Array.from(s.replace(/,/g,'').matchAll(/[₹$]([\d.]+)/g),x=>Number(x[1]));
    const targets=amounts(r.targetText??''),start=amounts(r.baseText??'')[0];
    if(!targets.length||!(start>0)||targets.some(t=>!(t>0)||!values.some(v=>t===v||(/billion/i.test(q)&&t===v*(r.market==='IN'?100:1000))||(/million/i.test(q)&&r.market==='IN'&&t===v/10))))return missing;
    const calc=(n:number)=>(Math.pow(n/start,1/years)-1)*100;
    if(Math.abs(calc(targets[0])-lo)>.11||Math.abs(calc(targets.at(-1)!)-hi)>.11)return 'Growth does not reconcile to the target and base.';
  }
  return (lo+hi)/2<30?'Below the 30% Focus threshold.':null;
}

export function checkedFocusResult(r:AiCheckResult,now:Date):AiCheckResult{
  if(r.decision!=='ADD')return r;
  const why=focusHold(r,now);
  return why?{...r,decision:'CHECK',reason:why,issues:[...new Set([...(r.issues??[]),why])]}:r;
}

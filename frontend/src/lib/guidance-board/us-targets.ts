import filings from './us-prior-filings.json';
import {sameGuide} from './comparison';
import checks from './us-filing-checks.json';
import { measure, mid } from './normalise';
import type { GbChange, GbRecord, UsPrior } from './types';

const archive='https://www.sec.gov/Archives/edgar/data/';
const equal=(a:number[]|null,b:number[])=>a?.length===2&&a[0]===b[0]&&a[1]===b[1];
const multiple=(value:number,text:string)=>new RegExp('(?:^|[^\\d.])'+String(value).replace('.','\\.')+'\\s*[x×](?:\\b|\\s|$)','i').test(text);
const segment=/\b(?:drug discovery|international|domestic|subscription|segment|division|product line|interventional dry eye) (?:net )?(?:revenue|sales) (?:outlook |guidance )?(?:is|are|to|of|now|from|expected|will)\b/i;

// A filing can contain peers, segment targets and enterprise values. Do not
// let an unlabeled table cell or a valuation multiple create a prior guide.
function issue(c:GbChange):string|null {
  if(c.review||!c.b||c.pct)return null;
  const text=c.quote??'';
  if(c.m==='EBITDA'&&c.b[0]===c.b[1]&&multiple(c.b[0],text)&&/\b(peers?|multiple|valuation|median)\b/i.test(text))
    return 'An EBITDA multiple cannot establish a previous EBITDA target.';
  if(c.m==='REVENUE'&&segment.test(text)&&!/\b(?:total company|consolidated|company.wide|overall) (?:sales|revenue)\b/i.test(text))
    return 'The quoted target describes one business. Check company-wide guidance.';
  if(c.m==='PRODUCTION'&&c.b[0]===c.b[1]&&c.a[0]===c.a[1]&&/\blow\s+high\s+low\s+high\b/i.test(text))
    return 'The production table gives two ranges. Check all four endpoints.';
  if(c.a[0]===c.a[1]&&/\b(?:affirming|reaffirms?|reaffirming|maintains?)\b/i.test(text)&&
    /\b(?:top|upper|lower|bottom) half of (?:the )?(?:prior|previous)/i.test(text))
    return 'The company refers to an existing range. Check when the guidance changed.';
  return null;
}
function hold(c:GbChange,review:string):GbChange{
  return {...c,review,e:null,d:null,bps:null,absolute:null,est:undefined,streak:undefined,reversal:undefined};
}

// Exact public statement repairs only. Replacing a source, period, security
// or value invalidates the match. The extraction feed remains untouched.
function verify(r:GbRecord):GbRecord {
  if(r.m!=='US'||r.k!=='RAISE')return r;
  const available=checks.filter(f=>r.src.u===archive+f.path&&r.t===f.t&&r.d===f.date);
  let fixed:typeof checks[number]|undefined;
  const reasons=new Set(r.review??[]);
  let changed=false;
  const ch=r.ch.map(c=>{
    const f=available.find(x=>x.metric===c.m&&x.period===c.per&&equal(c.a,x.readA)&&equal(c.b,x.readB));
    if(!f||c.review){
      const reason=issue(c);
      if(!reason)return c;
      reasons.add(reason);changed=true;
      return hold({...c,scope:reason.includes('one business')?'segment':c.scope},reason);
    }
    fixed=f;changed=true;
    const a:[number,number]=[f.a[0],f.a[1]], b:[number,number]|null=f.b?[f.b[0],f.b[1]]:null;
    const pct=f.unit==='%',m=f.basis==='ORGANIC'?'ORGANIC_GROWTH':c.m;
    const next:GbChange={m,per:c.per,name:f.name,a,b,basis:f.basis,scope:f.block.includes('Segment')?'segment':c.scope??'unspecified',
      cur:pct||m==='PRODUCTION'?'':'$',u:f.unit,pct,yoy:pct,quote:f.quote,priorQuote:f.priorQuote||f.quote,
      ...(f.prior?{priorSource:{u:f.prior,d:f.priorDate}}:{}),...measure(m,pct,b,a),
      absolute:b?Math.round((mid(a)-mid(b))*1e8)/1e8:null};
    if(f.block){reasons.add(f.block);return hold(next,f.block);}
    return next;
  });
  const result={...r,ch};
  if(fixed){
    result.why=fixed.why;
    result.text=ch.map(x=>x.quote??'').filter(Boolean);
    result.was=ch[0].priorQuote;
    result.src={...r.src,u:fixed.source};
    if(fixed.flag==='deal'&&!r.fl.includes('deal'))result.fl=[...r.fl,'deal'];
    if(fixed.sourceDate!==r.d){
      // A later slide repeated a target already made public in an earlier
      // release. Re-read price and earnings on the original announcement.
      result.d=fixed.sourceDate;
      result.src={n:'SEC earnings release',u:fixed.source,ty:'RESULTS_RELEASE',primary:true};
      delete result.px;delete result.beat;delete result.jv;delete result.est;
      delete result.usEvidence;delete result.initialPe;delete result.next;
    }
  }
  if(changed&&ch.some(c=>c.review&&c.m!=='OTHER'))return {...result,k:'UNSURE',review:[...reasons]};
  return changed?result:r;
}

// Auxiliary reviews must remain visible. Only a separate, explicitly
// named KPI may be isolated from a fully sourced sales raise.
export function independentSecondaryReview(r:GbRecord,head:GbChange){
  if(r.m!=='US'||r.k!=='RAISE'||!r.review?.length||!r.src.u?.startsWith(archive)||
    !head.quote||!['REVENUE','REVENUE_GROWTH'].includes(head.m)||head.review||!head.b||head.scope==='segment')return false;
  const reviewed=r.ch.filter(c=>c.review);
  return reviewed.length>0&&reviewed.every(c=>c.m==='OTHER'&&
    /^(?:One-sided target has no comparable midpoint|Approximate target within the previous range)$/.test(c.review!)&&
    /^\W*(?:operating loss improvement|provision for credit losses)\b/i.test(c.quote??'')&&
    !/\b(revenue|sales|turnover|conflict)\b/i.test(c.quote??''))&&
    r.review.every(msg=>reviewed.some(c=>msg===c.name+' · '+c.review));
}

const days=(later:string,earlier:string)=>(Date.parse(later)-Date.parse(earlier))/86400000;
const secIssuer=(r:GbRecord)=>/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/0*(\d+)\/\d{18}\/[\w.-]+$/i.exec(r.src.u??'')?.[1];

// Hold an additional reporting cycle of comparisons when they leave the
// public board. Store dated statements only. Never copy prices or scores.
export function retainUsPriors(old:readonly GbRecord[],rows:readonly GbRecord[],cutoff:string,today:string):GbRecord[]{
  const byKey=new Map<string,GbRecord>();
  for(const item of [...old,...rows]){
    if(item.m!=='US'||!(item.d<cutoff&&item.d<today&&days(cutoff,item.d)<=130)||!secIssuer(item)||!item.ch.length)continue;
    const r=verify(item);
    const ch=r.ch.map(({usPrior:_prior,...c})=>c);
    byKey.set([r.t,r.d,r.src.u,r.id].join('|'),{m:r.m,id:r.id,t:r.t,n:r.n,d:r.d,k:r.k,src:r.src,fl:r.fl,
      review:r.review,first:'',why:'',also:[],ch});
  }
  return [...byKey.values()].sort((a,b)=>b.d.localeCompare(a.d)||a.id.localeCompare(b.id)).slice(0,2000);
}

// Some release extracts provide unitless EPS even when both endpoints
// of both ranges carry dollar signs. Require an unambiguous per-share
// statement for this year and all four exact amounts, separately from
// funds from operations (FFO), an adjusted figure or a currency proxy.
function dollarEPS(r:GbRecord,c:GbChange):GbChange{
  if(r.src.primary!==true||!secIssuer(r)||c.m!=='EPS'||c.cur!==''||c.u!==''||c.pct||!c.b||!c.quote||
     c.review||r.review?.length||c.scope==='segment'||c.scope==='standalone'||
     (c.basis&&!['GAAP','UNSTATED','REPORTED'].includes(c.basis)))return c;
  const match=/^(?:(?:the company is (?:also )?)?increasing (?:its )?(?:previously announced )?)?(20\d\d) net income guidance range from \$(\d+(?:\.\d+)?)\s*[-–]\s*\$(\d+(?:\.\d+)?) per share to \$(\d+(?:\.\d+)?)\s*[-–]\s*\$(\d+(?:\.\d+)?) per share\.?$/i.exec(c.quote.trim());
  if(!match||c.per!=='FY'+match[1].slice(-2)||!equal(c.b,[+match[2],+match[3]])||!equal(c.a,[+match[4],+match[5]]))return c;
  return {...c,cur:'$'};
}

function earlierStatement(r:GbRecord,c:GbChange,priors:readonly GbRecord[]):UsPrior|undefined {
  const cik=secIssuer(r);
  if(!cik||r.src.primary===false||c.review||!c.b||!c.quote||c.scope==='segment'||c.scope==='standalone'||
    c.m==='OTHER'||!/^FY\d{2}$/.test(c.per)||r.review?.length||r.fl.includes('deal'))return;
  const prev=priors.filter(x=>x.m==='US'&&x.t===r.t&&x.d<r.d&&days(r.d,x.d)<=130&&secIssuer(x)===cik)
    .flatMap(x=>x.ch.filter(p=>p.m===c.m&&p.per===c.per).map(p=>({x,p})))
    .sort((a,b)=>b.x.d.localeCompare(a.x.d));
  if(prev.length){
    const {x,p}=prev[0];
    if(prev[1]?.x.d===x.d||x.src.primary===false||x.fl.includes('deal')||x.review?.length||p.review||!p.b||
      !p.quote||!sameGuide(c,p)||!equal(c.b,p.a)||c.basis==='UNSTATED'||!c.basis||!['RAISE','CUT','REAFFIRM'].includes(x.k))return;
    const delta=p.a.map((v,i)=>v-p.b![i]);
    const action=delta.every(d=>d>0)?'raise':delta.every(d=>d<0)?'cut':delta.every(d=>d===0)?'repeat':null;
    if(!action||!x.src.u||({raise:'RAISE',cut:'CUT',repeat:'REAFFIRM'})[action]!==x.k)return;
    return {action,d:x.d,u:x.src.u,quote:p.quote};
  }
  // Verified archived disclosures predating retention. The current source,
  // amounts and complete comparison must still match. No ticker-only fills.
  const item=filings.find(f=>f.t===r.t&&f.date===r.d&&archive+f.path===r.src.u&&f.period===c.per&&f.m===c.m&&
    (!f.statement||f.statement===c.quote)&&f.unit===c.u&&equal(c.b,f.b)&&equal(c.a,f.a)&&c.pct===(f.unit==='%')&&(c.pct||c.cur==='$'));
  if(!item||item.prior.d>=r.d||item.prior.u.split('/')[6]!==cik||
    (c.m==='EBITDA'&&c.basis==='GAAP')||(c.m==='EPS'&&c.basis==='NON_GAAP'))return;
  return {...item.prior,action:item.prior.action==='raise'?'raise':'repeat'};
}

export function reviewUsTargets(record:GbRecord,priors:readonly GbRecord[]=[]):GbRecord {
  const r=verify(record);
  if(r.m!=='US'||r.k!=='RAISE')return r;
  const ch=r.ch.map(raw=>{
    const c=dollarEPS(r,raw);
    const prior=earlierStatement(r,c,priors);
    if(prior)return {...c,usPrior:prior};
    if(!c.usPrior)return c;
    const {usPrior,...remaining}=c;
    return remaining;
  });
  return ch.every((c,i)=>c===r.ch[i])?r:{...r,ch};
}

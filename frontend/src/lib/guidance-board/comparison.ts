// The same inputs must identify the same economic measure before doing any arithmetic.
import type { GuChange, GuGuidancePoint as Point, GuMarket, GuidanceEvent } from '../guidance-upgrades-types';
import { isStalePeriod, parsePeriod, readsLikeResult } from '../guidance-upgrades-validate';
import type { GbChange } from './types';

type Range = [number, number];
export const evidence = (p?: Point | null) => (p?.comparisonText || p?.raw || '').replace(/\s+/g,' ').trim();
export const isRangeEqual = (a:Range,b:Range) => a.every((v,i)=>Math.abs(v-b[i])<1e-8);
export function periodLabel(input:string,market?:GuMarket):string {
  const raw = String(input??'').trim().toUpperCase().replace(/['’]/g,'').replace(/\s+/g,' ');
  const x = market==='IN' ? raw.replace(/\b(?:FINANCIAL YEAR|FISCAL(?: YEAR)?)\b/,'FY') : raw;
  const year = (s:string) => s.slice(-2);
  // Indian FY 2026-27 ends in March 2027. Do not recast a US two-year outlook as a fiscal year.
  const span = /^((?:Q[1-4]|H[12])\s*)?FY\s*((?:20)?\d\d)\s*[-–—/]\s*((?:20)?\d\d)$/.exec(x);
  if (market==='IN' && span && +year(span[3])===+year(span[2])+1) return (span[1]?span[1].trim()+' ':'')+'FY'+year(span[3]);
  const m = /^(?:(Q[1-4]|H[12])\s*[- ]?\s*)?(FY|CY)\s*((?:20)?\d\d)$/.exec(x);
  if (!m) return x || 'UNSTATED';
  if (m[2]==='CY'&&m[1]?.startsWith('Q')) return m[1]+' 20'+year(m[3]);
  return (m[1]?m[1]+' ':'')+m[2]+year(m[3]);
}
export function lineBasis(p:Point) {
  const text = evidence(p);
  if (/\bconstant[- ]currenc(?:y|ies)|\bconstant (?:fx|exchange rates?)\b/i.test(text)) return 'CONSTANT_CURRENCY';
  if (p.basis && p.basis!=='UNSTATED') return p.basis;
  if (p.metric==='ADJ_EPS' || /\b(?:adjusted|non[- ]?gaap|adj\.)/i.test(text)) return 'NON_GAAP';
  if (/\bGAAP\b/i.test(text)) return 'GAAP';
  if (p.metric==='ORGANIC_GROWTH'||/\borganic(?:ally)?\b/i.test(text)) return 'ORGANIC';
  return 'UNSTATED';
}
export function scopeOf(p:Point): NonNullable<GbChange['scope']> {
  const t = evidence(p);
  if (/\b(?:logistics|non[- ]?port|ports?|exports?|domestic|international|hotel|retail|wholesale|industrial|automotive|pharma|healthcare|specialty chemicals?) (?:business )?(?:EBITDA|EBIT|profit|margins?|revenue|sales|turnover)\b/i.test(t)) return 'segment';
  if (/\bstand[- ]?alone\b/i.test(t)) return 'standalone';
  if (/\bconsolidated\b|\bgroup[- ]wide\b/i.test(t)) return 'consolidated';
  if (/\b(segment|(?:net )?product (?:revenue|sales)|division|subsidiary|business unit|vertical|same[- ]store|same[- ]property|comparable stores?|(?:domestic|export|international|rental|retail|overseas) (?:business|revenue|sales))\b/i.test(t)) return 'segment';
  return 'unspecified';
}
const INDUSTRY:ReadonlyArray<[RegExp,string]>=[
  [/\bCASA (?:deposits? )?growth\b/i,'CASA growth'],
  [/\b(?:net interest income|NII) growth\b/i,'Net interest income growth'],
  [/\b(?:growth in (?:the )?AUM|AUM CAGR)\b/i,'AUM growth'],
  [/\broom additions?\b/i,'Room additions'],
  [/\bstore additions?\b/i,'Store additions'],
  [/\bbranch additions?\b/i,'Branch additions'],
  [/\b(?:credit costs?|cost of (?:risk|credit))\b/i,'Credit cost'],
  [/\b(?:(?:credit|loan(?: book)?|advances?) growth|growth in (?:credit|loans?|advances?))\b/i,'Credit growth'],
  [/\b(?:deposits? growth|growth in deposits?)\b/i,'Deposit growth'],
  [/\b(?:net interest margins?|nim)\b/i,'Net interest margin'],
  [/\b(?:gnpa|gross npa|gross non[- ]performing assets?)\b/i,'Gross NPA'],
  [/\b(?:nnpa|net npa|net non[- ]performing assets?)\b/i,'Net NPA'],
  [/\b(?:roa|return on assets?)\b/i,'Return on assets'],
  [/\b(?:aum|assets under management) growth\b/i,'AUM growth'],
  [/\b(?:pre[- ]?sales|bookings?|booking value|sales bookings?)\b/i,'Booking value'],
  [/\b(?:gross development value|gdv)\b/i,'Gross development value'],
  [/\bcollections?\b/i,'Collections'],
  [/\b(?:project launches|launch value)\b/i,'Project launches'],
  [/\b(?:battery energy storage|BESS)\b/i,'Battery storage'],
  [/\b(?:operational|installed|generation) capacity\b/i,'Operating capacity'],
  [/\b(?:bed additions?|beds? capacity)\b/i,'Hospital beds'],
  [/\b(?:cargo|container) volumes?\b/i,'Cargo volume'],
];
const industry=(p:Point)=> {
  const match=(s:string)=>INDUSTRY.find(([pattern])=>pattern.test(s))?.[1];
  return match(p.raw??'')||match(evidence(p));
};
const expansion=(s:string)=>/\b(?:bps?|basis points?|margin (?:expansion|improvement)|(?:expand|improv)\w* (?:the |our )?(?:\w+ )?margins? by)\b/i.test(s);
export function transaction(s:string) {
  const ex=/\b(?:pre[- ]merger|(?:excluding|without|ex[- ]|before)\s*(?:the )?(?:merger|acquisition)s?)\b/i.test(s);
  const inc=/\b(?:post[- ]merger|(?:including|after|inclusive of) (?:the )?(?:merger|acquisition)s?|(?:merger|acquisition)[- ]inclusive)\b/i.test(s);
  return inc&&ex?'mixed':inc?'inclusive':ex?'excluding':'';
}
const physicalUnit=(s:string)=>s.match(/\b(?:GWh?|MWh?)\b/i)?.[0].toUpperCase().replace(/H$/,'h');
// Distinguish the level from a spread over peers. In particular a bank
// targeting growth above the industry has not stated an absolute growth rate.
export function sectorMeasure(text:string):string|undefined {
  const relative=/\b(?:above|over|ahead of|higher than|faster than|versus|vs\.?)\s+(?:the\s+)?(?:industry|sector)\b/i.test(text);
  if(relative&&/\b(?:credit|loan|advances?) growth\b/i.test(text))return 'Credit growth above industry';
  if(/\b(?:cost[- ]to[- ]income|CIR)\b/i.test(text))return 'Cost-to-income ratio';
  if(/\b(?:CoR|combined ratio) advantage\b/i.test(text))return 'Combined ratio advantage';
  if(/\blarge[- ]cat(?:astrophe)? loss share\b/i.test(text))return 'Large catastrophe loss share';
  if(/\b(?:RoE|return on equity)\b/i.test(text))return 'Return on equity';
  return undefined;
}
function specialMetric(p:Point) {
  const text=evidence(p);
  if(p.metric==='OTHER'){
    const specific=sectorMeasure(p.raw??'')||sectorMeasure(text);
    if(specific)return specific;
  }
  const sector=industry(p);
  if(sector)return sector;
  if (p.metric==='OP_MARGIN'){
    if (/\b(?:pbt|profit before tax) margins?/i.test(text)) return 'PBT margin';
    if (/\b(?:pat|profit after tax|net profit) margins?/i.test(text)) return 'PAT margin';
    if (/\bebitda\s+margin/i.test(text)) return 'EBITDA margin';
    if (/\bgross (?:profit )?margin/i.test(text)) return 'Gross margin';
    if (/\bebit\s+margin/i.test(text)) return 'EBIT margin';
    if (/\b(?:pat|net(?: profit)?)\s+margin/i.test(text)) return 'Net margin';
    if (/\b(?:operating(?: profit)? margin|opm)\b/i.test(text)) return 'Operating margin';
  }
  if(p.metric==='FCF' && /cash flow from operations|operating cash flow/i.test(text)) return 'Operating cash flow';
  if(p.metric==='FCF' && /free cash flow|\bFCF\b/i.test(text)) return 'Free cash flow';
  if(p.metric==='OTHER'){
    if(/\b(?:capex|capital (?:expenditures?|outlay|spending))\b/i.test(text)) return 'Capex';
    if(/\b(?:aum|assets under management)\b/i.test(text)) return 'Assets under management';
    if(/\b(?:loan book|advances)\b/i.test(text)) return 'Loans';
    if(/\b(?:deposits?)\b/i.test(text)) return 'Deposits';
    if(/\b(?:net interest margin|nim)\b/i.test(text)) return 'Net interest margin';
    if(/\b(?:FFO|funds from operations)\b/i.test(text)&&/share|unit/i.test(text)) return 'FFO per share';
  }
  return '';
}
export function metricName(p:Point, fallback:string) {
  const named=specialMetric(p)||fallback;
  if(p.metric==='OP_MARGIN'&&expansion(evidence(p))) return named+' expansion';
  if(p.isGrowthRate && ['EBITDA','EBIT','NET_PROFIT','EPS','ADJ_EPS','VOLUME','PRODUCTION','BACKLOG','ORDER_INTAKE'].includes(p.metric)) return named+' growth';
  return named;
}
export function statedYoy(p:Point) {
  return p.isGrowthRate && ['REVENUE_GROWTH','ORGANIC_GROWTH','VOLUME','PRODUCTION','EBITDA','EBIT','EPS','ADJ_EPS','NET_PROFIT','ORDER_INTAKE','BACKLOG'].includes(p.metric)
    && /\b(?:y[- ]?o[- ]?y|year[- ](?:on|over)[- ]year|(?:over|vs\.?) (?:the )?(?:last|prior|previous) year)\b/i.test(evidence(p))
    && !/\bCAGR\b|\bquarter[- ]on[- ]quarter\b|\bQoQ\b/i.test(evidence(p));
}
const scale:Record<string,number>={B:1e9,M:1e6,K:1e3,Cr:1e7,'L Cr':1e12};
const units:Record<string,string>={million:'M',billion:'B',thousand:'K',cr:'Cr',crore:'Cr',crores:'Cr','lakh crore':'L Cr',per_share:''};
const symbols:Record<string,string>={INR:'₹',USD:'$',EUR:'€',GBP:'£'};
export function unitOf(p:Point) {
  const s=(p.unit??'').trim();
  return p.isGrowthRate?'%':units[s.toLowerCase()]??(s||physicalUnit(evidence(p))||'');
}
export function currencyOf(p:Point) {
  const s=(p.currency??'').trim();
  return p.isGrowthRate?'':symbols[s.toUpperCase()]??s;
}
const scalar=(p:Point) => scale[unitOf(p)] || 0;
export function previousInCurrentUnits(c:GuChange,b:Range|null):Range|null {
  if(!b||!c.before||unitOf(c.before)===unitOf(c.after)) return b;
  const from=scalar(c.before),to=scalar(c.after);
  return from&&to?[b[0]*from/to,b[1]*from/to]:null;
}
const LEVEL=/^(?:REVENUE|EBITDA|EBIT|NET_PROFIT|FCF|EPS|ADJ_EPS)$/;
const MULTI=/\b(?:CAGR|(?:medium|long)[- ]term|multi[- ]year|doubl(?:e|ing) (?:our )?(?:sales|revenue)|three to four years|aspir(?:e|ation|ational)|over (?:the )?(?:next )?(?:[2-9]|two|three|four|five) years?)\b/i;
const NEGATED=/\b(?:can look to|are looking to|would consider|would have|could have|hope to|may yet)\s+(?:revis|rais|increas|upgrad|lift|cut|reduc|lower)\w*|\b(?:not|never|may|might|could|unlikely to|no plans to|considering|would consider|hope to|intend to)\s+(?:\w+\s+){0,2}(?:rais|increas|upgrad|lift|cut|reduc|lower|revis)\w*/i;
// Beating an earlier guide (including a previously raised guide) is an outcome.
export const OUTCOME=/\b(?:exceed\w*|beat\w*|surpass\w*|above|below|ahead of|outperform\w*)\s+(?:(?:the|its|our|company.s|earlier|prior|previous(?:ly)?|raised|updated|revised|increased|full[- ]year|high end of|upper end of)\s+){0,6}(?:guidance|outlook|forecast|target)\b|\b(?:preliminary|anticipated|unaudited)\s+(?:unaudited\s+)?(?:full[- ]year\s+)?(?:results|financial results|performance)\b/i;
const BOUND=/(?:[<>≥≤]\s*(?:[$₹€£]|INR|Rs\.?|USD)?\s*\d|\d[\d,.]*\s*(?:%|crores?|cr|million|billion|mn|bn)?\s*\+(?=\s*(?:\b(?:crores?|cr|million|billion|mn|bn|and|in|for)\b|[.,;)&]|$))|\b(?:cross|exceed|above|below|over)\s*(?:[$₹€£]|INR|Rs\.?|USD)\s*\d)/i;
const AMBIGUOUS=/\d[\d,.]*\s*(?:%|crores?|cr|million|billion|mn|bn)\s+plus\b|\b(?:at least|at most|more than|less than|up to|no more than|in excess of|over and above)\s*[$₹€£\d]/i;
export const repeated = /\b(?:maintain\w*|reiterat\w*|reaffirm\w*|unchanged|no change|kept (?:the |our )?(?:outlook|guidance)|stands? by (?:the |our )?(?:outlook|guidance))\b/i;
const BARE=/^[\s$₹€£~\d.,%–-]+(?:(?:to|million|billion|crores?|cr|and|bn|mn)[\s\d.,$₹€£%–-]*)*$/i;

export function comparisonIssue(c:GuChange,b:Range|null,a:Range,market?:GuMarket,date?:string):string|undefined {
  const p=c.after,q=c.before,raw=evidence(p),old=evidence(q);
  const per=periodLabel(p.period,market),kind=parsePeriod(per).kind;
  if(/\b(?:when (?:stable|normalised|normalized)|once (?:the )?(?:war|conflict|situation|market)|subject to (?:the )?(?:approval|completion)|if all (?:goes|things))\b/i.test(raw+' '+old)) return 'Conditional expectation';
  if(/\b(?:low|mid|high)[- ](?:teens|single digits?|double digits?)\b/i.test(raw+' '+old))return 'Qualitative target has no precise midpoint';
  if(p.metric==='OP_MARGIN'&&(expansion(raw)||expansion(old)))return 'Margin change, not a confirmed margin level';
  if(p.metric==='OP_MARGIN'&&/\bPAT\b/i.test(raw)&&/\bPBT\b/i.test(raw))return 'PAT and PBT margin definitions need reconciliation';
  if(p.metric==='NET_PROFIT'&&/\b(?:PBT|profit before tax)\b/i.test(raw+' '+old)) return 'Pre-tax profit cannot stand in for net profit';
  const specific=industry(p);
  if(specific&&p.metric!=='OTHER'&&!(specific==='Cargo volume'&&p.metric==='VOLUME')) return 'Sector metric differs from the financial measure';
  const powerUnits=new Set((raw+' '+old).toUpperCase().match(/\b(?:GWH?|MWH?)\b/g));
  if(powerUnits.size>1)return 'Different power or energy units';
  if(c.metric!==p.metric || (q && q.metric!==p.metric)) return 'Different metrics';
  if(p.periodKind || q?.periodKind || kind==='MULTI'||MULTI.test(raw)||MULTI.test(old)) return 'Long-term outlook or CAGR';
  if(kind==='UNSTATED'||kind==='OTHER') return 'Unclear guidance period';
  if(market && date && isStalePeriod(per,date,market)) return 'Period already ended at announcement';
  if(/\b(?:raised|increased|grew|expanded|rose|climbed|declined|fell|reduced|lowered)\b/i.test(raw) && p.valueKind!=='GUIDANCE'
    && !/\b(?:guid\w*|outlook|forecast\w*|target\w*|expect\w*|estimate\w*|projections?)\b/i.test(raw)) return 'No management forecast attached to this change';
  if(OUTCOME.test(raw)||p.valueKind==='ACTUAL'||q?.valueKind==='ACTUAL'||readsLikeResult(raw)||readsLikeResult(old)) return 'Reported result rather than a forecast';
  if(/\?\s*$|\b(?:analyst|question)\s*:|\b(?:can you|could you|would you|are you|do you)\b[^.?!]{0,180}\?/i.test(raw))return 'Question requires a management answer';
  if(/\b(?:if|assuming|subject to)\b[^.?!]{0,85}\b(?:acquisition|merger|approval|funding|commissioning|permit)\b/i.test(raw))return 'Conditional expectation';
  if(NEGATED.test(raw)) return 'Conditional or negated revision';
  if(BOUND.test(raw)||BOUND.test(old)||AMBIGUOUS.test(raw)||AMBIGUOUS.test(old)) return 'One-sided target has no comparable midpoint';
  if(scopeOf(p)==='segment') return 'Business unit scope needs checking';
  if(/\bstand[- ]?alone\b/i.test(raw)&&/\bconsolidated\b/i.test(raw)) return 'Mixed reporting scopes';
  if((p.grain==='QUARTER'||q?.grain==='QUARTER')&&!kind.startsWith('Q_')) return 'Quarterly and annual figures mixed';
  if(/\b(?:non[- ]?GAAP|adjusted)\b/i.test(raw)&&/\bGAAP\b/i.test(raw.replace(/non[- ]?GAAP/ig,''))) return 'Both adjusted and GAAP measures appear';
  if(!q) return;
  if(!raw) return 'Missing current guidance wording';
  if(/\?\s*$|\b(?:analyst|question)\s*:/i.test(old))return 'Prior figure comes from a question';
  if(p.metric==='REVENUE'||p.metric==='REVENUE_GROWTH'){
    const unrelated=/\b(?:volume growth|growth in (?:terms of )?volumes?|profit growth|net (?:interest|transaction) (?:income|value)|monthly recurring revenue|gaming MRR|loan growth|pre[- ]?sales|AUM growth)\b/i;
    const sales=/\b(?:revenue|sales|turnover|top[- ]?line)\b/i;
    if([old,raw].some(s=>unrelated.test(s)&&!sales.test(s.replace(/pre[- ]?sales|monthly recurring revenue/ig,''))))
      return 'Different measures cannot be used as sales guidance';
  }
  const scope=transaction(raw),prior=transaction(old);
  if(scope==='mixed'||scope!==prior||scope&&(!q.raw||BARE.test(q.raw)))return 'Merger or acquisition scope needs confirmation';

  if(/\b(?:last year|the previous year|a year ago|year[- ]ago actual|reported base|prior[- ]year actual)\b/i.test(old)
    && !/\b(?:prior|previous|earlier) (?:guidance|estimate|target|projection|outlook)\b/i.test(old)) return 'Previous actual is not prior guidance';
  if(/\b(?:at least|at most|more than|less than|up to)\s+(?:INR|Rs\.?|USD|EUR)\b/i.test(old+' '+raw)) return 'One-sided target has no comparable midpoint';
  if(per!==periodLabel(q.period,market)) return 'Different guidance periods';
  if(p.isGrowthRate!==q.isGrowthRate||currencyOf(p)!==currencyOf(q)||!b) return 'Currency, unit or measurement mismatch';
  if((p.isGrowthRate && (p.unit && p.unit!=='%' || q.unit && q.unit!=='%')) || (!p.isGrowthRate && (p.unit==='%'||q.unit==='%'))) return 'Unit and measurement mismatch';
  if(!p.isGrowthRate&&LEVEL.test(p.metric)&&!currencyOf(p)&&!unitOf(p)&&p.metric!=='EPS'&&p.metric!=='ADJ_EPS') return 'No currency or amount scale';
  const singleSentence = !old || BARE.test(old);
  if(scopeOf(q)!==scopeOf(p) && !(singleSentence&&scopeOf(q)==='unspecified')) return 'Reporting scope differs or is unclear';
  if(lineBasis(q)!==lineBasis(p)&&!(singleSentence&&lineBasis(q)==='UNSTATED')) return 'Accounting basis differs or is unclear';
  if(specialMetric(q)!==specialMetric(p)&&!singleSentence&&old!==raw) return 'Different measures or margin definitions';
  if(p.isGrowthRate && /\b(?:qoq|quarter[- ]on[- ]quarter|sequential(?:ly)?)\b/i.test(raw+' '+old)) return 'Sequential growth needs a separate comparison';
  if(!isRangeEqual(a,b)){
    if(b[1]-b[0]>a[1]-a[0]&&a[0]>=b[0]&&a[1]<=b[1]){
      if(/\b(?:around|about|approximately|roughly|circa)\b|[~≈]/i.test(raw))return 'Approximate target within the previous range';
      if(!/\b(?:rais|increas|upgrad|lift|lower|cut|reduc|downgrad)\w*/i.test(raw))return 'Range narrowed without an explicit directional revision';
    }
    if(repeated.test(raw)) return 'Reiteration wording conflicts with the figures';
    if(!p.isGrowthRate && ((b[0]+b[1])<=0)) return 'A non-positive base has no meaningful percentage revision';
    if((a[0]-b[0])*(a[1]-b[1])<0) return 'Range endpoints moved in opposite directions';
  }
  return undefined;
}

// Some issuer releases put three percentage ranges in one sentence. Anchor
// the two group ranges to the explicit "from ... to ...", never to the third,
// segment range following "led by". The quote stays a literal source span.
export function groupRevision(change:GuChange):GuChange {
  const p=change.after,old=change.before;
  if(change.metric!=='REVENUE_GROWTH'||p.metric!==change.metric||!p.isGrowthRate||p.valueKind==='ACTUAL'||
    old&&(old.metric!==p.metric||!old.isGrowthRate||old.valueKind==='ACTUAL'||periodLabel(old.period,'IN')!==periodLabel(p.period,'IN')))return change;
  const raw=evidence(p);
  const match=/^((?:[\w&.]+\s+){0,4}(?:is|are)\s+(?:upgrading|raising|increasing)\s+(?:its|our|the)\s+consolidated\s+(?:revenue|sales)\s+(?:growth\s+)?guidance\s+from\s+(\d+(?:\.\d+)?)%?\s*[-–]\s*(\d+(?:\.\d+)?)%\s+to\s+(\d+(?:\.\d+)?)%?\s*[-–]\s*(\d+(?:\.\d+)?)%\s+growth\s+for\s+(FY\s*['’]?(?:20)?\d\d))\s+led by\s+(\d+(?:\.\d+)?)%?\s*[-–]\s*(\d+(?:\.\d+)?)%\s+(?:\w+\s+){1,3}segment\s+(?:revenue|sales)\b/i.exec(raw);
  if(!match||periodLabel(match[6],'IN')!==periodLabel(p.period,'IN')||/[?]|\b(?:not|neither|would|could|standalone|organic|constant.currency|conditional|pro.forma)\b/i.test(raw))return change;
  const [lo,hi,x,y,partLo,partHi]=[2,3,4,5,7,8].map(i=>Number(match[i]));
  if(!(lo<=hi&&x<=y&&x>=lo&&y>=hi&&x+y>lo+hi&&partLo<=partHi))return change;
  if(!((p.low===partLo&&p.high===partHi)||(p.low===x&&p.high===y)))return change;
  if(old&&!((old.low===partLo&&old.high===partHi)||(old.low===lo&&old.high===hi)))return change;
  const target=(low:number,high:number):Point=>({...p,low,high,midpoint:(low+high)/2,raw:match[1],comparisonText:match[1]});
  return {...change,before:target(lo,hi),after:target(x,y),direction:'UP',absoluteChange:(x+y-lo-hi)/2,percentageChange:null,percentagePointChange:(x+y-lo-hi)/2};
}

// A PDF table may flatten into “10.5–13% constant currency revenue growth
// 12.25–12.75% EBIT margin”. The second pair belongs to the margin. Keep the
// explicitly labelled growth range for review, never a calculated revision.
export function adjacentGrowthRange(p:Point,read:Range):Range|undefined{
  if(p.metric!=='REVENUE_GROWTH'||!p.isGrowthRate)return;
  const text=evidence(p);
  const match=/\b(FY\s*['’]?(?:20)?\d\d)\s+(?:guidance|outlook)\s*[:|]?\s*(\d+(?:\.\d+)?)%?\s*[-–—]\s*(\d+(?:\.\d+)?)%\s+(?:constant[- ]currency\s+)?(?:revenue|sales)\s+growth\s*[|:]?\s*(\d+(?:\.\d+)?)%?\s*[-–—]\s*(\d+(?:\.\d+)?)%\s+(?:EBIT(?:DA)?|operating)\s+margins?\b/i.exec(text);
  if(!match||periodLabel(match[1],'IN')!==periodLabel(p.period,'IN'))return;
  const sales:Range=[Number(match[2]),Number(match[3])];
  if(sales[0]>sales[1]||isRangeEqual(sales,read)||!isRangeEqual([Number(match[4]),Number(match[5])],read))return;
  return sales;
}

export function sameGuide(a:GbChange,b:GbChange) {
  // The fallback label is not an economic measure. Only deduplicate
  // verbatim repeats, never link two otherwise unidentified forecasts.
  if(a.m==='OTHER'&&a.name==='Other measure'&&(!a.quote?.trim()||a.quote.trim()!==b.quote?.trim()))return false;
  return a.m===b.m && periodLabel(a.per)===periodLabel(b.per) && a.u===b.u && a.cur===b.cur
    && transaction(a.quote??'')===transaction(b.quote??'') && a.pct===b.pct && a.name===b.name && (a.basis??'UNSTATED')===(b.basis??'UNSTATED')
    && (a.scope??'unspecified')===(b.scope??'unspecified');
}

// NSE archive URLs embed the exchange upload timestamp, even when a newer
// news story has been linked to an older filing. Avoid guessing from arbitrary
// digits, e.g. a reporting period or an SEC accession number.
export function filingStamp(url?:string) {
  const match=url?.match(/[/_]([0-3]\d)([01]\d)(20\d\d)\d{6}(?=[_.-])/);
  return match?match[3]+'-'+match[2]+'-'+match[1]:undefined;
}
export function eventSource(e:GuidanceEvent, date:string) {
  const primary=(e.sources??[]).filter(s=>s.tier==='PRIMARY');
  const linked=primary.find(s=>s.url&&s.url===e.primarySourceUrl);
  const preferred=linked??(e.primarySourceUrl?{url:e.primarySourceUrl,date:e.primarySourceDate??undefined,name:'Company document',type:'',tier:'PRIMARY' as const}:primary[0]);
  const stale=(d?:string|null)=>!!d&&Math.abs(Date.parse(d.slice(0,10))-Date.parse(date))>3*86400000;
  const outdated=(s:typeof primary[number])=>stale(filingStamp(s.url))||stale(s.date)||(s===preferred&&stale(e.primarySourceDate));
  const alternative=primary.find(s=>s!==preferred&&!outdated(s)&&!!s.url&&(s.date||filingStamp(s.url))&&
    e.changes.every(c=>s.claims?.some(x=>x.metric===c.metric&&periodLabel(x.period,e.market)===periodLabel(c.after.period,e.market)&&
    x.low===c.after.low&&x.high===c.after.high)));
  if(preferred&&outdated(preferred)){
    if(alternative)return {src:alternative};
    const stamp=filingStamp(preferred.url)||preferred.date||e.primarySourceDate;
    return {src:preferred,issue:'Primary filing date '+stamp?.slice(0,10)+' does not match this announcement'};
  }
  if(e.v2?.numbersFrom&&stale(e.v2.numbersFrom.sourceDate)&&!alternative)
    return {src:preferred,issue:'Figures come from a different disclosure date'};
  return {src:preferred??e.sources?.[0]};
}

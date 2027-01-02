// Explicit old and new management guidance, stated in the same speaker turn.
// No dates from publication time, implied deltas or other documents.
import { compactFiscalYears } from './guidance-fiscal';
import type {GuGuidancePoint,GuMetric} from './guidance-upgrades-types';
import {parseTranscript} from './radar-speakers';

type Pair={before:GuGuidancePoint;after:GuGuidancePoint};
const change=/\b(?:rais(?:e|ed|ing)|revis(?:e|ed|ing)|increas(?:e|ed|ing)|upgrad(?:e|ed|ing)|lift(?:ed|ing)?)\b/i;
const guide=/\b(?:guidance|outlook|forecast)\b/i;
const vague=/[?<>≥≤+~≈$€£]|\b(?:if|unless|assuming|subject to|might|may|could|should|would (?!also like to|like to)|hop(?:e|ing)|potential(?:ly)?|aspir\w*|considering|likely|aim(?:ing)?|intend|look to|tentative|conditional|propos\w*|not|never|no|cannot|unlikely|pending|without|provided|minimum|maximum|at best|upside|projected to|plan(?:s|ning)? to|expect(?:ed|ing)? to|unchanged|maintain\w*|reiterat\w*|reaffirm\w*|can|will|room to|at least|at most|or more|or higher|or less|and above|up to|above|below|more than|less than|plus|minus|upwards of|in excess of|over (?:INR|Rs|₹|\d)|cagr|next year|next fiscal|multi[- ]?year|long[- ]term)\b/i;
const mismatch=/\b(?:Q[1-4]|H[12])\s*FY\s*['’]?\d|\b(?:analyst|broker|consensus|price target|street|your|you|question|reported|actual|achieved|delivered|posted|grew|last year|previous year|year ago|previous fiscal|last fiscal|segment|subsidiary|business unit|division|market share|percent(?:age)? points?|Q[1-4]|H[12]|quarter(?:ly)?|half|interim|calendar|CY\s*\d{2,4}|USD|dollars?|EUR|GBP|net margin|credit cost|pre[- ]sales|orders?|retail|hotel|pharma|automotive|products?|industry|debt|recorded|domestic|export|international|logistics|organic|acquisition|pro forma|excluding|including|capacity|volumes?|credit|capex)\b/i;
const metricRe=/\b(?:revenue|sales|top[- ]?line|turnover|EBITDA|EBIT|operating profit|operating margin|PAT|PBT|net profit)\b/gi;
const yr=/\b(?:FY|fiscal(?: year)?)[ ’']*(?:20)?(\d{2})\b/gi;
const num=String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const rate=String.raw`${num}\s*%?(?:\s*(?:to|[-–—])\s*${num}\s*%|(?<=%))`;
const cash=String.raw`(?:(?:₹|INR|Rs\.?)\s*)?${num}\s*(?:crores?|cr)\b`;
const amount=String.raw`${cash}(?:\s*(?:to|[-–—]|,)\s*${cash})?`;
const value=String.raw`(?:${amount}|${rate})`;
const approx=String.raw`(?:(?:about|around|approximately|roughly|the|earlier|previous|prior|range of|guidance of)\s+){0,3}`;
// "to Rs. 3,300 to Rs. 3,500 crores range against our earlier
// guidance of Rs. 3,200 to Rs. 3,400 crores". The scale is shared within
// a pair of endpoints, never across forecasts, currencies or periods.
const inr=String.raw`(?:₹|INR|Rs\.?)\s*`;
const inrBand=String.raw`${inr}${num}\s*(?:to|[-–—])\s*(?:${inr})?${num}\s*(?:crores?|cr)\b`;
const versusEarlier=new RegExp(String.raw`\bto\s+(${inrBand})\s*(?:range\s+)?(?:against|versus|compared (?:to|with))\s+(?:our |the )?(?:earlier|prior|previous) (?:guidance|outlook|forecast) of\s+(${inrBand})`,'i');
const toFrom=new RegExp(String.raw`\b(?:to|of|at|is)\s+${approx}(${value})\s*,?\s*(?:(?:up\s+)?from|compared (?:with|to)|versus|vs\.?)\s+${approx}(${value})`,'i');
const fromTo=new RegExp(String.raw`\bfrom\s+${approx}(${value})\s+to\s+${approx}(${value})`,'i');
const priorThenNow=new RegExp(String.raw`\b(?:prior|previous(?:ly)?|earlier|initial(?:ly)?)\b[^.?!]{0,105}?\bguidance\s+(?:of|at|was)\s+(${value})(?:\s+by\s+(\d+)\s+(?:basis points|bps))?\.\s+(?:Accordingly,?\s+)?we\s+(?:are|have)\s+(?:rais|revis|increas|upgrad)\w*\s+our\s+(?:full[- ]year\s+)?(?:growth\s+)?guidance\s+(?:upwards?\s+)?to\s+${approx}(${value})`,'i');

function point(raw:string,metric:GuMetric,period:string,quote:string):GuGuidancePoint|undefined{
  const nums=(raw.match(new RegExp(num,'g'))??[]).map(x=>Number(x.replace(/,/g,'')));
  const pct=raw.includes('%'),low=nums[0],high=nums[1]??low;
  if(!nums.length||nums.length>2||!Number.isFinite(high)||low<0||high<low||high>(pct?300:1e7))return;
  if((metric==='REVENUE')===pct||!pct&&!/(?:crores?|cr)\b/i.test(raw))return;
  return {metric,period,raw,comparisonText:quote,low,high,midpoint:(low+high)/2,
    valueKind:'GUIDANCE',isGrowthRate:pct,unit:pct?'%':'Cr',currency:pct?undefined:'₹',basis:'UNSTATED'};
}

function readPair(text:string):Pair|undefined{
  if(text.length>500||!change.test(text)||!guide.test(text)||vague.test(text)||mismatch.test(text))return;
  if(!/\b(?:we(?: are| have|'re|’re)?(?: pleased to)?|I would (?:also )?like to) (?:rais|revis|upgrad|lift|increas)\w*\b/i.test(text)||/\b(?:stand[- ]?alone)\b/i.test(text)&&/\bconsolidated\b/i.test(text))return;
  const periods=compactFiscalYears(text);
  const dates=new Set(Array.from(periods.matchAll(yr),m=>'FY'+m[1]));
  if(dates.size!==1||/\b(?:FY|fiscal(?: year)?)\s*['’]?\d{2,4}\s*[-–—/]\s*\d\d/i.test(periods))return;
  const period=[...dates][0];
  const cmp=priorThenNow.exec(text),up=versusEarlier.exec(text)??toFrom.exec(text),reverse=fromTo.exec(text);
  const match=cmp??up??reverse;
  if(!match)return;
  // A lone 'from' followed by a range means neither of its endpoints is
  // automatically the old guidance. Require a directional change verb.
  const beforeText=text.slice(0,match.index),tail=text.slice(match.index+match[0].length);
  if(!cmp&&(!change.test(beforeText)||!guide.test(beforeText)))return;
  if(!cmp&&(/[%:]/.test(beforeText)||/\b(?:in|of|a|the|our) (?:range|band) from\b/i.test(match.input)))return;
  // Do not turn a single 'from 12% to 15%' interval into two ranges.
  if(!cmp&&!up&&/\bto\b/i.test(match[1]))return;
  if(!cmp&&/(?:compared|versus|vs\.)/i.test(match[0])&&!/\b(?:previous|earlier|prior|old|original)\b/i.test(match[0]+tail))return;
  if(/^(?:\s*[-–—]|\s*(?:to|or|and|through|basis points|bps|per cent|percent)\s+\d|\s*%)/i.test(tail))return;
  if(/\b(?:last quarter|in Q[1-4]|in H[12]|year-on-year|last reported|prior period|a year ago)\b/i.test(tail))return;
  const old=cmp?cmp[1]:up?up[2]:match[1],current=cmp?cmp[3]:up?up[1]:match[2];
  const measure=cmp?text:beforeText;
  if(!cmp&&/\b(?:EBITDA|EBIT|profit|PAT|PBT|revenue|sales|margin|turnover|tax|adjusted|constant currency|basis|standalone|consolidated|GAAP|gross)\b/i.test(tail.split(/\.\s+/)[0]))return;
  const metrics=new Set((measure.match(metricRe)??[]).map(x=>x.toLowerCase()));
  if(metrics.size!==1)return;
  const name=[...metrics][0];
  const sales=/^(?:sales|revenue|turnover|top[- ]?line)$/i.test(name);
  if(!sales&&!/\b(?:EBITDA|EBIT|operating) margins?\b/i.test(measure))return;
  if(sales&&(/\bmargin\b/i.test(measure)||current.includes('%')&&!/\bgrowth\b/i.test(measure)))return;
  const metric:GuMetric=sales?(current.includes('%')?'REVENUE_GROWTH':'REVENUE'):'OP_MARGIN';
  const after=point(current,metric,period,text),before=point(old,metric,period,text);
  if(!after||!before||after.midpoint!<=before.midpoint!||after.low!<before.low!||after.high!<before.high!)return;
  if(/\b(?:about|around|approximately|roughly)\b/i.test(text)&&after.low!<=before.high!)return;
  if(cmp?.[2]&&Math.abs((after.midpoint!-before.midpoint!)*100-Number(cmp[2]))>.001)return;
  return {before,after};
}

function windows(turn:string):string[]{
  const sentences=turn.split(/(?<=[.!?])(?<!\bRs\.)(?<!\bvs\.)\s+(?=[a-z₹])/i).map(s=>s.trim());
  const out:string[]=[];
  for(let i=0;i<sentences.length;i++){
    const s=sentences[i],next=sentences[i+1];
    if(!guide.test(s)||s.length>650)continue;
    // Keep only the actual guidance clause; H1 performance and adjacent
    // segment targets do not describe the annual forecast being revised.
    const prefix=s.match(/^(?:Based on|On the back of|Given|Following) [^,.:?!]{1,125},\s+(?=we (?:are|have) (?:rais|revis|upgrad|increas))/i)?.[0]??'';
    const performance=/\b(?:performance|results|first half|second half|momentum)\b/i.test(prefix)&&
      !vague.test(prefix)&&!mismatch.test(prefix.replace(/\b(?:H[12]|(?:first|second) half)\b/gi,''))&&
      !/\b(?:FY|fiscal|currency|standalone|consolidated|future|demand|forecast|expect|guidance)\b|%/i.test(prefix);
    const statement=performance?s.slice(prefix.length):s;
    if(change.test(statement))out.push(statement);
    if(!next||next.includes(':')||s.includes('?'))continue;
    if(/\b(?:raising|raised|revising|upgrading)\b/i.test(statement)&&!/%|crore/i.test(statement)&&
      /^(?:We now (?:expect|forecast)|(?:Revenue|Sales),? we (?:are|have) (?:rais|increas|revis))/i.test(next))
      out.push(statement+' '+next);
    if(/\b(?:previously|prior|earlier|initial)\b/i.test(s)&&/^(?:Accordingly,?\s+)?we (?:are|have) (?:rais|revis|upgrad|increas)/i.test(next))
      out.push(s+' '+next);
    // 'current year' needs an explicit same-turn anchor, never the year
    // of the event or an analyst's question.
    if(/\b(?:this|current) (?:fiscal )?year\b/i.test(s)&&/^We are also raising our .{0,55}guidance .{0,60}FY(?=\s|['’]|\d)/i.test(next)&&!/next year|following year/i.test(next))
      out.push(s+' '+next);
  }
  return out;
}

export function indiaRevisionPairs(input:string):Pair[]{
  if(!input||!change.test(input)||!guide.test(input))return [];
  const text=input.replace(/\s+/g,' ').trim();
  const parsed=text.includes(':')?parseTranscript(text):null;
  if(!parsed?.ok && (parsed?.turns.length||/:|\b(?:moderator|analyst|broker|participants?|Q\s*&\s*A|operator)\b/i.test(text)))return [];
  const turns=parsed?.ok?parsed.turns.filter(t=>t.role==='MANAGEMENT').map(t=>text.slice(t.start,t.end)):[text];
  const unique=new Map<string,Pair|null>();
  for(const turn of turns){
    if(!change.test(turn)||!guide.test(turn))continue;
    for(const quote of windows(turn)){
      const pair=readPair(quote);if(!pair)continue;
      const {after:a,before:b}=pair;
      const key=[a.metric,a.period,/\bEBITDA\b/i.test(quote),/constant currency/i.test(quote)].join('|');
      const prev=unique.get(key);
      if(prev===undefined)unique.set(key,pair);
      else if(prev&&(prev.after.low!==a.low||prev.after.high!==a.high||prev.before.low!==b.low||prev.before.high!==b.high))unique.set(key,null);
    }
  }
  return [...unique.values()].filter((p):p is Pair=>!!p);
}

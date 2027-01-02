import { periodResult } from '../guidance-upgrades-validate';
import { compactFiscalYears } from '../guidance-fiscal';
// zzz1429 — turns the engine's events into board records: the kind is decided by the numbers, never by the headline; the same raise told
// twice is kept once; an old figure that is not the newest one we hold is replaced by the newest. Pure.
import type { GuChange, GuGuidancePoint, GuidanceEvent, GuMetric, GuReviewItem } from '../guidance-upgrades-types';
import { sectorMeasure, eventSource, filingStamp, adjacentGrowthRange, groupRevision, OUTCOME, comparisonIssue, currencyOf, evidence, isRangeEqual, lineBasis, metricName, periodLabel, previousInCurrentUnits, repeated, sameGuide, scopeOf, statedYoy, unitOf } from './comparison';
export { sameGuide } from './comparison';
import { REPEAT_DAYS } from './config';
import { uniqueDisclosures } from './identity';
import type { GbChange, GbFlag, GbKind, GbMarket, GbRecord } from './types';

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const mid = (r: readonly [number, number]) => (r[0] + r[1]) / 2;
export const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const DAY = 86_400_000;
const SALES = new Set<GuMetric>(['REVENUE', 'REVENUE_GROWTH', 'ORGANIC_GROWTH', 'VOLUME', 'PRODUCTION', 'ORDER_INTAKE', 'BACKLOG']);
const PROFIT = new Set<GuMetric>(['EBITDA', 'EBIT', 'EPS', 'ADJ_EPS', 'FCF', 'NET_PROFIT', 'OP_MARGIN']);
export const familyOf = (m: GuMetric): 'sales' | 'profit' | null => (SALES.has(m) ? 'sales' : PROFIT.has(m) ? 'profit' : null);
const NAME: Partial<Record<GuMetric, string>> = { REVENUE: 'Sales', REVENUE_GROWTH: 'Sales growth', ORGANIC_GROWTH: 'Organic growth', EBITDA: 'EBITDA', EBIT: 'Operating profit', OP_MARGIN: 'Margin', EPS: 'EPS', ADJ_EPS: 'Adj. EPS', FCF: 'Cash flow', NET_PROFIT: 'Net profit', VOLUME: 'Volume', PRODUCTION: 'Production', ORDER_INTAKE: 'Orders', BACKLOG: 'Order book', CAPACITY_UTIL:'Capacity utilisation', FCF_CONVERSION:'Cash conversion', OTHER: 'Other measure' };

const pair = (p: GuGuidancePoint | null | undefined): [number, number] | null => {
  if (!p) return null;
  const lo = p.low ?? p.high ?? p.midpoint, hi = p.high ?? p.low ?? p.midpoint;
  return isNum(lo) && isNum(hi) && hi>=lo ? [lo,hi] : null;
};
/** The change of the middle, and the same change as an effect on sales or profit. */
export function measure(m: GuMetric, pct: boolean, b: [number, number] | null, a: [number, number]): { d: number | null; e: number | null } {
  if (!b) return { d: null, e: null };
  const x = mid(b), y = mid(a);
  if (pct) {
    const d = r2(y - x);
    if (m === 'REVENUE_GROWTH' || m === 'ORGANIC_GROWTH' || m === 'VOLUME') return { d, e: x > -100 ? r2(((100 + y) / (100 + x) - 1) * 100) : null };
    if (m === 'OP_MARGIN') return { d, e: x > 0.5 ? r2((y / x - 1) * 100) : null };   // profit at unchanged sales
    return { d, e: null };
  }
  const d = x > 0 ? r2((y / x - 1) * 100) : null;
  return { d, e: familyOf(m) ? d : null };
}
const FFO = /\bFFO\b|funds from operations/i;
function deltas(m:GuMetric,pct:boolean,b:[number,number]|null,a:[number,number]) {
  const absolute=b?Math.round((mid(a)-mid(b))*1e8)/1e8:null;
  return {...measure(m,pct,b,a),absolute,bps:absolute!=null&&m==='OP_MARGIN'&&pct?r2(absolute*100):null};
}
export function toChange(c0: GuChange,market?:GbMarket,date?:string): GbChange | null {
  // real-estate companies guide "funds from operations" per share: their profit measure, read by the engine as an unnamed one
  const lead = (c0.after.raw || '').slice(0, 90), named: GuMetric | null = c0.metric !== 'OTHER' ? null : /free cash flow/i.test(lead) ? 'FCF' : /operating margin/i.test(lead) ? 'OP_MARGIN' : /operating income/i.test(lead) ? 'EBIT' : null;
  const fits = named && (named === 'OP_MARGIN') === !!c0.after.isGrowthRate, c1 = fits ? { ...c0, metric: named! } : c0;
  const ffo = c0.metric === 'OTHER' && !c0.after.isGrowthRate && FFO.test(c0.after.raw || '') && /share|unit/i.test(c0.after.raw || '') && (c0.after.midpoint ?? 99) < 50, c = ffo ? { ...c0, metric: 'ADJ_EPS' as GuMetric } : c1;
  const read=pair(c.after); if (!read) return null;
  const adjacent=market==='IN'?adjacentGrowthRange(c.after,read):undefined;
  const a=adjacent??read;
  const pct=!!c.after.isGrowthRate, b=previousInCurrentUnits(c,pair(c.before));
  const review=adjacent?'Adjacent margin misread as revenue growth. Check the labelled sales range against the call.':
    comparisonIssue(c0,b,a,market,date);
  const name=ffo?'FFO per share':metricName(c0.after,NAME[c.metric]??'Other measure');
  const label=periodLabel(c.after.period,market);
  const diff=deltas(c.metric,pct,review?null:b,a);
  if(pct&&diff.absolute!=null&&['Credit growth','Deposit growth','Credit cost','Net interest margin','Return on assets','Net NPA','Gross NPA'].includes(name))diff.bps=r2(diff.absolute*100);
  // The legacy extractor labels all margins as %. Preserve a quoted 70–100
  // bp improvement in its source units. Never relabel a percentage level.
  const quotedBps=!!review&&c.metric==='OP_MARGIN'&&Array.from(evidence(c.after).matchAll(/(\d+(?:\.\d+)?)\s*(?:bps?|basis points?)\b/gi)).some(x=>Number(x[1])===a[1]);
  const comparableUnits=!c.before||currencyOf(c.before)===currencyOf(c.after)&&c.before.isGrowthRate===pct;
  return correctBankTarget({ m:c.metric,name,per:label,b:quotedBps||!comparableUnits?null:b,a,cur:currencyOf(c.after),u:quotedBps?'bps':unitOf(c.after),pct:pct&&!quotedBps,
    basis:lineBasis(c.after),scope:scopeOf(c.after),yoy:statedYoy(c.after),
    quote:evidence(c.after).slice(0,500),priorQuote:(c.before?.raw||'').replace(/\s*\((?:earlier guidance:|reiterated:)[^)]*\)\s*$/i,'').slice(0,500),
    ...(review?{review}:{}),...diff });
}
// Older banking extracts tagged a projected NIM level as revenue growth.
// Preserve each target quarter. Neither a sales growth rate nor its effect
// on sales may be inferred from a bank's interest spread.
function correctBankTarget(c:GbChange):GbChange{
  if(c.m!=='REVENUE_GROWTH'||!c.pct||!c.quote||
     !/\b(?:NIM|net interest margins?)\b/i.test(c.quote)||
     /\b(?:sales|revenue|turnover|top[- ]?line)\b/i.test(c.quote))return c;
  const fixed:GbChange={...c,m:'OTHER',name:'Net interest margin',yoy:false,e:null};
  return c.b?asReview(fixed,'Check whether both targets refer to net interest margin'):fixed;
}
export function repairBankTargets<T extends GbRecord>(r:T):T{
  const ch=r.ch.map(correctBankTarget);
  if(!ch.some((c,i)=>c!==r.ch[i]))return r;
  const paired=ch.some((c,i)=>c!==r.ch[i]&&c.b);
  return {...r,ch,...(paired&&r.k!=='UNSURE'?{k:'UNSURE',review:[...(r.review??[]),'Verify prior bank margin target']}:{})};
}
/** A directional range must move at least one endpoint and not reverse the other. */
export const moved = (c: GbChange) => !!c.b && !c.review && isNum(c.d) && c.d!==0
  && (c.a[0]-c.b[0])*(c.a[1]-c.b[1])>=0;
/** Raise, cut or both: only from old and new figures. `fallback` = the engine's own reading when no figure moved. */
export function kindOf(ch: readonly GbChange[], fallback: GbKind): GbKind {
  const up = ch.some((c) => moved(c) && c.d! > 0), down = ch.some((c) => moved(c) && c.d! < 0);
  if (up && down) return 'MIXED';
  if (up) return 'RAISE';
  if (down) return 'CUT';
  if (ch.some((c) => c.b)) return 'REAFFIRM';
  return fallback;
}
const CURRENCY = /\b(currency|foreign exchange|exchange rates?|FX (?:tailwind|benefit|rates?))\b/i, DEAL = /\b(acquisitions?|acquired|merger|divest\w*|disposal)\b/i;
const ONE_OFF = /\b(one[- ]time|non[- ]recurring|in[- ]process research|IPR&D|insurance (?:recover\w+|proceeds)|legal settlement|tax (?:benefit|credit)|53rd week|refund)\b/i;
export function flagsOf(text: string, ch: readonly GbChange[]): GbFlag[] {
  const f: GbFlag[] = [];
  if (CURRENCY.test(text)) f.push('currency');
  if (DEAL.test(text)) f.push('deal');
  if (ONE_OFF.test(text)) f.push('one-off');
  if (ch.some((c) => isNum(c.e) && Math.abs(c.e) > (familyOf(c.m) === 'sales' ? 25 : 60))) f.push('big');
  return f;
}
const UP = /\b(rais|upgrad|increas|lift|revis|updat|higher|bump|boost|up from|now (?:expect|see|anticipat|project)|(?:guidance|outlook) (?:up )?to\b)/i, DOWN = /\b(lower|cut|reduc|revis|updat|trim|narrow|down from|now (?:expect|see|anticipat|project)|(?:guidance|outlook) (?:down )?to\b)/i;
const HARD_UP = /\b(rais(?:e|es|ed|ing)|upgrad\w*|lift(?:s|ed|ing)?|(?:has|have|had|is|are|was) increas(?:ed|ing))\b/i, HARD_DOWN = /\b(lower(?:s|ed|ing)|cut(?:s|ting)?|reduc(?:e|es|ed|ing))\b/i;
const BARE = /^[\s$₹€~]*[\d.,]+[\s\d.,$₹€%–-]*(?:(?:to|million|billion|crores?|cr|and)[\s\d.,$₹€%–-]*)*$/i;
const SAME = /\b(maintain\w*|reiterat\w*|reaffirm\w*|remain\w* (?:confident|on track|committed)|earlier (?:stated|guided)|as communicated|still working|unchanged)\b/i, AHEAD = /expect|guid|outlook|anticipat|forecast|target|range|now |to be |approximately/i;
/** Do the company's own words support that THIS guide moved? A different old and new number alone does not: the engine can pair the growth of
 *  one business with the target of another (found in 30 of 53 Indian moves on 22 Dec 2026). */
export function stated(c: GuChange, market: string): boolean {
  const x=c.before,t=evidence(c.after),old=evidence(x); if (!x || periodResult(t) || periodResult(old) || repeated.test(t) || OUTCOME.test(t)) return false;
  const y = previousInCurrentUnits(c,pair(x)), z = pair(c.after); if (!y || !z) return false;
  const move = mid(z) - mid(y), up = move > 0, word = (up ? UP : DOWN).test(t), hard = (up ? HARD_UP : HARD_DOWN).test(t), size = !c.after.isGrowthRate && mid(y) > 0 ? Math.abs(move / mid(y)) * 100 : 0;
  const nums = (t.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) || []).map(Number), inText = (v: number) => nums.some((n) => near(n, v)), point = z[0] === z[1];
  if (!nums.length || (!word && size > 30)) return false;                                              // a jump this large needs the word for it (net income next to FFO in one table)
  if (!hard && (up ? HARD_DOWN : HARD_UP).test(t)) return false;                     // "we have increased our outlook" next to a lower figure
  if (!word && point && (z[0] === y[0] || z[0] === y[1])) return false;              // "11% to 12%" read as 12%
  const fresh = y.filter((v) => v !== z[0] && v !== z[1]);
  if (fresh.length && fresh.every(inText) && (word || AHEAD.test(t) || /earlier|prior|previous/i.test(t))) return true;                              // old and new stand in the same passage
  if (hard && (AHEAD.test(t) || /raised|lowered/i.test(t))) return true;
  if (SAME.test(t)) return false;
  if (word) return true;
  // USA: the old figure comes from the same sentence ("… to X from Y": only the amount is left of it) or from the previous release's own outlook
  if (market !== 'US' || !z.every(inText)) return false;
  return BARE.test(old) ? !point || AHEAD.test(t) : !point && (AHEAD.test(old) || /earlier guidance/i.test(old));
}
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const FALL: Record<string, GbKind> = { RAISE: 'RAISE', DOWNGRADE: 'CUT', MIXED: 'MIXED', REITERATION: 'REAFFIRM' };

function validDate(date:string, now:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0,10)===date && (!now||date<=now.slice(0,10));
}
function asReview(c:GbChange,review:string):GbChange {
  return {...c,review,d:null,e:null,absolute:null,bps:null};
}

export function fromEvent(e: GuidanceEvent, now: string): GbRecord | null {
  if (e.market!=='IN' && e.market!=='US') return null;
  const fb=FALL[e.classification||''] ?? (e.taxonomy==='first_guidance'?'INITIATE':null);
  const date=e.announcement_date?.slice(0,10);
  if (!fb || !e.ticker?.trim() || e.verification!=='VERIFIED' || !validDate(date,now)) return null;
  if (e.pipeline?.status==='DROPPED'||(e.pipeline?.status==='QUEUE'&&e.pipeline.reviewStatus!=='first_guidance')) return null;
  if (e.taxonomy && !['first_guidance','formal_upgrade','reiteration','mixed_range_change','downgrade'].includes(e.taxonomy)) return null;
  const {src,issue}=eventSource(e,date);
  const ch:GbChange[]=[], issues=new Set<string>();
  const all=[...(e.changes||[]),...(e.otherChanges||[])];
  for (const extracted of all) {
    if (!extracted?.after) continue;
    const change=e.market==='IN'&&src?.tier==='PRIMARY'&&!!src.url&&!issue&&!e.sourceConflict
      ?groupRevision(extracted):extracted;
    let c=toChange(change,e.market,date);
    if (!c) continue;
    if(e.taxonomy==='first_guidance'&&c.b) c=asReview(c,'First guidance has no comparable earlier target');
    if(e.taxonomy==='mixed_range_change'&&fb==='MIXED'&&moved(c)&&!all.some(x=>x.direction==='DOWN')) c=asReview(c,'Mixed or ambiguous range update');
    if (e.sourceConflict && e.sourceConflict.metric===c.m && periodLabel(e.sourceConflict.period,e.market)===c.per)
      c=asReview(c,'Sources report conflicting targets');
    if (!c.review && moved(c) && c.m!=='OTHER') {
      if ((fb==='REAFFIRM'||e.taxonomy==='reiteration')&&change===extracted) c=asReview(c,'Figures conflict with a stated reiteration');
      else if (!stated(change,e.market)) c=asReview(c,'The source does not establish a revision');
    }
    if(issue) c=asReview(c,issue);
    const candidate=c;
    const previous=ch.find(o=>sameGuide(candidate,o));
    if (previous) {
      if (isRangeEqual(previous.a,c.a) && ((!c.b&&!previous.b)||(c.b&&previous.b&&isRangeEqual(c.b,previous.b)))) continue;
      const message='Conflicting targets in one disclosure';
      ch[ch.indexOf(previous)]=asReview(previous,message);
      c=asReview(c,message);
    }
    if(c.review) issues.add(c.name+' · '+c.review);
    ch.push(c);
  }
  if(!ch.length) return null;
  const core=ch.filter(c=>c.m!=='OTHER' && c.b);
  const onlyNew=!ch.some(c=>c.b);
  const other=!core.length && ch.some(c=>c.m==='OTHER'&&c.b);
  const unsure=other || ch.some(c=>c.review && c.m!=='OTHER');
  const k:GbKind=unsure?'UNSURE':onlyNew?'INITIATE':kindOf(core,fb);
  const text=[...ch.flatMap(c=>[c.quote,c.priorQuote]),e.guidance_driver,e.whyNowDriver].join(' ');
  const fl=flagsOf(text,ch);
  if (onlyNew) fl.push('no-old');
  if (other) fl.push('other');
  if (k!==fb && k!=='UNSURE' && k!=='INITIATE') fl.push('wording');
  ch.sort((x,y)=>Number(!!x.review)-Number(!!y.review)||Number(x.m==='OTHER')-Number(y.m==='OTHER')||
    Math.abs(y.e??0)-Math.abs(x.e??0)||Math.abs(y.d??0)-Math.abs(x.d??0));
  const drv=clean(e.whyNowDriver||'');
  return {id:e.guidance_event_id,m:e.market,t:e.ticker.trim().toUpperCase(),n:clean(e.company||e.ticker),d:date,k,ch,
    also:ch.filter(c=>!c.b).map(c=>c.name+' '+c.per+' · '+showRange(c.a,c)),
    src:{n:src?.name||'Company document',u:src?.url||null,ty:src?.type||'',primary:!issue&&src?.tier==='PRIMARY'&&(!e.primarySourceState||e.primarySourceState==='read_numbers_found'||e.primarySourceState==='read_numbers_not_found'&&onlyNew)},
    why:/not stated/i.test(drv)?'':drv.slice(0,300),fl,first:now,next:e.nextResultsDate??null,
    was:ch[0].priorQuote||'',text:[...new Set(ch.map(c=>c.quote||'').filter(Boolean))].slice(0,6),
    ...(issues.size?{review:[...issues]}:{})};
}
/** First guidance: figures as read, no old figure, so no size and no score. */
export function fromFirst(q: GuReviewItem, now: string): GbRecord | null {
  if (!validDate(q.announcement_date?.slice(0,10),now) || q.status !== 'first_guidance' || (q.market !== 'IN' && q.market !== 'US') || !q.ticker || !q.figures?.length) return null;
  const s = q.sources?.find(x=>x.tier==='PRIMARY'&&x.url===q.primarySourceUrl)??q.sources?.find(x=>x.tier==='PRIMARY')??q.sources?.[0];
  const url=q.primarySourceUrl||s?.url||null, date=q.announcement_date.slice(0,10);
  const primary=!!url&&(q.primarySourceState==='read_numbers_found'||q.primarySourceState==='read_numbers_not_found'&&!!q.firstPoints?.length)&&
    (q.primarySourceUrl===url||s?.tier==='PRIMARY')&&
    [s?.url===url?s.date:undefined,filingStamp(url)].every(d=>!d||Math.abs(days(date,d.slice(0,10)))<=3);
  const ch:GbChange[]=[];
  for(const p of q.firstPoints??[]){
    const c=toChange({metric:p.metric,before:null,after:p,direction:'UNKNOWN',absoluteChange:null,percentageChange:null,percentagePointChange:null},q.market,q.announcement_date.slice(0,10));
    if(c&&!ch.some(o=>sameGuide(c,o)&&isRangeEqual(c.a,o.a)))ch.push(c);
  }
  return { id: q.id, m: q.market, t: q.ticker.toUpperCase(), n: clean(q.company || q.ticker), d: q.announcement_date.slice(0, 10), k: 'INITIATE', ch, text:ch.map(c=>c.quote||'').filter(Boolean), also: q.figures.slice(0, 6).map((x) => clean(x.replace(/,?\s*old DATA UNAVAILABLE/i, '').replace(/\bnew\b\s*/i, ''))),
    src: { n: s?.name || 'Company document', u:url,ty:'',primary }, why: '', fl: [], first: now };
}

const near = (x: number, y: number) => Math.abs(x - y) <= Math.max(1e-6, Math.abs(y) * 0.0005);

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
/** Repeating an unchanged target is not a later revision. Preserve the
 * announcement date and its price reaction instead of resetting the clock. */
export function supersedes(c:GbChange,prior:GbChange,nextKind:GbKind){
  if(c.review||nextKind==='CONTEXT'||nextKind==='INITIATE'||nextKind==='UNSURE'||!sameGuide(c,prior))return false;
  return nextKind!=='REAFFIRM'||!isRangeEqual(c.a,prior.a);
}
function samePair(c:GbChange,o:GbChange) {
  return sameGuide(c,o)&&isRangeEqual(c.a,o.a)&&(!c.b&&!o.b||!!c.b&&!!o.b&&isRangeEqual(c.b,o.b));
}
function conflict(r:GbRecord, message:string):GbRecord {
  return {...r,k:'UNSURE',review:[...new Set([...(r.review??[]),message])],ch:r.ch.map(c=>asReview(c,message))};
}
// A row missing its old figure is eligible only when two distinct primary
// disclosures independently name the same target. Reject text with other
// numbers: a nearby result, order book or a third target cannot be the base.
const LINK_METRIC:Partial<Record<GuMetric,RegExp>>={
  REVENUE:/\b(?:revenue|sales|turnover|top[- ]line)\b/i,
  REVENUE_GROWTH:/\b(?:revenue|sales|turnover|top[- ]line) growth\b|\bgrowth in (?:revenue|sales|turnover)\b/i,
  EBITDA:/\bebitda\b/i,NET_PROFIT:/\b(?:PAT|net profit|profit after tax)\b/i,
  EBIT:/\bebit\b/i,OP_MARGIN:/\b(?:ebitda|ebit|operating|net profit|pat|gross) margins?\b/i,
};
function explicitTarget(c:GbChange){
  const q=c.quote??'';
  if(!q||c.review||!LINK_METRIC[c.m]?.test(q)||!/^FY\d\d$/.test(c.per)||c.scope==='segment')return false;
  if(!/\b(?:guidance|outlook|target|forecast|expect(?:ed|s|ing)?)\b/i.test(q)
    ||/[?~≈<>≤≥±+]|\b(?:at least|at most|over|above|below|under|up to|nearly|plus|more than|less than|Q[1-4]|H[12]|quarter\w*|half|segment|subsidiary|YoY base|would|might|could|may|hope|subject to|if|about|around|approximately|roughly|unless|assuming|not|never|pending|analyst|consensus|street)\b/i.test(q))return false;
  // Match a whole, single India fiscal label. Counting just its first
  // year would mistake FY 2046–47 for FY46 or treat 47 as a target.
  const text=compactFiscalYears(q);
  const years=[...text.matchAll(/\b(?:FY|financial year|fiscal(?: year)?)\s*['’]?(?:20)?\d{2}\b(?!\s*[-–—/]\s*\d)/gi)];
  if(years.length!==1||periodLabel(years[0][0],'IN')!==c.per)return false;
  if(c.pct){
    if(!q.includes('%')||/\b(?:bps|basis points?|sequential|QoQ)\b/i.test(q))return false;
    if(c.m!=='OP_MARGIN'&&!/\bgrowth\b/i.test(q))return false;
  }else if(!/(?:₹|INR|Rs\.?)\s*[\d,.]+/i.test(q)||c.cur!=='₹'||c.u!=='Cr'||!/\b(?:cr|crores?)\b/i.test(q))return false;
  const values=(text.replace(years[0][0],'').replace(/,/g,'').match(/\d+(?:\.\d+)?/g)??[]).map(Number);
  return values.length===(c.a[0]===c.a[1]?1:2)&&values[0]===c.a[0]&&values.at(-1)===c.a[1];
}
// An exchange mirror or a new page link is not a second disclosure.
function primaryDoc(url:string){
  return url.split('#')[0].replace(/^https?:\/\/nsearchives\.nseindia\.com\//i,'https://nsearchives.nseindia.in/')
    .replace('/corpfiling/AttachHis/','/corpfiling/AttachLive/');
}
function linkTarget(r:GbRecord,c:GbChange,last:{guide:GbChange;prev:GbRecord}|undefined):GbChange{
  if(r.m!=='IN'||!last||c.b||!explicitTarget(c))return c;
  const {guide:o,prev}=last;
  const url=r.src.u,prior=prev.src.u;
  if(!url||!prior||!r.src.primary||!prev.src.primary||!/^https?:\/\//i.test(url)||!/^https?:\/\//i.test(prior)
    ||primaryDoc(url)===primaryDoc(prior)||prev.review?.length||!explicitTarget(o)||days(prev.d,r.d)>130)return c;
  // The change verb must refer directly to management's target. A fund
  // raise or a price increase near a separate forecast is not a revision.
  if(/\b(?:acquir\w*|acquisitions?|merg\w*|including|excluding|divest\w*|disposed|discontinued|organic|pro forma)\b/i.test([c.quote,o.quote].join(' ')))return c;
  const up=mid(c.a)>mid(o.a);
  const raise=/\b(?:rais(?:e|ed|ing)|upgrad(?:e|ed|ing)|increas(?:e|ed|ing)|revis(?:e|ed|ing)\b[^.?!]*\bupwards?)\b/i;
  const cut=/\b(?:lower(?:ed|ing)?|cut(?:ting)?|reduc(?:e|ed|ing)|revis(?:e|ed|ing)\b[^.?!]*\bdownwards?)\b/i;
  if(!sameGuide(c,o))return c;
  // Two equal numbers alone are not a reaffirmation. Require management
  // to explicitly retain the target, with no competing direction.
  const held=isRangeEqual(o.a,c.a);
  if(held){
    if(!/^we (?:are |have )?(?:reaffirm(?:ed|ing)?|reiterat(?:e|ed|ing)|maintain(?:ed|ing)?) (?:the |our )?[^.?!;]{0,90}\b(?:guidance|target|outlook|forecast)\b/i.test(c.quote!)
      ||raise.test(c.quote!)||cut.test(c.quote!)||/\b(?:but|except|withdraw\w*|revis\w*|without|excluding|including|instead)\b/i.test(c.quote!))return c;
  }else{
    const statement=compactFiscalYears(c.quote!).replace(/\b(?:FY|fiscal year|financial year)\s*['’]?(\d{2,4})\b/gi,'FY$1');
    if(!/^(?:accordingly,?\s+)?(?:we (?:are |have )?|the company (?:is |has )?)(?:rais(?:e|ed|ing)|upgrad(?:e|ed|ing)|increas(?:e|ed|ing)|revis(?:e|ed|ing)|lower(?:ed|ing)?|cut(?:ting)?|reduc(?:e|ed|ing))\s+(?:(?:our|its|the|for|FY\d{2,4}|full[- ]year|annual|consolidated|standalone|total|net|gross|profit|after|tax|sales|turnover|revenue|growth|top[- ]line|EBITDA|EBIT|PAT|operating|margin)\s+){0,12}(?:guidance|target|forecast|outlook)\b/i.test(statement)
      ||!(up?raise:cut).test(statement)||(up?cut:raise).test(statement))return c;
  }
  const point=(x:GbChange):GuGuidancePoint=>({metric:x.m,period:x.per,low:x.a[0],high:x.a[1],midpoint:mid(x.a),
    currency:x.cur,unit:x.u,isGrowthRate:x.pct,raw:x.quote});
  const change:GuChange={metric:c.m,before:point(o),after:point(c),direction:held?'FLAT':up?'UP':'DOWN',
    absoluteChange:null,percentageChange:null,percentagePointChange:null};
  if(comparisonIssue(change,o.a,c.a,'IN',r.d)||(!held&&!stated(change,'IN')))return c;
  const linked={...c,b:o.a,...deltas(c.m,c.pct,o.a,c.a),priorQuote:o.quote,priorSource:{u:prior,d:prev.d}};
  return held||moved(linked)?linked:c;
}

// The persisted extraction queue also contains pre-normalised first
// statements. Refresh their labels without re-reading the underlying PDFs.
export function identifyFirst(c:GbChange):GbChange {
  if(c.m!=='OTHER'||c.b||!c.quote)return c;
  const name=sectorMeasure(c.quote);
  if(!name||(c.name!==name&&c.name!=='Other measure'&&c.name!=='Credit growth'))return c;
  const points=c.quote.match(/\b(\d+(?:\.\d+)?)\s*(\+?)\s*(?:pp|percentage points?)\b/i);
  if(points&&Number(points[1])===c.a[0]&&c.a[0]===c.a[1]){
    return {...c,name,pct:false,u:points[2]?'+pp':'pp'};
  }
  return name===c.name?c:{...c,name};
}
/** Process each issuer in time order. Matching midpoints alone do not identify
 * a repeat, and an intervening cut breaks the previous upgrade sequence. */
export function tidy(list: readonly GbRecord[], priorOutsideWindow?:(r:GbRecord,c:GbChange)=>{guide:GbChange;prev:GbRecord}|undefined): { rows: GbRecord[]; repeats: number; fixed: number } {
  let repeats=0,fixed=0;
  const by = new Map<string,GbRecord[]>(),rows:GbRecord[]=[];
  for(const raw of list){
    const item=repairBankTargets(raw);
    const r=item.k==='INITIATE'?{...item,ch:item.ch.map(identifyFirst)}:item;
    const key=r.m+':'+r.t.toUpperCase();
    if(!by.has(key)) by.set(key,[]);
    by.get(key)!.push(r);
  }
  for(const group of by.values()){
    const kept:GbRecord[]=[];
    // A verified, paired disclosure outranks a re-indexing of its new
    // target as an initial guide. Never let a random event ID decide.
    const rank=(x:GbRecord)=>x.k==='UNSURE'?2:x.k==='INITIATE'?1:0;
    group.sort((a,b)=>a.d.localeCompare(b.d)||rank(a)-rank(b)||b.ch.length-a.ch.length||
      Number(!!b.src.primary)-Number(!!a.src.primary)||a.id.localeCompare(b.id));
    for(const input of group){
      let r=input;
      const duplicate=kept.some(k=>k.d===r.d && (r.ch.length
        ? r.ch.every(c=>k.ch.some(o=>samePair(c,o)||
          (r.k==='INITIATE'&&!c.b&&!c.review&&!!o.b&&!o.review&&k.k!=='UNSURE'&&sameGuide(c,o)&&isRangeEqual(c.a,o.a))))
        : !k.ch.length && [...k.also].sort().join('|')===[...r.also].sort().join('|')));
      if(duplicate){repeats++;continue;}
      // Two documents on one date can contain different measures. Never
      // choose arbitrarily when *the same* measure has incompatible numbers.
      for(let i=kept.length-1;i>=0&&kept[i].d===r.d;i--){
        const other=kept[i];
        if(other.k==='CONTEXT'||r.k==='CONTEXT')continue;
        if(!r.ch.some(c=>other.ch.some(o=>sameGuide(c,o)&&(!isRangeEqual(c.a,o.a)||(c.b&&o.b&&!isRangeEqual(c.b,o.b)))))) continue;
        const message='Conflicting guidance disclosed on '+r.d;
        kept[i]=conflict(other,message); r=conflict(r,message);
      }
      if(r.k==='UNSURE'||r.k==='CONTEXT'){kept.push(r);continue;}
      const prior=(c:GbChange)=>{
        for(let i=kept.length-1;i>=0;i--){
          const prev=kept[i]; if(prev.d>=r.d||prev.k==='CONTEXT')continue;
          const guide=prev.ch.find(o=>sameGuide(c,o));
          if(guide) return prev.k==='UNSURE'||guide.review ? undefined : {guide,prev};
        }
        return priorOutsideWindow?.(r,c);
      };
      if(r.k==='INITIATE'){
        const ch=r.ch.map(c=>linkTarget(r,c,prior(c)));
        if(r.review?.length||ch.some(c=>c.review)||!ch.some(c=>c.priorSource)){kept.push(r);continue;}
        ch.sort((a,b)=>Number(!!b.priorSource)-Number(!!a.priorSource));
        r={...r,k:kindOf(ch,'INITIATE'),ch,was:ch[0].priorQuote,
          fl:r.fl.filter(x=>x!=='no-old'),also:ch.filter(c=>!c.b).map(c=>c.name+' '+c.per+' · '+showRange(c.a,c))};
        fixed++;
      }
      if(r.ch.length && r.ch.every(c=>{
        const last=prior(c);
        return last && days(last.prev.d,r.d)<=REPEAT_DAYS && samePair(c,last.guide);
      })){repeats++;continue;}
      let touched=false;
      const ch=r.ch.map(c=>{
        if(!c.b||c.review||c.m==='OTHER')return c;
        const last=prior(c),o=last?.guide;
        let item=c;
        if(o && last && o.b && moved(c) && days(last.prev.d,r.d)<=130 && !isRangeEqual(o.a,c.b) && isRangeEqual(o.b,c.b)) {
          touched=true;
          item={...c,b:o.a,...deltas(c.m,c.pct,o.a,c.a),priorQuote:o.quote,priorSource:last.prev.src.u?{u:last.prev.src.u,d:last.prev.d}:undefined};
          if((o.a[0]-c.a[0])*(o.a[1]-c.a[1])<0) return asReview(item,'Corrected range endpoints moved in opposite directions');
        }
        const linked=!!o && isRangeEqual(o.a,item.b!);
        const up=moved(item) && item.d!>0;
        return {...item,streak:up?1+(linked?(o?.streak??0):0):0,reversal:up&&linked&&!!o&&moved(o)&&o.d!<0};
      });
      if(touched) {
        fixed++;
        const issue=ch.find(c=>c.review)?.review;
        r={...r,k:issue?'UNSURE':kindOf(ch.filter(c=>c.m!=='OTHER'),r.k),fl:[...new Set<GbFlag>([...r.fl,'prior-fixed'])],
          ...(issue?{review:[issue]}:{}),was:ch[0].priorQuote||''};
      }
      kept.push({...r,ch});
    }
    rows.push(...kept);
  }
  return {rows:uniqueDisclosures(rows),repeats,fixed};
}

type Shape = Pick<GbChange, 'cur' | 'u' | 'pct'>;
const num = (v: number) => { const a = Math.abs(v); return a.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 1 : a >= 10 ? 2 : 3 }); };
function shown(v: number, c: Shape): string {
  const perShare = !c.pct && !c.u && Math.abs(v) < 100;
  return `${v < 0 ? '−' : ''}${c.cur}${perShare ? Math.abs(v).toFixed(2) : num(v)}`;
}
const tail = (c: Shape) => (c.pct ? '%' : c.u==='+pp' ? '+ pp' : !c.u ? '' : c.u.length > 1 ? ` ${c.u}` : c.u);
/** '$5.2–5.3B' · '20–25%' · '$2.45' */
export function showRange(r: readonly [number, number], c: Shape): string {
  return r[0]===r[1] ? shown(r[0], c) + tail(c) : `${shown(r[0], c)}–${r[1] < 0 ? shown(r[1], c) : shown(r[1], { ...c, cur: '' })}${tail(c)}`;
}

// The same scope supplies the board, counters, pagination and CSV. Dates are
// inclusive calendar dates, never rolling 24-hour intervals.
import { disclosureKey } from './identity';
import { guidedRate, displayGrowth, growthEvidence } from './growth-display';
import { marketDate } from '../exchange-calendar';
import { BENCH } from './config';
import { isNum, mid, showRange } from './normalise';
import type { ScoreMap } from './scores';
import type { GbChange, GbKind, GbMarket, GbPayload, GbRow } from './types';

export const SCREENS = {
  streak: 'Consecutive upgrades', dual: 'Sales + margin', trusted: 'High credibility',
  limited: 'Limited reaction', afterCut: 'After a cut', momentum: 'Earnings improving',
  reasonable: 'Reasonable valuation', declined:'Price down', overlooked:'Sales >10% · stock <5%', cashBacked:'Cash backed',
} as const;
export type Screen = keyof typeof SCREENS;
export const KINDS = { RAISE:'Upgrades', CUT:'Cuts & mixed', REST:'First & repeated', CHECK:'Needs review', CONTEXT:'Reviewed context', PAST:'Past upgrades', ALL:'All guidance' };
export const SCORE_FLOORS=[10,20,30,35,40,45,55,65,75] as const;
export const RATE_FLOORS={
  growth1:{margin:false,pp:1},growth2:{margin:false,pp:2},growth5:{margin:false,pp:5},
  margin25:{margin:true,pp:0.25},margin50:{margin:true,pp:0.5},margin100:{margin:true,pp:1},
} as const;
export type RateFloor=keyof typeof RATE_FLOORS;
export const rateKeys=Object.keys(RATE_FLOORS) as RateFloor[];
export const rateLabel=(k:RateFloor)=>RATE_FLOORS[k].margin?'Margin up ≥ '+RATE_FLOORS[k].pp*100+' bp':'Growth up ≥ '+RATE_FLOORS[k].pp+' pp';
export interface GbFilter {
  market:'ALL'|GbMarket; kind:keyof typeof KINDS; cap:'SMALL'|'ALL'; sector:string;
  rate?:RateFloor; size:0|5|10; days:7|30|90|120; mine:boolean; fresh:boolean; q:string;
  levels?:boolean; stage2?:boolean; evidence?:Evidence; watch:boolean; safe:boolean; min:number; screens:Screen[];
}
export const GB_DEFAULT: GbFilter = {market:'ALL',kind:'RAISE',cap:'ALL',sector:'',size:0,days:120,mine:false,fresh:false,q:'',watch:false,safe:false,min:0,screens:[]};
export const KIND_WORD: Record<GbKind, string> = { RAISE:'Raised', CUT:'Cut', MIXED:'Mixed', REAFFIRM:'Repeated', INITIATE:'First guidance', CONTEXT:'Reviewed context', UNSURE:'To check' };
export const keyOf = (r:Pick<GbRow,'m'|'t'>) => `${r.m}:${r.t}`;
export function eurM(r: Pick<GbRow, 'm' | 'mc'>, fx: GbPayload['fx']): number | null {
  if (r.mc == null || !fx.eurUsd) return null;
  return r.m === 'US' ? r.mc / fx.eurUsd : fx.usdInr ? (r.mc * 10) / fx.usdInr / fx.eurUsd : null;
}
export const eurText = (v: number | null) => (v == null ? '' : v >= 1000 ? `€${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}B` : `€${Math.round(v)}M`);
export const currentRaise=(r:GbRow)=>r.k==='RAISE'&&!r.newer&&!r.research?.expired;
export const trustworthy=(r:GbRow)=>!!r.delivery && r.delivery.periods>=4 && r.delivery.n>=4 && (r.delivery.score??0)>=75;
export const upgradeScore=(r:GbRow)=>currentRaise(r)?r.research?.score??null:null;
export const amountRevision=(r:GbRow)=>{
  const c=r.ch[r.head];
  return !c?.b||c.pct||c.review||r.k==='UNSURE'||r.k==='INITIATE'?null:r.research?r.research.revision:c.d;
};
// The selected threshold applies to an increase in the rate, never to the
// target itself. A separate margin line can qualify a multi-measure release.
export function rateMatch(r:GbRow,k:RateFloor):GbChange|undefined {
  if(!currentRaise(r))return;
  const {margin,pp}=RATE_FLOORS[k];
  return r.ch.find(c=>{
    if(!c.pct||!c.b||c.review||!isNum(c.d)||c.d<=0||mid(c.a)-mid(c.b)+1e-9<pp)return false;
    if(margin)return c.m==='OP_MARGIN';
    if(c.m==='OP_MARGIN'||c.m==='CAPACITY_UTIL'||c.m==='FCF_CONVERSION')return false;
    return c.m==='REVENUE_GROWTH'||c.m==='ORGANIC_GROWTH'||c.yoy===true||/\bgrowth\b/i.test(c.name);
  });
}
function screenMatch(r:GbRow,k:Screen){
  const a=r.research;
  if(!currentRaise(r))return false;
  switch(k){
    case 'declined':return a?.stalePrice===false&&!!r.px&&r.px.pre>0&&r.px.last<r.px.pre;
    case 'overlooked':return a?.stalePrice===false&&!!r.px&&r.px.pre>0&&r.px.last<r.px.pre*1.05&&
      r.ch.some(c=>c.m==='REVENUE'&&c.b&&!c.pct&&!c.review&&isNum(c.d)&&c.d>10&&c.per===r.ch[r.head]?.per&&c.scope===r.ch[r.head]?.scope);
    case 'cashBacked':return isNum(a?.cash)&&a.cash>=1;
    case 'streak':return (a?.streak??0)>=2;
    case 'trusted':return trustworthy(r);
    default:return a?.[k]===true;
  }
}
export function matchesKind(r:GbRow,k:GbFilter['kind']) {
  switch(k){
    case 'RAISE':return currentRaise(r);
    case 'PAST':return r.k==='RAISE'&&!currentRaise(r);
    case 'CUT':return r.k==='CUT'||r.k==='MIXED';
    case 'CONTEXT':return r.k==='CONTEXT';
    case 'CHECK':return r.k==='UNSURE';
    case 'REST':return r.k==='REAFFIRM'||r.k==='INITIATE';
    case 'ALL':return true;
  }
}
export const recordKey=disclosureKey;
export const companyCount=(rows:readonly GbRow[])=>new Set(rows.map(keyOf)).size;
function documentLink(value?:string|null){
  if(!value||!/^https?:\/\//i.test(value))return null;
  try{
    const url=new URL(value);
    return /^https?:$/.test(url.protocol)&&!url.username&&!url.password?url.href:null;
  }catch{return null;}
};
export const sourceLink=(r:GbRow)=>documentLink(r.src?.u);
export const priorLink=(c?:GbChange)=>documentLink(c?.priorSource?.u);
export function targetText(c:GbChange,previous=false){
  const pair=previous?c.b:c.a;
  if(!pair)return '—';
  const quote=(previous?(c.priorQuote===c.quote?'':c.priorQuote):c.quote)??'';
  // A qualifying phrase elsewhere in the paragraph may refer to a different
  // metric. Only qualify a directly adjacent matching value in this target.
  const numbers=quote.matchAll(/(?:\b(?:around|about|approximately|roughly|circa|approx\.?)\s+|[~≈]\s*)(?:(?:Rs\.?|INR|USD|EUR|GBP|[₹$€£])\s*)?(-?[\d,]+(?:\.\d+)?)\s*(%|per\s*cent\b)?/gi);
  for(const [,value,percent] of numbers){
    if(Number(value.replace(/,/g,''))!==pair[0])continue;
    if(Boolean(percent)!==c.pct&&!(c.pct&&pair[0]!==pair[1]))continue;
    return '≈'+showRange(pair,c);
  }
  return showRange(pair,c);
}
export function scoreGap(r:GbRow){
  if(!currentRaise(r)||isNum(upgradeScore(r)))return null;
  const a=r.research,n=a?.known;
  if(a?.reason&&a.reason!=='Less than half of the score has evidence.')return a.reason;
  if(!isNum(n)||n>=50)return 'Insufficient evidence to score';
  const gaps=(a?.parts??[]).filter(p=>p.points==null).sort((a,b)=>b.max-a.max).slice(0,2);
  return n+' of 100 points covered · 50 required'+(gaps.length?' · Missing '+gaps.map(p=>p.name.toLowerCase()).join(' and '):'');
}
export const evidenceLabels={
  first:'First targets',repeated:'Repeated',cut:'Cuts',mixed:'Mixed revisions',
  superseded:'Superseded',expired:'Expired',unlinked:'No source link',unscored:'Active without a score',
  price:'No price history',partial:'No pre-event comparison',secondary:'Primary source unconfirmed',horizon:'Long-term outlook or CAGR',source:'Source or date conflict',range:'Range or threshold unclear',basis:'Period, scope or basis',
  wording:'Revision wording',other:'Other comparison checks',
} as const;
export type Evidence=keyof typeof evidenceLabels;
export const reviewReasons=['source','horizon','range','basis','wording','other'] as const;
export const checkText=(r:GbRow)=>r.ch.find(c=>c.review)?.review||r.review?.[0]||
  (r.fl?.includes('other')?'Measure requires a manual comparison':'No confirmed comparison for the same measure and period');
// Assign one primary check per withheld disclosure. Preserve the actual words
// beside the company and leave all additional checks in the evidence drawer.
export function primaryCheck(r:GbRow):typeof reviewReasons[number] {
  const s=checkText(r);
  if(!r.review?.length&&!r.ch.some(c=>!!c.review))return 'other';
  if(/filing date|source[s]? (?:report|date|conflict)|conflicting (?:guidance|targets)|missing current|primary (?:document|filing)/i.test(s))return 'source';
  if(/long.term|CAGR/i.test(s))return 'horizon';
  if(/range|one-sided|approximate|threshold|midpoint|bound|floor|ceiling/i.test(s))return 'range';
  if(/period|scope|basis|measure|currency|unit|margin|acquisition|merger|accounting|quarter|annual|GAAP/i.test(s))return 'basis';
  if(/wording|stated|revision|reiteration|prior guidance|aspiration|negat|conditional|reaffirm|reported result/i.test(s))return 'wording';
  return 'other';
}
export function hasEvidence(r:GbRow,e:Evidence):boolean{
  switch(e){
    case 'first':return r.k==='INITIATE';
    case 'repeated':return r.k==='REAFFIRM';
    case 'cut':return r.k==='CUT';
    case 'mixed':return r.k==='MIXED';
    case 'superseded':return r.k==='RAISE'&&!!r.newer;
    case 'expired':return r.k==='RAISE'&&!r.newer&&!!r.research?.expired;
    case 'unlinked':return !sourceLink(r);
    case 'price':return r.k!=='CONTEXT'&&r.k!=='INITIATE'&&!r.px;
    case 'partial':return r.k!=='CONTEXT'&&r.k!=='INITIATE'&&!!r.px&&r.px.run==null;
    case 'secondary':return r.src?.primary===false&&!!sourceLink(r);
    case 'unscored':return currentRaise(r)&&!isNum(upgradeScore(r));
    default:return r.k==='UNSURE'&&primaryCheck(r)===e;
  }
}
export function boardCoverage(rows:readonly GbRow[]){
  const kinds=Object.keys(KINDS) as GbFilter['kind'][];
  const counts=Object.fromEntries(kinds.map(k=>[k,rows.filter(r=>matchesKind(r,k)).length])) as Record<GbFilter['kind'],number>;
  const evidence=Object.fromEntries((Object.keys(evidenceLabels) as Evidence[]).map(k=>[k,rows.filter(r=>hasEvidence(r,k)).length])) as Record<Evidence,number>;
  const paired=rows.filter(r=>r.ch.some(c=>!!c.b)).length;
  return {counts,evidence,paired,companies:companyCount(rows),raises:counts.RAISE+counts.PAST};
}
function dayOffset(now:string,days:number){
  const stamp=Date.parse(now.slice(0,10));
  return Number.isFinite(stamp)?new Date(stamp-(days-1)*86_400_000).toISOString().slice(0,10):'';
}
// Exchange-local days match the scanner. Midnight UTC can be yesterday
// in New York and already the next morning in Mumbai.
function inWindow(now:string,days:number){
  const instant=new Date(now);
  if(!Number.isFinite(instant.getTime()))return ()=>false;
  const span=(market:GbMarket)=>{
    const to=now.length===10?now:marketDate(market,instant);
    return {from:dayOffset(to,days),to};
  };
  const bounds={IN:span('IN'),US:span('US')};
  return (r:GbRow)=>!!r.d&&r.d>=bounds[r.m].from&&r.d<=bounds[r.m].to;
}
type Scope = {now:string;held:ReadonlySet<string>;seenAt:string|null;watch?:ReadonlySet<string>;danger?:(r:GbRow)=>boolean};
export function filterRows(rows:readonly GbRow[],f:GbFilter,x:Scope):GbRow[]{
  const dateMatches=inWindow(x.now,f.days),q=f.q.trim().toUpperCase();
  const seen=new Set<string>();
  return rows.filter(r=>{
    if(!dateMatches(r) || !matchesKind(r,f.kind) || (f.market!=='ALL'&&r.m!==f.market))return false;
    if(q&&!(r.t+' '+r.n).toUpperCase().includes(q))return false;
    if(f.cap==='SMALL' && !(isNum(r.mc)&&r.mc>0&&r.mc<=BENCH[r.m].line))return false;
    if(f.sector && r.sec!==f.sector)return false;
    if(f.rate&&!rateMatch(r,f.rate))return false;
    if(f.size && Math.abs(amountRevision(r)??0)<f.size)return false;
    if(f.mine && !x.held.has(keyOf(r)))return false;
    if(f.watch && !x.watch?.has(keyOf(r)))return false;
    if(f.safe && x.danger?.(r))return false;
    if(f.fresh && (!x.seenAt||!(r.first>x.seenAt)))return false;
    if(f.min && (upgradeScore(r)??-1)<f.min)return false;
    if(!f.screens.every(k=>screenMatch(r,k)))return false;
    if(f.evidence&&!hasEvidence(r,f.evidence))return false;
    const id=recordKey(r);
    if(seen.has(id))return false;
    seen.add(id);
    return true;
  });
}
export function boardSummary(rows:readonly GbRow[],now:string){
  const upgrades=rows.filter(currentRaise),recent=inWindow(now,7);
  const changes=upgrades.map(amountRevision).filter(isNum).sort((a,b)=>a-b);
  const n=changes.length;
  const sectors=new Map<string,number>();
  for (const r of upgrades)if(r.sec)sectors.set(r.sec,(sectors.get(r.sec)??0)+1);
  return {
    total:upgrades.length, companies:new Set(upgrades.map(keyOf)).size,
    recent:upgrades.filter(recent).length,
    median:n?(changes[Math.floor((n-1)/2)]+changes[Math.floor(n/2)])/2:null,n,
    trusted:upgrades.filter(trustworthy).length, dual:upgrades.filter(r=>r.research?.dual).length,
    sectors:[...sectors].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])),
  };
}

export function growthLabel(r:GbRow){
  const method=growthEvidence(r)?.method;
  return method==='annual'?'Annual target':method==='stated'?'Stated YoY':method==='calculated'?'Calculated YoY':'';
}
export const COLUMNS = {
  company:'Company', before:'Previous', after:'Revised', revision:'Revision', growth:'Guided growth',
  margin:'Margin Δ', delivery:'Credibility', reaction:'Reaction', pe:'P/E', score:'Score', date:'Date',
  required:'Required YoY',streak:'Streak',eps:'EPS YoY',since:'Since news',warnings:'Risk flags',
  sector:'Sector', overall:'Overall',sky:'Sky Gold',mb:'Multibagger',opp:'Opportunity',peer:'Price vs peers',decision:'Decision',
} as const;
export type Column=keyof typeof COLUMNS;
export const columns=Object.keys(COLUMNS) as Column[];
export const defaults=columns.slice(0,columns.indexOf('date')+1);
export type BoardView={f:GbFilter;by:Column;asc:boolean;visible:Column[]};
export const startView:BoardView={f:GB_DEFAULT,by:'score',asc:false,visible:defaults};
function sortValue(r:GbRow,by:Column,scores:ScoreMap){
  const c=r.ch[r.head],a=r.research,b=currentRaise(r)?scores.get(keyOf(r)):undefined;
  switch(by){
    case 'company':return r.t;
    case 'required':return r.delivery?.hurdles?.[r.id]?.requiredGrowth;
    case 'streak':return a?.streak;
    case 'eps':return a?.eps;
    case 'since':return a?.stalePrice?null:r.px?.returnSince;
    case 'warnings':return a?.risks?.length;
    case 'sector':return r.sec;
    case 'date':return r.d;
    // Keep unlike metrics, units and bases in separate groups.
    case 'before':return c?.b?mid(c.b):null;
    case 'after':return c?mid(c.a):null;
    case 'revision':return c?.pct?(r.k==='UNSURE'?null:c.d):amountRevision(r);
    case 'growth':return guidedRate(r);
    case 'margin':return a?.marginBps;
    case 'delivery':return r.delivery?.score;
    case 'reaction':return a?.reaction;
    case 'pe':return a?.pe;
    case 'score':return upgradeScore(r);
    case 'decision':return b?.dec.decision;
    case 'peer':return b?.facts?.peer?.gapPct;
    default:return b?.[by]?.score;
  }
}
export function sortBoard(rows:readonly GbRow[],by:Column,asc:boolean,scores:ScoreMap):GbRow[] {
  const values=rows.map(r=>{
    const v=sortValue(r,by,scores),c=r.ch[r.head];
    const group=by==='revision'?(c?.pct?'rate':'amount'):(by==='before'||by==='after')&&c?[c.name,c.cur,c.u].join('|'):'';
    return {r,v:typeof v==='number'&&!Number.isFinite(v)?null:v,group};
  });
  return values.sort((a,b)=>{
    const x=a.v,y=b.v;
    if(x==null&&y!=null)return 1;
    if(y==null&&x!=null)return -1;
    const cmp=typeof x==='number'&&typeof y==='number'?x-y:String(x??'').localeCompare(String(y??''));
    return a.group.localeCompare(b.group)||(asc?cmp:-cmp)||b.r.d.localeCompare(a.r.d)||keyOf(a.r).localeCompare(keyOf(b.r))||a.r.id.localeCompare(b.r.id);
  }).map(a=>a.r);
}
export function boardQuery(v:BoardView){
  const p=new URLSearchParams({ws:'board',gb:'1'});
  for(const [k,val] of Object.entries(v.f)){
    if(val===undefined)continue;
    if(Array.isArray(val)){if(val.length)p.set(k,val.join(','));}
    else if(val!==GB_DEFAULT[k as keyof GbFilter])p.set(k,String(val));
  }
  p.set('by',v.by);if(v.asc)p.set('asc','1');
  p.set('cols',v.visible.join(','));
  return p.toString();
}
export function parseBoard(p:URLSearchParams):BoardView {
  const f={...GB_DEFAULT};
  const get=(k:string)=>p.get(k)??'';
  if(get('market')==='US'||get('market')==='IN') f.market=get('market') as GbMarket;
  if(Object.prototype.hasOwnProperty.call(KINDS,get('kind')))f.kind=get('kind') as GbFilter['kind'];
  if(Object.prototype.hasOwnProperty.call(evidenceLabels,get('evidence')))f.evidence=get('evidence') as Evidence;
  if(get('stage2')==='true'||get('stage2')==='false') f.stage2=get('stage2')==='true';
  if(get('levels')==='true'||get('levels')==='false') f.levels=get('levels')==='true';
  if(get('cap')==='SMALL') f.cap='SMALL';
  for(const field of ['mine','safe','fresh','watch'] as const) f[field]=get(field)==='true';
  f.sector=get('sector').slice(0,180);f.q=get('q').slice(0,120);
  if([7,30,90,120].includes(+get('days')))f.days=+get('days') as GbFilter['days'];
  if(rateKeys.some(k=>k===get('rate'))) f.rate=get('rate') as RateFloor;
  else if([5,10].includes(+get('size')))f.size=+get('size') as GbFilter['size'];
  if(SCORE_FLOORS.some(n=>n===+get('min')))f.min=+get('min');
  f.screens=(Object.keys(SCREENS) as Screen[]).filter(k=>get('screens').split(',').includes(k));
  const visible=p.has('cols')?columns.filter(k=>k==='company'||get('cols').split(',').includes(k)):defaults;
  const by=Object.prototype.hasOwnProperty.call(COLUMNS,get('by'))?get('by') as Column:'score';
  return {f,visible,by,asc:get('asc')==='1'};
}
export const changeText = (r: GbRow, i = r.head) => { const c = r.ch[i]; return c ? `${c.name} ${c.per} · ${c.b ? `${targetText(c,true)} → ` : ''}${targetText(c)}` : r.also[0] ?? ''; };
const cellOf=(v:unknown)=>{
  const s=v==null?'':String(v);
  const t=/^\s*[=+\-@]/.test(s)&&!/^[+-]?\d+(\.\d+)?$/.test(s)?"'"+s:s;
  return /[",\r\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;
};
export function boardCsv(rows:readonly GbRow[],fx:GbPayload['fx'],more?:{head:string[];cells:(r:GbRow)=>unknown[]}):string {
  const head=['Market','Ticker','Company','Date','Type','Change','Previous','Revised','Revision %','Rate change pp','Guided YoY %','Margin change bps','Credibility','Delivery sample','Upgrade score','Score coverage','Confidence','P/E','Reaction %','Against beat','Against analysts %','EPS estimate since %','Two-day move %','Two-day move without index %','After 5 sessions %','After 20 sessions %','After 60 sessions %','Market value EUR M','Sector','Superseded on','Required remaining YoY %','Consecutive raises','Latest EPS YoY %','Return from announcement close %','Checks','Source URL','Primary source confirmed','Prior source date','Prior source URL','Review reason','Score withheld','Guided growth','Growth basis'];
  return [[...head,...(more?.head??[])],...rows.map(r=>{
    const c=r.ch[r.head],e=eurM(r,fx),a=r.research;
    return [r.m,r.t,r.n,r.d,KIND_WORD[r.k],changeText(r),c?.b?targetText(c,true):null,c?targetText(c):null,amountRevision(r),c?.pct&&r.k!=='UNSURE'?c.d:null,a?.growth,a?.marginBps,r.delivery?.score,r.delivery?.n,upgradeScore(r),a?.known,a?.confidence,a?.pe,a?.reaction,r.bc?.v,r.gap?.pct,r.est?.chg,r.px?.react,r.px?.reactA,r.px?.f?.[1],r.px?.f?.[2],r.px?.f?.[3],e==null?null:Math.round(e),r.sec,r.newer,r.delivery?.hurdles?.[r.id]?.requiredGrowth,a?.streak,a?.eps,a?.stalePrice?null:r.px?.returnSince,a?.risks?.join(' | '),sourceLink(r),r.src?.primary,c?.priorSource?.d,priorLink(c),r.k==='CONTEXT'?r.why:r.k==='UNSURE'?checkText(r):null,scoreGap(r),displayGrowth(r),growthLabel(r),...(more?.cells(r)??[])];
  })].map(l=>l.map(cellOf).join(',')).join('\n');
}

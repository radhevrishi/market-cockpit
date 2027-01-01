import {marketParts,isTradingDay} from '../exchange-calendar';
import {isStalePeriod} from '../guidance-upgrades-validate';
import {mid,moved,showRange} from '../guidance-board/normalise';
import type {GbRow,GbChange} from '../guidance-board/types';
import type {BookRow} from '../results-book';
import type {ScreenRow} from './types';
import type {HiddenSignal} from './hidden-types';
import {matchedSuffix,type StrengthBar,type StrengthIndex} from './hidden-strength';
import {NSE_IPO_SPECIAL} from './ipo-cross';

const DAY=86400000;
// Include the exact input to the conflict gate in the cache key. A close can
// arrive after the initial scan or be corrected during the same session.
export function snapshotBasis(s:Pick<ScreenRow,'sesD'|'sesC'|'pxAt'|'px'|'earnD'|'n'>,asOf:string){
  const valid=(x?:number|null):x is number=>x!=null&&Number.isFinite(x)&&x>0;
  const close=s.sesD===Date.parse(asOf)/DAY&&valid(s.sesC)?s.sesC:s.pxAt===asOf&&valid(s.px)?s.px:null;
  return {close,earnD:s.earnD,n:s.n};
}
export function latestResults(rows:readonly BookRow[],asOf:string){
  const latest=new Map<string,BookRow>();
  const conflict=new Set<string>();
  for(const input of rows){
    const r={...input,t:input.t.trim().toUpperCase()};
    if(!/^\d{4}-\d{2}-\d{2}$/.test(r.fd)||!Number.isFinite(Date.parse(r.fd))||new Date(r.fd).toISOString().slice(0,10)!==r.fd||r.fd>asOf)continue;
    const prev=latest.get(r.t);
    if(!prev||prev.fd<r.fd){
      latest.set(r.t,r);
      conflict.delete(r.t);
    }else if(prev.fd===r.fd&&(prev.sg!==r.sg||prev.pg!==r.pg||prev.q!==r.q||prev.turn!==r.turn||prev.cadence!==r.cadence||prev.tm!==r.tm||!!prev.precisionExcluded!==!!r.precisionExcluded))conflict.add(r.t);
  }
  for(const t of conflict)latest.delete(t);
  return latest;
}
export function quarter(r:BookRow|undefined,earnD:number|null|undefined,asOf:string){
  if(!r||r.cadence&&r.cadence!=='quarterly'||!r.q||!/(?:\bQ[1-4]|[1-4]Q\b)/i.test(r.q)||r.sg==null||r.pg==null||r.turn||r.precisionExcluded
    ||r.fd>asOf||Date.parse(asOf)-Date.parse(r.fd)>130*DAY
    ||earnD!=null&&earnD*DAY<=Date.parse(asOf)&&earnD*DAY>Date.parse(r.fd))return null;
  let preOpen=false;
  if(r.tm&&/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(r.tm)){
    const stamp=new Date(/Z$|[+-]\d\d:?\d\d$/i.test(r.tm)?r.tm:r.tm+'+05:30');
    if(Number.isFinite(stamp.getTime())){
      const p=marketParts('IN',stamp);
      preOpen=p.date===r.fd&&p.minutes>0&&p.minutes<555;
    }
  }
  return {day:r.fd,sales:r.sg,pat:r.pg,preOpen};
}
function qualifies(c:GbChange,today:string){
  if(!c.b||!c.per||!moved(c)||!c.quote||isStalePeriod(c.per,today,'IN'))return false;
  const old=mid(c.b),now=mid(c.a);
  if(c.m==='REVENUE'&&!c.pct)return old>0&&now*10>=old*11-1e-10;
  return c.m==='REVENUE_GROWTH'&&c.pct&&now-old>=5-1e-10;
}
const profitRisk=(c:GbChange)=>/MARGIN|EBIT|EPS|NET_PROFIT/.test(c.m)&&
  (!!c.review||!!c.b&&(c.a[0]<c.b[0]||c.a[1]<c.b[1]));
export function candidates(rows:readonly GbRow[],asOf:string,today:string){
  const allowed=new Map<string,GbRow>();
  const cuts=new Map<string,string>();
  for(const r of rows){
    const age=(Date.parse(today)-Date.parse(r.d))/DAY;
    if(r.m!=='IN'||r.d>asOf||!(age>=0&&age<60))continue;
    if(r.ch.some(profitRisk)&&r.d>(cuts.get(r.t)??''))cuts.set(r.t,r.d);
    if(r.k!=='RAISE'||r.newer||r.research?.expired||r.review?.length||!r.src.u?.match(/^https?:\/\//i)
      ||!r.ch.some(c=>qualifies(c,today)))continue;
    if(r.d>(allowed.get(r.t)?.d??''))allowed.set(r.t,r);
  }
  for(const [t,r] of allowed)if((cuts.get(t)??'')>=r.d)allowed.delete(t);
  return allowed;
}
export function guidanceSignal(r:GbRow,bars:readonly StrengthBar[],index:readonly StrengthIndex[],asOf:string,today:string):HiddenSignal|undefined{
  const c=r.ch.find(x=>qualifies(x,today));
  if(!c?.b||!r.src.u||bars.at(-1)?.d!==asOf||index.at(-1)?.d!==asOf)return;
  // Anchor to the first actual exchange close on/after publication. A missing
  // stock bar must never move this anchor to a more convenient later session.
  const ix=index.findIndex(x=>x.d>=r.d);
  if(ix<0||index.length-ix>matchedSuffix(bars,index))return;
  if(ix===0&&index[0].d!==r.d)return;
  if(index[ix].d!==r.d&&(isTradingDay('IN',r.d)||NSE_IPO_SPECIAL.some(d=>d===r.d)))return;
  const start=bars[bars.length-index.length+ix],end=bars[bars.length-1];
  if(end.c>start.c*1.05+1e-9)return;
  const eps=r.ch.find(x=>x.b&&!x.review&&['EPS','ADJ_EPS','NET_PROFIT'].includes(x.m)&&x.per===c.per&&x.scope===c.scope&&!!x.scope&&x.scope!=='unspecified'&&x.scope!=='segment'&&!!x.quote);
  const reaction=100*(end.c/start.c-1);
  const range=c.b[0]!==c.b[1]||c.a[0]!==c.a[1];
  return {day:r.d,level:start.c,url:r.src.u,evidence:[
    c.per+' · '+c.name+' '+showRange(c.b,c)+' → '+showRange(c.a,c)+' · +'+c.d+(c.pct?' pp':'%')+(range?' midpoint':''),
    'First close '+start.d+' · ₹'+start.c.toFixed(2)+' → ₹'+end.c.toFixed(2)+' ('+(reaction>0?'+':'')+reaction.toFixed(2)+'%)',
    'No profitability cut found in indexed guidance since this announcement.',
  ],impact:eps?.b?eps.name+' '+showRange(eps.b,eps)+' → '+showRange(eps.a,eps):undefined,
    contrary:r.research?.risks[0],next:r.research?.watch[0]};
}

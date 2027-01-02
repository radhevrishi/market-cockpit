import {independentSecondaryReview} from './us-targets';
import {eligibleUsObserved} from './us-observed';
import {sustainedTurnaround} from './earnings-turnaround';
import {isStalePeriod} from '../guidance-upgrades-validate';
import type { ScreenRow } from '../screener/types';
import type { GbChange, GbRow } from './types';
import { isNum, mid, r1 } from './normalise';

type Part = { name:string; max:number; points:number|null; why:string };
type Comparison = {pe:number; group:string; n:number};
export interface QuarterSupport {
  url:string; end:string; priorEnd:string;
  margin?:{now:number;prior:number}; turn?:string;
}
export interface GbResearch {
  quarterSupport?:QuarterSupport;
  score:number|null; known:number; confidence:'Low'|'Moderate'|'High'; parts:Part[];
  revision:number|null; growth:number|null; marginBps:number|null; streak:number; afterCut:boolean;
  dual:boolean; momentum:boolean; limited:boolean; reasonable:boolean; pe:number|null;
  reaction:number|null; risks:string[]; watch:string[]; peer:Comparison|null;
  earningsBasis?:string; sales:number|null; eps:number|null; margin:number|null; cash:number|null; asOf:string|null;
  scenarios:{period:string;metric:string;currency:string;values:number[];prices:number[];multiples:number[]}|null;
  age:number; reason:string|null; stalePrice:boolean; expired:boolean;
}

const pos=(x:unknown):x is number=>isNum(x)&&x>0;
const val=(x:unknown)=>isNum(x)?x:null;
const days=(a:string,b:string)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
const revenue=(c:GbChange)=>['REVENUE','REVENUE_GROWTH','ORGANIC_GROWTH'].includes(c.m);
const changed=(c:GbChange)=>!!c.b&&pos(c.d)&&!c.review;
const pct=(x:number)=>r1(x)+'%';
const median=(a:number[])=>{const i=Math.floor(a.length/2);return (a[i]+a[a.length-1-i])/2;};

// One snapshot, same market and positive trailing P/E only. Exclude the issuer itself.
export function peerValues(snapshot:Map<string,ScreenRow>){
  const groups=new Map<string,number[]>();
  for(const s of snapshot.values()){
    const sector=s.tvSec??s.sec;
    if(!pos(s.pe)||s.pxConflict)continue;
    for(const key of [s.ind&&'i:'+s.ind,sector&&'s:'+sector]){
      if(!key)continue;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key)!.push(s.pe);
    }
  }
  for(const group of groups.values())group.sort((a,b)=>a-b);
  return (s?:ScreenRow):Comparison|null=>{
    if(!s)return null;
    const sector=s.tvSec??s.sec;
    for(const key of [s.ind&&'i:'+s.ind,sector&&'s:'+sector]){
      const group=key&&groups.get(key);
      if(!group)continue;
      const peers=group.slice();
      const i=pos(s.pe)&&!s.pxConflict?peers.indexOf(s.pe):-1;
      if(i>=0)peers.splice(i,1);
      if(peers.length>=5)return {pe:median(peers),group:key.slice(2),n:peers.length};
    }
    return null;
  };
}

export function growthOf(c:GbChange|undefined,base?:number):number|null{
  if(!c||c.review)return null;
  if(c.pct)return c.yoy && c.m!=='OP_MARGIN' ? mid(c.a) : null;
  return pos(base)?r1((mid(c.a)/base-1)*100):null;
}

// Current evidence only. None of these snapshot fields enters the historical study.
export function researchFor(r:GbRow,s:ScreenRow|undefined,today:string,peer:Comparison|null,asOf:string|null=null,support?:QuarterSupport):GbResearch{
  const c=r.ch[r.head], age=days(today,r.d), delivery=r.delivery;
  const revision=c?.b&&!c.pct&&!c.review&&pos(mid(c.b))?Math.round((mid(c.a)/mid(c.b)-1)*10000)/100:null;
  const growth=growthOf(c,delivery?.bases?.[r.id+':'+r.head]?.value);
  const related=r.ch.filter(x=>x.per===c?.per&&!x.review&&x.scope===c?.scope);
  const marginLine=related.find(x=>x.m==='OP_MARGIN'&&x.pct&&x.b);
  const marginBps=isNum(marginLine?.d)?Math.round(marginLine.d*100):null;
  const salesUp=related.some(x=>revenue(x)&&changed(x)),dual=salesUp&&pos(marginBps);
  const linked=r.m==='US'&&c?.usPrior&&c.usPrior.d<r.d&&r.d<=today?c.usPrior:undefined;
  const streak=c&&changed(c)?Math.max(linked?.action==='raise'?2:1,c.streak??1):0,afterCut=!!c?.reversal||linked?.action==='cut';
  const px=r.px, stalePrice=!px||px.lastD<r.d||px.lastD>today||days(today,px.lastD)>5||!!s?.pxConflict;
  const reaction=val(px?.react),total=pos(px?.pre)&&pos(px?.last)?(px.last/px.pre-1)*100:null;
  const limited=!stalePrice&&reaction!=null&&Math.abs(reaction)<=3&&total!=null&&Math.abs(total)<=5;
  const staleSnapshot=!!asOf&&(days(today,asOf.slice(0,10))>5||days(today,asOf.slice(0,10))<0);
  const pe=pos(s?.pe)&&!s.pxConflict&&!staleSnapshot?s.pe:null;
  const reasonable=!!peer&&pe!=null&&pe<=peer.pe;
  // A scoped quarterly comparison must use the same statement as the
  // drawer. Never substitute group growth for a parent-company figure.
  const q=r.reportedResult;
  const scoped=r.m==='IN'&&(c?.scope==='standalone'||(!!q&&c?.scope==='consolidated'));
  const matched=scoped&&q&&!q.retained&&q.basis===c.scope&&q.period.startsWith('Q')&&
    q.end<q.filed&&q.filed<=r.d&&r.d<=today&&days(today,q.end)<=150?q:null;
  const observed=eligibleUsObserved(r,s,today);
  const primaryEps=val(scoped?matched?.eps:s?.epsQYoY);
  const epsPair=primaryEps==null?observed?.eps:null;
  const earningsBasis=scoped?(matched?matched.period+' · '+matched.basis:'No current '+c.scope+' quarter matched')
    :epsPair?'SEC quarter ended '+observed!.end+' · GAAP EPS $'+epsPair.prior+' → $'+epsPair.now:undefined;
  const sales=val(scoped?matched?.sales:s?.revQYoY),eps=epsPair?r1((epsPair.now/epsPair.prior-1)*100):primaryEps,margin=val(s?.opmTTM),cash=val(s?.cpY);
  const momentum=pos(eps)&&pos(sales)&&eps>sales;
  const risks:string[]=[...new Set([...(r.review??[]),...r.ch.flatMap(x=>x.review?[x.review]:[])])],watch:string[]=[];
  const text=[r.why,...(r.text??[])].join(' ');
  const mentions=(re:RegExp)=>re.test(text);
  if(salesUp&&marginBps!=null&&marginBps<0)risks.push('Sales guidance rose but the '+marginLine!.name.toLowerCase()+' target fell '+Math.abs(marginBps)+' bp.');
  if(r.fl.includes('deal'))risks.push('The disclosure mentions a transaction. Separate acquired sales from organic growth.');
  if(r.fl.includes('one-off'))risks.push('The disclosure mentions a one-off item. Reconcile recurring profit before extrapolating.');
  if(r.fl.includes('currency'))risks.push('Check currency effects against constant-currency guidance.');
  if(mentions(/\b(low|weak|depressed) base\b|easy comp/i))risks.push('Management mentions a low comparison base. Check two-year growth.');
  if(mentions(/commissioning|yet to commission|under construction|planned capacity|pending approval/i))risks.push('Capacity or approvals are still under discussion. Confirm timing and utilisation.');
  if(isNum(cash)&&cash<0.7&&(pos(eps)||related.some(x=>['EPS','ADJ_EPS','NET_PROFIT'].includes(x.m)&&changed(x))))
    risks.push('Operating cash flow was '+cash.toFixed(2)+'× net profit in '+(s?.cpAt??'the latest available year')+'. Check working capital.');
  const hurdle=delivery?.hurdles?.[r.id];
  if(hurdle?.rating?.toLowerCase().includes('demanding'))risks.push('The remaining period needs '+pct(hurdle.requiredGrowth)+' revenue growth versus '+pct(hurdle.currentGrowth)+' year to date.');
  if(r.cred.cut>=2)risks.push(r.cred.cut+' earlier cuts on record. Read the original targets and final outcomes.');
  if(delivery?.n&&delivery.n>=3&&delivery.met/delivery.n<0.6&&((growth??0)>=25||(revision??0)>=15))
    risks.push('A demanding target follows delivery on only '+delivery.met+' of '+delivery.n+' commitments.');
  if(pe&&peer&&pe>peer.pe*1.5)risks.push('Trailing P/E is '+r1(pe/peer.pe)+'× the '+peer.group+' median. Check whether earnings can support the premium.');
  if(!stalePrice&&total!=null&&total>15)risks.push('The share has gained '+pct(total)+' from the pre-announcement close. Reassess how much growth is already expected.');
  if(stalePrice)risks.push('No recent, consistent closing price. Price-based signals are withheld.');
  const order=related.find(x=>x.m==='ORDER_INTAKE'||x.m==='BACKLOG');
  if(order||mentions(/order book|backlog|bookings|order inflow/i))watch.push('Reconcile order conversion with reported '+(c?.per??'next-period')+' sales and collections.');
  if(c)watch.push('Check '+c.name.toLowerCase()+' for '+c.per+' against the disclosed range, on the same accounting basis.');
  if(r.next&&r.next>=today)watch.push('Next recorded update on '+r.next+'.');
  if(!delivery?.n)watch.push('Look for a comparable completed period before relying on management delivery.');
  const fy=c?.per.match(/^FY\s*(?:20)?(\d{2})$/i);
  const fyYear=fy?2000+Number(fy[1]):null;
  const expired=!!c&&isStalePeriod(c.per,today,r.m);
  const reason=r.k!=='RAISE'?'Only confirmed raises receive an opportunity score.':r.newer?'Replaced by a later disclosure.':
    !c||!changed(c)||(r.review?.length&&!independentSecondaryReview(r,c))?'The comparison needs review.':age<0||age>=120||expired?'Outside the current research window.':
    !/^https?:\/\//i.test(r.src.u||'')?'Original source link unavailable.':null;
  const parts:Part[]=[];
  const add=(name:string,max:number,f:number|null,why:string)=>parts.push({name,max,points:isNum(f)?Math.round(Math.min(1,Math.max(0,f))*max):null,why});
  const magnitude=c?.pct?c.d:revision;
  const scale=c?.pct?3:10;
  add('Revision',25,magnitude==null?null:magnitude/scale,magnitude==null?'Comparable midpoint unavailable.':r1(magnitude)+(c.pct?' pp':'%')+' increase. Full weight at '+scale+(c.pct?' pp.':'%.'));
  add('Delivery',20,delivery?.score!=null?delivery.score/100:null,delivery?.n?delivery.met+' of '+delivery.n+' reached the disclosed target, adjusted for sample size.':'No verified outcomes.');
  // Observed margin expansion can inform Margin only when no comparable
  // revision exists. Never treat it as a raise, a dual upgrade or a promise.
  const frame=r.m==='US'&&!staleSnapshot?support:undefined;
  const actualMargin=marginBps==null&&!marginLine?(observed?.margin??frame?.margin):null;
  const frameMargin=actualMargin&&!observed?.margin?frame:undefined;
  const actualBp=actualMargin?Math.round((actualMargin.now-actualMargin.prior)*100):null;
  const marginChange=marginBps??actualBp;
  const earningParts=[isNum(eps)?Math.min(1,Math.max(0,eps/25)):null,marginChange!=null?Math.min(1,Math.max(0,marginChange/100)):null];
  const turnaround=eps==null?(sustainedTurnaround(r,s,today)??frame?.turn):null;
  add('Earnings',10,turnaround?0.5:earningParts[0],turnaround??(earningsBasis?earningsBasis+' · ':'')+(eps!=null?'Quarterly EPS YoY '+pct(eps)+'. Full weight at +25%.':'Quarterly EPS growth unavailable.'));
  if(turnaround)watch.push('Check whether reported EPS and PAT remain positive next quarter and are backed by cash flow.');
  const loss=!!actualMargin&&actualMargin.now<0;
  add('Margin',5,loss?0:earningParts[1],marginBps!=null?'Margin revision '+marginBps+' bp. Full weight at +100 bp.':
    actualMargin?'SEC quarter ended '+(frameMargin?.end??observed?.end)+' · Reported operating margin YoY '+actualMargin.prior+'% → '+actualMargin.now+
      '% ('+(actualBp!>0?'+':'')+actualBp+' bp). No comparable margin revision. '+(loss?'Operating loss, zero points.':'Full weight at +100 bp.'):'No comparable margin revision.');
  if(loss)risks.push('Operating margin was '+actualMargin.now+'% for the quarter ended '+(frameMargin?.end??observed?.end)+'. The company remains loss-making at the operating level.');
  const n=r.cred.raised+r.cred.cut+r.cred.repeated;
  add('Consistency',10,n>0?(r.cred.raised+0.5*r.cred.repeated)/n:linked?({raise:1,repeat:0.5,cut:0})[linked.action]:null,
    n?r.cred.raised+' earlier raises, '+r.cred.repeated+' repeats (half weight), '+r.cred.cut+' cuts.':
    linked?'One earlier '+linked.action+' for '+c.name+' on '+linked.d+'. No delivery credit.':'No earlier guidance changes.');
  add('Valuation',10,pe&&peer?1.5-pe/peer.pe:null,pe&&peer?'P/E '+r1(pe)+'× vs '+r1(peer.pe)+'× median. Full at half the median, zero at 1.5×.':'Comparable P/E unavailable.');
  add('Visibility',10,order?.b&&isNum(order.d)?(order.d>0?1:order.d===0?0.5:0):null,order?.b?'Same-period order guidance. Full for a raise, half if flat.':'No comparable order target.');
  add('Freshness',5,1-age/90,age+' days since disclosure. Falls to zero at 90 days.');
  add('Reaction',5,stalePrice||reaction==null||total==null?null:limited?1:0,limited?'Two-day move within 3% and total move within 5%.':'Requires two-day move within ±3% and total move within ±5%.');
  const known=parts.reduce((sum,p)=>sum+(p.points==null?0:p.max),0);
  const score=reason||known<50?null:parts.reduce((sum,p)=>sum+(p.points??0),0);
  const confidence=known>=80&&delivery&&delivery.confidence!=='Low'&&delivery.n>=4?'High':known>=65?'Moderate':'Low';
  const target=related.find(x=>['EPS','ADJ_EPS'].includes(x.m)&&!x.pct&&!x.u&&pos(x.a[0])&&x.cur===(r.m==='US'?'$':'₹')&&!/FFO/i.test(x.name));
  let scenarios:GbResearch['scenarios']=null;
  if(target&&fyYear&&!expired&&!stalePrice&&pos(px?.last)){
    const values=[target.a[0],mid(target.a),target.a[1]];
    scenarios={period:target.per,metric:target.name,currency:target.cur,values,multiples:values.map(v=>px.last/v),
      prices:target.m==='EPS'&&peer?values.map((v,i)=>v*peer.pe*[0.8,1,1.2][i]):[]};
  }
  return {...(frameMargin||turnaround&&frame?.turn?{quarterSupport:frame}:{}),...(earningsBasis?{earningsBasis}:{}),score,known,confidence,parts,revision,growth,marginBps,streak,afterCut,dual,momentum,limited,reasonable,pe,reaction,risks,watch,peer,sales,eps,margin,cash,asOf,scenarios,age,expired,stalePrice,reason:reason??(known<50?'Less than half of the score has evidence.':null)};
}

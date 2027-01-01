import type { PortfolioRow } from '@/app/(dashboard)/portfolio/types';
import type { ActionRow } from './action-list';
import type { AlertEvent, PriceAlert } from './alerts/types';
import { isCashFund } from './tradebook/core';
import { holdingKey } from './portfolio-health';
import { prevTradingDay } from './exchange-calendar';

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const sum = <T>(a: T[], f: (r:T) => number) => a.reduce((s,x) => s + f(x),0);
export const keyForBook = (symbol:string) => {
  const bse = /^BSE:|\.BO$/i.test(symbol);
  return (bse?'BSE:':'')+holdingKey(symbol.replace(/^(BSE|NSE):/i,'').replace(/\.(NS|BO)$/i,''));
};
const clean = (s?:string) => s && !/^(?:—|-|unknown|n\/a|unclassified)$/i.test(s.trim()) ? s.trim() : 'Unclassified';
export function exposures(rows: PortfolioRow[]) {
  const names = new Map<string,{key:string;value:number;sector:string;cap:string;day:number|null}>();
  let excluded = 0, cash = 0, stale = 0, priced = 0;
  for (const r of rows) {
    const key = keyForBook(r.symbol);
    if (isCashFund(key)) { cash++; continue; }
    if (!key || !positive(r.cmp) || !positive(r.currentValue) || !positive(r.quantity)) { excluded++; continue; }
    const last = names.get(key);
    const day = r.dayKnown && Number.isFinite(r.dayPnl) && last?.day !== null ? r.dayPnl+(last?.day??0) : null;
    const sector = clean(r.sector), cap = clean(r.cap);
    names.set(key,{key,value:r.currentValue+(last?.value??0), day,
      sector:last && last.sector!==sector?'Unclassified':sector, cap:last && last.cap!==cap?'Unclassified':cap});
    if (r.staleEOD) stale++;
    priced++;
  }
  const positions = [...names.values()].sort((a,b)=>b.value-a.value || a.key.localeCompare(b.key));
  const total = sum(positions,r=>r.value);
  const effective = total ? 1/sum(positions,r=>(r.value/total)**2) : null;
  const known = positions.filter(r=>r.day!=null);
  const previous = sum(known,r=>r.value-r.day!);
  const groups = new Map<string,number>();
  for (const r of positions) for (const k of ['Sector · '+r.sector,'Size · '+r.cap,'Name · '+r.key]) {
    if (!k.endsWith('· Unclassified')) groups.set(k,(groups.get(k)??0)+r.value);
  }
  const options = [...groups].sort((a,b)=>b[1]-a[1]);
  return {positions,options,total,excluded,cash,stale,priced,effective,known:known.length,
    dayReturn:previous>0?sum(known,r=>r.day!)/previous*100:null, previous};
}
export function stress(book:ReturnType<typeof exposures>, target:string, base:number, extra:number, cap:number) {
  if (!book.total || ![base,extra,cap].every(n=>Number.isFinite(n)&&n>=0&&n<=100) ||
      base+extra>100 || !book.options.some(([key])=>key===target)) return null;
  const results = book.positions.map(r=>{
    const focus = ['Sector · '+r.sector,'Size · '+r.cap,'Name · '+r.key].includes(target);
    const rate = (base + (focus?extra:0))/100;
    const excess = Math.max(0,r.value-book.total*cap/100);
    return {...r, focus, excess, loss:r.value*rate, relief:excess*rate, weight:100*r.value/book.total,
      contribution:r.day!=null && book.previous>0 ? 100*r.day/book.previous : null};
  }).sort((a,b)=>b.loss-a.loss || b.value-a.value);
  const loss = sum(results,r=>r.loss), relief=sum(results,r=>r.relief), released=sum(results,r=>r.excess);
  return {results, loss, relief, released, net:loss-relief, weight:sum(results.filter(x=>x.focus),r=>r.weight),
    recovery:loss>=book.total?null:loss/(book.total-loss)*100};
}

// Only pair returns with identical start and end dates. Skip missing exchange
// sessions on either side rather than correlating a two-day return with one day.
export type History = {key:string; value:number; closes:Map<string,number>};
export function paired(a:History,b:History,session:string) {
  const data:{d:string;x:number;y:number}[]=[];
  for(const d of [...a.closes.keys()].sort().reverse()) {
    if(d>session || !b.closes.has(d)) continue;
    const p=prevTradingDay('IN',d);
    const x=a.closes.get(d), y=b.closes.get(d), u=a.closes.get(p), v=b.closes.get(p);
    if(positive(x)&&positive(y)&&positive(u)&&positive(v)) data.push({d,x:x/u-1,y:y/v-1});
    if(data.length===60) break;
  }
  const n=data.length;
  if(n<30 || data[0].d!==session) return null;
  const ax=sum(data,r=>r.x)/n, ay=sum(data,r=>r.y)/n;
  const denom=Math.sqrt(sum(data,r=>(r.x-ax)**2)*sum(data,r=>(r.y-ay)**2));
  if (denom < 1e-14) return null;
  return {a:a.key,b:b.key,n,from:prevTradingDay('IN',data[n-1].d),sum:a.value+b.value,
    corr:Math.max(-1,Math.min(1,sum(data,r=>(r.x-ax)*(r.y-ay))/denom)),
    down:data.filter(r=>r.x<0&&r.y<0).length};
}

export function capitalTrial(rows:ActionRow[], cash:number, lossLimit:number, downside:number, upside:number, recycle:boolean) {
  if (![cash,lossLimit,downside,upside].every(n=>Number.isFinite(n)&&n>=0) || downside===0 || downside>100) return null;
  const releases = rows.filter(r=>r.act==='SELL'||r.act==='TRIM');
  const possible = sum(releases,r=>positive(r.amount)&&positive(r.eur)?Math.min(r.amount,r.eur):0);
  const available = cash+(recycle?possible:0);
  const limit = Math.min(available,lossLimit*100/downside);
  let room=limit;
  const adds = rows.filter(r=>r.act==='ADD'||r.act==='BUY').map(r=>{
    const deployed = positive(r.amount)?Math.max(0,Math.min(r.amount,room)):null;
    room-=deployed??0;
    return {r,deployed, risk:deployed==null?null:deployed*downside/100};
  });
  const need=sum(adds,x=>positive(x.r.amount)?x.r.amount:0);
  const used=sum(adds,x=>x.deployed??0);
  return {releases,possible,available,limit,need,used,adds,gap:Math.max(0,need-used),
    downside:used*downside/100,upside:used*upside/100,breakEven:100*downside/(upside+downside),
    missing:rows.filter(r=>r.act!=='WAIT'&&!positive(r.amount)).length};
}

const defense = new Set(['price_below','price_cross_down','trendline_cross_down','move_down_pct','ma_cross_down','low_52w','gap_down','rsi_cross_down','stage2_weak','dist_warn','sata_cross_down']);
export function protection(alerts:PriceAlert[],held:string[],now:number) {
  const active=alerts.filter(a=>a.status==='active'&&(!a.expiresAt||Date.parse(a.expiresAt)>now));
  const risks=active.filter(a=>a.conditions.some(c=>defense.has(c.type)));
  const coverage=[...new Set(held)].map(mid=>{
    const relevant=risks.filter(a=>a.target.kind==='book-in'||(a.target.kind==='ticker'&&a.target.id===mid));
    return {mid,direct:relevant.filter(a=>a.conditions.length===1).length,compound:relevant.filter(a=>a.conditions.length>1).length};
  });
  const same=new Map<string,PriceAlert[]>();
  for(const a of active){
    const conditions=a.conditions.map(c=>JSON.stringify(Object.entries(c).sort(([a],[b])=>a.localeCompare(b)))).sort();
    const key=JSON.stringify([a.target.kind,a.target.id,a.interval,a.session,a.trigger,conditions]);
    same.set(key,[...(same.get(key)??[]),a]);
  }
  return {coverage, duplicates:[...same.values()].filter(g=>g.length>1),
    expiring:active.filter(a=>a.expiresAt&&Date.parse(a.expiresAt)-now<=7*86400000)};
}
export function triage(events:AlertEvent[],held:string[],now:number) {
  const bySymbol=new Map<string,AlertEvent[]>(), seen=new Set<number>();
  for(const event of events) {
    const age=now-Date.parse(event.firedAt);
    if(!(age>=0&&age<=7*86400000)||seen.has(event.id)) continue;
    seen.add(event.id);
    bySymbol.set(event.mid,[...(bySymbol.get(event.mid)??[]),event]);
  }
  return [...bySymbol].map(([mid,group])=>{
    group.sort((a,b)=>Date.parse(b.firedAt)-Date.parse(a.firedAt));
    const unread=group.filter(e=>!e.read).length;
    const latest=group[0], rules=new Set(group.map(e=>e.alertId)).size;
    const moves=group.filter(e=>Number.isFinite(e.changePct)).map(e=>e.changePct!);
    const magnitude=moves.length?Math.max(...moves.map(Math.abs)):null;
    return {mid,held:held.includes(mid),latest,group,rules,unread,magnitude};
  }).sort((a,b)=>Number(b.held)-Number(a.held)||Number(!!b.unread)-Number(!!a.unread)||
    b.rules-a.rules||(b.magnitude??-1)-(a.magnitude??-1)||Date.parse(b.latest.firedAt)-Date.parse(a.latest.firedAt));
}

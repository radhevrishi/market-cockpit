import type { Bet, BetMarket } from './bets';
import { isClose, signalNow } from './bets';

export const lanes = [
  ['ready','Buy signal','The four must-haves and all three chart checks are met'],
  ['signal','Signal, with gaps','The chart gives an entry, but a company check, the trend or the base is still open'],
  ['near','Close to an entry','Charts like this gave an entry signal far more often than usual'],
  ['quality','Good company, no entry yet','The four must-haves are met. Wait for the chart'],
  ['study','Proof missing','At least one of the four must-haves is not proven yet'],
  ['reset','Chart broken or too late','The breakout failed, the price ran too far or it fell on heavy volume. Wait for a new base'],
  ['avoid','Company fails','A good chart does not help when a company check says no'],
] as const;
export type Lane = typeof lanes[number][0];
export function lane(b:Bet,m:BetMarket): Lane {
  if(b.co==='fail')return 'avoid';
  const c=b.ch;
  if(c && (c.heavyBreak || ['FAILED','REJECTED','MISSED','LATE'].includes(c.setup)))return 'reset';
  if(signalNow(b))return b.co==='pass'&&c?.trend==='yes'&&c.baseState==='yes'?'ready':'signal';
  if(isClose(b,m))return 'near';
  return b.co==='pass'?'quality':'study';
}
export const projectsOf=(b:Bet)=>b.projects?.length?b.projects:b.plant?[b.plant]:[];
export function projectStats(b:Bet){
  const list=projectsOf(b), known=list.filter(p=>p.use!=null);
  return {count:list.length,known:known.length,delayed:list.filter(p=>p.delays>0).length,
    utilisation:known.map(p=>p.use+'%').join(' / ')||'—'};
}
export function annualHurdleGap(b:Bet){
  const pe=b.fig.pe, g=b.fig.g5;
  if(pe==null||pe<=0||g==null||!Number.isFinite(pe*3)||!Number.isFinite(g))return null;
  return g-100*((3*pe/Math.min(25,pe))**0.2-1);
}
/** the five-year arithmetic in one plain line; it says the same as the 3x answer */
export function fiveYears(b:Bet){
  const x=b.mult,pe=b.fig.pe; if(!x||pe==null)return null;
  return pe>25?{big:x.same+'x',small:`in 5 years at today’s P/E of ${Math.round(pe)}, ${x.stress}x if it falls to 25`}:{big:x.same+'x',small:`in 5 years at today’s P/E of ${Math.round(pe)}`};
}
export function distance(px?:number|null,average?:number|null){
  return px!=null && px>0 && average!=null && average>0 && Number.isFinite(px*100/average) && Number.isFinite(average) ? (px-average)*100/average:null;
}
export function catalystStatus(b:Bet){
  const c=b.cats[0];
  if(!c)return b.read?'No dated event found':'Papers not read yet';
  if(c.sum)return 'Total of a period';
  if(!c.done)return 'Still to come';
  if(c.told)return 'Told in a call, date not given';
  return c.own?'Reported by the company':'Reported by others';
}

export function partition(rows:Bet[],m:BetMarket){
  const groups:Record<string,Bet[]>={};
  for(const [key] of lanes)groups[key]=[];
  for(const b of rows)groups[lane(b,m)].push(b);
  return groups;
}
export function summary(rows:Bet[],m:BetMarket){
  const g=partition(rows,m);
  const close=[...g.signal,...g.near];
  return {ready:g.ready.length,close:close.length,signals:g.signal.length,cat:rows.filter(b=>b.cats.length>0).length};
}

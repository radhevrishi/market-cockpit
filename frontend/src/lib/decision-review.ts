import type { Bet, BetMarket } from './bets';
import { isClose, signalNow } from './bets';

export const lanes = [
  ['ready','Core + chart','Four company gates and three chart gates passed'],
  ['signal','Signal only','Check the base, trend and company gaps first'],
  ['near','Setting up','Historical signal frequency clears the screen threshold'],
  ['quality','Core passed','Wait for the chart to confirm'],
  ['study','Research','More company evidence needed'],
  ['reset','Reset','Failed, rejected, extended or heavy selling'],
  ['avoid','Company failed','A chart signal cannot override a company failure'],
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
export function distance(px?:number|null,average?:number|null){
  return px!=null && px>0 && average!=null && average>0 && Number.isFinite(px*100/average) && Number.isFinite(average) ? (px-average)*100/average:null;
}
export function catalystStatus(b:Bet){
  const c=b.cats[0];
  if(!c)return b.read?'No rule match':'Evidence pending';
  if(c.sum)return 'Period total';
  if(!c.done)return 'Planned';
  if(c.told)return 'Event date unclear';
  return c.own?'Company reported':'External report';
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

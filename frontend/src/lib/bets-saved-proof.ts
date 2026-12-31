import { QUESTIONS, type Bet, type BetMarket, type OwnMark, type OwnMarks, type QId, type St } from './bets';
import { addDays, dayWindows, marketParts, sessionCloseUtc } from './exchange-calendar';

export const horizons = [20, 60, 120] as const;
export type Horizon = typeof horizons[number];
export const proofBenchmark = { IN: 'NIFTYBEES', US: 'SPY' } as const;

export interface SavedAnswers {
  at: string;
  states: Partial<Record<QId,St>>;
  name?: string;
  manual?: QId[];
  setup?: string;
  company?: Bet['co'];
  session?: string;
  close?: number;
}
// A corrupt read must never be treated as permission to overwrite the entire store.
export function readMarks(raw:string|null):OwnMarks {
  const values=JSON.parse(raw??'{}') as OwnMarks;
  if (!values || typeof values!=='object' || Array.isArray(values) ||
    !Object.values(values).every(v=>v && Array.isArray(v.ok) &&
      (v.note==null || typeof v.note==='string') &&
      (v.snapshot==null || (typeof v.snapshot.at==='string' && v.snapshot.states &&
        typeof v.snapshot.states==='object' && (!v.snapshot.manual || Array.isArray(v.snapshot.manual)) &&
        QUESTIONS.every(q=>['yes','no','?','part'].includes(v.snapshot!.states[q.id]??''))))))
    throw Error('Unreadable saved answers');
  return values;
}
export interface SavedIdea extends SavedAnswers { t: string }
export function originalAnswers(b:Bet, own: OwnMark, at:string): SavedAnswers {
  if (own.snapshot) return own.snapshot;
  return {
    at, name:b.n, company:b.co, setup:b.ch?.setup, session:b.ch?.d, close:b.ch?.c,
    manual:own.ok.slice(),
    states:Object.fromEntries(b.qs.map(q=>[q.id,q.s])),
  };
}
/** Deliberately independent of the current roster, current answers, pins and trend gate. */
export function savedIdeas(m:BetMarket,marks:OwnMarks):SavedIdea[]{
  return Object.entries(marks).flatMap(([key,value])=>{
    const x=value?.snapshot, t=key.slice(3);
    if (!key.startsWith(m+':') || !/^[A-Z0-9][A-Z0-9&.\-]{0,24}$/.test(t) || !x ||
      typeof x.at!=='string' || !Number.isFinite(Date.parse(x.at)) ||
      !QUESTIONS.every(q=>['yes','no','?','part'].includes(x.states?.[q.id]??''))) return [];
    return [{...x,t}];
  }).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}
export type PricePath = Map<string,{o:number;c:number}>;
/** Reject a response for another security, currency, basis or interval. */
export function pricePath(data:unknown, market:BetMarket, ticker:string):PricePath|null{
  const x = data as {ok?:boolean;market?:string;ticker?:string;currency?:string;basis?:string;interval?:string;
    bars?:{t:number[];o:number[];c:number[]};provenance?:{lastBarFromQuote?:boolean;lastBarOpenInferred?:boolean}};
  const b=x?.bars;
  if (!x?.ok || x.market!==market || x.ticker!==ticker || x.currency!==(market==='IN'?'INR':'USD') ||
    x.basis!=='price' || x.interval!=='1d' || !b || !Array.isArray(b.t) || !Array.isArray(b.o) ||
    !Array.isArray(b.c) || b.t.length!==b.c.length || b.t.length!==b.o.length) return null;
  const out:PricePath=new Map();
  for(let i=0;i<b.t.length;i++){
    if(i===b.t.length-1 && (x.provenance?.lastBarFromQuote || x.provenance?.lastBarOpenInferred)) continue;
    const time=b.t[i],o=b.o[i],c=b.c[i];
    if(!Number.isFinite(time) || time<=0 || time>8.64e15 || (i>0&&time<=b.t[i-1])) return null;
    const d=new Date(time).toISOString().slice(0,10);
    if(out.has(d)) return null;
    if(Number.isFinite(o)&&Number.isFinite(c)&&o>0&&c>0) out.set(d,{o,c});
  }
  return out;
}
/** Enter only at a regular opening strictly after the decision. Include the entry day in the horizon. */
export function proofWindow(m:BetMarket, at:string, h:Horizon) {
  if (!Number.isFinite(Date.parse(at)) || !/(?:Z|[+-]\d\d:\d\d)$/.test(at)) return [];
  const {date,minutes}=marketParts(m,new Date(at));
  const days:string[]=[];
  for(let d=date,i=0;days.length<h && i<250;i++,d=addDays(d,1)){
    const windows=dayWindows(m,d);
    if(windows && (d!==date || minutes<windows.regular[0])) days.push(d);
  }
  return days.length===h ? days : [];
}
export type SavedOutcome = { reason:string; needsPrices?:boolean } | {
  start:string; end:string; gain:number; drawdown:number; benchmark:number|null; difference:number|null;
};
export function measureIdea(m:BetMarket,idea:SavedIdea,h:Horizon,prices:PricePath|null,bench:PricePath|null,now:number):SavedOutcome {
  const days=proofWindow(m,idea.at,h), start=days[0], end=days[days.length-1];
  if (!days.length || !Number.isFinite(now) || Date.parse(idea.at)>now) return {reason:'Invalid decision time'};
  const last=sessionCloseUtc(m,end);
  if(last==null || last>now) return {reason:'Insufficient history · due after '+end};
  if(!idea.session || !idea.close || !Number.isFinite(idea.close) || idea.close<=0 || !/^\d{4}-\d{2}-\d{2}$/.test(idea.session))
    return {reason:'Original price unavailable'};
  const origin=sessionCloseUtc(m,idea.session);
  if(origin==null || origin>Date.parse(idea.at)) return {reason:'Original close was unavailable at decision time'};
  if(!prices) return {reason:'Price series unavailable',needsPrices:true};
  const anchor=prices.get(idea.session)?.c;
  if(anchor==null || Math.abs(anchor-idea.close)>Math.max(.0051,idea.close*.0001))
    return {reason:'Original close differs or is missing · check exchange and splits'};
  const buy=prices.get(start)?.o;
  if(!buy) return {reason:'Missing opening price · '+start};
  let peak=buy,drawdown=0,close=buy;
  for(const d of days){
    const row=prices.get(d);
    if(!row) return {reason:'Missing session · '+d};
    close=row.c;
    peak=Math.max(peak,close);
    drawdown=Math.min(drawdown,100*(close/peak-1));
  }
  const gain=100*(close/buy-1), base=bench?.get(start)?.o, finish=bench?.get(end)?.c;
  const benchmark=base&&finish?100*(finish/base-1):null;
  return {start,end,gain,drawdown,benchmark,difference:benchmark==null?null:gain-benchmark};
}

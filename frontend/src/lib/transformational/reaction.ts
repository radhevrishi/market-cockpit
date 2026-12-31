import { isTradingDay, lastCompletedSession, marketDate, prevTradingDay, type Market } from '../exchange-calendar';
import { filingSession, type FeedEvent } from '../command-center/event-feed';

type Publication = Pick<FeedEvent,'source'|'date'|'at'|'url'>;
export function matchPublication(m:Market, date:string, url:string|null, feed:Publication[]) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const times = new Set<string>();
  for (const e of feed) {
    if (e.source !== (m==='IN'?'NSE':'SEC') || e.url !== url || e.date !== date || !e.at) continue;
    if (!/(Z|[+-]\d\d:\d\d)$/.test(e.at) || !Number.isFinite(Date.parse(e.at))) continue;
    if (marketDate(m,new Date(e.at)) === date && filingSession(e,m)?.timing !== 'date only') times.add(e.at);
  }
  return times.size===1 ? [...times][0] : null;
}

/** Date-only disclosures on a trading day have two possible windows. Preserve both. */
export function sessionWindows(m:Market,date:string,at:string|null) {
  const published=at && Number.isFinite(Date.parse(at)) && marketDate(m,new Date(at))===date ? at : null;
  const basis=filingSession({date,at:published},m);
  if (!basis) return [];
  return basis.timing==='date only' && isTradingDay(m,date) ? [date,basis.session] : [basis.session];
}

type Bars = { t:number[]; c:number[]; v:number[] };
export function readMove(m:Market,date:string,bars:Bars,synthetic:boolean,now:Date) {
  if (date>lastCompletedSession(m,now) || !isTradingDay(m,date)) return null;
  const previous = prevTradingDay(m,date);
  const close = (d:string) => {
    const indices = bars.t.flatMap((t,i)=>Number.isFinite(t) && t>=Date.parse(d) && t<Date.parse(d)+86400000 ? [i] : []);
    if (indices.length!==1) return null;
    const i=indices[0];
    if (synthetic && i===bars.t.length-1) return null;
    return Number.isFinite(bars.c[i]) && bars.c[i]>0 && Number.isFinite(bars.v[i]) && bars.v[i]>0 ? bars.c[i] : null;
  };
  const base=close(previous),last=close(date);
  return base && last ? {previous,base,last,pct:Math.round((last/base-1)*10000)/100}:null;
}

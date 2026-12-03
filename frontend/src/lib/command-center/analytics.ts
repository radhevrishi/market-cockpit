// Pure Command Center analytics. Inputs must be split-adjusted completed daily closes.
export interface DailyClose { date: string; close: number }
export interface ScoreObservation { market: 'IN' | 'US'; ticker: string; date: string; score: number; close: number }
const validPrice = (v: number) => Number.isFinite(v) && v > 0;
const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
function ordered(bars: readonly DailyClose[], asOf: string): DailyClose[] {
  const unique = new Map<string, DailyClose>();
  for (const b of bars) if (validDate(b.date) && b.date <= asOf) unique.set(b.date,b);
  return [...unique.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
// Never substitute a later observation or count missing sessions as zero returns.
// Calendar is supplied explicitly to avoid counting suspensions as trading sessions.
export function forwardReturn(observation: ScoreObservation, bars: readonly DailyClose[], sessions: readonly string[], horizon: 5|20|60, asOf: string): number|null {
  if (!validDate(asOf) || !validDate(observation.date) || observation.date > asOf || !validPrice(observation.close) || !Number.isFinite(observation.score) || observation.score < 0 || observation.score > 100) return null;
  const calendar = [...new Set(sessions.filter(d=>validDate(d)&&d<=asOf))].sort();
  const i = calendar.indexOf(observation.date);
  if (i < 0 || i+horizon >= calendar.length) return null;
  const target = ordered(bars,asOf).find(b=>b.date===calendar[i+horizon]);
  return target && validPrice(target.close) ? 100*(target.close/observation.close-1) : null;
}
// Replay only exposes data through the selected completed session.
export function replayCloses(bars: readonly DailyClose[], through: string): DailyClose[] {
  return validDate(through) ? ordered(bars,through).filter(b=>validPrice(b.close)) : [];
}
export interface SeasonalityMonth { month: number; samples: number; mean: number|null; median: number|null; winRate: number|null }
// Only include fully elapsed months, with adjacent month-end observations.
// This is price return, not dividend-adjusted total return.
export function monthlySeasonality(bars: readonly DailyClose[], asOf: string): SeasonalityMonth[] {
  const months = new Map<string,DailyClose>();
  if (validDate(asOf)) for (const b of ordered(bars,asOf)) if (b.date.slice(0,7)<asOf.slice(0,7)) months.set(b.date.slice(0,7),b);
  const groups: number[][] = Array.from({length:12},()=>[]);
  for (const [key,b] of months) {
    const [y,m] = key.split('-').map(Number);
    const prev = months.get(m===1 ? `${y-1}-12` : `${y}-${String(m-1).padStart(2,'0')}`);
    if (prev && validPrice(prev.close) && validPrice(b.close)) groups[m-1].push(100*(b.close/prev.close-1));
  }
  return groups.map((v,i)=>{
    const s=[...v].sort((a,b)=>a-b), n=s.length;
    return {month:i+1,samples:n,mean:n?s.reduce((a,b)=>a+b,0)/n:null,median:n?(s[Math.floor((n-1)/2)]+s[Math.floor(n/2)])/2:null,winRate:n?100*s.filter(x=>x>0).length/n:null};
  });
}
export interface TrendLine { t0: number; p0: number; t1: number; p1: number; scale: 'linear'|'log' }
export function linePrice(l:TrendLine,t:number):number|null {
  if (![l.t0,l.t1,t].every(Number.isFinite)||l.t1<=l.t0||!validPrice(l.p0)||!validPrice(l.p1)||t<l.t0) return null;
  const fraction=(t-l.t0)/(l.t1-l.t0);
  const p=l.scale==='log'?Math.exp(Math.log(l.p0)+fraction*(Math.log(l.p1)-Math.log(l.p0))):l.p0+fraction*(l.p1-l.p0);
  return validPrice(p)?p:null;
}
export function lineCross(l:TrendLine,prev:{t:number;price:number},next:{t:number;price:number},direction:'up'|'down'):boolean {
  if(next.t<=prev.t||!validPrice(prev.price)||!validPrice(next.price))return false;
  const a=linePrice(l,prev.t),b=linePrice(l,next.t);
  if(a===null||b===null)return false;
  return direction==='up'?prev.price<=a&&next.price>b:prev.price>=a&&next.price<b;
}

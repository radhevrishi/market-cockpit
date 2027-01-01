import type { HiddenKey, HiddenPayload, HiddenRow, HiddenSignal } from '../screener/hidden-types';

export const HIDDEN_RULES = {
  crash: {
    title: 'Crash Survivors', short: 'Crash survivors',
    rule: 'Last 60 sessions. The Nifty Smallcap 250 fell at least 2% while the stock rose. It closed above that day’s high within five sessions and remains above it.',
    caution: 'A single strong day can reflect an isolated order or news event.',
    next: 'Check whether the stock holds the crash-day high when the index weakens again.',
  },
  rising: {
    title: 'Rising 50 EMA Reclaim', short: 'Rising 50 EMA',
    rule: 'Price reclaimed the 50-day exponential moving average in the last 30 sessions. The average rose over five sessions and the stock is still above it.',
    caution: 'A reclaim can fail when the average flattens or the rebound lacks volume.',
    next: 'Look for follow-through and a higher low. Recheck on a close below the rising average.',
  },
  guidance: {
    title: 'Guidance Upgrade, Price Unchanged', short: 'Guidance upgrade',
    rule: 'Last 60 calendar days. Comparable sales guidance rose at least 10% or guided growth rose at least 5 percentage points. The share gained at most 5% since the announcement. No material profit cut.',
    caution: 'A muted price reaction can reflect weak margins or an expensive starting valuation.',
    next: 'Read the original ranges and check whether margins and cash conversion support the higher target.',
  },
  multiple: {
    title: 'Multiple Crash Survivors', short: 'Repeat survivors',
    rule: 'Liquid stocks only. At least four Nifty Smallcap 250 drops of 1.5% or more in 120 sessions. The stock rose on at least half and beat the index on at least 75% of these days.',
    caution: 'Outperforming a falling index can still mean losing money.',
    next: 'Compare positive days with relative wins and check turnover on the weakest sessions.',
  },
  earnings: {
    title: 'Earnings Breakout Reclaim', short: 'Earnings reclaim',
    rule: 'Sales grew at least 20% and PAT at least 25%. The first full trading session rose at least 5%. Price pulled below its close and reclaimed its high in the last 30 sessions. A filing before 09:15 IST can use that session. Otherwise the next trading session is used.',
    caution: 'A one-off gain or a depressed prior-year base can overstate growth.',
    next: 'Review the profit bridge and confirm the breakout high holds on a retest.',
  },
  failed: {
    title: 'Failed Breakdown Recovery', short: 'Failed breakdown',
    rule: 'Experimental. Price closed below the prior 60-session low, recovered support within five sessions and closed above the breakdown high in the last 30 sessions. Support must still hold.',
    caution: 'This reversal is experimental. A second break of support can invalidate it.',
    next: 'Mark the original support and watch for selling pressure on the next retest.',
  },
} satisfies Record<HiddenKey, { title:string; short:string; rule:string; caution:string; next:string }>;

export const hiddenKeys = Object.keys(HIDDEN_RULES) as HiddenKey[];
export const hiddenId = (key:HiddenKey) => 'hidden:' + key;
export function hiddenKey(id:unknown):HiddenKey|null {
  return hiddenKeys.find(k=>hiddenId(k)===id) ?? null;
}
export function hiddenHref(k:HiddenKey, t?:string) {
  return '/command-center?market=IN&screen='+hiddenId(k)+(t?'&symbol='+encodeURIComponent(t):'');
}

const dateOk=(x:unknown):x is string=>typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
const texts=(x:unknown):x is string[]=>Array.isArray(x)&&x.every(s=>typeof s==='string');
export function validHidden(x:HiddenPayload, today:string) {
  if(!x?.ok||!dateOk(x.asOf)||x.asOf>today||!Number.isFinite(Date.parse(x.builtAt))||
    !Number.isInteger(x.priced)||x.priced<0||!Number.isInteger(x.universe)||x.priced>x.universe||
    !texts(x.notes)||!Array.isArray(x.rows)||x.rows.length>x.universe)return false;
  const seen=new Set<string>();
  for(const r of x.rows){
    if(!r?.t||typeof r.t!=='string'||seen.has(r.t)||typeof r.n!=='string'||!Number.isFinite(r.px)||r.px<=0||
      r.chg!=null&&!Number.isFinite(r.chg)||!r.signals)return false;
    seen.add(r.t);
    for(const k of hiddenKeys){
      const s=r.signals[k];
      if(!s)continue;
      if(!dateOk(s.day)||s.day>x.asOf||!texts(s.evidence)||s.level!=null&&(!Number.isFinite(s.level)||s.level<=0)||
        [s.url,s.next,s.contrary,s.impact].some(v=>v!=null&&typeof v!=='string'))return false;
    }
  }
  return true;
}

export type HiddenSort={by:'t'|'px'|'chg'|'day'|'level'|'gap'|'hits'|'impact';asc:boolean};
export const initialHiddenSort:HiddenSort={by:'day',asc:false};
export interface HiddenMatch { row:HiddenRow; signal:HiddenSignal; hits:HiddenKey[]; gap:number|null }
export function hiddenMatches(all:readonly HiddenRow[],key:HiddenKey,q:string,sort:HiddenSort) {
  const query=q.toUpperCase().trim();
  const matches:HiddenMatch[]=[];
  for(const row of all){
    const signal=row.signals[key];
    if(!signal||query&&!(row.t+' '+row.n).toUpperCase().includes(query))continue;
    const gap=signal.level && signal.level>0?(row.px/signal.level-1)*100:null;
    matches.push({row,signal,hits:hiddenKeys.filter(k=>!!row.signals[k]),gap});
  }
  function value(m:HiddenMatch){
    const k=sort.by;
    switch(k){
      case 'hits':return m.hits.length;
      case 'level':case 'day':case 'impact':return m.signal[k];
      case 'gap':return m.gap;
      default:return m.row[k];
    }
  }
  return matches.sort((a,b)=>{
    const x=value(a),y=value(b);
    if((x==null)!==(y==null))return x==null?1:-1;
    const cmp=typeof x==='number'&&typeof y==='number'?x-y:String(x??'').localeCompare(String(y??''),'en',{numeric:true});
    return (sort.asc?cmp:-cmp)||b.signal.day.localeCompare(a.signal.day)||a.row.t.localeCompare(b.row.t);
  });
}

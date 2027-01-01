import type { ScreenRow } from '../screener/types';
import type { GbRow } from './types';

const dayMs=86_400_000;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const iso=(s:string)=>/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const rupees=(x:number)=>(x<0?'−':'')+'₹'+Math.abs(x);

// Today's Earnings factor only. A negative base cannot supply a YoY rate.
// Require two successive turns on BOTH reported measures, on the same
// dated table, and reconcile the latest quarter to the linked result.
// No estimated EPS, annualised profits, guide scenarios or transcript text.
export function sustainedTurnaround(r:GbRow,s:ScreenRow|undefined,today:string):string|null {
  const h=r.delivery?.history,a=r.reportedResult,c=r.ch[r.head];
  if(r.m!=='IN'||r.k!=='RAISE'||!c||c.review||r.fl.includes('one-off')||r.fl.includes('deal')||
      !s||s.t!==r.t||s.epsQYoY!=null||!s.q||!h||!a||a.retained||a.financial||a.pat!=null||a.eps!=null||
      !finite(a.patCr)||!finite(a.priorPatCr)||!finite(a.epsRs)||!finite(a.salesCr)||
      a.basis!==h.scope||!['standalone','consolidated'].includes(h.scope)||
      (c.scope&&c.scope!=='unspecified'&&c.scope!==h.scope))return null;
  const url='https://www.screener.in/company/'+encodeURIComponent(r.t)+(h.scope==='consolidated'?'/consolidated/':'/');
  if(h.source!=='Screener.in'||h.url!==url||![today,a.end,a.filed,h.asOf,r.d].every(iso)||
      a.end>=a.filed||a.filed>r.d||r.d>today||h.asOf<a.filed||h.asOf>today||
      Date.parse(today)-Date.parse(a.end)>150*dayMs)return null;
  const end=new Date(a.end),m=end.getUTCMonth()+1,y=end.getUTCFullYear();
  if(m%3!==0||a.period!=='Q'+(m===3?4:m/3-1)+' FY'+String(y+(m>3?1:0)).slice(-2)||
      (c.per!==a.period&&c.per!==a.period.slice(3)))return null;
  const rows=h.rows.slice(-6);
  if(rows.length!==6||rows[5].label!==s.q||rows[5].end!==end.getTime())return null;
  // Month-end arithmetic also handles March year-ends and leap years.
  for(let i=0;i<6;i++){
    const q=rows[i];
    if(q.end!==Date.UTC(y,m-(5-i)*3,0)||!finite(q.rev)||q.rev<=0)return null;
  }
  const [before,prior,,,previous,current]=rows;
  if(current.rev!==a.salesCr||current.pat!==a.patCr||prior.pat!==a.priorPatCr||current.eps!==a.epsRs)return null;
  for(const q of [before,prior])if(!finite(q.pat)||!finite(q.eps)||q.pat>=0||q.eps>=0)return null;
  for(const q of [previous,current])if(!finite(q.pat)||!finite(q.eps)||q.pat<=0||q.eps<=0)return null;
  return h.scope[0].toUpperCase()+h.scope.slice(1)+' · '+prior.label+' → '+current.label+
    ' · EPS '+rupees(prior.eps!)+' → '+rupees(current.eps)+', PAT '+rupees(prior.pat)+' Cr → '+rupees(current.pat)+
    ' Cr. Both turned positive year over year in two consecutive quarters. Half credit. No growth rate on a loss.';
}

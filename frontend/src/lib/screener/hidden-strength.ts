// Inputs are oldest first, ending at the last completed India session.
// The caller checks that the index is current and applies the liquidity rule.
// Only full, positive-volume bars can provide evidence of a match.
import { isTradingDay, prevTradingDay } from '../exchange-calendar';
import { nseHolidaySet } from '../market-hours';
import { NSE_IPO_SPECIAL } from './ipo-cross';
import { emaOf, IN_CORP_GAP } from './tech';

export type StrengthBar = {d:string;o:number;h:number;l:number;c:number;v:number};
export type StrengthIndex = {d:string;c:number};
export type StrengthResult = {day:string;sales:number;pat:number;preOpen?:boolean};
export type StrengthMatch = {day:string;evidence:string[];level?:number};
export type HiddenStrength = Partial<Record<'crash'|'rising'|'multiple'|'earnings'|'failed',StrengthMatch>>;

const positive=(x:number)=>Number.isFinite(x)&&x>0;
const dateOnly=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const special=(d:string)=>NSE_IPO_SPECIAL.some(day=>day===d);
const above=(close:number,ema:number)=>close-ema>Math.max(close,ema)*1e-12;
const differentBasis=(x:number,prev:number)=>Math.abs(x/prev-1)>=IN_CORP_GAP-1e-10;
const price=(x:number)=>'₹'+x.toLocaleString('en-IN',{maximumFractionDigits:4});
const pct=(x:number)=>(x>0?'+':'')+x.toFixed(2)+'%';
const change=(v:number,prev:number)=>100*(v/prev-1);
const valid=(b:StrengthBar)=>positive(b.v)&&positive(b.o)&&positive(b.c)&&positive(b.l)&&positive(b.h)
  && b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c);

// Ordinary weekday sessions must be contiguous. An exceptional weekend is
// included if the index reports it, in which case both series must contain it.
// Thousands of companies reuse the same exchange dates. Cache just the
// date checks, never prices, matches or holdings. Changing the loaded holiday
// set invalidates the calendar. No background fetches in this calculation.
const calendar=new Map<string,string|null>();
let calendarKey='';
export function matchedSuffix(stock:readonly StrengthBar[],index:readonly StrengthIndex[]) {
  const holidays=nseHolidaySet(),key=[...holidays].join(',');
  if(calendarKey!==key||calendar.size>1024){calendar.clear();calendarKey=key;}
  const holiday=(day:string)=>holidays.has(day);
  function previous(day:string){
    const cached=calendar.get(day);
    if(cached!==undefined)return cached;
    const validDate=dateOnly(day)&&(isTradingDay('IN',day,holiday)||special(day));
    const prior=validDate?prevTradingDay('IN',day,holiday):null;
    if(calendar.size<1024)calendar.set(day,prior);
    return prior;
  }
  let expected='';
  let n=0;
  while(n<stock.length&&n<index.length){
    const i=stock.length-1-n,j=index.length-1-n,b=stock[i],m=index[j];
    if(!b||!m||b.d!==m.d||!valid(b)||!positive(m.c))break;
    const prior=previous(b.d);
    if(!prior)break;
    if(n>0){
      const next=stock[i+1];
      if(b.d>=next.d||b.d!==expected&&!(special(b.d)&&b.d>expected))break;
      if(differentBasis(next.o,b.c)||differentBasis(next.c,b.c)||differentBasis(index[j+1].c,m.c))break;
    }
    expected=prior;
    n++;
  }
  return n;
}

function firstCloseAbove(bars:readonly StrengthBar[],from:number,end:number,level:number){
  for(let i=from;i<=end;i++)if(bars[i].c>level)return i;
  return -1;
}

export function hiddenStrength(stock:readonly StrengthBar[],index:readonly StrengthIndex[],result?:StrengthResult|null):HiddenStrength{
  const out:HiddenStrength={};
  const n=matchedSuffix(stock,index);
  if(n<2)return out;
  const bars=stock.slice(-n),ix=index.slice(-n),last=n-1,now=bars[last];
  const fresh=Math.max(0,n-30);
  const indexMove=(i:number)=>change(ix[i].c,ix[i-1].c);
  const stockMove=(i:number)=>change(bars[i].c,bars[i-1].c);

  // The crash, not just its subsequent breakout, must be one of the last
  // 60 sessions. A later repeat close cannot extend the five-session window.
  if(n>=61){
    for(let i=last-1;i>=n-60;i--){
      const b=bars[i];
      if(indexMove(i)>-2+1e-10||b.c<=bars[i-1].c||now.c<=b.h)continue;
      const breakout=firstCloseAbove(bars,i+1,Math.min(last,i+5),b.h);
      if(breakout<0)continue;
      out.crash={day:bars[breakout].d,level:b.h,evidence:[
        b.d+' · stock '+pct(stockMove(i))+' · Nifty Smallcap 250 '+pct(indexMove(i)),
        bars[breakout].d+' · closed '+price(bars[breakout].c)+' above crash high '+price(b.h),
      ]};
      break;
    }
  }

  if(n>=121){
    let falls=0,green=0,ahead=0;
    for(let i=n-120;i<=last;i++){
      const move=indexMove(i);
      if(move>-1.5+1e-10)continue;
      falls++;
      if(bars[i].c>bars[i-1].c)green++;
      if(stockMove(i)>move+1e-10)ahead++;
    }
    if(falls>=4&&green*2>=falls&&ahead*4>=falls*3){
      out.multiple={day:now.d,evidence:[
        bars[n-120].d+' – '+now.d+' · '+falls+' Nifty Smallcap 250 declines of 1.5% or more',
        green+'/'+falls+' positive closes · '+ahead+'/'+falls+' beat the index',
      ]};
    }
  }

  // First possible signal requires 50 closes for the seed, five earlier
  // sessions for the slope and the complete 30-session search window.
  if(n>=84){
    const ema:number[]=[];
    ema[49]=emaOf(bars.slice(0,50).map(b=>b.c),50)!;
    for(let i=50;i<=last;i++)ema[i]=bars[i].c*(2/51)+ema[i-1]*(49/51);
    if(above(now.c,ema[last]))for(let i=last;i>=fresh;i--){
      if(!above(bars[i].c,ema[i])||above(bars[i-1].c,ema[i-1]))continue;
      if(above(ema[i],ema[i-5])){
        out.rising={day:bars[i].d,level:ema[i],evidence:[
          bars[i].d+' · closed '+price(bars[i].c)+' back above the 50 EMA',
          '50 EMA · '+price(ema[i-5])+' → '+price(ema[i])+' in five sessions · latest '+price(ema[last]),
        ]};
      }
      break; // an older crossing cannot rescue a failed slope on the latest one
    }
  }

  // Without a verified pre-open release, even a release dated on an
  // exchange session uses the following full session. A prior bar is needed
  // for the gain and prevents treating a truncated series as the first day.
  if(result&&dateOnly(result.day)&&Number.isFinite(result.sales)&&result.sales>=20&&Number.isFinite(result.pat)&&result.pat>=25){
    const i=bars.findIndex(b=>b.d>result.day||result.preOpen===true&&b.d===result.day);
    if(i>0&&i+2<=last&&stockMove(i)>=5-1e-10&&now.c>bars[i].h){
      const event=bars[i];
      const correction=bars.findIndex((b,j)=>j>i&&b.c<event.c);
      if(correction>i){
        const reclaim=firstCloseAbove(bars,correction+1,last,event.h);
        if(reclaim>=fresh){
          out.earnings={day:bars[reclaim].d,level:event.h,evidence:[
            result.day+' · sales '+pct(result.sales)+' · PAT '+pct(result.pat)+' YoY',
            event.d+' · '+pct(stockMove(i))+' to '+price(event.c)+' · '+bars[correction].d+' corrected to '+price(bars[correction].c),
            bars[reclaim].d+' · recovered the reaction high of '+price(event.h),
          ]};
        }
      }
    }
  }

  // Each breakdown fixes its own support using strictly earlier lows.
  // Recovery and confirmation must be distinct, strictly later closes.
  if(n>=63){
    for(let i=last-2;i>=60;i--){
      const b=bars[i];
      if(b.c>=bars[i-1].l)continue;
      let support=Infinity;
      for(let j=i-60;j<i;j++)support=Math.min(support,bars[j].l);
      if(b.c>=support||now.c<=support)continue;
      const recovery=firstCloseAbove(bars,i+1,Math.min(i+5,last-1),support);
      if(recovery<0)continue;
      const confirmation=firstCloseAbove(bars,recovery+1,last,b.h);
      if(confirmation<fresh||out.failed&&out.failed.day>=bars[confirmation].d)continue;
      out.failed={day:bars[confirmation].d,level:support,evidence:[
        b.d+' · closed '+price(b.c)+' below 60-session support '+price(support),
        bars[recovery].d+' · recovered support · '+bars[confirmation].d+' closed above breakdown high '+price(b.h),
      ]};
      if(confirmation===last)break;
    }
  }
  return out;
}

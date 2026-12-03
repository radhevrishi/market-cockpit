import {linePriceAt,analysedBars,type AutoLinesResult} from '../auto-lines';
import {prevTradingDay,isTradingDay} from '../exchange-calendar';
import {cleanTrendline} from './trendline';
import type {Bar} from '../chart-math';
import type {AlertMarket,AlertCondition} from './types';
// Freeze the detected line using its projected values on the latest two completed adjacent daily bars.
// Refuse a gap instead of silently turning bar-index slope into a different session-index slope.
export function chartLineCondition(bars:readonly Bar[],result:AutoLinesResult,line:AutoLinesResult['trend'][number],market:AlertMarket):AlertCondition|null{
 if(line.state!=='intact')return null;
 const valid=analysedBars(bars,result),i=valid.length-1;
 if(i<1||line.firstTouch>i-1)return null;
 const date=(b:Bar)=>Number.isFinite(b.t)&&Number.isFinite(new Date(b.t).getTime())?new Date(b.t).toISOString().slice(0,10):'';
 const d0=date(valid[i-1]),d1=date(valid[i]);
 if(!d0||!d1||!isTradingDay(market,d1)||prevTradingDay(market,d1)!==d0)return null;
 const trendline=cleanTrendline({d0,d1,p0:linePriceAt(line,i-1),p1:linePriceAt(line,i),scale:line.log?'log':'linear'});
 return trendline?{type:line.kind==='resistance'?'trendline_cross_up':'trendline_cross_down',trendline}:null;
}

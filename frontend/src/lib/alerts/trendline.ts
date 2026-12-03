import {addDays,isTradingDay} from '../exchange-calendar';
import type {AlertMarket} from './types';
import {linePrice} from '../command-center/analytics';
export interface TrendlineAnchors {d0:string;p0:number;d1:string;p1:number;scale:'linear'|'log'}
const DAY=86400000;
function validDate(x:unknown):x is string{return typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x}
const validPrice=(p:unknown):p is number=>typeof p==='number'&&Number.isFinite(p)&&p>0&&p<=1e9;
export function cleanTrendline(raw:unknown):TrendlineAnchors|null{
 if(!raw||typeof raw!=='object')return null;
 const r=raw as Partial<TrendlineAnchors>;
 if(!validDate(r.d0)||!validDate(r.d1)||r.d0>=r.d1||Date.parse(r.d1)-Date.parse(r.d0)>730*DAY||!validPrice(r.p0)||!validPrice(r.p1)||(r.scale!=='linear'&&r.scale!=='log'))return null;
 return {d0:r.d0,d1:r.d1,p0:r.p0,p1:r.p1,scale:r.scale};
}
// Daily chart x-axis counts exchange sessions, not elapsed calendar days.
export function trendlineAt(l:TrendlineAnchors,market:AlertMarket,today:string,holiday?:(d:string)=>boolean):number|null{
 if(!cleanTrendline(l)||!validDate(today)||today<l.d1||Date.parse(today)-Date.parse(l.d0)>1096*DAY)return null;
 if(!isTradingDay(market,l.d0,holiday)||!isTradingDay(market,l.d1,holiday)||!isTradingDay(market,today,holiday))return null;
 let span=0,n=0;
 for(let d=addDays(l.d0,1);d<=today;d=addDays(d,1))if(isTradingDay(market,d,holiday)){n++;if(d<=l.d1)span++}
 return span>0?linePrice({t0:0,t1:span,p0:l.p0,p1:l.p1,scale:l.scale},n):null;
}

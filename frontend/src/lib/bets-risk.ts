import type {ChartRead} from './bets-chart';
export const MAX_STOP=8;
// Work in price ticks, before rounding risk to one decimal for display.
export function entryRange(e:ChartRead['entry']){
 if(!e||![e.trigger,e.stop,e.to].every(v=>Number.isFinite(v)&&v>0))return null;
 const trigger=Math.round(e.trigger*100),stop=Math.round(e.stop*100);
 if(![stop,trigger].every(Number.isSafeInteger)||stop<=0||stop>=trigger)return null;
 const ceiling=Math.min(Math.round(e.to*100),Math.floor(stop*100/(100-MAX_STOP)));
 if(ceiling<trigger)return null;
 return {to:ceiling/100,risk:100*(trigger-stop)/trigger,upperRisk:100*(ceiling-stop)/ceiling};
}
export function riskBlock(c:ChartRead|null){
 if(!c?.entry)return null;
 const e=c.entry,range=entryRange(e);
 if(!range){
   const pct=100*(1-e.stop/e.trigger);
   return Number.isFinite(pct)&&pct>MAX_STOP&&pct<100?
    `Stop distance ${Math.ceil(pct*10)/10}% exceeds the ${MAX_STOP}% limit. Wait for a tighter setup.`:'No valid entry range. Recheck the trigger and stop.';
 }
 if(c.buy==='yes'&&c.c>range.to)return 'Price exceeds the allowed entry range. Wait for a new setup.';
 return null;
}

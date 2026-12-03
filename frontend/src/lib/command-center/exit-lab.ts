// Single-symbol long/cash rule comparison. Signals at completed close; fills at the next available open.
export interface ExitBar {date:string;open:number;close:number}
export interface ExitRule {ma:50|200;confirm:1|2|3|4}
export interface ExitResult {rule:ExitRule|null;returnPct:number;maxDrawdownPct:number;cagr:number|null;exits:number;reentries:number;whipsaws:number;exposurePct:number;costPaid:number;equity:number[]}
const pos=(x:number)=>Number.isFinite(x)&&x>0;
const validDate=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const EXIT_RULES:readonly ExitRule[]=[{ma:50,confirm:1},{ma:50,confirm:3},{ma:50,confirm:4},{ma:200,confirm:1},{ma:200,confirm:2},{ma:200,confirm:3}];
export function compareExitRules(raw:readonly ExitBar[],costBps=10,startDate?:string){
 if(!Number.isFinite(costBps)||costBps<0||costBps>100||startDate!==undefined&&!validDate(startDate))return null;
 const bars=[...raw];
 // Invalid or unordered bars are not silently repaired; all variants must use identical observations.
 if(bars.some((b,i)=>!validDate(b.date)||!pos(b.open)||!pos(b.close)||(i>0&&b.date<=bars[i-1].date)))return null;
 const start=bars.findIndex((b,i)=>i>=200&&(!startDate||b.date>=startDate));
 if(start<0||bars.length-start<20)return null;
 const prefix=[0];for(const b of bars)prefix.push(prefix.at(-1)!+b.close);
 const ma=(i:number,n:number)=>(prefix[i+1]-prefix[i+1-n])/n;
 const fee=costBps/10000,years=(Date.parse(bars.at(-1)!.date)-Date.parse(bars[start].date))/86400000/365.2425;
 function run(rule:ExitRule|null):ExitResult{
  let cash=1,shares=0,peak=1,maxDD=0,exits=0,reentries=0,whipsaws=0,held=0,costPaid=0,below=0,above=0,lastExit=-Infinity,everEntered=false;
  const equity:number[]=[];
  // Apply the same full-investment starting assumption and initial transaction cost to every variant.
  // No future close is used to execute a trade. Cash earns zero.
  let pending:'buy'|'sell'|null='buy';
  for(let i=start;i<bars.length;i++){
   const b=bars[i];
   if(pending==='buy'&&shares===0){
    const paid=cash*fee/(1+fee);costPaid+=paid;shares=(cash-paid)/b.open;cash=0;
    if(everEntered){reentries++;if(i-lastExit<=20)whipsaws++;}
    everEntered=true;
   }else if(pending==='sell'&&shares>0){
    const gross=shares*b.open,paid=gross*fee;cash=gross-paid;costPaid+=paid;shares=0;exits++;lastExit=i;
   }
   pending=null;
   // Mark at open and close: gap risk is included, intraday low/high drawdown is not.
   for(const v of [cash+shares*b.open,cash+shares*b.close]){peak=Math.max(peak,v);maxDD=Math.max(maxDD,1-v/peak);}
   const value=cash+shares*b.close;equity.push(value);if(shares>0)held++;
   if(!rule)continue;
   const line=ma(i,rule.ma);
   below=b.close<line?below+1:0;above=b.close>line?above+1:0;
   if(shares>0&&below>=rule.confirm)pending='sell';
   else if(shares===0&&above>=rule.confirm)pending='buy';
  }
  const end=equity.at(-1)!;
  return {rule,returnPct:100*(end-1),maxDrawdownPct:100*maxDD,cagr:years>=1?100*(Math.pow(end,1/years)-1):null,exits,reentries,whipsaws,exposurePct:100*held/equity.length,costPaid,equity};
 }
 return {from:bars[start].date,to:bars.at(-1)!.date,sessions:bars.length-start,costBps,results:[run(null),...EXIT_RULES.map(run)]};
}

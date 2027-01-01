export function articleCoverage<T>(articles:T[], active:((article:T)=>boolean)[], draft:(article:T)=>boolean){
  let covered=0,overlap=0,added=0,repeated=0;
  for(const a of articles){
    const hits=active.filter(f=>f(a)).length;
    if(hits)covered++;
    if(hits>1)overlap++;
    if(draft(a)){if(hits)repeated++;else added++}
  }
  return {covered,overlap,added,repeated};
}
export function eventRepeats(events:{message?:string|null}[]){
  const counts=new Map<string,number>();
  for(const e of events) if(e.message?.trim())counts.set(e.message.trim(),(counts.get(e.message.trim())??0)+1);
  return [...counts].filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]);
}
export function growthRead(x:{sales_yoy_pct?:number;net_profit_yoy_pct?:number;eps_yoy_pct?:number}){
  const sales=x.sales_yoy_pct, profit=x.net_profit_yoy_pct, eps=x.eps_yoy_pct;
  if(!Number.isFinite(sales)||!Number.isFinite(profit)||!Number.isFinite(eps))return 'Incomplete comparison. Check the filing before drawing a conclusion.';
  if(profit!>0&&sales!<=0)return 'Profit grew without sales growth. Check other income and cost cuts.';
  if(profit!>0&&eps!<=0)return 'Profit grew but EPS did not. Check share count and comparative EPS.';
  if(sales!>0&&profit!>0&&eps!>0)return 'All three grew. Check operating cash flow and the prior-year base.';
  return 'Growth is uneven. Check margins, exceptional items and prior-period losses.';
}

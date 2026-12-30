// Screener snapshots use percentage points, not decimal ratios.
export function salesPass(value:unknown):value is number {
 return typeof value==='number' && Number.isFinite(value) && value>20;
}
export function quarterlySales<T>(rows:T[],read:(row:T)=>unknown){
 let missing=0;
 const matches=rows.filter(row=>{
  const v=read(row);
  if(!Number.isFinite(v))missing++;
  return salesPass(v);
 });
 return {matches,missing};
}
export function salesText(v:unknown){
 if(!salesPass(v))return '—';
 return v<20.01?'>20%':'+'+Number(v.toFixed(2))+'%';
}

// This opt-in rule needs both actual EMAs, even where trendGate accepts an SMA.
export function aboveBothEMA({px,ema50,ema200}:{px?:unknown;ema50?:unknown;ema200?:unknown}){
 const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
 return valid(px)&&valid(ema50)&&valid(ema200)&&px>ema50&&px>ema200;
}

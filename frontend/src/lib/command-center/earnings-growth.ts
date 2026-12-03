export interface QuarterPoint { date:string; revenue:number|null; eps:number|null }
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export function periodDate(value:unknown):string|null {
  if(typeof value!=='string')return null;
  if(/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value)return value;
  const m=value.trim().match(/^([A-Za-z]{3})\s+(\d{4})$/);
  if(!m)return null;
  const month=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[1].toLowerCase());
  return month<0?null:new Date(Date.UTC(Number(m[2]),month+1,0)).toISOString().slice(0,10);
}
export function quarterGrowth(points:readonly QuarterPoint[],asOf:string) {
  const unique=new Map<string,QuarterPoint>();
  for(const p of points)if(periodDate(p.date)===p.date&&p.date<=asOf&&!unique.has(p.date))unique.set(p.date,p);
  const rows=[...unique.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const pct=(v:number|null,b:number|null|undefined)=>finite(v)&&finite(b)&&b>0?100*(v/b-1):null;
  return rows.slice(-8).map(p=>{
    const d=Date.parse(p.date)-365*86400000;
    const prev=rows.filter(q=>Math.abs(Date.parse(q.date)-d)<=20*86400000).sort((a,b)=>Math.abs(Date.parse(a.date)-d)-Math.abs(Date.parse(b.date)-d))[0];
    return {...p,revenueYoY:pct(p.revenue,prev?.revenue),epsYoY:pct(p.eps,prev?.eps)};
  });
}

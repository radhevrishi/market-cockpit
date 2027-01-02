// Day range is a ratio for each session, not a ratio of averages or ATR.
// An incomplete window is unknown. A real flat session contributes zero.
export function adrPctOf(h:readonly number[],l:readonly number[],n=20):number|null{
  if(!Number.isInteger(n)||n<1||h.length!==l.length||h.length<n)return null;
  let sum=0;
  for(let i=h.length-n;i<h.length;i++){
    if(!Number.isFinite(h[i])||!Number.isFinite(l[i])||l[i]<=0||h[i]<l[i])return null;
    sum+=h[i]/l[i]-1;
  }
  const value=sum/n*100;
  return Number.isFinite(value)?value:null;
}
export function validAdr(value:unknown):value is number {
  return typeof value==='number'&&Number.isFinite(value)&&value>=0;
}
export type AdrStatus='current'|'stale'|'unknown';
export function adrBand(value:number) {
  return value>10?'Elevated':value>=3&&value<=7?'Preferred range':'';
}
export function adrTitle(value?:number|null,date?:string|null,status?:AdrStatus) {
  const basis='ADR% · 20 completed sessions · Average of (daily high ÷ daily low − 1) × 100';
  if(status==='stale')return basis+' · Stale'+(date?' · Last available '+date:'')+'.';
  if(status==='unknown'||!validAdr(value))return basis+' · Unavailable'+(date?' for '+date:'')+'.';
  return [basis,date?'Through '+date:null,value.toFixed(2)+'%',adrBand(value),'Preferred 3–7% · Elevated above 10%'].filter(Boolean).join(' · ');
}

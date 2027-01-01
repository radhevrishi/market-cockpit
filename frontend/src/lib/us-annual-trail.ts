import type {Annual} from './call-evidence';
import type {ForwardEstimate} from './us-prices';

type History=Record<string,{ticker:string;annualTrail?:Annual[]}>;
const dayMs=86_400_000;
const valid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const age=(day:string,earlier:string)=>(Date.parse(day)-Date.parse(earlier))/dayMs;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);

// Older records can hold the only available dated pair after a quarter
// rollover. Do not mix tickers or choose a side in a same-day conflict.
export function readAnnualTrail(index:History,ticker:string){
 const rows=new Map<string,Annual|null>();
 for(const record of Object.values(index)){
  if(record?.ticker!==ticker||!Array.isArray(record.annualTrail))continue;
  for(const a of record.annualTrail){
   if(!a||!valid(a.day)||!valid(a.end)||a.end<=a.day||!finite(a.eps)&&!finite(a.revenue))continue;
   const key=a.day+'|'+a.end,old=rows.get(key);
   if(old===undefined)rows.set(key,a);
   else if(old&&(old.eps!==a.eps||old.revenue!==a.revenue))rows.set(key,null);
  }
 }
 return [...rows.values()].filter((a):a is Annual=>!!a).sort((a,b)=>a.day.localeCompare(b.day));
}

// Use the original estimate horizon through fiscal rollover. Yahoo can
// give 0y and +1y the same end date with different values. Reject both.
export function annualObservation(fwd:ForwardEstimate[],day:string,end?:string):Annual|undefined{
 const annual=fwd.filter(f=>f.period==='0y'||f.period==='+1y');
 const year=end??annual.find(f=>f.period==='+1y')?.end_date;
 if(!year||!valid(year)||!valid(day)||year<=day)return;
 const rows=annual.filter(f=>f.end_date===year);
 if(rows.length!==1)return;
 const {eps,revenue}=rows[0];
 return finite(eps)||finite(revenue)?{day,end:year,eps,revenue}:undefined;
}

// Leave a full day after the report to avoid using a cached pre-print value.
export function followUpEnd(trail:Annual[],filed:string,today:string){
 if(!valid(filed)||!valid(today)||age(today,filed)<2||age(today,filed)>21)return;
 const last=trail.filter(a=>age(filed,a.day)>0&&age(filed,a.day)<=30&&a.end>filed)
  .sort((a,b)=>b.day.localeCompare(a.day))[0];
 if(!last||last.end<=today||trail.some(a=>a.end===last.end&&a.day>filed&&a.day<=today))return;
 return last.end;
}
